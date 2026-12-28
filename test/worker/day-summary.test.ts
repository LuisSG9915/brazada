import { env } from 'cloudflare:test';
import { afterEach, it, expect, beforeEach, vi } from 'vitest';
import { markComplete, resetDb } from './helpers';
import { daySummary } from '../../src/worker/day/summary';
import { loadSuggestionContext } from '../../src/worker/suggestions/suggest';

const NOW = '2026-12-09T12:00:00Z';
const D = '2026-12-09';

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  await resetDb();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind('u1', 'u1@x.com', NOW),
    env.DB.prepare(
      "INSERT INTO profiles (user_id,sex,birth_date,height_cm,goal,protein_g_per_kg,updated_at) VALUES ('u1','M','1991-03-15',178,'mantener',1.8,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('bm1','u1','2026-12-01',80,?)",
    ).bind(NOW),
  ]);
});

it('daySummary agrupa lecturas en db.batch() y evita escribir daily_targets si no cambiaron', async () => {
  const batchSpy = vi.spyOn(env.DB, 'batch');
  const prepareSpy = vi.spyOn(env.DB, 'prepare');

  // Primera llamada: no existe fila en daily_targets -> hace 1 batch + 1 INSERT INTO daily_targets
  const s1 = await daySummary(env.DB, 'u1', D);
  expect(s1.targets).not.toBeNull();
  expect(batchSpy).toHaveBeenCalledTimes(1);
  const firstWrites = prepareSpy.mock.calls.filter(([sql]) => /INSERT INTO daily_targets/i.test(sql));
  expect(firstWrites).toHaveLength(1);

  batchSpy.mockClear();
  prepareSpy.mockClear();

  // Segunda llamada con los mismos datos: 1 batch y 0 escrituras en daily_targets
  const s2 = await daySummary(env.DB, 'u1', D);
  expect(s2.targets).toEqual(s1.targets);
  expect(batchSpy).toHaveBeenCalledTimes(1);
  const secondWrites = prepareSpy.mock.calls.filter(([sql]) => /INSERT INTO daily_targets/i.test(sql));
  expect(secondWrites).toHaveLength(0);

  // Al agregar un entrenamiento cambia la meta -> vuelve a escribir daily_targets
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,stroke,duration_min,moving_min,rpe,load_srpe,kcal_net,updated_at) VALUES ('w1','u1',?,'swim','crol',52,43,6,312,500,?)",
  )
    .bind(D, NOW)
    .run();
  prepareSpy.mockClear();

  const s3 = await daySummary(env.DB, 'u1', D);
  expect(s3.targets!.kcal).toBeGreaterThan(s1.targets!.kcal);
  const thirdWrites = prepareSpy.mock.calls.filter(([sql]) => /INSERT INTO daily_targets/i.test(sql));
  expect(thirdWrites).toHaveLength(1);

  batchSpy.mockRestore();
  prepareSpy.mockRestore();
});

it('daySummary proyecta metas con sesión planeada cuando no hay entreno real y evita duplicar al registrarlo', async () => {
  // 2026-12-09 es miércoles (índice 2)
  const week = Array.from({ length: 7 }, (_, i) =>
    i === 2 ? { activity: 'natacion', minutes: 60, coach: false } : { activity: 'descanso', minutes: 60, coach: false },
  );
  await env.DB.prepare(
    'INSERT INTO training_profiles (user_id, activities, equipment, week, onboarding_state, updated_at) VALUES (?,?,?,?,?,?)',
  )
    .bind(
      'u1',
      JSON.stringify(['natacion']),
      JSON.stringify({ natacion: [], gimnasio: [], casa: [] }),
      JSON.stringify(week),
      'done',
      NOW,
    )
    .run();

  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-09T18:00:00Z') });
  const batchSpy = vi.spyOn(env.DB, 'batch');
  const planned = await daySummary(env.DB, 'u1', D);
  expect(batchSpy).toHaveBeenCalledTimes(1);
  expect(planned.planned_projection).toMatchObject({
    active: true,
    label: 'Incluye tu natación planeada de hoy',
    exercise_kcal: expect.any(Number),
  });
  expect(planned.planned_projection!.exercise_kcal).toBeGreaterThan(250);
  expect(planned.targets!.kcal).toBe(2091 + planned.planned_projection!.exercise_kcal);
  expect(planned.targets!.carbs_g).toBeGreaterThan(235);
  expect(planned.targets!.water_ml).toBe(2800 + 625);
  expect(planned.fueling_tip).toMatch(/Pre-alberca/i);

  // Al registrar el entreno real, usa el real sin duplicar calorías y actualiza fueling_tip a post-entreno
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,stroke,duration_min,moving_min,rpe,load_srpe,kcal_net,updated_at) VALUES ('w2','u1',?,'swim','crol',52,43,6,312,315,?)",
  )
    .bind(D, NOW)
    .run();

  const after = await daySummary(env.DB, 'u1', D);
  expect(after.planned_projection).toBeNull();
  expect(after.targets!.kcal).toBe(2406);
  expect(after.fueling_tip).toMatch(/Post-entreno/i);

  batchSpy.mockRestore();
});

