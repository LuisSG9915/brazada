import { addDays } from './dates';
import { parseZones } from './workout-metrics';

/** Carga de sesión (Foster): RPE × minutos. */
export const srpe = (rpe: number, durationMin: number): number => rpe * durationMin;

/**
 * Esfuerzo que se supone cuando la persona no lo anotó (casi siempre, entrenos del reloj). Una caminata es suave: con el 5
 * de lo demás, pasear a diario parecería carga de entrenamiento.
 */
export const defaultRpe = (activity?: string | null): number => (activity === 'caminata' ? 3 : 5);

export type HooperItems = {
  sleep_quality?: number | null;
  fatigue?: number | null;
  stress?: number | null;
  soreness?: number | null;
};

/** Índice de Hooper (4–28); null si falta algún ítem. Cada ítem debe estar en 1–7. */
export function hooper(w: HooperItems): number | null {
  const items = [w.sleep_quality, w.fatigue, w.stress, w.soreness];
  if (items.some((v) => v == null)) return null;
  for (const v of items as number[]) {
    if (!Number.isInteger(v) || v < 1 || v > 7) throw new RangeError(`ítem Hooper fuera de 1–7: ${v}`);
  }
  return (items as number[]).reduce((a, b) => a + b, 0);
}

/** Constantes de decaimiento EWMA estándar (Williams et al. 2017): 7 d y 28 d. */
export const LAMBDA_ACUTE = 2 / 8;
export const LAMBDA_CHRONIC = 2 / 29;

/** Umbral de sub-carga regional de hombro (7 días) para activar prehab proactivo. */
export const SHOULDER_LOAD_HIGH_THRESHOLD = 90;

