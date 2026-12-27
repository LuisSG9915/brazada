import { expect, it } from 'vitest';
import { canDoAtHome, homeCatalog, type HomeKit } from '../../src/shared/home-catalog';
import { NEEDS } from '../../src/shared/home-gear';
import type { StartingContext } from '../../src/shared/starting-weight';
import { seededCatalog } from '../helpers/catalog';
import { homeGear, pairs } from '../helpers/gear';

const catalog = seededCatalog();
const byId = new Map(catalog.map((e) => [e.id, e]));
const starting: StartingContext = {
  date: '2026-12-23',
  lifts: [],
  bodyKg: 80,
  sex: 'M',
  beginner: true,
  reduce: { hold: false, pain: false, shortSleep: false, deload: false },
};
const kit = (gear = homeGear(), over: Partial<StartingContext> = {}): HomeKit => ({
  gear,
  starting: { ...starting, ...over },
  goal: 'mantener',
  minRir: 1,
});
const PRESS = byId.get('fx_Dumbbell_Floor_Press')!;

it('sin banco solo quedan ejercicios que se pueden hacer', () => {
  const ids = homeCatalog(catalog, kit()).map((e) => e.id);
  expect(ids).toContain('fx_Dumbbell_Floor_Press');
  expect(ids).toContain('ex_remo_mancuerna');
  expect(ids.filter((id) => NEEDS[id])).toEqual([]);
  expect(ids).not.toContain('ex_press_banca');
});

it('conserva los de una rutina ya armada', () => {
  const ids = homeCatalog(catalog, kit(), ['ex_aperturas']).map((e) => e.id);
  expect(ids).toContain('ex_aperturas');
  expect(ids).not.toContain('ex_press_frances');
});

it('el peso más ligero debe permitir 6 repeticiones con la reserva pedida', () => {
  // 1RM 17.6: con 13.5 salen 7; con 15, 3.
  expect(canDoAtHome(PRESS, kit(homeGear({ dumbbells: pairs([13.5, 2]) })))).toBe(true);
  expect(canDoAtHome(PRESS, kit(homeGear({ dumbbells: pairs([15, 2]) })))).toBe(false);
  expect(canDoAtHome(PRESS, kit(homeGear({ dumbbells: pairs([5, 2], [15, 2]) })))).toBe(true);
});

it('quien ya lo hizo con ese peso lo conserva aunque hoy ande cansado', () => {
  const lifts = [
    { exercise_id: PRESS.id, date: '2026-12-20', sets: Array(3).fill({ reps: 6, weight_kg: 15, rir: 2 }) },
  ];
  const tired = { ...starting.reduce, shortSleep: true };
  expect(canDoAtHome(PRESS, kit(homeGear({ dumbbells: pairs([15, 2]) }), { lifts, reduce: tired }))).toBe(true);
});

it('sin con qué estimar solo revisa el equipo y el par', () => {
  const none = { bodyKg: null };
  expect(canDoAtHome(PRESS, kit(homeGear({ dumbbells: pairs([15, 2]) }), none))).toBe(true);
  expect(canDoAtHome(PRESS, kit(homeGear({ dumbbells: pairs([15, 1]) }), none))).toBe(false);
  expect(canDoAtHome({ id: 'own_1', name: 'Mío', muscle_groups: ['pecho'], place: 'casa', images: [] }, kit())).toBe(
    true,
  );
});
