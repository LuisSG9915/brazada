import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { generateWorkoutSuggestion, getTodayWorkoutSuggestion, summarizeWorkoutSuggestion } from '../../src/worker/suggestions/suggest';
import type { AiProvider } from '../../src/worker/ai/provider';
import { defaultTrainingProfile, type DayPlanEntry, type TrainingProfile } from '../../src/shared/training-profile';

const NOW = '2026-12-10T12:00:00Z';
const MON = '2026-12-07'; // lunes

const failing: AiProvider = {
  name: 'fake',
  model: 'm',
  async complete() {
    throw new Error('upstream_down');
  },
};

async function login(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, `${userId}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(`s_${userId}`, userId),
  ]);
  return { cookie: `sid=s_${userId}` };
}

async function saveTraining(
  over: Partial<Omit<TrainingProfile, 'updated_at' | 'week'>> & { days?: Record<number, DayPlanEntry> },
  updatedAt = '2026-12-01T00:00:00.000Z',
) {
  const base = defaultTrainingProfile();
  const week = base.week.map((d, i) => over.days?.[i] ?? d);
  const p = {
    ...base,
    onboarding_state: 'done' as const,
    ...over,
    week,
  };
  await env.DB.prepare(
    'INSERT INTO training_profiles (user_id, activities, equipment, week, onboarding_state, updated_at) VALUES (?,?,?,?,?,?)',
  ).bind('u1', JSON.stringify(p.activities), JSON.stringify(p.equipment), JSON.stringify(week), p.onboarding_state, updatedAt).run();
}

const gen = (input: Record<string, unknown>, provider: AiProvider = failing) =>
  generateWorkoutSuggestion(
    { env, userId: 'u1', provider },
    { date: MON, mode: 'auto', focus: 'auto', place: 'cualquiera', ...input } as any,
  );

beforeEach(async () => {
  await resetDb();
  await login('u1');
});

it('lunes de natación con entrenador → kind coach, sin bloques', async () => {
  await saveTraining({ activities: ['natacion'], days: { 0: { activity: 'natacion', minutes: 60, coach: true } } });
  const res = await gen({});
  expect(res.workout.kind).toBe('coach');
  expect(res.workout.swim_blocks).toBeUndefined();
  expect(res.workout.coach?.activity).toBe('natacion');
  expect(res.workout.estimated_duration_min).toBe(60);
  expect(res.today_plan).toEqual({ activity: 'natacion', minutes: 60, coach: true });
  expect(res.training_configured).toBe(true);

  const h = { cookie: 'sid=s_u1' };
  const got = await (await SELF.fetch(`https://x/api/suggestions/workout?date=${MON}`, { headers: h })).json<any>();
  expect(got.today_plan).toEqual({ activity: 'natacion', minutes: 60, coach: true });
  expect(got.training_configured).toBe(true);
  expect(got.suggestion.workout.kind).toBe('coach');
});

it('lunes de fútbol → kind sport sin LLM, respeta tope', async () => {
  await saveTraining({ activities: ['futbol'], days: { 0: { activity: 'futbol', minutes: 60, coach: false } } });
  const res = await gen({});
  expect(res.workout.kind).toBe('sport');
  expect(res.workout.activity).toBe('futbol');
  expect(res.workout.sport!.minutes).toBe(60);
  expect(res.workout.sport!.text).not.toContain('RPE');
  expect(res.source).toBe('deterministic');
});

it('futbol con sueño malo → rpe ≤ rpe_max', async () => {
  await saveTraining({ activities: ['futbol'], days: { 0: { activity: 'futbol', minutes: 60, coach: false } } });
  await env.DB.prepare(
    "INSERT INTO wellness (user_id,local_date,sleep_h,sleep_quality,fatigue,stress,soreness,hooper,pain_regions,updated_at) VALUES ('u1',?,5,2,2,2,3,9,'[]',?)",
  ).bind(MON, NOW).run();
  const res = await gen({});
  expect(res.workout.kind).toBe('sport');
  expect(res.workout.sport!.rpe).toBeLessThanOrEqual(4);
  expect(res.workout.sport!.intensity).toBe('suave');
});

const kneePain = () => env.DB.prepare(
  "INSERT INTO wellness (user_id,local_date,sleep_h,sleep_quality,fatigue,stress,soreness,hooper,pain_regions,updated_at) VALUES ('u1',?,8,2,2,2,2,8,?,?)",
).bind(MON, JSON.stringify([{ region: 'rodilla_der', level: 6 }]), NOW).run();

