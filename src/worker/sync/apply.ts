import { habitLogId } from '../../shared/habits';
import { scoped, SYNC_TABLES, type SyncTable } from '../db/scoped';
import { ageFromBirthDate, bmiOf, edPositiveLocked } from '../../shared/safety';
import { visibleFood } from '../foods/visibility';
import {
  ENTITY_SCHEMAS,
  ENTITY_TABLE,
  KEEP_IF_NULL,
  isIsoDateTime,
  type EntityName,
  type Mutation,
} from '../../shared/entities';
import { dayStatusId } from '../../shared/entity-constants';
import { addDays, localDate } from '../../shared/dates';
import { NUTRIENT_KEYS, nutrientsFor, recipePer100, type NutrientKey } from '../../shared/nutrition';
import { hooper } from '../../shared/load';
import { workoutDerived } from '../workouts/derive';
import {
  absorbLinked,
  mergeWatchWorkouts,
  resendWatch,
  reviveWatch,
  separateWatch,
  validWatchId,
} from '../workouts/merge';
import { goalSafetyError, isBodyGoal, type Goal } from '../../shared/goals';
import { hasPregnancyOrLactation, parseConditions } from '../../shared/clinical';
import { hasHealthConsent, CONSENT_REQUIRED } from '../consent';

export type Rejection = { id: string; reason: string };
type Row = Record<string, unknown>;

class Reject extends Error {
  constructor(public reason: string) {
    super(reason);
  }
}

/** Tabla padre de cada entidad hija: [columna, tabla]. */
const PARENTS: Partial<Record<EntityName, [string, SyncTable][]>> = {
  meal_item: [
    ['meal_id', 'meals'],
    ['recipe_id', 'recipes'],
  ],
  recipe_item: [['recipe_id', 'recipes']],
  medication_log: [['medication_id', 'medications']],
  habit_log: [['habit_id', 'habits']],
  swim_set: [['workout_id', 'workouts']],
  gym_set: [['workout_id', 'workouts']],
};

/** Clave de la fila: (tabla, condición SQL sobre la clave, parámetros). */
function keyOf(entity: EntityName, id: string) {
  if (entity === 'wellness') return { where: 'user_id = :uid AND local_date = ?', params: [id] };
  if (entity === 'profile') return { where: 'user_id = :uid', params: [] as unknown[] };
  if (entity === 'day_status') return { where: 'user_id = :uid AND id = ?', params: [id] };
  return { where: 'id = ?', params: [id] };
}

type MutationCtx = {
  healthConsent?: boolean;
  userTz?: string;
  /** Entrenos que la persona quita en este mismo envío: no se reviven al separar o quitar el que tenían unido. */
  removed?: Set<string>;
  /** Hora con que quedó un cambio que venía del futuro: el teléfono debe corregir la suya. */
  clipped?: { entity: EntityName; id: string; updated_at: string }[];
};

export async function applyMutations(
  db: D1Database,
  userId: string,
  muts: Mutation[],
): Promise<{
  applied: string[];
  rejected: Rejection[];
  stale: { entity: EntityName; id: string }[];
  clipped: { entity: EntityName; id: string; updated_at: string }[];
}> {
  const applied: string[] = [];
  const rejected: Rejection[] = [];
  /** Mutaciones que perdieron el last-write-wins: el cliente debe recibir la fila ganadora para no quedar desalineado. */
  const stale: { entity: EntityName; id: string }[] = [];
  const clipped: NonNullable<MutationCtx['clipped']> = [];
  const ctx: MutationCtx = {
    clipped,
    removed: new Set(muts.flatMap((m) => (m.entity === 'workout' && m.op === 'delete' ? [m.id] : []))),
  };
  for (const m of muts) {
    try {
      if ((await applyOne(db, userId, m, ctx)) === 'stale') stale.push({ entity: m.entity as EntityName, id: m.id });
      applied.push(m.id);
    } catch (e) {
      if (e instanceof Reject) {
        rejected.push({ id: m.id, reason: e.reason });
        // El teléfono descarta la meta rechazada: si aquí hay una versión anterior, debe recuperarla.
        if ((m.entity === 'goal' || m.entity === 'week_goal') && e.reason !== CONSENT_REQUIRED)
          stale.push({ entity: m.entity, id: m.id });
      } else if (isConstraintError(e)) rejected.push({ id: m.id, reason: 'conflicto' });
      else {
        // Transitorio (red, límites de D1…): falla la petición entera para que el cliente conserve
        // la cola y reintente; reintentar es seguro porque LWW hace no-op lo ya aplicado.
        console.error('sync: error no clasificado', m.entity, m.id, e);
        throw e;
      }
    }
  }
  return { applied, rejected, stale, clipped };
}

