import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { addDays, localDate } from '../../src/shared/dates';

const NOW = '2026-12-09T12:00:00Z';
const D = '2026-12-09';

async function login(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, `${userId}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
  ]);
  return { cookie: `sid=s_${userId}` };
}
const get = (path: string, h: { cookie: string }) => SELF.fetch(`https://x${path}`, { headers: h });

async function profile(u: string, over: Record<string, unknown> = {}) {
  const p = { sex: 'M', birth_date: '1991-03-15', height_cm: 178, goal: 'mantener', ...over };
  await env.DB.prepare(
    'INSERT INTO profiles (user_id,sex,birth_date,height_cm,goal,protein_g_per_kg,updated_at) VALUES (?,?,?,?,?,1.8,?)',
  )
    .bind(u, p.sex, p.birth_date, p.height_cm, p.goal, NOW)
    .run();
}
async function weight(u: string, date: string, kg: number | null, deleted: string | null = null) {
  await env.DB.prepare(
    'INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at,deleted_at) VALUES (?,?,?,?,?,?)',
  )
    .bind(`bm_${u}_${date}_${deleted ?? ''}`, u, date, kg, NOW, deleted)
    .run();
}
let n = 0;
async function meal(u: string, date: string, kcal: number, protein: number, itemDeleted = false, mealDeleted = false) {
  const id = `m${++n}`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at,deleted_at) VALUES (?,?,?,?,'comida','manual',?,?)",
    ).bind(id, u, date, NOW, NOW, mealDeleted ? NOW : null),
    env.DB.prepare(
      'INSERT INTO meal_items (id,meal_id,user_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at,deleted_at) VALUES (?,?,?,100,?,?,10,5,?,?)',
    ).bind(`i${n}`, id, u, kcal, protein, NOW, itemDeleted ? NOW : null),
  ]);
}
async function swim(u: string) {
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,stroke,duration_min,moving_min,rpe,load_srpe,kcal_net,updated_at) VALUES ('w1',?,?, 'swim','crol',52,43,6,312,500,?)",
  )
    .bind(u, D, NOW)
    .run();
}

beforeEach(resetDb);

it('perfil completo con natación: metas de T6', async () => {
  const h = await login('u1');
  await profile('u1');
  await weight('u1', '2026-12-01', 80);
  await swim('u1');
  await meal('u1', D, 600, 30);
  await env.DB.prepare(
    "INSERT INTO water_logs (id,user_id,local_date,ml,logged_at,updated_at) VALUES ('wl1','u1',?,500,?,?)",
  )
    .bind(D, NOW, NOW)
    .run();
  await env.DB.prepare(
    "INSERT INTO wellness (user_id,local_date,sleep_h,sleep_quality,hooper,updated_at) VALUES ('u1',?,7.5,3,12,?)",
  )
    .bind(D, NOW)
    .run();
  const r = await get(`/api/day/${D}`, h);
  expect(r.status).toBe(200);
  const j: any = await r.json();
  expect(j.targets).toMatchObject({ kcal: 2406, protein_g: 144, carbs_g: 314, fat_g: 64 });
  expect(j.consumed.kcal).toBe(600);
  expect(j.remaining).toEqual({ kcal: 1806, protein_g: 114, carbs_g: 304, fat_g: 59 });
  expect(j.water_ml).toBe(500);
  expect(j.weight_kg).toBe(80);
  expect(j.wellness).toEqual({
    hooper: 12,
    sleep_h: 7.5,
    sleep_quality: 3,
    mood: null,
    mood_note: null,
    stress: null,
    fatigue: null,
    resting_hr: null,
    hrv_ms: null,
    spo2_pct: null,
  });
  expect(j.workouts).toEqual([
    {
      id: 'w1',
      kind: 'swim',
      title: null,
      stroke: 'crol',
      distance_m: null,
      duration_min: 52,
      rpe: 6,
      load_srpe: 312,
      kcal_net: 500,
      activity: null,
      avg_hr: null,
      max_hr: null,
      kcal_device: null,
      steps: null,
      avg_cadence_spm: null,
      ascent_m: null,
      descent_m: null,
      aerobic_te: null,
      anaerobic_te: null,
      vo2max: null,
      recovery_h: null,
      hr_zones: null,
      swolf: null,
      moving_min: 43,
    },
  ]);
  const row = await env.DB.prepare('SELECT kcal, basis FROM daily_targets WHERE user_id=? AND local_date=?')
    .bind('u1', D)
    .first<any>();
  expect(row.kcal).toBe(2406);
  expect(JSON.parse(row.basis).weight_kg).toBe(80);
});

