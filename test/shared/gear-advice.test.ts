import { expect, it } from 'vitest';
import { gearAdvice, type GearAdvice } from '../../src/shared/gear-advice';
import type { GymSession } from '../../src/shared/gym-progression';
import type { ResolvedGear } from '../../src/shared/home-gear';
import type { DerivedConstraints } from '../../src/shared/readiness';
import type { StartingContext } from '../../src/shared/starting-weight';
import { seededCatalog } from '../helpers/catalog';
import { homeGear, pairs } from '../helpers/gear';

const DATE = '2026-12-23';
const calm: DerivedConstraints = { codes: [], labels_es: [], volume_factor: 1, rpe_max: 10, biofeedback_notes: [] };
const starting: StartingContext = {
  date: DATE,
  lifts: [],
  bodyKg: 80,
  sex: 'M',
  beginner: true,
  reduce: { hold: false, pain: false, shortSleep: false, deload: false },
};
const catalog = seededCatalog();
const done = (kg: number, reps: number): GymSession[] => [
  { date: '2026-12-20', sets: Array.from({ length: 4 }, () => ({ reps, weight_kg: kg, rir: 2 })) },
];
const advise = (
  gear: ResolvedGear,
  over: Partial<Omit<Parameters<typeof gearAdvice>[0], 'starting'>> & { starting?: Partial<StartingContext> } = {},
): GearAdvice[] => {
  const sessions = over.sessions ?? new Map<string, GymSession[]>();
  return gearAdvice({
    gear,
    catalog,
    goal: 'ganar',
    units: 'metric',
    constraints: calm,
    hidden: new Set(),
    sessions,
    ...over,
    starting: {
      ...starting,
      lifts: [...sessions].map(([exercise_id, l]) => ({ exercise_id, ...l[0]! })),
      ...over.starting,
    },
  });
};
const PRESSES = ['fx_Dumbbell_Floor_Press', 'fx_Dumbbell_Shoulder_Press', 'fx_Dumbbell_Squat'];
const stuck = (kg: number) => new Map(PRESSES.map((id) => [id, done(kg, 30)]));

it('primero completar el par que deja fuera ejercicios que ya hace', () => {
  const sessions = new Map(PRESSES.map((id) => [id, done(8, 8)]));
  const [first] = advise(homeGear({ dumbbells: pairs([8, 1]) }), { sessions });
  expect(first).toMatchObject({ kind: 'par', kg: 8, exercises: 3 });
});

it('sin ejercicios de dos manos en su historial no pide completar un par', () => {
  const list = advise(homeGear({ dumbbells: pairs([8, 1]) }), {
    sessions: new Map([['ex_remo_mancuerna', done(8, 8)]]),
  });
  expect(list.filter((x) => x.kind === 'par')).toEqual([]);
});

it('con tope en 8 kg propone el siguiente que destraba más y permite 6 repeticiones', () => {
  const list = advise(homeGear({ dumbbells: pairs([8, 2], [15, 2]) }), { sessions: stuck(8) });
  expect(list[0]).toMatchObject({
    kind: 'peso',
    equip: 'mancuernas',
    kg: 12,
    count: 2,
    exercises: 3,
    estimated: false,
  });
});

it('en libras propone un múltiplo de 5', () => {
  const kg = 9.07;
  const list = advise(homeGear({ dumbbells: pairs([kg, 2]) }), { sessions: stuck(kg), units: 'imperial' });
  const weight = list.find((x) => x.kind === 'peso') as Extract<GearAdvice, { kind: 'peso' }>;
  expect(Math.round((weight.kg / 0.45359237) * 10) / 10).toBe(30);
});

it('si todavía puede subir repeticiones o ya tiene el siguiente, no pide peso', () => {
  const sessions = new Map(PRESSES.map((id) => [id, done(8, 8)]));
  const list = advise(homeGear({ dumbbells: pairs([8, 2], [10, 2]) }), { sessions });
  expect(list.filter((x) => x.kind === 'peso')).toEqual([]);
});

it('sin historial estima hasta tres pesos distintos; sin peso corporal solo recomienda equipo', () => {
  const gear = homeGear();
  const list = advise(gear);
  const weights = list.filter((x) => x.kind === 'peso') as Extract<GearAdvice, { kind: 'peso' }>[];
  expect(weights.length).toBeGreaterThanOrEqual(2);
  expect(weights.every((w) => w.estimated)).toBe(true);
  expect(new Set(weights.map((w) => w.kg)).size).toBe(weights.length);
  expect([...weights].sort((a, b) => a.kg - b.kg)).toEqual(weights);
  const noBody = advise(gear, { starting: { bodyKg: null } });
  expect(noBody.length).toBeGreaterThan(0);
  expect(noBody.every((x) => x.kind === 'equipo')).toBe(true);
});

