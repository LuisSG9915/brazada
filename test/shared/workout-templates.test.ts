import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { deriveReadinessAndConstraints } from '../../src/shared/readiness';
import { AVOID_BACK, AVOID_KNEE, AVOID_SHOULDER, isMobility } from '../../src/shared/exercise-meta';
import { isTimedExercise } from '../../src/shared/progression';
import {
  GYM_TEMPLATES,
  SWIM_TEMPLATES,
  buildDeterministicSuggestion,
  estimateGymMinutes,
  filterGymTemplates,
  minRirFor,
  scaleGymSets,
  isExerciseAllowed,
  resolveGymTemplate,
  scaleSwimTemplate,
  validateSuggestedWorkout,
  type CatalogExercise,
} from '../../src/shared/workout-templates';

function parseSeedCatalog(): CatalogExercise[] {
  const sql4 = readFileSync('migrations/0004_seed_exercises.sql', 'utf8');
  const sql6 = readFileSync('migrations/0006_exercise_images.sql', 'utf8');
  const map = new Map<string, CatalogExercise>();

  for (const m of sql4.matchAll(
    /INSERT INTO exercises \(id, owner_user_id, name, muscle_groups\) VALUES \('([^']+)', NULL, '([^']+)', '([^']+)'\);/g,
  )) {
    map.set(m[1], {
      id: m[1],
      name: m[2].replace(/''/g, "'"),
      muscle_groups: JSON.parse(m[3]),
      place: null,
      images: [],
    });
  }

  for (const m of sql6.matchAll(/UPDATE exercises SET place = '([^']+)' WHERE id IN \(([^)]+)\);/g)) {
    const place = m[1];
    for (const idMatch of m[2].matchAll(/'([^']+)'/g)) {
      const ex = map.get(idMatch[1]);
      if (ex) ex.place = place;
    }
  }
  for (const m of sql6.matchAll(/UPDATE exercises SET place = '([^']+)' WHERE id = '([^']+)';/g)) {
    const ex = map.get(m[2]);
    if (ex) ex.place = m[1];
  }
  for (const m of sql6.matchAll(
    /UPDATE exercises SET name = '((?:[^']|'')*)', place = '([^']+)', images = '([^']+)', source_ref = '[^']+' WHERE id = '([^']+)';/g,
  )) {
    const ex = map.get(m[4]);
    if (ex) {
      ex.name = m[1].replace(/''/g, "'");
      ex.place = m[2];
      ex.images = JSON.parse(m[3]);
    }
  }
  for (const m of sql6.matchAll(
    /INSERT INTO exercises \(id, owner_user_id, name, muscle_groups, place, images, source_ref\) VALUES \('([^']+)', NULL, '((?:[^']|'')*)', '([^']+)', '([^']+)', '([^']+)', '[^']+'\);/g,
  )) {
    map.set(m[1], {
      id: m[1],
      name: m[2].replace(/''/g, "'"),
      muscle_groups: JSON.parse(m[3]),
      place: m[4],
      images: JSON.parse(m[5]),
    });
  }

  return [...map.values()];
}

const CATALOG = parseSeedCatalog();

it('todos los exercise_id en GYM_TEMPLATES existen en el catálogo seed real', () => {
  const ids = new Set(CATALOG.map((e) => e.id));
  const missing: string[] = [];
  for (const tpl of GYM_TEMPLATES) {
    for (const slot of tpl.slots) {
      for (const cid of slot.candidates) {
        if (!ids.has(cid)) missing.push(`${tpl.id}:${cid}`);
      }
    }
  }
  expect(missing).toEqual([]);
});

