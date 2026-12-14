import { describe, it, expect } from 'vitest';
import { isTimedExercise, nextGymPrescription, nextWalkMinutes, swimVolumeFactor, needsDeload, isStalled } from '../../src/shared/progression';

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
it('RIR nulo con al menos range.sets series completas: sube +1 rep hasta el tope y luego sube peso sin inventarlo', () => {
  const r1 = nextGymPrescription({ goal: 'mantener', place: 'casa', last: Array(3).fill({ reps: 10, weight_kg: null, rir: null }), holdProgress: false });
  expect(r1).toMatchObject({ reps: 11, weight_kg: null, progression_note: 'La vez pasada 3×10 → 11 reps' });
  const r2 = nextGymPrescription({ goal: 'mantener', place: 'casa', last: Array(3).fill({ reps: 12, weight_kg: null, rir: null }), holdProgress: false });
  expect(r2).toMatchObject({ reps: 13, weight_kg: null });
  const wMid = nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last: Array(3).fill({ reps: 10, weight_kg: 8, rir: null }), holdProgress: false });
  expect(wMid).toMatchObject({ reps: 11, weight_kg: 8, progression_note: 'La vez pasada 3×10 con 8 kg → 11 reps' });
  const wTop = nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last: Array(3).fill({ reps: 12, weight_kg: 8, rir: null }), holdProgress: false });
  expect(wTop).toMatchObject({ reps: 8, weight_kg: 10, progression_note: 'La vez pasada 3×12 con 8 kg → 10 kg' });
});
it('menos de range.sets series válidas no dispara progresión ni subida de peso', () => {
  // mantener exige 3 series; 2 series en el tope con buen RIR no suben peso
  const tooFewWeight = nextGymPrescription({ goal: 'mantener', place: 'barra', last: Array(2).fill({ reps: 12, weight_kg: 40, rir: 3 }), holdProgress: false });
  expect(tooFewWeight).toMatchObject({ reps: 12, weight_kg: 40, progression_note: null });
  // mantener con RIR nulo y solo 2 series tampoco progresa reps
  const tooFewNoRir = nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last: Array(2).fill({ reps: 10, weight_kg: 8, rir: null }), holdProgress: false });
  expect(tooFewNoRir).toMatchObject({ reps: 10, weight_kg: 8, progression_note: null });
  // ganar exige 4 series; 3 series no suben peso, 4 sí
  const ganar3 = nextGymPrescription({ goal: 'ganar', place: 'barra', last: Array(3).fill({ reps: 12, weight_kg: 50, rir: 2 }), holdProgress: false });
  expect(ganar3).toMatchObject({ reps: 12, weight_kg: 50, progression_note: null });
  const ganar4 = nextGymPrescription({ goal: 'ganar', place: 'barra', last: Array(4).fill({ reps: 12, weight_kg: 50, rir: null }), holdProgress: false });
  expect(ganar4).toMatchObject({ reps: 6, weight_kg: 52.5 });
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

it('máquinas (+5 kg) y poleas (+2.5 kg) conservan y suben el peso registrado', () => {
  const maq = nextGymPrescription({ goal: 'mantener', place: 'maquinas', last: Array(3).fill({ reps: 12, weight_kg: 40, rir: 3 }), holdProgress: false });
  expect(maq).toMatchObject({ reps: 8, weight_kg: 45 });
  expect(maq.progression_note).toBe('La vez pasada 3×12 con 40 kg y te sobraron 3 → 45 kg');
  const pol = nextGymPrescription({ goal: 'mantener', place: 'poleas', last: Array(3).fill({ reps: 12, weight_kg: 20, rir: 3 }), holdProgress: false });
  expect(pol).toMatchObject({ reps: 8, weight_kg: 22.5 });
  const mid = nextGymPrescription({ goal: 'mantener', place: 'poleas', last: Array(3).fill({ reps: 10, weight_kg: 20, rir: 3 }), holdProgress: false });
  expect(mid).toMatchObject({ reps: 11, weight_kg: 20 });
});
it('peso corporal: la nota no menciona kg', () => {
  const r = nextGymPrescription({ goal: 'mantener', place: 'ligas', last: Array(3).fill({ reps: 10, weight_kg: 5, rir: 3 }), holdProgress: false });
  expect(r).toMatchObject({ reps: 11, weight_kg: null });
  expect(r.progression_note).toBe('La vez pasada 3×10 → 11 reps');
});
it('caminata: si la última tuvo RPE ≥ 7 no sube', () => {
  const walks = [{ duration_min: 40, rpe: 4 }, { duration_min: 40, rpe: 7 }];
  const r = nextWalkMinutes({ goal: 'perder', dayMinutes: 60, lastWalks: walks, holdProgress: false });
  expect(r.minutes).toBe(40);
  expect(r.note).toBeNull();
});

