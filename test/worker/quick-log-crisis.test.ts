import { env, SELF } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb, grantConsent } from './helpers';

beforeEach(resetDb);

async function login() {
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id,email,created_at,tz) VALUES ('u1','u1@x.com','2026-12-09T12:00:00Z','America/Mexico_City')",
    ),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s_u1','u1','2999-01-01T00:00:00Z')"),
    grantConsent('u1'),
  ]);
  return { cookie: 'sid=s_u1', 'content-type': 'application/json' };
}

it('dictado con ideación o conducta alimentaria de riesgo: mensaje fijo de apoyo, sin IA ni cuota', async () => {
  const h = await login();
  for (const [text, crisis] of [
    ['ya no aguanto más, quiero morir', 'crisis'],
    ['solo como 400 calorías', 'alimentacion'],
  ] as const) {
    const r = await SELF.fetch('https://x/api/ai/quick-log', {
      method: 'POST',
      headers: h,
      body: JSON.stringify({ text }),
    });
    expect(r.status).toBe(200);
    const b = (await r.json()) as { error: string; crisis: string; message: string };
    expect(b).toMatchObject({ error: 'no_entendido', crisis });
    expect(b.message).toContain('800 911 2000');
  }
  expect((await env.DB.prepare("SELECT count(*) n FROM ai_runs WHERE user_id='u1'").first<any>()).n).toBe(0);
});