const insWorkout = (id: string, date: string, min: number, deleted = false) =>
  env.DB.prepare(
    `INSERT INTO workouts (id,user_id,local_date,kind,duration_min,updated_at,deleted_at) VALUES (?,'u1',?,'swim',?,?,?)`,
  )
    .bind(id, date, min, NOW, deleted ? NOW : null)
    .run();

it('daySummary expone steps (daily_steps) o null sin fila', async () => {
  expect((await daySummary(env.DB, 'u1', D)).steps).toBeNull();
  await env.DB.prepare(
    "INSERT INTO daily_steps (user_id,local_date,steps,source,updated_at) VALUES ('u1',?,7200,'health_connect',?)",
  )
    .bind(D, NOW)
    .run();
  expect((await daySummary(env.DB, 'u1', D)).steps).toBe(7200);
});

it('daySummary suma active_min de workouts no borrados del día', async () => {
  expect((await daySummary(env.DB, 'u1', D)).active_min).toBe(0);
  await insWorkout('a', D, 20);
  await insWorkout('b', D, 15);
  await insWorkout('c', D, 40, true);
  await insWorkout('d', '2026-12-08', 50);
  expect((await daySummary(env.DB, 'u1', D)).active_min).toBe(35);
});

it('daySummary cuenta sessions_week lunes-domingo hasta la fecha, sin borrados ni futuro', async () => {
  // D = miércoles 2026-12-09; semana 12-07..12-13
  await insWorkout('a', '2026-12-07', 30);
  await insWorkout('b', '2026-12-09', 30);
  await insWorkout('c', '2026-12-09', 30);
  await insWorkout('prev', '2026-12-06', 30);
  await insWorkout('fut', '2026-12-11', 30);
  await insWorkout('del', '2026-12-08', 30, true);
  expect((await daySummary(env.DB, 'u1', D)).sessions_week).toBe(3);
});

it('sodium_incomplete: solo si el día tiene un alimento (o receta) vigente sin sodio conocido', async () => {
  const item = (id: string, food: string | null, recipe: string | null = null) =>
    env.DB.prepare(
      "INSERT INTO meal_items (id,meal_id,user_id,food_id,recipe_id,grams,kcal,protein_g,carbs_g,fat_g,sodium_mg,updated_at) VALUES (?,'m1','u1',?,?,100,200,10,10,5,0,?)",
    ).bind(id, food, recipe, NOW);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m1','u1',?,?,'comida','manual',?)",
    ).bind(D, NOW, NOW),
    item('i1', 'usda_171287'),
  ]);
  expect((await daySummary(env.DB, 'u1', D)).sodium_incomplete).toBe(false);
  await item('i2', 'mx_torta_jamon').run();
  expect((await daySummary(env.DB, 'u1', D)).sodium_incomplete).toBe(true);
  await env.DB.prepare("UPDATE meal_items SET deleted_at = ? WHERE id = 'i2'").bind(NOW).run();
  expect((await daySummary(env.DB, 'u1', D)).sodium_incomplete).toBe(false);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO recipes (id,user_id,name,yield_g,updated_at) VALUES ('r1','u1','Mi torta',200,?)").bind(
      NOW,
    ),
    env.DB.prepare(
      "INSERT INTO recipe_items (id,recipe_id,user_id,food_id,grams,updated_at) VALUES ('ri1','r1','u1','mx_torta_jamon',200,?)",
    ).bind(NOW),
    item('i3', null, 'r1'),
  ]);
  expect((await daySummary(env.DB, 'u1', D)).sodium_incomplete).toBe(true);
});

