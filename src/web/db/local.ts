import Dexie, { type Table } from 'dexie';
import type { EntityName } from '../../shared/entities';
import { KEEP_IF_NULL } from '../../shared/entity-constants';
import { setUserTz } from '../today';

export const ENTITIES: EntityName[] = [
  'meal',
  'meal_item',
  'recipe',
  'recipe_item',
  'water_log',
  'workout',
  'swim_set',
  'gym_set',
  'wellness',
  'body_metric',
  'profile',
  'plan',
  'cycle_log',
  'practice_log',
  'medication',
  'medication_log',
  'day_status',
  'goal',
  'week_goal',
  'habit',
  'habit_log',
  'routine',
];

export type Row = Record<string, unknown> & { id: string; updated_at?: string; deleted_at?: string | null };
export type OutboxEntry = {
  seq?: number;
  id: string;
  entity: EntityName;
  op: 'upsert' | 'delete';
  data: Record<string, unknown>;
  updated_at: string;
};
export type MetaEntry = { key: string; value: unknown };
export type RejectedEntry = { id: string; entity: EntityName; reason: string; at: string };
export type PendingAiStatus = 'pending' | 'processing' | 'ready' | 'error';
/** meal → /api/meals/parse; quick_log → /api/ai/quick-log (dictado rápido sin señal). */
export type PendingAiKind = 'meal' | 'quick_log';
export type PendingAiEntry = {
  id: string;
  /** Ausente en filas de v5: se trata como 'meal'. */
  kind?: PendingAiKind;
  local_date: string;
  slot: string;
  text?: string;
  photo_data_url?: string;
  photo_mime?: string;
  cooking_method?: string;
  created_at: string;
  status: PendingAiStatus;
  result?: unknown;
  error?: string;
  /** Envíos fallidos acumulados (red, 5xx, 429…). */
  attempts?: number;
  /** Cuándo una pestaña lo reclamó para procesarlo; un reclamo viejo se libera. */
  claimed_at?: string;
};

/** Límites de la bandeja offline: las fotos en base64 pesan y IndexedDB no es infinito. */
export const MAX_PENDING_AI_ITEMS = 20;
export const MAX_PENDING_AI_BYTES = 15_000_000;

export class PendingAiFullError extends Error {
  constructor() {
    super('La bandeja de pendientes está llena. Revisa o descarta algunos antes de agregar más.');
  }
}

const entryBytes = (e: Pick<PendingAiEntry, 'text' | 'photo_data_url'>) =>
  (e.photo_data_url?.length ?? 0) + (e.text?.length ?? 0) * 2;

