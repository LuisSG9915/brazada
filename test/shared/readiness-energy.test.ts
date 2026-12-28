import { describe, it, expect } from 'vitest';
import { addDays } from '../../src/shared/dates';
import { deriveReadinessAndConstraints, shouldHoldProgress, type WorkoutHistoryRow } from '../../src/shared/readiness';
import {
  buildDeterministicSuggestion,
  buildShoulderPrehabBlock,
  type CatalogExercise,
} from '../../src/shared/workout-templates';
import { e1rmWithRir, isStalled, nextGymPrescription, weeklyEffectiveSetsByMuscle } from '../../src/shared/progression';
import { buildWalkSuggestion } from '../../src/shared/day-builders';

const D = '2026-12-14';

const MINI_CATALOG: CatalogExercise[] = [
  { id: 'ex_sentadilla_goblet', name: 'Sentadilla goblet', muscle_groups: ['pierna'], place: 'mancuernas', images: [] },
  { id: 'ex_hip_thrust', name: 'Hip thrust', muscle_groups: ['gluteo'], place: 'casa', images: [] },
  { id: 'ex_plancha', name: 'Plancha', muscle_groups: ['core'], place: 'casa', images: [] },
  { id: 'ex_bird_dog', name: 'Bird dog', muscle_groups: ['core'], place: 'casa', images: [] },
  { id: 'fx_Dead_Bug', name: 'Dead bug', muscle_groups: ['core'], place: 'casa', images: [] },
  { id: 'ex_rot_externa', name: 'Rotación externa con liga', muscle_groups: ['hombro'], place: 'ligas', images: [] },
  {
    id: 'fx_Band_Pull_Apart',
    name: 'Separación con liga',
    muscle_groups: ['hombro', 'espalda'],
    place: 'ligas',
    images: [],
  },
  { id: 'ex_face_pull', name: 'Face pull', muscle_groups: ['hombro', 'espalda'], place: 'poleas', images: [] },
];

describe('EWMA ACWR y Monotonía/Strain en readiness', () => {
  it('EWMA ACWR desacoplado > 1.5 activa acwr_alto y expone métricas EWMA', () => {
    const workouts: WorkoutHistoryRow[] = [];
    for (let i = -28; i <= -8; i += 3) {
      workouts.push({ local_date: addDays(D, i), kind: 'swim', duration_min: 40, rpe: 5, load_srpe: 200 });
    }
    for (const off of [-6, -4, -2, -1]) {
      workouts.push({ local_date: addDays(D, off), kind: 'swim', duration_min: 60, rpe: 7, load_srpe: 420 });
    }
    const { readiness, constraints } = deriveReadinessAndConstraints({
      date: D,
      wellness: { sleep_h: 7.5 },
      workouts28d: workouts,
      yesterdayGymMuscles: [],
    });
    expect(readiness.ewma_acwr).toBeGreaterThan(1.5);
    expect(constraints.codes).toContain('acwr_alto');
    expect(constraints.volume_factor).toBeLessThanOrEqual(0.75);
  });

  it('monotonía y strain altos disparan monotonia_alta', () => {
    const workouts: WorkoutHistoryRow[] = Array.from({ length: 7 }, (_, i) => ({
      local_date: addDays(D, -(i + 1)),
      kind: 'swim',
      duration_min: 50,
      rpe: 5,
      load_srpe: 250,
    }));
    const { readiness, constraints } = deriveReadinessAndConstraints({
      date: D,
      wellness: { sleep_h: 7.5 },
      workouts28d: workouts,
      yesterdayGymMuscles: [],
    });
    expect(readiness.monotony).toBeGreaterThanOrEqual(2);
    expect(readiness.strain).toBeGreaterThanOrEqual(3000);
    expect(constraints.codes).toContain('monotonia_alta');
    expect(constraints.volume_factor).toBeLessThanOrEqual(0.9);
  });
});