it('sin peso: targets null, perfil_incompleto y sin NaN', async () => {
  const h = await login('u1');
  await profile('u1');
  await meal('u1', D, 400, 20);
  const j: any = await (await get(`/api/day/${D}`, h)).json();
  expect(j.targets).toBeNull();
  expect(j.remaining).toBeNull();
  expect(j.reason).toBe('perfil_incompleto');
  expect(j.consumed.kcal).toBe(400);
  expect(j.weight_kg).toBeNull();
  expect(j.wellness).toBeNull();
  expect(JSON.stringify(j)).not.toMatch(/NaN|undefined|Infinity/);
  const c = await env.DB.prepare('SELECT count(*) n FROM daily_targets').first<any>();
  expect(c.n).toBe(0);
});

it('avg7 ignora días sin comidas y borrados; usa peso ≤ fecha', async () => {
  const h = await login('u1');
  await profile('u1');
  await weight('u1', '2026-12-05', 79);
  await weight('u1', '2026-12-10', 70);
  await meal('u1', D, 1000, 50);
  await meal('u1', '2026-12-07', 2000, 100.5);
  await meal('u1', '2026-12-06', 5000, 500, true); // ítem borrado
  await meal('u1', '2026-12-08', 5000, 500, false, true); // comida borrada
  await meal('u1', '2026-12-02', 9000, 900); // fuera de ventana
  const j: any = await (await get(`/api/day/${D}`, h)).json();
  expect(j.avg7).toEqual({ kcal: 1500, protein_g: 75.3 });
  expect(j.consumed.kcal).toBe(1000);
  expect(j.weight_kg).toBe(79);
});

it('ítems borrados no cuentan en consumed; sin comidas avg7 en 0', async () => {
  const h = await login('u1');
  await meal('u1', D, 700, 30, true);
  const j: any = await (await get(`/api/day/${D}`, h)).json();
  expect(j.consumed.kcal).toBe(0);
  expect(j.avg7).toEqual({ kcal: 0, protein_g: 0 });
});

it('aislamiento: comidas de u2 no cuentan para u1', async () => {
  const h = await login('u1');
  await login('u2');
  await meal('u2', D, 999, 99);
  await env.DB.prepare(
    "INSERT INTO water_logs (id,user_id,local_date,ml,logged_at,updated_at) VALUES ('wl2','u2',?,900,?,?)",
  )
    .bind(D, NOW, NOW)
    .run();
  const j: any = await (await get(`/api/day/${D}`, h)).json();
  expect(j.consumed.kcal).toBe(0);
  expect(j.water_ml).toBe(0);
  expect(j.avg7.kcal).toBe(0);
});

it('fecha mal formada: 400', async () => {
  const h = await login('u1');
  const r = await get('/api/day/2026-13-45', h);
  expect(r.status).toBe(400);
  expect(await r.json()).toEqual({ error: 'fecha_invalida' });
});

it('incluye las comidas del día con photo_key, kcal y proteína', async () => {
  const h = await login('u1');
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,photo_key,updated_at) VALUES ('mp1','u1',?,?,'comida','photo','u1/foto1.webp',?)",
    ).bind(D, NOW, NOW),
    env.DB.prepare(
      "INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES ('ip1','mp1','u1','usda_171287',100,143,12.6,0.7,9.5,?)",
    ).bind(NOW),
  ]);
  const j: any = await (await get(`/api/day/${D}`, h)).json();
  expect(j.meals).toEqual([
    expect.objectContaining({
      id: 'mp1',
      slot: 'comida',
      photo_key: 'u1/foto1.webp',
      kcal: 143,
      protein_g: 12.6,
      items: ['Huevo entero crudo'],
    }),
  ]);
});

it('devuelve water_logs ordenados y excluye los borrados', async () => {
  const h = await login('u1');
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO water_logs (id,user_id,local_date,ml,logged_at,updated_at) VALUES ('w2','u1',?,500,'2026-12-09T14:00:00Z',?)",
    ).bind(D, NOW),
    env.DB.prepare(
      "INSERT INTO water_logs (id,user_id,local_date,ml,logged_at,updated_at) VALUES ('w1','u1',?,250,'2026-12-09T09:00:00Z',?)",
    ).bind(D, NOW),
    env.DB.prepare(
      "INSERT INTO water_logs (id,user_id,local_date,ml,logged_at,updated_at,deleted_at) VALUES ('w3','u1',?,300,'2026-12-09T15:00:00Z',?,?)",
    ).bind(D, NOW, NOW),
  ]);
  const j: any = await (await get(`/api/day/${D}`, h)).json();
  expect(j.water_ml).toBe(750);
  expect(j.water_logs.map((x: any) => x.id)).toEqual(['w1', 'w2']);
});

it('avg7 de hoy no cuenta el día en curso', async () => {
  const h = await login('u1');
  const today = localDate(new Date().toISOString(), 'America/Mexico_City');
  await meal('u1', today, 300, 10);
  await meal('u1', addDays(today, -1), 2000, 100);
  const j: any = await (await get(`/api/day/${today}`, h)).json();
  expect(j.avg7).toEqual({ kcal: 2000, protein_g: 100 });
});
