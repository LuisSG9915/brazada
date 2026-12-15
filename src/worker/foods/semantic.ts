import type { Env } from '../env';
import { scoped } from '../db/scoped';
import { FOOD_COLS, type FoodHit } from './queries';
import { visibleFood } from './visibility';

/** Modelo de embeddings multilingüe (1024 dimensiones) usado para búsqueda semántica en español/México. */
export const FOOD_EMBEDDING_MODEL = '@cf/baai/bge-m3';
/** Umbral mínimo de similitud coseno para aceptar una coincidencia semántica. */
export const MIN_SEMANTIC_SCORE = 0.55;

export type EmbeddableFood = {
  id: string;
  name_es: string;
  aliases?: string | null;
  brand?: string | null;
  portion_label?: string | null;
  owner_user_id?: string | null;
};

/** Construye una representación textual rica del alimento para generar su embedding. */
export function buildFoodEmbeddingText(food: EmbeddableFood): string {
  const parts = [food.name_es, food.aliases, food.brand, food.portion_label]
    .map((s) => (s ?? '').trim())
    .filter((s) => s.length > 0);
  return parts.join(' | ');
}

function extractVector(raw: unknown): number[] | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = (raw as { data?: unknown }).data;
  if (!Array.isArray(data) || data.length === 0) return null;
  const first = Array.isArray(data[0]) ? data[0] : data;
  if (!Array.isArray(first) || first.length === 0) return null;
  const vec = first.map((v) => Number(v));
  return vec.every((v) => Number.isFinite(v)) ? vec : null;
}

/**
 * Genera el vector de embedding para un texto de alimento usando Workers AI (`@cf/baai/bge-m3`).
 * Degrada con seguridad devolviendo `null` si `ai` no está disponible o falla.
 */
export async function embedFoodText(ai: Ai | undefined | null, text: string): Promise<number[] | null> {
  const trimmed = text.normalize('NFC').trim();
  if (!ai || !trimmed) return null;
  try {
    const res = await (ai as { run: (model: string, input: unknown) => Promise<unknown> }).run(
      FOOD_EMBEDDING_MODEL,
      { text: [trimmed] },
    );
    return extractVector(res);
  } catch {
    return null;
  }
}

/**
 * Busca alimentos por similitud semántica en `env.FOODS_INDEX` e hidrata las filas visibles desde D1,
 * preservando el orden por score descendente. No-op seguro (`[]`) si Vectorize o AI no están disponibles.
 */
export async function searchFoodsSemantic(
  env: Pick<Env, 'DB' | 'AI' | 'FOODS_INDEX'>,
  query: string,
  limit = 10,
  userId?: string,
  minScore = MIN_SEMANTIC_SCORE,
): Promise<FoodHit[]> {
  if (!env.FOODS_INDEX || !env.AI) return [];
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const vector = await embedFoodText(env.AI, query);
  if (!vector) return [];

  let matches: VectorizeMatch[];
  try {
    const res = await env.FOODS_INDEX.query(vector, {
      topK: Math.min(50, Math.max(safeLimit * 2, safeLimit)),
      returnMetadata: 'none',
    });
    matches = res?.matches ?? [];
  } catch {
    return [];
  }

  const rankedIds: string[] = [];
  const seen = new Set<string>();
  for (const m of matches) {
    if (!m?.id || seen.has(m.id)) continue;
    if (typeof m.score === 'number' && m.score < minScore) continue;
    seen.add(m.id);
    rankedIds.push(m.id);
  }
  if (rankedIds.length === 0) return [];

  const placeholders = rankedIds.map(() => '?').join(', ');
  let rows: FoodHit[];
  if (userId) {
    rows = await scoped(env.DB, userId).all<FoodHit>(
      `SELECT ${FOOD_COLS} FROM foods f WHERE f.id IN (${placeholders}) AND ${visibleFood('f')}`,
      ...rankedIds,
    );
  } else {
    rows = (await env.DB.prepare(
      `SELECT f.id, f.name_es, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.fiber_g, f.sodium_mg, f.potassium_mg,
              f.magnesium_mg, f.calcium_mg, f.iron_mg, f.default_portion_g, f.portion_label,
              f.brand, f.barcode, f.review_status, f.portion_source, 'global' AS owner
         FROM foods f
        WHERE f.id IN (${placeholders})
          AND f.owner_user_id IS NULL
          AND (f.review_status IS NULL OR f.review_status = 'aprobado')`,
    ).bind(...rankedIds).all<FoodHit>()).results;
  }

  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered: FoodHit[] = [];
  for (const id of rankedIds) {
    const hit = byId.get(id);
    if (hit) {
      ordered.push(hit);
      if (ordered.length >= safeLimit) break;
    }
  }
  return ordered;
}

