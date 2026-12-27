import { clampGrams } from './nutrition';

// Rango de kcal: el valor guardado es el central; el margen depende de dónde salieron los gramos.
// Los márgenes son supuestos de producto, no datos medidos.
export const GRAM_SOURCES = ['foto', 'texto', 'cuenta', 'ajuste', 'persona'] as const;
export type GramSource = (typeof GRAM_SOURCES)[number];

export type RangeItem = {
  kcal: number;
  grams: number;
  ai_grams?: number | null;
  ai_confidence?: number | null;
  cal_factor?: number | null;
  grams_source?: GramSource | null;
};
export type KcalRange = { mid: number; low: number; high: number };

/** Fracción de error hacia cada lado: [confianza ≥ 0.8, 0.5 a < 0.8, < 0.5 o sin dato]. */
export const GRAM_ERROR: Record<GramSource, [number, number, number]> = {
  foto: [0.35, 0.45, 0.5],
  texto: [0.25, 0.35, 0.5],
  cuenta: [0.2, 0.2, 0.2],
  ajuste: [0.2, 0.2, 0.2],
  persona: [0.1, 0.1, 0.1],
};
/** Tope cuando la app ya aprendió de esa persona (cal_factor). */
const CAL_FACTOR_MAX = 0.25;
const WIDE = 0.1;
/** Distancia a la meta (fracción de la meta) que todavía es "cerca". */
const NEAR_TARGET = 0.1;

/** Origen efectivo de los gramos; si alguien los editó, es `persona`. */
export function effectiveSource(i: RangeItem, inputMode?: string | null): GramSource {
  const hasAi = (i.ai_grams ?? 0) > 0;
  const source: GramSource = i.grams_source ?? (hasAi ? (inputMode === 'photo' ? 'foto' : 'texto') : 'persona');
  if (hasAi && (source === 'foto' || source === 'texto' || source === 'cuenta')) {
    // Lo propuesto se recorta al tope de gramos: 2500 g de la IA se guardan como 2000 g.
    const expected = clampGrams(i.ai_grams! * (i.cal_factor ?? 1)).grams;
    if (Math.abs(i.grams - expected) > Math.max(1, expected * 0.02)) return 'persona';
  }
  return source;
}

/** kcal absolutas hacia cada lado. */
export function itemError(i: RangeItem, inputMode?: string | null): number {
  const source = effectiveSource(i, inputMode);
  const c = i.ai_confidence;
  const col = c != null && c >= 0.8 ? 0 : c != null && c >= 0.5 ? 1 : 2;
  let frac = GRAM_ERROR[source][col];
  if (i.cal_factor != null && (source === 'foto' || source === 'texto')) frac = Math.min(frac, CAL_FACTOR_MAX);
  return i.kcal * frac;
}

/** Dentro de una comida los errores se suman: una foto mal leída falla en todo. */
export function mealError(items: RangeItem[], inputMode?: string | null): number {
  return items.reduce((s, i) => s + itemError(i, inputMode), 0);
}

export function toRange(mid: number, err: number): KcalRange {
  return { mid, low: Math.max(0, mid - err), high: mid + err };
}

/** Entre comidas unas fallan hacia arriba y otras hacia abajo: raíz de suma de cuadrados. */
export function dayRange(meals: { kcal: number; kcal_err?: number | null }[]): KcalRange | null {
  if (meals.length === 0 || meals.some((m) => m.kcal_err == null)) return null;
  const mid = meals.reduce((s, m) => s + m.kcal, 0);
  const err = Math.sqrt(meals.reduce((s, m) => s + m.kcal_err! ** 2, 0));
  return toRange(mid, err);
}

/** El 0.06 absorbe que kcal venga redondeada al entero (medio kcal × 10 % = 0.05) y el redondeo binario. */
export function isWide(r: KcalRange): boolean {
  return r.mid > 0 && r.high - r.mid > r.mid * WIDE + 0.06;
}

const roundTo = (n: number, step: number) => Math.round(n / step) * step;

export function rangeText(r: KcalRange): string {
  if (!isWide(r)) return String(Math.round(r.mid));
  const step = r.high < 1000 ? 10 : 50;
  const lo = roundTo(r.low, step);
  const hi = roundTo(r.high, step);
  return lo === hi ? String(Math.round(r.mid)) : `${lo}–${hi}`;
}

export function kcalLabel(r: KcalRange): string {
  return `${rangeText(r)} kcal`;
}

/** null = usar el texto actual. */
export function remainingLabel(target: number, r: KcalRange): string | null {
  if (!isWide(r) || r.low > target) return null;
  if (target <= r.high) {
    return Math.abs(r.mid - target) <= target * NEAR_TARGET
      ? 'Estás cerca de tu meta'
      : 'Puede que ya hayas llegado a tu meta';
  }
  const a = Math.max(0, roundTo(target - r.high, 50));
  const b = roundTo(target - r.low, 50);
  return a === b ? null : `Faltan entre ${a} y ${b} kcal`;
}
