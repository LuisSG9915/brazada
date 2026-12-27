import { it, expect } from 'vitest';
import {
  MASCOT_GEAR,
  MASCOT_LEVELS,
  mascotFor,
  mascotFromXp,
  mascotXp,
  wornGear,
  type MascotTotals,
} from '../../src/shared/mascot';

const totals = (o: Partial<MascotTotals> = {}): MascotTotals => ({ logged_days: 0, workouts: 0, swim_m: 0, ...o });

it('XP determinista desde los acumulados; cachés viejas sin rachas no rompen', () => {
  expect(mascotXp(totals())).toBe(0);
  // 10 días (20) + 3 entrenos (15) + 250 m (2) + mejor racha 5 (40) + 2 semanas constantes (40) = 117
  expect(mascotXp(totals({ logged_days: 10, workouts: 3, swim_m: 250, best_streak: 5, week_streak: 2 }))).toBe(117);
  // Sin best_streak/week_streak (Progreso viejo en caché) solo cuentan lo esencial.
  expect(mascotXp({ logged_days: 2, workouts: 1, swim_m: 50 } as MascotTotals)).toBe(9);
  // Negativos se tratan como 0.
  expect(mascotXp(totals({ logged_days: -3, workouts: -1, swim_m: -100, best_streak: -2, week_streak: -1 }))).toBe(0);
});

it('100 m nadados suman 1 XP y cada entreno 5', () => {
  expect(mascotXp(totals({ swim_m: 100 }))).toBe(1);
  expect(mascotXp(totals({ swim_m: 199 }))).toBe(1);
  expect(mascotXp(totals({ workouts: 4 }))).toBe(20);
});

it('los 6 niveles conservan los umbrales anteriores y añaden uno', () => {
  expect(MASCOT_LEVELS.map((l) => l.xp)).toEqual([0, 150, 400, 800, 1500, 3000]);
  expect(MASCOT_LEVELS.map((l) => l.name)).toEqual(['Chispa', 'Brote', 'Constante', 'En Ritmo', 'Sólido', 'Leyenda']);
  expect(mascotFor(totals())).toMatchObject({
    level: 1,
    xp: 0,
    pct: 0,
    nextXp: 150,
    nextName: 'Brote',
    gear: [],
    nextGear: ['goggles', 'coffee'],
  });
  expect(mascotFor(totals({ logged_days: 74 }))).toMatchObject({ level: 1, pct: 98 });
  expect(mascotFor(totals({ logged_days: 75 }))).toMatchObject({
    level: 2,
    xp: 150,
    pct: 0,
    nextXp: 400,
    gear: ['goggles', 'coffee'],
    nextGear: ['headband'],
  });
  // Quien ya estaba en el nivel 5 sigue en el 5.
  expect(mascotFromXp(1500)).toMatchObject({ level: 5, name: 'Sólido', nextXp: 3000, nextGear: ['crown'] });
});

it('nivel máximo: pct 100, sin siguiente nivel ni accesorios pendientes', () => {
  expect(mascotFromXp(3000)).toMatchObject({
    level: 6,
    name: 'Leyenda',
    pct: 100,
    nextXp: null,
    nextName: null,
    nextGear: [],
  });
  expect(mascotFromXp(3000).gear).toHaveLength(MASCOT_GEAR.length);
});

it('el avance hacia el siguiente nivel es proporcional', () => {
  expect(mascotFromXp(275).pct).toBe(50);
});

it('sin elección lleva lo más reciente de cada zona; el antifaz solo si se elige', () => {
  expect(wornGear(1, {})).toEqual([]);
  expect(wornGear(2, {})).toEqual(['goggles', 'coffee']);
  expect(wornGear(6, {})).toEqual(['crown', 'headband', 'dumbbell']);
  expect(wornGear(5, { frente: 'mask' })).toEqual(['chef', 'mask', 'dumbbell']);
});

it('"ninguno" deja la zona vacía; un accesorio bloqueado o de otra zona se ignora', () => {
  expect(wornGear(4, { cabeza: null, mano: 'coffee' })).toEqual(['headband', 'coffee']);
  expect(wornGear(2, { cabeza: 'crown', frente: 'coffee' })).toEqual(['goggles', 'coffee']);
});