/** Violación de restricción de SQLite: determinista, reintentar no ayuda. */
const isConstraintError = (e: unknown) => e instanceof Error && /SQLITE_CONSTRAINT|constraint failed/i.test(e.message);

/** Entidades de salud sensible (LFPDPPP/GDPR art. 9). */
const HEALTH_ENTITIES = new Set<EntityName>([
  'wellness',
  'cycle_log',
  'body_metric',
  'medication',
  'medication_log',
  'habit',
  'habit_log',
  'practice_log',
]);

/** Margen de reloj que se tolera hacia el futuro; más allá se recorta al presente (un teléfono adelantado no gana todos los conflictos). */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;

async function applyOne(db: D1Database, userId: string, m: Mutation, ctx: MutationCtx): Promise<'stale' | undefined> {
  const entity = m.entity as string;
  if (!Object.hasOwn(ENTITY_TABLE, entity)) throw new Reject('entidad_desconocida');
  const name = entity as EntityName;
  const table = ENTITY_TABLE[name];
  if (
    typeof m.id !== 'string' ||
    m.id === '' ||
    m.id.length > 64 ||
    typeof m.updated_at !== 'string' ||
    !isIsoDateTime(m.updated_at) ||
    (m.op !== 'upsert' && m.op !== 'delete')
  )
    throw new Reject('datos_invalidos');
  const maxAt = new Date(Date.now() + MAX_CLOCK_SKEW_MS).toISOString();
  if (m.updated_at > maxAt) {
    m = { ...m, updated_at: maxAt };
    ctx.clipped?.push({ entity: name, id: m.id, updated_at: maxAt });
  }
  if (name === 'profile' && (m.id !== 'profile' || m.op === 'delete')) throw new Reject('datos_invalidos');
  // Datos sensibles de salud: sin consentimiento expreso no se tratan (la app lo pide antes; esto es la red de seguridad).
  const isHealth =
    HEALTH_ENTITIES.has(name) || (name === 'goal' && ['weight', 'measure'].includes(String(m.data?.kind)));
  if (isHealth && m.op === 'upsert') {
    if (ctx.healthConsent === undefined) ctx.healthConsent = await hasHealthConsent(db, userId);
    if (!ctx.healthConsent) throw new Reject(CONSENT_REQUIRED);
  }
  const db_ = scoped(db, userId);

  // Existencia, propiedad y last-write-wins
  const key = keyOf(name, m.id);
  const sel = `SELECT updated_at, user_id FROM ${table} WHERE ${key.where.replace(':uid', '?')}`;
  const existing = await db
    .prepare(sel)
    .bind(...(key.where.includes(':uid') ? [userId, ...key.params] : key.params))
    .first<{ updated_at: string; user_id: string }>();
  if (existing && existing.user_id !== userId) throw new Reject('id_ajeno');

  if (m.op === 'delete') {
    if (!existing) return;
    if (m.updated_at <= existing.updated_at) return 'stale';
    // Ese teléfono aún veía los dos y quitó el suyo por repetido: el del reloj, ya unido, no debe perderse con él.
    const known = name === 'workout' && m.data && 'watch_id' in m.data ? { id: m.data.watch_id } : null;
    const link = known && (await watchIdOf(db, userId, m.id));
    if (known && link && link !== known.id && !ctx.removed?.has(link)) await reviveWatch(db, userId, link);
    await db_.run(
      `UPDATE ${table} SET deleted_at = ${SQL_NOW}, updated_at = ?, synced_at = ${SQL_NOW}
       WHERE ${key.where} AND user_id = :uid AND updated_at < ?`,
      m.updated_at,
      ...key.params,
      m.updated_at,
    );
    return;
  }

  const schema = ENTITY_SCHEMAS[name] as unknown as import('zod').ZodObject;
  const parsed = schema.safeParse({ ...m.data, updated_at: m.updated_at });
  if (!parsed.success) throw new Reject('datos_invalidos');
  const data = parsed.data as Row;
  if (name === 'wellness' && data.local_date !== m.id) throw new Reject('datos_invalidos');
  if (name !== 'wellness' && name !== 'profile' && data.id !== m.id) throw new Reject('datos_invalidos');

  if (name === 'day_status' && data.id !== dayStatusId(String(data.local_date))) throw new Reject('datos_invalidos');

  if (name === 'habit_log' && data.id !== habitLogId(String(data.habit_id), String(data.local_date)))
    throw new Reject('datos_invalidos');

  /** Unión que la persona deshizo. Se nombra: un `watch_id` vacío de un teléfono atrasado no separa otra. */
  const unlink =
    name === 'workout' && data.watch_id === '' && typeof m.data?.unlink === 'string' ? m.data.unlink : null;

  if (existing && m.updated_at <= existing.updated_at) {
    // Perdió el last-write-wins. En bienestar, el reloj (ingesta) pudo adelantar la fila sin saber de lo que la persona
    // capturó sin conexión: se rescatan sus campos manuales donde el servidor aún no tiene valor.
    if (name === 'wellness') await fillWellnessManualGaps(db, userId, data);
    // Lo mismo con «es el mismo que marcó tu reloj»: ese teléfono ya ocultó el del reloj.
    if (name === 'workout' && data.watch_id) await rescueWatchLink(db, userId, String(data.id), data.watch_id);
    else if (unlink && unlink === (await watchIdOf(db, userId, String(data.id))))
      await separateWatch(db, userId, String(data.id), unlink);
    return 'stale';
  }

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
  if (name === 'gym_set' || (name === 'goal' && data.exercise_id != null)) {
    const x = await db_.first(
      'SELECT id FROM exercises WHERE id = ? AND (owner_user_id IS NULL OR owner_user_id = :uid)',
      data.exercise_id,
    );
    if (!x) throw new Reject('ejercicio_inexistente');
  }

  if (name === 'goal') await checkGoal(db, userId, data as unknown as Goal);

  let linkedNow = false;
  let unlinked: string | null = null;
  if (name === 'workout' && data.watch_id != null) {
    const cur = await watchIdOf(db, userId, String(data.id));
    if (data.watch_id === '') {
      if (cur && cur === unlink) unlinked = cur;
      else if (cur) data.watch_id = cur;
    } else if (!cur) {
      linkedNow = true;
      data.watch_id = await validWatchId(db, userId, String(data.id), data.watch_id);
    } else if (cur !== data.watch_id) {
      await resendWatch(db, userId, data.watch_id);
      data.watch_id = cur;
    }
  }

  const manual = name === 'wellness' ? await wellnessManual(db, userId, data, m.data?.manual) : null;

  await derive(db, userId, name, data, ctx);

  // Antes de guardar: si la petición se corta aquí, el reintento lo repite.
  if (unlinked && !ctx.removed?.has(unlinked)) await reviveWatch(db, userId, unlinked);
  // Corregir un entreno puede dejar una meta sin cumplir: solo entonces se borra `completed_at`, y hay que pedirlo.
  await upsertRow(
    db,
    userId,
    name,
    data,
    name === 'goal' && m.data?.reopen === true
      ? []
      : unlinked
        ? ['title']
        : manual
          ? KEEP_IF_NULL.wellness!.filter((c) => !manual.sent.includes(c) || data[c] != null)
          : undefined,
  );
  if (manual)
    await db_.run('UPDATE wellness SET manual_cols = ? WHERE user_id = :uid AND local_date = ?', manual.cols, m.id);
  // Si el lote actualiza el perfil (p. ej. otorga consentimiento), invalidar la caché para las siguientes mutaciones.
  if (name === 'profile') ctx.healthConsent = undefined;

  // Sesión guiada con hora real: fusionarla con el entreno del reloj si ya llegó.
  if (name === 'workout' && data.started_at && data.source === 'manual') {
    await mergeWatchWorkouts(db, userId, [String(data.local_date)]);
  }
  if (name === 'workout') {
    await absorbLinked(db, userId, 'own', [String(data.id)], { first: linkedNow });
    // Un teléfono atrasado puede reescribir, y así revivir, el del reloj que ya se unió a otro.
    if (data.external_id != null) await absorbLinked(db, userId, 'watch', [String(data.id)]);
  }
}