it('carrera con dolor de rodilla → caminata suave', async () => {
  await saveTraining({ activities: ['carrera'], days: { 0: { activity: 'carrera', minutes: 60, coach: false } } });
  await kneePain();
  const res = await gen({});
  expect(res.constraints.codes).toContain('sin_impacto_pierna');
  expect(res.workout).toMatchObject({
    kind: 'walk', activity: 'caminata', walk: { pace: 'suave' },
    rationale_es: 'Hoy mejor una caminata suave: cuida la pierna.',
  });
});

it('lunes de caminata → kind walk con minutos ≤ minutos del día', async () => {
  await saveTraining({ activities: ['caminata'], days: { 0: { activity: 'caminata', minutes: 30, coach: false } } });
  const res = await gen({});
  expect(res.workout.kind).toBe('walk');
  expect(res.workout.activity).toBe('caminata');
  expect(res.workout.walk!.minutes).toBeGreaterThan(0);
  expect(res.workout.walk!.minutes).toBeLessThanOrEqual(30);
  expect(res.source).toBe('deterministic');
});

it('lunes de casa con solo ligas → todos los ejercicios con place casa o ligas, y tomorrow_note si martes es natación', async () => {
  const base = defaultTrainingProfile();
  await saveTraining({
    activities: ['casa', 'natacion'],
    equipment: { ...base.equipment, casa: ['ligas'] },
    days: {
      0: { activity: 'casa', minutes: 45, coach: false },
      1: { activity: 'natacion', minutes: 60, coach: false },
    },
  });
  const res = await gen({});
  expect(res.workout.kind).toBe('gym');
  expect(res.workout.activity).toBe('casa');
  const exs = res.workout.gym_exercises!;
  expect(exs.length).toBeGreaterThanOrEqual(3);
  for (const e of exs) expect(['casa', 'ligas']).toContain(e.place);
  expect(res.workout.tomorrow_note).toBe('Mañana nadas: hoy mejor piernas y core.');
});

it('lunes de natación sin entrenador y sin aletas en el perfil → ningún bloque con aletas', async () => {
  const base = defaultTrainingProfile();
  await saveTraining({
    activities: ['natacion'],
    equipment: { ...base.equipment, natacion: ['paletas', 'pull_buoy'] },
    days: { 0: { activity: 'natacion', minutes: 45, coach: false } },
  });
  const res = await gen({});
  expect(res.workout.kind).toBe('swim');
  expect(res.workout.activity).toBe('natacion');
  expect(res.workout.swim_blocks!.length).toBeGreaterThan(0);
  for (const b of res.workout.swim_blocks!) expect(b.equipment).not.toContain('aletas');
  // También en modo explícito
  const explicit = await gen({ mode: 'swim', focus: 'velocidad' });
  for (const b of explicit.workout.swim_blocks!) expect(b.equipment).not.toContain('aletas');
});

it('gimnasio con historial 3×12 @ 8 kg RIR 3 en ex_press_inclinado → weight_kg 10 y progression_note', async () => {
  await saveTraining({ activities: ['gimnasio'], days: { 0: { activity: 'gimnasio', minutes: 60, coach: false } } });
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,activity,updated_at) VALUES ('w1','u1','2026-12-03','gym',45,'fuerza',?)",
  ).bind(NOW).run();
  await env.DB.batch([1, 2, 3].map((ord) =>
    env.DB.prepare(
      "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w1','u1',?,'ex_press_inclinado',12,8,3,?)",
    ).bind(`gs${ord}`, ord, NOW)));

  // La IA fija la plantilla de empuje para que salga ex_press_inclinado.
  const ai: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete() {
      return {
        text: JSON.stringify({
          template_id: 'gym_empuje_tren_sup',
          title: 'Empuje',
          target_rpe: 6,
          rationale_es: 'Buen estado.',
          exercises: [
            { exercise_id: 'ex_press_banca', sets: 4, reps: 10, rir: 2, rest_s: 75, notes: null },
            { exercise_id: 'ex_press_inclinado', sets: 3, reps: 12, rir: 2, rest_s: 60, notes: null },
            { exercise_id: 'ex_plancha', sets: 3, reps: 35, rir: 2, rest_s: 45, notes: null },
          ],
        }),
        inputTokens: 1,
        outputTokens: 1,
      };
    },
  };
  const res = await gen({}, ai);
  expect(res.source).toBe('ai');
  expect(res.workout.activity).toBe('gimnasio');
  const ex = res.workout.gym_exercises!.find((e) => e.exercise_id === 'ex_press_inclinado')!;
  expect(ex.place).toBe('mancuernas');
  expect(ex.weight_kg).toBe(10);
  expect(ex.reps).toBe(8); // vuelve al inicio del rango de 'mantener'
  expect(ex.progression_note).toContain('→ 10 kg');
  const fresh = res.workout.gym_exercises!.find((e) => e.exercise_id === 'ex_press_banca')!;
  expect(fresh.weight_kg).toBeNull();
  expect(fresh.progression_note).toBeNull();
});

