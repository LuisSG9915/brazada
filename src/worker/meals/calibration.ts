import type { Env } from '../env';
import { scoped } from '../db/scoped';

/** Muestras mínimas por alimento para aplicar el factor (spec §5.1). */
export const MIN_SAMPLES = 5;
/** Solo se aprende de las últimas N comidas de cada alimento. */
const WINDOW = 30;
const FACTOR_MIN = 0.5;
const FACTOR_MAX = 2;
/** Razones fuera de este rango son errores de captura, no sesgo de la IA. */
const RATIO_MIN = 0.2;
const RATIO_MAX = 5;

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Factor = mediana de (gramos finales / estimación de la IA); la mediana resiste correcciones atípicas. */
export function calibrationFactor(ratios: number[]): { factor: number; samples: number } | null {
  const ok = ratios.filter((r) => Number.isFinite(r) && r >= RATIO_MIN && r <= RATIO_MAX);
  if (ok.length === 0) return null;
  const factor = Math.min(FACTOR_MAX, Math.max(FACTOR_MIN, median(ok)));
  return { factor: Math.round(factor * 1000) / 1000, samples: ok.length };
}

/**
 * Recalcula `portion_calibration` desde lo que cada persona corrigió: compara `ai_grams` (lo que estimó la IA)
 * con `grams` (el valor final) en comidas hechas por texto, voz o foto. Pasa un `userId` para limitarlo a una persona.
 */
export async function recalcPortionCalibration(db: Env['DB'], userId?: string): Promise<number> {
  const where = userId ? 'AND mi.user_id = ?' : '';
  const rows = await db.prepare(
    `SELECT user_id, food_id, ratio FROM (
       SELECT mi.user_id, mi.food_id, mi.grams / mi.ai_grams AS ratio,
              ROW_NUMBER() OVER (PARTITION BY mi.user_id, mi.food_id ORDER BY m.eaten_at DESC, mi.id DESC) AS rn
         FROM meal_items mi JOIN meals m ON m.id = mi.meal_id AND m.user_id = mi.user_id
        WHERE mi.deleted_at IS NULL AND m.deleted_at IS NULL AND mi.food_id IS NOT NULL
          AND mi.ai_grams > 0 AND mi.grams > 0 AND m.input_mode IN ('text', 'voice', 'photo') ${where}
     ) WHERE rn <= ${WINDOW}`,
  ).bind(...(userId ? [userId] : [])).all<{ user_id: string; food_id: string; ratio: number }>();

  const groups = new Map<string, { user_id: string; food_id: string; ratios: number[] }>();
  for (const r of rows.results) {
    const key = `${r.user_id}\u0000${r.food_id}`;
    const g = groups.get(key) ?? { user_id: r.user_id, food_id: r.food_id, ratios: [] };
    g.ratios.push(r.ratio);
    groups.set(key, g);
  }
  const upserts = [...groups.values()].flatMap((g) => {
    const c = calibrationFactor(g.ratios);
    return c ? [db.prepare(
      `INSERT INTO portion_calibration (user_id, food_id, factor, samples) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, food_id) DO UPDATE SET factor = excluded.factor, samples = excluded.samples`,
    ).bind(g.user_id, g.food_id, c.factor, c.samples)] : [];
  });
  const stale = userId
    ? db.prepare('DELETE FROM portion_calibration WHERE user_id = ?').bind(userId)
    : db.prepare('DELETE FROM portion_calibration');
  await db.batch([stale, ...upserts]);
  return upserts.length;
}

export type PortionCalibrationItem = {
  food_id: string;
  name_es: string;
  factor: number;
  samples: number;
  active: boolean;
};

/** Lista los factores de calibración de porciones de un usuario con el nombre del alimento. */
export async function listPortionCalibration(db: Env['DB'], userId: string): Promise<PortionCalibrationItem[]> {
  const rows = await scoped(db, userId).all<{ food_id: string; name_es: string | null; factor: number; samples: number }>(
    `SELECT pc.food_id, f.name_es, pc.factor, pc.samples
       FROM portion_calibration pc
       LEFT JOIN foods f ON f.id = pc.food_id
      WHERE pc.user_id = :uid
      ORDER BY pc.samples DESC, COALESCE(f.name_es, pc.food_id) ASC`,
  );
  return rows.map((r) => ({
    food_id: r.food_id,
    name_es: r.name_es ?? r.food_id,
    factor: r.factor,
    samples: r.samples,
    active: r.samples >= MIN_SAMPLES,
  }));
}

/** Elimina (resetea) el factor de calibración de un alimento para un usuario. */
export async function deletePortionCalibration(db: Env['DB'], userId: string, foodId: string): Promise<boolean> {
  const res = await scoped(db, userId)
    .stmt('DELETE FROM portion_calibration WHERE user_id = :uid AND food_id = ?', foodId)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}
