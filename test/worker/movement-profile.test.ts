import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { upsertRow } from '../../src/worker/sync/apply';
import { resetDb } from './helpers';

beforeEach(resetDb);

describe('movement_profile', () => {
  it('un cliente viejo que empuja el perfil sin el campo no borra movement_profile', async () => {
    await env.DB.prepare(
      `INSERT INTO users (id, email, tz, created_at) VALUES ('m1', 'm1@x.com', 'America/Mexico_City', '2026-01-01T00:00:00Z')`,
    ).run();
    const base = { protein_g_per_kg: 1.8, pool_length_m: 25 };
    await upsertRow(env.DB, 'm1', 'profile', {
      ...base,
      movement_profile: 'deporte',
      updated_at: '2026-12-01T00:00:00Z',
    } as any);
    await upsertRow(env.DB, 'm1', 'profile', { ...base, goal: 'ganar', updated_at: '2026-12-02T00:00:00Z' } as any);
    const row = await env.DB.prepare('SELECT movement_profile, goal FROM profiles WHERE user_id = ?')
      .bind('m1')
      .first();
    expect(row).toEqual({ movement_profile: 'deporte', goal: 'ganar' });
  });
});