it('meals[].kcal_err suma el error de cada alimento vigente; sin alimentos es 0', async () => {
  const item = (id: string, kcal: number, src: string, userId = 'u1') =>
    env.DB.prepare(
      "INSERT INTO meal_items (id,meal_id,user_id,grams,ai_grams,ai_confidence,grams_source,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,'m1',?,100,?,0.9,?,?,10,10,5,?)",
    ).bind(id, userId, src === 'persona' ? null : 100, src, kcal, NOW);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u2','u2@x.com',?)").bind(NOW),
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m1','u1',?,?,'comida','text',?)",
    ).bind(D, NOW, NOW),
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m2','u1',?,?,'cena','manual',?)",
    ).bind(D, '2026-12-09T20:00:00Z', NOW),
    item('i1', 729, 'cuenta'),
    item('i2', 100, 'persona'),
    item('i3', 500, 'foto'),
    item('i4', 500, 'foto', 'u2'),
  ]);
  await env.DB.prepare("UPDATE meal_items SET deleted_at = ? WHERE id = 'i3'").bind(NOW).run();
  const { meals } = await daySummary(env.DB, 'u1', D);
  expect(meals.find((m) => m.id === 'm1')!.kcal_err).toBeCloseTo(155.8);
  expect(meals.find((m) => m.id === 'm2')!.kcal_err).toBe(0);
});

it('un desayuno suelto en días sin marcar no sube la meta, no abre colchón ni frena la progresión', async () => {
  const PAST = ['2026-12-06', '2026-12-07', '2026-12-08'];
  const base = await daySummary(env.DB, 'u1', D);
  for (const [i, d] of PAST.entries()) {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,'u1',?,?,'desayuno','manual',?)",
      ).bind(`m${i}`, d, NOW, NOW),
      env.DB.prepare(
        "INSERT INTO meal_items (id,meal_id,user_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,?,'u1',100,310,25,30,10,?)",
      ).bind(`i${i}`, `m${i}`, NOW),
      env.DB.prepare(
        "INSERT INTO daily_targets (user_id,local_date,kcal,protein_g,basis) VALUES ('u1',?,2200,144,'{}')",
      ).bind(d),
    ]);
  }
  const partial = await daySummary(env.DB, 'u1', D);
  expect(partial.targets!.kcal).toBe(base.targets!.kcal);
  expect(partial.weekly_buffer?.meaningful ?? false).toBe(false);
  expect(partial.avg7.kcal).toBe(310);
  expect((await loadSuggestionContext(env.DB, 'u1', D)).constraints.codes).not.toContain('hold_progress');

  // Los mismos días, confirmados como completos, sí son un déficit real.
  await markComplete('u1', ...PAST);
  const complete = await daySummary(env.DB, 'u1', D);
  expect(complete.targets!.kcal).toBeGreaterThan(base.targets!.kcal);
  expect(complete.weekly_buffer?.meaningful).toBe(true);
  expect((await loadSuggestionContext(env.DB, 'u1', D)).constraints.codes).toContain('hold_progress');
});

const setActive = (kcal: number) =>
  env.DB.prepare(
    "INSERT OR REPLACE INTO daily_energy (user_id, local_date, active_kcal, source, updated_at) VALUES ('u1', ?, ?, 'health_connect', ?)",
  )
    .bind(D, kcal, NOW)
    .run();

