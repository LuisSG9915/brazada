import { addDays } from '../../shared/dates';
import { newId } from '../../shared/ids';
import { srpe } from '../../shared/load';
import { watchCandidates, watchFill, type LinkRow } from '../../shared/watch-link';
import { refreshExerciseCatalog } from '../exercise-catalog';
import { todayLocal } from '../today';
import { mToSwim, swimToM } from '../units';
import { recompleteGoals, reopenGoals, stillReached } from './goals';
import { getRejected, localDb, remove, restore, save, type Row } from './local';
import { syncNow } from './sync';

export type SetTable = 'gym_set' | 'swim_set';
/** `id` null = serie nueva. `changes` lleva solo lo que la persona tocó, o la serie completa si es nueva. */
export type EditedRow = { id: string | null; changes: Record<string, unknown> };
/** `loaded`: las series que vio la pantalla; las que falten en `rows` se quitan. */
export type EditedSets = { loaded: string[]; rows: EditedRow[] };
/** `watch`: el del reloj que se le unió, si está en el teléfono. */
export type WorkoutEdit = { workout: Row; gym: Row[]; swim: Row[]; names: Map<string, string>; watch?: Row };

const live = (r: { deleted_at?: unknown }) => !r.deleted_at;
const byOrd = (a: Row, b: Row) => Number(a.ord) - Number(b.ord);
const setsOf = async (t: SetTable, id: string) =>
  ((await localDb.table(t).where('workout_id').equals(id).toArray()) as Row[]).filter(live).sort(byOrd);

/** Entreno con sus series; null si no está en el teléfono o ya se quitó. */
export async function loadWorkoutEdit(id: string): Promise<WorkoutEdit | null> {
  let workout = (await localDb.table('workout').get(id)) as Row | undefined;
  if (!workout) {
    await syncNow().catch(() => undefined);
    workout = (await localDb.table('workout').get(id)) as Row | undefined;
  }
  if (!workout || workout.deleted_at) return null;
  const [gym, swim] = await Promise.all([setsOf('gym_set', id), setsOf('swim_set', id)]);
  const ids = [...new Set(gym.map((g) => String(g.exercise_id)))];
  const read = async () =>
    new Map(
      (await localDb.exercises.bulkGet(ids)).flatMap((e) => (e ? [[String(e.id), String(e.name)] as const] : [])),
    );
  let names = await read();
  if (names.size < ids.length)
    names = await refreshExerciseCatalog(true)
      .then(read)
      .catch(() => names);
  const watch = workout.watch_id
    ? ((await localDb.table('workout').get(String(workout.watch_id))) as Row | undefined)
    : undefined;
  return { workout, gym, swim, names, watch };
}

const shiftDays = (iso: string, from: string, to: string): string => {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
  return `${addDays(iso.slice(0, 10), days)}${iso.slice(10)}`;
};

const differs = (row: Row, next: Record<string, unknown>) =>
  Object.keys(next).some((k) => (row[k] ?? null) !== (next[k] ?? null));

/** Tablas que tocan estas operaciones: todo o nada. */
const scope = () => [
  ...['workout', 'gym_set', 'swim_set', 'goal', 'body_metric'].map((t) => localDb.table(t)),
  localDb.outbox,
  localDb.meta,
];

/** Rutina de hoy guardada en el teléfono: salió de datos que cambiaron, así que se arma otra, salvo que ya se haya aceptado. */
async function forgetSuggestion(): Promise<void> {
  const key = `suggestion:workout:${todayLocal()}`;
  const row = (await localDb.meta.get(key))?.value as { accepted?: number | null } | undefined;
  if (row && row.accepted !== 1) await localDb.meta.delete(key);
}

async function reopenLost(before: Set<string>): Promise<{ id: string; completed_at: string }[]> {
  if (!before.size) return [];
  const after = await stillReached(todayLocal());
  return reopenGoals([...before].filter((id) => !after.has(id)));
}

/**
 * Corrige un entreno guardado. Relee cada fila y escribe solo lo que cambió, para no borrar datos del reloj
 * ni revivir una serie quitada en otro teléfono. Lanza `entreno_quitado` si ya no existe.
 */