/** Seguridad de las metas corporales. Solo al crear o cambiar la meta: cumplirla nunca se rechaza por un bloqueo posterior. */
async function checkGoal(db: D1Database, userId: string, g: Goal): Promise<void> {
  const s = scoped(db, userId);
  const prev = await s.first<Goal>('SELECT * FROM goals WHERE user_id = :uid AND id = ?', g.id);
  if (prev && prev.kind !== g.kind) throw new Reject('datos_invalidos');
  if (!isBodyGoal(g.kind)) return;
  const same = (k: 'metric' | 'target_value' | 'start_value' | 'target_date') => (prev?.[k] ?? null) === (g[k] ?? null);
  if (prev && !prev.deleted_at && same('metric') && same('target_value') && same('start_value') && same('target_date'))
    return;
  const latest = async (col: string) =>
    (
      await s.first<{ v: number }>(
        `SELECT ${col} AS v FROM body_metrics WHERE user_id = :uid AND deleted_at IS NULL AND ${col} IS NOT NULL ORDER BY local_date DESC, updated_at DESC LIMIT 1`,
      )
    )?.v ?? null;
  const [u, p, weightKg] = await Promise.all([
    s.first<{ tz: string }>('SELECT tz FROM users WHERE id = :uid'),
    s.first<{
      birth_date: string | null;
      ed_screen_positive: number | null;
      conditions: string | null;
      height_cm: number | null;
    }>('SELECT birth_date, ed_screen_positive, conditions, height_cm FROM profiles WHERE user_id = :uid'),
    latest('weight_kg'),
  ]);
  // Desde el día en que se creó o cambió, no desde que llegó: pudo hacerse sin conexión. Un día de margen por la zona horaria.
  const day = localDate(String(g.updated_at), u?.tz ?? 'America/Mexico_City');
  const error = goalSafetyError(
    g,
    {
      age: ageFromBirthDate(p?.birth_date, day),
      edScreenPositive: p?.ed_screen_positive === 1,
      pregnantOrLactating: hasPregnancyOrLactation(parseConditions(p?.conditions ?? null)),
      bmi: bmiOf(weightKg, p?.height_cm),
    },
    { weightKg, heightCm: p?.height_cm ?? null },
    g.kind === 'weight' ? weightKg : await latest(String(g.metric)),
    addDays(day, -1),
  );
  if (error) throw new Reject('meta_no_segura');
}

