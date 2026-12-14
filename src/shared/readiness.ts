import { addDays } from './dates';
import { hooper, srpe, type HooperItems } from './load';

export type PainEntry = { region: string; level: number };

export type WorkoutHistoryRow = {
  local_date: string;
  kind: 'swim' | 'gym' | 'other';
  duration_min: number;
  distance_m?: number | null;
  rpe?: number | null;
  load_srpe?: number | null;
  recovery_h?: number | null;
  aerobic_te?: number | null;
};

export type BiofeedbackRange = { lo: number; hi: number };

export type ConstraintCode =
  | 'solo_recuperacion'
  | 'acwr_alto'
  | 'sin_paletas'
  | 'sin_mariposa'
  | 'pull_limitado'
  | 'sin_empuje_hombro'
  | 'evitar_pecho_hombro'
  | 'sin_pecho_patada_fuerte'
  | 'sin_impacto_pierna'
  | 'sin_carga_axial'
  | 'sugerir_descanso'
  | 'descarga';

export type ReadinessSummary = {
  sleep_h: number | null;
  hooper: number | null;
  acwr: number | null;
  acute_7d: number;
  chronic_28d: number;
  pain: PainEntry[];
  high_rpe_streak: number;
  gym_upper_push_yesterday: boolean;
  last_workout: {
    date: string;
    kind: 'swim' | 'gym' | 'other';
    rpe: number | null;
    distance_m: number | null;
    duration_min: number;
  } | null;
  median_swim_m: number | null;
  has_gym_history: boolean;
  hrv_ms?: number | null;
  resting_hr?: number | null;
  sleep_score?: number | null;
  recovery_h?: number | null;
};

export type DerivedConstraints = {
  codes: ConstraintCode[];
  labels_es: string[];
  volume_factor: number;
  rpe_max: number;
  biofeedback_notes: string[];
};

export type WellnessInput = HooperItems & {
  sleep_h?: number | null;
  hooper?: number | null;
  pain_regions?: string | null;
  hrv_ms?: number | null;
  resting_hr?: number | null;
};

