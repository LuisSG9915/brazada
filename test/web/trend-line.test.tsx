import { it, expect } from 'vitest';
import { render } from '@testing-library/preact';
import { TrendLine } from '../../src/web/components/TrendLine';

const ticks = (values: number[]) => {
  const buckets = values.map((value, i) => ({ key: `2026-0${i + 1}`, value }));
  const { container } = render(
    <TrendLine title="t" view="month" buckets={buckets} fmt={String} color="red" label={() => null} />,
  );
  return [...container.querySelectorAll('.trend-tick')].map((t) => Number(t.textContent));
};

it('el eje no baja de cero cuando los datos no son negativos', () => {
  expect(ticks([800, 0])).toEqual([920, 460, 0]);
});

it('lejos de cero, el eje sigue ajustado a los datos', () => {
  expect(Math.min(...ticks([70, 72]))).toBeGreaterThan(60);
});
