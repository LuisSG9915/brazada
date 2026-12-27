import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/shared/dates';
import { applyGymProgression, groupGymSessions, rangeFor, type GymSession } from '../../src/shared/gym-progression';
import { resolveGear } from '../../src/shared/home-gear';
import { defaultTrainingProfile } from '../../src/shared/training-profile';
import { GOAL_RANGES, isLb, type Goal } from '../../src/shared/progression';
import type { DerivedConstraints } from '../../src/shared/readiness';
import type { CatalogExercise, SuggestedWorkout } from '../../src/shared/workout-templates';

const E = (id: string, muscle: string, place: string, name = id): CatalogExercise => ({
  id,
  name,
  muscle_groups: [muscle],
  place,
  images: [],
});
const CATALOG = [
  E('ex_press_banca', 'pecho', 'barra', 'Press de banca'),
  E('fx_Barbell_Incline_Bench_Press_-_Medium_Grip', 'pecho', 'barra', 'Press inclinado con barra'),
  E('fx_Close-Grip_Barbell_Bench_Press', 'tríceps', 'barra', 'Press cerrado'),
  E('ex_press_militar', 'hombro', 'barra', 'Press militar'),
  E('ex_prensa', 'cuádriceps', 'maquinas', 'Prensa'),
  E('ex_jalon_pecho', 'espalda', 'poleas', 'Jalón al pecho'),
  E('ex_press_inclinado', 'pecho', 'mancuernas', 'Press inclinado'),
  E('ex_sentadilla_goblet', 'cuádriceps', 'kettlebell', 'Sentadilla goblet'),
  E('ex_lagartijas', 'pecho', 'casa', 'Lagartijas'),
  E('fx_Push-Ups_With_Feet_Elevated', 'pecho', 'casa', 'Lagartijas con pies elevados'),
  E('fx_Squats_-_With_Bands', 'cuádriceps', 'ligas', 'Sentadilla con liga'),
  E('ex_rot_externa', 'hombro', 'ligas', 'Rotación externa'),
  E('ex_bird_dog', 'core', 'casa', 'Bird dog'),
  E('ex_face_pull', 'hombro', 'poleas', 'Face pull'),
  E('ex_curl_biceps', 'bíceps', 'mancuernas', 'Curl de bíceps'),
];
const catalog = new Map(CATALOG.map((e) => [e.id, e]));
const calm: DerivedConstraints = { codes: [], labels_es: [], volume_factor: 1, rpe_max: 10, biofeedback_notes: [] };
const DATE = '2026-12-07';

type Over = Partial<Parameters<typeof applyGymProgression>[1]>;
const plan = (id: string, over: object = {}): SuggestedWorkout => ({
  kind: 'gym',
  template_id: 't',
  title: 'x',
  focus: 'x',
  estimated_duration_min: 40,
  target_rpe: 6,
  rationale_es: '',
  gym_exercises: [
    {
      exercise_id: id,
      name: catalog.get(id)!.name,
      images: [],
      place: catalog.get(id)!.place,
      sets: 3,
      reps: 10,
      rir: 2,
      rest_s: 60,
      ...over,
    },
  ],
});
const run = (id: string, sessions: Map<string, GymSession[]>, over: Over = {}, tpl: object = {}) =>
  applyGymProgression(plan(id, tpl), {
    date: DATE,
    goal: 'mantener',
    durationMin: 45,
    constraints: calm,
    sessions,
    catalog,
    holdProgress: false,
    ...over,
  }).gym_exercises![0]!;
const S = (ago: number, weight: number | null, reps: number[], rir: number | null = 2): GymSession => ({
  date: addDays(DATE, -ago),
  sets: reps.map((r) => ({ reps: r, weight_kg: weight, rir })),
});

