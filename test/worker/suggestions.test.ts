import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach, vi } from 'vitest';
import { grantConsent, resetDb } from './helpers';
import worker from '../../src/worker/index';
import {
  generateWorkoutSuggestion,
  getTodayWorkoutSuggestion,
  loadSuggestionContext,
  selectAllowedExercisesForPrompt,
} from '../../src/worker/suggestions/suggest';
import type { AiProvider } from '../../src/worker/ai/provider';
import { defaultTrainingProfile } from '../../src/shared/training-profile';
import type { CatalogExercise } from '../../src/shared/workout-templates';

const NOW = '2026-12-10T12:00:00Z';
const D = '2026-12-10';

const mockedAiEnv = () => ({
  ...env,
  AI: {
    async run() {
      throw new Error('ai_mocked_offline');
    },
  },
});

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

const get = (path: string, h?: { cookie: string }) => SELF.fetch(`https://x${path}`, { headers: h });

const post = (path: string, body: unknown, h?: { cookie: string }) =>
  worker.fetch(
    new Request(`https://x${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...h },
      body: JSON.stringify(body),
    }),
    mockedAiEnv() as any,
  );

const patch = (path: string, body: unknown, h?: { cookie: string }) =>
  SELF.fetch(`https://x${path}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...h },
    body: JSON.stringify(body),
  });

beforeEach(resetDb);

it('rutas de sugerencia requieren sesión', async () => {
  expect((await get(`/api/suggestions/workout?date=${D}`)).status).toBe(401);
  expect((await post('/api/suggestions/workout', { date: D })).status).toBe(401);
});

it('POST /api/suggestions/workout persiste en suggestions y GET /workout + /api/day lo devuelven', async () => {
  const h = await login('u1');
  await env.DB.prepare(
    "INSERT INTO profiles (user_id,sex,birth_date,height_cm,goal,protein_g_per_kg,pool_length_m,updated_at) VALUES ('u1','M','1991-03-15',178,'rendimiento',1.8,25,?) ON CONFLICT(user_id) DO UPDATE SET sex=excluded.sex, birth_date=excluded.birth_date, height_cm=excluded.height_cm, goal=excluded.goal, protein_g_per_kg=excluded.protein_g_per_kg, pool_length_m=excluded.pool_length_m, updated_at=excluded.updated_at",
  )
    .bind(NOW)
    .run();
  await env.DB.prepare(
    "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('bm1','u1',?,78,?)",
  )
    .bind(D, NOW)
    .run();

  const initial = await (await get(`/api/suggestions/workout?date=${D}`, h)).json<any>();
  expect(initial.suggestion).toBeNull();
  expect(initial.has_checkin).toBe(false);

  const createdRes = await post('/api/suggestions/workout', { date: D, mode: 'swim', duration_min: 45 }, h);
  expect(createdRes.status).toBe(201);
  const created = await createdRes.json<any>();
  expect(created.id).toBeTruthy();
  expect(created.workout.kind).toBe('swim');
  expect(created.workout.swim_blocks.length).toBeGreaterThan(0);

  const fetched = await (await get(`/api/suggestions/workout?date=${D}`, h)).json<any>();
  expect(fetched.suggestion.id).toBe(created.id);
  expect(fetched.suggestion.workout.title).toBe(created.workout.title);

  const day = await (await get(`/api/day/${D}`, h)).json<any>();
  expect(day.workout_suggestion).toMatchObject({
    id: created.id,
    kind: 'swim',
    title: created.workout.title,
    accepted: null,
  });
});