it('peso corporal en el tope (25 reps): marca upgrade_ready salvo con holdProgress', () => {
  const last = Array(3).fill({ reps: 25, weight_kg: null, rir: 3 });
  const r = nextGymPrescription({ goal: 'mantener', place: 'casa', last, holdProgress: false });
  expect(r).toMatchObject({ reps: 25, weight_kg: null, upgrade_ready: true });
  const held = nextGymPrescription({ goal: 'mantener', place: 'casa', last, holdProgress: true });
  expect(held.upgrade_ready).toBeFalsy();
});

describe('needsDeload', () => {
  it('pide descarga tras 3 semanas seguidas de carga alta', () => {
    expect(needsDeload([0, 1600, 1700, 1800])).toBe(true);
  });
  it('no la pide si alguna de las 3 fue ligera', () => {
    expect(needsDeload([1800, 1800, 300, 1800])).toBe(false);
    expect(needsDeload([1800, 1800])).toBe(false);
  });
  it('cuenta como alta una subida sobre tu base', () => {
    expect(needsDeload([700, 700, 700, 700, 900, 950, 900])).toBe(true);
    expect(needsDeload([700, 700, 700, 700, 700, 700, 700])).toBe(false);
  });
});

describe('isStalled', () => {
  const s = (w: number | null, reps: number) => [{ reps, weight_kg: w, rir: 2 }];
  it('detecta más de 3 sesiones sin mejorar (más reciente primero)', () => {
    expect(isStalled([s(40, 8), s(40, 8), s(40, 7), s(40, 8)])).toBe(true);
  });
  it('no si hubo avance o faltan sesiones', () => {
    expect(isStalled([s(42.5, 8), s(40, 8), s(40, 8), s(40, 8)])).toBe(false);
    expect(isStalled([s(40, 8), s(40, 8), s(40, 8)])).toBe(false);
    expect(isStalled([s(null, 12), s(null, 10), s(null, 10), s(null, 10)])).toBe(false);
  });
});

describe('nextGymPrescription en descarga', () => {
  it('baja el peso 10 % redondeado al salto del equipo', () => {
    const last = [{ reps: 10, weight_kg: 40, rir: 3 }];
    const rx = nextGymPrescription({ goal: 'mantener', place: 'barra', last, holdProgress: true, deload: true });
    expect(rx.weight_kg).toBe(35);
    expect(rx.progression_note).toMatch(/descarga/i);
  });

  it('nunca prescribe 0 kg: la mancuerna más ligera se queda igual y la nota no promete menos peso', () => {
    const rx = nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last: [{ reps: 10, weight_kg: 2, rir: 3 }], holdProgress: false, deload: true });
    expect(rx.weight_kg).toBe(2);
    expect(rx.progression_note).not.toMatch(/menos peso/);
  });

  it('sin peso (en casa) la nota no habla de peso', () => {
    const rx = nextGymPrescription({ goal: 'mantener', place: 'casa', last: [{ reps: 12, weight_kg: null, rir: 3 }], holdProgress: false, deload: true });
    expect(rx.weight_kg).toBeNull();
    expect(rx.progression_note).toMatch(/descarga/i);
    expect(rx.progression_note).not.toMatch(/peso/);
  });
});