export async function saveWorkoutEdit(
  id: string,
  patch: Record<string, unknown>,
  sets: { gym?: EditedSets; swim?: EditedSets },
): Promise<void> {
  // Fuera de la transacción: solo lee, y dentro alargaría el bloqueo.
  const rejected = new Set((await getRejected()).map((r) => r.id));
  await localDb.transaction('rw', scope(), async () => {
    const cur = (await localDb.table('workout').get(id)) as Row | undefined;
    if (!cur || cur.deleted_at) throw new Error('entreno_quitado');
    const reached = await stillReached(todayLocal());

    const next: Record<string, unknown> = { ...patch };
    if (next.local_date && next.local_date !== cur.local_date && cur.started_at) {
      next.started_at = shiftDays(String(cur.started_at), String(cur.local_date), String(next.local_date));
    }
    const swim = sets.swim && (await planSets('swim_set', sets.swim));
    const gym = sets.gym && (await planSets('gym_set', sets.gym));
    // La distancia de un nado sale de sus series; la que midió el reloj no se toca.
    // En yardas se suma en yardas, como al registrarlo: sumar metros ya redondeados daría otro total.
    if (swim?.moved && !cur.external_id)
      next.distance_m =
        swimToM(swim.rows.reduce((m, r) => m + Number(r.data.reps) * mToSwim(Number(r.data.distance_m)), 0)) || null;
    if (differs(cur, next)) {
      const merged = { ...cur, ...next };
      if (merged.duration_min !== cur.duration_min || merged.rpe !== cur.rpe) {
        // Derivados: la carga se sabe aquí; las calorías las recalcula el servidor.
        merged.load_srpe =
          merged.rpe == null ? null : Math.round(srpe(Number(merged.rpe), Number(merged.duration_min)) * 10) / 10;
        merged.kcal_net = null;
      }
      await save('workout', merged);
    } else if (rejected.has(id)) await save('workout', cur);
    for (const [table, plan] of [
      ['gym_set', gym],
      ['swim_set', swim],
    ] as const) {
      if (!plan) continue;
      for (const gone of plan.removed) await remove(table, gone);
      for (const r of plan.rows)
        if (r.write || rejected.has(String(r.data.id))) await save(table, { ...r.data, workout_id: id });
    }
    await reopenLost(reached);
    await forgetSuggestion();
  });
}

/** Qué escribir de cada serie, con el orden de la pantalla. */
async function planSets(table: SetTable, { loaded, rows }: EditedSets) {
  const current = new Map(
    ((await localDb.table(table).bulkGet(loaded)) as (Row | undefined)[]).flatMap((r) =>
      r && live(r) ? [[r.id, r] as const] : [],
    ),
  );
  const kept = new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
  const out: { data: Record<string, unknown>; write: boolean }[] = [];
  let ord = 0;
  for (const { id, changes } of rows) {
    const cur = id ? current.get(id) : undefined;
    if (id && !cur) continue;
    const next = { ...changes, ord: ++ord };
    out.push(
      cur ? { data: { ...cur, ...next }, write: differs(cur, next) } : { data: { id: newId(), ...next }, write: true },
    );
  }
  const removed = [...current.keys()].filter((id) => !kept.has(id));
  /** ¿Cambió cuánto se nadó? Corregir el descanso no mueve la distancia. */
  const moved =
    removed.length > 0 || rows.some((r) => (r.id ? 'reps' in r.changes || 'distance_m' in r.changes : true));
  return { rows: out, removed, moved };
}

/** Quita un entreno y reabre las metas que dependían de él. Devuelve cómo deshacerlo. */
export async function removeWorkout(id: string): Promise<() => Promise<boolean>> {
  const reopened = await localDb.transaction('rw', scope(), async () => {
    const reached = await stillReached(todayLocal());
    await remove('workout', id);
    await forgetSuggestion();
    return reopenLost(reached);
  });
  return () =>
    localDb.transaction('rw', scope(), async () => {
      const ok = await restore('workout', id);
      if (ok) await recompleteGoals(reopened);
      return ok;
    });
}

