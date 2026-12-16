import { scoped, SYNC_TABLES, type SyncTable } from '../db/scoped';
import { visibleFood } from '../foods/visibility';
import { ENTITY_SCHEMAS, ENTITY_TABLE, isIsoDateTime, type EntityName, type Mutation } from '../../shared/entities';
import { localDate } from '../../shared/dates';
import { NUTRIENT_KEYS, nutrientsFor, recipePer100, type NutrientKey } from '../../shared/nutrition';
import { srpe, hooper } from '../../shared/load';
import { exerciseKcalNet } from '../../shared/targets';
import { DEVICE_METRICS, mergeWatchWorkouts } from '../workouts/merge';

export type Rejection = { id: string; reason: string };
type Row = Record<string, unknown>;

class Reject extends Error {
  constructor(public reason: string) { super(reason); }
}

/** Tabla padre de cada entidad hija: [columna, tabla]. */
const PARENTS: Partial<Record<EntityName, [string, SyncTable][]>> = {
  meal_item: [['meal_id', 'meals'], ['recipe_id', 'recipes']],
  recipe_item: [['recipe_id', 'recipes']],
  swim_set: [['workout_id', 'workouts']],
  gym_set: [['workout_id', 'workouts']],
};

/** Clave de la fila: (tabla, condición SQL sobre la clave, parámetros). */
function keyOf(entity: EntityName, id: string) {
  if (entity === 'wellness') return { where: 'user_id = :uid AND local_date = ?', params: [id] };
  if (entity === 'profile') return { where: 'user_id = :uid', params: [] as unknown[] };
  return { where: 'id = ?', params: [id] };
}

export async function applyMutations(
  db: D1Database, userId: string, muts: Mutation[],
): Promise<{ applied: string[]; rejected: Rejection[] }> {
  const applied: string[] = [];
  const rejected: Rejection[] = [];
  for (const m of muts) {
    try {
      await applyOne(db, userId, m);
      applied.push(m.id);
    } catch (e) {
      if (e instanceof Reject) rejected.push({ id: m.id, reason: e.reason });
      else if (isConstraintError(e)) rejected.push({ id: m.id, reason: 'conflicto' });
      else {
        // Transitorio (red, límites de D1…): falla la petición entera para que el cliente conserve
        // la cola y reintente; reintentar es seguro porque LWW hace no-op lo ya aplicado.
        console.error('sync: error no clasificado', m.entity, m.id, e);
        throw e;
      }
    }
  }
  return { applied, rejected };
}

/** Violación de restricción de SQLite: determinista, reintentar no ayuda. */
const isConstraintError = (e: unknown) => e instanceof Error && /SQLITE_CONSTRAINT|constraint failed/i.test(e.message);

async function applyOne(db: D1Database, userId: string, m: Mutation) {
  const entity = m.entity as string;
  if (!Object.hasOwn(ENTITY_TABLE, entity)) throw new Reject('entidad_desconocida');
  const name = entity as EntityName;
  const table = ENTITY_TABLE[name];
  if (typeof m.id !== 'string' || m.id === '' || m.id.length > 64
    || typeof m.updated_at !== 'string' || !isIsoDateTime(m.updated_at)
    || (m.op !== 'upsert' && m.op !== 'delete')) throw new Reject('datos_invalidos');
  if (name === 'profile' && (m.id !== 'profile' || m.op === 'delete')) throw new Reject('datos_invalidos');
  const db_ = scoped(db, userId);

  // Existencia, propiedad y last-write-wins
  const key = keyOf(name, m.id);
  const sel = `SELECT updated_at, user_id FROM ${table} WHERE ${key.where.replace(':uid', '?')}`;
  const existing = await db.prepare(sel)
    .bind(...(key.where.includes(':uid') ? [userId, ...key.params] : key.params))
    .first<{ updated_at: string; user_id: string }>();
  if (existing && existing.user_id !== userId) throw new Reject('id_ajeno');

  if (m.op === 'delete') {
    if (!existing || m.updated_at <= existing.updated_at) return;
    await db_.run(
      `UPDATE ${table} SET deleted_at = ${SQL_NOW}, updated_at = ?, synced_at = ${SQL_NOW}
       WHERE ${key.where} AND user_id = :uid AND updated_at < ?`,
      m.updated_at, ...key.params, m.updated_at,
    );
    return;
  }

  const schema = ENTITY_SCHEMAS[name] as unknown as import('zod').ZodObject;
  const parsed = schema.safeParse({ ...m.data, updated_at: m.updated_at });
  if (!parsed.success) throw new Reject('datos_invalidos');
  const data = parsed.data as Row;
  if (name === 'wellness' && data.local_date !== m.id) throw new Reject('datos_invalidos');
  if (name !== 'wellness' && name !== 'profile' && data.id !== m.id) throw new Reject('datos_invalidos');

  if (existing && m.updated_at <= existing.updated_at) return;

  // Padres y referencias a catálogos
  for (const [col, ptable] of PARENTS[name] ?? []) {
    const pid = data[col];
    if (pid == null) continue;
    const p = await db.prepare(`SELECT user_id FROM ${ptable} WHERE id = ?`).bind(pid).first<{ user_id: string }>();
    if (!p) throw new Reject('padre_inexistente');
    if (p.user_id !== userId) throw new Reject('padre_ajeno');
  }
  if ((name === 'meal_item' || name === 'recipe_item') && data.food_id != null) {
    const f = await db_.first(`SELECT id FROM foods WHERE id = ? AND ${visibleFood()}`, data.food_id);
    if (!f) throw new Reject('alimento_inexistente');
  }
  if (name === 'gym_set') {
    const x = await db_.first('SELECT id FROM exercises WHERE id = ? AND (owner_user_id IS NULL OR owner_user_id = :uid)', data.exercise_id);
    if (!x) throw new Reject('ejercicio_inexistente');
  }

  await derive(db, userId, name, data);

  await upsertRow(db, userId, name, data);

  // Sesión guiada con hora real: fusionarla con el entreno del reloj si ya llegó.
  if (name === 'workout' && data.started_at && data.source === 'manual') {
    await mergeWatchWorkouts(db, userId, [String(data.local_date)]);
  }
}

