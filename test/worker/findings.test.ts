import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { addDays } from '../../src/shared/dates';
import { loadFindingDays } from '../../src/worker/progress/routes';

const NOW = '2026-12-09T12:00:00Z';
const END = '2026-12-13';
let n = 0;
async function user(u: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
  ]);
}
const meal = (u: string, date: string, kcal: number) => {
  const id = `m${++n}`;
  return [
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,?,?,'comida','manual',?)",
    ).bind(id, u, date, NOW, NOW),
    env.DB.prepare(
      'INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,?,?,?,100,?,30,10,5,?)',
    ).bind(`i${n}`, id, u, 'usda_171287', kcal, NOW),
  ];
};
const workout = (u: string, date: string) =>
  env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,source,updated_at) VALUES (?,?,?,'gym',40,'manual',?)",
  ).bind(`w${++n}`, u, date, NOW);
/** Marca completos todos los días con comida: los demás no se usan para comparar calorías. */
const closeDays = () =>
  env.DB.prepare(
    "INSERT OR IGNORE INTO day_status (id,user_id,local_date,updated_at) SELECT DISTINCT 'dia_' || local_date, user_id, local_date, updated_at FROM meals",
  ).run();
const get = (u: string | null, end = END) =>
  SELF.fetch(`https://x/api/progress/findings/${end}`, { headers: u ? { cookie: `sid=s_${u}` } : {} });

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
  await closeDays();
  const body: any = await (await get('u1')).json();
  expect(body.days_logged).toBe(40);
  const f = body.findings.find((x: any) => x.id === 'entreno_calorias');
  expect(f.title).toBe('Comes más los días que entrenas');
  expect(f.detail).toContain('400 kcal de diferencia');
});

it('usa el sueño registrado para el patrón sueño → calorías del mismo día', async () => {
  await user('u1');
  const stmts = [];
  for (let i = 0; i < 40; i++) {
    const date = addDays(END, -i);
    const short = i % 2 === 1;
    stmts.push(
      env.DB.prepare('INSERT INTO wellness (user_id,local_date,sleep_h,source,updated_at) VALUES (?,?,?,?,?)').bind(
        'u1',
        date,
        short ? 5.5 : 8,
        'manual',
        NOW,
      ),
    );
    stmts.push(...meal('u1', date, short ? 2450 : 2000));
  }
  await env.DB.batch(stmts);
  await closeDays();
  const body: any = await (await get('u1')).json();
  const f = body.findings.find((x: any) => x.id === 'sueno_calorias');
  expect(f).toBeDefined();
  expect(f.title).toBe('Comes más cuando duermes poco');
});

it('valida la fecha, exige sesión y no mezcla usuarios', async () => {
  await user('u1');
  await user('u2');
  await env.DB.batch(meal('u1', END, 2000));
  expect((await get('u1', 'hoy')).status).toBe(400);
  expect((await get(null)).status).toBe(401);
  expect(await (await get('u2')).json()).toEqual({ days_logged: 0, findings: [] });
});

it('detecta hallazgos cruzados v2 (cena tardía, sueño vs SWOLF, carbs vs RPE y micronutrientes)', async () => {
  await user('u1');
  const stmts = [];
  for (let i = 0; i < 24; i++) {
    const date = addDays(END, -23 + i);
    const isEven = i % 2 === 0;
    const prevWasEven = i > 0 && (i - 1) % 2 === 0;
    // Cena tardía 22:00 local (04:00Z del día siguiente en America/Mexico_City) vs temprana 19:00 local (01:00Z del día siguiente)
    const nextDay = addDays(date, 1);
    const eatenAt = isEven ? `${nextDay}T04:00:00Z` : `${nextDay}T01:00:00Z`;
    const mid = `mv2_${i}`;
    stmts.push(
      env.DB.prepare(
        "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,?,?,'cena','manual',?)",
      ).bind(mid, 'u1', date, eatenAt, NOW),
      env.DB.prepare(
        `INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,fiber_g,iron_mg,potassium_mg,magnesium_mg,updated_at)
         VALUES (?,?,?,'usda_171287',100,2000,120,?,60,10,5,1500,160,?)`,
      ).bind(`iv2_${i}`, mid, 'u1', isEven ? 280 : 120, NOW),
      env.DB.prepare(
        `INSERT INTO wellness (user_id,local_date,sleep_h,resting_hr,source,updated_at)
         VALUES ('u1',?,?,?,'health_connect',?)`,
      ).bind(date, prevWasEven ? 5.7 : 8.0, prevWasEven ? 64 : 54, NOW),
      env.DB.prepare(
        `INSERT INTO workouts (id,user_id,local_date,kind,duration_min,distance_m,swolf,rpe,source,updated_at)
         VALUES (?,'u1',?,'swim',45,1800,?,?,'manual',?)`,
      ).bind(`wv2_${i}`, date, prevWasEven ? 45 : 39, isEven ? 5 : 8, NOW),
    );
  }
  await env.DB.batch(stmts);
  await closeDays();
  const body: any = await (await get('u1')).json();
  const foundIds = body.findings.map((f: any) => f.id);
  expect(foundIds).toContain('cena_tardia_sueno');
  expect(foundIds).toContain('sueno_vfc_alberca');
  expect(foundIds).toContain('carbs_rendimiento');
  expect(foundIds).toContain('micronutrientes_bajos');
});

