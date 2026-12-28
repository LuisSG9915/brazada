import { describe, it, expect } from 'vitest';
import {
  doseText,
  isTimedExercise,
  nextGymPrescription,
  nextWalkMinutes,
  swimVolumeFactor,
  needsDeload,
  isStalled,
  GOAL_RANGES,
} from '../../src/shared/progression';

it('sin historial: inicio del rango, sin peso, sin nota', () => {
  expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last: null, holdProgress: false })).toMatchObject(
    { reps: 8, weight_kg: null, progression_note: null },
  );
});
it('todas las series en 10 reps con RIR 3 (mantener 8–12, RIR objetivo 2) sube a 11 con mismo peso', () => {
  const last = Array(3).fill({ reps: 10, weight_kg: 8, rir: 3 });
  expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: false })).toMatchObject({
    reps: 11,
    weight_kg: 8,
  });
});
it('en el tope (12) con margen sube peso: mancuernas +2 kg, barra +2.5 kg, y vuelve a 8', () => {
  const last = Array(3).fill({ reps: 12, weight_kg: 14, rir: 3 });
  const r = nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: false });
  expect(r).toMatchObject({ reps: 8, weight_kg: 16 });
  expect(r.progression_note).toBe('La vez pasada 3×12 con 14 kg y te sobraron 3 → 16 kg');
  expect(
    nextGymPrescription({
      goal: 'mantener',
      place: 'barra',
      last: Array(3).fill({ reps: 12, weight_kg: 40, rir: 3 }),
      holdProgress: false,
    }).weight_kg,
  ).toBe(42.5);
});
it('una serie incompleta: repite reps y peso', () => {
  const last = [
    { reps: 10, weight_kg: 8, rir: 2 },
    { reps: 10, weight_kg: 8, rir: 2 },
    { reps: 7, weight_kg: 8, rir: 0 },
  ];
  expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: false })).toMatchObject({
    reps: 10,
    weight_kg: 8,
  });
});
it('RIR nulo con al menos range.sets series completas: sube +1 rep hasta el tope y luego sube peso sin inventarlo', () => {
  const r1 = nextGymPrescription({
    goal: 'mantener',
    place: 'casa',
    last: Array(3).fill({ reps: 10, weight_kg: null, rir: null }),
    holdProgress: false,
  });
  expect(r1).toMatchObject({ reps: 11, weight_kg: null, progression_note: 'La vez pasada 3×10 → 11 reps' });
  const r2 = nextGymPrescription({
    goal: 'mantener',
    place: 'casa',
    last: Array(3).fill({ reps: 12, weight_kg: null, rir: null }),
    holdProgress: false,
  });
  expect(r2).toMatchObject({ reps: 13, weight_kg: null });
  const wMid = nextGymPrescription({
    goal: 'mantener',
    place: 'mancuernas',
    last: Array(3).fill({ reps: 10, weight_kg: 8, rir: null }),
    holdProgress: false,
  });
  expect(wMid).toMatchObject({ reps: 11, weight_kg: 8, progression_note: 'La vez pasada 3×10 con 8 kg → 11 reps' });
  const wTop = nextGymPrescription({
    goal: 'mantener',
    place: 'mancuernas',
    last: Array(3).fill({ reps: 12, weight_kg: 14, rir: null }),
    holdProgress: false,
  });
  expect(wTop).toMatchObject({ reps: 8, weight_kg: 16, progression_note: 'La vez pasada 3×12 con 14 kg → 16 kg' });
});
it('con media hora se receta una serie menos: hacerla cuenta como cumplir', () => {
  const rx = (goal: 'mantener' | 'ganar', n: number) =>
    nextGymPrescription({
      goal,
      place: 'barra',
      last: Array(n).fill({ reps: 12, weight_kg: 50, rir: 2 }),
      holdProgress: false,
    });
  expect(rx('mantener', 2)).toMatchObject({ reps: 8, weight_kg: 52.5 });
  expect(rx('mantener', 1)).toMatchObject({ reps: 12, weight_kg: 50, progression_note: null });
  expect(rx('ganar', 3)).toMatchObject({ reps: 6, weight_kg: 52.5 });
  expect(rx('ganar', 2)).toMatchObject({ reps: 12, weight_kg: 50, progression_note: null });
});
it('un peso excesivo baja y vuelve al inicio del rango, aunque hoy no toque subir', () => {
  const rx = (reps: number[], over = {}) =>
    nextGymPrescription({
      goal: 'mantener',
      place: 'barra',
      last: reps.map((r) => ({ reps: r, weight_kg: 60, rir: 0 })),
      holdProgress: false,
      ...over,
    });
  expect(rx([3, 3, 3])).toMatchObject({ reps: 8, weight_kg: 47.5 });
  expect(rx([3, 3, 3]).progression_note).toBe('La vez pasada 3×3 con 60 kg → 47.5 kg, para llegar a 8 reps');
  expect(rx([3, 3, 3], { holdProgress: true })).toMatchObject({ reps: 8, weight_kg: 47.5 });
  expect(rx([3, 3, 3], { deload: true }).weight_kg).toBe(47.5);
  expect(rx([3, 3, 3], { deload: true }).progression_note).toMatch(/^Semana de descarga/);
  // Quedarse a una repetición es parte de entrenar, no un peso equivocado.
  expect(rx([8, 8, 7])).toMatchObject({ reps: 8, weight_kg: 60 });
});
it('bajar nunca llega a un peso que no existe', () => {
  const low = (place: string, kg: number) =>
    nextGymPrescription({
      goal: 'mantener',
      place,
      last: Array(3).fill({ reps: 2, weight_kg: kg, rir: 0 }),
      holdProgress: false,
    }).weight_kg;
  expect(low('barra', 20)).toBe(20);
  expect(low('mancuernas', 2)).toBe(2);
});
it('lugar con peso en el tope pero sin peso registrado: no inventa peso', () => {
  const r = nextGymPrescription({
    goal: 'mantener',
    place: 'barra',
    last: Array(3).fill({ reps: 12, weight_kg: null, rir: 3 }),
    holdProgress: false,
  });
  expect(r).toMatchObject({ reps: 12, weight_kg: null, progression_note: null });
});
it('holdProgress repite lo último', () => {
  const last = Array(3).fill({ reps: 12, weight_kg: 8, rir: 3 });
  expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: true })).toMatchObject({
    reps: 12,
    weight_kg: 8,
    progression_note: null,
  });
});
it('caminata: +10 % sobre el promedio de las últimas, tope en minutos del día, redondeo a 5', () => {
  expect(
    nextWalkMinutes({
      goal: 'perder',
      dayMinutes: 60,
      lastWalks: [
        { duration_min: 40, rpe: 4 },
        { duration_min: 40, rpe: null },
      ],
      holdProgress: false,
    }).minutes,
  ).toBe(45);
  expect(
    nextWalkMinutes({ goal: 'perder', dayMinutes: 45, lastWalks: [{ duration_min: 45, rpe: 4 }], holdProgress: false })
      .minutes,
  ).toBe(45);
});
it('caminata sin historial y ritmo', () => {
  expect(nextWalkMinutes({ goal: 'perder', dayMinutes: 30, lastWalks: [], holdProgress: false })).toMatchObject({
    minutes: 30,
    pace: 'ligero',
  });
  expect(nextWalkMinutes({ goal: 'ganar', dayMinutes: 60, lastWalks: [], holdProgress: false })).toMatchObject({
    minutes: 20,
    pace: 'suave',
  });
  const walks = [
    { duration_min: 30, rpe: 3 },
    { duration_min: 30, rpe: 4 },
  ];
  expect(nextWalkMinutes({ goal: 'mantener', dayMinutes: 60, lastWalks: walks, holdProgress: false }).pace).toBe(
    'rapido',
  );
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
  const maq = nextGymPrescription({
    goal: 'mantener',
    place: 'maquinas',
    last: Array(3).fill({ reps: 12, weight_kg: 40, rir: 3 }),
    holdProgress: false,
  });
  expect(maq).toMatchObject({ reps: 8, weight_kg: 45 });
  expect(maq.progression_note).toBe('La vez pasada 3×12 con 40 kg y te sobraron 3 → 45 kg');
  const pol = nextGymPrescription({
    goal: 'mantener',
    place: 'poleas',
    last: Array(3).fill({ reps: 12, weight_kg: 20, rir: 3 }),
    holdProgress: false,
  });
  expect(pol).toMatchObject({ reps: 8, weight_kg: 22.5 });
  const mid = nextGymPrescription({
    goal: 'mantener',
    place: 'poleas',
    last: Array(3).fill({ reps: 10, weight_kg: 20, rir: 3 }),
    holdProgress: false,
  });
  expect(mid).toMatchObject({ reps: 11, weight_kg: 20 });
});
it('peso corporal: la nota no menciona kg', () => {
  const r = nextGymPrescription({
    goal: 'mantener',
    place: 'ligas',
    last: Array(3).fill({ reps: 10, weight_kg: 5, rir: 3 }),
    holdProgress: false,
  });
  expect(r).toMatchObject({ reps: 11, weight_kg: null });
  expect(r.progression_note).toBe('La vez pasada 3×10 → 11 reps');
});
it('caminata: si la última tuvo RPE ≥ 7 no sube', () => {
  const walks = [
    { duration_min: 40, rpe: 4 },
    { duration_min: 40, rpe: 7 },
  ];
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

describe('saltos de peso grandes', () => {
  const rx = (kg: number, reps: number, place = 'mancuernas') =>
    nextGymPrescription({
      goal: 'mantener',
      place,
      last: Array(3).fill({ reps, weight_kg: kg, rir: 2 }),
      holdProgress: false,
    });
  it('si el siguiente peso quedaría lejos, primero más repeticiones', () => {
    expect(rx(8, 12)).toMatchObject({
      reps: 13,
      weight_kg: 8,
      progression_note: 'La vez pasada 3×12 con 8 kg → 13 reps: el siguiente peso aún queda lejos',
    });
    expect(rx(8, 16)).toMatchObject({ reps: 8, weight_kg: 10 });
    expect(rx(4, 20)).toMatchObject({ reps: 21, weight_kg: 4 });
    expect(rx(4, 25)).toMatchObject({ reps: 8, weight_kg: 6 });
  });
  it('al bajar se retoma cerca de lo que ya se lograba', () => {
    const r = nextGymPrescription({
      goal: 'mantener',
      place: 'mancuernas',
      last: Array(3).fill({ reps: 3, weight_kg: 6, rir: 0 }),
      holdProgress: false,
    });
    expect(r).toMatchObject({ weight_kg: 4, reps: 12 });
  });
});

describe('fatiga normal', () => {
  const S = (rirs: (number | null)[], reps = 9) => rirs.map((rir) => ({ reps, weight_kg: 50, rir }));
  const rx = (last: any, prev?: any) =>
    nextGymPrescription({ goal: 'mantener', place: 'barra', last, prev, holdProgress: false });
  it('una última serie pesada no impide avanzar', () => {
    expect(rx(S([2, 2, 1])).reps).toBe(10);
    expect(rx(S([2, 1])).reps).toBe(10);
  });
  it('todas pesadas: se repite una vez y a la segunda se avanza', () => {
    expect(rx(S([1, 1, 1])).reps).toBe(9);
    expect(rx(S([1, 1, 1]), S([1, 1, 1])).reps).toBe(10);
    expect(rx(S([0, 0, 0]), S([0, 0, 0])).reps).toBe(9);
  });
});

describe('isStalled con lo que receta la app', () => {
  const S = (w: number, reps: number[], rir = 1) => reps.map((r) => ({ reps: r, weight_kg: w, rir }));
  it('subir de peso o repetir porque la app lo pidió no es estancarse', () => {
    expect(
      isStalled([S(52.5, [8, 8, 8], 2), S(52.5, [7, 7, 7], 2), S(52.5, [6, 6, 6], 2), S(50, [12, 12, 12], 2)]),
    ).toBe(false);
    expect(isStalled(Array(4).fill(S(50, [10, 10, 10], 2)))).toBe(false);
    // Descarga o media hora: menos series, pero hechas.
    expect(isStalled([...Array(3).fill(S(50, [11, 11], 3)), S(50, [11, 11, 11, 11], 2)], GOAL_RANGES.ganar)).toBe(
      false,
    );
    expect(isStalled(Array(4).fill(S(50, [9, 9, 9], 1)))).toBe(false);
  });
  it('cuatro sesiones incompletas con el mismo peso, sí', () => {
    expect(isStalled(Array(4).fill(S(50, [10, 8, 7])))).toBe(true);
    expect(isStalled([S(50, [10, 9, 9]), S(50, [10, 9, 8]), S(50, [10, 8, 8]), S(50, [10, 8, 7])])).toBe(false);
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
    const rx = nextGymPrescription({
      goal: 'mantener',
      place: 'mancuernas',
      last: [{ reps: 10, weight_kg: 2, rir: 3 }],
      holdProgress: false,
      deload: true,
    });
    expect(rx.weight_kg).toBe(2);
    expect(rx.progression_note).not.toMatch(/menos peso/);
  });

  it('sin peso (en casa) la nota no habla de peso', () => {
    const rx = nextGymPrescription({
      goal: 'mantener',
      place: 'casa',
      last: [{ reps: 12, weight_kg: null, rir: 3 }],
      holdProgress: false,
      deload: true,
    });
    expect(rx.weight_kg).toBeNull();
    expect(rx.progression_note).toMatch(/descarga/i);
    expect(rx.progression_note).not.toMatch(/peso/);
  });
});

it('la dosis dice segundos en los ejercicios por tiempo', () => {
  expect(doseText({ exercise_id: 'ex_plancha', name: 'Plancha', sets: 3, reps: 35 })).toBe('3×35 s');
  expect(doseText({ exercise_id: 'a', name: 'Press de banca', sets: 3, reps: 10 })).toBe('3×10');
});

/* ── Con los pesos que hay en casa ── */
{
  const rx = (weight_kg: number, reps: number, avail?: number[], over: object = {}) =>
    nextGymPrescription({
      goal: 'ganar',
      place: 'mancuernas',
      holdProgress: false,
      avail,
      last: Array.from({ length: 4 }, () => ({ reps, weight_kg, rir: 2 })),
      ...over,
    });

  it('inventario: de 5 a 8 kg espera a 29 repeticiones y entra con 6', () => {
    expect(rx(5, 28, [5, 8, 15])).toMatchObject({ weight_kg: 5, reps: 29 });
    expect(rx(5, 29, [5, 8, 15])).toMatchObject({ weight_kg: 8, reps: 6 });
  });
  it('inventario: 6 repeticiones con el peso nuevo no es demasiado, aunque el rango empiece en 12', () => {
    const r = rx(8, 6, [5, 8], { goal: 'perder' });
    expect(r).toMatchObject({ weight_kg: 8, reps: 7 });
  });
  it('inventario: de 8 a 15 no salta y avisa que el peso quedó chico', () => {
    expect(rx(8, 30, [5, 8, 15])).toMatchObject({
      weight_kg: 8,
      reps: 30,
      capped: true,
      progression_note: expect.stringContaining('Este peso ya te quedó chico'),
    });
    expect(rx(8, 12, [5, 8, 15])).toMatchObject({ weight_kg: 8, reps: 13, capped: true });
  });
  it('inventario: sin un peso mayor se queda', () => {
    expect(rx(8, 30, [5, 8])).toMatchObject({ weight_kg: 8, reps: 30, capped: true });
  });
  it('inventario: salto normal igual que siempre', () => {
    expect(rx(10, 12, [10, 12])).toMatchObject({ weight_kg: 12, reps: 6 });
    expect(rx(10, 12, [10, 12]).capped).toBeUndefined();
  });
  it('inventario: un peso del gimnasio baja al que hay, con más repeticiones', () => {
    const r = rx(14, 8, [5, 8, 12]);
    expect(r.weight_kg).toBe(12);
    expect(r.reps).toBeGreaterThan(8);
  });
  it('inventario: demasiado pesado baja a uno que existe y calcula las repeticiones', () => {
    const r = rx(8, 3, [5, 8], { last: Array.from({ length: 4 }, () => ({ reps: 3, weight_kg: 8, rir: 0 })) });
    expect(r.weight_kg).toBe(5);
    expect(r.reps).toBeGreaterThan(12);
  });
  it('inventario: la descarga baja 10 % a uno que existe; con uno solo, conserva el peso', () => {
    expect(rx(20, 8, [18, 19, 20], { deload: true }).weight_kg).toBe(18);
    expect(rx(8, 8, [8], { deload: true }).weight_kg).toBe(8);
  });
  it('inventario: los de cuidado no hacen saltos grandes ni piden comprar', () => {
    const range = { min: 12, max: 15, sets: 3, rir: 3, rest_s: 45 };
    const r = rx(5, 15, [5, 8], {
      range,
      capReps: true,
      last: Array.from({ length: 3 }, () => ({ reps: 15, weight_kg: 5, rir: 3 })),
    });
    expect(r).toMatchObject({ weight_kg: 5, reps: 15 });
    expect(r.capped).toBeUndefined();
  });
  it('inventario en libras: reconoce el mismo peso con otro redondeo', () => {
    expect(rx(9.07, 12, [9.08, 11.34])).toMatchObject({ weight_kg: 9.08 });
  });
  it('sin inventario, o si ninguno sirve, no cambia nada', () => {
    expect(rx(5, 12, [])).toEqual(rx(5, 12));
  });
}

it('inventario: dos sesiones pesadas cuentan aunque una se anotara en libras', () => {
  const heavy = (weight_kg: number) => Array.from({ length: 4 }, () => ({ reps: 8, weight_kg, rir: 1 }));
  const rx = nextGymPrescription({
    goal: 'ganar',
    place: 'mancuernas',
    holdProgress: false,
    avail: [5, 8],
    last: heavy(5),
    prev: heavy(4.99),
  });
  expect(rx).toMatchObject({ weight_kg: 5, reps: 9 });
});

it('repeticiones de más en una serie no frenan la subida de peso', () => {
  const s = (reps: number) => ({ reps, weight_kg: 20, rir: 2 });
  const rx = (reps: number[]) =>
    nextGymPrescription({ goal: 'mantener', place: 'maquinas', last: reps.map(s), holdProgress: false });
  const even = rx([20, 20, 20]);
  expect(even.weight_kg).toBe(25);
  expect(rx([22, 20, 20])).toEqual(even);
  expect(rx([12, 10, 9]).weight_kg).toBe(20); // no llegó al tope en todas
});
