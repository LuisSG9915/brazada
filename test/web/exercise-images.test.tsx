import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/preact';
import { ExerciseImages } from '../../src/web/components/ExerciseImages';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const active = (c: Element) => c.querySelector('figure.on figcaption')?.textContent;

it('cada foto dice si es el inicio o el final y deja tiempo para verla', () => {
  const { container } = render(<ExerciseImages name="Gusano" images={['/a.jpg', '/b.jpg']} />);
  expect(active(container)).toBe('1 · Inicio');
  act(() => {
    vi.advanceTimersByTime(1100);
  });
  expect(active(container)).toBe('1 · Inicio');
  act(() => {
    vi.advanceTimersByTime(700);
  });
  expect(active(container)).toBe('2 · Final');
});

it('se puede pausar en una pose y seguir después', () => {
  const { container } = render(<ExerciseImages name="Gusano" images={['/a.jpg', '/b.jpg']} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pausar movimiento de Gusano' }));
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(active(container)).toBe('1 · Inicio');
  fireEvent.click(screen.getByRole('button', { name: 'Ver movimiento de Gusano' }));
  act(() => {
    vi.advanceTimersByTime(1800);
  });
  expect(active(container)).toBe('2 · Final');
});

it('con una sola foto no hay etiqueta ni botón', () => {
  const { container } = render(<ExerciseImages name="Plancha" images={['/a.jpg']} />);
  expect(container.querySelector('figcaption')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});
