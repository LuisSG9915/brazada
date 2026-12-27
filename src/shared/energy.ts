import { addDays } from './dates';

/**
 * Estimación de energía del día (bienestar, no diagnóstico): combina VFC, FC en reposo,
 * sueño, índice de Hooper (estrés/fatiga) y ánimo contra una base personal de 28 días.
 * Función pura: quien llama lee el historial de su base de datos local.
 */

export type EnergyDay = {
  local_date: string;
  sleep_h?: number | null;
  resting_hr?: number | null;
  hrv_ms?: number | null;
  /** Ítems en escala Hooper (1 = muy bien … 7 = muy mal). */
  sleep_quality?: number | null;
  fatigue?: number | null;
  stress?: number | null;
  soreness?: number | null;
  /** Ánimo que reporta la persona (1 = muy mal … 5 = muy bien). */
  mood?: number | null;
};

export type EnergyLevel = 'alta' | 'normal' | 'baja';

export type EnergyResult = {
  /** false cuando no hay ningún dato utilizable del día: la tarjeta no muestra puntaje. */
  hasData: boolean;
  /** 0–100; null si `hasData` es false. */
  score: number | null;
  level: EnergyLevel | null;
  /** Explicación corta para la tarjeta (qué jala el puntaje hacia arriba o abajo). */
  notes: string[];
  /** true cuando aún no hay 5 días de VFC/FC en reposo para armar la base personal. */
  baseInsuficiente: boolean;
};

/** Ventana de la base personal y mínimo de muestras para usar VFC/FC en reposo. */
export const ENERGY_BASE_DAYS = 28;
export const ENERGY_MIN_SAMPLES = 5;

const WEIGHTS = { hrv: 0.3, rhr: 0.25, sleep: 0.25, checkin: 0.1, mood: 0.1 } as const;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
/** Rampa lineal de 0 a 100 entre `lo` y `hi` (acotada a los extremos). */
const ramp = (v: number, lo: number, hi: number) => clamp01((v - lo) / (hi - lo)) * 100;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function energyFor(today: EnergyDay | null | undefined, history: EnergyDay[]): EnergyResult {
  const noData: EnergyResult = { hasData: false, score: null, level: null, notes: [], baseInsuficiente: false };
  const date = today?.local_date;
  if (!date) return noData;

  const start = addDays(date, -ENERGY_BASE_DAYS);
  const prev = history.filter((d) => d && d.local_date >= start && d.local_date < date);
  const hrvValues = prev.map((d) => num(d.hrv_ms)).filter((v): v is number => v != null && v > 0);
  const rhrValues = prev.map((d) => num(d.resting_hr)).filter((v): v is number => v != null && v > 0);
  const hrvBase = mean(hrvValues);
  const rhrBase = mean(rhrValues);
  const baseInsuficiente = hrvValues.length < ENERGY_MIN_SAMPLES || rhrValues.length < ENERGY_MIN_SAMPLES;

  type Part = { weight: number; score: number };
  const parts: Part[] = [];
  const notes: string[] = [];

  // VFC contra la base personal: más VFC que tu base = mejor recuperado.
  const hrvToday = num(today.hrv_ms);
  if (hrvToday != null && hrvToday > 0) {
    if (hrvBase != null && hrvValues.length >= ENERGY_MIN_SAMPLES) {
      const ratio = hrvToday / hrvBase;
      parts.push({ weight: WEIGHTS.hrv, score: ramp(ratio, 0.75, 1.25) });
      if (ratio >= 1.1) notes.push('VFC por encima de tu base');
      else if (ratio <= 0.9) notes.push('VFC por debajo de tu base');
    }
  }

  // FC en reposo contra la base: menos FC en reposo que tu base = mejor.
  const rhrToday = num(today.resting_hr);
  if (rhrToday != null && rhrToday > 0) {
    if (rhrBase != null && rhrValues.length >= ENERGY_MIN_SAMPLES) {
      parts.push({ weight: WEIGHTS.rhr, score: ramp(rhrBase / rhrToday, 0.9, 1.1) });
      if (rhrToday <= rhrBase * 0.95) notes.push('FC en reposo más baja de lo normal');
      else if (rhrToday >= rhrBase * 1.05) notes.push('FC en reposo más alta de lo normal');
    }
  }

  if (baseInsuficiente && (hrvToday != null || rhrToday != null)) {
    notes.push('Aún no hay historial suficiente del reloj para tu base personal');
  }

  // Sueño: de 4 h (0) a 8 h o más (100).
  const sleepH = num(today.sleep_h);
  if (sleepH != null && sleepH > 0) {
    parts.push({ weight: WEIGHTS.sleep, score: ramp(sleepH, 4, 8) });
    if (sleepH < 6) notes.push('Dormiste poco');
    else if (sleepH < 7) notes.push('Sueño regular');
  }

  // Check-in (ítems Hooper 1–7): el promedio manda; menos es mejor.
  const items = [num(today.sleep_quality), num(today.fatigue), num(today.stress), num(today.soreness)].filter(
    (v): v is number => v != null && v >= 1 && v <= 7,
  );
  if (items.length > 0) {
    const avg = items.reduce((a, b) => a + b, 0) / items.length;
    parts.push({ weight: WEIGHTS.checkin, score: clamp01((7 - avg) / 6) * 100 });
    if (avg >= 5.5) notes.push('Estrés o fatiga altos');
  }

  // Ánimo reportado (1–5).
  const mood = num(today.mood);
  if (mood != null && mood >= 1 && mood <= 5) {
    parts.push({ weight: WEIGHTS.mood, score: clamp01((mood - 1) / 4) * 100 });
    if (mood <= 2) notes.push('Ánimo bajo');
  }

  if (parts.length === 0) return { ...noData, baseInsuficiente };

  const wSum = parts.reduce((a, p) => a + p.weight, 0);
  const score = Math.round(parts.reduce((a, p) => a + p.weight * p.score, 0) / wSum);
  const level: EnergyLevel = score >= 65 ? 'alta' : score >= 40 ? 'normal' : 'baja';
  return { hasData: true, score, level, notes: notes.slice(0, 3), baseInsuficiente };
}