describe('veinte sesiones cumplidas al pie de la letra', () => {
  const START: Record<string, number | null> = {
    ex_press_banca: 40,
    ex_prensa: 80,
    ex_jalon_pecho: 30,
    ex_press_inclinado: 10,
    ex_sentadilla_goblet: 12,
    ex_lagartijas: null,
    'fx_Squats_-_With_Bands': null,
    ex_curl_biceps: 8,
  };
  const cases = (Object.keys(GOAL_RANGES) as Goal[]).flatMap((goal) =>
    Object.keys(START).flatMap((id) => [30, 45, 60, 90].map((min) => [goal, id, min] as const)),
  );
  it.each(cases)(
    '%s · %s · %i min: avanza, sin falso estancamiento ni cambio de ejercicio',
    (goal, id, durationMin) => {
      const sessions = new Map<string, GymSession[]>();
      const weights: number[] = [],
        reps: number[] = [];
      let date = '2026-06-01';
      for (let i = 0; i < 20; i++, date = addDays(date, i % 3 === 2 ? 3 : 2)) {
        const ex = run(id, sessions, { goal, durationMin, date });
        expect(ex.exercise_id === id || id === 'ex_lagartijas').toBe(true);
        expect(ex.progression_note ?? '').not.toMatch(/sin avanzar|para llegar/);
        expect(ex.rir).toBeGreaterThanOrEqual(2);
        const kg = ex.weight_kg ?? START[id]!;
        if (kg != null) weights.push(kg);
        reps.push(ex.reps);
        const done = {
          date,
          sets: Array.from({ length: ex.sets }, () => ({ reps: ex.reps, weight_kg: kg, rir: ex.rir })),
        };
        sessions.set(ex.exercise_id, [done, ...(sessions.get(ex.exercise_id) ?? [])]);
      }
      expect(weights).toEqual([...weights].sort((a, b) => a - b));
      if (START[id] != null) expect(new Set(weights).size).toBeGreaterThanOrEqual(START[id]! >= 20 ? 3 : 2);
      else expect(reps[19]! > reps[0]! || sessions.size > 1).toBe(true);
    },
  );
});

describe('la dosis depende del ejercicio', () => {
  it('preventivos y core: suaves, con reserva y sin pasar de 15', () => {
    for (const id of ['ex_rot_externa', 'ex_bird_dog', 'ex_face_pull']) {
      expect(run(id, new Map(), { goal: 'ganar' }, { reps: 15, rir: 3, rest_s: 45 })).toMatchObject({
        sets: 3,
        reps: 15,
        rir: 3,
        rest_s: 45,
      });
      expect(
        run(id, new Map([[id, [S(3, null, [15, 15, 15], 3)]]]), { goal: 'ganar' }, { reps: 15, rir: 3 }).reps,
      ).toBe(15);
      // Quien quedó en 6 por la regla anterior vuelve a una dosis suave.
      expect(
        run(id, new Map([[id, [S(3, null, [6, 6, 6, 6], 1)]]]), { goal: 'ganar' }, { reps: 15, rir: 3 }).reps,
      ).toBeGreaterThanOrEqual(12);
    }
  });
  it('las rotaciones en polea también son de cuidado y no doblan el peso', () => {
    for (const x of ['fx_Cable_Internal_Rotation', 'fx_External_Rotation_with_Cable', 'fx_Cuban_Press'])
      expect(rangeFor('ganar', x, { muscle_groups: ['hombro'] })).toMatchObject({ min: 12, rir: 3 });
    const cat = new Map([...catalog, ['ex_face_pull', E('ex_face_pull', 'hombro', 'maquinas', 'Face pull')]]);
    expect(
      run('ex_face_pull', new Map([['ex_face_pull', [S(3, 5, [15, 15, 15], 3)]]]), { catalog: cat }),
    ).toMatchObject({ weight_kg: 5, reps: 15 });
  });
  it('sin pasar de 15 aunque antes se recetaran más', () => {
    expect(run('ex_bird_dog', new Map([['ex_bird_dog', [S(3, null, [22, 22, 22], 2)]]])).reps).toBe(15);
    expect(
      run('ex_rot_externa', new Map([['ex_rot_externa', [S(3, null, [24, 24, 24], 3)]]]), { holdProgress: true }).reps,
    ).toBe(15);
  });
  it('curl y elevaciones sin carga de referencia usan el rango de aislamiento', () => {
    expect(rangeFor('ganar', 'fx_x', { name: 'Curl de muñeca', muscle_groups: ['antebrazo'] }).min).toBe(10);
    expect(rangeFor('ganar', 'fx_y', { name: 'Elevación lateral con liga', muscle_groups: ['hombro'] }).min).toBe(10);
    expect(rangeFor('ganar', 'fx_z', { name: 'Press de hombro con liga', muscle_groups: ['hombro'] }).min).toBe(6);
  });
  it('aislamiento con más repeticiones; compuestos con las del objetivo', () => {
    const range = (id: string) => rangeFor('ganar', id, catalog.get(id));
    expect(range('ex_curl_biceps')).toMatchObject({ min: 10, max: 15, sets: 3, rir: 2, rest_s: 60 });
    expect(range('ex_press_banca')).toEqual(GOAL_RANGES.ganar);
  });
  it('la reserva de la plantilla no se baja', () => {
    expect(run('ex_press_banca', new Map(), { goal: 'ganar' }, { rir: 3 }).rir).toBe(3);
  });
});