export type ReadinessInput = {
  date: string;
  wellness: WellnessInput | null;
  workouts28d: WorkoutHistoryRow[];
  yesterdayGymMuscles: string[];
  hrv_ms?: number | null;
  resting_hr?: number | null;
  hrv_range?: BiofeedbackRange | null;
  rhr_range?: BiofeedbackRange | null;
  sleep_score?: number | null;
  recovery_h?: number | null;
  last_aerobic_te?: number | null;
};

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function parsePainRegions(raw: string | null | undefined): PainEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: PainEntry[] = [];
    for (const item of parsed) {
      if (item && typeof item.region === 'string' && typeof item.level === 'number' && Number.isFinite(item.level) && item.level > 0) {
        out.push({ region: item.region, level: item.level });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function workoutLoad(w: WorkoutHistoryRow): number {
  if (w.load_srpe != null && Number.isFinite(w.load_srpe) && w.load_srpe >= 0) return w.load_srpe;
  return srpe(w.rpe ?? 5, w.duration_min);
}

function daysBetween(fromDate: string, toDate: string): number {
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Calcula ACWR = suma 7 días / (suma 28 días / 4) sobre días previos a `date`.
 * Devuelve `acwr: null` si el historial en ventana es menor a 14 días o la carga crónica < 150.
 */
export function computeAcwr(
  workouts: WorkoutHistoryRow[],
  date: string,
): { acwr: number | null; acute_7d: number; chronic_28d: number } {
  const d1 = addDays(date, -1);
  const d7 = addDays(date, -7);
  const d28 = addDays(date, -28);

  let acute7 = 0;
  let sum28 = 0;
  let earliest: string | null = null;

  for (const w of workouts) {
    if (w.local_date < d28 || w.local_date > d1) continue;
    const load = workoutLoad(w);
    sum28 += load;
    if (w.local_date >= d7) acute7 += load;
    if (!earliest || w.local_date < earliest) earliest = w.local_date;
  }

  const chronic28 = Math.round(sum28 / 4);
  const acuteRounded = Math.round(acute7);
  if (!earliest || daysBetween(earliest, date) < 14 || chronic28 < 150) {
    return { acwr: null, acute_7d: acuteRounded, chronic_28d: chronic28 };
  }
  return {
    acwr: Math.round((acute7 / (sum28 / 4)) * 100) / 100,
    acute_7d: acuteRounded,
    chronic_28d: chronic28,
  };
}

function computeHighRpeStreak(workouts: WorkoutHistoryRow[], date: string): number {
  const highDates = new Set<string>();
  for (const w of workouts) {
    if (w.local_date < date && (w.rpe ?? 0) >= 7) highDates.add(w.local_date);
  }
  let streak = 0;
  for (let i = 1; i <= 14; i++) {
    if (highDates.has(addDays(date, -i))) streak++;
    else break;
  }
  return streak;
}

function medianRecentSwimMeters(workouts: WorkoutHistoryRow[], date: string): number | null {
  const swims = workouts
    .filter((w) => w.local_date <= date && w.kind === 'swim' && (w.distance_m ?? 0) > 0)
    .sort((a, b) => (a.local_date < b.local_date ? 1 : a.local_date > b.local_date ? -1 : 0))
    .slice(0, 5)
    .map((w) => Number(w.distance_m));
  if (swims.length === 0) return null;
  swims.sort((a, b) => a - b);
  const mid = Math.floor(swims.length / 2);
  return swims.length % 2 === 1 ? swims[mid] : Math.round((swims[mid - 1] + swims[mid]) / 2);
}

function safeHooper(w: WellnessInput | null): number | null {
  if (!w) return null;
  if (w.hooper != null && Number.isFinite(w.hooper)) return w.hooper;
  try {
    return hooper(w);
  } catch {
    return null;
  }
}

const isNum = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

export function deriveReadinessAndConstraints(input: ReadinessInput): {
  readiness: ReadinessSummary;
  constraints: DerivedConstraints;
  biofeedback_notes: string[];
} {
  const { date, wellness, workouts28d, yesterdayGymMuscles } = input;
  const sleepH = wellness?.sleep_h != null && Number.isFinite(wellness.sleep_h) ? wellness.sleep_h : null;
  const hooperVal = safeHooper(wellness);
  const pain = parsePainRegions(wellness?.pain_regions);
  const { acwr, acute_7d, chronic_28d } = computeAcwr(workouts28d, date);
  const highRpeStreak = computeHighRpeStreak(workouts28d, date);

  const hrvMs = isNum(input.hrv_ms) ? input.hrv_ms : isNum(wellness?.hrv_ms) ? wellness.hrv_ms : null;
  const restingHr = isNum(input.resting_hr) ? input.resting_hr : isNum(wellness?.resting_hr) ? wellness.resting_hr : null;
  const sleepScoreVal = isNum(input.sleep_score) ? input.sleep_score : null;
  const recoveryH = isNum(input.recovery_h) ? input.recovery_h : null;
  const lastAerobicTe = isNum(input.last_aerobic_te) ? input.last_aerobic_te : null;

  const normalizedMuscles = yesterdayGymMuscles.map(fold);
  const gymUpperPushYesterday = normalizedMuscles.some((m) => m.includes('pecho') || m.includes('hombro'));

  const priorWorkouts = workouts28d
    .filter((w) => w.local_date < date)
    .sort((a, b) => (a.local_date < b.local_date ? 1 : a.local_date > b.local_date ? -1 : 0));
  const lastW = priorWorkouts[0] ?? null;

  const readiness: ReadinessSummary = {
    sleep_h: sleepH,
    hooper: hooperVal,
    acwr,
    acute_7d,
    chronic_28d,
    pain,
    high_rpe_streak: highRpeStreak,
    gym_upper_push_yesterday: gymUpperPushYesterday,
    last_workout: lastW
      ? {
          date: lastW.local_date,
          kind: lastW.kind,
          rpe: lastW.rpe ?? null,
          distance_m: lastW.distance_m ?? null,
          duration_min: lastW.duration_min,
        }
      : null,
    median_swim_m: medianRecentSwimMeters(workouts28d, date),
    has_gym_history: workouts28d.some((w) => w.kind === 'gym'),
    ...(hrvMs != null ? { hrv_ms: hrvMs } : {}),
    ...(restingHr != null ? { resting_hr: restingHr } : {}),
    ...(sleepScoreVal != null ? { sleep_score: sleepScoreVal } : {}),
    ...(recoveryH != null ? { recovery_h: recoveryH } : {}),
  };

  const codes = new Set<ConstraintCode>();
  const labels: string[] = [];
  let volumeFactor = 1.0;
  let rpeMax = 9;

  const addLabel = (text: string) => {
    if (!labels.includes(text)) labels.push(text);
  };

  if ((sleepH != null && sleepH < 6) || (hooperVal != null && hooperVal >= 20)) {
    codes.add('solo_recuperacion');
    rpeMax = Math.min(rpeMax, 4);
    volumeFactor = Math.min(volumeFactor, 0.7);
    addLabel('Solo técnica o recuperación (RPE ≤ 4)');
  }

  if (acwr != null && acwr > 1.5) {
    codes.add('acwr_alto');
    rpeMax = Math.min(rpeMax, 7);
    volumeFactor = Math.min(volumeFactor, 0.75);
    addLabel('Carga alta (ACWR > 1.5): volumen −25 %');
  }

  const maxPain = (regions: string[]) =>
    pain.filter((p) => regions.includes(p.region)).reduce((m, p) => Math.max(m, p.level), 0);

  const shoulderPain = maxPain(['hombro_izq', 'hombro_der']);
  if (shoulderPain >= 4) {
    codes.add('sin_paletas');
    codes.add('sin_mariposa');
    codes.add('pull_limitado');
    codes.add('sin_empuje_hombro');
    addLabel('Sin paletas ni mariposa');
    addLabel('Sin empuje pesado de hombro');
  } else if (shoulderPain >= 2) {
    codes.add('sin_paletas');
    volumeFactor = Math.min(volumeFactor, 0.9);
    addLabel('Hombro sensible: sin paletas, volumen −10 %');
  }

  const kneePain = maxPain(['rodilla_izq', 'rodilla_der']);
  if (kneePain >= 4) {
    codes.add('sin_pecho_patada_fuerte');
    codes.add('sin_impacto_pierna');
    addLabel('Cuidar rodilla: sin impacto ni patada fuerte de pecho');
  }

  const backPain = maxPain(['espalda_baja']);
  if (backPain >= 4) {
    codes.add('sin_mariposa');
    codes.add('sin_carga_axial');
    addLabel('Cuidar espalda baja: sin mariposa ni carga axial');
  }

  if (gymUpperPushYesterday) {
    codes.add('sin_paletas');
    codes.add('evitar_pecho_hombro');
    addLabel('Ayer trabajaste pecho/hombro: sin paletas');
  }

  if (highRpeStreak >= 3) {
    codes.add('sugerir_descanso');
    rpeMax = Math.min(rpeMax, 5);
    addLabel('3 días seguidos duros: conviene recuperar');
  }

  // Modulación conservadora por biofeedback objetivo del reloj (retrocompatible: sin datos, no altera nada).
  const biofeedbackNotes: string[] = [];
  let bioVolumeFactor = 1.0;
  let bioSignals = 0;

  if (hrvMs != null && input.hrv_range && isNum(input.hrv_range.lo) && hrvMs < input.hrv_range.lo) {
    bioSignals++;
    bioVolumeFactor = Math.min(bioVolumeFactor, 0.85);
    rpeMax = Math.min(rpeMax, 7);
    biofeedbackNotes.push('Tu VFC amaneció por debajo de tu rango habitual: bajamos 15 % el volumen.');
  }

  if (restingHr != null && input.rhr_range && isNum(input.rhr_range.hi) && restingHr > input.rhr_range.hi) {
    bioSignals++;
    bioVolumeFactor = Math.min(bioVolumeFactor, 0.9);
    rpeMax = Math.min(rpeMax, 7);
    biofeedbackNotes.push('Tu pulso en reposo amaneció por encima de tu rango habitual: bajamos 10 % el volumen.');
  }

  if (sleepScoreVal != null && sleepScoreVal < 60) {
    bioSignals++;
    bioVolumeFactor = Math.min(bioVolumeFactor, 0.85);
    rpeMax = Math.min(rpeMax, 6);
    biofeedbackNotes.push(`Tu calidad de sueño fue baja (${Math.round(sleepScoreVal)}/100): bajamos 15 % el volumen y suavizamos la intensidad.`);
  }

  if (recoveryH != null && recoveryH >= 24) {
    bioSignals++;
    if (lastAerobicTe != null && lastAerobicTe >= 4) {
      bioVolumeFactor = Math.min(bioVolumeFactor, 0.8);
      rpeMax = Math.min(rpeMax, 6);
      biofeedbackNotes.push(`Tu último entreno fue exigente (${Math.round(recoveryH)} h de recuperación estimada): bajamos 20 % el volumen.`);
    } else {
      bioVolumeFactor = Math.min(bioVolumeFactor, 0.85);
      rpeMax = Math.min(rpeMax, 6);
      biofeedbackNotes.push(`Tu reloj estima ${Math.round(recoveryH)} h de recuperación pendiente: bajamos 15 % el volumen.`);
    }
  }

  if (bioSignals >= 2) {
    bioVolumeFactor = Math.min(bioVolumeFactor, 0.8);
    rpeMax = Math.min(rpeMax, 6);
  }
  if (bioSignals > 0) {
    volumeFactor = Math.max(0.65, Math.min(volumeFactor, bioVolumeFactor));
  }

  return {
    readiness,
    constraints: {
      codes: [...codes],
      labels_es: labels,
      volume_factor: Math.round(volumeFactor * 100) / 100,
      rpe_max: rpeMax,
      biofeedback_notes: biofeedbackNotes,
    },
    biofeedback_notes: biofeedbackNotes,
  };
}

export function chooseAutoKind(
  readiness: ReadinessSummary,
  constraints: DerivedConstraints,
  date?: string,
): 'swim' | 'gym' | 'rest' {
  if (
    constraints.codes.includes('sugerir_descanso') ||
    (readiness.sleep_h != null && readiness.sleep_h < 5 && readiness.hooper != null && readiness.hooper >= 22)
  ) {
    return 'rest';
  }
  const yesterday = date ? addDays(date, -1) : null;
  if (
    readiness.last_workout &&
    (!yesterday || readiness.last_workout.date === yesterday) &&
    readiness.last_workout.kind === 'swim' &&
    readiness.has_gym_history
  ) {
    return 'gym';
  }
  return 'swim';
}
