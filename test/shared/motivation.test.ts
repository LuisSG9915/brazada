import { expect, it } from 'vitest';
import { MOTIVATION, effortRep, effortSecond, pickPhrase, restAllows, type Moment } from '../../src/shared/motivation';

const all = Object.values(MOTIVATION).flat();
const none = () => false;

it('son 22 frases distintas en cuatro momentos', () => {
  expect(Object.entries(MOTIVATION).map(([m, list]) => [m, list.length])).toEqual([
    ['arranque', 5],
    ['esfuerzo', 6],
    ['descanso', 7],
    ['cierre', 4],
  ]);
  expect(new Set(all).size).toBe(22);
});

it('ninguna habla de peso, calorías, cuerpo ni culpa', () => {
  expect(all.filter((p) => /peso|kilo|calor|quem|grasa|cuerpo|flac|gord|culpa/i.test(p))).toEqual([]);
});

it('en repeticiones va cerca del 40 %, si hay tiempo y nadie nombra el movimiento', () => {
  expect(effortRep({ target: 10, repSeconds: 3, namesNext: none })).toBe(4);
  expect(effortRep({ target: 8, repSeconds: 4, namesNext: none })).toBe(3);
  expect(effortRep({ target: 7, repSeconds: 4, namesNext: none })).toBeNull();
  expect(effortRep({ target: 10, repSeconds: 2.9, namesNext: none })).toBeNull();
  expect(effortRep({ target: 10, repSeconds: 3, namesNext: (rep) => rep === 4 })).toBeNull();
});

it('por tiempo va al 40 % de metas de 30 s o más', () => {
  expect(effortSecond(30)).toBe(12);
  expect(effortSecond(60)).toBe(24);
  expect(effortSecond(29)).toBeNull();
  // Tramos de carrera o de intervalos: la meta no tiene fin para el temporizador.
  expect(effortSecond(Infinity)).toBeNull();
});

it('en el descanso deja libres el principio y la cuenta final', () => {
  expect(restAllows({ totalS: 60, leftS: 50 })).toBe(true);
  expect(restAllows({ totalS: 60, leftS: 53 })).toBe(false);
  expect(restAllows({ totalS: 60, leftS: 10 })).toBe(false);
  expect(restAllows({ totalS: 60, leftS: 11 })).toBe(true);
  expect(restAllows({ totalS: 29, leftS: 15 })).toBe(false);
});

it('nunca repite la anterior', () => {
  for (const m of Object.keys(MOTIVATION) as Moment[])
    for (const last of MOTIVATION[m])
      for (const r of [0, 0.5, 0.999]) {
        const next = pickPhrase(m, last, r);
        expect(MOTIVATION[m]).toContain(next);
        expect(next).not.toBe(last);
      }
  expect(pickPhrase('cierre', null, 0)).toBe('Lo lograste.');
});
