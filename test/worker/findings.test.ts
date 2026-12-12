import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { addDays } from '../../src/shared/dates';

const NOW = '2026-12-09T12:00:00Z';
const END = '2026-12-13';
let n = 0;
async function user(u: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(`s_${u}`, u),
  ]);
}
const meal = (u: string, date: string, kcal: number) => {
  const id = `m${++n}`;
  return [
    env.DB.prepare("INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,?,?,'comida','manual',?)").bind(id, u, date, NOW, NOW),
    env.DB.prepare('INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,?,?,?,100,?,30,10,5,?)').bind(`i${n}`, id, u, 'usda_171287', kcal, NOW),
  ];
};
const workout = (u: string, date: string) =>
  env.DB.prepare("INSERT INTO workouts (id,user_id,local_date,kind,duration_min,source,updated_at) VALUES (?,?,?,'gym',40,'manual',?)").bind(`w${++n}`, u, date, NOW);
const get = (u: string | null, end = END) => SELF.fetch(`https://x/api/progress/findings/${end}`, { headers: u ? { cookie: `sid=s_${u}` } : {} });

beforeEach(resetDb);

it('sin datos: sin hallazgos y 0 días registrados', async () => {
  await user('u1');
  expect(await (await get('u1')).json()).toEqual({ days_logged: 0, findings: [] });
});

it('detecta que comes más los días de entreno con datos reales de comidas y entrenos', async () => {
  await user('u1');
  const stmts = [];
  for (let i = 0; i < 40; i++) {
    const date = addDays(END, -i);
    const trained = i % 2 === 0;
    stmts.push(...meal('u1', date, trained ? 2400 : 2000));
    if (trained) stmts.push(workout('u1', date));
  }
  await env.DB.batch(stmts);
  const body: any = await (await get('u1')).json();
  expect(body.days_logged).toBe(40);
  const f = body.findings.find((x: any) => x.id === 'entreno_calorias');
  expect(f.title).toBe('Comes más los días que entrenas');
  expect(f.detail).toContain('400 kcal de diferencia');
});

it('usa el sueño registrado para el patrón sueño → calorías', async () => {
  await user('u1');
  const stmts = [];
  for (let i = 0; i < 40; i++) {
    const date = addDays(END, -i);
    const short = i % 2 === 1; // la noche corta precede al día siguiente (i-1)
    stmts.push(env.DB.prepare('INSERT INTO wellness (user_id,local_date,sleep_h,source,updated_at) VALUES (?,?,?,?,?)').bind('u1', date, short ? 5.5 : 8, 'manual', NOW));
    stmts.push(...meal('u1', date, i % 2 === 0 ? 2450 : 2000));
  }
  await env.DB.batch(stmts);
  const body: any = await (await get('u1')).json();
  expect(body.findings.map((x: any) => x.id)).toContain('sueno_calorias');
});

it('valida la fecha, exige sesión y no mezcla usuarios', async () => {
  await user('u1'); await user('u2');
  await env.DB.batch(meal('u1', END, 2000));
  expect((await get('u1', 'hoy')).status).toBe(400);
  expect((await get(null)).status).toBe(401);
  expect(await (await get('u2')).json()).toEqual({ days_logged: 0, findings: [] });
});