/** Marca de tiempo de servidor en SQL (mismo formato que toISOString): sigue el orden de commit. */
export const SQL_NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/** Columnas que un cliente antiguo (o una pantalla que no las conoce) no debe borrar al mandar null. */
const KEEP_IF_NULL: Partial<Record<EntityName, string[]>> = {
  profile: ['mascot_name', 'detail_mode', 'movement_profile', 'allergies', 'conditions', 'medications'],
  recipe: ['is_combo'],
  // Al editar una comida, una pantalla que no conoce estos datos manda null y no debe borrarlos.
  meal_item: ['cal_factor', 'grams_source', 'ai_name', 'ai_food_id'],
  wellness: [
    'sleep_h', 'bed_time', 'wake_time', 'resting_hr', 'hrv_ms',
    'deep_min', 'rem_min', 'light_min', 'awake_min', 'awakenings', 'sleep_stages',
  ],  // Métricas del reloj (fusión o ingesta): una pantalla que no las conoce manda null y no debe borrarlas.
  workout: [...DEVICE_METRICS],
};

/**
 * Escribe la fila en una sola sentencia que garantiza propiedad y LWW:
 * el DO UPDATE solo actúa si la fila es del mismo usuario y su updated_at es menor.
 */
export async function upsertRow(db: D1Database, userId: string, name: EntityName, data: Row) {
  const table = ENTITY_TABLE[name];
  const schema = ENTITY_SCHEMAS[name] as unknown as import('zod').ZodObject;
  const cols = Object.keys(schema.shape).filter((k) => k !== 'deleted_at');
  const hasDeleted = name !== 'profile';
  const allCols = [...cols, ...(hasDeleted ? ['deleted_at'] : []), 'user_id', 'synced_at'];
  const placeholders = allCols.map((c) => (c === 'synced_at' ? SQL_NOW : '?'));
  const vals = [...cols.map((k) => data[k] ?? null), ...(hasDeleted ? [null] : []), userId];
  const pk = name === 'wellness' ? 'user_id, local_date' : name === 'profile' ? 'user_id' : 'id';
  const noUpdate = [...pk.split(', '), 'user_id'];
  const keep = KEEP_IF_NULL[name] ?? [];
  const updates = allCols.filter((c) => !noUpdate.includes(c))
    .map((c) => (keep.includes(c) ? `${c} = COALESCE(excluded.${c}, ${table}.${c})` : `${c} = excluded.${c}`)).join(', ');
  const res = await db.prepare(
    `INSERT INTO ${table} (${allCols.join(', ')}) VALUES (${placeholders.join(', ')})
     ON CONFLICT(${pk}) DO UPDATE SET ${updates}
     WHERE ${table}.user_id = excluded.user_id AND ${table}.updated_at < excluded.updated_at`,
  ).bind(...vals).run();
  if (res.meta.changes === 0 && name !== 'wellness' && name !== 'profile') {
    // Sin cambios: o perdió LWW (válido) o la fila es de otro usuario (carrera tras la lectura previa).
    const cur = await db.prepare(`SELECT user_id FROM ${table} WHERE id = ?`).bind(data.id).first<{ user_id: string }>();
    if (cur && cur.user_id !== userId) throw new Reject('id_ajeno');
  }
}