it('sin perfil de entrenamiento se comporta como antes (mode auto → swim/gym/rest por chooseAutoKind)', async () => {
  const res = await gen({ duration_min: 45 });
  expect(res.workout.kind).toBe('swim');
  expect(res.workout.activity).toBeUndefined();
  expect(res.workout.tomorrow_note).toBeUndefined();
  expect(res.today_plan).toBeNull();
  expect(res.training_configured).toBe(false);
  // Equipo por defecto de las plantillas (sin filtro del perfil)
  expect(res.workout.swim_blocks!.some((b) => b.equipment.includes('aletas'))).toBe(true);

  const got = await getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);
  expect(got.today_plan).toBeNull();
  expect(got.training_configured).toBe(false);
  expect(got.suggestion!.id).toBe(res.id);
});

it('GET regenera si la sugerencia del día no está aceptada y el perfil es más nuevo; no si está aceptada', async () => {
  await saveTraining({ activities: ['natacion'], days: { 0: { activity: 'natacion', minutes: 45, coach: false } } });
  const first = await gen({});
  // Perfil sin cambios: no regenera.
  const same = await getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);
  expect(same.suggestion!.id).toBe(first.id);

  await env.DB.prepare("UPDATE training_profiles SET updated_at = '2999-01-01T00:00:00.000Z'").run();
  const regen = await getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);
  expect(regen.suggestion!.id).not.toBe(first.id);
  expect(regen.suggestion!.workout.kind).toBe('swim');

  await env.DB.prepare('UPDATE suggestions SET accepted = 1 WHERE id = ?').bind(regen.suggestion!.id).run();
  const kept = await getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);
  expect(kept.suggestion!.id).toBe(regen.suggestion!.id);
  expect(kept.suggestion!.accepted).toBe(1);
});

it('casa con ex_plancha sin historial conserva la plantilla (segundos), sin peso ni nota', async () => {
  await saveTraining({ activities: ['casa'], days: { 0: { activity: 'casa', minutes: 45, coach: false } } });
  const ai: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete() {
      return {
        text: JSON.stringify({
          template_id: 'gym_casa_fuerza_core',
          title: 'Casa',
          target_rpe: 5,
          rationale_es: 'Buen estado.',
          exercises: [
            { exercise_id: 'ex_lagartijas', sets: 3, reps: 12, rir: 2, rest_s: 60, notes: null },
            { exercise_id: 'ex_plancha', sets: 3, reps: 40, rir: 2, rest_s: 45, notes: null },
            { exercise_id: 'fx_Dead_Bug', sets: 3, reps: 12, rir: 3, rest_s: 45, notes: null },
          ],
        }),
        inputTokens: 1,
        outputTokens: 1,
      };
    },
  };
  const res = await gen({}, ai);
  expect(res.source).toBe('ai');
  const plank = res.workout.gym_exercises!.find((e) => e.exercise_id === 'ex_plancha')!;
  expect(plank.reps).toBeGreaterThanOrEqual(25);
  expect(plank).toMatchObject({ sets: 3, reps: 40, rir: 2, rest_s: 45, weight_kg: null, progression_note: null });
  // Los demás sí pasan por la progresión (mantener: inicio del rango 8).
  expect(res.workout.gym_exercises!.find((e) => e.exercise_id === 'ex_lagartijas')!.reps).toBe(8);
});