const stuck = (from: number, kg: number) => [0, 3, 6, 9].map((d) => S(from + d, kg, [10, 8, 7], 1));
describe('estancamiento de verdad', () => {
  const id = 'ex_press_banca';
  it('primero baja 10 % en el mismo ejercicio', () => {
    const ex = run(id, new Map([[id, stuck(3, 60)]]));
    expect(ex).toMatchObject({ exercise_id: id, weight_kg: 52.5, reps: 10 });
    expect(ex.progression_note).toBe('Varias sesiones sin avanzar con 60 kg → 52.5 kg para retomar');
  });
  it('si vuelve a pasar, cambia a una variante parecida y la conserva seis semanas', () => {
    const history = [...stuck(3, 55), ...stuck(18, 60)];
    const first = run(id, new Map([[id, history]]));
    expect(first.exercise_id).toBe('fx_Barbell_Incline_Bench_Press_-_Medium_Grip');
    expect(first.weight_kg).toBeNull();
    const later = (ago: number) =>
      run(
        id,
        new Map([
          [id, history.map((s) => ({ ...s, date: addDays(s.date, -ago) }))],
          [first.exercise_id, [S(2, 40, [8, 8, 8]), S(ago, 40, [8, 8, 8])]],
        ]),
      );
    expect(later(20)).toMatchObject({ exercise_id: first.exercise_id, reps: 9, weight_kg: 40 });
    expect(later(42)).toMatchObject({ exercise_id: id, weight_kg: 47.5 });
  });
  it('sin variante parecida baja el peso en vez de inventar otro ejercicio', () => {
    expect(run('ex_prensa', new Map([['ex_prensa', [...stuck(3, 90), ...stuck(18, 100)]]]))).toMatchObject({
      exercise_id: 'ex_prensa',
      weight_kg: 80,
    });
  });
  it('en semana de cuidar la carga no empieza cambios', () => {
    expect(run(id, new Map([[id, stuck(3, 60)]]), { holdProgress: true })).toMatchObject({
      exercise_id: id,
      weight_kg: 60,
    });
  });
});

