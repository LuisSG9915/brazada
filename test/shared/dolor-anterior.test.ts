import { describe, expect, it } from 'vitest';
import { programBlocked } from '../../src/shared/programs';
import { withoutPain } from '../../src/shared/suggestion-state';
import { needsLowImpact, strengthCatalog } from '../../src/shared/combined-session';
import { buildSportWorkout } from '../../src/shared/day-builders';
import { addDays } from '../../src/shared/dates';
import { carriedPain, followUpPain, hasCheckinData, PAIN_REGIONS, withCarriedPain } from '../../src/shared/pain';
import { chooseAutoKind, deriveReadinessAndConstraints } from '../../src/shared/readiness';
import {
  buildDeterministicSuggestion,
  buildRationaleEs,
  isExerciseAllowed,
  type CatalogExercise,
} from '../../src/shared/workout-templates';
import { seededCatalog } from '../helpers/catalog';

const D = '2026-12-09';
const row = (daysAgo: number, over: Record<string, unknown>) => ({ local_date: addDays(D, -daysAgo), ...over });
const json = (region: string, level: number) => JSON.stringify([{ region, level }]);
const derive = (wellness: any) =>
  deriveReadinessAndConstraints({ date: D, wellness, workouts28d: [], yesterdayGymMuscles: [] });
const pain = (region: string, level: number) => derive({ pain_regions: json(region, level) });
const ex = (id: string, name: string, muscle: string) => ({
  id,
  name,
  muscle_groups: [muscle],
  place: 'casa',
  images: [],
});

describe('dolor de días anteriores', () => {
  const back = row(1, { pain_regions: json('espalda_baja', 8), soreness: 6 });
  it('sin respuesta de hoy sigue contando, aunque el reloj o el ánimo ya hayan creado el día', () => {
    expect(carriedPain([back], D)).toEqual({ date: '2026-12-08', regions: [{ region: 'espalda_baja', level: 8 }] });
    expect(carriedPain([row(0, { sleep_h: 8, mood: 4 }), back], D)?.date).toBe('2026-12-08');
    const today = { sleep_h: 8 };
    const { readiness, constraints } = derive(withCarriedPain(today, [back], D));
    expect(readiness.sleep_h).toBe(8);
    expect(chooseAutoKind(readiness, constraints, D, 'gym')).toBe('rest');
    expect(chooseAutoKind(derive(withCarriedPain(null, [back], D)).readiness, constraints, D, 'gym')).toBe('rest');
  });
  it('la escala de dolor muscular es otra pregunta: no da por curada una zona', () => {
    expect(carriedPain([row(0, { soreness: 2, pain_regions: null }), back], D)?.date).toBe('2026-12-08');
  });
  it('cualquier respuesta de hoy manda', () => {
    expect(carriedPain([row(0, { pain_regions: '[]' }), back], D)).toBeNull();
    expect(carriedPain([row(0, { pain_regions: json('cuello', 3) }), back], D)).toBeNull();
  });
  it('manda la última respuesta: si antier dolía y ayer no, no se arrastra', () => {
    expect(carriedPain([row(2, { pain_regions: json('cuello', 8) }), row(1, { pain_regions: '[]' })], D)).toBeNull();
  });
  it('las molestias leves, lo borrado y lo de hace más de 14 días no se arrastran', () => {
    expect(carriedPain([row(1, { pain_regions: json('cuello', 3) })], D)).toBeNull();
    expect(carriedPain([{ ...back, deleted_at: 'x' }], D)).toBeNull();
    expect(carriedPain([row(14, { pain_regions: json('cuello', 5) })], D)).not.toBeNull();
    expect(carriedPain([row(15, { pain_regions: json('cuello', 5) })], D)).toBeNull();
    expect(carriedPain([row(-1, { pain_regions: json('cuello', 5) })], D)).toBeNull();
  });
  it('la respuesta de un toque ajusta el nivel', () => {
    const at = (level: number, a: Parameters<typeof followUpPain>[1]) =>
      followUpPain([{ region: 'cuello', level }], a).map((p) => p.level);
    expect(at(8, 'nada')).toEqual([]);
    expect([at(8, 'mejor'), at(5, 'mejor')]).toEqual([[5], [3]]);
    expect([at(8, 'igual'), at(5, 'peor'), at(9, 'peor')]).toEqual([[8], [7], [9]]);
  });
});

