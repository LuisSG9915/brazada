import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { claimAccount, localOwner } from '../../src/web/db/account';
import { localDb, save } from '../../src/web/db/local';
import { syncNow } from '../../src/web/db/sync';

beforeEach(async () => {
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});
const water = { id: 'w1', local_date: '2026-12-09', ml: 250, logged_at: '2026-12-09T12:00:00.000Z' };

it('la misma cuenta conserva sus datos', async () => {
  await claimAccount('a');
  await save('water_log', water);
  expect(await claimAccount('a')).toEqual({ unsent: 0, cleared: false });
  expect(await localDb.table('water_log').count()).toBe(1);
});

it('otra cuenta: con cambios sin enviar pregunta; al descartar borra datos, cola y cursor', async () => {
  await claimAccount('a');
  await localDb.meta.put({ key: 'cursor', value: '2026-12-09T12:00:00.000Z' });
  await save('water_log', water);
  expect(await claimAccount('b')).toEqual({ unsent: 1, cleared: false });
  expect(await localDb.table('water_log').count()).toBe(1);
  expect(await localOwner()).toBe('a');

  expect(await claimAccount('b', true)).toEqual({ unsent: 0, cleared: true });
  expect(await localDb.table('water_log').count()).toBe(0);
  expect(await localDb.outbox.count()).toBe(0);
  expect(await localDb.meta.get('cursor')).toBeUndefined();
  expect(await localOwner()).toBe('b');
});

it('versión anterior sin dueño guardado: lo deduce de la zona horaria recordada', async () => {
  localStorage.setItem('brazada_device_tz:a', 'America/Mexico_City');
  await localDb.table('water_log').put(water);
  expect((await claimAccount('b')).cleared).toBe(true);
  expect(await localDb.table('water_log').count()).toBe(0);
});

it('la sincronización dice de quién es la base; con 409 no toca la cola', async () => {
  await claimAccount('a');
  await save('water_log', water);
  const f = vi.fn(async () => new Response('{"error":"otra_cuenta"}', { status: 409 }));
  await expect(syncNow(f as unknown as typeof fetch)).rejects.toThrow();
  expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).user_id).toBe('a');
  expect(await localDb.outbox.count()).toBe(1);
});