describe('lo que no debe leerse como estancamiento', () => {
  const id = 'ex_press_banca';
  const ok = (from: number, kg: number, reps = 10) => [0, 3, 6].map((d) => S(from + d, kg, [reps, reps, reps]));
  it('una descarga previa no salta a otro ejercicio en el primer estancamiento', () => {
    const history = [...stuck(3, 60), S(15, 52.5, [10, 10]), S(18, 52.5, [10, 10]), ...ok(21, 60)];
    expect(run(id, new Map([[id, history]]))).toMatchObject({ exercise_id: id, weight_kg: 52.5 });
  });
  it('la descarga no se acumula y al terminar se retoma el peso anterior', () => {
    const light = [S(2, 52.5, [10, 10], 3), S(4, 52.5, [10, 10], 3)],
      before = ok(7, 60);
    const sessions = new Map([[id, [...light, ...before]]]);
    expect(
      run(id, sessions, {
        holdProgress: true,
        constraints: { ...calm, codes: ['descarga'], volume_factor: 0.6 } as any,
      }).weight_kg,
    ).toBe(52.5);
    expect(run(id, sessions)).toMatchObject({ weight_kg: 60, reps: 11 });
    expect(run(id, sessions).progression_note).toBe('Antes de la descarga 3×10 con 60 kg → 11 reps');
  });
  it.each([
    [50, 2],
    [52.5, 2],
    [52.5, null],
  ])('en media hora, bajar a propósito a %s kg (reserva %s) se respeta', (kg, rir) => {
    const sessions = new Map([[id, [S(3, kg, [10, 10], rir), S(6, 60, [10, 10])]]]);
    expect(run(id, sessions, { durationMin: 30 })).toMatchObject({ weight_kg: kg, reps: 11 });
    expect(run(id, sessions, { durationMin: 30, holdProgress: true }).weight_kg).toBe(kg);
  });
  it('también se retoma si la sesión previa a la descarga quedó a una repetición', () => {
    const sessions = new Map([[id, [S(2, 52.5, [10, 10], 3), S(7, 60, [10, 10, 9], 1), ...ok(10, 60)]]]);
    expect(run(id, sessions)).toMatchObject({ weight_kg: 60, reps: 10 });
  });
  it('bajar por estancamiento o por peso excesivo no se deshace', () => {
    expect(run(id, new Map([[id, [S(3, 52.5, [10, 10]), ...stuck(6, 60)]]])).weight_kg).toBe(52.5);
    expect(run(id, new Map([[id, [S(3, 47.5, [8, 8]), S(6, 60, [3, 3, 3], 0)]]])).weight_kg).toBe(47.5);
  });
  it('el teléfono, con todo el historial, decide igual que el servidor con 120 días', () => {
    const all = [
      ...stuck(3, 60),
      ...Array.from({ length: 12 }, (_, i) => S(20 + i * 9, 60, [9, 9, 9])),
      ...stuck(135, 65),
    ];
    const server = all.filter((s) => s.date >= addDays(DATE, -120));
    expect(run(id, new Map([[id, all]]))).toEqual(run(id, new Map([[id, server]])));
  });
});

describe('peso corporal', () => {
  const top = [S(3, null, [25, 25, 25], 3)];
  it('al llegar a 25 pasa al siguiente y ahí también avanza', () => {
    const first = run('ex_lagartijas', new Map([['ex_lagartijas', top]]));
    expect(first).toMatchObject({ exercise_id: 'fx_Push-Ups_With_Feet_Elevated', reps: 8 });
    expect(first.progression_note).toContain('pasamos a');
    const next = run(
      'ex_lagartijas',
      new Map([
        ['ex_lagartijas', [S(9, null, [25, 25, 25], 3)]],
        [first.exercise_id, [S(3, null, [8, 8, 8])]],
      ]),
    );
    expect(next).toMatchObject({ exercise_id: first.exercise_id, reps: 9 });
  });
});

describe('sin semana configurada', () => {
  it('solo cambia lo que la persona ya registró hace poco', () => {
    const w = plan('ex_press_banca');
    const go = (sessions: Map<string, GymSession[]>) =>
      applyGymProgression(w, {
        date: DATE,
        goal: 'mantener',
        durationMin: 45,
        constraints: calm,
        sessions,
        catalog,
        holdProgress: false,
        onlyLogged: true,
      });
    expect(go(new Map())).toBe(w);
    expect(go(new Map([['ex_press_banca', [S(80, 40, [12, 12, 12])]]]))).toBe(w);
    expect(go(new Map([['ex_press_banca', [S(4, 40, [12, 12, 12])]]])).gym_exercises![0]).toMatchObject({
      weight_kg: 42.5,
      reps: 8,
    });
  });
});

