import { describe, it, expect } from 'vitest';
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
  expect(
    parsePainRegions(
      JSON.stringify([
        { region: 'hombro_der', level: 3 },
        { region: 'cuello', level: 0 },
      ]),
    ),
  ).toEqual([{ region: 'hombro_der', level: 3 }]);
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
  for (const offset of [-28, -22, -18, -15, -11, -8]) {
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
    expect.arrayContaining([
      'sin_pecho_patada_fuerte',
      'sin_impacto_pierna',
      'sin_mariposa',
      'sin_carga_axial',
      'sin_paletas',
      'evitar_pecho_hombro',
    ]),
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

it('sin datos de biofeedback del reloj el comportamiento previo queda intacto', () => {
  const res = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 7.5, sleep_quality: 2, fatigue: 2, stress: 2, soreness: 2 },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  expect(res.constraints.volume_factor).toBe(1);
  expect(res.constraints.rpe_max).toBe(9);
  expect(res.biofeedback_notes).toEqual([]);
  expect(res.constraints.biofeedback_notes).toEqual([]);
});

it('biofeedback objetivo modula volumen, rpe_max y genera notas en español', () => {
  const lowHrv = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 7.5 },
    workouts28d: [],
    yesterdayGymMuscles: [],
    hrv_ms: 42,
    hrv_range: { lo: 50, hi: 75 },
  });
  expect(lowHrv.constraints.volume_factor).toBe(0.85);
  expect(lowHrv.constraints.rpe_max).toBe(7);
  expect(lowHrv.biofeedback_notes).toHaveLength(1);
  expect(lowHrv.biofeedback_notes[0]).toMatch(/VFC.*15 %/);

  const highRhr = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 7.5 },
    workouts28d: [],
    yesterdayGymMuscles: [],
    resting_hr: 66,
    rhr_range: { lo: 50, hi: 60 },
  });
  expect(highRhr.constraints.volume_factor).toBe(0.9);
  expect(highRhr.constraints.rpe_max).toBe(7);
  expect(highRhr.biofeedback_notes[0]).toMatch(/pulso en reposo.*10 %/);

  const poorSleepScore = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 7.0 },
    workouts28d: [],
    yesterdayGymMuscles: [],
    sleep_score: 52,
  });
  expect(poorSleepScore.constraints.volume_factor).toBe(0.85);
  expect(poorSleepScore.constraints.rpe_max).toBe(6);
  expect(poorSleepScore.biofeedback_notes[0]).toMatch(/calidad de sueño.*52\/100/);

  const heavyRecovery = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 7.5 },
    workouts28d: [],
    yesterdayGymMuscles: [],
    recovery_h: 36,
    last_aerobic_te: 4.3,
  });
  expect(heavyRecovery.constraints.volume_factor).toBe(0.8);
  expect(heavyRecovery.constraints.rpe_max).toBe(6);
  expect(heavyRecovery.biofeedback_notes[0]).toMatch(/36 h.*20 %/);

  // Múltiples señales respetan el piso y no alteran señales normales
  const multi = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 5.5 }, // ya activa solo_recuperacion (0.7, rpe 4)
    workouts28d: [],
    yesterdayGymMuscles: [],
    hrv_ms: 40,
    hrv_range: { lo: 50, hi: 75 },
    resting_hr: 68,
    rhr_range: { lo: 50, hi: 60 },
    sleep_score: 48,
    recovery_h: 30,
  });
  expect(multi.constraints.volume_factor).toBe(0.7);
  expect(multi.constraints.rpe_max).toBe(4);
  expect(multi.biofeedback_notes).toHaveLength(4);

  const normalWatch = deriveReadinessAndConstraints({
    date: D,
    wellness: { sleep_h: 7.5 },
    workouts28d: [],
    yesterdayGymMuscles: [],
    hrv_ms: 62,
    hrv_range: { lo: 50, hi: 75 },
    resting_hr: 55,
    rhr_range: { lo: 50, hi: 60 },
    sleep_score: 82,
    recovery_h: 12,
    last_aerobic_te: 3.1,
  });
  expect(normalWatch.constraints.volume_factor).toBe(1);
  expect(normalWatch.constraints.rpe_max).toBe(9);
  expect(normalWatch.biofeedback_notes).toEqual([]);
});

it('tobillo o pantorrilla >= 4 evita impacto sin limitar la patada de pecho', () => {
  for (const region of ['tobillo_izq', 'tobillo_der', 'pantorrilla_izq', 'pantorrilla_der']) {
    const codes = (level: number) =>
      deriveReadinessAndConstraints({
        date: D,
        workouts28d: [],
        yesterdayGymMuscles: [],
        wellness: { pain_regions: JSON.stringify([{ region, level }]) } as any,
      }).constraints.codes;
    expect(codes(4)).toContain('sin_impacto_pierna');
    expect(codes(4)).not.toContain('sin_pecho_patada_fuerte');
    expect(codes(3)).not.toContain('sin_impacto_pierna');
  }
});

describe('quien empieza y entrena siempre igual no recibe aviso de carga alta', () => {
  const acwrHigh = (history: WorkoutHistoryRow[], date: string) =>
    deriveReadinessAndConstraints({
      date,
      wellness: null,
      workouts28d: history.filter((w) => w.local_date < date && w.local_date >= addDays(date, -28)),
      yesterdayGymMuscles: [],
    }).constraints.codes.includes('acwr_alto');
  const start = '2026-09-07'; // lunes
  const every = (weekdays: number[], load: (week: number) => number): WorkoutHistoryRow[] =>
    Array.from({ length: 42 }, (_, i) => i)
      .filter((i) => weekdays.includes(i % 7))
      .map((i) => ({
        local_date: addDays(start, i),
        kind: 'gym' as const,
        duration_min: 45,
        rpe: 6,
        load_srpe: load(Math.floor(i / 7)),
      }));
  it.each([
    ['2', [0, 3]],
    ['3', [0, 2, 4]],
    ['5', [0, 1, 2, 3, 4]],
    ['7', [0, 1, 2, 3, 4, 5, 6]],
  ])('%s sesiones por semana, seis semanas', (_n, weekdays) => {
    const history = every(weekdays, () => 270);
    expect(Array.from({ length: 42 }, (_, i) => addDays(start, i)).filter((d) => acwrHigh(history, d))).toEqual([]);
  });
  it('un salto real sí avisa', () => {
    expect(
      acwrHigh(
        every([0, 2, 4], (w) => (w === 0 ? 270 : 620)),
        addDays(start, 14),
      ),
    ).toBe(true);
  });
});