it('todas las plantillas de natación escalan a múltiplos exactos en alberca de 25 m y 50 m', () => {
  const { constraints } = deriveReadinessAndConstraints({
    date: '2026-12-10',
    wellness: { sleep_h: 8 },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  for (const pool of [25, 50]) {
    for (const tpl of SWIM_TEMPLATES) {
      const scaled = scaleSwimTemplate(tpl, {
        poolLengthM: pool,
        durationMin: 45,
        constraints,
        medianSwimM: null,
      });
      expect(scaled.swim_blocks!.length).toBeGreaterThan(0);
      for (const b of scaled.swim_blocks!) {
        expect(b.distance_m % pool).toBe(0);
        expect(b.reps).toBeGreaterThanOrEqual(1);
      }
    }
  }
});

it('resuelve rutinas válidas para cada lugar (casa, ligas, mancuernas, kettlebell, pelota, gimnasio)', () => {
  const { readiness, constraints } = deriveReadinessAndConstraints({
    date: '2026-12-10',
    wellness: { sleep_h: 8 },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  for (const place of ['cualquiera', 'casa', 'ligas', 'mancuernas', 'kettlebell', 'pelota', 'gimnasio'] as const) {
    const opts = filterGymTemplates(constraints, { mode: 'gym', duration_min: 45, place }, CATALOG);
    expect(opts.length).toBeGreaterThan(0);
    const w = buildDeterministicSuggestion({
      date: '2026-12-10',
      readiness,
      constraints,
      prefs: { mode: 'gym', duration_min: 45, place },
      poolLengthM: 25,
      catalog: CATALOG,
    });
    expect(w.kind).toBe('gym');
    expect(w.gym_exercises!.length).toBeGreaterThanOrEqual(3);
  }
});

it('validateSuggestedWorkout rechaza violaciones a las restricciones duras', () => {
  const { constraints } = deriveReadinessAndConstraints({
    date: '2026-12-10',
    wellness: {
      sleep_h: 5.5,
      pain_regions: JSON.stringify([{ region: 'hombro_der', level: 5 }]),
    },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });

  const badPaddles = validateSuggestedWorkout(
    {
      kind: 'swim',
      template_id: 'swim_aer_02',
      title: 'Fondo',
      focus: 'aerobico',
      estimated_duration_min: 40,
      target_rpe: 4,
      total_distance_m: 1000,
      rationale_es: 'test',
      swim_blocks: [
        {
          block: 'principal',
          reps: 5,
          distance_m: 200,
          stroke: 'crol',
          rest_s: 20,
          send_off_s: null,
          equipment: ['paletas'],
        },
      ],
    },
    { poolLengthM: 25, constraints, allowedExerciseIds: new Set(), maxSwimVolumeM: 2000 },
  );
  expect(badPaddles).toEqual({ ok: false, reason: 'viola_sin_paletas' });

  const badPool = validateSuggestedWorkout(
    {
      kind: 'swim',
      template_id: 'swim_rec_01',
      title: 'Test',
      focus: 'recuperacion',
      estimated_duration_min: 30,
      target_rpe: 3,
      total_distance_m: 200,
      rationale_es: 'test',
      swim_blocks: [
        { block: 'principal', reps: 8, distance_m: 25, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      ],
    },
    { poolLengthM: 50, constraints, allowedExerciseIds: new Set(), maxSwimVolumeM: 2000 },
  );
  expect(badPool).toEqual({ ok: false, reason: 'distancia_no_multiplo_alberca' });

  const badRpe = validateSuggestedWorkout(
    {
      kind: 'gym',
      template_id: 'gym_hombro_core',
      title: 'Test',
      focus: 'preventivo',
      estimated_duration_min: 30,
      target_rpe: 7,
      rationale_es: 'test',
      gym_exercises: [
        { exercise_id: 'ex_plancha', name: 'Plancha', images: [], sets: 3, reps: 30, rir: 3, rest_s: 45 },
      ],
    },
    { poolLengthM: 25, constraints, allowedExerciseIds: new Set(['ex_plancha']), maxSwimVolumeM: 0 },
  );
  expect(badRpe).toEqual({ ok: false, reason: 'rpe_excede_limite' });
});

const FIXTURE: CatalogExercise[] = [
  { id: 'ex_plancha', name: 'Plancha', muscle_groups: ['core'], place: 'casa', images: [] },
  { id: 'ex_bird_dog', name: 'Bird dog', muscle_groups: ['core'], place: 'casa', images: [] },
  { id: 'fx_Dead_Bug', name: 'Dead bug', muscle_groups: ['core'], place: 'casa', images: [] },
  { id: 'ex_ligas_streamline', name: 'Streamline con ligas', muscle_groups: ['espalda'], place: 'ligas', images: [] },
  { id: 'ex_rot_externa', name: 'Rotación externa', muscle_groups: ['hombro'], place: 'ligas', images: [] },
  { id: 'fx_Band_Pull_Apart', name: 'Band pull apart', muscle_groups: ['espalda'], place: 'ligas', images: [] },
  { id: 'fx_Hip_Lift_with_Band', name: 'Hip lift con liga', muscle_groups: ['gluteo'], place: 'ligas', images: [] },
  { id: 'ex_remo_barra', name: 'Remo con barra', muscle_groups: ['espalda'], place: 'barra', images: [] },
  {
    id: 'fx_Dumbbell_Squat',
    name: 'Sentadilla con mancuernas',
    muscle_groups: ['pierna'],
    place: 'mancuernas',
    images: [],
  },
  { id: 'ex_jalon_pecho', name: 'Jalón al pecho', muscle_groups: ['espalda'], place: 'poleas', images: [] },
];

const calm = () =>
  deriveReadinessAndConstraints({
    date: '2026-12-10',
    wellness: { sleep_h: 8 },
    workouts28d: [],
    yesterdayGymMuscles: [],
  }).constraints;

it('con allowedPlaces {casa, ligas} no aparece ningún ejercicio de mancuernas ni barra', () => {
  const opts = filterGymTemplates(
    calm(),
    { mode: 'gym', duration_min: 45, allowedPlaces: new Set(['casa', 'ligas']) },
    FIXTURE,
  );
  expect(opts.length).toBeGreaterThan(0);
  const byId = new Map(FIXTURE.map((e) => [e.id, e]));
  const places = opts.flatMap((o) => o.resolved.gym_exercises!.map((e) => byId.get(e.exercise_id)!.place));
  expect(places.length).toBeGreaterThan(0);
  expect(places.every((p) => p === 'casa' || p === 'ligas')).toBe(true);
});

it('allowedPlaces manda sobre place en isExerciseAllowed', () => {
  const c = calm();
  const barra = FIXTURE.find((e) => e.id === 'ex_remo_barra')!;
  expect(isExerciseAllowed(barra, c, 'gimnasio', false, new Set(['casa']))).toBe(false);
  expect(isExerciseAllowed(barra, c, 'casa', false, new Set(['barra']))).toBe(true);
});

it('sin allowedPlaces, place gimnasio legado incluye barra, maquinas y poleas', () => {
  const c = calm();
  for (const p of ['barra', 'maquinas', 'poleas']) {
    expect(isExerciseAllowed({ id: 'x', name: 'x', muscle_groups: [], place: p, images: [] }, c, 'gimnasio')).toBe(
      true,
    );
  }
  const opts = filterGymTemplates(c, { mode: 'gym', duration_min: 45, place: 'gimnasio' }, FIXTURE);
  const ids = opts.flatMap((o) => o.resolved.gym_exercises!.map((e) => e.exercise_id));
  expect(ids).toContain('ex_remo_barra');
  expect(ids).toContain('ex_jalon_pecho');
});

it('duración 90 suma una serie y 15 deja mínimo 2 series', () => {
  const tpl = GYM_TEMPLATES.find((t) => t.id === 'gym_hombro_core')!;
  const c = calm();
  const run = (durationMin: number) =>
    resolveGymTemplate(tpl, { durationMin, constraints: c, place: 'cualquiera', catalog: FIXTURE })!;
  const base = run(45);
  const long = run(90);
  const short = run(15);
  expect(long.gym_exercises![0].sets).toBe(base.gym_exercises![0].sets + 1);
  expect(short.gym_exercises!.every((e) => e.sets >= 2)).toBe(true);
  expect(short.gym_exercises![0].sets).toBe(Math.max(2, base.gym_exercises![0].sets - 1));
});

it('scaleSwimTemplate con equipo sin aletas no deja aletas en ningún bloque', () => {
  const s = scaleSwimTemplate(SWIM_TEMPLATES[0], {
    poolLengthM: 25,
    durationMin: 45,
    constraints: calm(),
    medianSwimM: 1500,
    equipment: ['paletas', 'pull_buoy', 'snorkel', 'tabla'],
  });
  expect(s.swim_blocks!.some((b) => b.equipment.includes('aletas'))).toBe(false);
});

it('90 min suma un ejercicio y con volume_factor 0.7 el extra también reduce series', () => {
  const tpl = GYM_TEMPLATES.find((t) => t.id === 'gym_hombro_core')!;
  const c = calm();
  const run = (durationMin: number, volume_factor = 1) =>
    resolveGymTemplate(tpl, {
      durationMin,
      constraints: { ...c, volume_factor },
      place: 'cualquiera',
      catalog: FIXTURE,
    })!.gym_exercises!;
  const e45 = run(45);
  const e90 = run(90);
  expect(e90.length).toBe(e45.length + 1);
  const tired = run(90, 0.7);
  expect(tired.length).toBe(e90.length);
  const extra = e90[e90.length - 1];
  const extraTired = tired[tired.length - 1];
  expect(extraTired.exercise_id).toBe(extra.exercise_id);
  expect(extraTired.sets).toBe(Math.max(2, Math.round(extra.sets * 0.7)));
  expect(extraTired.sets).toBeLessThan(extra.sets);
});

it('helpers de carga de gimnasio: series por duración y estado, RIR mínimo y minutos estimados', () => {
  const ok = { codes: [], volume_factor: 1 } as any;
  const tired = { codes: ['acwr_alto'], volume_factor: 0.7 } as any;
  expect(scaleGymSets(3, 30, ok)).toBe(2);
  expect(scaleGymSets(3, 45, ok)).toBe(3);
  expect(scaleGymSets(5, 60, ok)).toBe(5);
  expect(scaleGymSets(3, 60, ok)).toBe(4);
  expect(scaleGymSets(4, 45, tired)).toBe(3);
  expect(minRirFor(ok)).toBe(1);
  expect(minRirFor(tired)).toBe(3);
  expect(minRirFor({ codes: ['solo_recuperacion'], volume_factor: 1 } as any)).toBe(3);
  expect(minRirFor({ codes: ['descarga'], volume_factor: 0.6 } as any)).toBe(3);
  const exs = Array(5).fill({ sets: 4 });
  expect(estimateGymMinutes(exs, 45)).toBe(44);
  expect(estimateGymMinutes(exs, 30)).toBe(35);
  expect(estimateGymMinutes([{ sets: 2 }], 45)).toBe(15);
  expect(estimateGymMinutes(Array(20).fill({ sets: 5 }), 120)).toBe(120);
});

it('protectShoulders completo evita plantillas de empuje/tracción superior y ejercicios de pecho, hombro o espalda', () => {
  const c = calm();
  const opts = filterGymTemplates(c, { mode: 'gym', duration_min: 45, protectShoulders: 'completo' }, CATALOG);
  expect(opts.length).toBeGreaterThan(0);
  expect(opts.some((o) => o.template.id === 'gym_empuje_tren_sup' || o.template.id === 'gym_traccion_espalda')).toBe(
    false,
  );
  expect(['gym_pierna_potencia', 'gym_core_movilidad', 'gym_casa_fuerza_core']).toContain(opts[0].template.id);
  const byId = new Map(CATALOG.map((e) => [e.id, e]));
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  for (const ex of opts[0].resolved.gym_exercises!) {
    const muscles = byId.get(ex.exercise_id)!.muscle_groups.map(fold);
    expect(muscles.some((m) => m === 'pecho' || m === 'hombro' || m === 'espalda')).toBe(false);
  }
});

it('goal prioriza sesiones acordes al objetivo (en lugar de gym_hombro_core)', () => {
  const c = calm();
  for (const goal of ['perder', 'ganar', 'rendimiento'] as const) {
    const opts = filterGymTemplates(c, { mode: 'gym', duration_min: 45, goal }, CATALOG);
    expect(opts[0].template.id).toBe('gym_fullbody_nadador');
  }
});

it('buildDeterministicSuggestion con noSwimFallback no cae a natación si no hay ejercicios compatibles', () => {
  const { readiness, constraints } = deriveReadinessAndConstraints({
    date: '2026-12-10',
    wellness: { sleep_h: 8 },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  const w = buildDeterministicSuggestion({
    date: '2026-12-10',
    readiness,
    constraints,
    prefs: { mode: 'casa', duration_min: 45, allowedPlaces: new Set(['casa']), noSwimFallback: true },
    poolLengthM: 25,
    catalog: [],
  });
  expect(w.kind).toBe('rest');
});

it('scaleSwimTemplate y buildDeterministicSuggestion calculan send_off_s múltiplos de 5 s con CSS y null sin CSS', () => {
  const { readiness, constraints } = deriveReadinessAndConstraints({
    date: '2026-12-10',
    wellness: { sleep_h: 8 },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  const umbralTpl = SWIM_TEMPLATES.find((t) => t.id === 'swim_umb_01')!;

  const sinCss = scaleSwimTemplate(umbralTpl, {
    poolLengthM: 25,
    durationMin: 45,
    constraints,
    medianSwimM: null,
  });
  for (const b of sinCss.swim_blocks!) {
    expect(b.send_off_s).toBeNull();
  }

  const conCssRapido = scaleSwimTemplate(umbralTpl, {
    poolLengthM: 25,
    durationMin: 45,
    constraints,
    medianSwimM: null,
    cssPace100s: 100,
  });
  const conCssLento = scaleSwimTemplate(umbralTpl, {
    poolLengthM: 25,
    durationMin: 45,
    constraints,
    medianSwimM: null,
    cssPace100s: 140,
  });

  for (const b of conCssRapido.swim_blocks!) {
    expect(b.send_off_s).not.toBeNull();
    expect(b.send_off_s! % 5).toBe(0);
    expect(b.send_off_s!).toBeGreaterThanOrEqual(15);
  }
  // En umbral principal 100m crol con CSS=100s y rest_s=15 -> 100+15 = 115s
  const mainRapido = conCssRapido.swim_blocks!.find((b) => b.block === 'principal')!;
  const mainLento = conCssLento.swim_blocks!.find((b) => b.block === 'principal')!;
  expect(mainRapido.send_off_s).toBe(115);
  expect(mainLento.send_off_s!).toBeGreaterThan(mainRapido.send_off_s!);
  expect(conCssRapido.estimated_duration_min).toBeLessThan(conCssLento.estimated_duration_min);

  const det = buildDeterministicSuggestion({
    date: '2026-12-10',
    readiness,
    constraints,
    prefs: { mode: 'swim', duration_min: 45, focus: 'aerobico' },
    poolLengthM: 25,
    catalog: CATALOG,
    cssPace100s: 105,
  });
  expect(det.kind).toBe('swim');
  expect(det.swim_blocks!.every((b) => b.send_off_s != null && b.send_off_s % 5 === 0)).toBe(true);
});

it('los ejercicios nuevos respetan el dolor de hombro, rodilla y espalda', () => {
  const at = (id: string) => ({ id, name: 'x', muscle_groups: ['core'], place: 'casa', images: [] });
  const base = calm();
  for (const [codes, ids] of [
    [['sin_empuje_hombro', 'evitar_pecho_hombro'], AVOID_SHOULDER],
    [['sin_impacto_pierna'], AVOID_KNEE],
    [['sin_carga_axial'], AVOID_BACK],
  ] as const) {
    expect(ids.size).toBeGreaterThan(0);
    for (const code of codes) {
      const c = { ...base, codes: [code] } as typeof base;
      expect(
        [...ids].filter((id) => isExerciseAllowed(at(id), c)),
        code,
      ).toEqual([]);
    }
  }
});

it('los estiramientos se miden en segundos', () => {
  expect(isMobility('fx_Childs_Pose')).toBe(true);
  expect(isTimedExercise({ id: 'fx_Childs_Pose', name: 'Postura del niño' })).toBe(true);
  expect(isTimedExercise({ id: 'ex_press_banca', name: 'Press de banca' })).toBe(false);
});

it('con dolor de espalda o rodilla no se sugieren los nuevos que cargan esa zona', () => {
  const at = (id: string) => ({ id, name: 'x', muscle_groups: ['core'], place: 'casa', images: [] });
  const allowed = (code: string, ids: string[]) =>
    ids.filter((id) => isExerciseAllowed(at(id), { ...calm(), codes: [code] } as ReturnType<typeof calm>));
  expect(
    allowed('sin_carga_axial', [
      'fx_Dumbbell_One-Arm_Shoulder_Press',
      'fx_Seated_Dumbbell_Press',
      'fx_Trap_Bar_Deadlift',
      'fx_Barbell_Lunge',
    ]),
  ).toEqual([]);
  expect(
    allowed('sin_impacto_pierna', [
      'fx_Cable_Crunch',
      'fx_Palms-Down_Dumbbell_Wrist_Curl_Over_A_Bench',
      'fx_Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench',
      'fx_Standing_Cable_Lift',
      'fx_Hack_Squat',
      'fx_Kneeling_High_Pulley_Row',
    ]),
  ).toEqual([]);
  expect(
    allowed('sin_empuje_hombro', ['fx_Front_Barbell_Squat', 'fx_Leverage_Shoulder_Press', 'fx_Dip_Machine']),
  ).toEqual([]);
});

it('la explicación con jerga de la IA se cambia por la nuestra', async () => {
  const { plainRationale } = await import('../../src/shared/workout-templates');
  const nuestra = 'Esta semana entrenaste bastante más de lo habitual.';
  for (const t of [
    'Se elige técnica con RPE 4 porque la carga aguda (300) es elevada respecto a la crónica (195) y el strain es alto.',
    'ACWR de 1.6.',
    'Tu Hooper subió.',
  ]) {
    expect(plainRationale(t, nuestra)).toBe(nuestra);
  }
  const clara = 'Dormiste bien y ayer descansaste: hoy toca trabajar con ritmo.';
  expect(plainRationale(clara, nuestra)).toBe(clara);
});
