import 'fake-indexeddb/auto';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  localDb,
  enqueuePendingAi,
  listPendingAi,
  claimPendingAi,
  releaseStalePendingAi,
  PendingAiFullError,
  MAX_PENDING_AI_ITEMS,
} from '../../src/web/db/local';
import { processPendingAi, stopAutoSync } from '../../src/web/db/sync';

beforeEach(async () => {
  stopAutoSync();
  await localDb.delete();
  await localDb.open();
});
afterEach(() => {
  stopAutoSync();
  vi.restoreAllMocks();
});

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

it('kind por omisión es meal y se filtra por kind', async () => {
  await enqueuePendingAi({ id: 'pend_m1', local_date: '2026-12-14', slot: 'comida', text: 'huevo' });
  await enqueuePendingAi({ id: 'pend_q1', kind: 'quick_log', local_date: '2026-12-14', slot: '', text: 'nadé 1500' });
  expect((await listPendingAi(undefined, 'meal')).map((e) => e.id)).toEqual(['pend_m1']);
  expect((await listPendingAi(undefined, 'quick_log')).map((e) => e.id)).toEqual(['pend_q1']);
  expect((await localDb.pending_ai.get('pend_m1'))?.kind).toBe('meal');
});

it('la bandeja rechaza más de MAX ítems o demasiados bytes', async () => {
  for (let i = 0; i < MAX_PENDING_AI_ITEMS; i++) {
    await enqueuePendingAi({ id: `pend_${i}`, local_date: '2026-12-14', slot: 'comida', text: 'x' });
  }
  await expect(
    enqueuePendingAi({ id: 'pend_extra', local_date: '2026-12-14', slot: 'comida', text: 'x' }),
  ).rejects.toBeInstanceOf(PendingAiFullError);
  await localDb.pending_ai.clear();
  await expect(
    enqueuePendingAi({
      id: 'pend_big',
      local_date: '2026-12-14',
      slot: 'comida',
      photo_data_url: 'a'.repeat(16_000_000),
    }),
  ).rejects.toBeInstanceOf(PendingAiFullError);
});

it('el reclamo es exclusivo y un reclamo viejo se libera', async () => {
  await enqueuePendingAi({ id: 'pend_m1', local_date: '2026-12-14', slot: 'comida', text: 'huevo' });
  expect(await claimPendingAi('pend_m1')).toMatchObject({ status: 'processing' });
  expect(await claimPendingAi('pend_m1')).toBeNull();
  expect(await releaseStalePendingAi(2 * 60_000, Date.now() + 5 * 60_000)).toBe(1);
  expect((await localDb.pending_ai.get('pend_m1'))?.status).toBe('pending');
});

it('envía Idempotency-Key y despacha quick_log a /api/ai/quick-log', async () => {
  await enqueuePendingAi({ id: 'pend_m1', local_date: '2026-12-14', slot: 'comida', text: 'huevo' });
  await enqueuePendingAi({
    id: 'pend_q1',
    kind: 'quick_log',
    local_date: '2026-12-14',
    slot: '',
    text: 'nadé 1500 en 40 min',
  });
  const calls: { url: string; key: string | null; body: any }[] = [];
  const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, key: new Headers(init.headers).get('idempotency-key'), body: JSON.parse(String(init.body)) });
    return url.includes('quick-log')
      ? ok({ workout: null, water_ml: 500, pain: [] })
      : ok({ items: [], hidden_additions: [], question: null });
  });
  const r = await processPendingAi(fetchFn as any);
  expect(r.ready).toBe(2);
  expect(calls).toEqual([
    { url: '/api/meals/parse', key: 'pend_m1', body: { slot: 'comida', text: 'huevo' } },
    { url: '/api/ai/quick-log', key: 'pend_q1', body: { text: 'nadé 1500 en 40 min' } },
  ]);
  expect(await localDb.pending_ai.get('pend_q1')).toMatchObject({ status: 'ready', result: { water_ml: 500 } });
});

it('llamadas paralelas no procesan dos veces el mismo ítem', async () => {
  await enqueuePendingAi({ id: 'pend_m1', local_date: '2026-12-14', slot: 'comida', text: 'huevo' });
  const fetchFn = vi.fn(async () => ok({ items: [], hidden_additions: [], question: null }));
  await Promise.all([processPendingAi(fetchFn as any), processPendingAi(fetchFn as any)]);
  expect(fetchFn).toHaveBeenCalledTimes(1);
});

it('409 (en proceso en el servidor) deja el ítem pendiente; 429 suma intento', async () => {
  await enqueuePendingAi({ id: 'pend_m1', local_date: '2026-12-14', slot: 'comida', text: 'huevo' });
  await processPendingAi((async () => new Response('{}', { status: 409 })) as any);
  expect(await localDb.pending_ai.get('pend_m1')).toMatchObject({ status: 'pending' });
  await processPendingAi((async () => new Response('{}', { status: 429 })) as any);
  expect(await localDb.pending_ai.get('pend_m1')).toMatchObject({ status: 'error', attempts: 1 });
});

it('403 por falta de permiso conserva el ítem y dice cómo darlo', async () => {
  await enqueuePendingAi({ id: 'pend_m1', local_date: '2026-12-14', slot: 'comida', text: 'huevo' });
  const body = JSON.stringify({ error: 'consentimiento_requerido' });
  await processPendingAi((async () => new Response(body, { status: 403 })) as any);
  const item = await localDb.pending_ai.get('pend_m1');
  expect(item).toMatchObject({ status: 'error', text: 'huevo' });
  expect(item!.error).toMatch(/necesitamos tu permiso sobre tus datos de salud/);
});

it('503 por IA en pausa conserva el ítem y lo explica', async () => {
  await enqueuePendingAi({ id: 'pend_m1', local_date: '2026-12-14', slot: 'comida', text: 'huevo' });
  const body = JSON.stringify({ error: 'ia_pausada' });
  await processPendingAi((async () => new Response(body, { status: 503 })) as any);
  const item = await localDb.pending_ai.get('pend_m1');
  expect(item).toMatchObject({ status: 'error', text: 'huevo' });
  expect(item!.error).toMatch(/IA está en pausa por hoy/);
});