it('IA que viola restricciones (paletas con dolor de hombro >= 4) se rechaza y cae a plan determinístico seguro', async () => {
  await login('u1');
  await env.DB.prepare(
    "INSERT INTO wellness (user_id,local_date,sleep_h,sleep_quality,fatigue,stress,soreness,hooper,pain_regions,updated_at) VALUES ('u1',?,7.5,2,2,2,3,9,?,?)",
  )
    .bind(D, JSON.stringify([{ region: 'hombro_der', level: 5 }]), NOW)
    .run();

  const unsafeProvider: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete() {
      return {
        text: JSON.stringify({
          template_id: 'swim_aer_02',
          title: 'Fondo con paletas',
          target_rpe: 6,
          rationale_es: 'Con paletas.',
          blocks: [
            {
              block: 'principal',
              reps: 6,
              distance_m: 200,
              stroke: 'mariposa',
              rest_s: 20,
              send_off_s: null,
              equipment: ['paletas'],
              notes: null,
            },
          ],
        }),
        inputTokens: 100,
        outputTokens: 80,
      };
    },
  };

  const res = await generateWorkoutSuggestion(
    { env, userId: 'u1', provider: unsafeProvider },
    { date: D, mode: 'swim', duration_min: 45, focus: 'auto', place: 'cualquiera' },
  );

  expect(res.source).toBe('deterministic');
  expect(res.constraints.codes).toEqual(expect.arrayContaining(['sin_paletas', 'sin_mariposa', 'pull_limitado']));
  for (const b of res.workout.swim_blocks ?? []) {
    expect(b.equipment).not.toContain('paletas');
    expect(b.stroke).not.toBe('mariposa');
    expect(b.stroke).not.toBe('pull');
  }
});

it('IA válida para ejercicios en casa devuelve ejercicios reales con nombre e imágenes del catálogo', async () => {
  await login('u1');
  const validGymProvider: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete() {
      return {
        text: JSON.stringify({
          template_id: 'gym_casa_fuerza_core',
          title: 'Fuerza en casa personalizada',
          target_rpe: 5,
          rationale_es: 'Buen descanso para trabajar fuerza general en casa.',
          exercises: [
            { exercise_id: 'ex_lagartijas', sets: 3, reps: 12, rir: 2, rest_s: 60, notes: null },
            { exercise_id: 'ex_plancha', sets: 3, reps: 40, rir: 2, rest_s: 45, notes: 'Core firme' },
            { exercise_id: 'fx_Dead_Bug', sets: 3, reps: 12, rir: 3, rest_s: 45, notes: null },
          ],
        }),
        inputTokens: 120,
        outputTokens: 90,
      };
    },
  };

  const res = await generateWorkoutSuggestion(
    { env, userId: 'u1', provider: validGymProvider },
    { date: D, mode: 'gym', duration_min: 30, focus: 'auto', place: 'casa' },
  );

  expect(res.source).toBe('ai');
  expect(res.workout.kind).toBe('gym');
  expect(res.workout.gym_exercises![0]).toMatchObject({
    exercise_id: 'ex_lagartijas',
    name: 'Lagartijas',
  });
  expect(res.workout.gym_exercises![0].images.length).toBeGreaterThan(0);
});

it('IA que inventa un entreno de ayer pierde su explicación', async () => {
  await login('u1');
  let prompt = '';
  const provider: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete(req) {
      prompt = JSON.stringify(req);
      return {
        text: JSON.stringify({
          template_id: 'gym_casa_fuerza_core',
          title: 'Fuerza en casa',
          target_rpe: 5,
          rationale_es: 'Ayer hiciste gimnasio, hoy algo ligero.',
          exercises: [
            { exercise_id: 'ex_lagartijas', sets: 3, reps: 12, rir: 2, rest_s: 60, notes: null },
            { exercise_id: 'ex_plancha', sets: 3, reps: 40, rir: 2, rest_s: 45, notes: null },
            { exercise_id: 'fx_Dead_Bug', sets: 3, reps: 12, rir: 3, rest_s: 45, notes: null },
          ],
        }),
        inputTokens: 100,
        outputTokens: 80,
      };
    },
  };

  const res = await generateWorkoutSuggestion(
    { env, userId: 'u1', provider },
    { date: D, mode: 'gym', duration_min: 30, focus: 'auto', place: 'casa' },
  );

  expect(prompt).toContain('entrenos_de_ayer');
  expect(res.source).toBe('ai');
  expect(res.workout.rationale_es).not.toMatch(/ayer/i);
});

it('si falla la IA o hay error de proveedor hace fallback determinístico sin error HTTP', async () => {
  await login('u1');
  const failingProvider: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete() {
      throw new Error('upstream_down');
    },
  };
  const res = await generateWorkoutSuggestion(
    { env, userId: 'u1', provider: failingProvider },
    { date: D, mode: 'gym', duration_min: 45, focus: 'auto', place: 'ligas' },
  );
  expect(res.source).toBe('deterministic');
  expect(res.workout.kind).toBe('gym');
  expect(res.workout.gym_exercises!.length).toBeGreaterThanOrEqual(3);
});

