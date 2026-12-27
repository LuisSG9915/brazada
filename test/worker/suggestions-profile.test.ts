import { SELF, env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { grantConsent, resetDb } from './helpers';
import {
  generateWorkoutSuggestion,
  getTodayWorkoutSuggestion,
  summarizeWorkoutSuggestion,
} from '../../src/worker/suggestions/suggest';
import {
  PARITY_BODY_KG,
  PARITY_DATE,
  PARITY_LOG,
  PARITY_PROFILE,
  PARITY_RECENT,
  PARITY_RECENT_DATE,
  PARITY_RECENT_RESULT,
  PARITY_RESULT,
  PARITY_SWIM,
  PARITY_SWIM_RESULT,
  summary,
} from '../helpers/home-parity';
import { NEEDS } from '../../src/shared/home-gear';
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
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
    grantConsent(userId),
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
  )
    .bind(
      'u1',
      JSON.stringify(p.activities),
      JSON.stringify(p.equipment),
      JSON.stringify(week),
      p.onboarding_state,
      updatedAt,
    )
    .run();
}

const gen = (input: Record<string, unknown>, provider: AiProvider = failing) =>
  generateWorkoutSuggestion({ env, userId: 'u1', provider }, {
    date: MON,
    mode: 'auto',
    focus: 'auto',
    place: 'cualquiera',
    ...input,
  } as any);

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
  )
    .bind(MON, NOW)
    .run();
  const res = await gen({});
  expect(res.workout.kind).toBe('sport');
  expect(res.workout.sport!.rpe).toBeLessThanOrEqual(4);
  expect(res.workout.sport!.intensity).toBe('suave');
});

const kneePain = () =>
  env.DB.prepare(
    "INSERT INTO wellness (user_id,local_date,sleep_h,sleep_quality,fatigue,stress,soreness,hooper,pain_regions,updated_at) VALUES ('u1',?,8,2,2,2,2,8,?,?)",
  )
    .bind(MON, JSON.stringify([{ region: 'rodilla_der', level: 6 }]), NOW)
    .run();

it('carrera con dolor de rodilla → caminata suave', async () => {
  await saveTraining({ activities: ['carrera'], days: { 0: { activity: 'carrera', minutes: 60, coach: false } } });
  await kneePain();
  const res = await gen({});
  expect(res.constraints.codes).toContain('sin_impacto_pierna');
  expect(res.workout).toMatchObject({
    kind: 'walk',
    activity: 'caminata',
    walk: { pace: 'suave' },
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

it('gimnasio con historial 3×12 @ 14 kg RIR 3 en ex_press_inclinado → weight_kg 16 y progression_note', async () => {
  await saveTraining({ activities: ['gimnasio'], days: { 0: { activity: 'gimnasio', minutes: 60, coach: false } } });
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,activity,updated_at) VALUES ('w1','u1','2026-12-03','gym',45,'fuerza',?)",
  )
    .bind(NOW)
    .run();
  await env.DB.batch(
    [1, 2, 3].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w1','u1',?,'ex_press_inclinado',12,14,3,?)",
      ).bind(`gs${ord}`, ord, NOW),
    ),
  );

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
  expect(ex.weight_kg).toBe(16);
  expect(ex.reps).toBe(8); // vuelve al inicio del rango de 'mantener'
  expect(ex.progression_note).toContain('→ 16 kg');
  const fresh = res.workout.gym_exercises!.find((e) => e.exercise_id === 'ex_press_banca')!;
  expect(fresh.weight_kg).toBeNull();
  expect(fresh.progression_note).toBeNull();
});

it('sin perfil de entrenamiento ni respuesta de bienvenida se comporta como antes (mode auto → swim/gym/rest por chooseAutoKind)', async () => {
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
    output: JSON.stringify({
      workout: {
        kind: 'walk',
        title: 'Caminata',
        estimated_duration_min: 40,
        walk: { minutes: 40, distance_km: 3.3, pace: 'ligero' },
      },
    }),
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
  await saveTraining({
    activities: ['natacion', 'casa'],
    days: { 0: { activity: 'natacion', minutes: 45, coach: false } },
  });
  const first = await gen({ mode: 'swim' });
  expect(first.workout.kind).toBe('swim');

  const week = defaultTrainingProfile().week;
  week[0] = { activity: 'casa', minutes: 45, coach: false };
  await env.DB.prepare(
    "UPDATE training_profiles SET week = ?, updated_at = '2999-01-01T00:00:00.000Z' WHERE user_id = 'u1'",
  )
    .bind(JSON.stringify(week))
    .run();

  const regen = await getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);
  expect(regen.suggestion!.workout.kind).toBe('gym');
  expect(regen.suggestion!.workout.activity).toBe('casa');
  expect(regen.training_activities).toEqual(['natacion', 'casa']);
});

it('progresión determinista en gimnasio con máquinas (+5 kg) y poleas (+2.5 kg)', async () => {
  await saveTraining({ activities: ['gimnasio'], days: { 0: { activity: 'gimnasio', minutes: 60, coach: false } } });
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,activity,updated_at) VALUES ('w1','u1','2026-11-27','gym',45,'fuerza',?)",
  )
    .bind(NOW)
    .run();
  await env.DB.batch([
    ...[1, 2, 3].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w1','u1',?,'ex_prensa',12,80,3,?)",
      ).bind(`p${ord}`, ord, NOW),
    ),
    ...[4, 5, 6].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w1','u1',?,'ex_face_pull',12,20,3,?)",
      ).bind(`f${ord}`, ord, NOW),
    ),
    ...[7, 8, 9].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w1','u1',?,'ex_jalon_pecho',12,35,3,?)",
      ).bind(`j${ord}`, ord, NOW),
    ),
  ]);

  const res = await gen({});
  expect(res.source).toBe('deterministic');
  const ex = res.workout.gym_exercises!.find(
    (e) => e.exercise_id === 'ex_jalon_pecho' || e.exercise_id === 'ex_face_pull' || e.exercise_id === 'ex_prensa',
  );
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
  // Sin nada de tren superior en la semana: entra, pero suave.
  expect(res.workout.tomorrow_note).toMatch(/pecho y espalda van con pocas series/);
  const upper = (w: typeof res.workout) =>
    w.gym_exercises!.filter((e) => /press|lagartija|remo|jal[oó]n|dominada/i.test(e.name));
  expect(upper(res.workout).length).toBeGreaterThan(0);
  for (const e of upper(res.workout)) {
    expect(e.sets).toBeLessThanOrEqual(2);
    expect(e.rir).toBeGreaterThanOrEqual(3);
  }

  // Con ocho series ya hechas, descansan.
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,activity,updated_at) VALUES ('wu','u1','2026-12-04','gym',45,'fuerza',?)",
  )
    .bind(NOW)
    .run();
  await env.DB.batch(
    [1, 2, 3, 4, 5, 6, 7, 8].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'wu','u1',?,?,10,40,2,?)",
      ).bind(`u${ord}`, ord, ord > 4 ? 'ex_press_banca' : 'ex_remo_barra', NOW),
    ),
  );
  const full = await gen({});
  expect(upper(full.workout)).toEqual([]);
  expect(full.workout.tomorrow_note).toBe('Mañana nadas: hoy mejor piernas y core.');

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
      2: { activity: 'natacion', minutes: 60, coach: true }, // miércoles con entrenador
      4: { activity: 'natacion', minutes: 45, coach: false }, // viernes sin entrenador
    },
  });
  // Lunes 2026-11-30: 1000 m sin entrenador (RPE 4 <= 6); Miércoles 2026-12-02: 3000 m con entrenador (RPE 9)
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,distance_m,rpe,activity,updated_at) VALUES ('w_mon','u1','2026-11-30','swim',45,1000,4,'natacion',?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,distance_m,rpe,activity,updated_at) VALUES ('w_wed','u1','2026-12-02','swim',60,3000,9,'natacion',?)",
    ).bind(NOW),
  ]);

  const res = await gen({}); // lunes 2026-12-07
  expect(res.workout.kind).toBe('swim');
  // Escalado alrededor de 1000 * 1.05 (~1050 m), no cerca de 2000–3000 m del miércoles con entrenador.
  expect(res.workout.total_distance_m!).toBeLessThan(1800);
});