it('groupGymSessions: por ejercicio, de la más reciente a la más antigua', () => {
  const r = (exercise_id: string, workout_id: string, date: string, reps: number) => ({
    exercise_id,
    workout_id,
    date,
    reps,
    weight_kg: 10,
    rir: null,
  });
  const g = groupGymSessions([
    r('a', 'w2', '2026-12-03', 9),
    r('a', 'w2', '2026-12-03', 8),
    r('b', 'w2', '2026-12-03', 5),
    r('a', 'w1', '2026-12-01', 7),
  ]);
  expect(g.get('a')!.map((s) => [s.date, s.sets.map((x) => x.reps)])).toEqual([
    ['2026-12-03', [9, 8]],
    ['2026-12-01', [7]],
  ]);
  expect(g.get('b')).toHaveLength(1);
});

describe('en libras los escalones son de libras', () => {
  const kg = (lb: number) => Math.round(lb * 0.45359237 * 100) / 100;
  const lb = (k: number | null | undefined) => Math.round((k! / 0.45359237) * 10) / 10;
  it.each([
    ['ex_press_banca', 95, 5],
    ['ex_prensa', 180, 10],
    ['ex_jalon_pecho', 60, 5],
    ['ex_press_inclinado', 25, 5],
  ] as const)('%s con %i lb sube %i lb', (id, w, step) => {
    const ex = run(id, new Map([[id, [S(2, kg(w), [20, 20, 20]), S(5, kg(w), [20, 20, 20])]]]));
    expect(lb(ex.weight_kg)).toBe(w + step);
  });
  it('estancado baja a un peso menor de verdad y luego cambia de ejercicio', () => {
    const sessions = new Map<string, GymSession[]>();
    const seen: string[] = [];
    let date = '2026-06-01',
      now = kg(20);
    for (let i = 0; i < 16; i++, date = addDays(date, 3)) {
      const ex = run('ex_press_banca', sessions, { date }, {});
      seen.push(`${ex.exercise_id}|${lb(ex.weight_kg ?? now)}`);
      now = ex.weight_kg ?? now;
      sessions.set(ex.exercise_id, [
        { date, sets: [8, 7, 7].map((reps) => ({ reps, weight_kg: i === 0 ? (now = kg(95)) : now, rir: 0 })) },
        ...(sessions.get(ex.exercise_id) ?? []),
      ]);
    }
    const weights = seen.filter((x) => x.startsWith('ex_press_banca|')).map((x) => Number(x.split('|')[1]));
    expect(weights).toContain(85);
    expect(weights.every((w) => w % 5 === 0)).toBe(true);
    expect(seen.some((x) => !x.startsWith('ex_press_banca|'))).toBe(true);
  });
  it.each([20, 45, 115, 135, 225])('tras la descarga retoma las %i lb', (w) => {
    const id = w === 20 ? 'ex_press_inclinado' : 'ex_press_banca';
    const before = [S(9, kg(w), [10, 10, 10]), S(12, kg(w), [10, 10, 10])];
    const light = run(id, new Map([[id, before]]), { constraints: { ...calm, codes: ['descarga'] } });
    expect(lb(light.weight_kg) % 5).toBe(0);
    if (w > 45) expect(lb(light.weight_kg)).toBeLessThan(w);
    const after = run(
      id,
      new Map([[id, [S(2, light.weight_kg ?? null, Array(light.sets).fill(light.reps), 3), ...before]]]),
    );
    expect(lb(after.weight_kg)).toBeGreaterThanOrEqual(w);
  });
  it('los kilos siguen igual', () => {
    for (const w of [19.5, 20, 22.5, 34, 47.5, 60, 62.5, 100, 127.5]) expect(isLb(w)).toBe(false);
    for (const w of [5, 10, 12, 20, 45, 95, 137.5, 140, 225]) expect(isLb(kg(w))).toBe(true);
  });

  it('cambiar de kilos a libras a media descarga también retoma el peso de antes', () => {
    const id = 'ex_press_banca';
    const ex = run(
      id,
      new Map([
        [id, [S(2, kg(75), [10, 10], 3), S(4, 35, [10, 10], 3), S(9, 40, [10, 10, 10]), S(12, 40, [10, 10, 10])]],
      ]),
    );
    expect(ex.weight_kg).toBeGreaterThanOrEqual(40);
  });
  it('en descarga la barra no baja de lo que pesa vacía', () => {
    for (const w of [20, kg(45)]) {
      const ex = run('ex_press_banca', new Map([['ex_press_banca', [S(2, w, [10, 10, 10]), S(5, w, [10, 10, 10])]]]), {
        constraints: { ...calm, codes: ['descarga'] },
      });
      expect(ex.weight_kg).toBe(w);
      expect(ex.progression_note).toMatch(/menos series/);
    }
  });
});

