import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb } from './helpers';
import { runR2OrphanGc } from '../../src/worker/meals/r2-gc';
import { buildGatewayOptions, workersAi } from '../../src/worker/ai/workers-ai';
import { runMealReminders } from '../../src/worker/push/reminders';
import type { PushPayload, PushSubscriptionRow } from '../../src/worker/push/webpush';

const NOW = new Date('2026-12-10T09:00:00Z');
const OLD_UPLOADED = new Date('2026-12-08T08:00:00Z'); // > 24h
const LONG_AGO = new Date('2026-11-08T08:00:00Z'); // > 30 días
const FRESH_UPLOADED = new Date('2026-12-10T05:00:00Z'); // 4h ago (< 24h)

type FakeObj = { key: string; uploaded: Date };

function fakeR2(initial: FakeObj[]) {
  const store = new Map(initial.map((o) => [o.key, o]));
  const deletedBatches: string[][] = [];
  const listCalls: { cursor?: string; limit?: number }[] = [];

  const bucket = {
    async head(key: string) {
      return store.get(key) ?? null;
    },
    async list(opts?: { cursor?: string; limit?: number }) {
      listCalls.push({ cursor: opts?.cursor, limit: opts?.limit });
      const all = [...store.values()].sort((a, b) => a.key.localeCompare(b.key));
      const remaining = opts?.cursor ? all.filter((o) => o.key > opts.cursor!) : all;
      const limit = opts?.limit ?? 1000;
      const slice = remaining.slice(0, limit);
      const truncated = remaining.length > slice.length;
      return {
        objects: slice,
        truncated,
        cursor: truncated ? slice[slice.length - 1].key : undefined,
      };
    },
    async delete(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      deletedBatches.push(list);
      for (const k of list) store.delete(k);
    },
  } as unknown as R2Bucket;

  return { bucket, store, deletedBatches, listCalls };
}

beforeEach(async () => {
  await resetDb();
  await env.DB.prepare(
    "INSERT INTO users (id, email, tz, created_at) VALUES ('u1', 'u1@x.com', 'America/Mexico_City', '2026-12-01T00:00:00Z')",
  ).run();
});

describe('runR2OrphanGc', () => {
  it('es no-op seguro cuando falta el binding PHOTOS', async () => {
    const res = await runR2OrphanGc({ DB: env.DB, PHOTOS: undefined }, { now: NOW });
    expect(res).toEqual({ scanned: 0, deleted: 0, skipped: 0, truncated: false });
  });

  it('elimina solo fotos huérfanas con más de 24 h y conserva referenciadas, etiquetas y recientes', async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO meals (id, user_id, local_date, eaten_at, slot, input_mode, photo_key, updated_at) VALUES ('m_live', 'u1', '2026-12-08', '2026-12-08T14:00:00Z', 'comida', 'photo', 'u1/live.webp', '2026-12-08T14:00:00Z')",
      ),
      env.DB.prepare(
        "INSERT INTO meals (id, user_id, local_date, eaten_at, slot, input_mode, photo_key, updated_at, deleted_at) VALUES ('m_del', 'u1', '2026-12-08', '2026-12-08T15:00:00Z', 'cena', 'photo', 'u1/soft-deleted.webp', '2026-12-08T15:00:00Z', '2026-12-08T16:00:00Z')",
      ),
      env.DB.prepare(
        "INSERT INTO foods (id, name_es, source, kcal, protein_g, carbs_g, fat_g, label_photo_key, updated_at) VALUES ('f1', 'Yogurt', 'user', 60, 5, 6, 1, 'labels/u1/label-live.webp', '2026-12-08T14:00:00Z')",
      ),
    ]);

    const r2 = fakeR2([
      { key: 'u1/live.webp', uploaded: OLD_UPLOADED },
      { key: 'u1/soft-deleted.webp', uploaded: OLD_UPLOADED },
      { key: 'u1/orphan-old.webp', uploaded: LONG_AGO },
      // Analizada hace dos días y aún sin guardar en el teléfono: espera.
      { key: 'u1/sin-guardar.webp', uploaded: OLD_UPLOADED },
      { key: 'u1/orphan-fresh.webp', uploaded: FRESH_UPLOADED },
      { key: 'labels/u1/label-live.webp', uploaded: OLD_UPLOADED },
      { key: 'labels/u1/label-orphan.webp', uploaded: OLD_UPLOADED },
    ]);

    const res = await runR2OrphanGc({ DB: env.DB, PHOTOS: r2.bucket }, { now: NOW });
    expect(res).toEqual({ scanned: 7, deleted: 3, skipped: 4, truncated: false });
    expect([...r2.store.keys()].sort()).toEqual([
      'labels/u1/label-live.webp',
      'u1/live.webp',
      'u1/orphan-fresh.webp',
      'u1/sin-guardar.webp',
    ]);
  });

  it('pagina correctamente y respeta maxPages cuando el bucket es grande', async () => {
    const objs: FakeObj[] = Array.from({ length: 5 }, (_, i) => ({
      key: `u1/orphan-${i}.webp`,
      uploaded: LONG_AGO,
    }));
    const r2 = fakeR2(objs);

    const first = await runR2OrphanGc({ DB: env.DB, PHOTOS: r2.bucket }, { now: NOW, listLimit: 2, maxPages: 2 });
    expect(first.scanned).toBe(4);
    expect(first.deleted).toBe(4);
    expect(first.truncated).toBe(true);
    expect(r2.listCalls).toHaveLength(2);
    expect(r2.store.size).toBe(1);

    const second = await runR2OrphanGc({ DB: env.DB, PHOTOS: r2.bucket }, { now: NOW, listLimit: 2, maxPages: 2 });
    expect(second).toEqual({ scanned: 1, deleted: 1, skipped: 0, truncated: false });
    expect(r2.store.size).toBe(0);
  });
});

