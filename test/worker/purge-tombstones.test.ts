import { env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { purgeTombstones } from '../../src/worker/purge-tombstones';
import { resetDb } from './helpers';

beforeEach(resetDb);

const NOW = new Date('2026-12-18T09:00:00Z');
const ins = (id: string, deleted: string | null) =>
  env.DB.prepare(
    `INSERT INTO cycle_logs (id, user_id, local_date, flow, updated_at, deleted_at) VALUES (?, 'u1', '2026-10-01', 1, '2026-10-01T00:00:00Z', ?)`,
  )
    .bind(id, deleted)
    .run();

it('purga solo tombstones con más de 90 días', async () => {
  await ins('viejo', '2026-08-01T00:00:00Z');
  await ins('reciente', '2026-12-01T00:00:00Z');
  await ins('vivo', null);
  await purgeTombstones(env.DB, NOW);
  const ids = (await env.DB.prepare('SELECT id FROM cycle_logs ORDER BY id').all<{ id: string }>()).results.map(
    (r) => r.id,
  );
  expect(ids).toEqual(['reciente', 'vivo']);
});