it('PATCH /api/suggestions/:id actualiza accepted y aísla por usuario', async () => {
  const h1 = await login('u1');
  const h2 = await login('u2');
  const created = await (
    await post('/api/suggestions/workout', { date: D, mode: 'swim', duration_min: 30 }, h1)
  ).json<any>();

  const p1 = await patch(`/api/suggestions/${created.id}`, { accepted: 1 }, h1);
  expect(p1.status).toBe(200);
  expect(await p1.json()).toEqual({ ok: true, accepted: 1 });

  const p2 = await patch(`/api/suggestions/${created.id}`, { accepted: 0 }, h2);
  expect(p2.status).toBe(404);
});

it('la prueba CSS entra al prompt de natación como ritmos por 100 m; sin prueba va null', async () => {
  await login('u1');
  const prompts: any[] = [];
  const spy: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete(req) {
      prompts.push(JSON.parse(req.user));
      return { text: '{}' };
    },
  };
  const run = () =>
    generateWorkoutSuggestion(
      { env, userId: 'u1', provider: spy },
      { date: D, mode: 'swim', duration_min: 45, focus: 'auto', place: 'cualquiera' },
    );
  await run();
  expect(prompts.at(-1).ritmos_100m_s).toBeNull();
  await env.DB.prepare(
    "INSERT INTO benchmarks (id,user_id,protocol,result,local_date) VALUES ('b1','u1','css_400_200',?,?)",
  )
    .bind(JSON.stringify({ t400_s: 400, t200_s: 190, css_pace_100_s: 105 }), '2026-12-01')
    .run();
  await run();
  expect(prompts.at(-1).ritmos_100m_s).toEqual({ rapido: 100, umbral: 105, aerobico: 112, tecnica: 117 });
});

it('historial de gym agrupa por workout_id más reciente y no mezcla dos sesiones del mismo día', async () => {
  await login('u1');
  const tp = defaultTrainingProfile();
  tp.activities = ['gimnasio'];
  tp.week[3] = { activity: 'gimnasio', minutes: 60, coach: false };
  await env.DB.prepare(
    'INSERT INTO training_profiles (user_id, activities, equipment, week, onboarding_state, updated_at) VALUES (?,?,?,?,?,?)',
  )
    .bind('u1', JSON.stringify(tp.activities), JSON.stringify(tp.equipment), JSON.stringify(tp.week), 'done', NOW)
    .run();

  // Dos entrenos en la misma fecha local: mañana (w_am, 3×8 @ 10 kg) y tarde (w_pm, 3×12 @ 12 kg).
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,started_at,kind,duration_min,activity,updated_at) VALUES ('w_am','u1','2026-12-08','2026-12-08T08:00:00Z','gym',45,'fuerza',?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,started_at,kind,duration_min,activity,updated_at) VALUES ('w_pm','u1','2026-12-08','2026-12-08T18:00:00Z','gym',45,'fuerza',?)",
    ).bind(NOW),
    ...[1, 2, 3].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w_am','u1',?,'ex_press_inclinado',8,10,2,?)",
      ).bind(`am_${ord}`, ord, NOW),
    ),
    ...[1, 2, 3].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w_pm','u1',?,'ex_press_inclinado',12,12,3,?)",
      ).bind(`pm_${ord}`, ord, NOW),
    ),
  ]);

  const ctx = await loadSuggestionContext(env.DB, 'u1', D);
  const sets = ctx.gym_history.get('ex_press_inclinado')!;
  expect(sets).toHaveLength(3);
  expect(sets.every((s) => s.reps === 12 && s.weight_kg === 12)).toBe(true);
});