class LocalDb extends Dexie {
  outbox!: Table<OutboxEntry, number>;
  meta!: Table<MetaEntry, string>;
  foods!: Table<Row, string>;
  exercises!: Table<Row, string>;
  pending_ai!: Table<PendingAiEntry, string>;
  constructor() {
    super('brazada');
    // Esquemas congelados por versión: añadir una entidad nueva nunca altera versiones históricas.
    const v1Stores: Record<string, string> = {
      outbox: '++seq, id',
      meta: 'key',
      foods: 'id, name_es',
      meal: 'id, local_date, updated_at',
      meal_item: 'id, local_date, updated_at',
      recipe: 'id, local_date, updated_at',
      recipe_item: 'id, local_date, updated_at',
      water_log: 'id, local_date, updated_at',
      workout: 'id, local_date, updated_at',
      swim_set: 'id, local_date, updated_at',
      gym_set: 'id, local_date, updated_at',
      wellness: 'id, local_date, updated_at',
      body_metric: 'id, local_date, updated_at',
      profile: 'id, local_date, updated_at',
    };
    this.version(1).stores(v1Stores);
    const v2Stores = { ...v1Stores, exercises: 'id, name, place' };
    this.version(2).stores(v2Stores);
    const v3Stores = { ...v2Stores, foods: 'id, name_es, barcode' };
    this.version(3).stores(v3Stores);
    const v4Stores = {
      ...v3Stores,
      meal_item: 'id, meal_id, updated_at',
      recipe_item: 'id, recipe_id, updated_at',
      swim_set: 'id, workout_id, updated_at',
      gym_set: 'id, workout_id, updated_at',
    };
    this.version(4).stores(v4Stores);
    const v5Stores = { ...v4Stores, pending_ai: 'id, status, local_date, created_at' };
    this.version(5).stores(v5Stores);
    this.version(6)
      .stores(v5Stores)
      .upgrade((tx) =>
        tx
          .table('pending_ai')
          .toCollection()
          .modify((e: PendingAiEntry) => {
            if (!e.kind) e.kind = 'meal';
            if (e.attempts == null) e.attempts = 0;
          }),
      );
    // v7: tabla `plan` (planes multi-semana).
    const v7Stores = { ...v5Stores, plan: 'id, start_date, updated_at' };
    this.version(7).stores(v7Stores);
    // v8: tabla `cycle_log` (registro del ciclo menstrual).
    const v8Stores = { ...v7Stores, cycle_log: 'id, local_date, updated_at' };
    this.version(8).stores(v8Stores);
    // v9: tabla `practice_log` (sesiones de respiración y descanso).
    const v9Stores = { ...v8Stores, practice_log: 'id, local_date, updated_at' };
    this.version(9).stores(v9Stores);
    // v10: tablas `medication` y `medication_log` (medicamentos y suplementos; el log se busca por medicamento).
    const v10Stores = {
      ...v9Stores,
      medication: 'id, updated_at',
      medication_log: 'id, local_date, medication_id, updated_at',
    };
    this.version(10).stores(v10Stores);
    // v11: tabla `day_status` (marca de «día completo»).
    const v11Stores = { ...v10Stores, day_status: 'id, local_date, updated_at' };
    this.version(11).stores(v11Stores);
    // v12: tabla `goal` (metas medibles).
    const v12Stores = { ...v11Stores, goal: 'id, local_date, updated_at' };
    this.version(12).stores(v12Stores);
    // v13: tabla `week_goal` (metas de la semana) e índice para el historial de un ejercicio.
    const v13Stores = {
      ...v12Stores,
      week_goal: 'id, week_start, updated_at',
      gym_set: 'id, workout_id, exercise_id, updated_at',
    };
    this.version(13).stores(v13Stores);
    // v14: tablas `habit` y `habit_log`. El servidor no las mandaba a versiones anteriores: sin cursor, la siguiente
    // sincronización trae todo y no se pierden los hábitos creados en otro teléfono.
    const v14Stores = { ...v13Stores, habit: 'id, updated_at', habit_log: 'id, local_date, habit_id, updated_at' };
    this.version(14)
      .stores(v14Stores)
      .upgrade((tx) => tx.table('meta').delete('cursor'));
    // v15: tabla `routine` (rutinas propias), por la misma razón sin cursor.
    this.version(15)
      .stores({ ...v14Stores, routine: 'id, updated_at' })
      .upgrade((tx) => tx.table('meta').delete('cursor'));
  }
}

export const localDb = new LocalDb();

/** Clave local de una fila: wellness se identifica por fecha y profile es único por usuario. */
export function localKey(entity: EntityName, data: Record<string, unknown>): string {
  if (entity === 'wellness') return String(data.local_date);
  if (entity === 'profile') return 'profile';
  return String(data.id);
}

const nowIso = () => new Date().toISOString();

