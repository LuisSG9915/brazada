import { expect, it } from 'vitest';
import { BIKE, WARMUP_IDS } from '../../src/shared/combined-session';
import { howTo } from '../../src/shared/exercise-howto';

it('cada ejercicio de calentamiento explica cómo hacerlo en al menos dos pasos', () => {
  for (const id of [BIKE, ...WARMUP_IDS]) expect(howTo(id)?.length ?? 0, id).toBeGreaterThanOrEqual(2);
});

it('círculos de cadera: se levanta la rodilla al lado y se cambia de pierna', () => {
  const text = howTo('fx_Hip_Circles_prone')!.join(' ');
  expect(text).toMatch(/cuatro puntos/);
  expect(text).toMatch(/rodilla/);
  expect(text).toMatch(/cambia de pierna/);
});

it('ejercicio sin instrucciones devuelve undefined', () => {
  expect(howTo('ex_desconocido')).toBeUndefined();
});
