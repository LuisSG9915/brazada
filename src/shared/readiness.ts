import { addDays } from './dates';
import { parsePainRegions, type PainEntry } from './pain';
import {
  SHOULDER_LOAD_HIGH_THRESHOLD,
  computeEwmaAcwr,
  computeMonotonyStrain,
  computeShoulderSubLoad,
  hooper,
  defaultRpe,
  srpe,
  type HooperItems,
  type ShoulderGymEntry,
  type ShoulderSwimEntry,
} from './load';

export { parsePainRegions, type PainEntry };

export type WorkoutHistoryRow = {
  local_date: string;
  kind: 'swim' | 'gym' | 'other';
  activity?: string | null;
  duration_min: number;
  distance_m?: number | null;
  rpe?: number | null;
  load_srpe?: number | null;
  recovery_h?: number | null;
  aerobic_te?: number | null;
  hr_zones?: string | number[] | null;
  stroke?: string | null;
};

export type BiofeedbackRange = { lo: number; hi: number };

export type SleepHistoryEntry = {
  local_date: string;
  sleep_h?: number | null;
  deep_min?: number | null;
  rem_min?: number | null;
};

export type EnergyBalanceDay = {
  local_date: string;
  intake_kcal: number;
  target_kcal: number;
  intake_protein_g?: number | null;
  target_protein_g?: number | null;
};

/** En cualquier zona, a partir de aquí el día es de descanso o recuperación. */
const STRONG_PAIN = 7;
/** Fatiga o dolor muscular (1 a 7) que por sí solos bajan el esfuerzo. */
const VERY_TIRED = 6;
/** Suma de los dos con la que solo toca recuperar: casi al máximo ambos. */
const EXHAUSTED = 13;

export type ConstraintCode =
  | 'solo_recuperacion'
  | 'acwr_alto'
  | 'monotonia_alta'
  | 'deuda_sueno'
  | 'hold_progress'
  | 'recarga_carbs'
  | 'prehab_hombro'
  | 'sin_paletas'
  | 'sin_mariposa'
  | 'pull_limitado'
  | 'sin_empuje_hombro'
  | 'evitar_pecho_hombro'
  | 'sin_pecho_patada_fuerte'
  | 'sin_impacto_pierna'
  | 'sin_carga_axial'
  | 'cuello_sensible'
  | 'cuidar_cuello'
  | 'dolor_general'
  | 'dolor_fuerte'
  | 'sugerir_descanso'
  | 'descarga'
  | 'cansancio'
  | 'cuidar_muneca'
  | 'cuidar_codo'
  | 'cuidar_cadera'
  | 'intensidad_moderada'
  | 'sin_acostarse'
  | 'bajo_impacto'
  | 'progresivo'
  | 'entreno_hoy'
  | 'entreno_fuerte_hoy';

export type EnergyBalanceSummary = {
  days_counted: number;
  avg_kcal_ratio: number;
  avg_protein_ratio: number | null;
  severe_deficit: boolean;
};

export type ReadinessSummary = {
  sleep_h: number | null;
  hooper: number | null;
  acwr: number | null;
  acute_7d: number;
  chronic_28d: number;
  ewma_acwr?: number | null;
  ewma_acute?: number;
  ewma_chronic?: number;
  monotony?: number | null;
  strain?: number | null;
  sleep_debt_h?: number | null;
  shoulder_load_7d?: number | null;
  energy_balance_3d?: EnergyBalanceSummary | null;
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
  /** Avisos por condiciones de salud: solo para la pantalla, nunca para la IA. */
  health_notes?: string[];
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
  /** Historial reciente de sueño (3–7 días) para deuda acumulada y déficit de fases. */
  sleepHistory7d?: SleepHistoryEntry[];
  /** Rango personal de horas de sueño (lo–hi). */
  sleep_range?: BiofeedbackRange | null;
  /** Balance energético y de proteína de los últimos 3 días (ingesta vs meta). */
  energyBalance3d?: EnergyBalanceDay[];
  /** Sub-carga regional de hombro en 7 días (si ya se calculó). */
  shoulderLoad7d?: number | null;
  /** Entradas crudas de nado y gimnasio en 7 días para calcular la sub-carga de hombro. */
  shoulderEntries?: { swims: ShoulderSwimEntry[]; gymSets: ShoulderGymEntry[] } | null;
};

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function workoutLoad(w: WorkoutHistoryRow): number {
  if (w.load_srpe != null && Number.isFinite(w.load_srpe) && w.load_srpe >= 0) return w.load_srpe;
  return srpe(w.rpe ?? defaultRpe(w.activity), w.duration_min);
}