it('las kcal activas suben la meta solo por el excedente y no duplican el entreno', async () => {
  const before = await daySummary(env.DB, 'u1', D);
  expect(before).toMatchObject({ active_kcal: null, active_extra_kcal: 0 });
  await setActive(900);
  const s = await daySummary(env.DB, 'u1', D);
  expect(s.active_kcal).toBe(900);
  expect(s.active_extra_kcal).toBeGreaterThan(0);
  expect(s.targets!.kcal - before.targets!.kcal).toBe(s.active_extra_kcal);
  expect(s.remaining!.kcal).toBe(s.targets!.kcal);
  // Al registrar un entreno que ya venía en esas kcal, la meta total no cambia: solo pasa de un rubro a otro.
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,rpe,load_srpe,kcal_net,updated_at) VALUES ('w1','u1',?,'gym',60,5,300,200,?)",
  )
    .bind(D, NOW)
    .run();
  const w = await daySummary(env.DB, 'u1', D);
  expect(w.active_extra_kcal).toBe(s.active_extra_kcal - 200);
  expect(w.targets!.kcal).toBe(s.targets!.kcal);
});

it('wellness expone spo2_pct', async () => {
  await env.DB.prepare("INSERT INTO wellness (user_id, local_date, spo2_pct, updated_at) VALUES ('u1', ?, 96.4, ?)")
    .bind(D, NOW)
    .run();
  expect((await daySummary(env.DB, 'u1', D)).wellness).toMatchObject({ spo2_pct: 96.4 });
});

const estimate = (week: string, trend = 80) =>
  env.DB.prepare(
    `INSERT INTO tdee_estimates (user_id, week_start, tdee_kcal, trend_weight_kg, intake_avg_kcal, days_logged, method, exercise_avg_kcal)
     VALUES ('u1', ?, 3100, ?, 3000, 6, 'adaptive', 0)`,
  )
    .bind(week, trend)
    .run();

it('la estimación de gasto caduca a los 42 días o si el peso cambió más de 5 %', async () => {
  const formula = (await daySummary(env.DB, 'u1', D)).targets!.kcal;
  await estimate('2026-11-30');
  expect((await daySummary(env.DB, 'u1', D)).targets!.kcal).toBe(3100);
  await env.DB.prepare('UPDATE tdee_estimates SET trend_weight_kg = 90').run();
  expect((await daySummary(env.DB, 'u1', D)).targets!.kcal).toBe(formula);
  await env.DB.prepare("UPDATE tdee_estimates SET trend_weight_kg = 80, week_start = '2026-10-19'").run();
  expect((await daySummary(env.DB, 'u1', D)).targets!.kcal).toBe(formula);
});

it('en embarazo ignora la estimación, no abre colchón y lo explica', async () => {
  const formula = (await daySummary(env.DB, 'u1', D)).targets!.kcal;
  await estimate('2026-11-30');
  await env.DB.prepare('UPDATE profiles SET conditions = \'["embarazo"]\'').run();
  const s = await daySummary(env.DB, 'u1', D);
  expect(s).toMatchObject({ kcal_note: 'embarazo', targets: { kcal: formula } });
  expect(s.weekly_buffer ?? null).toBeNull();
});

it('un entreno planeado y no hecho no cuenta en un día que ya pasó', async () => {
  const week = Array.from({ length: 7 }, () => ({ activity: 'natacion', minutes: 60, coach: false }));
  await env.DB.prepare(
    "INSERT INTO training_profiles (user_id, activities, equipment, week, onboarding_state, updated_at) VALUES ('u1','[\"natacion\"]','{}',?,'done',?)",
  )
    .bind(JSON.stringify(week), NOW)
    .run();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-09T18:00:00Z') });
  const today = await daySummary(env.DB, 'u1', D);
  expect(today.planned_projection).toBeTruthy();
  vi.setSystemTime(new Date('2026-12-10T18:00:00Z'));
  const past = await daySummary(env.DB, 'u1', D);
  expect(past.planned_projection).toBeNull();
  expect(past.targets!.kcal).toBeLessThan(today.targets!.kcal);
});
