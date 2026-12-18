import { it, expect } from 'vitest';
import { MASCOT_GEAR, MASCOT_LEVELS, mascotFor, mascotXp, type MascotTotals } from '../../src/shared/mascot';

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

it('los 5 niveles con sus umbrales exactos', () => {
  expect(MASCOT_LEVELS.map((l) => l.xp)).toEqual([0, 150, 400, 800, 1500]);
  expect(mascotFor(totals())).toMatchObject({ level: 1, name: 'Cría', xp: 0, pct: 0, nextXp: 150, nextName: 'Exploradora', gear: [], nextGear: 'goggles' });
  // 148 XP sigue en Cría; 150 exactos sube a Exploradora.
  expect(mascotFor(totals({ logged_days: 74 }))).toMatchObject({ level: 1, pct: 98 });
  expect(mascotFor(totals({ logged_days: 75 }))).toMatchObject({ level: 2, name: 'Exploradora', xp: 150, pct: 0, nextXp: 400, nextName: 'Nadadora', gear: ['goggles'], nextGear: 'gorro' });
  expect(mascotFor(totals({ logged_days: 200 }))).toMatchObject({ level: 3, name: 'Nadadora', gear: ['goggles', 'gorro'], nextGear: 'toalla' });
  expect(mascotFor(totals({ logged_days: 400 }))).toMatchObject({ level: 4, name: 'Maratonista', gear: ['goggles', 'gorro', 'toalla'], nextGear: 'medalla' });
});

it('nivel máximo: pct 100, sin siguiente nivel ni siguiente accesorio', () => {
  const m = mascotFor(totals({ logged_days: 750 }));
  expect(m).toMatchObject({ level: 5, name: 'Leyenda', xp: 1500, pct: 100, nextXp: null, nextName: null, nextGear: null });
  expect(m.gear).toEqual(['goggles', 'gorro', 'toalla', 'medalla']);
});

it('el avance hacia el siguiente nivel es proporcional', () => {
  // 275 XP entre 150 y 400: la mitad del tramo.
  expect(mascotFor(totals({ logged_days: 75, workouts: 25 })).pct).toBe(50);
});

it('cada accesorio se desbloquea en su nivel y la lista cubre los 4', () => {
  expect(MASCOT_GEAR.map((g) => g.level)).toEqual([2, 3, 4, 5]);
  for (const g of MASCOT_GEAR) {
    const before = mascotFor(totals({ logged_days: Math.floor((MASCOT_LEVELS[g.level - 1].xp - 1) / 2) }));
    const at = mascotFor(totals({ logged_days: Math.ceil(MASCOT_LEVELS[g.level - 1].xp / 2) }));
    expect(before.gear).not.toContain(g.gear);
    expect(at.gear).toContain(g.gear);
  }
});