function daysBetween(fromDate: string, toDate: string): number {
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Calcula ACWR = suma 7 días / media semanal de los últimos 28 días (o del historial que haya) sobre días previos a `date`.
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

  // Se reparte entre las semanas que de verdad hay: dividir siempre entre 4 marcaba como exceso a quien empezó hace dos.
  const span = earliest ? daysBetween(earliest, date) : 0;
  const chronic = sum28 / (Math.min(28, Math.max(14, span)) / 7);
  const chronic28 = Math.round(chronic);
  const acuteRounded = Math.round(acute7);
  if (span < 14 || chronic28 < 150) {
    return { acwr: null, acute_7d: acuteRounded, chronic_28d: chronic28 };
  }
  return {
    acwr: Math.round((acute7 / chronic) * 100) / 100,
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
const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

function computeSleepDebt(
  history: SleepHistoryEntry[] | undefined,
  date: string,
  sleepRange: BiofeedbackRange | null | undefined,
): { sleepDebtH: number | null; stageDeficit: boolean; severeStageDeficit: boolean } {
  if (!history || history.length === 0) {
    return { sleepDebtH: null, stageDeficit: false, severeStageDeficit: false };
  }
  const from = addDays(date, -6);
  const window = history.filter((n) => n.local_date >= from && n.local_date <= date);
  const withHours = window.filter((n) => isNum(n.sleep_h) && n.sleep_h > 0);
  if (withHours.length < 3) {
    return { sleepDebtH: null, stageDeficit: false, severeStageDeficit: false };
  }

  // Quien siempre duerme poco tiene un rango bajo: el mínimo recomendado en adultos (7 h) sigue contando.
  const targetH = Math.max(7, sleepRange && isNum(sleepRange.lo) ? sleepRange.lo : 7);
  const debtSum = withHours.reduce((sum, n) => sum + Math.max(0, targetH - (n.sleep_h as number)), 0);
  const sleepDebtH = round1(debtSum);

  const deepVals = window.map((n) => n.deep_min).filter(isNum);
  const remVals = window.map((n) => n.rem_min).filter(isNum);
  const avgDeep = deepVals.length >= 3 ? deepVals.reduce((a, b) => a + b, 0) / deepVals.length : null;
  const avgRem = remVals.length >= 3 ? remVals.reduce((a, b) => a + b, 0) / remVals.length : null;
  const stageDeficit = (avgDeep != null && avgDeep < 45) || (avgRem != null && avgRem < 65);
  const severeStageDeficit = avgDeep != null && avgDeep < 40 && avgRem != null && avgRem < 55;

  return { sleepDebtH, stageDeficit, severeStageDeficit };
}

/** Balance energético/proteico de hasta 3 días previos (pasar solo días < `date`). */
export function computeEnergyBalance3d(
  days: EnergyBalanceDay[] | undefined,
  date: string,
): EnergyBalanceSummary | null {
  if (!days || days.length === 0) return null;
  const from = addDays(date, -3);
  const valid = days
    .filter(
      (d) =>
        d.local_date >= from &&
        d.local_date <= date &&
        isNum(d.intake_kcal) &&
        isNum(d.target_kcal) &&
        d.intake_kcal > 0 &&
        d.target_kcal > 0,
    )
    .sort((a, b) => a.local_date.localeCompare(b.local_date))
    .slice(-3);
  if (valid.length < 2) return null;

  const intakeKcal = valid.reduce((s, d) => s + d.intake_kcal, 0);
  const targetKcal = valid.reduce((s, d) => s + d.target_kcal, 0);
  const avgKcalRatio = round2(intakeKcal / targetKcal);

  const protValid = valid.filter(
    (d) => isNum(d.intake_protein_g) && isNum(d.target_protein_g) && (d.target_protein_g as number) > 0,
  );
  const avgProteinRatio =
    protValid.length >= 2
      ? round2(
          protValid.reduce((s, d) => s + (d.intake_protein_g as number), 0) /
            protValid.reduce((s, d) => s + (d.target_protein_g as number), 0),
        )
      : null;

  const severeDeficit =
    avgKcalRatio < 0.8 || (avgKcalRatio < 0.85 && avgProteinRatio != null && avgProteinRatio < 0.75);

  return {
    days_counted: valid.length,
    avg_kcal_ratio: avgKcalRatio,
    avg_protein_ratio: avgProteinRatio,
    severe_deficit: severeDeficit,
  };
}

/** Indica si el estado del día exige congelar la progresión (carga, sueño o energía). */
export function shouldHoldProgress(constraints: DerivedConstraints): boolean {
  const codes = constraints.codes as string[];
  return (
    constraints.volume_factor < 0.85 ||
    codes.includes('solo_recuperacion') ||
    codes.includes('acwr_alto') ||
    codes.includes('hold_progress') ||
    codes.includes('deuda_sueno') ||
    codes.includes('recarga_carbs')
  );
}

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
  const ewma = computeEwmaAcwr(workouts28d, date);
  const mono = computeMonotonyStrain(workouts28d, date);
  const highRpeStreak = computeHighRpeStreak(workouts28d, date);

  const hrvMs = isNum(input.hrv_ms) ? input.hrv_ms : isNum(wellness?.hrv_ms) ? wellness.hrv_ms : null;
  const restingHr = isNum(input.resting_hr)
    ? input.resting_hr
    : isNum(wellness?.resting_hr)
      ? wellness.resting_hr
      : null;
  const sleepScoreVal = isNum(input.sleep_score) ? input.sleep_score : null;
  const recoveryH = isNum(input.recovery_h) ? input.recovery_h : null;
  const lastAerobicTe = isNum(input.last_aerobic_te) ? input.last_aerobic_te : null;

  const { sleepDebtH, stageDeficit, severeStageDeficit } = computeSleepDebt(
    input.sleepHistory7d,
    date,
    input.sleep_range,
  );
  const energyBalance = computeEnergyBalance3d(input.energyBalance3d, date);
  const shoulderLoad7d = isNum(input.shoulderLoad7d)
    ? round1(input.shoulderLoad7d)
    : input.shoulderEntries
      ? computeShoulderSubLoad({
          date,
          swims: input.shoulderEntries.swims,
          gymSets: input.shoulderEntries.gymSets,
        }).total
      : null;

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
    ...(ewma.acwr != null ? { ewma_acwr: ewma.acwr, ewma_acute: ewma.acute, ewma_chronic: ewma.chronic } : {}),
    ...(mono.load_7d > 0 ? { monotony: mono.monotony, strain: mono.strain } : {}),
    ...(sleepDebtH != null ? { sleep_debt_h: sleepDebtH } : {}),
    ...(shoulderLoad7d != null ? { shoulder_load_7d: shoulderLoad7d } : {}),
    ...(energyBalance != null ? { energy_balance_3d: energyBalance } : {}),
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
    addLabel('Solo técnica o recuperación, a ritmo suave');
  }

  // La suma del check-in puede salir baja aunque una de estas esté al límite.
  const fatigue = wellness?.fatigue ?? 0;
  const soreness = wellness?.soreness ?? 0;
  if (Math.max(fatigue, soreness) >= VERY_TIRED) {
    codes.add('cansancio');
    codes.add('hold_progress');
    rpeMax = Math.min(rpeMax, 6);
    volumeFactor = Math.min(volumeFactor, 0.8);
    addLabel('Vamos más suave: menos series y sin subir pesos');
    if (fatigue + soreness >= EXHAUSTED) {
      codes.add('solo_recuperacion');
      rpeMax = Math.min(rpeMax, 4);
      volumeFactor = Math.min(volumeFactor, 0.7);
    }
  }

  const effectiveAcwr = ewma.acwr ?? acwr;
  if ((acwr != null && acwr > 1.5) || (ewma.acwr != null && ewma.acwr > 1.5)) {
    codes.add('acwr_alto');
    rpeMax = Math.min(rpeMax, 7);
    volumeFactor = Math.min(volumeFactor, 0.75);
    addLabel('Bajamos 25 % el volumen');
  }

  if (mono.load_7d >= 600 && ((mono.monotony >= 2.0 && mono.strain >= 3000) || mono.monotony >= 2.5)) {
    codes.add('monotonia_alta');
    rpeMax = Math.min(rpeMax, 7);
    volumeFactor = Math.min(volumeFactor, 0.9);
    addLabel('Variamos el entreno y bajamos 10 % el volumen');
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

  // Sub-carga regional de hombro: dispara prehab proactivo ANTES de que aparezca dolor severo.
  if (shoulderLoad7d != null && shoulderLoad7d >= SHOULDER_LOAD_HIGH_THRESHOLD && shoulderPain < 4) {
    codes.add('prehab_hombro');
    addLabel('Mucho trabajo de hombro esta semana: dedica 5 min a activar hombros y escápulas');
  }

  const kneePain = maxPain(['rodilla_izq', 'rodilla_der']);
  if (kneePain >= 4) {
    codes.add('sin_pecho_patada_fuerte');
    codes.add('sin_impacto_pierna');
    addLabel('Cuidar rodilla: sin impacto ni patada fuerte de pecho');
  }

  const lowerLegPain = maxPain(['tobillo_izq', 'tobillo_der', 'pantorrilla_izq', 'pantorrilla_der']);
  if (lowerLegPain >= 4) {
    codes.add('sin_impacto_pierna');
    addLabel('Cuidar tobillo y pantorrilla: sin impacto');
  }

  if (maxPain(['cadera_izq', 'cadera_der']) >= 4) {
    codes.add('cuidar_cadera');
    codes.add('sin_impacto_pierna');
    codes.add('sin_pecho_patada_fuerte');
    addLabel('Cuidar cadera: sin impacto, zancadas ni patada de pecho');
  }

  if (maxPain(['muneca_izq', 'muneca_der']) >= 4) {
    codes.add('cuidar_muneca');
    codes.add('sin_paletas');
    addLabel('Cuidar muñeca: sin apoyarte en las manos ni colgarte');
  }

  if (maxPain(['codo_izq', 'codo_der']) >= 4) {
    codes.add('cuidar_codo');
    codes.add('sin_paletas');
    codes.add('pull_limitado');
    addLabel('Cuidar codo: sin curls, tríceps ni dominadas');
  }

  const backPain = maxPain(['espalda_baja']);
  if (backPain >= 4) {
    codes.add('sin_mariposa');
    codes.add('sin_carga_axial');
    addLabel('Cuidar espalda baja: sin mariposa ni peso sobre la espalda');
  }

  const neckPain = maxPain(['cuello']);
  const otherPain = maxPain(['otro']);
  if (Math.max(0, ...pain.map((p) => p.level)) >= STRONG_PAIN) {
    codes.add('dolor_fuerte');
    codes.add('solo_recuperacion');
    rpeMax = Math.min(rpeMax, 4);
    volumeFactor = Math.min(volumeFactor, 0.7);
    // Va primero: el resumen de la rutina solo muestra dos.
    labels.unshift('Dolor fuerte: hoy solo algo suave; si no baja, consulta a un profesional de la salud');
  }
  if (neckPain >= 4) {
    codes.add('cuidar_cuello');
    codes.add('sin_mariposa');
    rpeMax = Math.min(rpeMax, 6);
    volumeFactor = Math.min(volumeFactor, 0.8);
    addLabel('Cuidar cuello: nada por encima de la cabeza ni sobre los hombros');
  } else if (neckPain >= 2) {
    codes.add('cuello_sensible');
    addLabel('Cuello sensible: sin encogimientos ni barra sobre los hombros');
  }
  if (otherPain >= 4) {
    // No se sabe dónde duele: se baja todo en vez de adivinar qué quitar.
    codes.add('dolor_general');
    codes.add('hold_progress');
    rpeMax = Math.min(rpeMax, 6);
    volumeFactor = Math.min(volumeFactor, 0.8);
    addLabel('Marcaste otro dolor: vamos más suave. Si un ejercicio lo empeora, cámbialo');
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

  const depressedHrv = Boolean(
    hrvMs != null && input.hrv_range && isNum(input.hrv_range.lo) && hrvMs < input.hrv_range.lo,
  );
  if (depressedHrv) {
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
    biofeedbackNotes.push(
      `Tu calidad de sueño fue baja (${Math.round(sleepScoreVal)}/100): bajamos 15 % el volumen y suavizamos la intensidad.`,
    );
  }

  if (recoveryH != null && recoveryH >= 24) {
    bioSignals++;
    if (lastAerobicTe != null && lastAerobicTe >= 4) {
      bioVolumeFactor = Math.min(bioVolumeFactor, 0.8);
      rpeMax = Math.min(rpeMax, 6);
      biofeedbackNotes.push(
        `Tu último entreno fue exigente (${Math.round(recoveryH)} h de recuperación estimada): bajamos 20 % el volumen.`,
      );
    } else {
      bioVolumeFactor = Math.min(bioVolumeFactor, 0.85);
      rpeMax = Math.min(rpeMax, 6);
      biofeedbackNotes.push(
        `Tu reloj estima ${Math.round(recoveryH)} h de recuperación pendiente: bajamos 15 % el volumen.`,
      );
    }
  }

  if (bioSignals >= 2) {
    bioVolumeFactor = Math.min(bioVolumeFactor, 0.8);
    rpeMax = Math.min(rpeMax, 6);
  }
  if (bioSignals > 0) {
    volumeFactor = Math.max(0.65, Math.min(volumeFactor, bioVolumeFactor));
  }

  // Deuda de sueño multi-día (3–7 días vs rango personal + déficit de fases profundas/REM).
  if (sleepDebtH != null && (sleepDebtH >= 3.0 || (sleepDebtH >= 1.5 && stageDeficit) || severeStageDeficit)) {
    codes.add('deuda_sueno');
    codes.add('hold_progress');
    volumeFactor = Math.min(volumeFactor, 0.85);
    rpeMax = Math.min(rpeMax, 6);
    addLabel('Deuda de sueño acumulada: baja 15 % el volumen y mantén la carga');
    biofeedbackNotes.push(
      sleepDebtH >= 1.5
        ? `Acumulas ~${sleepDebtH} h de deuda de sueño en los últimos días: bajamos 15 % el volumen y evitamos subir cargas.`
        : 'Tus fases de sueño profundo/REM fueron bajas varios días seguidos: bajamos 15 % el volumen y evitamos subir cargas.',
    );
  }

  // Balance energético y proteico de 3 días (ingesta vs metas).
  if (energyBalance && energyBalance.severe_deficit) {
    const highLoad = (effectiveAcwr != null && effectiveAcwr > 1.3) || acute_7d >= 1200 || highRpeStreak >= 2;
    codes.add('hold_progress');
    if (highLoad || depressedHrv) {
      codes.add('recarga_carbs');
      volumeFactor = Math.min(volumeFactor, 0.85);
      rpeMax = Math.min(rpeMax, 7);
      addLabel('Déficit energético con carga alta o VFC baja: mantén progresión y recarga carbohidratos');
      biofeedbackNotes.push(
        'Tu ingesta de los últimos 3 días quedó por debajo de tu meta junto con carga alta o VFC baja: prioriza carbohidratos y mantén cargas.',
      );
    } else {
      addLabel('Déficit energético en los últimos 3 días: mantén cargas sin subir peso');
    }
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
  /** Lo habitual de la persona si no hay semana configurada. */
  base: 'swim' | 'gym' | 'walk' = 'swim',
): 'swim' | 'gym' | 'walk' | 'rest' {
  if (
    (['sugerir_descanso', 'dolor_fuerte', 'entreno_fuerte_hoy'] as const).some((x) => constraints.codes.includes(x)) ||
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
  return base;
}
