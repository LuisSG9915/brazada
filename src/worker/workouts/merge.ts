import { addDays } from '../../shared/dates';
import { LINK_COLS, overlapRatio, watchFill, type LinkRow } from '../../shared/watch-link';
import { DEVICE_METRICS } from '../../shared/workout-metrics';
import { scoped } from '../db/scoped';
import { workoutDerived } from './derive';

/** Igual que SQL_NOW de sync/apply (copiado para evitar import circular). */
const SQL_NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

export { DEVICE_METRICS, overlapRatio };

/** Fracción mínima del entreno más corto que debe solaparse para considerarlos la misma sesión. */
export const MIN_OVERLAP = 0.5;

type Row = LinkRow & { source: string };
const COLS = [
  'id',
  'local_date',
  'kind',
  'activity',
  'stroke',
  'source',
  'external_id',
  'watch_id',
  'duration_min',
  'deleted_at',
  ...LINK_COLS,
] as const;
const cols = (t = '') => COLS.map((c) => `${t}${c}`).join(', ');

/** Empareja manual↔reloj solo cuando la relación es única en ambos sentidos. */
export function pairWorkouts<T extends Pick<Row, 'id' | 'kind' | 'source' | 'started_at' | 'duration_min'>>(
  rows: T[],
  timeOf: (r: T) => T = (r) => r,
): { manual: T; device: T }[] {
  const manual = rows.filter((r) => r.source === 'manual');
  const device = rows.filter((r) => r.source !== 'manual');
  const matches = (m: T, d: T) => m.kind === d.kind && overlapRatio(timeOf(m), d) >= MIN_OVERLAP;
  const pairs: { manual: T; device: T }[] = [];
  for (const m of manual) {
    const cands = device.filter((d) => matches(m, d));
    if (cands.length !== 1) continue;
    const d = cands[0];
    if (manual.filter((o) => matches(o, d)).length !== 1) continue;
    pairs.push({ manual: m, device: d });
  }
  return pairs;
}

const richness = (r: Row): number =>
  (r.rpe != null || r.notes ? 100 : 0) + LINK_COLS.filter((c) => r[c] != null).length;

/**
 * Entrenos del reloj repetidos: dos apps escribieron la misma sesión en Health Connect. Nadie hace dos a la vez, así que
 * se queda el que trae más datos (o lo que anotó la persona); sin esto contaría doble y tampoco se uniría al de la app.
 */
export function duplicateDeviceRows(rows: Row[]): Set<string> {
  const device = rows
    .filter((r) => r.source !== 'manual')
    .sort((a, b) => richness(b) - richness(a) || (a.id < b.id ? -1 : 1));
  const kept: Row[] = [];
  const out = new Set<string>();
  const sameActivity = (a: Row, b: Row) =>
    a.kind !== 'other' || a.activity === b.activity || a.activity === 'otro' || b.activity === 'otro';
  for (const r of device) {
    if (kept.some((k) => k.kind === r.kind && sameActivity(k, r) && overlapRatio(k, r) >= MIN_OVERLAP)) out.add(r.id);
    else kept.push(r);
  }
  return out;
}

/**
 * Sentencias para unir el entreno del reloj al de la app: copia lo que toca (`watchFill`), guarda el enlace y quita el del reloj.
 * Vacío si ya estaba todo: cada sincronización reenvía 7 días.
 */
async function mergeStmts(
  db: D1Database,
  userId: string,
  own: Row,
  watch: Row,
  opts: { first?: boolean; prev?: LinkRow } = {},
): Promise<D1PreparedStatement[]> {
  const q = scoped(db, userId);
  const stmts: D1PreparedStatement[] = [];
  const fill = watchFill(own, watch, opts);
  const changed = Object.keys(fill);
  if (changed.length || !own.watch_id) {
    // Solo si el valor sigue siendo el leído: una edición que llegue en medio no se pisa.
    const sets = changed.map((c) => `${c} = CASE WHEN ${c} IS ? THEN ? ELSE ${c} END`);
    const vals = changed.flatMap((c) => [own[c] ?? null, fill[c]]);
    if ('moving_min' in fill || 'rpe' in fill || 'activity' in fill) {
      const d = await workoutDerived(db, userId, { ...own, ...fill });
      sets.push('load_srpe = ?', 'kcal_net = ?');
      vals.push(d.load_srpe, d.kcal_net);
    }
    stmts.push(
      q.stmt(
        // Sin tocar `updated_at`: una corrección de la persona, hecha antes de esta fusión, debe ganar.
        `UPDATE workouts SET ${[...sets, "watch_id = COALESCE(NULLIF(watch_id, ''), ?)"].join(', ')}, synced_at = ${SQL_NOW}
        WHERE id = ? AND user_id = :uid AND deleted_at IS NULL`,
        ...vals,
        watch.id,
        own.id,
      ),
    );
  }
  if (!watch.deleted_at) {
    stmts.push(
      q.stmt(
        // `updated_at` nunca retrocede: un teléfono con el reloj adelantado también debe recibir el borrado.
        `UPDATE workouts SET deleted_at = ${SQL_NOW}, updated_at = MAX(updated_at, ?), synced_at = ${SQL_NOW}
        WHERE id = ? AND user_id = :uid AND deleted_at IS NULL`,
        new Date().toISOString(),
        watch.id,
      ),
    );
  }
  return stmts;
}