it('calentamiento e intervalos no cambian el historial de pesas, las series efectivas ni el hombro', async () => {
  await login('u1');
  const tp = defaultTrainingProfile();
  tp.activities = ['gimnasio'];
  await env.DB.prepare(
    'INSERT INTO training_profiles (user_id, activities, equipment, week, onboarding_state, updated_at) VALUES (?,?,?,?,?,?)',
  )
    .bind('u1', JSON.stringify(tp.activities), JSON.stringify(tp.equipment), JSON.stringify(tp.week), 'done', NOW)
    .run();
  const set = (
    id: string,
    ord: number,
    ex: string,
    reps: number | null,
    kg: number | null,
    block: string | null,
    s: number | null,
  ) =>
    env.DB.prepare(
      "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,block,duration_s,updated_at) VALUES (?,'w1','u1',?,?,?,?,?,?,?,?)",
    ).bind(id, ord, ex, reps, kg, reps == null ? null : 2, block, s, NOW);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,started_at,kind,duration_min,activity,updated_at) VALUES ('w1','u1','2026-12-09','2026-12-09T18:00:00Z','gym',45,'fuerza',?)",
    ).bind(NOW),
    ...[1, 2, 3].map((o) => set(`p${o}`, o, 'ex_press_inclinado', 8, 10, null, null)),
  ]);
  const snap = async () => {
    const c = await loadSuggestionContext(env.DB, 'u1', D);
    return {
      weekly: c.weekly_sets_by_muscle,
      history: [...c.gym_history],
      sessions: [...(c.gym_sessions ?? [])],
      readiness: c.readiness,
      constraints: c.constraints,
    };
  };
  const before = await snap();
  await env.DB.batch([
    set('c1', 4, 'ex_rot_externa', null, null, 'calentamiento', 50),
    set('c2', 5, 'fx_Band_Pull_Apart', null, null, 'calentamiento', 50),
    ...Array.from({ length: 8 }, (_, i) => set(`r${i}`, 6 + i, 'fx_Rope_Jumping', null, null, 'cardio', 30)),
  ]);
  expect(await snap()).toEqual(before);
});

it('estirar ayer no cuenta como fuerza ni cambia el estado de hoy', async () => {
  await login('u1');
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,started_at,kind,duration_min,activity,updated_at) VALUES ('w1','u1','2026-12-09','2026-12-09T18:00:00Z','gym',45,'fuerza',?)",
  )
    .bind(NOW)
    .run();
  const add = (id: string, exercise: string) =>
    env.DB.prepare(
      "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w1','u1',1,?,30,NULL,2,?)",
    )
      .bind(id, exercise, NOW)
      .run();
  await add('s1', 'fx_Dynamic_Chest_Stretch');
  const stretched = await loadSuggestionContext(env.DB, 'u1', D);
  expect(stretched.readiness.gym_upper_push_yesterday).toBe(false);
  expect(stretched.weekly_sets_by_muscle).toEqual({});
  await add('s2', 'ex_press_banca');
  expect((await loadSuggestionContext(env.DB, 'u1', D)).readiness.gym_upper_push_yesterday).toBe(true);
});

it('la IA no recibe estiramientos, ni ejercicios de experto si es principiante', async () => {
  await login('u1');
  const tp = defaultTrainingProfile();
  tp.activities = ['gimnasio'];
  tp.week[3] = { activity: 'gimnasio', minutes: 60, coach: false };
  await env.DB.prepare(
    'INSERT INTO training_profiles (user_id, activities, equipment, week, onboarding_state, updated_at) VALUES (?,?,?,?,?,?)',
  )
    .bind('u1', JSON.stringify(tp.activities), JSON.stringify(tp.equipment), JSON.stringify(tp.week), 'done', NOW)
    .run();
  // Con historial de un ejercicio de experto y un estiramiento: ambos entrarían a la lista si no se filtraran.
  const gym = (i: number) => [
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,started_at,kind,duration_min,activity,updated_at) VALUES (?,'u1',?,?,'gym',45,'fuerza',?)",
    ).bind(`w${i}`, `2026-11-${20 + i}`, `2026-11-${20 + i}T18:00:00Z`, NOW),
    ...['fx_Front_Barbell_Squat', 'fx_Childs_Pose'].map((ex, k) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,?,'u1',?,?,10,20,2,?)",
      ).bind(`g${i}_${k}`, `w${i}`, k + 1, ex, NOW),
    ),
  ];
  const allowed = async () => {
    let ids: string[] = [];
    const spy: AiProvider = {
      name: 'fake',
      model: 'm',
      async complete(req) {
        ids = JSON.parse(req.user).allowed_exercises.map((e: { id: string }) => e.id);
        return { text: '{}' };
      },
    };
    await generateWorkoutSuggestion(
      { env, userId: 'u1', provider: spy },
      { date: D, mode: 'gym', duration_min: 60, focus: 'auto', place: 'cualquiera' },
    );
    expect(ids.length).toBeGreaterThan(0);
    return ids;
  };
  await env.DB.batch(Array.from({ length: 7 }, (_, i) => gym(i)).flat());
  const novice = await allowed();
  expect(novice).not.toContain('fx_Front_Barbell_Squat');
  expect(novice).not.toContain('fx_Childs_Pose');
  await env.DB.batch(gym(7));
  const seasoned = await allowed();
  expect(seasoned).toContain('fx_Front_Barbell_Squat');
  expect(seasoned).not.toContain('fx_Childs_Pose');
});