describe('deuda de sueño multi-día', () => {
  it('3–7 noches por debajo del rango personal activan deuda_sueno y hold_progress', () => {
    const sleepHistory7d = [
      { local_date: addDays(D, -4), sleep_h: 6.2 },
      { local_date: addDays(D, -3), sleep_h: 6.0 },
      { local_date: addDays(D, -2), sleep_h: 6.1 },
      { local_date: addDays(D, -1), sleep_h: 6.2 },
      { local_date: D, sleep_h: 6.3 },
    ];
    const { readiness, constraints } = deriveReadinessAndConstraints({
      date: D,
      wellness: { sleep_h: 6.3 },
      workouts28d: [],
      yesterdayGymMuscles: [],
      sleepHistory7d,
      sleep_range: { lo: 7.2, hi: 8.2 },
    });
    expect(readiness.sleep_debt_h).toBeGreaterThanOrEqual(3);
    expect(constraints.codes).toContain('deuda_sueno');
    expect(constraints.codes).toContain('hold_progress');
    expect(shouldHoldProgress(constraints)).toBe(true);
    expect(constraints.volume_factor).toBeLessThanOrEqual(0.85);
    expect(constraints.rpe_max).toBeLessThanOrEqual(6);
  });

  it('dormir siempre 5.5 h no se vuelve lo normal: también acumula deuda', () => {
    const { readiness } = deriveReadinessAndConstraints({
      date: D,
      wellness: { sleep_h: 5.5 },
      workouts28d: [],
      yesterdayGymMuscles: [],
      sleepHistory7d: [-3, -2, -1, 0].map((o) => ({ local_date: addDays(D, o), sleep_h: 5.5 })),
      sleep_range: { lo: 5.2, hi: 6 },
    });
    expect(readiness.sleep_debt_h).toBe(6);
  });

  it('deuda moderada + déficit de deep/REM activa deuda_sueno', () => {
    const sleepHistory7d = [
      { local_date: addDays(D, -3), sleep_h: 6.5, deep_min: 32, rem_min: 50 },
      { local_date: addDays(D, -2), sleep_h: 6.5, deep_min: 35, rem_min: 55 },
      { local_date: addDays(D, -1), sleep_h: 6.4, deep_min: 30, rem_min: 48 },
    ];
    const { constraints } = deriveReadinessAndConstraints({
      date: D,
      wellness: { sleep_h: 6.4 },
      workouts28d: [],
      yesterdayGymMuscles: [],
      sleepHistory7d,
      sleep_range: { lo: 7.0, hi: 8.0 },
    });
    expect(constraints.codes).toContain('deuda_sueno');
    expect(constraints.codes).toContain('hold_progress');
  });
});

describe('balance energético y proteico de 3 días', () => {
  it('déficit severo + VFC baja o carga alta activa hold_progress y recarga_carbs', () => {
    const energyBalance3d = [
      { local_date: addDays(D, -3), intake_kcal: 1700, target_kcal: 2400, intake_protein_g: 95, target_protein_g: 140 },
      {
        local_date: addDays(D, -2),
        intake_kcal: 1800,
        target_kcal: 2400,
        intake_protein_g: 100,
        target_protein_g: 140,
      },
      { local_date: addDays(D, -1), intake_kcal: 1750, target_kcal: 2400, intake_protein_g: 90, target_protein_g: 140 },
    ];
    const { readiness, constraints } = deriveReadinessAndConstraints({
      date: D,
      wellness: { sleep_h: 7.5 },
      workouts28d: [],
      yesterdayGymMuscles: [],
      hrv_ms: 40,
      hrv_range: { lo: 52, hi: 76 },
      energyBalance3d,
    });
    expect(readiness.energy_balance_3d?.severe_deficit).toBe(true);
    expect(constraints.codes).toContain('hold_progress');
    expect(constraints.codes).toContain('recarga_carbs');
    expect(shouldHoldProgress(constraints)).toBe(true);
  });

  it('déficit severo sin carga alta ni VFC baja activa solo hold_progress (sin recarga_carbs)', () => {
    const energyBalance3d = [
      {
        local_date: addDays(D, -2),
        intake_kcal: 1650,
        target_kcal: 2300,
        intake_protein_g: 130,
        target_protein_g: 140,
      },
      {
        local_date: addDays(D, -1),
        intake_kcal: 1700,
        target_kcal: 2300,
        intake_protein_g: 135,
        target_protein_g: 140,
      },
    ];
    const { constraints } = deriveReadinessAndConstraints({
      date: D,
      wellness: { sleep_h: 7.5 },
      workouts28d: [],
      yesterdayGymMuscles: [],
      energyBalance3d,
    });
    expect(constraints.codes).toContain('hold_progress');
    expect(constraints.codes).not.toContain('recarga_carbs');
    expect(shouldHoldProgress(constraints)).toBe(true);
  });

  it('buildWalkSuggestion respeta hold_progress por déficit energético', () => {
    const { constraints } = deriveReadinessAndConstraints({
      date: D,
      wellness: { sleep_h: 7.5 },
      workouts28d: [],
      yesterdayGymMuscles: [],
      energyBalance3d: [
        { local_date: addDays(D, -2), intake_kcal: 1500, target_kcal: 2300 },
        { local_date: addDays(D, -1), intake_kcal: 1500, target_kcal: 2300 },
      ],
    });
    const walk = buildWalkSuggestion({
      goal: 'mantener',
      dayMinutes: 60,
      lastWalks: [
        { duration_min: 30, rpe: 3 },
        { duration_min: 30, rpe: 3 },
      ],
      constraints,
    });
    expect(walk.walk?.minutes).toBe(30);
  });
});

