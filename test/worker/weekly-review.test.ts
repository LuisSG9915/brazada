import { env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { runWeeklyReview } from '../../src/worker/push/weekly-review';
import type { PushPayload, PushSubscriptionRow } from '../../src/worker/push/webpush';

const NOW = '2026-12-09T12:00:00Z';
const testEnv = () => ({ ...env,
  VAPID_PUBLIC_KEY: 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  VAPID_PRIVATE_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', VAPID_SUBJECT: 'mailto:x@x.com' });
let n = 0;
async function user(u: string, o: { tz?: string; sub?: boolean; meals?: string[]; remindersOff?: boolean } = {}) {
  const stmts = [env.DB.prepare('INSERT INTO users (id,email,tz,created_at) VALUES (?,?,?,?)').bind(u, `${u}@x.com`, o.tz ?? 'America/Mexico_City', NOW)];
  if (o.sub !== false) stmts.push(env.DB.prepare('INSERT INTO push_subscriptions (id,user_id,endpoint,p256dh,auth) VALUES (?,?,?,?,?)').bind(`ps_${u}`, u, `https://push.example/${u}`, 'BAAA', 'AAAA'));
  if (o.remindersOff) stmts.push(env.DB.prepare("INSERT INTO meal_reminders (user_id,enabled,desayuno_time,comida_time,cena_time,updated_at) VALUES (?,0,'11:00','16:00','21:30',?)").bind(u, NOW));
  for (const d of o.meals ?? []) {
    const id = `m${++n}`;
    stmts.push(env.DB.prepare("INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,?,?,'comida','manual',?)").bind(id, u, d, NOW, NOW));
    stmts.push(env.DB.prepare('INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,?,?,?,100,500,30,10,5,?)').bind(`i${n}`, id, u, 'usda_171287', NOW));
  }
  await env.DB.batch(stmts);
}
const sent: { to: string; p: PushPayload }[] = [];
const send = async (sub: PushSubscriptionRow, p: PushPayload) => { sent.push({ to: sub.endpoint, p }); return { ok: true, status: 201, gone: false }; };
/** Domingo 2026-12-13 20:05 en Ciudad de México = 2026-12-14T02:05Z. */
const SUN = new Date('2026-12-14T02:05:00Z');
const WEEK = ['2026-12-08', '2026-12-09', '2026-12-11'];

beforeEach(async () => { await resetDb(); sent.length = 0; });

it('domingo 20:05 local: manda la revisión una sola vez por semana', async () => {
  await user('u1', { meals: WEEK });
  expect(await runWeeklyReview(testEnv(), SUN, send)).toEqual({ sent: 1, pruned: 0 });
  expect(sent[0].p).toMatchObject({ url: '/revision', tag: 'brazada-week', body: expect.stringContaining('3/7 días registrados') });
  expect(await runWeeklyReview(testEnv(), new Date('2026-12-14T02:20:00Z'), send)).toEqual({ sent: 0, pruned: 0 });
  expect(sent).toHaveLength(1);
});

it('no avisa fuera del domingo 20:00–21:00 local', async () => {
  await user('u1', { meals: WEEK });
  for (const iso of ['2026-12-13T01:50:00Z', '2026-12-14T03:05:00Z', '2026-12-13T02:05:00Z', '2026-12-12T02:05:00Z']) {
    expect(await runWeeklyReview(testEnv(), new Date(iso), send)).toEqual({ sent: 0, pruned: 0 });
  }
  expect(sent).toHaveLength(0);
});

it('no molesta si la semana no tiene registros, sin suscripción o con recordatorios apagados', async () => {
  await user('u1', { meals: [] });
  await user('u2', { meals: WEEK, sub: false });
  await user('u3', { meals: WEEK, remindersOff: true });
  expect(await runWeeklyReview(testEnv(), SUN, send)).toEqual({ sent: 0, pruned: 0 });
  expect(sent).toHaveLength(0);
});

it('respeta la zona horaria de cada usuario', async () => {
  await user('mx', { meals: WEEK });
  await user('es', { tz: 'Europe/Madrid', meals: WEEK });
  await runWeeklyReview(testEnv(), SUN, send);
  expect(sent.map((s) => s.to)).toEqual(['https://push.example/mx']);
});

it('suscripción expirada se elimina y no se registra como enviado', async () => {
  await user('u1', { meals: WEEK });
  const gone = async () => ({ ok: false, status: 410, gone: true });
  expect(await runWeeklyReview(testEnv(), SUN, gone)).toEqual({ sent: 0, pruned: 1 });
  expect(await env.DB.prepare('SELECT COUNT(*) AS c FROM push_subscriptions').first<any>()).toEqual({ c: 0 });
  expect(await env.DB.prepare('SELECT COUNT(*) AS c FROM weekly_review_logs').first<any>()).toEqual({ c: 0 });
});

it('sin VAPID no hace nada', async () => {
  await user('u1', { meals: WEEK });
  expect(await runWeeklyReview({ ...env, VAPID_PUBLIC_KEY: undefined } as any, SUN, send)).toEqual({ sent: 0, pruned: 0 });
});
