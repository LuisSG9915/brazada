import Dexie, { type Table } from 'dexie';
import type { EntityName } from '../../shared/entities';
import { setUserTz } from '../today';

export const ENTITIES: EntityName[] = [
  'meal', 'meal_item', 'recipe', 'recipe_item', 'water_log', 'workout',
  'swim_set', 'gym_set', 'wellness', 'body_metric', 'profile',
];

export type Row = Record<string, unknown> & { id: string; updated_at?: string; deleted_at?: string | null };
export type OutboxEntry = { seq?: number; id: string; entity: EntityName; op: 'upsert' | 'delete'; data: Record<string, unknown>; updated_at: string };
export type MetaEntry = { key: string; value: unknown };
export type RejectedEntry = { id: string; entity: EntityName; reason: string; at: string };
export type PendingAiStatus = 'pending' | 'ready' | 'error';
export type PendingAiEntry = {
  id: string;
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
};

class LocalDb extends Dexie {
  outbox!: Table<OutboxEntry, number>;
  meta!: Table<MetaEntry, string>;
  foods!: Table<Row, string>;
  exercises!: Table<Row, string>;
  pending_ai!: Table<PendingAiEntry, string>;
  constructor() {
    super('brazada');
    const v1Stores: Record<string, string> = {
      outbox: '++seq, id',
      meta: 'key',
      foods: 'id, name_es',
    };
    for (const e of ENTITIES) v1Stores[e] = 'id, local_date, updated_at';
    this.version(1).stores(v1Stores);
    this.version(2).stores({ ...v1Stores, exercises: 'id, name, place' });
    const v3Stores = { ...v1Stores, exercises: 'id, name, place', foods: 'id, name_es, barcode' };
    this.version(3).stores(v3Stores);
    const v4Stores = {
      ...v3Stores,
      meal_item: 'id, meal_id, updated_at',
      recipe_item: 'id, recipe_id, updated_at',
      swim_set: 'id, workout_id, updated_at',
      gym_set: 'id, workout_id, updated_at',
    };
    this.version(4).stores(v4Stores);
    this.version(5).stores({
      ...v4Stores,
      pending_ai: 'id, status, local_date, created_at',
    });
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
export async function save(entity: EntityName, data: Record<string, unknown>): Promise<void> {
  if (entity === 'wellness' && data.local_date) data = { ...data, id: data.local_date };
  if (entity === 'profile') data = { ...data, id: 'profile' };
  if (typeof data.id !== 'string' || !data.id) throw new Error('save: falta id');
  const row = { ...data, updated_at: nowIso() } as Row;
  await localDb.transaction('rw', localDb.table(entity), localDb.outbox, async () => {
    await localDb.table(entity).put(row);
    await localDb.outbox.add({ id: row.id, entity, op: 'upsert', data: row, updated_at: row.updated_at! });
  });
  requestBackgroundSync();
}

/** Pide al service worker sincronizar cuando haya red (Background Sync; no existe en iOS). */
function requestBackgroundSync() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  void navigator.serviceWorker.ready
    .then((reg) => (reg as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }).sync?.register('brazada-sync'))
    .catch(() => undefined);
}

export async function remove(entity: EntityName, id: string): Promise<void> {
  const at = nowIso();
  await localDb.transaction('rw', localDb.table(entity), localDb.outbox, async () => {
    await localDb.table(entity).update(id, { deleted_at: at, updated_at: at });
    await localDb.outbox.add({ id, entity, op: 'delete', data: {}, updated_at: at });
  });
  requestBackgroundSync();
}

export async function getRejected(): Promise<RejectedEntry[]> {
  return ((await localDb.meta.get('rejected'))?.value as RejectedEntry[] | undefined) ?? [];
}

export async function clearRejected(): Promise<void> {
  await localDb.meta.delete('rejected');
}

export async function enqueuePendingAi(
  entry: Omit<PendingAiEntry, 'created_at' | 'status'> & { created_at?: string; status?: PendingAiStatus },
): Promise<PendingAiEntry> {
  const row: PendingAiEntry = {
    ...entry,
    created_at: entry.created_at ?? nowIso(),
    status: entry.status ?? 'pending',
  };
  await localDb.pending_ai.put(row);
  requestBackgroundSync();
  return row;
}

export async function listPendingAi(status?: PendingAiStatus): Promise<PendingAiEntry[]> {
  if (status) return localDb.pending_ai.where('status').equals(status).sortBy('created_at');
  return localDb.pending_ai.orderBy('created_at').toArray();
}

export async function updatePendingAi(id: string, patch: Partial<Omit<PendingAiEntry, 'id'>>): Promise<void> {
  await localDb.pending_ai.update(id, patch);
}

export async function deletePendingAi(id: string): Promise<void> {
  await localDb.pending_ai.delete(id);
}

export async function clearLocalData(): Promise<void> {
  await Promise.all([...localDb.tables.map((t) => t.clear()), localDb.pending_ai.clear()]);
  try {
    for (const k of ['brazada.training_profile', 'brazada.mascot_name', 'brazada.detail_mode', 'hc_last_sync', 'hc_backfilled']) {
      localStorage.removeItem(k);
    }
    // Sesiones de piscina a medias (ReproductorPiscina) de la cuenta anterior.
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('brazada.pool:')) sessionStorage.removeItem(k);
  } catch { /* almacenamiento no disponible */ }
  setUserTz(null);
}