describe('sub-carga proactiva de hombro y bloque prehab de 5 min', () => {
  it('emite prehab_hombro ANTES de que haya dolor cuando la sub-carga de 7 días es alta', () => {
    const { readiness, constraints } = deriveReadinessAndConstraints({
      date: D,
      wellness: { sleep_h: 7.5, pain_regions: null },
      workouts28d: [],
      yesterdayGymMuscles: [],
      shoulderEntries: {
        swims: [
          { local_date: addDays(D, -1), distance_m: 3000, stroke: 'crol', equipment: ['paletas'] },
          { local_date: addDays(D, -3), distance_m: 3000, stroke: 'crol' },
          { local_date: addDays(D, -5), distance_m: 1500, stroke: 'mariposa' },
        ],
        gymSets: [{ local_date: addDays(D, -2), sets: 8, muscle_groups: ['hombro', 'pecho'], rir: 2 }],
      },
    });
    expect(readiness.pain).toEqual([]);
    expect(readiness.shoulder_load_7d).toBeGreaterThanOrEqual(90);
    expect(constraints.codes).toContain('prehab_hombro');
  });

  it('buildShoulderPrehabBlock usa únicamente equipo disponible (ligas, poleas o peso corporal)', () => {
    const bands = buildShoulderPrehabBlock({ allowedPlaces: new Set(['casa', 'ligas']) });
    expect(bands.duration_min).toBe(5);
    expect(bands.exercises.every((e) => e.equipment === 'ligas')).toBe(true);

    const cable = buildShoulderPrehabBlock({ allowedPlaces: new Set(['casa', 'poleas']) });
    expect(cable.duration_min).toBe(5);
    expect(cable.exercises.some((e) => e.equipment === 'poleas')).toBe(true);
    expect(cable.exercises.every((e) => e.equipment === 'poleas' || e.equipment === 'casa')).toBe(true);

    const bwOnly = buildShoulderPrehabBlock({ allowedPlaces: new Set(['casa']) });
    expect(bwOnly.duration_min).toBe(5);
    expect(bwOnly.exercises.every((e) => e.equipment === 'casa')).toBe(true);
  });

  it('inyecta prehab_block en sesiones determinísticas de gym y swim cuando prehab_hombro está activo', () => {
    const { readiness, constraints } = deriveReadinessAndConstraints({
      date: D,
      wellness: { sleep_h: 7.5 },
      workouts28d: [],
      yesterdayGymMuscles: [],
      shoulderLoad7d: 110,
    });
    expect(constraints.codes).toContain('prehab_hombro');

    const gymSug = buildDeterministicSuggestion({
      date: D,
      readiness,
      constraints,
      prefs: { mode: 'casa', duration_min: 45, allowedPlaces: new Set(['casa']) },
      poolLengthM: 25,
      catalog: MINI_CATALOG,
    });
    expect(gymSug.prehab_block).toBeDefined();
    expect(gymSug.prehab_block!.duration_min).toBe(5);
    expect(gymSug.prehab_block!.exercises.every((e) => e.equipment === 'casa')).toBe(true);

    const swimSug = buildDeterministicSuggestion({
      date: D,
      readiness,
      constraints,
      prefs: { mode: 'swim', duration_min: 45, allowedPlaces: new Set(['casa', 'ligas']) },
      poolLengthM: 25,
      catalog: MINI_CATALOG,
    });
    expect(swimSug.prehab_block).toBeDefined();
    expect(swimSug.prehab_block!.duration_min).toBe(5);
    expect(swimSug.prehab_block!.exercises.every((e) => e.equipment === 'ligas')).toBe(true);
  });
});