it('peso corporal al tope (25 reps en lagartijas) pasa a variante más difícil del catálogo', async () => {
  await saveTraining({ activities: ['casa'], days: { 0: { activity: 'casa', minutes: 45, coach: false } } });
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,activity,updated_at) VALUES ('w1','u1','2026-11-27','gym',35,'casa',?)",
  )
    .bind(NOW)
    .run();
  await env.DB.batch(
    [1, 2, 3].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'w1','u1',?,'ex_lagartijas',25,NULL,3,?)",
      ).bind(`lg${ord}`, ord, NOW),
    ),
  );

  const res = await gen({});
  const ids = res.workout.gym_exercises!.map((e) => e.exercise_id);
  expect(ids).toContain('fx_Push-Ups_With_Feet_Elevated');
  const upgraded = res.workout.gym_exercises!.find((e) => e.exercise_id === 'fx_Push-Ups_With_Feet_Elevated')!;
  expect(upgraded.reps).toBe(8);
  expect(upgraded.progression_note).toContain('pasamos a');
});

const natacionYFutbol = () =>
  saveTraining({
    activities: ['natacion', 'futbol'],
    days: {
      0: { activity: 'natacion', minutes: 60, coach: false },
      2: { activity: 'futbol', minutes: 90, coach: false },
    },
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
  const post = (body: unknown) =>
    SELF.fetch('https://x/api/suggestions/workout', {
      method: 'POST',
      headers: { cookie: 'sid=s_u1', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  expect((await post({ date: MON, mode: 'sport' })).status).toBe(400);
  expect((await post({ date: MON, mode: 'sport', activity: 'bici' })).status).toBe(400);
  expect((await post({ date: MON, mode: 'sport', activity: 'natacion' })).status).toBe(400);
  const ok = await post({ date: MON, mode: 'sport', activity: 'futbol' });
  expect(ok.status).toBe(201);
  expect(((await ok.json()) as any).workout.activity).toBe('futbol');
});

// ---- Sesión combinada ----
const GYM_DAY = { activity: 'gimnasio' as const, minutes: 45, coach: false };
const gymTraining = (combine?: 'cuerda' | 'sin_impacto') =>
  saveTraining({ activities: ['gimnasio'], days: { 0: combine ? { ...GYM_DAY, combine } : GYM_DAY } });
const ropeSession = (id: string, date: string, work: number, rounds = 8, rpe = 6) =>
  env.DB.batch([
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,rpe,activity,updated_at) VALUES (?,'u1',?,'gym',45,?,'fuerza',?)",
    ).bind(id, date, rpe, NOW),
    ...Array.from({ length: rounds }, (_, i) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,block,duration_s,updated_at) VALUES (?,?,'u1',?,'fx_Rope_Jumping','cardio',?,?)",
      ).bind(`${id}_${i}`, id, i + 1, work, NOW),
    ),
  ]);

it('gimnasio + cuerda: calentamiento de 5 min, pesas y 8 intervalos de 20/40', async () => {
  await gymTraining();
  const { workout: w } = await gen({ combine: 'cuerda' });
  expect(w.warmup_block!.duration_min).toBe(5);
  expect(w.gym_exercises!.length).toBeGreaterThanOrEqual(3);
  expect(w.cardio_block).toMatchObject({
    exercise_id: 'fx_Rope_Jumping',
    rounds: 8,
    work_s: 20,
    rest_s: 40,
    impact: true,
  });
  const day = await getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);
  expect(day.suggestion!.workout.cardio_block).toEqual(w.cardio_block);
});

it('dos sesiones completas de cuerda suben el intervalo, también sin perfil', async () => {
  await ropeSession('w1', '2026-12-01', 20);
  await ropeSession('w2', '2026-12-04', 20);
  expect((await gen({ mode: 'gym', combine: 'cuerda' })).workout.cardio_block).toMatchObject({
    work_s: 25,
    rest_s: 35,
  });
  await gymTraining();
  expect((await gen({ combine: 'cuerda' })).workout.cardio_block).toMatchObject({ work_s: 25, rest_s: 35 });
});

it('pantorrilla con dolor leve cambia la cuerda por algo sin impacto', async () => {
  await gymTraining();
  await env.DB.prepare(
    "INSERT INTO wellness (user_id, local_date, pain_regions, source, updated_at) VALUES ('u1', ?, ?, 'manual', ?)",
  )
    .bind(MON, JSON.stringify([{ region: 'pantorrilla_izq', level: 1 }]), NOW)
    .run();
  const c = (await gen({ combine: 'cuerda' })).workout.cardio_block!;
  expect(c).toMatchObject({ exercise_id: 'fx_Bicycling_Stationary', impact: false, substitution: 'dolor_pierna' });
});

it('el nivel se mide contra las rondas recetadas, no contra lo que duró el entreno', async () => {
  await gymTraining();
  for (const [id, date] of [
    ['w1', '2026-12-01'],
    ['w2', '2026-12-04'],
  ])
    await ropeSession(id, date, 20);
  await env.DB.batch([
    env.DB.prepare("UPDATE workouts SET duration_min=62 WHERE user_id='u1'"),
    env.DB.prepare("UPDATE gym_sets SET rounds=8 WHERE user_id='u1'"),
  ]);
  expect((await gen({ combine: 'cuerda' })).workout.cardio_block).toMatchObject({ work_s: 25 });
});

it('con dolor leve de pierna no hay saltos entre las pesas, los proponga la IA o la plantilla', async () => {
  await gymTraining();
  await env.DB.prepare(
    "INSERT INTO wellness (user_id, local_date, pain_regions, source, updated_at) VALUES ('u1', ?, ?, 'manual', ?)",
  )
    .bind(MON, JSON.stringify([{ region: 'tobillo_izq', level: 2 }]), NOW)
    .run();
  let prompt = '';
  const ai: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete(req: any) {
      prompt = String(req.user);
      return {
        text: JSON.stringify({
          template_id: 'gym_pierna',
          title: 'IA',
          target_rpe: 6,
          rationale_es: 'x',
          exercises: ['fx_Star_Jump', 'fx_Split_Jump', 'ex_lagartijas', 'ex_plancha'].map((exercise_id) => ({
            exercise_id,
            sets: 3,
            reps: 10,
            rir: 2,
            rest_s: 60,
            notes: null,
          })),
        }),
        inputTokens: 1,
        outputTokens: 1,
      };
    },
  };
  const res = await gen({ combine: 'cuerda' }, ai);
  expect(prompt).not.toMatch(/Jump|salto_cajon|burpees|Skipping|Sprints|Lateral_Bound/);
  expect(res.workout.gym_exercises!.map((e) => e.exercise_id).join()).not.toMatch(
    /Jump|salto|burpees|Skipping|Sprints|Bound/,
  );
  expect(res.workout.gym_exercises!.length).toBeGreaterThanOrEqual(3);
});

it('dolor de pierna anotado después quita la cuerda de la rutina ya aceptada', async () => {
  const accepted = 1;
  await gymTraining('cuerda');
  const before = await gen({ duration_min: 60 });
  expect(before.workout.cardio_block?.exercise_id).toBe('fx_Rope_Jumping');
  const jump = { ...before.workout.gym_exercises![0], exercise_id: 'fx_Star_Jump', name: 'Salto de estrella' };
  await env.DB.prepare('UPDATE suggestions SET accepted=?, output=? WHERE id=?')
    .bind(
      accepted,
      JSON.stringify({
        source: 'ai',
        ai_run_id: null,
        workout: { ...before.workout, gym_exercises: [jump, ...before.workout.gym_exercises!] },
      }),
      before.id,
    )
    .run();
  await env.DB.prepare(
    "INSERT INTO wellness (user_id, local_date, pain_regions, source, updated_at) VALUES ('u1', ?, ?, 'manual', ?)",
  )
    .bind(MON, JSON.stringify([{ region: 'tobillo_izq', level: 2 }]), NOW)
    .run();
  const get = () => getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);
  const s = (await get()).suggestion!;
  expect(s).toMatchObject({ id: before.id, accepted, duration_min: 60 });
  expect(s.workout.cardio_block).toMatchObject({
    exercise_id: 'fx_Bicycling_Stationary',
    impact: false,
    rounds: 10,
    substitution: 'dolor_pierna',
  });
  // El salto se cambia por otro ejercicio; el resto queda igual.
  const ids = s.workout.gym_exercises!.map((e) => e.exercise_id);
  expect(ids.slice(1)).toEqual(before.workout.gym_exercises!.map((e) => e.exercise_id));
  expect(new Set(ids).size).toBe(ids.length);
  expect(s.workout.gym_exercises![0]).toMatchObject({ sets: jump.sets, weight_kg: null });
  expect(s.workout.gym_exercises![0].name).not.toMatch(/salto/i);
  expect(s.workout.warmup_block!.exercises.map((e) => e.exercise_id)).not.toContain('fx_Inchworm');
  const stored = await env.DB.prepare('SELECT output FROM suggestions WHERE id=?')
    .bind(before.id)
    .first<{ output: string }>();
  expect(stored!.output).not.toContain('fx_Rope_Jumping');
  expect((await get()).suggestion!.workout).toEqual(s.workout);
});

