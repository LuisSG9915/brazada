import { it, expect } from 'vitest';
import { isTimedExercise, nextGymPrescription, nextWalkMinutes, swimVolumeFactor } from '../../src/shared/progression';

it('sin historial: inicio del rango, sin peso, sin nota', () => {
  expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last: null, holdProgress: false }))
    .toMatchObject({ reps: 8, weight_kg: null, progression_note: null });
});
it('todas las series en 10 reps con RIR 3 (mantener 8–12, RIR objetivo 2) sube a 11 con mismo peso', () => {
  const last = Array(3).fill({ reps: 10, weight_kg: 8, rir: 3 });
  expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: false }))
    .toMatchObject({ reps: 11, weight_kg: 8 });
});
it('en el tope (12) con margen sube peso: mancuernas +2 kg, barra +2.5 kg, y vuelve a 8', () => {
  const last = Array(3).fill({ reps: 12, weight_kg: 8, rir: 3 });
  const r = nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: false });
  expect(r).toMatchObject({ reps: 8, weight_kg: 10 });
  expect(r.progression_note).toBe('La vez pasada 3×12 con 8 kg y te sobraron 3 → 10 kg');
  expect(nextGymPrescription({ goal: 'mantener', place: 'barra', last: Array(3).fill({ reps: 12, weight_kg: 40, rir: 3 }), holdProgress: false }).weight_kg).toBe(42.5);
});
it('una serie incompleta: repite reps y peso', () => {
  const last = [{ reps: 10, weight_kg: 8, rir: 2 }, { reps: 10, weight_kg: 8, rir: 2 }, { reps: 7, weight_kg: 8, rir: 0 }];
  expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: false })).toMatchObject({ reps: 10, weight_kg: 8 });
});
it('RIR y peso nulos: solo sube reps si todas llegaron al tope; nunca inventa peso', () => {
  const r1 = nextGymPrescription({ goal: 'mantener', place: 'casa', last: Array(3).fill({ reps: 10, weight_kg: null, rir: null }), holdProgress: false });
  expect(r1).toMatchObject({ reps: 10, weight_kg: null });
  const r2 = nextGymPrescription({ goal: 'mantener', place: 'casa', last: Array(3).fill({ reps: 12, weight_kg: null, rir: null }), holdProgress: false });
  expect(r2).toMatchObject({ reps: 13, weight_kg: null });
});
it('lugar con peso en el tope pero sin peso registrado: no inventa peso', () => {
  const r = nextGymPrescription({ goal: 'mantener', place: 'barra', last: Array(3).fill({ reps: 12, weight_kg: null, rir: 3 }), holdProgress: false });
  expect(r).toMatchObject({ reps: 12, weight_kg: null, progression_note: null });
});
it('holdProgress repite lo último', () => {
  const last = Array(3).fill({ reps: 12, weight_kg: 8, rir: 3 });
  expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: true })).toMatchObject({ reps: 12, weight_kg: 8, progression_note: null });
});
it('caminata: +10 % sobre el promedio de las últimas, tope en minutos del día, redondeo a 5', () => {
  expect(nextWalkMinutes({ goal: 'perder', dayMinutes: 60, lastWalks: [{ duration_min: 40, rpe: 4 }, { duration_min: 40, rpe: null }], holdProgress: false }).minutes).toBe(45);
  expect(nextWalkMinutes({ goal: 'perder', dayMinutes: 45, lastWalks: [{ duration_min: 45, rpe: 4 }], holdProgress: false }).minutes).toBe(45);
});
it('caminata sin historial y ritmo', () => {
  expect(nextWalkMinutes({ goal: 'perder', dayMinutes: 30, lastWalks: [], holdProgress: false })).toMatchObject({ minutes: 30, pace: 'ligero' });
  expect(nextWalkMinutes({ goal: 'ganar', dayMinutes: 60, lastWalks: [], holdProgress: false })).toMatchObject({ minutes: 20, pace: 'suave' });
  const walks = [{ duration_min: 30, rpe: 3 }, { duration_min: 30, rpe: 4 }];
  expect(nextWalkMinutes({ goal: 'mantener', dayMinutes: 60, lastWalks: walks, holdProgress: false }).pace).toBe('rapido');
  expect(nextWalkMinutes({ goal: 'mantener', dayMinutes: 60, lastWalks: walks, holdProgress: true }).minutes).toBe(30);
});
it('natación: 1.05 si la última se completó con RPE ≤ objetivo; 1 si no hay datos o RPE alto', () => {
  expect(swimVolumeFactor({ last: { distance_m: 1500, rpe: 5, target_rpe: 6 }, holdProgress: false })).toBe(1.05);
  expect(swimVolumeFactor({ last: { distance_m: 1500, rpe: 8, target_rpe: 6 }, holdProgress: false })).toBe(1);
  expect(swimVolumeFactor({ last: null, holdProgress: false })).toBe(1);
  expect(swimVolumeFactor({ last: { distance_m: 1500, rpe: 5, target_rpe: 6 }, holdProgress: true })).toBe(1);
});

it('isTimedExercise: planchas (isométricos por tiempo) sí; el resto no', () => {
  expect(isTimedExercise({ id: 'ex_plancha', name: 'Plancha' })).toBe(true);
  expect(isTimedExercise({ id: 'ex_plancha_lateral', name: 'Plancha lateral' })).toBe(true);
  expect(isTimedExercise({ id: 'x', name: 'PLANCHA con apoyo' })).toBe(true);
  expect(isTimedExercise({ id: 'ex_lagartijas', name: 'Lagartijas' })).toBe(false);
  expect(isTimedExercise({ id: 'ex_press_inclinado', name: 'Press inclinado con mancuernas' })).toBe(false);
});