it('carga pre_workout_carbs_g, water_ml, deep/rem y cintura/peso desde D1 para los nuevos hallazgos', async () => {
  await user('u1');
  const stmts = [];
  for (let i = 0; i < 20; i++) {
    const date = addDays(END, -19 + i);
    const high = i % 2 === 0;
    const preMealId = `mpre_${i}`;
    const postMealId = `mpost_${i}`;
    // Entreno a las 14:00Z; comida previa a las 12:00Z, comida posterior a las 18:00Z
    const preAt = `${date}T12:00:00Z`;
    const workoutAt = `${date}T14:00:00Z`;
    const postAt = `${date}T18:00:00Z`;
    // Fases de sueño: profundo + REM alto en días pares, bajo en días impares
    const deepEnd = high ? `${date}T05:40:00Z` : `${date}T04:40:00Z`;
    const remEnd = high ? `${date}T07:30:00Z` : `${date}T05:30:00Z`;
    const stages = JSON.stringify([
      ['deep', `${date}T04:00:00Z`, deepEnd],
      ['rem', deepEnd, remEnd],
    ]);
    stmts.push(
      env.DB.prepare(
        "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,?,?,'desayuno','manual',?)",
      ).bind(preMealId, 'u1', date, preAt, NOW),
      env.DB.prepare(
        "INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,sodium_mg,updated_at) VALUES (?,?,?,'usda_171287',100,900,75,?,20,1400,?)",
      ).bind(`ipre_${i}`, preMealId, 'u1', high ? 65 : 10, NOW),
      env.DB.prepare(
        "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,?,?,'comida','manual',?)",
      ).bind(postMealId, 'u1', date, postAt, NOW),
      env.DB.prepare(
        "INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,sodium_mg,updated_at) VALUES (?,?,?,'usda_171287',100,1100,70,80,30,1400,?)",
      ).bind(`ipost_${i}`, postMealId, 'u1', NOW),
      env.DB.prepare(
        "INSERT INTO workouts (id,user_id,local_date,started_at,kind,duration_min,distance_m,swolf,rpe,source,updated_at) VALUES (?,'u1',?,?,'swim',45,2000,?,?,'manual',?)",
      ).bind(`wn_${i}`, date, workoutAt, high ? 39 : 44, high ? 5.5 : 8, NOW),
      env.DB.prepare(
        "INSERT INTO water_logs (id,user_id,local_date,ml,logged_at,updated_at) VALUES (?,'u1',?,?,?,?)",
      ).bind(`wt_${i}`, date, high ? 2800 : 1200, NOW, NOW),
      env.DB.prepare(
        "INSERT INTO wellness (user_id,local_date,sleep_h,resting_hr,sleep_stages,source,updated_at) VALUES ('u1',?,7.5,?,?,'health_connect',?)",
      ).bind(date, high ? 53 : 60, stages, NOW),
    );
    if (i === 0 || i === 10 || i === 19) {
      stmts.push(
        env.DB.prepare(
          "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,waist_cm,source,updated_at) VALUES (?,'u1',?,78.0,?,'manual',?)",
        ).bind(`bm_${i}`, date, i === 0 ? 86.0 : i === 10 ? 85.0 : 83.5, NOW),
      );
    }
  }
  await env.DB.batch(stmts);
  await closeDays();
  const body: any = await (await get('u1')).json();
  const foundIds = body.findings.map((f: any) => f.id);
  expect(foundIds).toContain('carbs_pre_entreno');
  expect(foundIds).toContain('hidratacion_rendimiento');
  expect(foundIds).toContain('sueno_profundo_rem_entreno');
  expect(foundIds).toContain('recomposicion_corporal');
  expect(foundIds).toContain('sodio_alto');
});

