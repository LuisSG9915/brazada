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

const reply = (over: Record<string, unknown>) =>
  new Response(
    JSON.stringify({
      applied: [],
      rejected: [],
      changes: [],
      cursor: '2026-12-10T00:00:00.000Z',
      more: false,
      ...over,
    }),
  );
const sentBy = (f: ReturnType<typeof vi.fn>) =>
  f.mock.calls.flatMap((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string).mutations);

it('si el servidor volvió a un respaldo, el teléfono vuelve a mandar todo con su hora original', async () => {
  await save('water_log', water);
  const at = (await localDb.table('water_log').get('w1')).updated_at;
  await syncNow((async () => reply({ epoch: '1' })) as unknown as typeof fetch);
  expect(await localDb.outbox.count()).toBe(0);
  const f = vi.fn(async () => reply({ epoch: '2' }));
  await syncNow(f as unknown as typeof fetch);
  expect(sentBy(f)).toEqual([expect.objectContaining({ id: 'w1', entity: 'water_log', op: 'upsert', updated_at: at })]);
  expect((await localDb.meta.get('sync_epoch'))?.value).toBe('2');
  const g = vi.fn(async () => reply({ epoch: '2' }));
  await syncNow(g as unknown as typeof fetch);
  expect(sentBy(g)).toEqual([]);
});

it('con el reloj adelantado, el teléfono toma la hora que fijó el servidor y acepta sus valores', async () => {
  await save('water_log', water);
  const fixed = '2026-01-01T00:00:00.000Z';
  await syncNow((async () =>
    reply({
      clipped: [{ entity: 'water_log', id: 'w1', updated_at: fixed }],
      changes: [{ entity: 'water_log', data: { ...water, ml: 300, updated_at: fixed } }],
    })) as unknown as typeof fetch);
  expect((await localDb.table('water_log').get('w1')).ml).toBe(300);
});

it('guardar bienestar dice qué tocó la persona, y borrar un dato del reloj sí lo borra', async () => {
  await localDb.table('wellness').put({ id: '2026-12-09', local_date: '2026-12-09', sleep_h: 7, resting_hr: 90 });
  await save(
    'wellness',
    { local_date: '2026-12-09', mood: 4, sleep_h: null, resting_hr: null },
    { clear: ['resting_hr'] },
  );
  expect(await localDb.table('wellness').get('2026-12-09')).toMatchObject({ sleep_h: 7, resting_hr: null });
  const [m] = await localDb.outbox.toArray();
  expect((m.data.manual as string[]).filter((k) => k !== 'mood')).toEqual(['resting_hr']);
});