/**
 * Fusiona sesiones guiadas (source='manual') con el mismo entreno registrado por el reloj
 * en las fechas dadas (±1 día por sesiones que cruzan medianoche o zonas horarias distintas).
 * Sobrevive el guiado (de él cuelgan gym_set/swim_set); el del reloj queda borrado (soft-delete),
 * así la reingesta del puente no lo revive. Idempotente.
 */
export async function mergeWatchWorkouts(db: D1Database, userId: string, dates: string[]): Promise<number> {
  const uniq = [...new Set(dates.filter(Boolean))];
  if (!uniq.length) return 0;
  const all = [...uniq].sort();
  const from = addDays(all[0], -1);
  const to = addDays(all[all.length - 1], 1);
  const found = await scoped(db, userId).all<Row>(
    `SELECT ${cols()} FROM workouts
      WHERE user_id = :uid AND deleted_at IS NULL AND started_at IS NOT NULL
        AND (source = 'manual' OR external_id IS NOT NULL)
        AND local_date BETWEEN ? AND ?`,
    from,
    to,
  );
  const repeated = duplicateDeviceRows(found);
  const rows = found.filter((r) => !repeated.has(r.id));
  // Uno ya unido se compara por el horario del reloj al que se unió, no por la duración que escribió la persona: así absorbe
  // el mismo entreno llegado desde otra app, y no otra sesión distinta que caiga en su horario.
  const links = rows.some((r) => r.watch_id)
    ? new Map(
        (
          await scoped(db, userId).all<Row>(
            `SELECT ${cols('d.')} FROM workouts o JOIN workouts d ON d.id = o.watch_id AND d.user_id = o.user_id
      WHERE o.user_id = :uid AND o.deleted_at IS NULL AND o.local_date BETWEEN ? AND ?`,
            from,
            to,
          )
        ).map((r) => [r.id, r]),
      )
    : undefined;
  const pairs = pairWorkouts(rows, (r) => links?.get(String(r.watch_id)) ?? r)
    // La persona deshizo su unión: no se vuelve a hacer sola.
    .filter((p) => p.manual.watch_id !== '');
  const stmts: D1PreparedStatement[] = [...repeated].map((id) =>
    scoped(db, userId).stmt(
      `UPDATE workouts SET deleted_at = ${SQL_NOW}, updated_at = MAX(updated_at, ?), synced_at = ${SQL_NOW}
        WHERE id = ? AND user_id = :uid AND deleted_at IS NULL`,
      new Date().toISOString(),
      id,
    ),
  );
  for (const { manual, device } of pairs)
    stmts.push(...(await mergeStmts(db, userId, manual, device, { first: !manual.watch_id })));
  if (stmts.length) await db.batch(stmts);
  return pairs.length;
}

/**
 * Pone al día los entrenos ya enlazados (`watch_id`), aunque el del reloj esté borrado por la unión.
 * `by` dice de qué lado viene el id; `prev`, cómo estaba el del reloj antes de esta ingesta. `first`: se unen ahora;
 * 'pendiente' = solo si una petición anterior se cortó antes de quitar el del reloj.
 */