describe('AI Gateway cache options', () => {
  it('omite opciones cuando AI_GATEWAY_ID está vacío y agrega cf-aig-cache-ttl cuando se configura', async () => {
    expect(buildGatewayOptions('', { cacheTtl: 3600 })).toBeUndefined();
    expect(buildGatewayOptions('brazada')).toEqual({
      gateway: { id: 'brazada' },
      extraHeaders: { 'cf-aig-collect-log-payload': 'false' },
    });
    expect(buildGatewayOptions('brazada', { cacheTtl: 3600 })).toEqual({
      gateway: { id: 'brazada', cacheTtl: 3600 },
      extraHeaders: { 'cf-aig-collect-log-payload': 'false', 'cf-aig-cache-ttl': '3600' },
    });

    const run = vi.fn(async () => ({ choices: [{ message: { content: '{"ok":true}' } }] }));
    const provider = workersAi({ ...env, AI: { run }, AI_GATEWAY_ID: 'brazada' } as any, undefined, { cacheTtl: 600 });
    await provider.complete({ system: 'S', user: 'U' }, 'standard');
    const [, , opts] = run.mock.calls[0] as any[];
    expect(opts).toEqual({
      gateway: { id: 'brazada', cacheTtl: 600 },
      extraHeaders: { 'cf-aig-collect-log-payload': 'false', 'cf-aig-cache-ttl': '600' },
    });
  });
});

describe('Push reminder actions', () => {
  it('incluye botones de acción en recordatorios de comida', async () => {
    await env.DB.prepare(
      "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth) VALUES ('ps1', 'u1', 'https://push.example/u1', 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAAAA')",
    ).run();

    const sent: (PushPayload & { actions?: { action: string; title: string; url?: string }[] })[] = [];
    const fakeSend = async (_sub: PushSubscriptionRow, payload: PushPayload) => {
      sent.push(payload as any);
      return { ok: true, status: 201, gone: false };
    };

    const tEnv = {
      ...env,
      VAPID_PUBLIC_KEY: 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      VAPID_PRIVATE_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      VAPID_SUBJECT: 'mailto:codigos@lectal.app',
    };

    // 11:05 America/Mexico_City = 17:05 UTC
    await runMealReminders(tEnv, new Date('2026-12-10T17:05:00Z'), fakeSend);
    expect(sent).toHaveLength(1);
    expect(sent[0].actions).toEqual([
      { action: 'log_meal', title: 'Registrar desayuno', url: '/comida/nueva?slot=desayuno' },
      { action: 'log_water', title: '+250 ml agua', url: '/?quick=water' },
    ]);
  });
});
