import 'fake-indexeddb/auto';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ENTITIES,
  localDb,
  save,
  remove,
  restore,
  getRejected,
  localKey,
  enqueuePendingAi,
  listPendingAi,
  updatePendingAi,
  deletePendingAi,
  clearLocalData,
} from '../../src/web/db/local';
import {
  syncNow,
  processPendingAi,
  stopAutoSync,
  SyncAuthError,
  AUTH_EXPIRED_EVENT,
  SYNC_LOCK_NAME,
} from '../../src/web/db/sync';

type Sent = { cursor: string | null; mutations: any[] };

/** Servidor falso: aplica todo salvo ids en `reject`; devuelve `changes` fijos. */
function fakeServer(opts: { reject?: string[]; changes?: any[]; cursor?: string } = {}) {
  const calls: Sent[] = [];
  const fn = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Sent;
    calls.push(body);
    const rejected = body.mutations
      .filter((m) => opts.reject?.includes(m.id))
      .map((m) => ({ id: m.id, reason: 'id_ajeno' }));
    const applied = body.mutations.filter((m) => !opts.reject?.includes(m.id)).map((m) => m.id);
    return new Response(
      JSON.stringify({
        applied,
        rejected,
        changes: calls.length === 1 ? (opts.changes ?? []) : [],
        cursor: opts.cursor ?? 'c1',
      }),
    );
  });
  return { fn, calls };
}

beforeEach(async () => {
  stopAutoSync();
  await localDb.delete();
  await localDb.open();
});