describe('con el inventario de casa', () => {
  const d = defaultTrainingProfile();
  const home = (...kgs: number[]) =>
    resolveGear({
      equipment: {
        ...d.equipment,
        casa: ['mancuernas'],
        casa_detalle: {
          bench: 'inclinable',
          extras: [],
          dumbbells: { fixed: kgs.map((kg) => ({ kg, count: 2 as const })), adjustable: null },
          kettlebells: { fixed: [], adjustable: null },
        },
      },
    });

  it('60 sesiones con 5, 8 y 15 kg: llega a 8, no rebota y nunca toca 15', () => {
    const id = 'ex_press_inclinado';
    const gear = home(5, 8, 15);
    const history: GymSession[] = [
      { date: DATE, sets: Array.from({ length: 4 }, () => ({ reps: 10, weight_kg: 5, rir: 2 })) },
    ];
    const used: number[] = [];
    for (let i = 1; i <= 60; i++) {
      const date = addDays(DATE, i * 3);
      const ex = run(id, new Map([[id, history]]), { date, gear, goal: 'ganar' });
      used.push(ex.weight_kg!);
      history.unshift({
        date,
        sets: Array.from({ length: ex.sets }, () => ({ reps: ex.reps, weight_kg: ex.weight_kg!, rir: 2 })),
      });
    }
    expect(new Set(used)).toEqual(new Set([5, 8]));
    const first = used.indexOf(8);
    expect(used.slice(first).every((kg) => kg === 8)).toBe(true);
  });

  it('una sola mancuerna pesada no cuenta para dos manos', () => {
    const id = 'ex_press_inclinado';
    const gear = home(8);
    gear.dumbbells = { ...gear.dumbbells, fixed: [...gear.dumbbells.fixed, { kg: 10, count: 1 }] };
    const sets = Array.from({ length: 4 }, () => ({ reps: 25, weight_kg: 8, rir: 2 }));
    const ex = run(id, new Map([[id, [{ date: DATE, sets }]]]), { gear, goal: 'ganar' });
    expect(ex).toMatchObject({ weight_kg: 8, capped: true, exact_weight: true });
  });

  it('atascado con pesos muy separados: conserva el peso y baja repeticiones, no regresa al ligero', () => {
    const id = 'ex_press_inclinado';
    const session = (ago: number, reps: number[]) => S(ago, 8, reps, 1);
    const stall = [
      session(2, [20, 19, 17]),
      session(5, [20, 19, 17]),
      session(8, [20, 19, 17]),
      session(11, [20, 19, 17]),
    ];
    const ex = run(id, new Map([[id, stall]]), { gear: home(5, 8), goal: 'ganar' });
    expect(ex.weight_kg).toBe(8);
    expect(ex.reps).toBeLessThan(20);
    expect(ex.reps).toBeGreaterThanOrEqual(15);
    expect(ex.progression_note).toMatch(/^Varias sesiones sin avanzar con 8 kg/);
    // Con un peso cercano sí se baja, como siempre.
    const near = [2, 5, 8, 11].map((ago) => S(ago, 10, [8, 7, 6], 1));
    expect(run(id, new Map([[id, near]]), { gear: home(8, 9, 10), goal: 'ganar' }).weight_kg).toBe(9);
  });
});