it('al cambiar saltos cuida pierna y hombro, conserva el número de ejercicios y respeta el esfuerzo máximo', async () => {
  await saveTraining({
    activities: ['gimnasio', 'natacion'],
    days: { 0: { ...GYM_DAY, combine: 'cuerda' }, 1: { activity: 'natacion', minutes: 60, coach: false } },
  });
  const before = await gen({});
  const jump = (exercise_id: string, name: string) => ({ ...before.workout.gym_exercises![0], exercise_id, name });
  const only = [
    jump('ex_burpees', 'Burpees'),
    jump('fx_Star_Jump', 'Salto de estrella'),
    jump('fx_Split_Jump', 'Zancada con salto'),
  ];
  await env.DB.prepare('UPDATE suggestions SET output=? WHERE id=?')
    .bind(
      JSON.stringify({
        source: 'ai',
        ai_run_id: null,
        workout: { ...before.workout, target_rpe: 10, gym_exercises: only },
      }),
      before.id,
    )
    .run();
  await env.DB.prepare('UPDATE suggestions SET accepted = 1').run();
  await env.DB.prepare(
    "INSERT INTO wellness (user_id, local_date, pain_regions, source, updated_at) VALUES ('u1', ?, ?, 'manual', ?)",
  )
    .bind(MON, JSON.stringify([{ region: 'rodilla_izq', level: 6 }]), NOW)
    .run();
  const res = await getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);
  const w = res.suggestion!.workout;
  expect(w.gym_exercises).toHaveLength(3);
  const rows = (
    await env.DB.prepare(
      `SELECT id, name, muscle_groups FROM exercises WHERE id IN (${w.gym_exercises!.map(() => '?').join()})`,
    )
      .bind(...w.gym_exercises!.map((e) => e.exercise_id))
      .all<{ id: string; name: string; muscle_groups: string }>()
  ).results;
  for (const r of rows) {
    expect(r.id).not.toBe('fx_Mountain_Climbers');
    expect(r.name).not.toMatch(/salto|burpee/i);
    expect(r.muscle_groups).not.toMatch(/pecho|hombro/);
  }
  expect(w.target_rpe).toBeLessThanOrEqual(res.constraints.rpe_max);
});

it('si el entreno ya se hizo, el registro de lo sugerido no se reescribe', async () => {
  await gymTraining('cuerda');
  const before = await gen({});
  await ropeSession('hecho', MON, 20);
  await env.DB.prepare(
    "INSERT INTO wellness (user_id, local_date, pain_regions, source, updated_at) VALUES ('u1', ?, ?, 'manual', ?)",
  )
    .bind(MON, JSON.stringify([{ region: 'pantorrilla_izq', level: 3 }]), NOW)
    .run();
  const s = (await getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON)).suggestion!;
  expect(s.workout.cardio_block?.impact).toBe(false);
  const stored = await env.DB.prepare('SELECT output FROM suggestions WHERE id=?')
    .bind(before.id)
    .first<{ output: string }>();
  expect(stored!.output).toContain('fx_Rope_Jumping');
});

it('la rutina guardada dice qué combinación pidió la persona, si pidió alguna', async () => {
  await gymTraining('cuerda');
  const get = async () => (await getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON)).suggestion!;
  await gen({});
  expect(await get()).not.toHaveProperty('combine_requested');
  await gen({ combine: 'ninguno' });
  expect((await get()).combine_requested).toBe('ninguno');
});

it('el plan del día aplica su combinación y «ninguno» la apaga', async () => {
  await gymTraining('cuerda');
  const planned = await gen({});
  expect(planned.today_plan).toEqual({ ...GYM_DAY, combine: 'cuerda' });
  expect(planned.workout.cardio_block?.exercise_id).toBe('fx_Rope_Jumping');
  const off = (await gen({ combine: 'ninguno' })).workout;
  expect(off.cardio_block).toBeUndefined();
  expect(off.warmup_block).toBeDefined();
});

it('la IA no puede meter cardio entre las pesas ni lo ve en su lista', async () => {
  await gymTraining();
  let prompt = '';
  const ai: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete(req: any) {
      prompt = String(req.user);
      return {
        text: JSON.stringify({
          template_id: 'gym_empuje_tren_sup',
          title: 'IA',
          target_rpe: 6,
          rationale_es: 'x',
          exercises: ['fx_Rope_Jumping', 'ex_lagartijas', 'ex_plancha'].map((exercise_id) => ({
            exercise_id,
            sets: 3,
            reps: 10,
            rir: 2,
            rest_s: 60,
            notes: null,
          })),
        }),
        inputTokens: 1,
        outputTokens: 1,
      };
    },
  };
  const res = await gen({ combine: 'cuerda' }, ai);
  const allowed = (JSON.parse(prompt) as { allowed_exercises: { id: string; muscle_groups: string[] }[] })
    .allowed_exercises;
  expect(allowed.length).toBeGreaterThan(0);
  expect(allowed.some((e) => e.muscle_groups.includes('cardio'))).toBe(false);
  expect(res.source).toBe('deterministic');
  expect(res.workout.gym_exercises!.some((e) => e.exercise_id === 'fx_Rope_Jumping')).toBe(false);
});

it('una variante por estancamiento nunca es cardio', async () => {
  await gymTraining();
  await stuckAt('s', ['2026-11-20', '2026-11-25', '2026-11-29', '2026-12-03'], 'ex_prensa', 80);
  const ai: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete() {
      return {
        text: JSON.stringify({
          template_id: 'gym_pierna',
          title: 'Pierna',
          target_rpe: 6,
          rationale_es: 'x',
          exercises: ['ex_prensa', 'ex_lagartijas', 'ex_plancha'].map((exercise_id) => ({
            exercise_id,
            sets: 3,
            reps: 10,
            rir: 2,
            rest_s: 60,
            notes: null,
          })),
        }),
        inputTokens: 1,
        outputTokens: 1,
      };
    },
  };
  const res = await gen({}, ai);
  expect(res.source).toBe('ai');
  const cardio = [
    'fx_Elliptical_Trainer',
    'fx_Bicycling_Stationary',
    'fx_Rowing_Stationary',
    'fx_Stairmaster',
    'fx_Running_Treadmill',
    'fx_Walking_Treadmill',
  ];
  expect(res.workout.gym_exercises!.filter((e) => cardio.includes(e.exercise_id))).toEqual([]);
  // Primero menos peso en el mismo ejercicio, no otro.
  expect(res.workout.gym_exercises!.find((e) => e.exercise_id === 'ex_prensa')).toMatchObject({ weight_kg: 70 });
});

it('el resumen nombra el cardio y la ruta rechaza combinaciones desconocidas', async () => {
  await gymTraining();
  const { workout } = await gen({ combine: 'cuerda' });
  const sum = (w: object) =>
    summarizeWorkoutSuggestion({ id: 'x', accepted: null, output: JSON.stringify({ workout: w }) })!.summary;
  expect(sum(workout)).toMatch(/\+ cuerda$/);
  expect(sum({ ...workout, cardio_block: { ...workout.cardio_block, impact: false } })).toMatch(/\+ cardio$/);
  const res = await SELF.fetch('https://x/api/suggestions/workout', {
    method: 'POST',
    headers: { cookie: 'sid=s_u1', 'content-type': 'application/json' },
    body: JSON.stringify({ date: MON, combine: 'patines' }),
  });
  expect(res.status).toBe(400);
});

