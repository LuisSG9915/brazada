import { fold, singular } from './food-query';
import type { FoodPortion } from './foods-api';

type CountFood = { portion_g: number | null; portion_label: string | null; portions: FoodPortion[] };

/** Unidades que "pieza" no puede sustituir: se miden por volumen, no se cuentan. */
const NOT_PIECES = new Set(['taza', 'plato', 'vaso', 'cucharada', 'cucharadita', 'litro']);

/** Recipientes y porciones servidas: contarlos no dice cuánto llevan, así que siguen siendo una estimación. */
const SERVING_VESSELS = new Set(['plato', 'platillo', 'taza', 'tazon', 'vaso', 'bowl', 'porcion', 'litro']);

const MASS = new Set(['g', 'gr', 'gramo', 'kg', 'kilo', 'oz']);
const VOLUME = new Set(['ml', 'l', 'cl']);

const unitKey = (unit: string) => singular(fold(unit.trim()));

export const isServingVessel = (unit: string | null | undefined): boolean =>
  !!unit && SERVING_VESSELS.has(unitKey(unit));

/**
 * "1/4 pieza" → cantidad 0.25 y unidad "pieza" (sin acentos y en singular); "1 1/2 taza" → 1.5.
 * `kind` distingue lo que se cuenta de lo que se mide en masa ("30 g") o volumen ("250 ml").
 * Sin ese formato: null.
 */
function parseLabel(label: string): { qty: number; unit: string; kind: 'count' | 'mass' | 'volume' } | null {
  const m = /^\s*(?:(\d+)\s+(\d+)\/(\d+)|(\d+)\/(\d+)|(\d+(?:[.,]\d+)?))\s*([^\s\d(]+)/.exec(label);
  if (!m) return null;
  const qty = m[1]
    ? Number(m[1]) + Number(m[2]) / Number(m[3])
    : m[4]
      ? Number(m[4]) / Number(m[5])
      : Number(m[6].replace(',', '.'));
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const unit = unitKey(m[7]);
  return { qty, unit, kind: MASS.has(unit) ? 'mass' : VOLUME.has(unit) ? 'volume' : 'count' };
}

/**
 * Gramos de "count unit" según las medidas del alimento, o null si no se puede contar
 * (entonces se usan los gramos que estimó la IA).
 */
export function gramsFromCount(
  count: number | null | undefined,
  unit: string | null | undefined,
  food: CountFood,
): number | null {
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0.25 || count > 20) return null;
  if (typeof unit !== 'string' || !unit.trim()) return null;
  const wanted = unitKey(unit);
  // Masa y volumen ya van en los gramos del modelo: no se cuentan.
  if (MASS.has(wanted) || VOLUME.has(wanted)) return null;

  // La porción por defecto va primero: entre medidas con la misma unidad gana ella.
  const measure = (label: string | null, grams: number | null) => {
    if (!label || typeof grams !== 'number' || !(grams > 0)) return null;
    const p = parseLabel(label);
    return p ? { ...p, grams } : null;
  };
  const def = measure(food.portion_label, food.portion_g);
  const measures = [def, ...food.portions.map((p) => measure(p.label, p.grams))].filter((m) => m !== null);

  const hit = measures.find((m) => m.kind === 'count' && m.unit === wanted);
  if (hit) return count * (hit.grams / hit.qty);

  // "pieza" es genérica: sirve la porción por defecto salvo que se mida por volumen.
  if (wanted === 'pieza' && def) {
    if (def.kind === 'mass') return count * def.grams; // "30 g": la porción entera es una pieza
    if (def.kind === 'count' && !NOT_PIECES.has(def.unit)) return count * (def.grams / def.qty);
  }
  return null;
}
