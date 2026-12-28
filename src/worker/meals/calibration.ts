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

export type CalibrationSource = 'photo' | 'text' | 'all';

/** Origen de la estimación: la voz se transcribe a texto, así que cuenta como texto. */
export const calibrationSource = (inputMode: string): Exclude<CalibrationSource, 'all'> =>
  inputMode === 'photo' ? 'photo' : 'text';

/**
 * Aceptación sin editar de gramos ya calibrados: grams ≈ ai_grams × cal_factor.
 * No es información nueva (repetiría el factor vigente y lo congelaría), así que no cuenta como muestra.
 */
export function isUneditedCalibrated(grams: number, aiGrams: number, calFactor: number | null): boolean {
  if (calFactor == null || !(aiGrams > 0)) return false;
  const proposed = aiGrams * calFactor;
  return Math.abs(grams - proposed) <= Math.max(1, proposed * 0.02);
}

type SampleRow = {
  user_id: string;
  food_id: string;
  input_mode: string;
  grams: number;
  ai_grams: number;
  cal_factor: number | null;
  grams_source?: string | null;
};

/** Agrupa muestras por (usuario, alimento, origen) y además 'all'; últimas WINDOW por grupo (vienen ordenadas, más recientes primero). */
export function groupSamples(
  rows: SampleRow[],
): Map<string, { user_id: string; food_id: string; source: CalibrationSource; ratios: number[] }> {
  const groups = new Map<string, { user_id: string; food_id: string; source: CalibrationSource; ratios: number[] }>();
  for (const r of rows) {
    if (isUneditedCalibrated(r.grams, r.ai_grams, r.cal_factor)) continue;
    // Un toque para toda la comida no dice nada fiable de cada alimento; una cuenta sin editar tampoco.
    if (r.grams_source === 'ajuste') continue;
    if (r.grams_source === 'cuenta' && isUneditedCalibrated(r.grams, r.ai_grams, 1)) continue;
    const ratio = r.grams / r.ai_grams;
    for (const source of [calibrationSource(r.input_mode), 'all'] as CalibrationSource[]) {
      const key = `${r.user_id}\u0000${r.food_id}\u0000${source}`;
      const g = groups.get(key) ?? { user_id: r.user_id, food_id: r.food_id, source, ratios: [] };
      if (g.ratios.length < WINDOW) g.ratios.push(ratio);
      groups.set(key, g);
    }
  }
  return groups;
}

/**
 * Recalcula `portion_calibration` desde lo que cada persona corrigió: compara `ai_grams` (lo que estimó la IA)
 * con `grams` (el valor final) en comidas hechas por texto, voz o foto, por origen (foto / texto) y combinado ('all').
 * Pasa un `userId` para limitarlo a una persona.
 */
export async function recalcPortionCalibration(db: Env['DB'], userId?: string): Promise<number> {
  const where = userId ? 'AND mi.user_id = ?' : '';
  // Ventana amplia en SQL (2×WINDOW por alimento) y recorte fino por origen en memoria.
  const rows = await db
    .prepare(
      `SELECT user_id, food_id, input_mode, grams, ai_grams, cal_factor, grams_source FROM (
       SELECT mi.user_id, mi.food_id, m.input_mode, mi.grams, mi.ai_grams, mi.cal_factor, mi.grams_source,
              ROW_NUMBER() OVER (PARTITION BY mi.user_id, mi.food_id ORDER BY m.eaten_at DESC, mi.id DESC) AS rn
         FROM meal_items mi JOIN meals m ON m.id = mi.meal_id AND m.user_id = mi.user_id
        WHERE mi.deleted_at IS NULL AND m.deleted_at IS NULL AND mi.food_id IS NOT NULL
          AND mi.ai_grams > 0 AND mi.grams > 0 AND m.input_mode IN ('text', 'voice', 'photo')
          -- Gramos estimados para otro alimento no enseñan nada de este.
          AND (mi.ai_name IS NULL OR mi.ai_food_id = mi.food_id)
          AND NOT EXISTS (SELECT 1 FROM calibration_resets cr
                           WHERE cr.user_id = mi.user_id AND cr.food_id = mi.food_id AND m.eaten_at <= cr.reset_at) ${where}
     ) WHERE rn <= ${WINDOW * 2}
     ORDER BY user_id, food_id, rn`,
    )
    .bind(...(userId ? [userId] : []))
    .all<SampleRow>();

  const upserts = [...groupSamples(rows.results).values()].flatMap((g) => {
    const c = calibrationFactor(g.ratios);
    return c
      ? [
          db
            .prepare(
              `INSERT INTO portion_calibration (user_id, food_id, source, factor, samples) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, food_id, source) DO UPDATE SET factor = excluded.factor, samples = excluded.samples`,
            )
            .bind(g.user_id, g.food_id, g.source, c.factor, c.samples),
        ]
      : [];
  });
  const stale = userId
    ? db.prepare('DELETE FROM portion_calibration WHERE user_id = ?').bind(userId)
    : db.prepare('DELETE FROM portion_calibration');
  await db.batch([stale, ...upserts]);
  return upserts.length;
}

/** Elige el factor para un origen: el propio si ya tiene muestras suficientes; si no, el combinado. */
export function pickCalibration(
  rows: { source: string; factor: number; samples: number }[],
  source: Exclude<CalibrationSource, 'all'>,
): { factor: number; samples: number } | null {
  const own = rows.find((r) => r.source === source);
  if (own && own.samples >= MIN_SAMPLES) return own;
  const all = rows.find((r) => r.source === 'all');
  return all && all.samples >= MIN_SAMPLES ? all : null;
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
  const rows = await scoped(db, userId).all<{
    food_id: string;
    name_es: string | null;
    factor: number;
    samples: number;
  }>(
    `SELECT pc.food_id, f.name_es, pc.factor, pc.samples
       FROM portion_calibration pc
       LEFT JOIN foods f ON f.id = pc.food_id
      WHERE pc.user_id = :uid AND pc.source = 'all'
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

/** Elimina (resetea) el factor de calibración de un alimento para un usuario (todos los orígenes). */
export async function deletePortionCalibration(db: Env['DB'], userId: string, foodId: string): Promise<boolean> {
  const q = scoped(db, userId);
  const [res] = await db.batch([
    q.stmt('DELETE FROM portion_calibration WHERE user_id = :uid AND food_id = ?', foodId),
    q.stmt(
      `INSERT INTO calibration_resets (user_id, food_id, reset_at) VALUES (:uid, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT (user_id, food_id) DO UPDATE SET reset_at = excluded.reset_at`,
      foodId,
    ),
  ]);
  return (res!.meta?.changes ?? 0) > 0;
}