/** Escribe local y encola la mutación. `data.id` es obligatorio (ULID; wellness = fecha; profile = 'profile'). */
export async function save(
  entity: EntityName,
  data: Record<string, unknown>,
  /** Datos del reloj que la persona borró a propósito: ahí el null sí cuenta. */
  { clear = [] }: { clear?: readonly string[] } = {},
): Promise<void> {
  if (entity === 'wellness' && data.local_date) data = { ...data, id: data.local_date };
  if (entity === 'profile') data = { ...data, id: 'profile' };
  if (typeof data.id !== 'string' || !data.id) throw new Error('save: falta id');
  const row = { ...data, updated_at: nowIso() } as Row;
  await localDb.transaction('rw', localDb.table(entity), localDb.outbox, async () => {
    // Fusión como en el servidor: una pantalla que no conoce los datos del reloj (o el ánimo)
    // manda null y no debe borrarlos del teléfono. Mismo criterio que KEEP_IF_NULL en sync/apply.ts.
    const keep = KEEP_IF_NULL[entity];
    let manual: string[] | null = null;
    if (entity === 'wellness' && keep) {
      const prev = await localDb.table(entity).get(row.id);
      if (prev) for (const k of keep) if (row[k] == null && prev[k] != null && !clear.includes(k)) row[k] = prev[k];
      // Qué cambió la persona: solo eso queda fijo; lo demás lo sigue actualizando el reloj.
      manual = keep.filter((k) => (row[k] ?? null) !== (prev?.[k] ?? null) || (clear.includes(k) && row[k] == null));
    }
    await localDb.table(entity).put(row);
    const sent = manual ? { ...row, manual } : row;
    await localDb.outbox.add({ id: row.id, entity, op: 'upsert', data: sent, updated_at: row.updated_at! });
  });
  requestBackgroundSync();
}

/** Pide al service worker sincronizar cuando haya red (Background Sync; no existe en iOS). */
function requestBackgroundSync() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  void navigator.serviceWorker.ready
    .then((reg) =>
      (reg as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }).sync?.register(
        'brazada-sync',
      ),
    )
    .catch(() => undefined);
}

export async function remove(entity: EntityName, id: string): Promise<void> {
  const at = nowIso();
  await localDb.transaction('rw', localDb.table(entity), localDb.outbox, async () => {
    // De un entreno se dice qué unión con el reloj se conocía: el servidor no quita también el del reloj a quien aún veía los dos.
    const data = entity === 'workout' ? { watch_id: (await localDb.table(entity).get(id))?.watch_id || null } : {};
    await localDb.table(entity).update(id, { deleted_at: at, updated_at: at });
    await localDb.outbox.add({ id, entity, op: 'delete', data, updated_at: at });
  });
  requestBackgroundSync();
}

/** Deshace un `remove`: la fila sigue en el teléfono, solo marcada. Devuelve false si ya no está. */
export async function restore(entity: EntityName, id: string): Promise<boolean> {
  const row = (await localDb.table(entity).get(id)) as Record<string, unknown> | undefined;
  if (!row) return false;
  await save(entity, { ...row, deleted_at: null });
  return true;
}

export async function getRejected(): Promise<RejectedEntry[]> {
  return ((await localDb.meta.get('rejected'))?.value as RejectedEntry[] | undefined) ?? [];
}

/** Tras aceptar el consentimiento, vuelve a encolar lo que el servidor rechazó por no tenerlo (los datos siguen en el teléfono). */
export async function requeueConsentRejected(): Promise<number> {
  const all = await getRejected();
  const mine = all.filter((r) => r.reason === 'consentimiento_requerido');
  if (!mine.length) return 0;
  let n = 0;
  for (const r of mine) {
    const row = await localDb.table(r.entity).get(r.id);
    if (row && !(row as Row).deleted_at) {
      await save(r.entity, row as Record<string, unknown>);
      n++;
    }
  }
  await localDb.meta.put({ key: 'rejected', value: all.filter((r) => r.reason !== 'consentimiento_requerido') });
  return n;
}

/** Quita el aviso. Lo que espera el permiso se conserva: al darlo, se vuelve a mandar. */
export async function clearRejected(): Promise<void> {
  const waiting = (await getRejected()).filter((r) => r.reason === 'consentimiento_requerido');
  if (waiting.length) await localDb.meta.put({ key: 'rejected', value: waiting });
  else await localDb.meta.delete('rejected');
}

