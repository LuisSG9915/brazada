import { createExecutionContext, env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { resetDb } from './helpers';
import worker, { purgeExpiredAuth } from '../../src/worker/index';
import { deleteAccountData } from '../../src/worker/account/routes';
import type { FeedbackItem } from '../../src/shared/feedback';

const REV = { REVIEWER_EMAILS: 'rev@x.com' };

beforeEach(async () => {
  await resetDb();
  await env.DB.batch(
    ['ana', 'rev'].flatMap((u) => [
      env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, '2026-12-09'),
      env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(u, u),
    ]),
  );
});

const call = (path: string, sid: string, body?: unknown) =>
  (worker as any).fetch(
    new Request(`https://x${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { cookie: `sid=${sid}`, 'content-type': 'application/json', 'user-agent': 'Pixel 8' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { ...env, ...REV },
    createExecutionContext(),
  ) as Promise<Response>;
const msg = (id: string, extra: object = {}) => ({ id, kind: 'problema', message: 'No guarda mi cena', ...extra });
const inbox = async () => (await (await call('/api/feedback', 'rev')).json()) as FeedbackItem[];

it('guarda el mensaje con la pantalla y el teléfono, y el revisor lo ve con el correo para contestar', async () => {
  expect((await call('/api/feedback', '', msg('fb-00001'))).status).toBe(401);
  expect((await call('/api/feedback', 'ana', msg('fb-00001', { route: '/comida/nueva' }))).status).toBe(204);
  expect(await inbox()).toMatchObject([
    {
      id: 'fb-00001',
      kind: 'problema',
      message: 'No guarda mi cena',
      route: '/comida/nueva',
      device: 'Pixel 8',
      email: 'ana@x.com',
      resolved_at: null,
    },
  ]);
  expect((await call('/api/feedback', 'ana')).status).toBe(403);
});

it('rechaza mensajes vacíos, enormes o de un tipo que no existe', async () => {
  for (const bad of [{ message: '  ' }, { message: 'x'.repeat(2001) }, { kind: 'otro' }, { id: 'x' }])
    expect((await call('/api/feedback', 'ana', msg('fb-00001', bad))).status).toBe(400);
  expect(await inbox()).toEqual([]);
});

it('reintentar el mismo envío no lo duplica', async () => {
  await call('/api/feedback', 'ana', msg('fb-00001'));
  expect((await call('/api/feedback', 'ana', msg('fb-00001'))).status).toBe(204);
  expect(await inbox()).toHaveLength(1);
});

it('acepta hasta 10 mensajes al día por persona', async () => {
  for (let i = 0; i < 10; i++) expect((await call('/api/feedback', 'ana', msg(`fb-0000${i}`))).status).toBe(204);
  expect((await call('/api/feedback', 'ana', msg('fb-00010'))).status).toBe(429);
  // Reintentar uno que sí llegó no es un mensaje más.
  expect((await call('/api/feedback', 'ana', msg('fb-00009'))).status).toBe(204);
  expect((await call('/api/feedback', 'rev', msg('fb-00011'))).status).toBe(204);
});

it('el revisor marca un mensaje como atendido, pasa al final y se puede reabrir', async () => {
  await call('/api/feedback', 'ana', msg('fb-00001'));
  await env.DB.prepare("UPDATE feedback SET created_at = '2026-12-01T00:00:00Z'").run();
  await call('/api/feedback', 'ana', msg('fb-00002'));
  expect((await call('/api/feedback/fb-00002/resolve', 'ana', { resolved: true })).status).toBe(403);
  expect((await call('/api/feedback/fb-00002/resolve', 'rev', { resolved: true })).status).toBe(204);
  const rows = await inbox();
  expect(rows.map((r) => r.id)).toEqual(['fb-00001', 'fb-00002']);
  expect(rows[1]!.resolved_at).not.toBeNull();
  await call('/api/feedback/fb-00002/resolve', 'rev', { resolved: false });
  expect((await inbox()).map((r) => r.id)).toEqual(['fb-00002', 'fb-00001']);
  expect((await call('/api/feedback/nada/resolve', 'rev', { resolved: true })).status).toBe(404);
});

it('se borra con la cuenta y a los 180 días, y sale en la copia de mis datos', async () => {
  await call('/api/feedback', 'ana', msg('fb-00001'));
  await call('/api/feedback', 'rev', msg('fb-00002'));
  expect(await (await call('/api/export/csv/feedback', 'ana')).text()).toContain('No guarda mi cena');
  await deleteAccountData({ DB: env.DB }, 'ana');
  expect((await inbox()).map((r) => r.id)).toEqual(['fb-00002']);
  await purgeExpiredAuth(env.DB, new Date(Date.now() + 179 * 86_400_000).toISOString());
  expect((await env.DB.prepare('SELECT id FROM feedback').all()).results).toHaveLength(1);
  await purgeExpiredAuth(env.DB, new Date(Date.now() + 181 * 86_400_000).toISOString());
  expect((await env.DB.prepare('SELECT id FROM feedback').all()).results).toHaveLength(0);
});