it('sodio: cada día suma lo conocido y marca si algún alimento vigente no tiene sodio conocido', async () => {
  await user('u1');
  const item = (
    id: string,
    mealId: string,
    ref: { food?: string; recipe?: string },
    sodium: number,
    deleted: string | null = null,
  ) =>
    env.DB.prepare(
      'INSERT INTO meal_items (id,meal_id,user_id,food_id,recipe_id,grams,kcal,protein_g,carbs_g,fat_g,sodium_mg,updated_at,deleted_at) VALUES (?,?,?,?,?,100,500,30,10,5,?,?,?)',
    ).bind(id, mealId, 'u1', ref.food ?? null, ref.recipe ?? null, sodium, NOW, deleted);
  const mealRow = (id: string, date: string) =>
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,'u1',?,?,'comida','manual',?)",
    ).bind(id, date, NOW, NOW);
  const recipe = (id: string, food: string) => [
    env.DB.prepare("INSERT INTO recipes (id,user_id,name,yield_g,updated_at) VALUES (?,'u1',?,200,?)").bind(
      id,
      id,
      NOW,
    ),
    env.DB.prepare(
      "INSERT INTO recipe_items (id,recipe_id,user_id,food_id,grams,updated_at) VALUES (?,?,'u1',?,100,?)",
    ).bind(`i_${id}`, id, food, NOW),
  ];
  await env.DB.batch([
    ...recipe('r_sin', 'mx_torta_jamon'),
    ...recipe('r_con', 'usda_171287'),
    mealRow('d0', END),
    item('a0', 'd0', { food: 'usda_171287' }, 900),
    item('b0', 'd0', { food: 'mx_torta_jamon' }, 0),
    mealRow('d1', addDays(END, -1)),
    item('a1', 'd1', { food: 'usda_171287' }, 900),
    item('b1', 'd1', { food: 'mx_torta_jamon' }, 0, NOW),
    mealRow('d2', addDays(END, -2)),
    item('a2', 'd2', { food: 'usda_171287' }, 900),
    item('b2', 'd2', { recipe: 'r_sin' }, 0),
    mealRow('d3', addDays(END, -3)),
    item('a3', 'd3', { food: 'usda_171287' }, 900),
    item('b3', 'd3', { recipe: 'r_con' }, 60),
  ]);
  const days = new Map((await loadFindingDays(env.DB, 'u1', END)).map((d) => [d.date, d]));
  const sodio = (i: number) => {
    const d = days.get(addDays(END, -i))!;
    return [d.sodium_mg, d.sodium_incomplete];
  };
  expect(days.get(END)!.kcal).toBe(1000);
  expect([0, 1, 2, 3].map(sodio)).toEqual([
    [900, true],
    [900, false],
    [900, true],
    [960, false],
  ]);
});

it('sodio bajo no salta si los días incluyen platillos sin sodio conocido', async () => {
  await user('u1');
  const stmts = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(END, -i);
    stmts.push(
      ...meal('u1', date, 2000),
      env.DB.prepare(
        "INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,sodium_mg,updated_at) VALUES (?,?,'u1','mx_torta_jamon',230,551,20,60,20,0,?)",
      ).bind(`t${i}`, `m${n}`, NOW),
      env.DB.prepare(
        "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,distance_m,source,updated_at) VALUES (?,'u1',?,'swim',40,1500,'manual',?)",
      ).bind(`s${i}`, date, NOW),
    );
  }
  await env.DB.batch(stmts);
  await closeDays();
  const body: any = await (await get('u1')).json();
  expect(body.findings.map((f: any) => f.detail).join(' ')).not.toMatch(/sodio/);
});

it('con cribado de conducta alimentaria positivo (modo suave) el servidor no manda hallazgos de calorías', async () => {
  await user('u1');
  const stmts = [];
  for (let i = 0; i < 40; i++) {
    const date = addDays(END, -i);
    const trained = i % 2 === 0;
    stmts.push(...meal('u1', date, trained ? 2400 : 2000));
    if (trained) stmts.push(workout('u1', date));
  }
  await env.DB.batch(stmts);
  await closeDays();
  const ids = async () => ((await (await get('u1')).json()) as any).findings.map((f: any) => f.id);
  expect(await ids()).toContain('entreno_calorias');
  await env.DB.prepare(
    "INSERT INTO profiles (user_id, ed_screen_positive, updated_at) VALUES ('u1', 1, '2000-01-01T00:00:00Z')",
  ).run();
  const after = await ids();
  expect(after).not.toContain('entreno_calorias');
  expect(after).not.toContain('fin_de_semana');
});