export type DailyLoadInput = {
  local_date: string;
  duration_min?: number;
  rpe?: number | null;
  activity?: string | null;
  load_srpe?: number | null;
  hr_zones?: string | number[] | null;
  /** Carga ya resuelta (opcional, usada en pruebas o cálculos directos). */
  load?: number | null;
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function daysBetween(fromDate: string, toDate: string): number {
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * TRIMP por zonas de FC (Edwards): 1·Z1 + 2·Z2 + 3·Z3 + 4·Z4 + 5·Z5 (minutos en cada zona).
 * Devuelve null si `hr_zones` no tiene 5 zonas válidas o suma 0.
 */
export function zoneTrimp(hrZones: string | number[] | null | undefined): number | null {
  const zones = parseZones(hrZones);
  if (!zones) return null;
  let totalMin = 0;
  let score = 0;
  for (let i = 0; i < 5; i++) {
    const m = zones[i];
    if (m < 0) return null;
    totalMin += m;
    score += m * (i + 1);
  }
  if (totalMin <= 0) return null;
  return round1(score);
}

/**
 * Escala TRIMP de Edwards ([1..5]·min) a la escala equivalente de sRPE ([2..10]·min)
 * multiplicando por 2, permitiendo combinar sesiones con y sin reloj en una misma serie.
 */
export function trimpLoadEquivalent(hrZones: string | number[] | null | undefined): number | null {
  const t = zoneTrimp(hrZones);
  return t == null ? null : round1(t * 2);
}

/** Carga de una sesión: prefiere TRIMP por zonas (escalado) cuando está disponible, si no sRPE. */
export function resolveSessionLoad(w: DailyLoadInput, opts?: { preferTrimp?: boolean }): number {
  if (w.load != null && Number.isFinite(w.load) && w.load >= 0) return w.load;
  if (opts?.preferTrimp !== false) {
    const trimpEq = trimpLoadEquivalent(w.hr_zones);
    if (trimpEq != null) return trimpEq;
  }
  if (w.load_srpe != null && Number.isFinite(w.load_srpe) && w.load_srpe >= 0) return w.load_srpe;
  return srpe(w.rpe ?? defaultRpe(w.activity), w.duration_min ?? 0);
}

/**
 * Construye una serie diaria cronológica de `days` días previos a `date`
 * (`[date - days .. date - 1]`), sumando sesiones del mismo día y poniendo 0 en días sin entreno.
 */
export function buildDailyLoadSeries(
  entries: DailyLoadInput[],
  date: string,
  days = 28,
  opts?: { preferTrimp?: boolean },
): number[] {
  const start = addDays(date, -days);
  const end = addDays(date, -1);
  const byDate = new Map<string, number>();
  for (const w of entries) {
    if (w.local_date < start || w.local_date > end) continue;
    const prev = byDate.get(w.local_date) ?? 0;
    byDate.set(w.local_date, prev + resolveSessionLoad(w, opts));
  }
  const out: number[] = new Array(days).fill(0);
  for (let i = 0; i < days; i++) {
    out[i] = byDate.get(addDays(start, i)) ?? 0;
  }
  return out;
}

/**
 * EWMA con corrección de sesgo inicial: E_t = λ·x_t + (1-λ)·E_{t-1}, dividido por 1 - (1-λ)^n.
 * Una serie constante de valor C devuelve exactamente C sin importar su longitud.
 */
export function ewmaValue(dailyLoads: number[], lambda: number): number {
  if (dailyLoads.length === 0) return 0;
  let ema = 0;
  for (const x of dailyLoads) {
    const v = Number.isFinite(x) && x > 0 ? x : 0;
    ema = lambda * v + (1 - lambda) * ema;
  }
  const denom = 1 - (1 - lambda) ** dailyLoads.length;
  return denom > 0 ? ema / denom : 0;
}

export type EwmaAcwrResult = {
  acute: number;
  chronic: number;
  acwr: number | null;
  acute_7d_equiv: number;
  chronic_28d_equiv: number;
};

/**
 * ACWR EWMA desacoplado:
 * - Aguda: EWMA (λ = 2/8) hasta el día anterior (`date - 1`).
 * - Crónica desacoplada: EWMA (λ = 2/29) sobre los 21 días previos a la ventana aguda (`[date - 28 .. date - 8]`),
 *   eliminando el acoplamiento matemático entre aguda y crónica.
 * Con menos de 28 días de historial, ambas empiezan en el primer entreno.
 * Devuelve `acwr: null` si el historial en ventana es < 14 días o la crónica semanal equivalente < 150 u.a.
 */
export function computeEwmaAcwr(
  entries: DailyLoadInput[],
  date: string,
  opts?: { preferTrimp?: boolean; minHistoryDays?: number; minChronicDaily?: number },
): EwmaAcwrResult {
  const minHistoryDays = opts?.minHistoryDays ?? 14;
  const minChronicDaily = opts?.minChronicDaily ?? 150 / 7;
  const d28 = addDays(date, -28);
  const d1 = addDays(date, -1);

  let earliest: string | null = null;
  for (const w of entries) {
    if (w.local_date < d28 || w.local_date > d1) continue;
    if (!earliest || w.local_date < earliest) earliest = w.local_date;
  }

  const daily28 = buildDailyLoadSeries(entries, date, 28, opts);
  // Los días anteriores al primer entreno no son descanso: contarlos bajaba la crónica de quien empieza.
  const start = earliest ? 28 - daysBetween(earliest, date) : 0;
  const chronicWindow = daily28.slice(Math.min(start, 21), 21); // hasta el día -8 (desacoplada de los últimos 7 días)
  const acuteRaw = ewmaValue(daily28.slice(start), LAMBDA_ACUTE);
  const chronicRaw = ewmaValue(chronicWindow, LAMBDA_CHRONIC);

  const acute = round1(acuteRaw);
  const chronic = round1(chronicRaw);
  const acute_7d_equiv = Math.round(acuteRaw * 7);
  const chronic_28d_equiv = Math.round(chronicRaw * 7);

  if (!earliest || daysBetween(earliest, date) < minHistoryDays || chronicRaw < minChronicDaily) {
    return { acute, chronic, acwr: null, acute_7d_equiv, chronic_28d_equiv };
  }

  return {
    acute,
    chronic,
    acwr: round2(acuteRaw / chronicRaw),
    acute_7d_equiv,
    chronic_28d_equiv,
  };
}

export type MonotonyStrainResult = {
  load_7d: number;
  mean_7d: number;
  sd_7d: number;
  monotony: number;
  strain: number;
};

/**
 * Monotonía de Foster (`mean_7d / sd_7d`) y Strain (`load_7d * monotony`) sobre los 7 días previos.
 * Si los 7 días tienen carga idéntica > 0 (`sd_7d === 0`), acota monotonía en 10.
 */
export function computeMonotonyStrain(
  entriesOrDaily7: DailyLoadInput[] | number[],
  date?: string,
  opts?: { preferTrimp?: boolean },
): MonotonyStrainResult {
  let daily7: number[];
  if (Array.isArray(entriesOrDaily7) && (entriesOrDaily7.length === 0 || typeof entriesOrDaily7[0] === 'number')) {
    const nums = entriesOrDaily7 as number[];
    daily7 = Array.from({ length: 7 }, (_, i) => {
      const v = nums[i] ?? 0;
      return Number.isFinite(v) && v > 0 ? v : 0;
    });
  } else {
    if (!date) throw new Error('computeMonotonyStrain requiere `date` cuando recibe entradas de entreno');
    daily7 = buildDailyLoadSeries(entriesOrDaily7 as DailyLoadInput[], date, 7, opts);
  }

  const loadSum = daily7.reduce((a, b) => a + b, 0);
  const mean = loadSum / 7;
  const variance = daily7.reduce((a, x) => a + (x - mean) ** 2, 0) / 7;
  const sd = Math.sqrt(variance);

  if (loadSum <= 0) {
    return { load_7d: 0, mean_7d: 0, sd_7d: 0, monotony: 0, strain: 0 };
  }
  const monotonyRaw = sd === 0 ? 10 : mean / sd;
  const monotony = round2(monotonyRaw);
  const strain = Math.round(loadSum * monotony);
  return {
    load_7d: Math.round(loadSum),
    mean_7d: round1(mean),
    sd_7d: round1(sd),
    monotony,
    strain,
  };
}

export type ShoulderSwimEntry = {
  local_date: string;
  distance_m: number;
  stroke?: string | null;
  equipment?: string[] | string | null;
};

export type ShoulderGymEntry = {
  local_date: string;
  sets?: number;
  muscle_groups: string[];
  rir?: number | null;
};

export type ShoulderSubLoadResult = {
  swim_weighted_m: number;
  swim_units: number;
  gym_upper_sets: number;
  gym_units: number;
  total: number;
  high: boolean;
};

const SWIM_STROKE_SHOULDER_WEIGHT: Record<string, number> = {
  mariposa: 1.6,
  pull: 1.3,
  crol: 1.0,
  libre: 1.0,
  combinado: 1.0,
  dorso: 0.8,
  pecho: 0.6,
  patada: 0.1,
};

const UPPER_PUSH_KEYS = ['hombro', 'deltoide', 'pecho', 'pectoral'];
const UPPER_PULL_KEYS = ['espalda', 'dorsal', 'trapecio', 'romboide'];

function parseEquipmentList(eq: string[] | string | null | undefined): string[] {
  if (!eq) return [];
  if (Array.isArray(eq)) return eq.map(fold);
  try {
    const parsed = JSON.parse(eq);
    if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string').map(fold);
  } catch {
    // puede venir como texto separado por comas
  }
  return eq
    .split(',')
    .map((s) => fold(s.trim()))
    .filter(Boolean);
}

/**
 * Sub-carga regional de hombro en ventana de 7 días previos a `date`:
 * - Metros de natación ponderados por estilo (mariposa 1.6×, pull 1.3×, crol 1.0×, dorso 0.8×, pecho 0.6×, patada 0.1×)
 *   y uso de paletas (1.35×), convertidos a unidades (metros ponderados / 100).
 * - Series de empuje (1.5 u/serie) y tracción (1.0 u/serie) de tren superior en gimnasio (+15 % si RIR ≤ 1).
 */
export function computeShoulderSubLoad(args: {
  date: string;
  swims: ShoulderSwimEntry[];
  gymSets: ShoulderGymEntry[];
  windowDays?: number;
  highThreshold?: number;
}): ShoulderSubLoadResult {
  const windowDays = args.windowDays ?? 7;
  const threshold = args.highThreshold ?? SHOULDER_LOAD_HIGH_THRESHOLD;
  const start = addDays(args.date, -windowDays);
  const end = addDays(args.date, -1);

  let swimWeightedM = 0;
  for (const s of args.swims) {
    if (s.local_date < start || s.local_date > end) continue;
    if (!Number.isFinite(s.distance_m) || s.distance_m <= 0) continue;
    const strokeKey = s.stroke ? fold(s.stroke) : 'crol';
    const strokeW = SWIM_STROKE_SHOULDER_WEIGHT[strokeKey] ?? 1.0;
    const eq = parseEquipmentList(s.equipment);
    const paddleMult = eq.some((e) => e.includes('paleta')) ? 1.35 : 1.0;
    swimWeightedM += s.distance_m * strokeW * paddleMult;
  }

  let gymUpperSets = 0;
  let gymUnitsRaw = 0;
  for (const g of args.gymSets) {
    if (g.local_date < start || g.local_date > end) continue;
    const sets = g.sets != null && Number.isFinite(g.sets) && g.sets > 0 ? g.sets : 1;
    const muscles = g.muscle_groups.map(fold);
    const isPush = muscles.some((m) => UPPER_PUSH_KEYS.some((k) => m.includes(k)));
    const isPull = muscles.some((m) => UPPER_PULL_KEYS.some((k) => m.includes(k)));
    if (!isPush && !isPull) continue;
    gymUpperSets += sets;
    const baseWeight = isPush ? 1.5 : 1.0;
    const intensityMult = g.rir != null && Number.isFinite(g.rir) && g.rir <= 1 ? 1.15 : 1.0;
    gymUnitsRaw += sets * baseWeight * intensityMult;
  }

  const swim_weighted_m = Math.round(swimWeightedM);
  const swim_units = round1(swimWeightedM / 100);
  const gym_units = round1(gymUnitsRaw);
  const total = round1(swim_units + gym_units);

  return {
    swim_weighted_m,
    swim_units,
    gym_upper_sets: gymUpperSets,
    gym_units,
    total,
    high: total >= threshold,
  };
}
