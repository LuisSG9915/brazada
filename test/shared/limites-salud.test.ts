import { describe, expect, it } from 'vitest';
import { buildSportWorkout } from '../../src/shared/day-builders';
import { withProfileCare, withTodayTraining } from '../../src/shared/day-limits';
import { needsLowImpact } from '../../src/shared/combined-session';
import { programBlocked } from '../../src/shared/programs';
import { chooseAutoKind, deriveReadinessAndConstraints } from '../../src/shared/readiness';
import { estimated1rm, startingReductions } from '../../src/shared/starting-weight';
import { checkinWorsened, stateChanged } from '../../src/shared/suggestion-state';
import {
  buildDeterministicSuggestion,
  buildRationaleEs,
  isExerciseAllowed,
  minRirFor,
  scaleGymSets,
} from '../../src/shared/workout-templates';

const D = '2026-12-09';
const day = (wellness: Record<string, unknown> | null = null) =>
  deriveReadinessAndConstraints({ date: D, wellness, workouts28d: [], yesterdayGymMuscles: [] });
const pain = (region: string, level: number) => day({ pain_regions: JSON.stringify([{ region, level }]) });
const base = () => day().constraints;
const ex = (id: string, name: string, muscle: string) => ({
  id,
  name,
  muscle_groups: [muscle],
  place: 'casa',
  images: [],
});

describe('dolor fuerte', () => {
  it.each(['espalda_baja', 'hombro_izq', 'rodilla_der', 'tobillo_izq', 'pantorrilla_der', 'cuello', 'otro'])(
    '%s en 7 o más: descanso, y sugiere consultar',
    (region) => {
      const { readiness, constraints: c } = pain(region, 7);
      expect(c.codes).toEqual(expect.arrayContaining(['dolor_fuerte', 'solo_recuperacion']));
      expect(c.rpe_max).toBe(4);
      expect(chooseAutoKind(readiness, c, D, 'gym')).toBe('rest');
      expect(buildRationaleEs(readiness, c, 'rest')).toMatch(/7\/10/);
      expect(pain(region, 6).constraints.codes).not.toContain('dolor_fuerte');
    },
  );
  it('si aun así pide correr, propone una caminata suave', () => {
    const w = buildSportWorkout('carrera', 45, pain('espalda_baja', 9).constraints);
    expect(w.kind).toBe('walk');
    expect(w.rationale_es).toMatch(/dolor fuerte/);
    expect(w.walk?.pace).toBe('suave');
  });
  it('con el hombro muy mal no se nada ni se carga el hombro, aunque lo pida', () => {
    const { readiness, constraints } = pain('hombro_izq', 9);
    const w = buildDeterministicSuggestion({
      date: D,
      readiness,
      constraints,
      prefs: { mode: 'swim', duration_min: 45 } as any,
      poolLengthM: 25,
      catalog: [],
    });
    expect(w.kind).toBe('rest');
    expect(w.rest_activities!.join()).not.toMatch(/agua/);
    expect(isExerciseAllowed(ex('ex_rot_externa', 'Rotación externa con liga', 'hombro'), constraints)).toBe(false);
    for (const [id, name] of [
      ['ex_plancha', 'Plancha'],
      ['ex_bird_dog', 'Bird dog'],
      ['ex_superman', 'Superman'],
      ['fx_Exercise_Ball_Pull-In', 'Rodillas al pecho en pelota'],
      ['fx_Butt-Ups', 'Elevación de cadera en antebrazos'],
      ['fx_Glute_Kickback', 'Patada de glúteo'],
    ] as const)
      expect([id, isExerciseAllowed(ex(id, name, 'core'), constraints)]).toEqual([id, false]);
  });
  it('con la pierna muy mal el descanso no manda a caminar', () => {
    const { readiness, constraints } = pain('rodilla_izq', 9);
    const w = buildDeterministicSuggestion({
      date: D,
      readiness,
      constraints,
      prefs: { mode: 'rest', duration_min: 45 } as any,
      poolLengthM: 25,
      catalog: [],
    });
    expect(w.rest_activities!.join()).not.toMatch(/Caminata/);
  });
});