/**
 * Inserta o actualiza el embedding de un alimento en `env.FOODS_INDEX`.
 * No-op seguro (`false`) si Vectorize o AI no están disponibles o fallan.
 */
export async function upsertFoodEmbedding(
  env: Pick<Env, 'AI' | 'FOODS_INDEX'>,
  food: EmbeddableFood,
): Promise<boolean> {
  if (!env.FOODS_INDEX || !env.AI || !food.id) return false;
  const text = buildFoodEmbeddingText(food);
  if (!text) return false;
  const values = await embedFoodText(env.AI, text);
  if (!values) return false;
  try {
    const metadata: Record<string, VectorizeVectorMetadata> = { name_es: food.name_es };
    if (food.owner_user_id) metadata.owner_user_id = food.owner_user_id;
    await env.FOODS_INDEX.upsert([{ id: food.id, values, metadata }]);
    return true;
  } catch {
    return false;
  }
}

/** Alimentos por lote en cada pasada del backfill (bge-m3 acepta lotes de texto). */
export const EMBEDDING_BACKFILL_BATCH = 50;

/**
 * Backfill incremental: indexa en `FOODS_INDEX` los alimentos sin embedding o editados desde
 * su último embedding (incluye el catálogo base sembrado por migraciones). No-op sin Vectorize/AI.
 * Devuelve cuántos alimentos se indexaron.
 */
export async function backfillFoodEmbeddings(
  env: Pick<Env, 'DB' | 'AI' | 'FOODS_INDEX'>,
  batch = EMBEDDING_BACKFILL_BATCH,
): Promise<number> {
  if (!env.FOODS_INDEX || !env.AI) return 0;
  const { results: foods } = await env.DB.prepare(
    `SELECT f.id, f.name_es, f.aliases, f.brand, f.portion_label, f.owner_user_id, f.updated_at
       FROM foods f
       LEFT JOIN food_embeddings fe ON fe.food_id = f.id
      WHERE fe.food_id IS NULL OR fe.embedded_at < f.updated_at
      ORDER BY f.owner_user_id IS NOT NULL, f.rowid
      LIMIT ?`,
  ).bind(Math.max(1, Math.min(100, Math.floor(batch)))).all<EmbeddableFood & { updated_at: string }>();
  if (foods.length === 0) return 0;

  const items = foods
    .map((f) => ({ food: f, text: buildFoodEmbeddingText(f).normalize('NFC').trim() }))
    .filter((x) => x.text.length > 0);
  if (items.length === 0) return 0;

  let data: unknown;
  try {
    const res = await (env.AI as unknown as { run: (model: string, input: unknown) => Promise<unknown> }).run(
      FOOD_EMBEDDING_MODEL,
      { text: items.map((x) => x.text) },
    );
    data = (res as { data?: unknown })?.data;
  } catch {
    return 0;
  }
  if (!Array.isArray(data) || data.length !== items.length) return 0;

  const vectors: VectorizeVector[] = [];
  const done: typeof items = [];
  items.forEach((x, i) => {
    const raw = data as unknown[];
    const vec = Array.isArray(raw[i]) ? (raw[i] as unknown[]).map(Number) : null;
    if (!vec || vec.length === 0 || !vec.every((v) => Number.isFinite(v))) return;
    const metadata: Record<string, VectorizeVectorMetadata> = { name_es: x.food.name_es };
    if (x.food.owner_user_id) metadata.owner_user_id = x.food.owner_user_id;
    vectors.push({ id: x.food.id, values: vec, metadata });
    done.push(x);
  });
  if (vectors.length === 0) return 0;

  try {
    await env.FOODS_INDEX.upsert(vectors);
  } catch {
    return 0;
  }

  const now = new Date().toISOString();
  await env.DB.batch(
    done.map((x) =>
      env.DB.prepare(
        `INSERT INTO food_embeddings (food_id, embedded_at) VALUES (?, ?)
           ON CONFLICT(food_id) DO UPDATE SET embedded_at = excluded.embedded_at`,
      ).bind(x.food.id, now > x.food.updated_at ? now : x.food.updated_at),
    ),
  );
  return done.length;
}
