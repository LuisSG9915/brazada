import { it, expect } from 'vitest';
import { addDays } from '../../src/shared/dates';
import {
  chooseAutoKind,
  computeAcwr,
  deriveReadinessAndConstraints,
  parsePainRegions,
  type WorkoutHistoryRow,
} from '../../src/shared/readiness';

const D = '2026-12-10';

it('parsePainRegions filtra niveles <= 0 e ignora JSON inválido', () => {
  expect(parsePainRegions(null)).toEqual([]);
  expect(parsePainRegions('mal json')).toEqual([]);
  expect(parsePainRegions(JSON.stringify([
    { region: 'hombro_der', level: 3 },
    { region: 'cuello', level: 0 },
  ]))).toEqual([{ region: 'hombro_der', level: 3 }]);
});

it('computeAcwr devuelve null con < 14 días de historial o carga crónica baja', () => {
  const shortHistory: WorkoutHistoryRow[] = [
    { local_date: addDays(D, -1), kind: 'swim', duration_min: 60, rpe: 8, load_srpe: 480 },
    { local_date: addDays(D, -3), kind: 'swim', duration_min: 60, rpe: 8, load_srpe: 480 },
  ];
  expect(computeAcwr(shortHistory, D).acwr).toBeNull();

  const lowChronic: WorkoutHistoryRow[] = [
    { local_date: addDays(D, -20), kind: 'swim', duration_min: 20, rpe: 3, load_srpe: 60 },
    { local_date: addDays(D, -1), kind: 'swim', duration_min: 20, rpe: 3, load_srpe: 60 },
  ];
  expect(computeAcwr(lowChronic, D).acwr).toBeNull();
});

it('computeAcwr calcula la razón aguda/crónica correctamente con 28 días de datos', () => {
  const history: WorkoutHistoryRow[] = [];
  // Semanas -4, -3, -2: 2 sesiones por semana de 200 u.a. -> 400/semana
  for (const offset of [-25, -22, -18, -15, -11, -8]) {
    history.push({ local_date: addDays(D, offset), kind: 'swim', duration_min: 40, rpe: 5, load_srpe: 200 });
  }
  // Últimos 7 días: 4 sesiones de 300 u.a. -> 1200 agudo; suma 28d = 2400 -> crónica = 600; ACWR = 2.0
  for (const offset of [-7, -5, -3, -1]) {
    history.push({ local_date: addDays(D, offset), kind: 'swim', duration_min: 50, rpe: 6, load_srpe: 300 });
  }
  const res = computeAcwr(history, D);
  expect(res.acute_7d).toBe(1200);
  expect(res.chronic_28d).toBe(600);
  expect(res.acwr).toBe(2);
});

it('sueño < 6 h o Hooper >= 20 activan solo_recuperacion (RPE <= 4, volumen 0.7)', () => {
  const lowSleep = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 5.5, sleep_quality: 3, fatigue: 3, stress: 3, soreness: 3 },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  expect(lowSleep.constraints.codes).toContain('solo_recuperacion');
  expect(lowSleep.constraints.rpe_max).toBe(4);
  expect(lowSleep.constraints.volume_factor).toBe(0.7);

  const highHooper = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 7.5, sleep_quality: 5, fatigue: 6, stress: 5, soreness: 5 },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  expect(highHooper.readiness.hooper).toBe(21);
  expect(highHooper.constraints.codes).toContain('solo_recuperacion');
});

it('dolor de hombro 2-3 vs >= 4, rodilla >= 4, espalda baja >= 4 y gym de pecho ayer', () => {
  const mildShoulder = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 7.5, pain_regions: JSON.stringify([{ region: 'hombro_der', level: 3 }]) },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  expect(mildShoulder.constraints.codes).toContain('sin_paletas');
  expect(mildShoulder.constraints.codes).not.toContain('sin_mariposa');
  expect(mildShoulder.constraints.volume_factor).toBe(0.9);

  const severeShoulder = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 7.5, pain_regions: JSON.stringify([{ region: 'hombro_izq', level: 5 }]) },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  expect(severeShoulder.constraints.codes).toEqual(
    expect.arrayContaining(['sin_paletas', 'sin_mariposa', 'pull_limitado', 'sin_empuje_hombro']),
  );

  const kneeAndBack = deriveReadinessAndConstraints({
    date: D,
    wellness: {
      sleep_h: 7.5,
      pain_regions: JSON.stringify([
        { region: 'rodilla_der', level: 4 },
        { region: 'espalda_baja', level: 4 },
      ]),
    },
    workouts28d: [],
    yesterdayGymMuscles: ['pecho', 'tríceps'],
  });
  expect(kneeAndBack.constraints.codes).toEqual(
    expect.arrayContaining(['sin_pecho_patada_fuerte', 'sin_impacto_pierna', 'sin_mariposa', 'sin_carga_axial', 'sin_paletas', 'evitar_pecho_hombro']),
  );
});

it('3 días seguidos con RPE >= 7 sugiere descanso y chooseAutoKind devuelve rest', () => {
  const workouts: WorkoutHistoryRow[] = [
    { local_date: addDays(D, -3), kind: 'swim', duration_min: 50, rpe: 8 },
    { local_date: addDays(D, -2), kind: 'gym', duration_min: 45, rpe: 7 },
    { local_date: addDays(D, -1), kind: 'swim', duration_min: 55, rpe: 9 },
  ];
  const { readiness, constraints } = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 7.2 },
    workouts28d: workouts,
    yesterdayGymMuscles: [],
  });
  expect(readiness.high_rpe_streak).toBe(3);
  expect(constraints.codes).toContain('sugerir_descanso');
  expect(chooseAutoKind(readiness, constraints, D)).toBe('rest');
});

it('chooseAutoKind alterna a gym si ayer nadó y tiene historial de gym', () => {
  const workouts: WorkoutHistoryRow[] = [
    { local_date: addDays(D, -4), kind: 'gym', duration_min: 40, rpe: 6 },
    { local_date: addDays(D, -1), kind: 'swim', duration_min: 45, rpe: 5, distance_m: 1600 },
  ];
  const { readiness, constraints } = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 7.5 },
    workouts28d: workouts,
    yesterdayGymMuscles: [],
  });
  expect(chooseAutoKind(readiness, constraints, D)).toBe('gym');
});