/** Lo que puede medir el reloj. */
const WELLNESS_WATCH_COLS = KEEP_IF_NULL.wellness!.filter((c) => c !== 'mood' && c !== 'mood_note');

/**
 * Datos del reloj que la persona tocó en este guardado (`manual`, lo manda el teléfono). Los demás se quedan como estén
 * en el servidor: la copia del teléfono pudo ser de antes de la última lectura. null si es una versión que no lo manda.
 */
async function wellnessManual(
  db: D1Database,
  userId: string,
  data: Row,
  raw: unknown,
): Promise<{ sent: string[]; cols: string } | null> {
  if (!Array.isArray(raw)) return null;
  const sent = WELLNESS_WATCH_COLS.filter((c) => raw.includes(c));
  const cur = await db
    .prepare('SELECT * FROM wellness WHERE user_id = ? AND local_date = ?')
    .bind(userId, data.local_date)
    .first<Row>();
  const before =
    cur?.manual_cols != null
      ? String(cur.manual_cols).split(',').filter(Boolean)
      : cur?.source === 'manual'
        ? WELLNESS_WATCH_COLS.filter((c) => cur[c] != null)
        : [];
  if (cur && !cur.deleted_at)
    for (const c of WELLNESS_WATCH_COLS) if (!sent.includes(c) && cur[c] != null) data[c] = null;
  return { sent, cols: [...new Set([...before, ...sent])].join(',') };
}