// ---- Plan multi-semana ----
const savePlan = (start: string, weeks: number, extra: { id?: string; program?: string } = {}) =>
  env.DB.prepare(
    "INSERT INTO plans (id,user_id,name,start_date,weeks,days_per_week,status,program,updated_at) VALUES (?,'u1','Mi plan',?,?,3,'activo',?,?)",
  )
    .bind(extra.id ?? 'p1', start, weeks, extra.program ?? null, NOW)
    .run();

it('semana de descarga: menos series y esfuerzo, sin quitar la cuerda ni decir que vienes cansado', async () => {
  await gymTraining();
  const before = await gen({ combine: 'cuerda' });
  await savePlan('2026-11-30', 2); // el 7 es la semana 2 de 2
  const after = await gen({ combine: 'cuerda' });
  const sets = (r: typeof before) => r.workout.gym_exercises!.reduce((a, e) => a + e.sets, 0);
  expect(sets(after)).toBeLessThan(sets(before));
  expect(after.workout.target_rpe).toBeLessThanOrEqual(6);
  expect(after.workout.cardio_block).toMatchObject({ exercise_id: 'fx_Rope_Jumping', impact: true });
  expect(after.constraints).toEqual(before.constraints);
  expect(after.plan_dose!.label).toContain('semana 2 de 2: descarga');
});

it('un plan nuevo rehace la sugerencia guardada, salvo que ya se haya aceptado; un programa no la toca', async () => {
  await gymTraining();
  const first = await gen({});
  const today = () => getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);
  await savePlan(MON, 9, { id: 'prog', program: 'cero_a_5k' });
  expect((await today()).suggestion!.id).toBe(first.id);
  await env.DB.prepare("UPDATE plans SET status='archivado'").run();
  await savePlan(MON, 4);
  const second = (await today()).suggestion!.id;
  expect(second).not.toBe(first.id);
  expect((await today()).suggestion!.id).toBe(second);
  await env.DB.batch([
    env.DB.prepare('UPDATE suggestions SET accepted=1'),
    env.DB.prepare("UPDATE plans SET status='archivado'"),
  ]);
  expect((await today()).suggestion!.id).toBe(second);
});

// ─── Peso inicial estimado ───
const bodyWeight = (kg: number) =>
  env.DB.batch([
    env.DB.prepare(
      "INSERT INTO profiles (user_id, sex, goal, updated_at) VALUES ('u1','M','mantener',?) ON CONFLICT(user_id) DO UPDATE SET sex=excluded.sex, goal=excluded.goal, updated_at=excluded.updated_at",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('b1','u1','2026-12-01',?,?)",
    ).bind(kg, NOW),
  ]);
const sessionOf = (id: string, date: string, exercise: string, kg: number, reps = 10, deleted: string | null = null) =>
  env.DB.batch([
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,updated_at,deleted_at) VALUES (?,'u1',?,'gym',45,?,?)",
    ).bind(id, date, NOW, deleted),
    ...[1, 2, 3].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,workout_id,user_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,?,'u1',?,?,?,?,2,?)",
      ).bind(`${id}_${ord}`, id, ord, exercise, reps, kg, NOW),
    ),
  ]);
/** Cuatro sesiones incompletas con el mismo peso; `repsOf` va por serie. */
const stuckAt = async (id: string, dates: string[], exercise: string, kg: number) => {
  for (const [i, d] of dates.entries()) {
    await sessionOf(`${id}${i}`, d, exercise, kg);
    await env.DB.prepare('UPDATE gym_sets SET reps = 11 - 2 * ord, rir = 1 WHERE workout_id = ?')
      .bind(`${id}${i}`)
      .run();
  }
};
const pressAi = (notes: string | null = null): AiProvider => ({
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
          { exercise_id: 'ex_press_banca', sets: 4, reps: 10, rir: 2, rest_s: 75, notes },
          { exercise_id: 'ex_press_inclinado', sets: 3, reps: 12, rir: 2, rest_s: 60, notes: null },
          { exercise_id: 'ex_plancha', sets: 3, reps: 35, rir: 2, rest_s: 45, notes: null },
        ],
      }),
      inputTokens: 1,
      outputTokens: 1,
    };
  },
});
const exOf = (w: { gym_exercises?: { exercise_id: string }[] }, id: string) =>
  w.gym_exercises!.find((e) => e.exercise_id === id) as any;
const latest = () => getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);

it('ejercicio sin registro: peso estimado aparte, con perfil de entrenamiento', async () => {
  await gymTraining();
  await bodyWeight(80);
  const w = (await gen({}, pressAi())).workout;
  expect(exOf(w, 'ex_press_banca')).toMatchObject({ weight_kg: null, progression_note: null });
  expect(exOf(w, 'ex_press_banca').est_weight_kg).toBeGreaterThanOrEqual(20);
  expect(exOf(w, 'ex_plancha')).not.toHaveProperty('est_weight_kg');
});

it('sin perfil de entrenamiento también estima, y sin peso corporal no inventa', async () => {
  const none = (await gen({ mode: 'gym', duration_min: 45, place: 'mancuernas' })).workout;
  expect(none.gym_exercises!.some((e) => e.est_weight_kg != null)).toBe(false);
  await bodyWeight(80);
  const w = (await gen({ mode: 'gym', duration_min: 45, place: 'mancuernas' })).workout;
  expect(w.gym_exercises!.some((e) => (e.est_weight_kg ?? 0) > 0)).toBe(true);
});

it('usa el registro más reciente del mismo ejercicio aunque pasen 56 días, e ignora los borrados', async () => {
  await gymTraining();
  await sessionOf('old', '2026-06-01', 'ex_press_banca', 80);
  await sessionOf('newer', '2026-08-01', 'ex_press_banca', 40);
  await sessionOf('gone', '2026-09-01', 'ex_press_banca', 100, 10, NOW);
  const ex = exOf((await gen({}, pressAi())).workout, 'ex_press_banca');
  expect(ex.weight_kg).toBeNull();
  expect(ex.est_weight_kg).toBeGreaterThanOrEqual(30);
  expect(ex.est_weight_kg).toBeLessThan(40);
});

it('una sugerencia ya guardada recibe la estimación al abrirla, sin reescribirse, y baja con dolor', async () => {
  await gymTraining();
  const made = await gen({}, pressAi());
  await bodyWeight(80);
  await env.DB.prepare('UPDATE suggestions SET accepted = 1').run();
  const output = async () =>
    (await env.DB.prepare('SELECT output FROM suggestions WHERE id=?').bind(made.id).first<{ output: string }>())!
      .output;
  const before = await output();
  const calm = exOf((await latest()).suggestion!.workout, 'ex_press_inclinado').est_weight_kg;
  expect(calm).toBeGreaterThan(0);
  expect(await output()).toBe(before);
  await env.DB.prepare(
    "INSERT INTO wellness (user_id, local_date, sleep_h, pain_regions, source, updated_at) VALUES ('u1', ?, 4, ?, 'manual', ?)",
  )
    .bind(MON, JSON.stringify([{ region: 'muneca_izq', level: 2 }]), NOW)
    .run();
  expect(exOf((await latest()).suggestion!.workout, 'ex_press_inclinado').est_weight_kg).toBeLessThan(calm);
});

it('una nota de la IA con kilos se descarta; las demás se quedan', async () => {
  await gymTraining();
  for (const note of ['Usa 20 kg', 'Usa 20 kgs', 'Usa 20 kilogramos', 'Empieza con 45 lb'])
    expect(exOf((await gen({}, pressAi(note))).workout, 'ex_press_banca').notes).toBeUndefined();
  expect(exOf((await gen({}, pressAi('Baja en 3 segundos'))).workout, 'ex_press_banca').notes).toBe(
    'Baja en 3 segundos',
  );
});