it('selectAllowedExercisesForPrompt incluye todos los de plantillas + historial + muestreo balanceado por músculo y lugar', () => {
  const catalog: CatalogExercise[] = [];
  // 50 ejercicios "AAA..." de pecho en casa que antes llenaban slice(0, 45)
  for (let i = 0; i < 50; i++) {
    catalog.push({
      id: `aa_${i}`,
      name: `AAA Pecho ${String(i).padStart(2, '0')}`,
      muscle_groups: ['pecho'],
      place: 'casa',
      images: [],
    });
  }
  // Ejercicios al final del alfabeto: plantilla, historial, y variedad de músculos/lugares
  catalog.push(
    { id: 'zz_tpl_1', name: 'ZZZ Sentadilla plantilla', muscle_groups: ['pierna'], place: 'barra', images: [] },
    { id: 'zz_hist_1', name: 'ZZZ Remo historial', muscle_groups: ['espalda'], place: 'poleas', images: [] },
    { id: 'zz_core_maq', name: 'ZZZ Core máquina', muscle_groups: ['core'], place: 'maquinas', images: [] },
    { id: 'zz_gluteo_kb', name: 'ZZZ Glúteo kettlebell', muscle_groups: ['gluteo'], place: 'kettlebell', images: [] },
    { id: 'zz_hombro_manc', name: 'ZZZ Hombro mancuerna', muscle_groups: ['hombro'], place: 'mancuernas', images: [] },
  );

  const selected = selectAllowedExercisesForPrompt(
    catalog,
    [{ resolved: { gym_exercises: [{ exercise_id: 'zz_tpl_1' }] } }],
    ['zz_hist_1'],
    10,
  );
  const ids = selected.map((e) => e.id);
  expect(selected).toHaveLength(10);
  expect(ids).toContain('zz_tpl_1');
  expect(ids).toContain('zz_hist_1');
  expect(ids).toContain('zz_core_maq');
  expect(ids).toContain('zz_gluteo_kb');
  expect(ids).toContain('zz_hombro_manc');
});

it('prompt de gym incluye ejercicios de todas las plantillas candidatas y del historial en allowed_exercises', async () => {
  await login('u1');
  const tp = defaultTrainingProfile();
  tp.activities = ['gimnasio'];
  tp.week[3] = { activity: 'gimnasio', minutes: 60, coach: false };
  await env.DB.prepare(
    'INSERT INTO training_profiles (user_id, activities, equipment, week, onboarding_state, updated_at) VALUES (?,?,?,?,?,?)',
  )
    .bind('u1', JSON.stringify(tp.activities), JSON.stringify(tp.equipment), JSON.stringify(tp.week), 'done', NOW)
    .run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,started_at,kind,duration_min,activity,updated_at) VALUES ('w_z','u1','2026-12-08','2026-12-08T10:00:00Z','gym',45,'fuerza',?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES ('gs_z','w_z','u1',1,'ex_zancadas',10,12,2,?)",
    ).bind(NOW),
  ]);

  const prompts: any[] = [];
  const spy: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete(req) {
      prompts.push(JSON.parse(req.user));
      return { text: '{}' };
    },
  };
  await generateWorkoutSuggestion(
    { env, userId: 'u1', provider: spy },
    { date: D, mode: 'gym', duration_min: 60, focus: 'auto', place: 'cualquiera' },
  );

  expect(prompts.length).toBeGreaterThan(0);
  const p = prompts[0];
  const allowedSet = new Set<string>(p.allowed_exercises.map((e: any) => e.id));
  for (const tpl of p.templates) {
    for (const ex of tpl.exercises ?? []) {
      expect(allowedSet.has(ex.exercise_id), `${tpl.id} -> ${ex.exercise_id}`).toBe(true);
    }
  }
  expect(allowedSet.has('ex_zancadas')).toBe(true);
});

