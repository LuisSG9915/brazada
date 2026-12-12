import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { closeDay } from '../../src/worker/suggestions/close-day';
import type { AiProvider } from '../../src/worker/ai/provider';

const NOW = '2026-12-09T12:00:00Z';
const D = '2026-12-09';
const EGG = 'usda_171287';
const TORTILLA = 'usda_2707823';
let n = 0;

async function user(u: string, o: { profile?: boolean; quota?: number } = {}) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at,ai_daily_quota) VALUES (?,?,?,?)').bind(u, `${u}@x.com`, NOW, o.quota ?? 60),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(`s_${u}`, u),
    ...(o.profile === false ? [] : [
      env.DB.prepare("INSERT INTO profiles (user_id,sex,birth_date,height_cm,goal,protein_g_per_kg,updated_at) VALUES (?,'M','1991-03-15',178,'mantener',1.8,?)").bind(u, NOW),
      env.DB.prepare('INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES (?,?,?,80,?)').bind(`b${++n}`, u, D, NOW),
    ]),
  ]);
}
/** Come hoy `kcal`/`protein` registrados con el alimento `food` (así queda entre los frecuentes). */
async function eat(u: string, kcal: number, protein: number, food = EGG, date = D) {
  const id = `m${++n}`;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,?,?,'comida','manual',?)").bind(id, u, date, NOW, NOW),
    env.DB.prepare('INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,?,?,?,100,?,?,10,5,?)').bind(`i${n}`, id, u, food, kcal, protein, NOW),
  ]);
}
const provider = (options: unknown[]): AiProvider => ({ name: 'fake', model: 'fake', async complete() { return { text: JSON.stringify({ options }) }; } });
const opt = (items: { food_id: string; grams: number }[], name = 'Opción') => ({ name, items, why: 'porque sí' });
const run = (u: string, options: unknown[]) => closeDay({ env, userId: u, provider: provider(options) }, { date: D, time_local: '20:10' }) as Promise<any>;
const per100 = (id: string) => env.DB.prepare('SELECT kcal, protein_g FROM foods WHERE id = ?').bind(id).first<{ kcal: number; protein_g: number }>();

beforeEach(resetDb);

/** Faltan ≈391 kcal y ≈24 g de proteína (meta 2091 kcal / 144 g). */
async function withGap(u = 'u1') { await user(u); await eat(u, 1700, 120); }

it('devuelve opciones con macros calculados por el servidor, no por el modelo', async () => {
  await withGap();
  const egg = (await per100(EGG))!;
  const r = await run('u1', [opt([{ food_id: EGG, grams: 150 }], 'Huevos')]);
  expect(r.remaining.protein_g).toBeCloseTo(24, 0);
  expect(r.options).toHaveLength(1);
  expect(r.options[0]).toMatchObject({ name: 'Huevos', why: 'porque sí' });
  expect(r.options[0].items[0]).toMatchObject({ food_id: EGG, grams: 150, name_es: expect.any(String) });
  expect(r.options[0].totals.protein_g).toBeCloseTo((egg.protein_g * 150) / 100, 0);
  expect(r.options[0].totals.kcal).toBeCloseTo((egg.kcal * 150) / 100, 0);
});

it('descarta ids inventados, opciones que no cierran el 70 % de la proteína y las que pasan el tope de kcal', async () => {
  await withGap();
  await eat('u1', 100, 5, TORTILLA);
  const r = await run('u1', [
    opt([{ food_id: 'inventado_1', grams: 150 }], 'Inventada'),
    opt([{ food_id: EGG, grams: 40 }], 'Poca proteína'),
    opt([{ food_id: TORTILLA, grams: 1500 }], 'Demasiadas kcal'),
    opt([{ food_id: EGG, grams: 150 }, { food_id: 'inventado_2', grams: 50 }], 'Mixta'),
  ]);
  expect(r.options.map((o: any) => o.name)).toEqual(['Mixta']);
  expect(r.options[0].items).toHaveLength(1);
});

it('quita duplicados y deja máximo 3 opciones', async () => {
  await withGap();
  const r = await run('u1', [
    opt([{ food_id: EGG, grams: 150 }], 'A'), opt([{ food_id: EGG, grams: 150 }], 'A repetida'),
    opt([{ food_id: EGG, grams: 160 }], 'B'), opt([{ food_id: EGG, grams: 170 }], 'C'), opt([{ food_id: EGG, grams: 180 }], 'D'),
  ]);
  expect(r.options.map((o: any) => o.name)).toEqual(['A', 'B', 'C']);
});

it('sin opciones válidas lo dice', async () => {
  await withGap();
  expect(await run('u1', [opt([{ food_id: 'x', grams: 100 }])])).toMatchObject({ options: [], reason: 'sin_opciones' });
});

it('si ya cerró el día no consulta a la IA', async () => {
  await user('u1'); await eat('u1', 2091, 140);
  const r = await closeDay({ env, userId: 'u1', provider: { name: 'x', model: 'x', async complete() { throw new Error('no debe llamarse'); } } }, { date: D });
  expect(r).toMatchObject({ options: [], reason: 'nada_que_cerrar' });
});

it('errores: perfil incompleto, sin alimentos frecuentes y cuota agotada', async () => {
  await user('u2', { profile: false });
  expect(await run('u2', [])).toEqual({ error: 'perfil_incompleto' });
  await user('u3');
  expect(await run('u3', [])).toEqual({ error: 'sin_alimentos' });
  await user('u4', { quota: 0 }); await eat('u4', 1700, 120);
  expect(await run('u4', [opt([{ food_id: EGG, grams: 150 }])])).toEqual({ error: 'cuota_ia' });
});

it('la ruta valida la entrada, exige sesión y responde 409 sin perfil', async () => {
  await user('u2', { profile: false });
  const post = (body: unknown, cookie = 'sid=s_u2') => SELF.fetch('https://x/api/suggestions/close-day', {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  expect((await post({ date: 'ayer' })).status).toBe(400);
  expect((await post({ time_local: '8pm' })).status).toBe(400);
  const r = await post({ date: D });
  expect(r.status).toBe(409);
  expect(await r.json()).toEqual({ error: 'perfil_incompleto' });
  expect((await post({}, '')).status).toBe(401);
});