it('sin historial no propone un peso que ya tiene', () => {
  const all = advise(homeGear()).flatMap((x) => (x.kind === 'peso' ? [[x.kg, x.count] as [number, 1 | 2]] : []));
  expect(advise(homeGear({ dumbbells: pairs(...all) })).filter((x) => x.kind === 'peso')).toEqual([]);
});

it('con dolor o descarga no recomienda más peso', () => {
  const gear = homeGear({ dumbbells: pairs([8, 2]) });
  const isWeight = (x: GearAdvice) => x.kind === 'peso';
  expect(advise(gear, { sessions: stuck(8) }).some(isWeight)).toBe(true);
  const pain = { reduce: { ...starting.reduce, pain: true } };
  expect(advise(gear, { sessions: stuck(8), starting: pain }).some(isWeight)).toBe(false);
  const deload = { ...calm, codes: ['descarga'] } as DerivedConstraints;
  expect(advise(gear, { sessions: stuck(8), constraints: deload }).some(isWeight)).toBe(false);
});

it('sin banco lo recomienda y dice qué agrega; con inclinable ya no', () => {
  const bench = advise(homeGear({ dumbbells: pairs([5, 2], [8, 2], [12, 2]) })).find((x) => x.kind === 'equipo');
  expect(bench).toMatchObject({ item: 'banco_inclinable' });
  expect((bench as Extract<GearAdvice, { kind: 'equipo' }>).adds).toContain('pecho');
  const has = advise(homeGear({ bench: 'inclinable', dumbbells: pairs([5, 2], [8, 2], [12, 2]) }));
  expect(has.some((x) => x.kind === 'equipo' && x.item.startsWith('banco'))).toBe(false);
});

it('nunca más de tres, y lo oculto deja lugar a otra', () => {
  const gear = homeGear({ dumbbells: pairs([8, 2]) });
  const list = advise(gear, { sessions: stuck(8) });
  expect(list.length).toBeLessThanOrEqual(3);
  const hidden = new Set([list[0]!.key]);
  expect(advise(gear, { sessions: stuck(8), hidden }).map((x) => x.key)).not.toContain(list[0]!.key);
});

it('con historial pero sin pesos capturados también dice qué mancuernas comprar', () => {
  const list = advise(homeGear(), { sessions: new Map([['fx_Dumbbell_Squat', done(12, 8)]]) });
  expect(list.some((x) => x.kind === 'peso')).toBe(true);
});

it('si en el gimnasio levanta mucho más de lo que hay en casa, recomienda más peso', () => {
  const list = advise(homeGear({ dumbbells: pairs([5, 2]) }), {
    sessions: new Map([['fx_Dumbbell_Squat', done(20, 8)]]),
  });
  expect(list[0]).toMatchObject({ kind: 'peso', kg: 20, count: 2 });
});

it('en libras todo lo recomendado es múltiplo de 5', () => {
  const list = advise(homeGear(), { units: 'imperial', starting: { bodyKg: 50, sex: 'F' } });
  const lbs = list.flatMap((x) => (x.kind === 'peso' ? [Math.round(x.kg / 0.45359237)] : []));
  expect(lbs.filter((lb) => lb % 5)).toEqual([]);
});

it('una sesión más pesada no quita la recomendación, y subir de peso sí', () => {
  const s = (date: string, kg: number, reps: number, rir: number): GymSession => ({
    date,
    sets: Array.from({ length: 4 }, () => ({ reps, weight_kg: kg, rir })),
  });
  const id = 'fx_Dumbbell_Floor_Press';
  const kg = (list: GymSession[], ...own: [number, 1 | 2][]) =>
    advise(homeGear({ dumbbells: pairs(...own) }), { sessions: new Map([[id, list]]) }).flatMap((x) =>
      x.kind === 'peso' ? [x.kg] : [],
    );
  const good = s('2026-12-18', 8, 18, 2);
  const wanted = kg([good], [8, 2]);
  expect(wanted).toHaveLength(1);
  expect(kg([s('2026-12-20', 8, 18, 1), good], [8, 2])).toEqual(wanted);
  // Ya pasó al siguiente peso: lo que le quedaba chico antes no cuenta.
  expect(kg([s('2026-12-20', 15, 6, 2), good], [8, 2], [15, 2])).toEqual([]);
});
