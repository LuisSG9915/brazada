import { scoped } from '../db/scoped';
import { visibleFood } from './visibility';
import type { PortionSource, ReviewStatus } from '../../shared/foods-api';

export type FoodHit = {
  id: string;
  name_es: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sodium_mg: number | null;
  potassium_mg: number | null;
  magnesium_mg: number | null;
  calcium_mg: number | null;
  iron_mg: number | null;
  default_portion_g: number | null;
  portion_label: string | null;
  owner: 'global' | 'mio';
  verified: number;
  brand: string | null;
  barcode: string | null;
  review_status: ReviewStatus | null;
  portion_source: PortionSource | null;
  /** JSON `[{label, grams}]` de `food_portions`, ordenado por `sort`; parsear con `parsePortions`. */
  portions: string | null;
};

/** Requiere `:uid` (usar con `scoped`). Un compartido pendiente u oculto visible solo lo ve su creador: es 'mio'. */
export const FOOD_COLS = `f.id, f.name_es, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.fiber_g, f.sodium_mg, f.potassium_mg,
  f.magnesium_mg, f.calcium_mg, f.iron_mg, f.default_portion_g, f.portion_label, f.verified,
  f.brand, f.barcode, f.review_status, f.portion_source,
  (SELECT json_group_array(json_object('label', p.label, 'grams', p.grams))
     FROM (SELECT label, grams FROM food_portions WHERE food_id = f.id ORDER BY sort) p) AS portions,
  CASE WHEN f.owner_user_id IS NULL AND (f.review_status IS NULL OR f.review_status = 'aprobado')
       THEN 'global' ELSE 'mio' END AS owner`;

export async function foodById(db: D1Database, userId: string, id: string) {
  return scoped(db, userId).first<FoodHit>(
    `SELECT ${FOOD_COLS} FROM foods f WHERE f.id = ? AND ${visibleFood('f')}`,
    id,
  );
}

/**
 * SQL: 1 si el ítem `mi` (con `foods f` unida por `mi.food_id`) es de un alimento, o de una receta con algún
 * ingrediente, sin sodio conocido. Se guarda como 0 en `meal_items`, así que una suma con él se queda corta.
 * Requiere `:uid`.
 */
export const SODIUM_UNKNOWN = `((mi.food_id IS NOT NULL AND f.sodium_mg IS NULL) OR EXISTS (
  SELECT 1 FROM recipe_items ri JOIN foods rf ON rf.id = ri.food_id
   WHERE ri.recipe_id = mi.recipe_id AND ri.user_id = :uid AND ri.deleted_at IS NULL AND rf.sodium_mg IS NULL))`;