/** Parejas en las que la persona dijo que no era el mismo entreno. Solo en este teléfono. */
const NOT_SAME_KEY = 'watch_not_same';
const NOT_SAME_MAX = 200;
const notSame = async (): Promise<string[]> =>
  ((await localDb.meta.get(NOT_SAME_KEY))?.value as string[] | undefined) ?? [];

/** Entrenos de la app que quizá sean uno del reloj: id del entreno y sus posibles parejas. Sin `date`, todo el historial. */
export async function watchQuestions(date?: string): Promise<Map<string, Row[]>> {
  const t = localDb.table('workout');
  const rows = (await (date ? t.where('local_date').equals(date).toArray() : t.toArray())) as (Row & LinkRow)[];
  const no = new Set(await notSame());
  return new Map(
    watchCandidates(rows).flatMap(({ own, watch }) => {
      const left = watch.filter((w) => !no.has(`${own.id}:${w.id}`));
      return left.length ? [[own.id, left as Row[]] as const] : [];
    }),
  );
}

export async function refuseWatch(ownId: string, watchIds: string[]): Promise<void> {
  await localDb.transaction('rw', localDb.meta, async () => {
    const list = [...new Set([...(await notSame()), ...watchIds.map((w) => `${ownId}:${w}`)])].slice(-NOT_SAME_MAX);
    await localDb.meta.put({ key: NOT_SAME_KEY, value: list });
  });
}

/**
 * «Es el mismo que marcó tu reloj»: el entreno de la persona toma lo del reloj y el del reloj deja de verse. La unión la hace
 * el servidor con `watch_id`; aquí se adelanta para que se vea sin señal. Lanza `entreno_quitado` si alguno ya no existe.
 * Devuelve cómo deshacerlo.
 */
export async function linkWatch(ownId: string, watchId: string): Promise<() => Promise<boolean>> {
  let before: Row | undefined;
  let reopened: { id: string; completed_at: string }[] = [];
  await localDb.transaction('rw', scope(), async () => {
    const t = localDb.table('workout');
    const [own, watch] = (await t.bulkGet([ownId, watchId])) as ((Row & LinkRow) | undefined)[];
    if (own && !own.deleted_at && own.watch_id === watchId) return;
    before = own;
    if (!own || !watch || own.deleted_at || watch.deleted_at) throw new Error('entreno_quitado');
    const reached = await stillReached(todayLocal());
    const fill = watchFill(own, watch, { first: true });
    const merged: Record<string, unknown> = { ...own, ...fill };
    if ('rpe' in fill || 'moving_min' in fill || 'activity' in fill) {
      merged.load_srpe =
        merged.rpe == null ? null : Math.round(srpe(Number(merged.rpe), Number(merged.duration_min)) * 10) / 10;
      merged.kcal_net = null;
    }
    // Viaja solo lo que escribió la persona: el servidor copia del reloj su versión más nueva, o nada si no acepta la unión.
    const { unlink: _u, ...mine } = own;
    await save('workout', { ...mine, watch_id: watchId });
    await t.update(
      ownId,
      Object.fromEntries([...Object.keys(fill), 'load_srpe', 'kcal_net'].map((k) => [k, merged[k] ?? null])),
    );
    // Solo se oculta: sin cambiar `updated_at`, vuelve a aparecer si el servidor no acepta la unión.
    await t.update(watchId, { deleted_at: new Date().toISOString() });
    reopened = await reopenLost(reached);
    await forgetSuggestion();
  });
  return async () =>
    before != null &&
    localDb.transaction('rw', scope(), async () => {
      const t = localDb.table('workout');
      const cur = (await t.get(ownId)) as Row | undefined;
      if (!cur || cur.deleted_at || cur.watch_id !== watchId) return false;
      // `unlink` nombra la unión que se deshace: el servidor no separa otra.
      await save('workout', { ...before, watch_id: '', unlink: watchId });
      await t.update(watchId, { deleted_at: null });
      await recompleteGoals(reopened);
      await forgetSuggestion();
      return true;
    });
}
