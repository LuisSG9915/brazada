import { addDays } from './dates';
import { weekdayIndex } from './training-profile';

/** TDEE adaptativo (spec §6.3). */
export const KCAL_PER_KG = 7700;
export const TREND_ALPHA = 0.1;
export const BLEND_NEW = 0.3;
export const MAX_WEEKLY_STEP_KCAL = 150;
export const MIN_LOGGED_DAYS = 5;
export const MIN_WEIGH_INS = 2;
/** Suelo de seguridad para un TDEE adaptativo: nunca se recomienda menos que esto. */
export const MIN_TDEE_KCAL = 1200;

/** Una estimación sin semanas nuevas deja de usarse a los 42 días, o antes si el peso cambió más de 5 %. */
export const TDEE_MAX_AGE_DAYS = 42;
export const TDEE_MAX_WEIGHT_CHANGE = 0.05;

export const tdeeStillValid = (trendKg: number | null | undefined, weightKg: number): boolean =>
  trendKg == null || trendKg <= 0 || Math.abs(weightKg - trendKg) / trendKg <= TDEE_MAX_WEIGHT_CHANGE;

export type Weight = { date: string; kg: number };

export const mondayOf = (date: string): string => addDays(date, -weekdayIndex(date));

/**
 * Peso de tendencia diario: se interpola linealmente entre pesajes, se mantiene el último
 * después del último pesaje y se suaviza con media móvil exponencial (α = 0.1).
 * Empieza el día del primer pesaje; antes no hay tendencia.
 */
export function trendSeries(weights: Weight[], to: string): Map<string, number> {
  const byDay = new Map<string, number>();
  for (const w of [...weights].sort((a, b) => a.date.localeCompare(b.date))) byDay.set(w.date, w.kg);
  const days = [...byDay.keys()].sort();
  const out = new Map<string, number>();
  if (days.length === 0 || days[0] > to) return out;

  let prev: Weight = { date: days[0], kg: byDay.get(days[0])! };
  let nextIdx = 1;
  let trend = prev.kg;
  out.set(prev.date, trend);
  for (let d = addDays(prev.date, 1); d <= to; d = addDays(d, 1)) {
    while (nextIdx < days.length && days[nextIdx] < d) {
      prev = { date: days[nextIdx], kg: byDay.get(days[nextIdx])! };
      nextIdx++;
    }
    let raw: number;
    if (byDay.has(d)) raw = byDay.get(d)!;
    else if (nextIdx < days.length) {
      const nxt = { date: days[nextIdx], kg: byDay.get(days[nextIdx])! };
      const span = (Date.parse(nxt.date) - Date.parse(prev.date)) / 86_400_000;
      const at = (Date.parse(d) - Date.parse(prev.date)) / 86_400_000;
      raw = prev.kg + ((nxt.kg - prev.kg) * at) / span;
    } else raw = prev.kg;
    if (byDay.has(d)) prev = { date: d, kg: raw };
    trend += TREND_ALPHA * (raw - trend);
    out.set(d, trend);
  }
  return out;
}

export const weekIsValid = (loggedDays: number, weighIns: number): boolean =>
  loggedDays >= MIN_LOGGED_DAYS && weighIns >= MIN_WEIGH_INS;

/** `tdee_medido = ingesta_promedio − (Δtendencia_kg × 7700) / días`. */
export function measuredTdee(intakeAvgKcal: number, trendStartKg: number, trendEndKg: number, days = 7): number {
  return intakeAvgKcal - ((trendEndKg - trendStartKg) * KCAL_PER_KG) / days;
}

/** `tdee_nuevo = 0.7 × anterior + 0.3 × medido`, limitado a ±150 kcal por semana. */
export function nextTdee(previous: number, measured: number): number {
  const blended = (1 - BLEND_NEW) * previous + BLEND_NEW * measured;
  const clamped = Math.min(previous + MAX_WEEKLY_STEP_KCAL, Math.max(previous - MAX_WEEKLY_STEP_KCAL, blended));
  return Math.round(Math.max(MIN_TDEE_KCAL, clamped));
}

/** Confianza según cuántas semanas válidas lleva la estimación. */
export function tdeeConfidence(validWeeks: number): 'baja' | 'media' | 'alta' {
  return validWeeks >= 6 ? 'alta' : validWeeks >= 3 ? 'media' : 'baja';
}
