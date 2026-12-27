import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { markComplete, resetDb } from './helpers';

const NOW = '2026-12-09T12:00:00Z';
const get = (path: string, cookie: string) => SELF.fetch(`https://x${path}`, { headers: { cookie } });
async function login(u: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
  ]);
  return `sid=s_${u}`;
}
let n = 0;
async function meal(u: string, date: string, kcal: number, protein: number) {
  const id = `m${++n}`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,?,?,'comida','manual',?)",
    ).bind(id, u, date, NOW, NOW),
    env.DB.prepare(
      'INSERT INTO meal_items (id,meal_id,user_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,?,?,100,?,?,10,5,?)',
    ).bind(`i${n}`, id, u, kcal, protein, NOW),
  ]);
}

beforeEach(resetDb);

it('devuelve 28 días sin huecos, racha de datos, peso y acumulados', async () => {
  const c = await login('u1');
  await login('u2');
  await meal('u1', '2026-12-09', 800, 40);
  await meal('u1', '2026-12-09', 400, 20);
  await meal('u1', '2026-12-08', 1000, 50);
  await meal('u2', '2026-12-09', 9999, 999); // otro usuario: no debe contarse
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,distance_m,duration_min,updated_at) VALUES ('w1','u1','2026-12-09','swim',1200,40,?)",
  )
    .bind(NOW)
    .run();
  await env.DB.prepare(
    "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('b1','u1','2026-12-01',81.5,?)",
  )
    .bind(NOW)
    .run();
  await env.DB.prepare(
    "INSERT INTO daily_targets (user_id,local_date,kcal,protein_g,carbs_g,fat_g,water_ml,basis) VALUES ('u1','2026-12-09',2400,144,300,64,3300,'{}')",
  ).run();

  const r = await get('/api/progress/2026-12-09', c);
  expect(r.status).toBe(200);
  const j: any = await r.json();
  expect(j.days).toHaveLength(28);
  expect(j.days[0].date).toBe('2026-11-12');
  expect(j.days[27]).toEqual({ date: '2026-12-09', kcal: 1200, protein_g: 60, meals: 2, workouts: 1 });
  expect(j.days[26]).toMatchObject({ date: '2026-12-08', kcal: 1000, meals: 1, workouts: 0 });
  expect(j.days[25]).toMatchObject({ meals: 0, kcal: 0 });
  expect(j.targets).toEqual({ kcal: 2400, protein_g: 144 });
  expect(j.weights).toEqual([{ date: '2026-12-01', kg: 81.5 }]);
  expect(j.totals).toMatchObject({ logged_days: 2, workouts: 1, swim_m: 1200 });
});

it('sin datos devuelve ceros y metas nulas', async () => {
  const c = await login('u1');
  const j: any = await (await get('/api/progress/2026-12-09', c)).json();
  expect(j.days.every((d: any) => d.meals === 0)).toBe(true);
  expect(j.targets).toBeNull();
  expect(j.totals).toEqual({ logged_days: 0, workouts: 0, swim_m: 0, best_streak: 0, week_streak: 0 });
});

it('rechaza fechas inválidas y exige sesión', async () => {
  const c = await login('u1');
  expect((await get('/api/progress/mañana', c)).status).toBe(400);
  expect((await SELF.fetch('https://x/api/progress/2026-12-09')).status).toBe(401);
});

it('devuelve tdee_status con confianza, semanas válidas y progreso de la semana en curso', async () => {
  const c = await login('u1');
  // 2026-12-09 es miércoles; lunes de esa semana es 2026-12-07
  await meal('u1', '2026-12-07', 2100, 120);
  await meal('u1', '2026-12-08', 2200, 130);
  await meal('u1', '2026-12-09', 2000, 110);
  await markComplete('u1', '2026-12-07', '2026-12-08');
  await env.DB.prepare(
    "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('b1','u1','2026-12-08',80.2,?)",
  )
    .bind(NOW)
    .run();

  const j0: any = await (await get('/api/progress/2026-12-09', c)).json();
  expect(j0.tdee_status).toEqual({
    confidence: 'baja',
    valid_weeks: 0,
    is_adaptive: false,
    tdee_kcal: null,
    week_logged_days: 2, // el tercer día no está marcado como completo
    week_weigh_ins: 1,
    min_logged_days: 5,
    min_weigh_ins: 2,
  });

  // Insertar 3 semanas válidas adaptativas -> confianza media
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO tdee_estimates (user_id,week_start,tdee_kcal,method) VALUES ('u1','2026-11-16',2450,'adaptive')",
    ),
    env.DB.prepare(
      "INSERT INTO tdee_estimates (user_id,week_start,tdee_kcal,method) VALUES ('u1','2026-11-23',2510,'adaptive')",
    ),
    env.DB.prepare(
      "INSERT INTO tdee_estimates (user_id,week_start,tdee_kcal,method) VALUES ('u1','2026-11-30',2580,'adaptive')",
    ),
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('b2','u1','2026-12-09',80.0,?)",
    ).bind(NOW),
  ]);

  const j1: any = await (await get('/api/progress/2026-12-09', c)).json();
  expect(j1.tdee_status).toEqual({
    confidence: 'media',
    valid_weeks: 3,
    is_adaptive: true,
    tdee_kcal: 2580,
    week_logged_days: 2,
    week_weigh_ins: 2,
    min_logged_days: 5,
    min_weigh_ins: 2,
  });
});