it('la variante por estancamiento también lleva peso estimado', async () => {
  await gymTraining();
  await bodyWeight(80);
  await stuckAt('a', ['2026-11-01', '2026-11-04', '2026-11-07', '2026-11-10'], 'ex_press_inclinado', 16);
  await stuckAt('b', ['2026-11-20', '2026-11-24', '2026-11-28', '2026-12-02'], 'ex_press_inclinado', 14);
  const ex = (await gen({}, pressAi())).workout.gym_exercises!.find((e) =>
    e.progression_note?.includes('sin avanzar'),
  )!;
  expect(ex.weight_kg).toBeNull();
  expect(ex.est_weight_kg).toBeGreaterThan(0);
});

// ---- Sin semana configurada, manda lo que la persona dijo en la bienvenida ----
const answer = (movement: string | null, goal = 'ganar') =>
  env.DB.prepare(
    "INSERT INTO profiles (user_id,sex,birth_date,height_cm,goal,protein_g_per_kg,movement_profile,updated_at) VALUES ('u1','M','1991-03-15',178,?,1.8,?,?) ON CONFLICT(user_id) DO UPDATE SET sex=excluded.sex, birth_date=excluded.birth_date, height_cm=excluded.height_cm, goal=excluded.goal, protein_g_per_kg=excluded.protein_g_per_kg, movement_profile=excluded.movement_profile, updated_at=excluded.updated_at",
  )
    .bind(goal, movement, NOW)
    .run();
const past = (id: string, date: string, kind: string) =>
  env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,rpe,source,updated_at,synced_at) VALUES (?,'u1',?,?,45,5,'manual',?,?)",
  )
    .bind(id, date, kind, NOW, NOW)
    .run();
const today = () => getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing }, MON);

it('«Voy al gimnasio» y «Ganar músculo» dan pesas de verdad, no alberca ni un preventivo', async () => {
  await answer('gym');
  const res = await gen({ duration_min: 45 });
  expect(res.workout.kind).toBe('gym');
  expect(res.workout.template_id).not.toBe('gym_hombro_core');
  expect(res.workout.gym_exercises!.length).toBeGreaterThanOrEqual(3);
});

it('«Me muevo poco» da caminata y «deporte» sigue igual', async () => {
  await answer('sedentario', 'perder');
  expect((await gen({ duration_min: 45 })).workout.kind).toBe('walk');
  await env.DB.prepare("UPDATE profiles SET movement_profile = 'deporte'").run();
  expect((await gen({ duration_min: 45 })).workout.kind).toBe('swim');
});

it('quien va al gimnasio pero nada conserva su natación, y puede pedirla siempre', async () => {
  await answer('gym');
  expect((await gen({ mode: 'swim', duration_min: 45 })).workout.kind).toBe('swim');
  await past('w1', '2026-12-01', 'swim');
  expect((await gen({ duration_min: 45 })).workout.kind).toBe('swim');
});

it('una natación automática ya guardada se rehace una vez; aceptada o pedida a mano, no', async () => {
  const old = await gen({ duration_min: 45 });
  expect(old.workout.kind).toBe('swim');
  await answer('gym');
  const fixed = await today();
  expect(fixed.suggestion!.workout.kind).toBe('gym');
  expect((await today()).suggestion!.id).toBe(fixed.suggestion!.id);

  const asked = await gen({ mode: 'swim', duration_min: 45 });
  expect((await today()).suggestion!.id).toBe(asked.id);
  await env.DB.prepare('DELETE FROM suggestions').run();
  await env.DB.prepare('DELETE FROM profiles').run();
  const accepted = await gen({ duration_min: 45 });
  await env.DB.prepare('UPDATE suggestions SET accepted = 1').run();
  await answer('gym');
  expect((await today()).suggestion!.id).toBe(accepted.id);
});

it('sin semana, la caminata avanza con lo caminado', async () => {
  await answer('sedentario', 'ganar');
  const first = (await gen({ duration_min: 60 })).workout.walk!.minutes;
  await env.DB.batch(
    ['2026-12-02', '2026-12-04', '2026-12-05'].map((d, i) =>
      env.DB.prepare(
        "INSERT INTO workouts (id,user_id,local_date,kind,activity,duration_min,rpe,source,updated_at,synced_at) VALUES (?,'u1',?,'other','caminata',40,3,'manual',?,?)",
      ).bind(`c${i}`, d, NOW, NOW),
    ),
  );
  expect((await gen({ duration_min: 60 })).workout.walk!.minutes).toBeGreaterThan(Math.max(first, 39));
});

it('sin semana, lo registrado avanza y lo demás queda como venía', async () => {
  await answer('gym', 'mantener');
  const before = (await gen({ mode: 'gym', duration_min: 45 }, pressAi())).workout;
  await sessionOf('p1', '2026-12-04', 'ex_press_banca', 40, 12);
  const after = (await gen({ mode: 'gym', duration_min: 45 }, pressAi())).workout;
  expect(exOf(after, 'ex_press_banca')).toMatchObject({ weight_kg: 42.5, reps: 8 });
  const dosis = ({ sets, reps, rir, rest_s }: any) => ({ sets, reps, rir, rest_s });
  expect(dosis(exOf(after, 'ex_press_inclinado'))).toEqual(dosis(exOf(before, 'ex_press_inclinado')));
});

it('sin semana y nadando, las pesas registradas no cambian la alberca', async () => {
  await past('w1', '2026-12-01', 'swim');
  const calm = (await gen({ mode: 'swim', duration_min: 45 })).workout.swim_blocks;
  await sessionOf('p1', '2026-12-03', 'ex_press_banca', 40, 12);
  expect((await gen({ mode: 'swim', duration_min: 45 })).workout.swim_blocks).toEqual(calm);
});

// ---- La rutina respeta lo que se anota después de armarla ----
const checkin = (over: { sleep_h?: number; hooper?: number; pain?: [string, number][] } = {}, date = MON) =>
  env.DB.prepare(
    `INSERT INTO wellness (user_id, local_date, sleep_h, hooper, pain_regions, source, updated_at) VALUES ('u1', ?, ?, ?, ?, 'manual', ?)
   ON CONFLICT (user_id, local_date) DO UPDATE SET sleep_h = excluded.sleep_h, hooper = excluded.hooper, pain_regions = excluded.pain_regions`,
  )
    .bind(
      date,
      over.sleep_h ?? 7.5,
      over.hooper ?? 10,
      JSON.stringify((over.pain ?? []).map(([region, level]) => ({ region, level }))),
      NOW,
    )
    .run();
const count = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM suggestions').first<{ n: number }>())!.n;
const counting = () => {
  const base = pressAi();
  const p = {
    ...base,
    calls: 0,
    async complete(...a: Parameters<AiProvider['complete']>) {
      p.calls++;
      return base.complete(...a);
    },
  };
  return p;
};
const open = (provider: AiProvider = failing, date = MON, now = MON) =>
  getTodayWorkoutSuggestion({ env, userId: 'u1', provider, today: now }, date);
const HOMBRO: [string, number][] = [['hombro_der', 6]];

it('dolor anotado después: la rutina sin aceptar se rehace una sola vez y ya sin lo que duele', async () => {
  await gymTraining();
  const ai = counting();
  const before = await gen({ duration_min: 60, combine: 'ninguno' }, ai);
  expect(exOf(before.workout, 'ex_press_banca')).toBeTruthy();
  await checkin({ pain: HOMBRO });
  const first = (await open(ai)).suggestion!;
  expect(first.id).not.toBe(before.id);
  expect(first).toMatchObject({ duration_min: 60, combine_requested: 'ninguno', accepted: null });
  expect(first.workout.gym_exercises!.map((e) => e.exercise_id).join()).not.toMatch(/press_banca|press_inclinado/);
  expect(first).not.toHaveProperty('state_change');
  const calls = ai.calls;
  expect((await open(ai)).suggestion!.id).toBe(first.id);
  expect(ai.calls).toBe(calls);
  expect(await count()).toBe(2);
});

