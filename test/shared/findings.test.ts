import { it, expect } from 'vitest';
import { findPatterns, MIN_GROUP, type FindingDay } from '../../src/shared/findings';
import { addDays } from '../../src/shared/dates';

const START = '2026-09-14'; // lunes
const build = (n: number, f: (i: number, date: string) => Partial<FindingDay>): FindingDay[] =>
  Array.from({ length: n }, (_, i) => { const date = addDays(START, i); return { date, kcal: 2000, protein_g: 120, meals: 3, workouts: 0, sleep_h: null, ...f(i, date) }; });
const ids = (d: FindingDay[]) => findPatterns(d).map((f) => f.id);

it('sin datos o sin diferencias no inventa nada', () => {
  expect(findPatterns([])).toEqual([]);
  expect(ids(build(60, () => ({})))).toEqual([]);
});

it('días de entreno vs. sin entreno: exige muestra y diferencia real', () => {
  const days = build(40, (i) => (i % 2 ? { workouts: 1, kcal: 2400 } : {}));
  const f = findPatterns(days).find((x) => x.id === 'entreno_calorias')!;
  expect(f.title).toBe('Comes más los días que entrenas');
  expect(f.detail).toContain('2400 kcal');
  expect(f.detail).toContain('2000 kcal');
  expect(f.detail).toContain('400 kcal de diferencia');
  expect(ids(build(40, (i) => (i % 2 ? { workouts: 1, kcal: 2100 } : {})))).not.toContain('entreno_calorias'); // 100 kcal: ruido
  const few = build(40, (i) => (i < MIN_GROUP - 1 ? { workouts: 1, kcal: 3000 } : {}));
  expect(ids(few)).not.toContain('entreno_calorias');
});

it('entrenar y comer menos se redacta al revés', () => {
  expect(findPatterns(build(40, (i) => (i % 2 ? { workouts: 1, kcal: 1600 } : {}))).find((x) => x.id === 'entreno_calorias')!.title).toBe('Comes menos los días que entrenas');
});

it('días sin registro no cuentan como 0 kcal', () => {
  const days = build(40, (i) => (i % 2 ? { workouts: 1, kcal: 2000 } : i % 5 === 0 ? { meals: 0, kcal: 0 } : {}));
  expect(ids(days)).not.toContain('entreno_calorias');
});

it('fin de semana vs. entre semana', () => {
  const days = build(42, (i) => (i % 7 >= 5 ? { kcal: 2600 } : {}));
  const f = findPatterns(days).find((x) => x.id === 'fin_de_semana')!;
  expect(f.title).toBe('Los fines de semana comes más');
  expect(f.detail).toContain('600 kcal de diferencia');
});

it('sueño: compara la comida del día siguiente a dormir poco vs. dormir bien', () => {
  const days = build(40, (i) => {
    const slept = i % 2 ? 5.5 : 8;
    // El día siguiente a una noche corta (i impar) come más.
    return { sleep_h: slept, kcal: i % 2 === 0 && i > 0 ? 2450 : 2000 };
  });
  const f = findPatterns(days).find((x) => x.id === 'sueno_calorias')!;
  expect(f.title).toBe('Comes más cuando duermes poco');
  expect(f.detail).toMatch(/menos de 6.5 h comes en promedio 2450 kcal/);
  expect(ids(build(40, () => ({ sleep_h: 5 })))).not.toContain('sueno_calorias'); // un solo grupo
  expect(ids(build(40, () => ({ sleep_h: null })))).not.toContain('sueno_calorias');
});

it('día de la semana en que más se olvida registrar: pide 4 semanas y diferencia clara', () => {
  const miercoles = (i: number) => i % 7 === 2;
  const days = build(56, (i) => (miercoles(i) && i % 14 !== 2 ? { meals: 0, kcal: 0 } : {}));
  const f = findPatterns(days).find((x) => x.id === 'dia_olvidado')!;
  expect(f.title).toBe('Los miércoles se te olvida registrar');
  expect(f.detail).toContain('50 %');
  expect(f.detail).toContain('100 %');
  expect(ids(build(21, (i) => (i % 7 === 2 ? { meals: 0, kcal: 0 } : {})))).not.toContain('dia_olvidado'); // menos de 4 semanas
  expect(ids(build(56, (i) => (i === 2 || i === 16 ? { meals: 0, kcal: 0 } : {})))).not.toContain('dia_olvidado'); // 75 %: no es tan bajo
});
