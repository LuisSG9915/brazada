import 'fake-indexeddb/auto';
import { it, expect, beforeEach, vi } from 'vitest';
import { localDb, save, remove, getRejected, localKey } from '../../src/web/db/local';
import { syncNow } from '../../src/web/db/sync';

type Sent = { cursor: string | null; mutations: any[] };

/** Servidor falso: aplica todo salvo ids en `reject`; devuelve `changes` fijos. */
function fakeServer(opts: { reject?: string[]; changes?: any[]; cursor?: string } = {}) {
  const calls: Sent[] = [];
  const fn = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Sent;
    calls.push(body);
    const rejected = body.mutations.filter((m) => opts.reject?.includes(m.id)).map((m) => ({ id: m.id, reason: 'id_ajeno' }));
    const applied = body.mutations.filter((m) => !opts.reject?.includes(m.id)).map((m) => m.id);
    return new Response(JSON.stringify({ applied, rejected, changes: calls.length === 1 ? opts.changes ?? [] : [], cursor: opts.cursor ?? 'c1' }));
  });
  return { fn, calls };
}

beforeEach(async () => {
  await localDb.delete();
  await localDb.open();
});

it('save escribe local, pone updated_at y encola', async () => {
  await save('meal', { id: 'm1', slot: 'comida', eaten_at: '2026-12-09T20:00:00.000Z', input_mode: 'manual', local_date: '2026-12-09' });
  const row = await localDb.table('meal').get('m1');
  expect(row.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  expect(await localDb.outbox.count()).toBe(1);
});

it('save y syncNow vacía la cola', async () => {
  await save('water_log', { id: 'w1', ml: 250, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  const { fn, calls } = fakeServer();
  const r = await syncNow(fn as any);
  expect(r.sent).toBe(1);
  expect(calls[0].mutations[0]).toMatchObject({ id: 'w1', entity: 'water_log', op: 'upsert' });
  expect(await localDb.outbox.count()).toBe(0);
  expect(await localDb.meta.get('cursor')).toMatchObject({ value: 'c1' });
});

it('fetch falla → la cola se conserva y syncNow lanza', async () => {
  await save('water_log', { id: 'w1', ml: 250, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  await expect(syncNow(vi.fn(async () => { throw new TypeError('offline'); }) as any)).rejects.toThrow();
  expect(await localDb.outbox.count()).toBe(1);
});

it('respuesta no OK conserva la cola', async () => {
  await save('water_log', { id: 'w1', ml: 250, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  await expect(syncNow(vi.fn(async () => new Response('x', { status: 500 })) as any)).rejects.toThrow();
  expect(await localDb.outbox.count()).toBe(1);
});

it('rejected sale de la cola y se guarda en meta.rejected', async () => {
  await save('meal', { id: 'bad', slot: 'comida', eaten_at: '2026-12-09T20:00:00.000Z', input_mode: 'manual', local_date: '2026-12-09' });
  await syncNow(fakeServer({ reject: ['bad'] }).fn as any);
  expect(await localDb.outbox.count()).toBe(0);
  expect(await getRejected()).toEqual([expect.objectContaining({ id: 'bad', entity: 'meal', reason: 'id_ajeno' })]);
});

it('changes más nuevos sobrescriben local; más viejos no', async () => {
  await localDb.table('meal').put({ id: 'm1', slot: 'comida', updated_at: '2026-12-09T10:00:00.000Z' });
  await localDb.table('meal').put({ id: 'm2', slot: 'comida', updated_at: '2026-12-09T10:00:00.000Z' });
  await syncNow(fakeServer({ changes: [
    { entity: 'meal', data: { id: 'm1', slot: 'cena', updated_at: '2026-12-09T11:00:00.000Z' } },
    { entity: 'meal', data: { id: 'm2', slot: 'cena', updated_at: '2026-12-09T09:00:00.000Z' } },
    { entity: 'meal', data: { id: 'm3', slot: 'cena', updated_at: '2026-12-09T09:00:00.000Z' } },
  ] }).fn as any);
  expect((await localDb.table('meal').get('m1')).slot).toBe('cena');
  expect((await localDb.table('meal').get('m2')).slot).toBe('comida');
  expect((await localDb.table('meal').get('m3')).slot).toBe('cena');
});

it('wellness y profile reciben su clave local (local_date / "profile")', async () => {
  await syncNow(fakeServer({ changes: [
    { entity: 'wellness', data: { local_date: '2026-12-09', fatigue: 3, updated_at: '2026-12-09T11:00:00.000Z' } },
    { entity: 'profile', data: { sex: 'M', updated_at: '2026-12-09T11:00:00.000Z' } },
  ] }).fn as any);
  expect(await localDb.table('wellness').get('2026-12-09')).toMatchObject({ fatigue: 3 });
  expect(await localDb.table('profile').get('profile')).toMatchObject({ sex: 'M' });
  expect(localKey('wellness', { local_date: 'x' })).toBe('x');
});

it('120 pendientes → lotes de ≤50', async () => {
  for (let i = 0; i < 120; i++) await save('water_log', { id: `w${i}`, ml: 1, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  const { fn, calls } = fakeServer();
  const r = await syncNow(fn as any);
  expect(calls.map((c) => c.mutations.length)).toEqual([50, 50, 20]);
  expect(r.sent).toBe(120);
});

it('remove marca deleted_at local y encola delete', async () => {
  await save('meal', { id: 'm1', slot: 'comida', eaten_at: '2026-12-09T20:00:00.000Z', input_mode: 'manual', local_date: '2026-12-09' });
  await remove('meal', 'm1');
  expect((await localDb.table('meal').get('m1')).deleted_at).toBeTruthy();
  const ops = (await localDb.outbox.toArray()).map((m) => m.op);
  expect(ops).toEqual(['upsert', 'delete']);
});

it('save sin id lanza', async () => {
  await expect(save('meal', { slot: 'comida' } as any)).rejects.toThrow(/id/);
});

it('valores derivados del servidor con el mismo updated_at reemplazan la fila local si no hay pendientes', async () => {
  await localDb.table('workout').put({ id: 'w1', rpe: 6, load_srpe: null, updated_at: '2026-12-09T10:00:00.000Z' });
  await syncNow(fakeServer({ changes: [
    { entity: 'workout', data: { id: 'w1', rpe: 6, load_srpe: 312, updated_at: '2026-12-09T10:00:00.000Z' } },
  ] }).fn as any);
  expect((await localDb.table('workout').get('w1')).load_srpe).toBe(312);
});

it('no pisa una fila cuya edición sigue en cola (va en el lote siguiente)', async () => {
  for (let i = 0; i < 50; i++) await save('water_log', { id: `w${i}`, ml: 1, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  await save('meal', { id: 'm1', slot: 'cena', eaten_at: '2026-12-09T20:00:00.000Z', input_mode: 'manual', local_date: '2026-12-09' });
  const pendingAt = (await localDb.table('meal').get('m1')).updated_at;
  const seenSlots: string[] = [];
  const { fn } = fakeServer({ changes: [{ entity: 'meal', data: { id: 'm1', slot: 'comida', updated_at: pendingAt } }] });
  const wrapped = vi.fn(async (u: string, i: RequestInit) => {
    seenSlots.push((await localDb.table('meal').get('m1')).slot);
    return fn(u, i);
  });
  await syncNow(wrapped as any);
  expect(seenSlots).toEqual(['cena', 'cena']); // tras el lote 1 (m1 aún en cola) no se pisó
});

it('si aplicar cambios falla, el cursor no avanza', async () => {
  const spy = vi.spyOn(localDb.table('meal'), 'put').mockRejectedValueOnce(new Error('disco lleno'));
  await expect(syncNow(fakeServer({ cursor: 'c9', changes: [
    { entity: 'meal', data: { id: 'mx', slot: 'cena', updated_at: '2026-12-09T09:00:00.000Z' } },
  ] }).fn as any)).rejects.toThrow('disco lleno');
  spy.mockRestore();
  expect(await localDb.meta.get('cursor')).toBeUndefined();
});