it('summarizeWorkoutSuggestion: caminata con minutos y clase con entrenador', () => {
  const walk = summarizeWorkoutSuggestion({
    id: 's1',
    accepted: null,
    output: JSON.stringify({ workout: { kind: 'walk', title: 'Caminata', estimated_duration_min: 40, walk: { minutes: 40, distance_km: 3.3, pace: 'ligero' } } }),
  });
  expect(walk!.summary).toBe('Caminata · 40 min');
  const coach = summarizeWorkoutSuggestion({
    id: 's2',
    accepted: null,
    output: JSON.stringify({ workout: { kind: 'coach', title: 'Clase con entrenador', estimated_duration_min: 60 } }),
  });
  expect(coach!.summary).toBe('Clase con entrenador');
});

it('modo explícito de una actividad desmarcada cae a auto y no sugiere esa actividad', async () => {
  await saveTraining({ activities: ['casa'], days: { 0: { activity: 'casa', minutes: 45, coach: false } } });
  const res = await gen({ mode: 'swim' });
  expect(res.workout.kind).toBe('gym');
  expect(res.workout.activity).toBe('casa');
});

it('GET regenera al cambiar el plan aunque la sugerencia previa se creó con otro mode', async () => {
  await saveTraining({ activities: ['natacion', 'casa'], days: { 0: { activity: 'natacion', minutes: 45, coach: false } } });
  const first = await gen({ mode: 'swim' });
  expect(first.workout.kind).toBe('swim');

  const week = defaultTrainingProfile().week;
  week[0] = { activity: 'casa', minutes: 45, coach: false };
  await env.DB.prepare("UPDATE training_profiles SET week = ?, updated_at = '2999-01-01T00:00:00.000Z' WHERE user_id = 'u1'")
    .bind(JSON.stringify(week)).run();

  const regen = await getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);
  expect(regen.suggestion!.workout.kind).toBe('gym');
  expect(regen.suggestion!.workout.activity).toBe('casa');
  expect(regen.training_activities).toEqual(['natacion', 'casa']);
});

it('progresión determinista en gimnasio con máquinas (+5 kg) y poleas (+2.5 kg)', async () => {
  await saveTraining({ activities: ['gimnasio'], days: { 0: { activity: 'gimnasio', minutes: 60, coach: false } } });
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,activity,updated_at) VALUES ('w1','u1','2026-12-03','gym',45,'fuerza',?)",
  ).bind(NOW).run();
  await env.DB.batch([
    ...[1, 2, 3].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w1','u1',?,'ex_prensa',12,80,3,?)",
      ).bind(`p${ord}`, ord, NOW)),
    ...[4, 5, 6].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w1','u1',?,'ex_face_pull',12,20,3,?)",
      ).bind(`f${ord}`, ord, NOW)),
    ...[7, 8, 9].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w1','u1',?,'ex_jalon_pecho',12,35,3,?)",
      ).bind(`j${ord}`, ord, NOW)),
  ]);

  const res = await gen({});
  expect(res.source).toBe('deterministic');
  const ex = res.workout.gym_exercises!.find((e) => e.exercise_id === 'ex_jalon_pecho' || e.exercise_id === 'ex_face_pull' || e.exercise_id === 'ex_prensa');
  expect(ex).toBeDefined();
  expect(ex!.weight_kg).toBeGreaterThan(0);
  expect(ex!.progression_note).toContain('kg');
});

it('mañana natación y hoy gimnasio evita empuje/tracción superior y no pone tomorrow_note en día con entrenador', async () => {
  await saveTraining({
    activities: ['gimnasio', 'natacion'],
    days: {
      0: { activity: 'gimnasio', minutes: 60, coach: false },
      1: { activity: 'natacion', minutes: 60, coach: false },
    },
  });
  const res = await gen({});
  expect(res.workout.template_id).not.toBe('gym_empuje_tren_sup');
  expect(res.workout.template_id).not.toBe('gym_traccion_espalda');
  expect(res.workout.tomorrow_note).toBe('Mañana nadas: hoy mejor piernas y core.');

  const week = defaultTrainingProfile().week;
  week[0] = { activity: 'gimnasio', minutes: 60, coach: true };
  week[1] = { activity: 'natacion', minutes: 60, coach: false };
  await env.DB.prepare("UPDATE training_profiles SET week = ? WHERE user_id = 'u1'").bind(JSON.stringify(week)).run();
  const coachRes = await gen({});
  expect(coachRes.workout.kind).toBe('coach');
  expect(coachRes.workout.tomorrow_note).toBeUndefined();
});