const WELLNESS_MANUAL_COLS = [
  'sleep_quality',
  'fatigue',
  'stress',
  'soreness',
  'mood',
  'mood_note',
  'pain_regions',
] as const;

/** Rellena solo huecos (NULL) de los campos que captura la persona; lo que ya hay en el servidor no se pisa. */
async function fillWellnessManualGaps(db: D1Database, userId: string, data: Row): Promise<void> {
  const sets = WELLNESS_MANUAL_COLS.map((c) => `${c} = COALESCE(${c}, ?)`).join(', ');
  const res = await db
    .prepare(
      `UPDATE wellness SET ${sets}, synced_at = ${SQL_NOW} WHERE user_id = ? AND local_date = ? AND deleted_at IS NULL
       AND (${WELLNESS_MANUAL_COLS.map((c) => `(${c} IS NULL AND ? IS NOT NULL)`).join(' OR ')})`,
    )
    .bind(
      ...WELLNESS_MANUAL_COLS.map((c) => data[c] ?? null),
      userId,
      data.local_date,
      ...WELLNESS_MANUAL_COLS.map((c) => data[c] ?? null),
    )
    .run();
  if (res.meta.changes === 0) return;
  // El Hooper es derivado de las cuatro escalas: se recalcula con lo que quedó.
  const w = await db
    .prepare('SELECT sleep_quality, fatigue, stress, soreness FROM wellness WHERE user_id = ? AND local_date = ?')
    .bind(userId, data.local_date)
    .first<Row>();
  try {
    const h = w ? hooper(w as Parameters<typeof hooper>[0]) : null;
    await db
      .prepare('UPDATE wellness SET hooper = ? WHERE user_id = ? AND local_date = ?')
      .bind(h ?? null, userId, data.local_date)
      .run();
  } catch {
    /* escalas incompletas: queda como estaba */
  }
}

const watchIdOf = async (db: D1Database, userId: string, id: string): Promise<string | null> =>
  (
    await scoped(db, userId).first<{ watch_id: string | null }>(
      'SELECT watch_id FROM workouts WHERE id = ? AND user_id = :uid',
      id,
    )
  )?.watch_id || null;

/** Guarda solo el enlace con el reloj de una edición que perdió ante otra más nueva. */
async function rescueWatchLink(db: D1Database, userId: string, id: string, watchId: unknown): Promise<void> {
  const link = await validWatchId(db, userId, id, watchId);
  if (!link) return;
  const r = await scoped(db, userId).run(
    `UPDATE workouts SET watch_id = ?, synced_at = ${SQL_NOW} WHERE id = ? AND user_id = :uid AND watch_id IS NULL AND deleted_at IS NULL`,
    link,
    id,
  );
  // Aunque ya estuviera guardado: un intento anterior pudo cortarse antes de absorber el del reloj.
  await absorbLinked(db, userId, 'own', [id], { first: r.meta.changes > 0 || 'pendiente' });
  // Unido a otro, o quitado: el que este teléfono ocultó sigue contando. Si sí se unió, ya está borrado y esto no hace nada.
  await resendWatch(db, userId, watchId);
}