it('una fila que solo trae dolor no es un check-in; el reloj o el ánimo sí cuentan', () => {
  expect(hasCheckinData({ local_date: D, pain_regions: '[]', source: 'manual', hooper: null })).toBe(false);
  expect(hasCheckinData(null)).toBe(false);
  expect(hasCheckinData({ sleep_h: 7 })).toBe(true);
  expect(hasCheckinData({ mood: 3 })).toBe(true);
});

it('al pasar el dolor se quita lo que venía de él y quedan los límites que solo ve el servidor', () => {
  const { constraints: c } = pain('espalda_baja', 8);
  const server = {
    ...c,
    codes: [...c.codes, 'descarga' as const],
    labels_es: [...c.labels_es, 'Semana de descarga'],
    volume_factor: 0.6,
  };
  const left = withoutPain(server, [{ region: 'espalda_baja', level: 8 }]);
  expect(left.codes).toEqual(['descarga']);
  expect(left.labels_es).toEqual(['Semana de descarga']);
  expect(left).toMatchObject({ volume_factor: 0.6, rpe_max: 6 });
  expect(withoutPain(c, [{ region: 'espalda_baja', level: 8 }])).toMatchObject({
    codes: [],
    volume_factor: 1,
    rpe_max: 9,
  });
  // Las señales del reloj no tienen código: con una nota queda un tope prudente.
  const watch = withoutPain({ ...c, biofeedback_notes: ['Tu VFC amaneció baja.'] }, [
    { region: 'espalda_baja', level: 8 },
  ]);
  expect(watch).toMatchObject({ volume_factor: 0.85, rpe_max: 6, biofeedback_notes: ['Tu VFC amaneció baja.'] });
});

it('el programa de dominada espera con dolor de muñeca o codo, y dice por qué', () => {
  const blocked = (region: string) => programBlocked('primera_dominada', pain(region, 5).constraints, [region]);
  expect(blocked('muneca_izq')).toMatch(/muñeca/);
  expect(blocked('codo_der')).toMatch(/codo/);
  expect(blocked('hombro_der')).toMatch(/hombro/);
  expect(programBlocked('cero_a_5k', pain('espalda_baja', 5).constraints, ['espalda_baja'])).toMatch(/espalda/);
});

describe('rutina completa con dolor medio', () => {
  const catalog = seededCatalog() as unknown as CatalogExercise[];
  for (const mode of ['gym', 'casa'] as const)
    for (const region of ['espalda_baja', 'muneca_izq', 'codo_der', 'cadera_izq'])
      it(`${mode} con ${region}: sale una rutina de 3 ejercicios o más`, () => {
        const d = pain(region, 5);
        const w = buildDeterministicSuggestion({
          date: D,
          ...d,
          prefs: {
            mode,
            duration_min: 45,
            goal: 'recomposicion',
            noSwimFallback: true,
            ...(mode === 'casa' ? { allowedPlaces: new Set(['casa']) } : {}),
          } as any,
          poolLengthM: 25,
          catalog: strengthCatalog(catalog, d.readiness, d.constraints, true),
        });
        if (process.env.VER) console.log(mode, region, w.gym_exercises?.map((e) => e.name).join('; '));
        expect(w.kind).toBe('gym');
        expect(w.gym_exercises!.length).toBeGreaterThanOrEqual(3);
      });
});

