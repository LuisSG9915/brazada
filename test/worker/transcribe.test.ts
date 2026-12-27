import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { grantConsent, resetDb } from './helpers';
import { transcribeMeal, transcribeInput } from '../../src/worker/meals/transcribe';

const NOW = '2026-12-10T12:00:00Z';
const AUDIO = 'data:audio/webm;codecs=opus;base64,GkXf';

async function login(u: string, quota?: number) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at,ai_daily_quota) VALUES (?,?,?,?)').bind(
      u,
      `${u}@x.com`,
      NOW,
      quota ?? 60,
    ),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
    grantConsent(u),
  ]);
  return { cookie: `sid=s_${u}` };
}
const post = (h: { cookie: string }, body: unknown) =>
  SELF.fetch('https://x/api/meals/transcribe', {
    method: 'POST',
    headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(resetDb);

it('valida el audio (solo data URL de audio, con o sin codecs)', () => {
  expect(transcribeInput.safeParse({ audio: AUDIO }).success).toBe(true);
  expect(transcribeInput.safeParse({ audio: 'data:audio/mp4;base64,AAAA' }).success).toBe(true);
  expect(transcribeInput.safeParse({ audio: 'data:image/png;base64,AAAA' }).success).toBe(false);
  expect(transcribeInput.safeParse({ audio: 'hola' }).success).toBe(false);
});

it('transcribe, entrega el texto sin el prefijo data: y registra la corrida en ai_runs', async () => {
  await login('u1');
  let received = '';
  const r = await transcribeMeal(
    {
      env,
      userId: 'u1',
      transcriber: async (b64) => {
        received = b64;
        return '  dos huevos y café  ';
      },
    },
    { audio: AUDIO },
  );
  expect(received).toBe('GkXf');
  expect(r).toMatchObject({ text: 'dos huevos y café' });
  const row = await env.DB.prepare("SELECT kind, status, provider FROM ai_runs WHERE user_id='u1'").first<any>();
  expect(row).toEqual({ kind: 'transcribe_meal', status: 'ok', provider: 'workers-ai' });
});

it('transcripción vacía o con error: no_entendido, y queda registrada', async () => {
  await login('u1');
  expect(await transcribeMeal({ env, userId: 'u1', transcriber: async () => '   ' }, { audio: AUDIO })).toEqual({
    error: 'no_entendido',
  });
  expect(
    await transcribeMeal(
      {
        env,
        userId: 'u1',
        transcriber: async () => {
          throw new Error('boom');
        },
      },
      { audio: AUDIO },
    ),
  ).toEqual({ error: 'no_entendido' });
  const rows = await env.DB.prepare("SELECT status FROM ai_runs WHERE user_id='u1' ORDER BY created_at").all<any>();
  expect(rows.results.map((x) => x.status)).toEqual(['invalid', 'error']);
});

it('respeta la cuota diaria compartida con el resto de la IA', async () => {
  await login('u1', 1);
  await transcribeMeal({ env, userId: 'u1', transcriber: async () => 'huevo' }, { audio: AUDIO });
  expect(await transcribeMeal({ env, userId: 'u1', transcriber: async () => 'huevo' }, { audio: AUDIO })).toEqual({
    error: 'cuota_ia',
  });
});

it('la ruta rechaza datos inválidos y exige sesión', async () => {
  const h = await login('u1');
  expect((await post(h, { audio: 'x' })).status).toBe(400);
  expect(
    (
      await SELF.fetch('https://x/api/meals/transcribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
    ).status,
  ).toBe(401);
});