afterEach(() => {
  stopAutoSync();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('save escribe local, pone updated_at y encola', async () => {
  await save('meal', {
    id: 'm1',
    slot: 'comida',
    eaten_at: '2026-12-09T20:00:00.000Z',
    input_mode: 'manual',
    local_date: '2026-12-09',
  });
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
  await expect(
    syncNow(
      vi.fn(async () => {
        throw new TypeError('offline');
      }) as any,
    ),
  ).rejects.toThrow();
  expect(await localDb.outbox.count()).toBe(1);
});

it('respuesta no OK conserva la cola', async () => {
  await save('water_log', { id: 'w1', ml: 250, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  await expect(syncNow(vi.fn(async () => new Response('x', { status: 500 })) as any)).rejects.toThrow();
  expect(await localDb.outbox.count()).toBe(1);
});

it('rejected sale de la cola y se guarda en meta.rejected', async () => {
  await save('meal', {
    id: 'bad',
    slot: 'comida',
    eaten_at: '2026-12-09T20:00:00.000Z',
    input_mode: 'manual',
    local_date: '2026-12-09',
  });
  await syncNow(fakeServer({ reject: ['bad'] }).fn as any);
  expect(await localDb.outbox.count()).toBe(0);
  expect(await getRejected()).toEqual([expect.objectContaining({ id: 'bad', entity: 'meal', reason: 'id_ajeno' })]);
});

it('changes más nuevos sobrescriben local; más viejos no', async () => {
  await localDb.table('meal').put({ id: 'm1', slot: 'comida', updated_at: '2026-12-09T10:00:00.000Z' });
  await localDb.table('meal').put({ id: 'm2', slot: 'comida', updated_at: '2026-12-09T10:00:00.000Z' });
  await syncNow(
    fakeServer({
      changes: [
        { entity: 'meal', data: { id: 'm1', slot: 'cena', updated_at: '2026-12-09T11:00:00.000Z' } },
        { entity: 'meal', data: { id: 'm2', slot: 'cena', updated_at: '2026-12-09T09:00:00.000Z' } },
        { entity: 'meal', data: { id: 'm3', slot: 'cena', updated_at: '2026-12-09T09:00:00.000Z' } },
      ],
    }).fn as any,
  );
  expect((await localDb.table('meal').get('m1')).slot).toBe('cena');
  expect((await localDb.table('meal').get('m2')).slot).toBe('comida');
  expect((await localDb.table('meal').get('m3')).slot).toBe('cena');
});

it('wellness y profile reciben su clave local (local_date / "profile")', async () => {
  await syncNow(
    fakeServer({
      changes: [
        { entity: 'wellness', data: { local_date: '2026-12-09', fatigue: 3, updated_at: '2026-12-09T11:00:00.000Z' } },
        { entity: 'profile', data: { sex: 'M', updated_at: '2026-12-09T11:00:00.000Z' } },
      ],
    }).fn as any,
  );
  expect(await localDb.table('wellness').get('2026-12-09')).toMatchObject({ fatigue: 3 });
  expect(await localDb.table('profile').get('profile')).toMatchObject({ sex: 'M' });
  expect(localKey('wellness', { local_date: 'x' })).toBe('x');
});

it('120 pendientes → lotes de ≤50', async () => {
  for (let i = 0; i < 120; i++)
    await save('water_log', { id: `w${i}`, ml: 1, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  const { fn, calls } = fakeServer();
  const r = await syncNow(fn as any);
  expect(calls.map((c) => c.mutations.length)).toEqual([50, 50, 20]);
  expect(r.sent).toBe(120);
});

it('remove marca deleted_at local y encola delete', async () => {
  await save('meal', {
    id: 'm1',
    slot: 'comida',
    eaten_at: '2026-12-09T20:00:00.000Z',
    input_mode: 'manual',
    local_date: '2026-12-09',
  });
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
  await syncNow(
    fakeServer({
      changes: [
        { entity: 'workout', data: { id: 'w1', rpe: 6, load_srpe: 312, updated_at: '2026-12-09T10:00:00.000Z' } },
      ],
    }).fn as any,
  );
  expect((await localDb.table('workout').get('w1')).load_srpe).toBe(312);
});

it('no pisa una fila cuya edición sigue en cola (va en el lote siguiente)', async () => {
  for (let i = 0; i < 50; i++)
    await save('water_log', { id: `w${i}`, ml: 1, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  await save('meal', {
    id: 'm1',
    slot: 'cena',
    eaten_at: '2026-12-09T20:00:00.000Z',
    input_mode: 'manual',
    local_date: '2026-12-09',
  });
  const pendingAt = (await localDb.table('meal').get('m1')).updated_at;
  const seenSlots: string[] = [];
  const { fn } = fakeServer({
    changes: [{ entity: 'meal', data: { id: 'm1', slot: 'comida', updated_at: pendingAt } }],
  });
  const wrapped = vi.fn(async (u: string, i: RequestInit) => {
    seenSlots.push((await localDb.table('meal').get('m1')).slot);
    return fn(u, i);
  });
  await syncNow(wrapped as any);
  expect(seenSlots).toEqual(['cena', 'cena']); // tras el lote 1 (m1 aún en cola) no se pisó
});

it('si aplicar cambios falla, el cursor no avanza', async () => {
  const spy = vi.spyOn(localDb.table('meal'), 'bulkPut').mockRejectedValueOnce(new Error('disco lleno'));
  await expect(
    syncNow(
      fakeServer({
        cursor: 'c9',
        changes: [{ entity: 'meal', data: { id: 'mx', slot: 'cena', updated_at: '2026-12-09T09:00:00.000Z' } }],
      }).fn as any,
    ),
  ).rejects.toThrow('disco lleno');
  spy.mockRestore();
  expect(await localDb.meta.get('cursor')).toBeUndefined();
});

it('no pisa una edición offline pendiente en outbox aunque el reloj local esté atrasado (local < incoming)', async () => {
  for (let i = 0; i < 50; i++)
    await save('water_log', { id: `w${i}`, ml: 1, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  await localDb.table('meal').put({ id: 'm1', slot: 'cena', updated_at: '2026-12-09T08:00:00.000Z' });
  await localDb.outbox.add({
    id: 'm1',
    entity: 'meal',
    op: 'upsert',
    data: { id: 'm1', slot: 'cena' },
    updated_at: '2026-12-09T08:00:00.000Z',
  });
  const seenSlots: string[] = [];
  const { fn } = fakeServer({
    changes: [{ entity: 'meal', data: { id: 'm1', slot: 'desayuno', updated_at: '2026-12-09T12:00:00.000Z' } }],
  });
  const wrapped = vi.fn(async (u: string, i: RequestInit) => {
    seenSlots.push((await localDb.table('meal').get('m1')).slot);
    return fn(u, i);
  });
  await syncNow(wrapped as any);
  expect(seenSlots).toEqual(['cena', 'cena']);
  expect((await localDb.table('meal').get('m1')).slot).toBe('cena');
});

it('outbox pendiente de otra entidad con el mismo id no bloquea aplicar cambio del servidor', async () => {
  for (let i = 0; i < 50; i++)
    await save('water_log', { id: `w${i}`, ml: 1, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  await localDb.outbox.add({
    id: '2026-12-09',
    entity: 'wellness',
    op: 'upsert',
    data: { local_date: '2026-12-09' },
    updated_at: '2026-12-09T08:00:00.000Z',
  });
  await localDb.table('meal').put({ id: '2026-12-09', slot: 'comida', updated_at: '2026-12-09T08:00:00.000Z' });
  const { fn } = fakeServer({
    changes: [{ entity: 'meal', data: { id: '2026-12-09', slot: 'cena', updated_at: '2026-12-09T12:00:00.000Z' } }],
  });
  await syncNow(fn as any);
  expect((await localDb.table('meal').get('2026-12-09')).slot).toBe('cena');
});

it('serializa llamadas paralelas a syncNow con lock en memoria cuando no existe navigator.locks', async () => {
  await save('water_log', { id: 'w1', ml: 250, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  let inFlight = 0;
  let maxConcurrent = 0;
  const sentCounts: number[] = [];
  const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
    inFlight++;
    maxConcurrent = Math.max(maxConcurrent, inFlight);
    const body = JSON.parse(String(init.body)) as Sent;
    sentCounts.push(body.mutations.length);
    await new Promise((r) => setTimeout(r, 20));
    inFlight--;
    return new Response(
      JSON.stringify({ applied: body.mutations.map((m) => m.id), rejected: [], changes: [], cursor: 'c1' }),
    );
  });

  const [r1, r2] = await Promise.all([syncNow(fetchFn as any), syncNow(fetchFn as any)]);
  expect(maxConcurrent).toBe(1);
  expect(sentCounts).toEqual([1, 0]);
  expect(r1.sent + r2.sent).toBe(1);
});

it('usa navigator.locks.request("brazada-sync") cuando Web Locks API está disponible', async () => {
  await save('water_log', { id: 'w1', ml: 250, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  let chain: Promise<unknown> = Promise.resolve();
  const request = vi.fn((name: string, cb: () => Promise<unknown>) => {
    const run = chain.then(
      () => cb(),
      () => cb(),
    );
    chain = run.catch(() => undefined);
    return run;
  });
  const origLocks = (navigator as any).locks;
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  try {
    const { fn } = fakeServer();
    await Promise.all([syncNow(fn as any), syncNow(fn as any)]);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenNthCalledWith(1, SYNC_LOCK_NAME, expect.any(Function));
    expect(request).toHaveBeenNthCalledWith(2, SYNC_LOCK_NAME, expect.any(Function));
  } finally {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: origLocks });
  }
});

it('401 detiene el bucle, conserva outbox, emite evento y redirige a /login fuera de /login', async () => {
  for (let i = 0; i < 60; i++)
    await save('water_log', { id: `w${i}`, ml: 1, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  const assign = vi.fn();
  vi.stubGlobal('location', { pathname: '/', assign });
  const expired = vi.fn();
  window.addEventListener(AUTH_EXPIRED_EVENT, expired);
  const fetchFn = vi.fn(async () => new Response('unauthorized', { status: 401 }));

  try {
    await expect(syncNow(fetchFn as any)).rejects.toBeInstanceOf(SyncAuthError);
    expect(fetchFn).toHaveBeenCalledTimes(1); // no intenta el segundo lote
    expect(await localDb.outbox.count()).toBe(60);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/login');
  } finally {
    window.removeEventListener(AUTH_EXPIRED_EVENT, expired);
  }
});

it('401 en /login no redirige en bucle ni dispara evento de expiración', async () => {
  const assign = vi.fn();
  vi.stubGlobal('location', { pathname: '/login', assign });
  const expired = vi.fn();
  window.addEventListener(AUTH_EXPIRED_EVENT, expired);
  const fetchFn = vi.fn(async () => new Response('unauthorized', { status: 401 }));

  try {
    await expect(syncNow(fetchFn as any)).rejects.toMatchObject({ status: 401 });
    expect(expired).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener(AUTH_EXPIRED_EVENT, expired);
  }
});

it('pending_ai helpers encolan, listan, actualizan, borran y se limpian con clearLocalData', async () => {
  const e1 = await enqueuePendingAi({ id: 'p1', local_date: '2026-12-09', slot: 'comida', text: '2 tacos' });
  expect(e1.status).toBe('pending');
  expect(e1.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  expect((await listPendingAi('pending')).map((x) => x.id)).toEqual(['p1']);

  await updatePendingAi('p1', { status: 'ready', result: { items: [], hidden_additions: [], question: null } });
  expect((await listPendingAi('ready')).map((x) => x.id)).toEqual(['p1']);
  expect(await listPendingAi('pending')).toEqual([]);

  await deletePendingAi('p1');
  expect(await listPendingAi()).toEqual([]);

  await enqueuePendingAi({
    id: 'p2',
    local_date: '2026-12-09',
    slot: 'cena',
    photo_data_url: 'data:image/webp;base64,AA',
    photo_mime: 'image/webp',
  });
  localStorage.setItem('brazada.movement_profile', 'gym');
  localStorage.setItem('brazada.movement_profile_hint_dismissed', 'deporte');
  await clearLocalData();
  expect(await localDb.pending_ai.count()).toBe(0);
  // Nada del perfil de movimiento pasa a la siguiente cuenta en este teléfono.
  expect(localStorage.getItem('brazada.movement_profile')).toBeNull();
  expect(localStorage.getItem('brazada.movement_profile_hint_dismissed')).toBeNull();
});

it('clearLocalData borra el diagnóstico de Health Connect (meta y localStorage)', async () => {
  await localDb.meta.put({
    key: 'hc_diag',
    value: { days: 1, samples: 2, error: null, missingPermission: [], at: '2026-12-09T12:00:00.000Z' },
  });
  localStorage.setItem('hc_diag', '{"days":1}');
  localStorage.setItem('hc_last_sync', '123');
  localStorage.setItem('hc_backfilled_rhr', '1');
  await clearLocalData();
  expect(await localDb.meta.get('hc_diag')).toBeUndefined();
  expect(localStorage.getItem('hc_diag')).toBeNull();
  expect(localStorage.getItem('hc_last_sync')).toBeNull();
  expect(localStorage.getItem('hc_backfilled_rhr')).toBeNull();
});

it('processPendingAi procesa texto y foto, marca ready/error sin detener la cola y respeta offline', async () => {
  await enqueuePendingAi({
    id: 'p1',
    local_date: '2026-12-09',
    slot: 'desayuno',
    text: '2 huevos',
    created_at: '2026-12-09T08:00:00.000Z',
  });
  await enqueuePendingAi({
    id: 'p2',
    local_date: '2026-12-09',
    slot: 'comida',
    text: 'falla',
    created_at: '2026-12-09T13:00:00.000Z',
  });
  await enqueuePendingAi({
    id: 'p3',
    local_date: '2026-12-09',
    slot: 'cena',
    photo_data_url: 'data:image/webp;base64,BBBB',
    photo_mime: 'image/webp',
    text: 'sin aceite',
    created_at: '2026-12-09T20:00:00.000Z',
  });

  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
  const offlineFetch = vi.fn();
  expect(await processPendingAi(offlineFetch as any)).toEqual({ processed: 0, ready: 0, failed: 0 });
  expect(offlineFetch).not.toHaveBeenCalled();

  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (body.text === 'falla') return new Response('err', { status: 500 });
    return new Response(
      JSON.stringify({
        items: [{ name_es: body.image ? 'Plato' : 'Huevo', grams: 100 }],
        hidden_additions: [],
        question: null,
      }),
    );
  });

  const res = await processPendingAi(fetchFn as any);
  expect(res).toEqual({ processed: 3, ready: 2, failed: 1 });
  expect(fetchFn).toHaveBeenCalledTimes(3);
  expect(await localDb.pending_ai.get('p1')).toMatchObject({
    status: 'ready',
    result: expect.objectContaining({ items: [expect.objectContaining({ name_es: 'Huevo' })] }),
  });
  expect(await localDb.pending_ai.get('p2')).toMatchObject({ status: 'error', error: expect.stringMatching(/500/) });
  expect(await localDb.pending_ai.get('p3')).toMatchObject({
    status: 'ready',
    result: expect.objectContaining({ items: [expect.objectContaining({ name_es: 'Plato' })] }),
  });
});

it('syncNow ejecuta processPendingAi al final sin romper el sync si un ítem falla', async () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  await save('water_log', { id: 'w1', ml: 250, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  await enqueuePendingAi({ id: 'p1', local_date: '2026-12-09', slot: 'comida', text: '2 tortillas' });

  const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/sync') {
      const body = JSON.parse(String(init.body)) as Sent;
      return new Response(
        JSON.stringify({ applied: body.mutations.map((m) => m.id), rejected: [], changes: [], cursor: 'c1' }),
      );
    }
    if (url === '/api/meals/parse') {
      return new Response(
        JSON.stringify({ items: [{ name_es: 'Tortilla', grams: 60 }], hidden_additions: [], question: null }),
      );
    }
    return new Response('not found', { status: 404 });
  });

  const synced = await syncNow(fetchFn as any);
  expect(synced.sent).toBe(1);
  expect(await localDb.pending_ai.get('p1')).toMatchObject({ status: 'ready' });
});

it('si el servidor dice more=true, sigue pidiendo páginas hasta que termine', async () => {
  let calls = 0;
  const fn = vi.fn(async () => {
    calls++;
    return new Response(
      JSON.stringify({ applied: [], rejected: [], changes: [], cursor: `c${calls}`, more: calls < 3 }),
      { status: 200 },
    );
  });
  const r = await syncNow(fn as any);
  expect(calls).toBe(3);
  expect(r.sent).toBe(0);
  expect((await localDb.meta.get('cursor'))?.value).toBe('c3');
});

it('backoffMs crece, se topa en 15 min y respeta Retry-After', async () => {
  const { backoffMs } = await import('../../src/web/db/sync');
  expect(backoffMs(1)).toBe(30_000);
  expect(backoffMs(2)).toBe(60_000);
  expect(backoffMs(20)).toBe(15 * 60_000);
  expect(backoffMs(1, 120_000)).toBe(120_000);
  expect(backoffMs(1, 99 * 60_000)).toBe(15 * 60_000);
});

it('429 con Retry-After lanza SyncHttpError con la espera', async () => {
  const { SyncHttpError } = await import('../../src/web/db/sync');
  await save('meal', { id: 'rl1', slot: 'comida', eaten_at: '2026-12-09T18:00:00Z', input_mode: 'manual' } as any);
  const fn = vi.fn(async () => new Response('x', { status: 429, headers: { 'retry-after': '7' } }));
  const err = await syncNow(fn as any).catch((e) => e);
  expect(err).toBeInstanceOf(SyncHttpError);
  expect(err.status).toBe(429);
  expect(err.retryAfterMs).toBe(7000);
});

it('clearLocalData borra rutinas guiadas y sesiones de piscina a medias', async () => {
  sessionStorage.setItem('brazada.player_state.2026-12-10.x', '{}');
  sessionStorage.setItem('brazada.pool:x', '{}');
  sessionStorage.setItem('brazada.checkin_result', 'ok');
  sessionStorage.setItem('ajena', '1');
  await clearLocalData();
  expect(Object.keys(sessionStorage)).toEqual(['ajena']);
});

it('clearLocalData borra todas las claves de la app y conserva solo preferencias del dispositivo', async () => {
  const leaked = [
    'brazada.hc_write',
    'hc_written',
    'hc_backfilled_types',
    'brazada.med_reminders',
    'progress:last',
    'mascot:peak_xp',
    'breath-prefs',
    'breath-presets',
    'brazada.ai_feedback',
    'brazada.player_tempo',
    'brazada.units',
    'brazada.tz.u1',
  ];
  for (const k of leaked) localStorage.setItem(k, '1');
  localStorage.setItem('brazada.theme', 'dark');
  localStorage.setItem('brazada.ios_install_hidden', '1');
  sessionStorage.setItem('brazada.checkin_result', 'listo');

  await clearLocalData();

  for (const k of leaked) expect(localStorage.getItem(k), k).toBeNull();
  expect(sessionStorage.getItem('brazada.checkin_result')).toBeNull();
  expect(localStorage.getItem('brazada.theme')).toBe('dark');
  expect(localStorage.getItem('brazada.ios_install_hidden')).toBe('1');
});

it('localDb contiene todas las entidades de ENTITIES y las 5 tablas auxiliares', () => {
  const names = new Set(localDb.tables.map((t) => t.name));
  for (const e of [...ENTITIES, 'outbox', 'meta', 'foods', 'exercises', 'pending_ai']) {
    expect(names.has(e), e).toBe(true);
  }
});

it('una petición que no contesta se aborta, conserva la cola y suelta el candado', async () => {
  await save('water_log', { id: 'w1', ml: 250, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  const realSetTimeout = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: any, ms?: number, ...a: any[]) =>
    realSetTimeout(fn, ms === 30_000 ? 20 : ms, ...a)) as any);
  const hang = vi.fn(
    (_u: string, init: RequestInit) =>
      new Promise((_, reject) => {
        init.signal!.addEventListener('abort', () => reject(new DOMException('abortado', 'AbortError')));
      }),
  );
  await expect(syncNow(hang as any)).rejects.toThrow('abortado');
  expect(await localDb.outbox.count()).toBe(1);
  expect((await syncNow(fakeServer().fn as any)).sent).toBe(1);
});

it('reenviar con éxito quita el rechazo anterior', async () => {
  await localDb.meta.put({
    key: 'rejected',
    value: [
      { id: 'w1', entity: 'water_log', reason: 'conflicto', at: 'x' },
      { id: 'w2', entity: 'water_log', reason: 'conflicto', at: 'x' },
    ],
  });
  await save('water_log', { id: 'w1', ml: 250, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  await syncNow(fakeServer().fn as any);
  expect((await getRejected()).map((r) => r.id)).toEqual(['w2']);
});

it('las sincronizaciones en espera comparten una sola corrida', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const { fn } = fakeServer();
  const slow = vi.fn(async (u: string, init: RequestInit) => {
    await gate;
    return fn(u, init);
  });
  const first = syncNow(slow as any);
  await vi.waitFor(() => expect(slow).toHaveBeenCalledTimes(1));
  await save('water_log', { id: 'w1', ml: 250, logged_at: '2026-12-09T20:00:00.000Z', local_date: '2026-12-09' });
  const waiting = [syncNow(slow as any), syncNow(slow as any), syncNow(slow as any)];
  release();
  await Promise.all([first, ...waiting]);
  // La primera hace dos vueltas (lo guardado llegó a la mitad) y las tres en espera, una sola.
  expect(slow).toHaveBeenCalledTimes(3);
  expect(await localDb.outbox.count()).toBe(0);
});

it('restore deshace un borrado y lo encola después del delete', async () => {
  await save('meal', { id: 'm1', local_date: '2026-12-09', slot: 'comida' });
  await remove('meal', 'm1');
  expect(await restore('meal', 'm1')).toBe(true);
  expect((await localDb.table('meal').get('m1')).deleted_at).toBeNull();
  expect((await localDb.outbox.orderBy('seq').toArray()).map((m) => m.op)).toEqual(['upsert', 'delete', 'upsert']);
  expect(await restore('meal', 'nada')).toBe(false);
});
