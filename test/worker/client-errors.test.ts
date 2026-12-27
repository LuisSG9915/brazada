import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { scrubError } from '../../src/worker/client-errors';
import { purgeExpiredAuth } from '../../src/worker/index';

beforeEach(resetDb);

async function mk() {
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id,email,created_at,tz) VALUES ('u1','u1@x.com','2026-12-09T12:00:00Z','America/Mexico_City')",
    ),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s_u1','u1','2999-01-01T00:00:00Z')"),
  ]);
  return { cookie: 'sid=s_u1', 'content-type': 'application/json' };
}
const post = (h: Record<string, string>, b: unknown) =>
  SELF.fetch('https://x/api/client-errors', { method: 'POST', headers: h, body: JSON.stringify(b) });

it('scrubError quita correos, ids y números largos', () => {
  const t = scrubError(
    'falló para ana@mail.com id 123456789 en /x?token=abc uuid 123e4567-e89b-12d3-a456-426614174000',
    300,
  );
  expect(t).not.toContain('ana@mail.com');
  expect(t).not.toContain('123456789');
  expect(t).not.toContain('token=abc');
  expect(t).not.toContain('123e4567');
  const u = scrubError('/entreno/sesion/01JFQ8X7K2M3N4P5Q6R7S8T9VW', 300);
  expect(u).toBe('/entreno/sesion/[id]');
  expect(u).not.toContain('01JFQ8X7K2M3N4P5Q6R7S8T9VW');
});

it('guarda el error sin quién fue y exige sesión', async () => {
  expect((await post({ 'content-type': 'application/json' }, { message: 'x', route: '/' })).status).toBe(401);
  const h = await mk();
  expect((await post(h, { message: 'TypeError: x is undefined (ana@mail.com)', route: '/progreso' })).status).toBe(204);
  const rows = await env.DB.prepare('SELECT * FROM client_errors').all<Record<string, unknown>>();
  expect(rows.results).toHaveLength(1);
  expect(Object.keys(rows.results[0]!)).not.toContain('user_id');
  expect(String(rows.results[0]!.message)).not.toContain('ana@mail.com');
  expect((await post(h, { message: 1 })).status).toBe(400);
});

it('la purga borra errores de más de 30 días', async () => {
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO client_errors (id, at, route, message) VALUES ('a','2026-10-01T00:00:00Z','/','viejo')",
    ),
    env.DB.prepare(
      "INSERT INTO client_errors (id, at, route, message) VALUES ('b','2026-12-15T00:00:00Z','/','nuevo')",
    ),
  ]);
  await purgeExpiredAuth(env.DB, '2026-12-18T00:00:00Z');
  const ids = (await env.DB.prepare('SELECT id FROM client_errors').all<{ id: string }>()).results.map((r) => r.id);
  expect(ids).toEqual(['b']);
});