it('loadSuggestionContext elimina el N+1 sobre suggestions en historial de natación', async () => {
  await login('u1');
  const tp = defaultTrainingProfile();
  tp.activities = ['natacion'];
  // Ningún día con entrenador para que todos los swims sean candidatos
  for (let i = 0; i < 7; i++) tp.week[i] = { activity: 'natacion', minutes: 45, coach: false };
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO training_profiles (user_id, activities, equipment, week, onboarding_state, updated_at) VALUES (?,?,?,?,?,?)',
    ).bind('u1', JSON.stringify(tp.activities), JSON.stringify(tp.equipment), JSON.stringify(tp.week), 'done', NOW),
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,started_at,kind,distance_m,duration_min,rpe,updated_at) VALUES ('sw1','u1','2026-12-08','2026-12-08T07:00:00Z','swim',2000,45,6,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,started_at,kind,distance_m,duration_min,rpe,updated_at) VALUES ('sw2','u1','2026-12-06','2026-12-06T07:00:00Z','swim',1800,45,7,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,started_at,kind,distance_m,duration_min,rpe,updated_at) VALUES ('sw3','u1','2026-12-04','2026-12-04T07:00:00Z','swim',1500,40,5,?)",
    ).bind(NOW),
    // El 2026-12-08 fue 'coach' (debe saltarse); el 2026-12-06 tiene target_rpe = 7
    env.DB.prepare(
      "INSERT INTO suggestions (id,user_id,for_date,kind,input,output,accepted,created_at) VALUES ('s_coach','u1','2026-12-08','suggest_workout','{}',?,1,'2026-12-08T06:00:00Z')",
    ).bind(JSON.stringify({ workout: { kind: 'coach', target_rpe: 5 } })),
    env.DB.prepare(
      "INSERT INTO suggestions (id,user_id,for_date,kind,input,output,accepted,created_at) VALUES ('s_swim','u1','2026-12-06','suggest_workout','{}',?,1,'2026-12-06T06:00:00Z')",
    ).bind(JSON.stringify({ workout: { kind: 'swim', target_rpe: 7 } })),
  ]);

  const prepareSpy = vi.spyOn(env.DB, 'prepare');
  const ctx = await loadSuggestionContext(env.DB, 'u1', D);
  // El historial de natación hace 1 sola consulta IN (...) (la de retroalimentación de RPE es aparte y fija).
  const sugQueries = prepareSpy.mock.calls.filter(([sql]) => /FROM suggestions[\s\S]*for_date IN/i.test(sql));
  expect(sugQueries).toHaveLength(1);
  expect(sugQueries[0][0]).toMatch(/\bIN\s*\(/i);
  expect(ctx.last_swim).toEqual({ distance_m: 1800, rpe: 7, target_rpe: 7 });
  prepareSpy.mockRestore();
});

