import { describe, expect, it } from 'vitest';
import { needsLowImpact, strengthCatalog } from '../../src/shared/combined-session';
import { programBlocked } from '../../src/shared/programs';
import { deriveReadinessAndConstraints, shouldHoldProgress } from '../../src/shared/readiness';
import { checkinWorsened, stateChanged, unsafeItems } from '../../src/shared/suggestion-state';
import { buildRationaleEs, filterGymTemplates, isExerciseAllowed, minRirFor } from '../../src/shared/workout-templates';
import { seededCatalog } from '../helpers/catalog';

const day = (...pain: [string, number][]) =>
  deriveReadinessAndConstraints({
    date: '2026-12-21',
    workouts28d: [],
    yesterdayGymMuscles: [],
    wellness: { sleep_h: 8, pain_regions: JSON.stringify(pain.map(([region, level]) => ({ region, level }))) } as never,
  });
const catalog = seededCatalog();
const byId = new Map(catalog.map((e) => [e.id, e]));
const allowed = (id: string, c = day(['cuello', 5]).constraints) => isExerciseAllowed(byId.get(id)!, c);

describe('dolor de cuello', () => {
  it('4 o más: fuera lo que carga o jala el cuello, y menos esfuerzo', () => {
    const { constraints: c, readiness } = day(['cuello', 5]);
    expect(c.codes).toEqual(expect.arrayContaining(['cuidar_cuello', 'sin_mariposa']));
    expect(c.rpe_max).toBe(6);
    expect(c.volume_factor).toBe(0.8);
    expect(minRirFor(c)).toBe(3);
    expect(needsLowImpact(readiness, c)).toBe('dolor');
    for (const id of [
      'fx_Dumbbell_Shrug',
      'fx_Barbell_Shrug',
      'fx_Upright_Row_-_With_Bands',
      'ex_press_militar',
      'fx_Dumbbell_Shoulder_Press',
      'fx_Handstand_Push-Ups',
      'ex_sentadilla',
      'fx_Smith_Machine_Squat',
      'fx_Band_Good_Morning',
      'ex_crunch',
      'fx_Sit-Up',
      'fx_Air_Bike',
      'fx_Overhead_Slam',
      'ex_superman',
    ])
      expect(allowed(id), id).toBe(false);
    for (const id of ['fx_Dumbbell_Squat', 'ex_remo_mancuerna', 'fx_Dumbbell_Floor_Press', 'fx_Dead_Bug', 'ex_prensa'])
      expect(allowed(id), id).toBe(true);
  });

  it('ningún ejercicio por encima de la cabeza, con barra en la espalda o que jale el cuello queda fuera de la lista', () => {
    const c = day(['cuello', 5]).constraints;
    const risky =
      /press (militar|de hombro|arnold|cubano)|encogimiento|al ment[oó]n|sobre la cabeza|parada de manos|crunch|abdominales|bicicleta abdominal|navaja|thruster|turco|molino/i;
    const left = strengthCatalog(catalog, { pain: [] } as never, c).filter(
      (e) => risky.test(e.name) && !/crunch inverso/i.test(e.name) && isExerciseAllowed(e, c),
    );
    expect(left.map((e) => e.name)).toEqual([]);
  });

  it('2 o 3: solo quita lo más directo', () => {
    const c = day(['cuello', 3]).constraints;
    expect(c.codes).toEqual(['cuello_sensible']);
    expect(allowed('fx_Dumbbell_Shrug', c)).toBe(false);
    expect(allowed('ex_sentadilla', c)).toBe(false);
    expect(allowed('fx_Dumbbell_Shoulder_Press', c)).toBe(true);
    expect(c.labels_es.join()).toMatch(/Cuello sensible/);
  });

  it('nada de colgarse; jalón y remos sí', () => {
    const c = day(['cuello', 5]).constraints;
    const hang = /dominada|colgad|colgarse/i;
    expect(catalog.filter((e) => hang.test(e.name) && isExerciseAllowed(e, c)).map((e) => e.name)).toEqual([]);
    for (const id of ['ex_jalon_pecho', 'ex_remo_sentado']) expect(allowed(id, c), id).toBe(true);
  });

  it('todas las rutinas siguen completas y ninguna trae lo prohibido', () => {
    const { constraints: c } = day(['cuello', 5]);
    const list = filterGymTemplates(c, { mode: 'gym', duration_min: 45, goal: 'ganar' }, catalog);
    expect(list.length).toBeGreaterThan(2);
    for (const { resolved } of list)
      for (const e of resolved.gym_exercises!) {
        expect(allowed(e.exercise_id, c), e.name).toBe(true);
        expect(e.rir).toBeGreaterThanOrEqual(3);
      }
  });

  it('no se cuelga en el programa de dominada', () => {
    expect(programBlocked('primera_dominada', day(['cuello', 5]).constraints, ['cuello'])).toMatch(/cuello/);
    expect(programBlocked('primera_dominada', day().constraints)).toBeNull();
  });
});

describe('«otro» dolor', () => {
  it('4 o más: baja el esfuerzo sin quitar ejercicios de fuerza, y no sube pesos', () => {
    const { constraints: c, readiness } = day(['otro', 5]);
    expect(c).toMatchObject({ rpe_max: 6, volume_factor: 0.8 });
    expect(c.codes).toEqual(expect.arrayContaining(['dolor_general', 'hold_progress']));
    expect(shouldHoldProgress(c)).toBe(true);
    expect(minRirFor(c)).toBe(3);
    expect(allowed('ex_press_militar', c)).toBe(true);
    expect(needsLowImpact(readiness, c)).toBe('dolor');
    expect(c.labels_es.join()).toMatch(/cámbialo/);
  });
  it('3 o menos no cambia nada', () => {
    expect(day(['otro', 3]).constraints).toEqual(day().constraints);
  });
});

it.each(['cuello', 'otro'])('%s en 7 o más: solo recuperación, y sugiere consultar', (region) => {
  const { constraints: c, readiness } = day([region, 8]);
  expect(c.codes).toEqual(expect.arrayContaining(['solo_recuperacion', 'dolor_fuerte']));
  expect(c.rpe_max).toBe(4);
  expect(c.labels_es[0]).toMatch(/consulta a un profesional/);
  expect(buildRationaleEs(readiness, c, 'gym')).toMatch(/8\/10.*consulta a un profesional/);
});

it('anotarlo después rehace la rutina, y agravarse de 5 a 8 también', () => {
  expect(stateChanged(day(), day(['cuello', 5]))).toBe(true);
  expect(checkinWorsened(day(), day(['otro', 5]))).toBe(true);
  expect(checkinWorsened(day(['otro', 5]), day(['otro', 8]))).toBe(true);
  expect(checkinWorsened(day(['otro', 5]), day(['otro', 6]))).toBe(false);
});

it('en una rutina aceptada marca lo que no conviene', () => {
  const { readiness, constraints } = day(['cuello', 5]);
  const w = {
    kind: 'gym',
    gym_exercises: ['fx_Dumbbell_Shrug', 'fx_Dumbbell_Squat'].map((exercise_id) => ({
      exercise_id,
      name: exercise_id,
    })),
  };
  expect(unsafeItems(w as never, readiness, constraints, catalog).exercise_ids).toEqual(['fx_Dumbbell_Shrug']);
});