/** Filas ganadoras del servidor para las mutaciones que perdieron el LWW (mismo formato que `changesSince`). */
export async function staleRows(
  db: D1Database,
  userId: string,
  stale: { entity: EntityName; id: string }[],
): Promise<{ entity: EntityName; data: Row }[]> {
  const out: { entity: EntityName; data: Row }[] = [];
  for (const { entity, id } of stale) {
    const key = keyOf(entity, id);
    const row = await db
      .prepare(`SELECT * FROM ${ENTITY_TABLE[entity]} WHERE ${key.where.replace(':uid', '?')} AND user_id = ?`)
      .bind(...(key.where.includes(':uid') ? [userId, ...key.params] : key.params), userId)
      .first<Row>();
    if (!row) continue;
    const { user_id: _u, synced_at: _s, ...data } = row;
    out.push({ entity, data });
  }
  return out;
}

/** Marca de tiempo de servidor en SQL (mismo formato que toISOString): sigue el orden de commit. */
export const SQL_NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/**
 * Escribe la fila en una sola sentencia que garantiza propiedad y LWW:
 * el DO UPDATE solo actúa si la fila es del mismo usuario y su updated_at es menor.
 */
export async function upsertRow(
  db: D1Database,
  userId: string,
  name: EntityName,
  data: Row,
  keep: string[] = KEEP_IF_NULL[name] ?? [],
) {
  const table = ENTITY_TABLE[name];
  const schema = ENTITY_SCHEMAS[name] as unknown as import('zod').ZodObject;
  const cols = Object.keys(schema.shape).filter((k) => k !== 'deleted_at');
  const hasDeleted = name !== 'profile';
  const allCols = [...cols, ...(hasDeleted ? ['deleted_at'] : []), 'user_id', 'synced_at'];
  const placeholders = allCols.map((c) => (c === 'synced_at' ? SQL_NOW : '?'));
  const vals = [...cols.map((k) => data[k] ?? null), ...(hasDeleted ? [null] : []), userId];
  const pk =
    name === 'wellness'
      ? 'user_id, local_date'
      : name === 'profile'
        ? 'user_id'
        : name === 'day_status'
          ? 'user_id, id'
          : 'id';
  const noUpdate = [...pk.split(', '), 'user_id'];
  const updates = allCols
    .filter((c) => !noUpdate.includes(c))
    .map((c) => (keep.includes(c) ? `${c} = COALESCE(excluded.${c}, ${table}.${c})` : `${c} = excluded.${c}`))
    .join(', ');
  const res = await db
    .prepare(
      `INSERT INTO ${table} (${allCols.join(', ')}) VALUES (${placeholders.join(', ')})
     ON CONFLICT(${pk}) DO UPDATE SET ${updates}
     WHERE ${table}.user_id = excluded.user_id AND ${table}.updated_at < excluded.updated_at`,
    )
    .bind(...vals)
    .run();
  if (res.meta.changes === 0 && name !== 'wellness' && name !== 'profile' && name !== 'day_status') {
    // Sin cambios: o perdió LWW (válido) o la fila es de otro usuario (carrera tras la lectura previa).
    const cur = await db
      .prepare(`SELECT user_id FROM ${table} WHERE id = ?`)
      .bind(data.id)
      .first<{ user_id: string }>();
    if (cur && cur.user_id !== userId) throw new Reject('id_ajeno');
  }
}

const FOOD_COLS = NUTRIENT_KEYS.join(', ');

