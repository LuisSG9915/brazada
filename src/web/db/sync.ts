import type { EntityName } from '../../shared/entities';
import { localDb, localKey, getRejected, type OutboxEntry, type Row } from './local';

// 50 mutaciones ≈ 250 consultas D1 por petición: lejos del límite por invocación.
export const SYNC_BATCH = 50;
type SyncResponse = {
  applied: string[];
  rejected: { id: string; reason: string }[];
  changes: { entity: EntityName; data: Record<string, unknown> }[];
  cursor: string | null;
};

async function postBatch(fetchFn: typeof fetch, batch: OutboxEntry[]): Promise<SyncResponse> {
  const cursor = ((await localDb.meta.get('cursor'))?.value as string | undefined) ?? null;
  const res = await fetchFn('/api/sync', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      cursor,
      mutations: batch.map(({ id, entity, op, data, updated_at }) => ({ id, entity, op, data, updated_at })),
    }),
  });
  if (!res.ok) throw new Error(`sync ${res.status}`);
  return res.json();
}

/**
 * Aplica cambios del servidor. Con updated_at igual gana el servidor (trae valores derivados:
 * nutrientes, carga, Hooper…), salvo que haya una edición local aún en cola para esa fila.
 */
async function applyChanges(changes: SyncResponse['changes']): Promise<void> {
  for (const { entity, data } of changes) {
    const table = localDb.table(entity);
    const id = localKey(entity, data);
    const current = (await table.get(id)) as Row | undefined;
    const incoming = String(data.updated_at ?? '');
    if (current?.updated_at) {
      const local = String(current.updated_at);
      if (local > incoming) continue;
      if (local === incoming && (await localDb.outbox.where('id').equals(id).count()) > 0) continue;
    }
    await table.put({ ...data, id });
  }
}

/** Envía la cola en lotes de 200 y trae cambios. Lanza si la red o el servidor fallan (la cola se conserva). */
export async function syncNow(fetchFn: typeof fetch = fetch): Promise<{ sent: number; received: number }> {
  let sent = 0;
  let received = 0;
  do {
    const batch = await localDb.outbox.orderBy('seq').limit(SYNC_BATCH).toArray();
    const res = await postBatch(fetchFn, batch);
    const rejectedIds = new Map(res.rejected.map((r) => [r.id, r.reason]));
    const at = new Date().toISOString();
    await localDb.transaction('rw', localDb.outbox, localDb.meta, async () => {
      await localDb.outbox.bulkDelete(batch.map((m) => m.seq!));
      if (rejectedIds.size) {
        const prev = await getRejected();
        const added = batch.filter((m) => rejectedIds.has(m.id))
          .map((m) => ({ id: m.id, entity: m.entity, reason: rejectedIds.get(m.id)!, at }));
        await localDb.meta.put({ key: 'rejected', value: [...prev, ...added] });
      }
    });
    // El cursor avanza solo después de aplicar: si la app muere a la mitad, el siguiente pull lo repite.
    await applyChanges(res.changes);
    if (res.cursor) await localDb.meta.put({ key: 'cursor', value: res.cursor });
    sent += batch.length;
    received += res.changes.length;
  } while ((await localDb.outbox.count()) > 0);
  return { sent, received };
}

let timer: ReturnType<typeof setInterval> | undefined;
let running = false;

async function trySync() {
  if (running) return;
  running = true;
  try { await syncNow(); } catch { /* sin red: se reintenta después */ } finally { running = false; }
}

/** Sincroniza al iniciar, al volver la red, al volver a primer plano y cada 60 s si hay pendientes. */
export function startAutoSync(): void {
  if (timer) return;
  void trySync();
  window.addEventListener('online', () => void trySync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void trySync(); });
  timer = setInterval(async () => { if ((await localDb.outbox.count()) > 0) void trySync(); }, 60_000);
}
