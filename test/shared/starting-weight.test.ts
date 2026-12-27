import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { LOAD, withStartingWeights, type LiftLog, type StartingContext } from '../../src/shared/starting-weight';
import { homeGear, pairs } from '../helpers/gear';
import type { SuggestedGymExercise, SuggestedWorkout } from '../../src/shared/workout-templates';

const DATE = '2026-12-23';
const calm = { hold: false, pain: false, shortSleep: false, deload: false };
const man: StartingContext = { date: DATE, lifts: [], bodyKg: 80, sex: 'M', beginner: true, reduce: calm };
const log = (
  exercise_id: string,
  date: string,
  weight_kg: number | null,
  reps = 10,
  rir: number | null = 2,
): LiftLog => ({ exercise_id, date, sets: Array(3).fill({ reps, weight_kg, rir }) });
const one = (id: string, ctx: Partial<StartingContext> = {}, ex: Partial<SuggestedGymExercise> = {}) => {
  const w = {
    kind: 'gym',
    gym_exercises: [
      { exercise_id: id, name: id, images: [], sets: 3, reps: 10, rir: 2, rest_s: 60, weight_kg: null, ...ex },
    ],
  };
  return withStartingWeights(w as unknown as SuggestedWorkout, { ...man, ...ctx }).gym_exercises![0];
};
const est = (...a: Parameters<typeof one>) => one(...a).est_weight_kg;

it('sin historial: sale del peso corporal y no toca weight_kg', () => {
  expect(one('ex_press_banca')).toMatchObject({ est_weight_kg: 32.5, weight_kg: null });
});
it('sexo sin dato usa el factor prudente; con más experiencia sube', () => {
  expect(est('ex_prensa', { sex: null })).toBe(est('ex_prensa', { sex: 'F' }));
  expect(est('ex_prensa', { sex: 'F' })!).toBeLessThan(est('ex_prensa')!);
  expect(est('ex_prensa', { beginner: false })!).toBeGreaterThan(est('ex_prensa')!);
});
it('por debajo de la barra vacía no hay número', () => {
  expect(est('ex_press_banca', { sex: 'F', bodyKg: 55 })).toBeUndefined();
});
it('sin peso corporal ni historial no hay número', () => {
  expect(est('ex_prensa', { bodyKg: null })).toBeUndefined();
});
it('peso corporal muy alto no sigue subiendo', () => {
  expect(est('ex_prensa', { bodyKg: 160 })).toBe(est('ex_prensa', { bodyKg: 100 }));
});
it('mismo ejercicio antiguo: siempre baja respecto del último peso usado', () => {
  expect(est('ex_press_banca', { lifts: [log('ex_press_banca', '2026-09-24', 40)] })).toBe(32.5);
  expect(est('ex_press_banca', { lifts: [log('ex_press_banca', '2026-09-24', 40, 25)] }, { reps: 6 })).toBe(32.5);
});
it('mismo ejercicio reciente: usa su último peso, sin descuento por tiempo', () => {
  expect(est('ex_press_banca', { bodyKg: null, lifts: [log('ex_press_banca', '2026-12-16', 40)] })).toBe(40);
  expect(est('ex_curl_martillo', { lifts: [log('ex_curl_martillo', '2026-12-16', 8)] })).toBe(8);
});
it('último registro sin peso: no se adivina', () => {
  expect(est('ex_press_banca', { lifts: [log('ex_press_banca', '2026-12-16', null)] })).toBeUndefined();
});
it('ejercicio parecido: convierte; hacia barra libre no pasa de lo que daría el peso corporal', () => {
  // 1RM 84 × (0.2 ÷ 0.6) × 0.8 = 22.4; ÷ 1.4 = 16
  expect(est('ex_press_inclinado', { lifts: [log('ex_press_banca', '2026-12-16', 60)] })).toBe(16);
  // Mancuernas anotadas como total (60 = 2 × 30): sin tope saldrían 130 kg en barra.
  expect(est('ex_press_banca', { lifts: [log('fx_Dumbbell_Bench_Press', '2026-12-16', 60)] })).toBe(32.5);
});
it('entre parecidos gana el más reciente', () => {
  const lifts = [log('fx_Machine_Bench_Press', '2026-11-01', 100), log('ex_press_banca', '2026-12-16', 60)];
  expect(est('ex_press_inclinado', { lifts })).toBe(16);
});
it('sin peso corporal solo convierte con el mismo equipo y la misma forma de contar, nunca desde «cada una»', () => {
  const lifts = [log('fx_Dumbbell_Bench_Press', '2026-12-16', 20)];
  expect(est('ex_press_banca', { bodyKg: null, lifts })).toBeUndefined();
  expect(est('ex_press_inclinado', { bodyKg: null, lifts })).toBeUndefined();
  expect(est('ex_sentadilla', { bodyKg: null, lifts: [log('ex_prensa', '2026-12-16', 200)] })).toBeUndefined();
  expect(est('fx_Front_Barbell_Squat', { bodyKg: null, lifts: [log('ex_sentadilla', '2026-12-16', 100)] })).toBe(62.5);
});
it('cada aviso del día baja el peso, con piso de 0.7', () => {
  const all = { hold: true, pain: true, shortSleep: true, deload: true };
  expect(est('ex_prensa')).toBe(70);
  expect(est('ex_prensa', { reduce: { ...calm, pain: true } })).toBe(65);
  expect(est('ex_prensa', { reduce: all })).toBe(50);
});
it('con peso de la progresión, planchas, peso corporal o equipo sin referencia no hay estimación', () => {
  expect(est('ex_press_banca', {}, { weight_kg: 40 })).toBeUndefined();
  for (const id of ['ex_plancha', 'ex_dominadas', 'ex_lagartijas', 'fx_Smith_Machine_Squat', 'own_123'])
    expect(est(id)).toBeUndefined();
});
it('recalcula: quita una estimación anterior que ya no aplica', () => {
  expect(one('ex_press_banca', { bodyKg: null }, { est_weight_kg: 30 })).not.toHaveProperty('est_weight_kg');
});
it('todo ejercicio con proporción existe en el catálogo', () => {
  const sql = readdirSync('migrations')
    .map((f) => readFileSync(`migrations/${f}`, 'utf8'))
    .join('\n');
  expect(Object.keys(LOAD).filter((id) => !sql.includes(`'${id}'`))).toEqual([]);
});

