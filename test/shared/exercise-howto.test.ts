import { expect, it } from 'vitest';
import { BIKE, WARMUP_IDS } from '../../src/shared/combined-session';
import { howTo } from '../../src/shared/exercise-howto';
import { parseCsv } from '../../scripts/seed-lib';
import { readFileSync } from 'node:fs';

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

it('los 308 ejercicios del catálogo tienen entre 2 y 4 pasos cortos', () => {
  const read = (f: string) => parseCsv(readFileSync(`data/${f}`, 'utf8'));
  const ids = [
    ...read('exercise-level.csv').map((r) => r.id),
    ...read('exercise-map-2.csv').map((r) => `fx_${r.fedb_id}`),
  ];
  expect(ids).toHaveLength(308);
  for (const id of ids) {
    const steps = howTo(id) ?? [];
    expect(steps.length, id).toBeGreaterThanOrEqual(2);
    expect(steps.length, id).toBeLessThanOrEqual(4);
    for (const s of steps) expect(s, id).toMatch(/^\p{Lu}.{8,150}\.$/u);
  }
});