const FOOD_COLS = NUTRIENT_KEYS.join(', ');

async function derive(db: D1Database, userId: string, name: EntityName, data: Row) {
  const s = scoped(db, userId);
  if (name === 'meal') {
    const eatenAt = String(data.eaten_at ?? '');
    if (!isIsoDateTime(eatenAt)) throw new Reject('datos_invalidos');
    const u = await s.first<{ tz: string }>('SELECT tz FROM users WHERE id = :uid');
    try {
      data.local_date = localDate(eatenAt, u?.tz ?? 'America/Mexico_City');
    } catch (e) {
      if (e instanceof RangeError) throw new Reject('datos_invalidos');
      throw e;
    }
  } else if (name === 'meal_item') {
    const grams = Number(data.grams);
    let n: Record<NutrientKey, number>;
    if (data.recipe_id != null) {
      const rec = await s.first<{ yield_g: number }>('SELECT yield_g FROM recipes WHERE id = ? AND user_id = :uid', data.recipe_id);
      if (!rec) throw new Reject('padre_inexistente');
      const items = await s.all<Row>(
        `SELECT ri.grams AS ri_grams, ${NUTRIENT_KEYS.map((k) => `f.${k} AS ${k}`).join(', ')}
         FROM recipe_items ri JOIN foods f ON f.id = ri.food_id
         WHERE ri.recipe_id = ? AND ri.user_id = :uid AND ri.deleted_at IS NULL`, data.recipe_id);
      const per100 = recipePer100(items.map((r) => ({ per100: r as Partial<Record<NutrientKey, number | null>>, grams: Number(r.ri_grams) })), rec.yield_g);
      n = nutrientsFor(per100, grams);
    } else {
      const f = await s.first<Row>(`SELECT ${FOOD_COLS} FROM foods WHERE id = ? AND ${visibleFood()}`, data.food_id);
      if (!f) throw new Reject('alimento_inexistente');
      n = nutrientsFor(f as Partial<Record<NutrientKey, number | null>>, grams);
    }
    Object.assign(data, n);
  } else if (name === 'workout') {
    const rpe = data.rpe as number | null | undefined;
    if (rpe == null) {
      data.load_srpe = null;
      data.kcal_net = null;
      return;
    }
    data.load_srpe = srpe(rpe, Number(data.duration_min));
    const w = await s.first<{ weight_kg: number }>(
      `SELECT weight_kg FROM body_metrics WHERE user_id = :uid AND deleted_at IS NULL AND weight_kg IS NOT NULL
       AND local_date <= ? ORDER BY local_date DESC, updated_at DESC LIMIT 1`, data.local_date);
    data.kcal_net = w
      ? exerciseKcalNet({
        kind: data.kind as 'swim' | 'gym' | 'other', rpe, durationMin: Number(data.duration_min),
        movingMin: data.moving_min as number | null | undefined, stroke: data.stroke as string | null | undefined,
        activity: data.activity as string | null | undefined,
      }, w.weight_kg)
      : null;
  } else if (name === 'wellness') {
    try {
      data.hooper = hooper(data as Parameters<typeof hooper>[0]);
    } catch (e) {
      if (e instanceof RangeError) throw new Reject('datos_invalidos');
      throw e;
    }
  }
}

const NAME_BY_TABLE = Object.fromEntries(
  (Object.entries(ENTITY_TABLE) as [EntityName, SyncTable][]).map(([e, t]) => [t, e]),
) as Record<SyncTable, EntityName>;

export async function changesSince(
  db: D1Database, userId: string, cursor: string | null,
): Promise<{ changes: { entity: EntityName; data: Row }[]; cursor: string }> {
  const s = scoped(db, userId);
  const changes: { entity: EntityName; data: Row; at: string }[] = [];
  let max = cursor;
  for (const table of SYNC_TABLES) {
    const rows = cursor === null
      ? await s.all<Row>(`SELECT * FROM ${table} WHERE user_id = :uid AND synced_at IS NOT NULL ORDER BY synced_at`)
      : await s.all<Row>(`SELECT * FROM ${table} WHERE user_id = :uid AND synced_at >= ? ORDER BY synced_at`, cursor);
    for (const r of rows) {
      const at = String(r.synced_at);
      const { user_id: _u, synced_at: _s, ...data } = r;
      changes.push({ entity: NAME_BY_TABLE[table], data, at });
      if (max === null || at > max) max = at;
    }
  }
  return { changes: changes.map(({ entity, data }) => ({ entity, data })), cursor: max ?? '' };
}