describe('fatiga y dolor muscular', () => {
  const well = (fatigue: number, soreness: number) => day({ sleep_quality: 1, stress: 1, fatigue, soreness });
  it.each([
    [6, 1],
    [1, 7],
  ])('fatiga %i y dolor muscular %i: baja el esfuerzo y no sube pesos', (f, s) => {
    const { readiness, constraints: c } = well(f, s);
    expect(c.codes).toEqual(expect.arrayContaining(['cansancio', 'hold_progress']));
    expect(c.codes).not.toContain('solo_recuperacion');
    expect(c).toMatchObject({ rpe_max: 6, volume_factor: 0.8 });
    expect(minRirFor(c)).toBe(3);
    expect(buildRationaleEs(readiness, c, 'gym')).toMatch(/cansancio|dolor muscular/);
  });
  it('los dos al máximo: solo recuperación', () => {
    expect(well(7, 7).constraints.codes).toContain('solo_recuperacion');
  });
  it('en 5 no cambia nada', () => {
    expect(well(5, 5).constraints).toEqual(well(1, 1).constraints);
  });
  it('corregirlo rehace la rutina en los dos sentidos', () => {
    expect(checkinWorsened(well(1, 1), well(7, 1))).toBe(true);
    expect(stateChanged(well(7, 1), well(1, 1))).toBe(true);
  });
});

describe('condiciones de salud', () => {
  const care = (conditions: string[], age: number | null = 34) => withProfileCare(base(), { conditions, age });
  it('embarazo: moderado, sin acostarse, sin saltos, sin correr fuerte ni fútbol', () => {
    const c = care(['embarazo']);
    expect(c.rpe_max).toBe(5);
    expect(minRirFor(c)).toBe(3);
    expect(c.codes).toContain('hold_progress');
    expect(needsLowImpact(day().readiness, c)).toBe('salud');
    for (const [id, name, m] of [
      ['ex_press_banca', 'Press de banca', 'pecho'],
      ['ex_crunch', 'Abdominales crunch', 'core'],
      ['ex_superman', 'Superman', 'espalda baja'],
      ['fx_Butt_Lift_Bridge', 'Puente de glúteo', 'glúteo'],
      ['ex_hip_thrust', 'Hip thrust', 'glúteo'],
      ['ex_curl_femoral', 'Curl femoral', 'femoral'],
      ['fx_Star_Jump', 'Salto de estrella', 'cuádriceps'],
    ] as const)
      expect([id, isExerciseAllowed(ex(id, name, m), c)]).toEqual([id, false]);
    for (const [id, name, m] of [
      ['ex_pallof', 'Press Pallof', 'core'],
      ['ex_bird_dog', 'Bird dog', 'core'],
      ['ex_remo_sentado', 'Remo sentado en polea', 'espalda'],
      ['fx_Bodyweight_Squat', 'Sentadilla sin peso', 'cuádriceps'],
    ] as const)
      expect([id, isExerciseAllowed(ex(id, name, m), c)]).toEqual([id, true]);
    expect(buildSportWorkout('futbol', 60, c).kind).toBe('walk');
    expect(buildSportWorkout('carrera', 45, c).sport).toMatchObject({ intensity: 'suave', rpe: 4 });
    expect(programBlocked('cero_a_5k', c)).toMatch(/profesional de la salud/);
    expect(c.health_notes!.join()).toMatch(/embarazo/i);
  });
  it('hipertensión: moderado y sin aguantar la respiración, pero sí acostado', () => {
    const c = care(['hipertension']);
    expect(c.rpe_max).toBe(6);
    expect(minRirFor(c)).toBe(3);
    expect(isExerciseAllowed(ex('ex_press_banca', 'Press de banca', 'pecho'), c)).toBe(true);
    expect(isExerciseAllowed(ex('fx_Handstand_Push-Ups', 'Lagartijas en parada de manos', 'hombro'), c)).toBe(false);
    expect(c.health_notes!.join()).toMatch(/respiración/);
  });
  it.each(['diabetes', 'renal', 'tiroides'])('%s: solo un aviso, sin cambiar la rutina', (id) => {
    const { health_notes, ...rest } = care([id]);
    expect(health_notes).toHaveLength(1);
    expect(rest).toEqual(base());
  });
  it('lactancia y sin condiciones no cambian nada', () => {
    expect(care(['lactancia'])).toEqual(base());
    expect(care([], null)).toEqual(base());
  });
  it('ni los códigos ni las etiquetas nombran la condición: van a la IA', () => {
    const c = care(['embarazo', 'hipertension', 'diabetes']);
    expect(JSON.stringify([c.codes, c.labels_es, c.biofeedback_notes])).not.toMatch(
      /embaraz|hipertens|diabet|presi[oó]n/i,
    );
  });
  it('el motivo no dice «buen ritmo» y marcarla después rehace la rutina', () => {
    const { readiness } = day({ sleep_h: 8, sleep_quality: 1, fatigue: 1, stress: 1, soreness: 1 });
    const c = care(['embarazo']);
    expect(buildRationaleEs(readiness, c, 'gym')).toMatch(/perfil/);
    expect(stateChanged(day(), { readiness, constraints: c })).toBe(true);
    expect(stateChanged({ readiness, constraints: c }, day())).toBe(true);
  });
});