async function derive(db: D1Database, userId: string, name: EntityName, data: Row, ctx: MutationCtx) {
  const s = scoped(db, userId);
  if (name === 'profile' && data.health_consent_at != null) {
    // Un permiso ya retirado no vuelve porque lo reenvíe un teléfono que no se había enterado: hay que aceptarlo de nuevo.
    const cur = await db
      .prepare('SELECT consent_withdrawn_at AS at FROM profiles WHERE user_id = ?')
      .bind(userId)
      .first<{ at: string | null }>();
    if (cur?.at && Date.parse(String(data.health_consent_at)) <= Date.parse(cur.at)) {
      data.health_consent_at = null;
      data.health_consent_version = null;
    }
  }
  if (name === 'profile' && data.health_consent_at == null) {
    // Sin permiso vigente no se guardan datos clínicos nuevos; el resto del perfil sí.
    const cur = await db
      .prepare('SELECT health_consent_at AS at FROM profiles WHERE user_id = ?')
      .bind(userId)
      .first<{ at: string | null }>();
    if (!cur?.at) for (const c of ['allergies', 'conditions', 'medications']) data[c] = null;
  }
  if (name === 'profile' && data.ed_screen_positive != null && data.ed_screen_positive !== 1) {
    // Un positivo reciente no se borra repitiendo el cuestionario: se conserva el resultado y su fecha.
    const cur = await db
      .prepare('SELECT ed_screen_positive, ed_screen_at FROM profiles WHERE user_id = ?')
      .bind(userId)
      .first<{ ed_screen_positive: number | null; ed_screen_at: string | null }>();
    if (cur?.ed_screen_positive === 1 && edPositiveLocked(cur.ed_screen_at, new Date())) {
      data.ed_screen_positive = 1;
      data.ed_screen_at = cur.ed_screen_at;
    }
  }
  if (name === 'meal') {
    const eatenAt = String(data.eaten_at ?? '');
    if (!isIsoDateTime(eatenAt)) throw new Reject('datos_invalidos');
    if (ctx.userTz === undefined) {
      const u = await s.first<{ tz: string }>('SELECT tz FROM users WHERE id = :uid');
      ctx.userTz = u?.tz ?? 'America/Mexico_City';
    }
    const sent = data.local_date == null ? null : String(data.local_date);
    try {
      const derived = localDate(eatenAt, ctx.userTz);
      // La zona de la cuenta puede cambiar (viaje): una comida ya registrada no debe saltar de día al editarla.
      const prev = sent
        ? null
        : await s.first<{ local_date: string }>(
            'SELECT local_date FROM meals WHERE id = ? AND user_id = :uid AND eaten_at = ?',
            data.id,
            eatenAt,
          );
      data.local_date =
        sent && sent >= addDays(derived, -1) && sent <= addDays(derived, 1) ? sent : (prev?.local_date ?? derived);
    } catch (e) {
      if (e instanceof RangeError) throw new Reject('datos_invalidos');
      throw e;
    }
  } else if (name === 'meal_item') {
    const grams = Number(data.grams);
    let n: Record<NutrientKey, number>;
    if (data.recipe_id != null) {
      const rec = await s.first<{ yield_g: number }>(
        'SELECT yield_g FROM recipes WHERE id = ? AND user_id = :uid',
        data.recipe_id,
      );
      if (!rec) throw new Reject('padre_inexistente');
      const items = await s.all<Row>(
        `SELECT ri.grams AS ri_grams, ${NUTRIENT_KEYS.map((k) => `f.${k} AS ${k}`).join(', ')}
         FROM recipe_items ri JOIN foods f ON f.id = ri.food_id
         WHERE ri.recipe_id = ? AND ri.user_id = :uid AND ri.deleted_at IS NULL`,
        data.recipe_id,
      );
      const per100 = recipePer100(
        items.map((r) => ({ per100: r as Partial<Record<NutrientKey, number | null>>, grams: Number(r.ri_grams) })),
        rec.yield_g,
      );
      n = nutrientsFor(per100, grams);
    } else {
      const f = await s.first<Row>(`SELECT ${FOOD_COLS} FROM foods WHERE id = ? AND ${visibleFood()}`, data.food_id);
      if (!f) throw new Reject('alimento_inexistente');
      n = nutrientsFor(f as Partial<Record<NutrientKey, number | null>>, grams);
    }
    Object.assign(data, n);
  } else if (name === 'workout') {
    Object.assign(data, await workoutDerived(db, userId, data));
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

/**
 * Entidades que solo se mandan a quien dice conocerlas. Un cliente que recibe una tabla que no tiene aborta la
 * transacción y deja de sincronizar hasta actualizarse. Toda entidad nueva se agrega aquí.
 */
const LATE_ENTITIES = new Set<EntityName>(['habit', 'habit_log', 'routine']);

/** Filas por página de cambios (por petición). */
export const CHANGES_PAGE = 500;
/** Solape al pedir cambios: filas escritas casi a la vez por otra petición (reloj, ingest) pueden haber quedado atrás del cursor. */
const CURSOR_OVERLAP_MS = 10_000;
const MAX_PAGE = 8000;

/**
 * Cambios desde el cursor, en páginas. Cada tabla se pide con LIMIT; si una tabla se trunca, solo es completa
 * hasta su última `synced_at` (exclusiva), así que la página llega hasta el menor de esos límites y `more` = true.
 * Reaplicar filas ya vistas es inofensivo (el cliente compara `updated_at`). Si una página no avanza el cursor
 * (muchas filas con el mismo `synced_at`), el tamaño se duplica hasta avanzar.
 */
export async function changesSince(
  db: D1Database,
  userId: string,
  cursor: string | null,
  known?: string[],
  pageSize = CHANGES_PAGE,
): Promise<{ changes: { entity: EntityName; data: Row }[]; cursor: string; more: boolean }> {
  const s = scoped(db, userId);
  const tables = SYNC_TABLES.filter((t) => !LATE_ENTITIES.has(NAME_BY_TABLE[t]) || known?.includes(NAME_BY_TABLE[t]));
  const from = cursor === null ? null : new Date(Date.parse(cursor) - CURSOR_OVERLAP_MS).toISOString();
  for (let limit = pageSize; ; limit *= 2) {
    let bound: string | null = null; // exclusivo: lo más lejos que todas las tablas están completas
    const fetched: { entity: EntityName; data: Row; at: string }[] = [];
    const stmts = tables.map((table) =>
      from === null
        ? s.stmt(
            `SELECT * FROM ${table} WHERE user_id = :uid AND synced_at IS NOT NULL ORDER BY synced_at LIMIT ?`,
            limit + 1,
          )
        : s.stmt(
            `SELECT * FROM ${table} WHERE user_id = :uid AND synced_at >= ? ORDER BY synced_at LIMIT ?`,
            from,
            limit + 1,
          ),
    );
    const batches = await db.batch<Row>(stmts);
    tables.forEach((table, idx) => {
      const rows = batches[idx]!.results;
      if (rows.length > limit) {
        const last = String(rows[limit]!.synced_at);
        if (bound === null || last < bound) bound = last;
      }
      for (const r of rows) {
        const at = String(r.synced_at);
        const { user_id: _u, synced_at: _s, ...data } = r;
        fetched.push({ entity: NAME_BY_TABLE[table], data, at });
      }
    });
    const page = bound === null ? fetched : fetched.filter((f) => f.at < bound!);
    let max = cursor;
    for (const f of page) if (max === null || f.at > max) max = f.at;
    const stuck = bound !== null && (cursor === null ? page.length === 0 : max === null || max <= cursor);
    if (stuck && limit < MAX_PAGE) continue;
    return {
      changes: page.map(({ entity, data }) => ({ entity, data })),
      cursor: max ?? '',
      more: bound !== null && !stuck,
    };
  }
}
