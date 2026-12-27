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
import { trainingProfileInput } from '../../src/shared/training-profile-schema';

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