it('el swing no sirve de referencia para otros ejercicios', () => {
  expect(est('ex_peso_muerto', { lifts: [log('ex_kettlebell_swing', '2026-12-16', 24, 20)] })).toBe(
    est('ex_peso_muerto'),
  );
});
it('una serie larga no infla la conversión: cuenta como de 12', () => {
  const at = (reps: number) =>
    est('ex_press_banca', { lifts: [log('fx_Barbell_Incline_Bench_Press_-_Medium_Grip', '2026-12-16', 25, reps, 0)] });
  expect(at(30)).toBe(at(12));
});
it('un parecido antiguo también baja', () => {
  const at = (date: string) => est('ex_press_inclinado', { lifts: [log('ex_press_banca', date, 60)] })!;
  expect(at('2024-12-16')).toBeLessThan(at('2026-12-16'));
});
it('dos parecidos el mismo día dan lo mismo en cualquier orden: gana el mismo equipo y luego lo más bajo', () => {
  const day = '2026-12-16';
  for (const [target, a, b] of [
    ['ex_sentadilla', log('ex_prensa', day, 160), log('ex_sentadilla_goblet', day, 12)],
    ['ex_press_inclinado', log('ex_press_banca', day, 60), log('fx_Dumbbell_Bench_Press', day, 14)],
    ['fx_Front_Barbell_Squat', log('ex_sentadilla', day, 60), log('ex_prensa', day, 160)],
  ] as const)
    expect(est(target, { lifts: [a, b] })).toBe(est(target, { lifts: [b, a] }));
  expect(
    est('ex_press_inclinado', { lifts: [log('ex_press_banca', day, 60), log('fx_Dumbbell_Bench_Press', day, 14)] }),
  ).toBe(10);
});
it('desde el propio registro: marca el origen y respeta el peso exacto, también barras ligeras', () => {
  const ex = one('ex_curl_martillo', { lifts: [log('ex_curl_martillo', '2026-12-16', 4.54)] });
  expect(ex).toMatchObject({ est_weight_kg: 4.54, est_from_log: true });
  expect(est('ex_curl_biceps', { lifts: [log('ex_curl_biceps', '2026-12-16', 15)] })).toBe(15);
  expect(one('ex_curl_martillo')).not.toHaveProperty('est_from_log');
});

/* ── Con los pesos que hay en casa ── */
// Press con mancuernas, hombre de 80 kg: 1RM 17.6, y para 10 repeticiones con 2 en reserva, 12.5 kg.
const PRESS = 'fx_Dumbbell_Bench_Press';
const at = (...kg: [number, 1 | 2][]) => ({ gear: homeGear({ bench: 'plano', dumbbells: pairs(...kg) }) });

it('inventario: el más pesado que no pase de la estimación, tal cual', () => {
  expect(one(PRESS, at([5, 2], [9.07, 2], [15, 2]))).toMatchObject({
    est_weight_kg: 9.07,
    exact_weight: true,
    reps: 10,
  });
  expect(one(PRESS, at([5, 2], [12, 1], [15, 2])).est_weight_kg).toBe(5);
});
it('inventario: si todos pesan más, el más ligero con las repeticiones que alcanzan', () => {
  // 30 × (17.6 ÷ 13.5 − 1) − 2 = 7.1
  expect(one(PRESS, at([13.5, 2]))).toMatchObject({ est_weight_kg: 13.5, reps: 7 });
  expect(one(PRESS, at([15, 2])).est_weight_kg).toBeUndefined();
});
it('inventario: abrir la rutina varias veces no sigue bajando', () => {
  const ctx = { ...man, ...at([13.5, 2]) };
  const w = { kind: 'gym', gym_exercises: [one(PRESS)] } as unknown as SuggestedWorkout;
  const once = withStartingWeights(w, ctx);
  expect(withStartingWeights(withStartingWeights(once, ctx), ctx)).toEqual(once);
  const better = withStartingWeights(once, { ...ctx, gear: at([10, 2]).gear });
  expect(better.gym_exercises![0]).toMatchObject({ est_weight_kg: 10, reps: 10 });
});
it('inventario: en una rutina propia no se cambian las repeticiones', () => {
  const w = { kind: 'gym', gym_exercises: [one(PRESS)] } as unknown as SuggestedWorkout;
  const out = withStartingWeights(w, { ...man, ...at([13.5, 2]) }, { keepReps: true }).gym_exercises![0]!;
  expect(out).toMatchObject({ est_weight_kg: 13.5, reps: 10 });
});
it('inventario: su último peso del gimnasio baja al que hay', () => {
  const lifts = [log(PRESS, '2026-12-16', 14)];
  expect(one(PRESS, { ...at([5, 2], [12, 2]), lifts }).est_weight_kg).toBe(12);
});
it('inventario sin pesos capturados: igual que siempre', () => {
  expect(one(PRESS, { gear: homeGear({ bench: 'plano' }) })).toEqual(one(PRESS));
});