it('un check-in normal no rehace la rutina ni llama a la IA', async () => {
  await gymTraining();
  const ai = counting();
  const before = await gen({}, ai);
  const calls = ai.calls;
  await checkin();
  expect((await open(ai)).suggestion!.id).toBe(before.id);
  expect(ai.calls).toBe(calls);
});

it('la rutina aceptada no se cambia sola: avisa y señala lo que hoy no conviene', async () => {
  await gymTraining();
  const before = await gen({}, pressAi());
  await env.DB.prepare('UPDATE suggestions SET accepted = 1').run();
  expect((await open()).suggestion!).not.toHaveProperty('state_change');
  await checkin({ pain: HOMBRO });
  const s = (await open()).suggestion!;
  expect(s.id).toBe(before.id);
  expect(exOf(s.workout, 'ex_press_banca')).toBeTruthy();
  expect(s.state_change!.exercise_ids).toEqual(expect.arrayContaining(['ex_press_banca', 'ex_press_inclinado']));
  await checkin({ sleep_h: 4, hooper: 24 });
  expect((await open()).suggestion!.state_change).toEqual({ exercise_ids: [], swim_blocks: [] });
});

it('con el entreno ya hecho, o en un día pasado, no se rehace ni se avisa', async () => {
  await gymTraining();
  const before = await gen({}, pressAi());
  await checkin({ pain: HOMBRO });
  expect((await open(failing, MON, '2026-12-08')).suggestion!.id).toBe(before.id);
  await sessionOf('hecho', MON, 'ex_press_banca', 40);
  const s = (await open()).suggestion!;
  expect(s.id).toBe(before.id);
  expect(s).not.toHaveProperty('state_change');
});

it('lo que se abrió para un día futuro se rehace cuando llega ese check-in', async () => {
  await gymTraining();
  const FUT = '2026-12-14'; // lunes siguiente
  const before = await gen({ date: FUT }, pressAi());
  await checkin({ pain: HOMBRO }, FUT);
  expect((await open(failing, FUT, FUT)).suggestion!.id).not.toBe(before.id);
});

it('al rehacer se conserva el tipo de entreno que la persona pidió', async () => {
  await natacionYFutbol();
  await gen({ mode: 'sport', activity: 'futbol', duration_min: 60 });
  await checkin({ pain: [['hombro_der', 3]] });
  const s = (await open()).suggestion!;
  expect(s.workout.sport?.activity).toBe('futbol');
  expect(s).toMatchObject({ requested: { mode: 'sport', activity: 'futbol' } });
});

it('los datos del reloj que van y vienen no rehacen la rutina una y otra vez', async () => {
  await gymTraining();
  const ai = counting();
  await gen({}, ai);
  const hrv = (d: string, ms: number) =>
    env.DB.prepare(
      `INSERT INTO wellness (user_id, local_date, sleep_h, hrv_ms, source, updated_at) VALUES ('u1', ?, 7.5, ?, 'reloj', ?)
     ON CONFLICT (user_id, local_date) DO UPDATE SET hrv_ms = excluded.hrv_ms`,
    )
      .bind(d, ms, NOW)
      .run();
  for (let i = 1; i <= 25; i++)
    await hrv(`2026-${i <= 6 ? '12' : '11'}-${String(i <= 6 ? 7 - i : 37 - i).padStart(2, '0')}`, 60 + (i % 5));
  const start = ai.calls;
  for (const ms of [30, 62, 30, 62, 30, 62]) {
    await hrv(MON, ms);
    await open(ai);
  }
  expect(ai.calls - start).toBeLessThanOrEqual(1);
});

it('una caminata suelta no da por hecho el fútbol aceptado', async () => {
  await natacionYFutbol();
  await gen({ mode: 'sport', activity: 'futbol', duration_min: 60 });
  await env.DB.prepare('UPDATE suggestions SET accepted = 1').run();
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,activity,duration_min,updated_at) VALUES ('c1','u1',?,'other','caminata',20,?)",
  )
    .bind(MON, NOW)
    .run();
  await checkin({ sleep_h: 4, hooper: 24, pain: [['rodilla_der', 8]] });
  expect((await open()).suggestion!).toHaveProperty('state_change');
});

it('al rehacer por el estado no vuelve la rutina que la persona descartó', async () => {
  await gymTraining();
  const a = await gen({});
  const b = await gen({ exclude_template_id: a.workout.template_id });
  expect(b.workout.template_id).not.toBe(a.workout.template_id);
  await checkin({ pain: [['tobillo_izq', 2]] });
  const s = (await open()).suggestion!;
  expect(s.id).not.toBe(b.id);
  expect(s.workout.template_id).not.toBe(a.workout.template_id);
});

it('la aceptada también avisa si los límites se endurecen por la carga de días previos', async () => {
  await gymTraining();
  await gen({}, pressAi());
  await env.DB.prepare('UPDATE suggestions SET accepted = 1').run();
  for (const d of ['2026-12-04', '2026-12-05', '2026-12-06'])
    await env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,kind,activity,duration_min,rpe,updated_at) VALUES (?,'u1',?,'other','carrera',100,9,?)",
    )
      .bind(`d${d}`, d, NOW)
      .run();
  const r = await open();
  expect(r.constraints.rpe_max).toBeLessThan(9);
  expect(r.suggestion!).toHaveProperty('state_change');
});

it('la rutina que se abrió días antes se rehace una vez al llegar su día, con lo entrenado entre medio', async () => {
  await gymTraining();
  await sessionOf('p0', '2026-12-01', 'ex_press_banca', 40, 11);
  const early = await gen({}, pressAi());
  expect(exOf(early.workout, 'ex_press_banca').reps).toBe(12);
  await env.DB.prepare("UPDATE suggestions SET created_at = '2026-12-02T18:00:00.000Z'").run();
  await sessionOf('p1', '2026-12-04', 'ex_press_banca', 40, 12);
  expect((await open(pressAi(), MON, '2026-12-05')).suggestion!.id).toBe(early.id);
  const s = (await open(pressAi())).suggestion!;
  expect(s.id).not.toBe(early.id);
  expect(exOf(s.workout, 'ex_press_banca').weight_kg).toBe(42.5);
  expect((await open(pressAi())).suggestion!.id).toBe(s.id);
});

it('corregir o quitar un entreno anterior rehace la rutina sin aceptar, una sola vez; la aceptada no', async () => {
  await gymTraining();
  await sessionOf('p0', '2026-12-03', 'ex_press_banca', 400, 12);
  await env.DB.prepare("UPDATE gym_sets SET synced_at = '2026-12-03T12:00:00.000Z'").run();
  const wrong = await gen({}, pressAi());
  expect(exOf(wrong.workout, 'ex_press_banca').weight_kg).toBeGreaterThan(400);
  await env.DB.prepare("UPDATE suggestions SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 minute')").run();
  await env.DB.prepare(
    "UPDATE gym_sets SET weight_kg = 40, synced_at = strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 seconds')",
  ).run();
  const s = (await open(pressAi())).suggestion!;
  expect(s.id).not.toBe(wrong.id);
  expect(exOf(s.workout, 'ex_press_banca').weight_kg).toBe(42.5);
  expect((await open(pressAi())).suggestion!.id).toBe(s.id);
  await env.DB.prepare('UPDATE suggestions SET accepted = 1').run();
  await env.DB.prepare("UPDATE workouts SET deleted_at = 'x', synced_at = '2999-01-01T00:00:00.000Z'").run();
  expect((await open(pressAi())).suggestion!.id).toBe(s.id);
});

/* ── Equipo de casa ── */
const noWeights = { fixed: [], adjustable: null };
const HOME = {
  bench: 'no' as const,
  extras: [],
  dumbbells: {
    fixed: [
      { kg: 5, count: 2 as const },
      { kg: 8, count: 2 as const },
    ],
    adjustable: null,
  },
  kettlebells: noWeights,
};
const homeDay = { 0: { activity: 'casa' as const, minutes: 45, coach: false } };
const saveHome = (over: object = {}, days: Record<number, DayPlanEntry> = homeDay) =>
  saveTraining({
    activities: ['casa', 'gimnasio'],
    equipment: { natacion: [], gimnasio: ['mancuernas', 'barra'], casa: ['mancuernas'], casa_detalle: HOME, ...over },
    days,
  });