export async function absorbLinked(
  db: D1Database,
  userId: string,
  by: 'own' | 'watch',
  ids: string[],
  opts: { first?: boolean | 'pendiente'; prev?: Map<string, LinkRow> } = {},
): Promise<void> {
  if (!ids.length) return;
  const q = scoped(db, userId);
  const marks = ids.map(() => '?').join(', ');
  const owns = await q.all<Row>(
    `SELECT ${cols()} FROM workouts WHERE user_id = :uid AND deleted_at IS NULL AND watch_id <> '' AND ${by === 'own' ? 'id' : 'watch_id'} IN (${marks})`,
    ...ids,
  );
  if (!owns.length) return;
  const watches = await q.all<Row>(
    `SELECT ${cols()} FROM workouts WHERE user_id = :uid AND id IN (${owns.map(() => '?').join(', ')})`,
    ...owns.map((o) => o.watch_id),
  );
  const byId = new Map(watches.map((w) => [w.id, w]));
  const stmts: D1PreparedStatement[] = [];
  for (const own of owns) {
    const watch = byId.get(String(own.watch_id));
    if (watch)
      stmts.push(
        ...(await mergeStmts(db, userId, own, watch, {
          first: opts.first === 'pendiente' ? !watch.deleted_at : opts.first,
          prev: opts.prev?.get(watch.id),
        })),
      );
  }
  if (stmts.length) await db.batch(stmts);
}

/** Entrenos del reloj, por id, que ya están unidos a uno vigente de la app. */
export async function unitedWatches(
  db: D1Database,
  userId: string,
  source: string,
  externalIds: string[],
): Promise<Map<string, LinkRow>> {
  if (!externalIds.length) return new Map();
  const rows = await scoped(db, userId).all<Row>(
    `SELECT ${cols()} FROM workouts
      WHERE user_id = :uid AND source = ? AND external_id IN (${externalIds.map(() => '?').join(', ')})
        AND EXISTS (SELECT 1 FROM workouts o WHERE o.user_id = :uid AND o.watch_id = workouts.id AND o.deleted_at IS NULL)`,
    source,
    ...externalIds,
  );
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Enlace que se puede guardar en `id`, o null. Uno inválido se ignora en vez de rechazar el entreno. Si el teléfono
 * ya había ocultado ese entreno del reloj, se vuelve a mandar para que reaparezca.
 */
export async function validWatchId(
  db: D1Database,
  userId: string,
  id: string,
  watchId: unknown,
): Promise<string | null> {
  if (!watchId || watchId === id) return null;
  const q = scoped(db, userId);
  const watch = await q.first<{ external_id: string | null; deleted_at: string | null; taken: number }>(
    `SELECT external_id, deleted_at,
            EXISTS (SELECT 1 FROM workouts o WHERE o.user_id = :uid AND o.watch_id = workouts.id AND o.id <> ? AND o.deleted_at IS NULL) AS taken
       FROM workouts WHERE id = ? AND user_id = :uid`,
    id,
    watchId,
  );
  if (watch?.external_id != null && !watch.taken) return String(watchId);
  if (watch && !watch.deleted_at) await resendWatch(db, userId, watchId);
  return null;
}

/** Vuelve a mandar un entreno del reloj a los teléfonos: el que pidió la unión ya lo había ocultado. */
export async function resendWatch(db: D1Database, userId: string, watchId: unknown): Promise<void> {
  await scoped(db, userId).run(
    `UPDATE workouts SET synced_at = ${SQL_NOW} WHERE id = ? AND user_id = :uid AND deleted_at IS NULL`,
    watchId,
  );
}

/** El del reloj vuelve a contar por su cuenta: se deshizo la unión, o se quitó el otro sin saber de ella. */
export async function reviveWatch(db: D1Database, userId: string, watchId: string): Promise<void> {
  await scoped(db, userId).run(
    `UPDATE workouts SET deleted_at = NULL, updated_at = MAX(updated_at, ?), synced_at = ${SQL_NOW} WHERE id = ? AND user_id = :uid AND external_id IS NOT NULL`,
    new Date().toISOString(),
    watchId,
  );
}

/** Deshace una unión sin la versión original del entreno: quita lo que sigue igual a lo que marcó el reloj. */
export async function separateWatch(db: D1Database, userId: string, ownId: string, watchId: string): Promise<void> {
  await reviveWatch(db, userId, watchId);
  const copied = LINK_COLS.filter((c) => c !== 'rpe' && c !== 'notes');
  const q = scoped(db, userId);
  await q.run(
    `UPDATE workouts SET ${copied.map((c) => `${c} = CASE WHEN ${c} IS (SELECT d.${c} FROM workouts d WHERE d.id = ? AND d.user_id = :uid) THEN NULL ELSE ${c} END`).join(', ')},
            watch_id = '', synced_at = ${SQL_NOW}
      WHERE id = ? AND user_id = :uid AND watch_id = ?`,
    ...copied.map(() => watchId),
    ownId,
    watchId,
  );
}