describe('dolor medio de espalda baja', () => {
  const { constraints: c } = pain('espalda_baja', 5);
  it('correr va suave y el fútbol se cambia por caminar', () => {
    expect(buildSportWorkout('carrera', 45, c).sport).toMatchObject({ intensity: 'suave' });
    expect(buildSportWorkout('futbol', 45, c).kind).toBe('walk');
  });
  it.each([
    ['ex_hip_thrust', 'Hip thrust', 'glúteo'],
    ['fx_Barbell_Glute_Bridge', 'Puente de glúteo con barra', 'glúteo'],
    ['ex_remo_barra', 'Remo con barra', 'espalda'],
    ['ex_kettlebell_swing', 'Swing con kettlebell', 'glúteo'],
    ['ex_press_militar', 'Press militar', 'hombro'],
    ['fx_Sit-Up', 'Abdominales completos', 'core'],
  ])('no propone %s', (id, name, m) => expect(isExerciseAllowed(ex(id, name, m), c)).toBe(false));
  it.each([
    ['fx_Butt_Lift_Bridge', 'Puente de glúteo', 'glúteo'],
    ['ex_bird_dog', 'Bird dog', 'core'],
    ['ex_remo_sentado', 'Remo sentado en polea', 'espalda'],
  ])('sí deja %s', (id, name, m) => expect(isExerciseAllowed(ex(id, name, m), c)).toBe(true));
});

describe('muñeca, codo y cadera', () => {
  const ok = (region: string, id: string, name: string, m: string) =>
    isExerciseAllowed(ex(id, name, m), pain(region, 5).constraints);
  it('muñeca: nada apoyado en las manos ni colgado', () => {
    expect(ok('muneca_der', 'ex_lagartijas', 'Lagartijas', 'pecho')).toBe(false);
    expect(ok('muneca_izq', 'ex_colgarse', 'Colgarse de la barra', 'espalda')).toBe(false);
    expect(ok('muneca_izq', 'ex_curl_biceps', 'Curl de bíceps con barra', 'bíceps')).toBe(false);
    expect(ok('muneca_izq', 'ex_plancha', 'Plancha', 'core')).toBe(true);
    expect(ok('muneca_izq', 'fx_Bodyweight_Squat', 'Sentadilla sin peso', 'cuádriceps')).toBe(true);
  });
  it('codo: sin curls, tríceps ni jalones con el brazo doblado', () => {
    expect(ok('codo_der', 'ex_curl_martillo', 'Curl martillo', 'bíceps')).toBe(false);
    expect(ok('codo_der', 'ex_ext_triceps', 'Extensión de tríceps en polea', 'tríceps')).toBe(false);
    expect(ok('codo_der', 'ex_dominadas', 'Dominadas', 'espalda')).toBe(false);
    expect(ok('codo_der', 'ex_jalon_pecho', 'Jalón al pecho', 'espalda')).toBe(false);
    expect(ok('codo_der', 'fx_Bodyweight_Squat', 'Sentadilla sin peso', 'cuádriceps')).toBe(true);
    expect(pain('codo_der', 5).constraints.codes).toEqual(expect.arrayContaining(['sin_paletas', 'pull_limitado']));
  });
  it('cadera: sin zancadas ni impacto, y caminar en vez de correr', () => {
    expect(ok('cadera_izq', 'ex_zancadas', 'Zancadas', 'cuádriceps')).toBe(false);
    expect(ok('cadera_izq', 'fx_Thigh_Abductor', 'Abducción de cadera en máquina', 'abductores')).toBe(false);
    expect(ok('cadera_izq', 'ex_remo_sentado', 'Remo sentado en polea', 'espalda')).toBe(true);
    const { readiness, constraints } = pain('cadera_izq', 5);
    expect(buildSportWorkout('carrera', 45, constraints).kind).toBe('walk');
    expect(needsLowImpact(readiness, constraints)).toBe('dolor_pierna');
    expect(constraints.codes).toContain('sin_pecho_patada_fuerte');
  });
  it('en 3 no quita ejercicios, en 7 toca descanso, y el motivo nombra la zona', () => {
    for (const [region, word] of [
      ['muneca_izq', 'muñeca'],
      ['codo_izq', 'codo'],
      ['cadera_izq', 'cadera'],
    ] as const) {
      expect(pain(region, 3).constraints).toEqual(derive(null).constraints);
      expect(pain(region, 7).constraints.codes).toContain('dolor_fuerte');
      const { readiness, constraints } = pain(region, 5);
      expect(buildRationaleEs(readiness, constraints, 'gym').toLowerCase()).toContain(`${word} en 5/10`);
      expect(PAIN_REGIONS).toContain(region);
    }
  });
});
