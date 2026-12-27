import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { grantConsent, resetDb } from './helpers';
import { normalizeTime, parseSleepScreenshot } from '../../src/worker/wellness/parse-sleep';
import type { AiProvider } from '../../src/worker/ai/provider';
import { localDate } from '../../src/shared/dates';
import { newId } from '../../src/shared/ids';

const NOW = '2026-12-10T12:00:00Z';
const DATA_URL = 'data:image/webp;base64,AAAA';

async function login(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, `${userId}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
    grantConsent(userId),
  ]);
  return { cookie: `sid=s_${userId}` };
}

const fake = (...texts: string[]): AiProvider & { calls: number; lastReq?: any } => {
  const p: AiProvider & { calls: number; lastReq?: any } = {
    name: 'fake',
    model: 'fake',
    calls: 0,
    async complete(req) {
      p.lastReq = req;
      const t = texts[Math.min(p.calls, texts.length - 1)];
      p.calls++;
      return { text: t };
    },
  };
  return p;
};

const sleepOut = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    sleep_h: null,
    bed_time: null,
    wake_time: null,
    deep_min: null,
    rem_min: null,
    light_min: null,
    awake_min: null,
    score: null,
    resting_hr: null,
    hrv_ms: null,
    note: null,
    ...over,
  });

beforeEach(resetDb);

it('normalizeTime convierte formatos 24h y 12h a HH:MM', () => {
  expect(normalizeTime('23:30')).toBe('23:30');
  expect(normalizeTime('6:45')).toBe('06:45');
  expect(normalizeTime('11:30 p.m.')).toBe('23:30');
  expect(normalizeTime('6:45 a.m.')).toBe('06:45');
  expect(normalizeTime('12:15 AM')).toBe('00:15');
  expect(normalizeTime('12:15 PM')).toBe('12:15');
  expect(normalizeTime('25:00')).toBeNull();
  expect(normalizeTime(null)).toBeNull();
});

it('extrae análisis de sueño de captura, pasa images y registra ai_runs como read_screenshot', async () => {
  await login('u1');
  const p = fake(
    sleepOut({
      sleep_h: 7.25,
      bed_time: '23:30',
      wake_time: '06:45',
      deep_min: 85,
      rem_min: 110,
      light_min: 240,
      awake_min: 18,
      score: 81,
      resting_hr: 54,
      hrv_ms: 48,
    }),
  );

  const r = await parseSleepScreenshot({ env, userId: 'u1', provider: p }, { image: DATA_URL });
  expect(p.lastReq.images).toEqual([DATA_URL]);
  expect(r).toMatchObject({
    sleep_h: 7.25,
    bed_time: '23:30',
    wake_time: '06:45',
    deep_min: 85,
    rem_min: 110,
    light_min: 240,
    awake_min: 18,
    score: 81,
    resting_hr: 54,
    hrv_ms: 48,
    ai_run_id: expect.any(String),
  });

  const run = await env.DB.prepare('SELECT kind, status FROM ai_runs WHERE user_id = ?').bind('u1').first<any>();
  expect(run).toEqual({ kind: 'read_screenshot', status: 'ok' });
});

it('normaliza horas 12h y calcula sleep_h cuando el modelo solo da bed_time y wake_time', async () => {
  await login('u1');
  const p = fake(sleepOut({ bed_time: '11:30 p.m.', wake_time: '6:45 a.m.' }));
  const r: any = await parseSleepScreenshot({ env, userId: 'u1', provider: p }, { image: DATA_URL });
  expect(r.bed_time).toBe('23:30');
  expect(r.wake_time).toBe('06:45');
  expect(r.sleep_h).toBe(7.25);
  expect(r.error).toBeUndefined();
});

it('devuelve no_entendido si la imagen no trae datos de sueño o falla el JSON del modelo', async () => {
  await login('u1');
  const pEmpty = fake(sleepOut({ note: 'No es una pantalla de sueño.' }));
  const rEmpty: any = await parseSleepScreenshot({ env, userId: 'u1', provider: pEmpty }, { image: DATA_URL });
  expect(rEmpty.error).toBe('no_entendido');
  expect(rEmpty.note).toBe('No es una pantalla de sueño.');

  const pBad = fake('basura', '{"bad":true}');
  const rBad: any = await parseSleepScreenshot({ env, userId: 'u1', provider: pBad }, { image: DATA_URL });
  expect(rBad.error).toBe('no_entendido');
});

it('ruta POST /api/wellness/parse-sleep: 401 sin sesión, 400 imagen inválida y 429 sin cuota', async () => {
  const unauth = await SELF.fetch('https://x/api/wellness/parse-sleep', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ image: DATA_URL }),
  });
  expect(unauth.status).toBe(401);

  const h = await login('u1');
  const bad = await SELF.fetch('https://x/api/wellness/parse-sleep', {
    method: 'POST',
    headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify({ image: 'https://evil.example/sleep.png' }),
  });
  expect(bad.status).toBe(400);
  expect(await bad.json()).toEqual({ error: 'datos_invalidos' });

  const today = localDate(new Date().toISOString(), 'America/Mexico_City');
  await env.DB.batch(
    Array.from({ length: 60 }, () =>
      env.DB.prepare(
        "INSERT INTO ai_runs (id,user_id,kind,provider,model,status,local_date,created_at) VALUES (?,'u1','k','p','m','ok',?,'2026-12-10T00:00:00Z')",
      ).bind(newId(), today),
    ),
  );
  const quota = await SELF.fetch('https://x/api/wellness/parse-sleep', {
    method: 'POST',
    headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify({ image: DATA_URL }),
  });
  expect(quota.status).toBe(429);
  expect(await quota.json()).toEqual({ error: 'cuota_ia' });
});