describe('edad', () => {
  const care = (age: number | null) => withProfileCare(base(), { conditions: [], age });
  const oneRm = (c: ReturnType<typeof base>) =>
    estimated1rm('ex_jalon_pecho', {
      date: D,
      lifts: [],
      bodyKg: 75,
      sex: 'M',
      beginner: true,
      reduce: startingReductions(c, day().readiness),
    })!;
  it.each([15, 70])('%i años: más reserva y pesos iniciales más bajos', (age) => {
    expect(minRirFor(care(age))).toBe(3);
    expect(oneRm(care(age))).toBeLessThan(oneRm(base()));
  });
  it('desde los 65 sin saltos; antes de los 18 sí', () => {
    expect(needsLowImpact(day().readiness, care(65))).toBe('salud');
    expect(needsLowImpact(day().readiness, care(15))).toBeNull();
  });
  it.each([18, 64, null])('%p: sin cambios', (age) => expect(care(age)).toEqual(base()));
});

describe('lo entrenado hoy', () => {
  const today = (...rows: Record<string, unknown>[]) =>
    withTodayTraining(base(), rows.map((r) => ({ local_date: D, kind: 'other', ...r })) as any, D);
  it('una sesión media suaviza la siguiente sin mandar a descansar', () => {
    const c = today({ duration_min: 60, rpe: 7 });
    expect(c.codes).toContain('entreno_hoy');
    expect(c).toMatchObject({ rpe_max: 6, volume_factor: 0.8 });
    expect(minRirFor(c)).toBe(3);
    expect(scaleGymSets(4, 45, c)).toBe(3);
    expect(chooseAutoKind(day().readiness, c, D, 'gym')).toBe('gym');
  });
  it('90 min muy duros: descanso', () => {
    const c = today({ duration_min: 90, rpe: 9 });
    expect(c.codes).toEqual(expect.arrayContaining(['entreno_fuerte_hoy', 'solo_recuperacion']));
    expect(chooseAutoKind(day().readiness, c, D, 'gym')).toBe('rest');
    expect(buildRationaleEs(day().readiness, c, 'rest')).toMatch(/hoy ya entrenaste fuerte/);
  });
  it('una caminata larga suaviza, pero nunca manda a descansar', () => {
    const c = today({ duration_min: 200, activity: 'caminata', rpe: 5, load_srpe: 1000 });
    expect(c.codes).toContain('entreno_hoy');
    expect(c.codes).not.toContain('entreno_fuerte_hoy');
  });
  it('una caminata, o entrenos de otro día, no cuentan', () => {
    expect(today({ duration_min: 60, activity: 'caminata' })).toEqual(base());
    expect(withTodayTraining(base(), [{ local_date: '2026-12-08', kind: 'gym', duration_min: 90, rpe: 9 }], D)).toEqual(
      base(),
    );
  });
});
