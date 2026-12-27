import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/preact';
import { ExerciseImages } from '../../src/web/components/ExerciseImages';

const PHOTOS = ['/a.jpg', '/b.jpg'];
const drawing = (c: Element) => c.querySelector('svg')!.innerHTML;
const run = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('muestra el movimiento en lugar de las fotos y cambia el texto de la fase', () => {
  const { container } = render(<ExerciseImages id="ex_plancha" name="Plancha" images={PHOTOS} />);
  expect(screen.getByRole('img', { name: 'Animación de Plancha' })).toBeTruthy();
  expect(container.querySelector('img')).toBeNull();
  const start = drawing(container);
  run(1200);
  expect(drawing(container)).not.toBe(start);
  expect(screen.getByText(/Sube las rodillas/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Ver fotos' })).toBeNull();
});

it('se pausa, sigue y va más lento', () => {
  const { container } = render(<ExerciseImages id="fx_Bodyweight_Squat" name="Sentadilla" images={[]} />);
  run(1500);
  fireEvent.click(screen.getByRole('button', { name: 'Pausar movimiento de Sentadilla' }));
  const held = drawing(container);
  run(3000);
  expect(drawing(container)).toBe(held);
  fireEvent.click(screen.getByRole('button', { name: 'Ver movimiento de Sentadilla' }));
  run(200);
  expect(drawing(container)).not.toBe(held);
  const slow = screen.getByRole('button', { name: 'Lento: Sentadilla' });
  fireEvent.click(slow);
  expect(slow.getAttribute('aria-pressed')).toBe('true');
});

it('la rutina en pausa la detiene y esconde sus controles', () => {
  const { container, rerender } = render(<ExerciseImages id="ex_plancha" name="Plancha" images={PHOTOS} paused />);
  const held = drawing(container);
  run(2000);
  expect(drawing(container)).toBe(held);
  expect(screen.queryByRole('button')).toBeNull();
  rerender(<ExerciseImages id="ex_plancha" name="Plancha" images={PHOTOS} />);
  run(1200);
  expect(drawing(container)).not.toBe(held);
});

it('con movimiento reducido empieza quieta y se reproduce al tocarla', () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const { container } = render(<ExerciseImages id="ex_plancha" name="Plancha" images={PHOTOS} />);
  const held = drawing(container);
  run(2000);
  expect(drawing(container)).toBe(held);
  fireEvent.click(screen.getByRole('button', { name: 'Ver movimiento de Plancha' }));
  run(1200);
  expect(drawing(container)).not.toBe(held);
});

it('fuera de pantalla no gasta batería', () => {
  let seen: (e: { isIntersecting: boolean }[]) => void = () => undefined;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: typeof seen) {
        seen = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
  const { container } = render(<ExerciseImages id="ex_plancha" name="Plancha" images={PHOTOS} />);
  const held = drawing(container);
  run(2000);
  expect(drawing(container)).toBe(held);
  act(() => seen([{ isIntersecting: true }]));
  run(1200);
  expect(drawing(container)).not.toBe(held);
});

it('la ficha deja ver las fotos y volver; sin fotos no lo ofrece', () => {
  const { container, unmount } = render(<ExerciseImages id="ex_plancha" name="Plancha" images={PHOTOS} photosToggle />);
  fireEvent.click(screen.getByRole('button', { name: 'Ver fotos' }));
  expect(container.querySelectorAll('img')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Ver animación' }));
  expect(screen.getByRole('img', { name: 'Animación de Plancha' })).toBeTruthy();
  unmount();
  render(<ExerciseImages id="ex_burpees" name="Burpees" images={[]} photosToggle />);
  expect(screen.getByRole('img', { name: 'Animación de Burpees' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Ver fotos' })).toBeNull();
});

it('un ejercicio sin animación conserva sus fotos', () => {
  const { container } = render(
    <ExerciseImages id="sin_animacion" name="Ejercicio con fotos" images={PHOTOS} photosToggle />,
  );
  expect(container.querySelectorAll('img')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Ver animación' })).toBeNull();
});

it('mientras corre el tiempo, la plancha se queda en la postura; los escaladores siguen moviéndose', () => {
  const plank = render(<ExerciseImages id="ex_plancha" name="Plancha" images={PHOTOS} holding />);
  const held = drawing(plank.container);
  for (let i = 0; i < 8; i++) {
    run(1000);
    expect(drawing(plank.container)).toBe(held);
    expect(screen.getByText('Aprieta abdomen y glúteos, y respira.')).toBeTruthy();
  }
  plank.unmount();
  const bug = render(<ExerciseImages id="fx_Mountain_Climbers" name="Escaladores" images={PHOTOS} holding />);
  const start = drawing(bug.container);
  run(1500);
  expect(drawing(bug.container)).not.toBe(start);
});
