import { it, expect } from 'vitest';
import {
  POOL_EQUIPMENT,
  GYM_EQUIPMENT,
  defaultTrainingProfile,
  weekdayIndex,
  planForDate,
  allowedPlaces,
  removeEquipment,
  type TrainingProfile,
} from '../../src/shared/training-profile';
import { homeGearInput, trainingProfileInput } from '../../src/shared/training-profile-schema';
import { availableWeights, resolveGear, type HomeGear } from '../../src/shared/home-gear';

it('defaultTrainingProfile asume todo en alberca y gimnasio y nada en casa', () => {
  const d = defaultTrainingProfile();
  expect(d.equipment.natacion).toEqual([...POOL_EQUIPMENT]);
  expect(d.equipment.gimnasio).toEqual([...GYM_EQUIPMENT]);
  expect(d.equipment.casa).toEqual([]);
  expect(d.week).toHaveLength(7);
  expect(d.week.every((w) => w.activity === 'descanso')).toBe(true);
  expect(d.onboarding_state).toBe('pending');
});
it('weekdayIndex: 2026-12-07 es lunes (0) y 2026-12-13 domingo (6)', () => {
  expect(weekdayIndex('2026-12-07')).toBe(0);
  expect(weekdayIndex('2026-12-13')).toBe(6);
});
it('planForDate trata como descanso un día con actividad ya no marcada', () => {
  const p = {
    ...defaultTrainingProfile(),
    activities: ['caminata'],
    updated_at: 'x',
    week: Array.from({ length: 7 }, () => ({ activity: 'gimnasio', minutes: 60, coach: true })),
  } as TrainingProfile;
  expect(planForDate(p, '2026-12-07')).toEqual({ activity: 'descanso', minutes: 60, coach: false });
});
it('trainingProfileInput rechaza minutos fuera de 15–120 o no múltiplos de 15, y coach en caminata', () => {
  const base = defaultTrainingProfile();
  const bad = (w: object) => ({ ...base, week: [w, ...base.week.slice(1)] });
  expect(trainingProfileInput.safeParse(base).success).toBe(true);
  expect(trainingProfileInput.safeParse(bad({ activity: 'descanso', minutes: 10, coach: false })).success).toBe(false);
  expect(trainingProfileInput.safeParse(bad({ activity: 'descanso', minutes: 50, coach: false })).success).toBe(false);
  expect(
    trainingProfileInput.safeParse({
      ...bad({ activity: 'caminata', minutes: 30, coach: true }),
      activities: ['caminata'],
    }).success,
  ).toBe(false);
});
it('allowedPlaces(casa) incluye peso corporal y lo marcado; gimnasio incluye casa', () => {
  const p = {
    ...defaultTrainingProfile(),
    updated_at: 'x',
    equipment: { natacion: [], gimnasio: ['barra'], casa: ['ligas'] },
  } as TrainingProfile;
  expect([...allowedPlaces(p, 'casa')].sort()).toEqual(['casa', 'ligas']);
  expect([...allowedPlaces(p, 'gimnasio')].sort()).toEqual(['barra', 'casa']);
});
it('removeEquipment quita solo del lugar indicado', () => {
  const p = { ...defaultTrainingProfile(), updated_at: 'x' } as TrainingProfile;
  const r = removeEquipment(p, 'natacion', 'aletas');
  expect(r.equipment.natacion).not.toContain('aletas');
  expect(r.equipment.gimnasio).toEqual(p.equipment.gimnasio);
});

it('trainingProfileInput acepta futbol sin coach y rechaza futbol con coach', () => {
  const base = defaultTrainingProfile();
  const mk = (coach: boolean) => ({
    ...base,
    activities: ['futbol'],
    week: [{ activity: 'futbol', minutes: 60, coach }, ...base.week.slice(1)],
  });
  expect(trainingProfileInput.safeParse(mk(false)).success).toBe(true);
  expect(trainingProfileInput.safeParse(mk(true)).success).toBe(false);
});
it('planForDate: día carrera sin carrera en activities es descanso', () => {
  const p = {
    ...defaultTrainingProfile(),
    activities: ['caminata'],
    updated_at: 'x',
    week: Array.from({ length: 7 }, () => ({ activity: 'carrera', minutes: 30, coach: false })),
  } as TrainingProfile;
  expect(planForDate(p, '2026-12-07')).toEqual({ activity: 'descanso', minutes: 30, coach: false });
});
it('combine se conserva en gimnasio y casa, y se elimina donde no aplica', () => {
  const base = defaultTrainingProfile();
  const day = (d: object) =>
    trainingProfileInput.parse({ ...base, week: [{ minutes: 60, coach: false, ...d }, ...base.week.slice(1)] }).week[0];
  expect(day({ activity: 'gimnasio', combine: 'cuerda' })).toEqual({
    activity: 'gimnasio',
    minutes: 60,
    coach: false,
    combine: 'cuerda',
  });
  expect(day({ activity: 'casa', combine: 'sin_impacto' }).combine).toBe('sin_impacto');
  for (const d of [
    { activity: 'natacion', combine: 'cuerda' },
    { activity: 'gimnasio', coach: true, combine: 'cuerda' },
    { activity: 'gimnasio', combine: 'patines' },
    { activity: 'gimnasio' },
  ]) {
    expect('combine' in day(d)).toBe(false);
  }
});

