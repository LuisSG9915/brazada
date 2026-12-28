import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { lastFastAt, noteIntenseStart, resetIntenseMemory } from '../../src/web/breath/intense-store';

const KEY = 'breath-intense-last';
const T = 1_800_000_000_000;
const MIN = 60_000;

beforeEach(() => {
  localStorage.clear();
  resetIntenseMemory();
});
afterEach(() => {
  vi.restoreAllMocks();
});

it('anota las de respiración rápida, no Apnea', () => {
  expect(lastFastAt(T)).toBeNull();
  noteIntenseStart('apnea', T);
  expect(lastFastAt(T)).toBeNull();
  for (const [i, id] of (['rondas', 'kapalabhati', 'conectada'] as const).entries()) {
    noteIntenseStart(id, T + i * MIN);
    expect(lastFastAt(T + i * MIN)).toBe(T + i * MIN);
  }
  resetIntenseMemory(); // como al volver a abrir la app
  expect(lastFastAt(T + 5 * MIN)).toBe(T + 2 * MIN);
});

it.each(['x', '{}', 'null', '-5', String(T + 60 * MIN)])(
  'un dato dañado o futuro (%s) espera desde ahora, una vez',
  (raw) => {
    localStorage.setItem(KEY, raw);
    expect(lastFastAt(T)).toBe(T);
    expect(lastFastAt(T + 10 * MIN)).toBe(T);
    resetIntenseMemory();
    expect(lastFastAt(T + 20 * MIN)).toBe(T);
  },
);

it('si no se puede leer, espera desde la primera lectura', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('sin permiso');
  });
  expect(lastFastAt(T)).toBe(T);
  expect(lastFastAt(T + 10 * MIN)).toBe(T);
});

it('si no se puede guardar, la recuerda mientras la app siga abierta', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('lleno');
  });
  noteIntenseStart('rondas', T);
  expect(lastFastAt(T + MIN)).toBe(T);
});