it('getTodayWorkoutSuggestion no recarga el contexto dos veces al regenerar por cambio de perfil', async () => {
  await login('u1');
  const tp = defaultTrainingProfile();
  tp.activities = ['caminata'];
  for (let i = 0; i < 7; i++) tp.week[i] = { activity: 'caminata', minutes: 45, coach: false };
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO training_profiles (user_id, activities, equipment, week, onboarding_state, updated_at) VALUES (?,?,?,?,?,?)',
    ).bind(
      'u1',
      JSON.stringify(tp.activities),
      JSON.stringify(tp.equipment),
      JSON.stringify(tp.week),
      'done',
      '2026-12-10T10:00:00Z',
    ),
    env.DB.prepare(
      "INSERT INTO suggestions (id,user_id,for_date,kind,input,output,accepted,created_at) VALUES ('s_old','u1',?,'suggest_workout','{}',?,NULL,'2026-12-10T08:00:00Z')",
    ).bind(D, JSON.stringify({ source: 'deterministic', workout: { kind: 'rest', title: 'Old' } })),
  ]);

  const prepareSpy = vi.spyOn(env.DB, 'prepare');
  const res = await getTodayWorkoutSuggestion({ env, userId: 'u1' }, D);
  expect(res.suggestion).not.toBeNull();
  expect(res.suggestion!.id).not.toBe('s_old');
  expect(res.suggestion!.workout.kind).toBe('walk');

  // profiles solo se consulta 1 vez (no 2 veces por doble loadSuggestionContext)
  const profileQueries = prepareSpy.mock.calls.filter(([sql]) => /FROM profiles/i.test(sql));
  expect(profileQueries).toHaveLength(1);
  prepareSpy.mockRestore();
});

it('loadSuggestionContext y POST /api/suggestions/workout aplican biofeedback del reloj y exponen biofeedback_notes', async () => {
  const h = await login('u1');
  const stmts = [];
  // 14 días previos con línea base de VFC ~65 ms y RHR ~54 lpm
  for (let i = 1; i <= 14; i++) {
    const day = `2026-11-${String(25 + i - 1).padStart(2, '0')}`;
    const d = i <= 5 ? `2026-11-${25 + i}` : `2026-12-${String(i - 5).padStart(2, '0')}`;
    void day;
    stmts.push(
      env.DB.prepare(
        "INSERT INTO wellness (user_id,local_date,sleep_h,resting_hr,hrv_ms,source,updated_at) VALUES ('u1',?,7.6,?,?, 'health_connect', ?)",
      ).bind(d, 53 + (i % 3), 63 + (i % 5), NOW),
    );
  }
  // Hoy: VFC baja (42 ms), RHR alta (65 lpm), y fases de sueño pobres (mucha vigilia -> sleep_score < 60)
  const poorStages = JSON.stringify([
    ['awake', '2026-12-10T06:00:00Z', '2026-12-10T08:00:00Z'],
    ['light', '2026-12-10T08:00:00Z', '2026-12-10T11:30:00Z'],
    ['deep', '2026-12-10T11:30:00Z', '2026-12-10T11:50:00Z'],
  ]);
  stmts.push(
    env.DB.prepare(
      "INSERT INTO wellness (user_id,local_date,sleep_h,resting_hr,hrv_ms,bed_time,sleep_stages,source,updated_at) VALUES ('u1',?,5.8,65,42,'23:30',?,'health_connect',?)",
    ).bind(D, poorStages, NOW),
    // Entreno de ayer con recovery_h = 30 y aerobic_te = 4.2
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,started_at,kind,duration_min,distance_m,rpe,recovery_h,aerobic_te,source,updated_at) VALUES ('w_rec','u1','2026-12-09','2026-12-09T07:00:00Z','swim',55,2200,8,30,4.2,'huawei_ocr',?)",
    ).bind(NOW),
  );
  await env.DB.batch(stmts);

  const ctx = await loadSuggestionContext(env.DB, 'u1', D);
  expect(ctx.constraints.biofeedback_notes.length).toBeGreaterThanOrEqual(3);
  expect(ctx.constraints.biofeedback_notes.some((n) => /VFC/.test(n))).toBe(true);
  expect(ctx.constraints.biofeedback_notes.some((n) => /pulso en reposo/.test(n))).toBe(true);
  expect(ctx.constraints.biofeedback_notes.some((n) => /30 h/.test(n))).toBe(true);

  const postRes = await post('/api/suggestions/workout', { date: D, mode: 'swim', duration_min: 45 }, h);
  expect(postRes.status).toBe(201);
  const created = await postRes.json<any>();
  expect(created.biofeedback_notes.length).toBeGreaterThanOrEqual(3);
  expect(created.constraints.biofeedback_notes).toEqual(created.biofeedback_notes);

  const getRes = await (await get(`/api/suggestions/workout?date=${D}`, h)).json<any>();
  expect(getRes.biofeedback_notes).toEqual(created.biofeedback_notes);
});