it('natación sin entrenador ignora sesión previa con entrenador y escala desde la última sin entrenador', async () => {
  await saveTraining({
    activities: ['natacion'],
    days: {
      0: { activity: 'natacion', minutes: 45, coach: false }, // lunes sin entrenador
      2: { activity: 'natacion', minutes: 60, coach: true },  // miércoles con entrenador
      4: { activity: 'natacion', minutes: 45, coach: false }, // viernes sin entrenador
    },
  });
  // Lunes 2026-11-30: 1000 m sin entrenador (RPE 4 <= 6); Miércoles 2026-12-02: 3000 m con entrenador (RPE 9)
  await env.DB.batch([
    env.DB.prepare("INSERT INTO workouts (id,user_id,local_date,kind,duration_min,distance_m,rpe,activity,updated_at) VALUES ('w_mon','u1','2026-11-30','swim',45,1000,4,'natacion',?)").bind(NOW),
    env.DB.prepare("INSERT INTO workouts (id,user_id,local_date,kind,duration_min,distance_m,rpe,activity,updated_at) VALUES ('w_wed','u1','2026-12-02','swim',60,3000,9,'natacion',?)").bind(NOW),
  ]);

  const res = await gen({}); // lunes 2026-12-07
  expect(res.workout.kind).toBe('swim');
  // Escalado alrededor de 1000 * 1.05 (~1050 m), no cerca de 2000–3000 m del miércoles con entrenador.
  expect(res.workout.total_distance_m!).toBeLessThan(1800);
});

it('peso corporal al tope (25 reps en lagartijas) pasa a variante más difícil del catálogo', async () => {
  await saveTraining({ activities: ['casa'], days: { 0: { activity: 'casa', minutes: 45, coach: false } } });
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,activity,updated_at) VALUES ('w1','u1','2026-12-03','gym',35,'casa',?)",
  ).bind(NOW).run();
  await env.DB.batch([1, 2, 3].map((ord) =>
    env.DB.prepare(
      "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w1','u1',?,'ex_lagartijas',25,NULL,3,?)",
    ).bind(`lg${ord}`, ord, NOW)));

  const res = await gen({});
  const ids = res.workout.gym_exercises!.map((e) => e.exercise_id);
  expect(ids).toContain('fx_Push-Ups_With_Feet_Elevated');
  const upgraded = res.workout.gym_exercises!.find((e) => e.exercise_id === 'fx_Push-Ups_With_Feet_Elevated')!;
  expect(upgraded.reps).toBe(8);
  expect(upgraded.progression_note).toContain('pasamos a');
});

const natacionYFutbol = () => saveTraining({
  activities: ['natacion', 'futbol'],
  days: { 0: { activity: 'natacion', minutes: 60, coach: false }, 2: { activity: 'futbol', minutes: 90, coach: false } },
});

it('pedir fútbol en día de natación → kind sport de fútbol, 45 min si no se piden minutos', async () => {
  await natacionYFutbol();
  const res = await gen({ mode: 'sport', activity: 'futbol' });
  expect(res.workout).toMatchObject({ kind: 'sport', activity: 'futbol', sport: { minutes: 45 } });
  expect(res.source).toBe('deterministic');
  expect((await gen({ mode: 'sport', activity: 'futbol', duration_min: 30 })).workout.sport!.minutes).toBe(30);
});

it('pedir fútbol: en descanso también se arma; si el plan es fútbol usa sus minutos', async () => {
  await natacionYFutbol();
  const rest = await gen({ date: '2026-12-08', mode: 'sport', activity: 'futbol' });
  expect(rest.today_plan!.activity).toBe('descanso');
  expect(rest.workout).toMatchObject({ kind: 'sport', activity: 'futbol' });
  const same = await gen({ date: '2026-12-09', mode: 'sport', activity: 'futbol' });
  expect(same.workout.sport!.minutes).toBe(90);
});

it('POST mode sport: 400 sin activity o con una fuera del perfil; 201 si está', async () => {
  await natacionYFutbol();
  const post = (body: unknown) => SELF.fetch('https://x/api/suggestions/workout', {
    method: 'POST', headers: { cookie: 'sid=s_u1', 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  expect((await post({ date: MON, mode: 'sport' })).status).toBe(400);
  expect((await post({ date: MON, mode: 'sport', activity: 'bici' })).status).toBe(400);
  expect((await post({ date: MON, mode: 'sport', activity: 'natacion' })).status).toBe(400);
  const ok = await post({ date: MON, mode: 'sport', activity: 'futbol' });
  expect(ok.status).toBe(201);
  expect(((await ok.json()) as any).workout.activity).toBe('futbol');
});