export async function enqueuePendingAi(
  entry: Omit<PendingAiEntry, 'created_at' | 'status'> & { created_at?: string; status?: PendingAiStatus },
): Promise<PendingAiEntry> {
  const row: PendingAiEntry = {
    ...entry,
    kind: entry.kind ?? 'meal',
    attempts: entry.attempts ?? 0,
    created_at: entry.created_at ?? nowIso(),
    status: entry.status ?? 'pending',
  };
  await localDb.transaction('rw', localDb.pending_ai, async () => {
    const others = (await localDb.pending_ai.toArray()).filter((e) => e.id !== row.id);
    const bytes = others.reduce((n, e) => n + entryBytes(e), 0) + entryBytes(row);
    if (others.length >= MAX_PENDING_AI_ITEMS || bytes > MAX_PENDING_AI_BYTES) throw new PendingAiFullError();
    await localDb.pending_ai.put(row);
  });
  requestBackgroundSync();
  return row;
}

export async function listPendingAi(status?: PendingAiStatus, kind?: PendingAiKind): Promise<PendingAiEntry[]> {
  const rows = status
    ? await localDb.pending_ai.where('status').equals(status).sortBy('created_at')
    : await localDb.pending_ai.orderBy('created_at').toArray();
  return kind ? rows.filter((e) => (e.kind ?? 'meal') === kind) : rows;
}

/** Reclamo atómico (pending → processing): evita que dos pestañas o dos llamadas procesen el mismo ítem. */
export async function claimPendingAi(id: string): Promise<PendingAiEntry | null> {
  return localDb.transaction('rw', localDb.pending_ai, async () => {
    const e = await localDb.pending_ai.get(id);
    if (!e || e.status !== 'pending') return null;
    const claimed: PendingAiEntry = { ...e, status: 'processing', claimed_at: nowIso() };
    await localDb.pending_ai.put(claimed);
    return claimed;
  });
}

/** Libera reclamos que quedaron colgados (la app murió a la mitad). */
export async function releaseStalePendingAi(maxAgeMs = 2 * 60_000, now = Date.now()): Promise<number> {
  const stale = (await localDb.pending_ai.where('status').equals('processing').toArray()).filter(
    (e) => !e.claimed_at || now - Date.parse(e.claimed_at) > maxAgeMs,
  );
  for (const e of stale) await localDb.pending_ai.update(e.id, { status: 'pending', claimed_at: undefined });
  return stale.length;
}

export async function updatePendingAi(id: string, patch: Partial<Omit<PendingAiEntry, 'id'>>): Promise<void> {
  await localDb.pending_ai.update(id, patch);
}

export async function deletePendingAi(id: string): Promise<void> {
  await localDb.pending_ai.delete(id);
}

/** Preferencias del dispositivo que sobreviven al cerrar sesión o borrar la cuenta. */
const KEEP_DEVICE_KEYS = new Set(['brazada.theme', 'brazada.ios_install_hidden']);
const APP_LOCAL_KEY = /^(brazada[._]|hc_|breath-|progress:|mascot:)/;

export async function clearLocalData(): Promise<void> {
  await Promise.all([...localDb.tables.map((t) => t.clear()), localDb.pending_ai.clear()]);
  try {
    for (const k of Object.keys(localStorage)) {
      if (APP_LOCAL_KEY.test(k) && !KEEP_DEVICE_KEYS.has(k)) localStorage.removeItem(k);
    }
    // Sesiones de piscina, rutinas guiadas y avisos transitorios de la cuenta anterior.
    for (const k of Object.keys(sessionStorage)) {
      if (k.startsWith('brazada.')) sessionStorage.removeItem(k);
    }
  } catch {
    /* almacenamiento no disponible */
  }
  setUserTz(null);
  // El widget vive fuera de la base local: sin esto seguiría mostrando los datos de la cuenta anterior.
  await import('../widget').then((m) => m.clearWidget()).catch(() => undefined);
  // Sync de Health Connect en segundo plano de la cuenta anterior.
  await import('../health-bg').then((m) => m.disableHcBackground()).catch(() => undefined);
  await import('../audio-engine').then((m) => m.stopTracks()).catch(() => undefined);
  // Recordatorios locales de la cuenta anterior.
  await import('../local-reminders').then((m) => m.cancelLocalReminders()).catch(() => undefined);
}