const GEAR: HomeGear = {
  bench: 'inclinable',
  extras: ['anclaje', 'cuerda'],
  dumbbells: { fixed: [{ kg: 5, count: 2 }], adjustable: null },
  kettlebells: { fixed: [], adjustable: null },
};
const withGear = (casa: string[], casa_detalle?: HomeGear): TrainingProfile => {
  const d = defaultTrainingProfile();
  return { ...d, updated_at: 'x', equipment: { ...d.equipment, casa, ...(casa_detalle ? { casa_detalle } : {}) } };
};

it('resolveGear: sin perfil no da nada por hecho', () => {
  const g = resolveGear(null);
  expect([...g.places]).toEqual(['casa']);
  expect(g).toMatchObject({ bench: 'no', extras: [] });
});
it('resolveGear: perfil anterior, sin banco ni extras y sin pesos; «pelota» vale por las dos', () => {
  const g = resolveGear(withGear(['mancuernas', 'pelota']));
  expect(g.bench).toBe('no');
  expect(g.extras).toEqual(['pelota_grande', 'balon']);
  expect(g.places.has('mancuernas')).toBe(true);
  expect(availableWeights(g, 'mancuernas', 2)).toBeUndefined();
});
it('resolveGear: lo desmarcado no se usa aunque sus datos sigan guardados', () => {
  const g = resolveGear(withGear(['tapete'], GEAR));
  expect(g.places.has('mancuernas')).toBe(false);
  expect(g.dumbbells.fixed).toEqual([]);
  expect(g.extras).toEqual(['cuerda']);
  expect(resolveGear(withGear(['ligas', 'mancuernas'], GEAR)).extras).toEqual(['anclaje', 'cuerda']);
});
it('resolveGear: respeta cuál pelota tiene', () => {
  expect(resolveGear(withGear(['pelota'], { ...GEAR, extras: ['balon'] })).extras).toEqual(['balon']);
  expect(resolveGear(withGear([], { ...GEAR, extras: ['balon'] })).extras).toEqual([]);
});
it('quitar el banco baja un nivel y conserva las mancuernas', () => {
  const flat = removeEquipment(withGear(['mancuernas'], GEAR), 'casa', 'banco_inclinable');
  expect(flat.equipment.casa_detalle).toEqual({ ...GEAR, bench: 'plano' });
  expect(flat.equipment.casa).toEqual(['mancuernas']);
  expect(removeEquipment(flat, 'casa', 'banco_plano').equipment.casa_detalle!.bench).toBe('no');
  expect(removeEquipment(flat, 'casa', 'cuerda').equipment.casa_detalle!.extras).toEqual(['anclaje']);
});
it('quitar una de las dos pelotas deja la otra; quitar la última desmarca «pelota»', () => {
  const one = removeEquipment(withGear(['pelota']), 'casa', 'balon');
  expect(resolveGear(one).extras).toEqual(['pelota_grande']);
  const zero = removeEquipment(one, 'casa', 'pelota_grande');
  expect(zero.equipment.casa).toEqual([]);
  expect(resolveGear(zero).extras).toEqual([]);
});
it('homeGearInput: límites de pesos', () => {
  const ok = (dumbbells: unknown) =>
    homeGearInput.safeParse({ casa: ['mancuernas'], casa_detalle: { ...GEAR, dumbbells } }).success;
  const fixed = (...kg: number[]) => ({ fixed: kg.map((k) => ({ kg: k, count: 2 })), adjustable: null });
  const adjustable = (min_kg: number, max_kg: number, step_kg: number) => ({
    fixed: [],
    adjustable: { min_kg, max_kg, step_kg, count: 2 },
  });
  expect(ok(fixed(0.5, 100))).toBe(true);
  expect(ok(fixed(...Array.from({ length: 30 }, (_, i) => i + 1)))).toBe(true);
  expect(ok(fixed(...Array.from({ length: 31 }, (_, i) => i + 1)))).toBe(false);
  expect(ok(fixed(0.4))).toBe(false);
  expect(ok(fixed(101))).toBe(false);
  expect(ok(fixed(5, 5))).toBe(false);
  expect(ok(adjustable(2, 24, 2))).toBe(true);
  expect(ok(adjustable(10, 10, 2))).toBe(false);
  expect(ok(adjustable(2, 24, 0))).toBe(false);
});