const weigh = () =>
  env.DB.prepare(
    "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,source,updated_at) VALUES ('b1','u1','2026-12-01',80,'manual',?)",
  )
    .bind(NOW)
    .run();
const weightsOf = (w: any): number[] =>
  w.gym_exercises
    .filter((e: any) => e.place === 'mancuernas')
    .map((e: any) => e.weight_kg ?? e.est_weight_kg)
    .filter((kg: any) => kg != null);

it('en casa solo salen ejercicios y pesos que hay', async () => {
  await saveHome();
  await weigh();
  for (const focus of ['auto', 'fuerza', 'tecnica']) {
    const w = (await gen({ focus })).workout;
    expect(w.activity).toBe('casa');
    expect(w.gym_exercises!.length).toBeGreaterThanOrEqual(3);
    expect(w.gym_exercises!.filter((e) => NEEDS[e.exercise_id]).map((e) => e.exercise_id)).toEqual([]);
    for (const kg of weightsOf(w)) expect([5, 8]).toContain(kg);
  }
});

const aiWith = (ids: string[], seen: { user?: string } = {}): AiProvider =>
  ({
    name: 'fake',
    model: 'm',
    async complete(req: any) {
      seen.user = typeof req.user === 'string' ? req.user : JSON.stringify(req.user);
      return {
        text: JSON.stringify({
          template_id: 'gym_empuje_tren_sup',
          title: 'Pecho en casa',
          rationale_es: 'Hoy toca pecho.',
          target_rpe: 6,
          exercises: ids.map((exercise_id) => ({ exercise_id, sets: 3, reps: 10, rir: 2, rest_s: 60, notes: null })),
        }),
        usage: { input: 1, output: 1 },
      };
    },
  }) as any;

it('si la IA propone banco, se quita y la rutina se completa; tampoco lo ve en su lista', async () => {
  await saveHome();
  const seen: { user?: string } = {};
  const res = await gen({}, aiWith(['fx_Dumbbell_Bench_Press', 'fx_Dumbbell_Squat'], seen));
  const ids = res.workout.gym_exercises!.map((e) => e.exercise_id);
  expect(res.source).toBe('ai');
  expect(ids).toContain('fx_Dumbbell_Squat');
  expect(ids).not.toContain('fx_Dumbbell_Bench_Press');
  expect(ids.length).toBeGreaterThanOrEqual(3);
  const listed = JSON.parse(seen.user!).allowed_exercises.map((e: any) => e.id) as string[];
  expect(listed.length).toBeGreaterThan(5);
  expect(listed.filter((id) => NEEDS[id])).toEqual([]);
});

it('en casa la progresión no pide un peso que no hay', async () => {
  await saveHome();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,source,updated_at) VALUES ('w1','u1','2026-12-03','gym',45,'manual',?)",
    ).bind(NOW),
    ...[1, 2, 3].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,user_id,workout_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'u1','w1',?,'fx_Dumbbell_Squat',25,8,2,?)",
      ).bind(`g${ord}`, ord, NOW),
    ),
  ]);
  const res = await gen({}, aiWith(['fx_Dumbbell_Squat', 'ex_lagartijas', 'ex_plancha']));
  const squat = res.workout.gym_exercises!.find((e) => e.exercise_id === 'fx_Dumbbell_Squat')!;
  expect(squat).toMatchObject({ weight_kg: 8, capped: true, exact_weight: true });
});

it('cambiar el equipo rehace la rutina sin aceptar; la aceptada conserva sus ejercicios', async () => {
  await saveHome({ casa_detalle: { ...HOME, bench: 'inclinable' } });
  const bench = ['fx_Dumbbell_Bench_Press', 'ex_aperturas', 'fx_Dumbbell_Squat'];
  const first = await gen({}, aiWith(bench));
  expect(first.workout.gym_exercises!.map((e) => e.exercise_id)).toEqual(bench);
  const change = () =>
    env.DB.prepare("UPDATE training_profiles SET equipment = ?, updated_at = '2999-01-01T00:00:00Z'")
      .bind(JSON.stringify({ natacion: [], gimnasio: [], casa: ['mancuernas'], casa_detalle: HOME }))
      .run();
  await env.DB.prepare('UPDATE suggestions SET accepted = 1').run();
  await change();
  const today = () => getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing, today: MON }, MON);
  const kept = (await today()).suggestion!.workout;
  expect(kept.gym_exercises!.map((e) => e.exercise_id)).toEqual(bench);
  await env.DB.prepare('UPDATE suggestions SET accepted = NULL').run();
  const redone = (await today()).suggestion!.workout;
  expect(redone.gym_exercises!.filter((e) => NEEDS[e.exercise_id])).toEqual([]);
});

it('sin cuerda en casa, la sesión combinada lleva otro cardio', async () => {
  await saveHome();
  const w = (await gen({ combine: 'cuerda' })).workout;
  expect(w.cardio_block).toMatchObject({ impact: false, substitution: 'sin_cuerda' });
});

it('en el gimnasio el inventario de casa no cambia nada', async () => {
  const gymDay = { 0: { activity: 'gimnasio' as const, minutes: 60, coach: false } };
  await saveHome({}, gymDay);
  await weigh();
  const withGear = (await gen({})).workout;
  await env.DB.prepare('UPDATE training_profiles SET equipment = ?')
    .bind(JSON.stringify({ natacion: [], gimnasio: ['mancuernas', 'barra'], casa: ['mancuernas'] }))
    .run();
  expect((await gen({})).workout).toEqual(withGear);
});

it('en casa, el servidor da lo mismo que el teléfono sin conexión', async () => {
  const p = PARITY_PROFILE;
  await saveTraining({ activities: p.activities, equipment: p.equipment, days: { ...p.week } });
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('b1','u1','2026-12-01',?,?)",
    ).bind(PARITY_BODY_KG, NOW),
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,source,updated_at) VALUES ('w1','u1',?,'gym',45,'manual',?)",
    ).bind(PARITY_LOG.date, NOW),
    ...[1, 2, 3].map((ord) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,user_id,workout_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'u1','w1',?,?,?,?,?,?)",
      ).bind(`g${ord}`, ord, PARITY_LOG.exercise_id, PARITY_LOG.reps, PARITY_LOG.weight_kg, PARITY_LOG.rir, NOW),
    ),
  ]);
  expect(summary((await gen({ date: PARITY_DATE })).workout)).toEqual(PARITY_RESULT);

  // La víspera de nadar, también.
  const swims = { ...PARITY_PROFILE, ...PARITY_SWIM };
  const setWeek = (x: typeof PARITY_SWIM | typeof PARITY_PROFILE) =>
    env.DB.prepare('UPDATE training_profiles SET activities = ?, week = ?')
      .bind(JSON.stringify(x.activities), JSON.stringify(x.week))
      .run();
  await setWeek(swims);
  expect(summary((await gen({ date: PARITY_DATE })).workout)).toEqual(PARITY_SWIM_RESULT);
  await setWeek(PARITY_PROFILE);

  // Con pecho y espalda recientes, también.
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,source,updated_at) VALUES ('w2','u1',?,'gym',45,'manual',?)",
    ).bind(PARITY_RECENT_DATE, NOW),
    ...PARITY_RECENT.map((s) =>
      env.DB.prepare(
        "INSERT INTO gym_sets (id,user_id,workout_id,ord,exercise_id,reps,weight_kg,rir,updated_at) VALUES (?,'u1','w2',?,?,?,?,?,?)",
      ).bind(s.id, s.ord, s.exercise_id, s.reps, s.weight_kg, s.rir, NOW),
    ),
  ]);
  expect(summary((await gen({ date: PARITY_DATE })).workout)).toEqual(PARITY_RECENT_RESULT);
});