describe('progresión: e1RM-RIR, todas las series de last y series efectivas semanales', () => {
  it('e1rmWithRir ajusta por RIR y isStalled detecta progreso por mayor RIR', () => {
    expect(e1rmWithRir({ weight_kg: 60, reps: 8, rir: 2 })).toBeCloseTo(60 * (1 + 10 / 30), 6);
    expect(e1rmWithRir({ weight_kg: 60, reps: 8, rir: null })).toBeCloseTo(60 * (1 + 8 / 30), 6);

    // Mismo peso y reps, pero RIR subió de 1 a 3 → progresó, NO está estancado
    const improvedRir = [
      [{ reps: 8, weight_kg: 60, rir: 3 }],
      [{ reps: 8, weight_kg: 60, rir: 2 }],
      [{ reps: 8, weight_kg: 60, rir: 1 }],
      [{ reps: 8, weight_kg: 60, rir: 1 }],
    ];
    expect(isStalled(improvedRir)).toBe(false);

    // Sin mejora en e1RM-RIR durante 3 sesiones tras la base → estancado
    const stalled = [
      [{ reps: 8, weight_kg: 60, rir: 1 }],
      [{ reps: 8, weight_kg: 60, rir: 1 }],
      [{ reps: 7, weight_kg: 60, rir: 2 }],
      [{ reps: 8, weight_kg: 60, rir: 2 }],
    ];
    expect(isStalled(stalled)).toBe(true);
  });

  it('nextGymPrescription inspecciona todas las series de last (ignora calentamiento y primer set nulo)', () => {
    // 1 serie de calentamiento con 20 kg + 3 series efectivas al tope con 40 kg → sube a 42.5 kg
    const withWarmup = [
      { reps: 12, weight_kg: 20, rir: 5 },
      { reps: 12, weight_kg: 40, rir: 3 },
      { reps: 12, weight_kg: 40, rir: 2 },
      { reps: 12, weight_kg: 40, rir: 2 },
    ];
    const rx = nextGymPrescription({ goal: 'mantener', place: 'barra', last: withWarmup, holdProgress: false });
    expect(rx).toMatchObject({ reps: 8, weight_kg: 42.5 });

    // Primera serie sin reps registradas, pero 3 series siguientes válidas
    const nullFirst = [
      { reps: null, weight_kg: null, rir: null },
      { reps: 10, weight_kg: 30, rir: 3 },
      { reps: 10, weight_kg: 30, rir: 3 },
      { reps: 10, weight_kg: 30, rir: 2 },
    ];
    const rx2 = nextGymPrescription({ goal: 'mantener', place: 'barra', last: nullFirst, holdProgress: false });
    expect(rx2).toMatchObject({ reps: 11, weight_kg: 30 });
  });

  it('weeklyEffectiveSetsByMuscle cuenta solo series con RIR <= 4 por grupo muscular', () => {
    const totals = weeklyEffectiveSetsByMuscle([
      { muscle_groups: ['Pecho', 'Tríceps'], sets: 3, rir: 2 },
      { muscle_groups: ['pecho'], sets: 2, rir: 5 }, // calentamiento (RIR > 4), excluido
      { muscle_groups: ['pecho'], sets: 3, rir: 4 }, // límite RIR <= 4, incluido
      { muscle_groups: ['espalda', 'Espalda'], sets: 4, rir: 1 }, // deduplicado
      { muscle_groups: ['pierna'], sets: 3, rir: null, rpe: 7 }, // sin RIR, RPE >= 6
      { muscle_groups: ['pierna'], sets: 2, rir: null, rpe: 4 }, // RPE < 6, excluido
    ]);
    expect(totals).toEqual({
      pecho: 6,
      triceps: 3,
      espalda: 4,
      pierna: 3,
    });
  });
});