it('si la IA propone algo que no se puede, se cambia por otro del mismo músculo; si no hay, se explica', async () => {
  await saveHome();
  const four = ['fx_Dumbbell_Bench_Press', 'fx_Dumbbell_Squat', 'ex_remo_mancuerna', 'ex_plancha'];
  const swapped = (await gen({}, aiWith(four))).workout;
  expect(swapped.gym_exercises).toHaveLength(4);
  expect(swapped.short_note).toBeUndefined();
  await env.DB.prepare('DELETE FROM training_profiles').run();
  await saveHome({ casa: [], casa_detalle: { ...HOME, dumbbells: noWeights } });
  const legs = ['fx_Dumbbell_Shoulder_Press', 'fx_Bodyweight_Squat', 'ex_lagartijas', 'ex_plancha'];
  const res = await gen({}, aiWith(legs));
  expect(res.source).toBe('ai');
  expect(res.workout.short_note).toBe('Sin mancuernas quedan pocas opciones de hombro');
});

describe('la sugerencia sigue los días del plan, igual que Hoy', () => {
  const PLAN =
    "INSERT INTO plans (id,user_id,name,start_date,weeks,days_per_week,status,updated_at) VALUES ('pl','u1','Mi plan','2026-12-07',4,2,'activo',?)";
  const everyDay = (activity: 'gimnasio' | 'natacion' = 'gimnasio') =>
    Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((i) => [i, { activity, minutes: 60, coach: false }]));
  const get = (date: string, today = date) =>
    getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing, today }, date);
  const train = (id: string, date: string) =>
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,activity,updated_at) VALUES (?,'u1',?,'gym',60,'fuerza',?)",
    )
      .bind(id, date, NOW)
      .run();
  beforeEach(async () => {
    await saveTraining({ activities: ['gimnasio'], days: everyDay() });
    await env.DB.prepare(PLAN).bind(NOW).run();
  });

  it('con los días del plan cubiertos, hoy es descanso', async () => {
    expect((await gen({ date: '2026-12-08' })).workout.kind).toBe('gym');
    const rest = await gen({ date: '2026-12-09' });
    expect(rest.workout.kind).toBe('rest');
    expect(rest.today_plan!.activity).toBe('descanso');
    // La persona puede pedir otra cosa.
    expect((await gen({ date: '2026-12-09', mode: 'gym' })).workout.kind).toBe('gym');
  });

  it('si lo que toca cambia después de armarla, se rehace', async () => {
    await gen({ date: '2026-12-08' });
    expect((await get('2026-12-08')).suggestion!.workout.kind).toBe('gym');
    await train('w1', '2026-12-09');
    await train('w2', '2026-12-10');
    expect((await get('2026-12-08')).suggestion!.workout.kind).toBe('rest');
  });

  it.each([
    ['aceptada', 'UPDATE suggestions SET accepted = 1'],
    ['de antes de este cambio', "UPDATE suggestions SET input = json_remove(input, '$.today_activity')"],
  ])('una %s se queda como está', async (_n, sql) => {
    await gen({ date: '2026-12-08' });
    await env.DB.prepare(sql).run();
    await train('w1', '2026-12-09');
    await train('w2', '2026-12-10');
    expect((await get('2026-12-08')).suggestion!.workout.kind).toBe('gym');
  });

  it('la que pidió la persona, la de un día pasado y la de un día ya entrenado, también', async () => {
    await gen({ date: '2026-12-09', mode: 'gym' });
    expect((await get('2026-12-09')).suggestion!.workout.kind).toBe('gym');
    await gen({ date: '2026-12-08' });
    await train('w1', '2026-12-09');
    await train('w2', '2026-12-10');
    expect((await get('2026-12-08', '2026-12-11')).suggestion!.workout.kind).toBe('gym');
    // Descanso por el tope, pero entrenó: no se le propone otro entreno.
    await gen({ date: '2026-12-11' });
    await train('w3', '2026-12-11');
    expect((await get('2026-12-11')).suggestion!.workout.kind).toBe('rest');
  });
});

describe('perfil de salud y lo entrenado hoy', () => {
  const profile = (cols: Record<string, unknown>) =>
    env.DB.prepare(
      `INSERT INTO profiles (user_id, goal, updated_at, ${Object.keys(cols).join(',')}) VALUES ('u1','ganar',?,${Object.keys(
        cols,
      )
        .map(() => '?')
        .join(',')}) ON CONFLICT(user_id) DO UPDATE SET ${['goal', 'updated_at', ...Object.keys(cols)]
        .map((k) => `${k} = excluded.${k}`)
        .join(', ')}`,
    )
      .bind(NOW, ...Object.values(cols))
      .run();
  const gymDay = () =>
    saveTraining({
      activities: ['gimnasio', 'carrera'],
      days: { 0: { activity: 'gimnasio', minutes: 45, coach: false } },
    });
  const workout = (kind: string, activity: string | null, min: number, rpe: number) =>
    env.DB.prepare(
      'INSERT INTO workouts (id,user_id,local_date,kind,activity,duration_min,rpe,load_srpe,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
    )
      .bind(`w_${kind}`, 'u1', MON, kind, activity, min, rpe, min * rpe, NOW)
      .run();
  const today = () => getTodayWorkoutSuggestion({ env, userId: 'u1', provider: failing, today: MON }, MON);

  it('embarazo: rutina completa, moderada y sin nada acostado; la IA no recibe la condición', async () => {
    await gymDay();
    await profile({ conditions: '["embarazo"]', birth_date: '1992-01-01' });
    let sent = '';
    const spy: AiProvider = {
      name: 'fake',
      model: 'm',
      async complete(req: unknown) {
        sent += JSON.stringify(req);
        throw new Error('upstream_down');
      },
    };
    const { workout: w, constraints } = await gen({}, spy);
    expect(w.kind).toBe('gym');
    expect(w.target_rpe).toBeLessThanOrEqual(5);
    expect(w.gym_exercises!.length).toBeGreaterThanOrEqual(3);
    for (const e of w.gym_exercises!) {
      expect(e.rir).toBeGreaterThanOrEqual(3);
      expect(e.name).not.toMatch(/crunch|puente|hip thrust|^plancha$|superman|press de banca/i);
    }
    expect(constraints.health_notes!.join()).toMatch(/Embarazo/);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent).not.toMatch(/embaraz/i);
    const row = await env.DB.prepare('SELECT input, output FROM suggestions').first();
    expect(JSON.stringify(row)).not.toMatch(/embaraz/i);
  });

  it('70 años: más repeticiones y reserva que a los 34', async () => {
    await gymDay();
    await profile({ birth_date: '1956-01-01' });
    const { workout: w } = await gen({});
    expect(w.kind).toBe('gym');
    for (const e of w.gym_exercises!) {
      expect(e.reps).toBeGreaterThanOrEqual(8);
      expect(e.rir).toBeGreaterThanOrEqual(3);
    }
  });

  it('correr muy duro después de armarla la cambia por descanso', async () => {
    await gymDay();
    expect((await gen({})).workout.kind).toBe('gym');
    await workout('other', 'carrera', 90, 9);
    const res = await today();
    expect(res.suggestion!.workout.kind).toBe('rest');
  });

  it('hacer la rutina sugerida no la cambia ni la marca como de más', async () => {
    await gymDay();
    const before = await gen({});
    await workout('gym', null, 60, 9);
    const res = await today();
    expect(res.suggestion!.id).toBe(before.id);
    expect(res.suggestion!.state_change).toBeUndefined();
    expect(res.constraints.codes).not.toContain('entreno_fuerte_hoy');
  });

  it('el dolor fuerte de ayer sigue contando aunque hoy solo haya datos del reloj, hasta que conteste', async () => {
    await gymDay();
    const well = (date: string, cols: string, ...v: unknown[]) =>
      env.DB.prepare(
        `INSERT OR REPLACE INTO wellness (user_id, local_date, updated_at, ${cols}) VALUES ('u1',?,?,${v.map(() => '?')})`,
      )
        .bind(date, NOW, ...v)
        .run();
    await well('2026-12-06', 'pain_regions, soreness', '[{"region":"rodilla_izq","level":8}]', 6);
    await well(MON, 'sleep_h', 8);
    const first = await gen({});
    expect(first.workout.kind).toBe('rest');
    expect(first.readiness.pain).toEqual([{ region: 'rodilla_izq', level: 8 }]);
    await well(MON, 'sleep_h, pain_regions', 8, '[]');
    expect((await today()).suggestion!.workout.kind).toBe('gym');
  });
});
