import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/preact';
import { Diorama } from '../../src/web/components/Diorama';
import { setUserTz } from '../../src/web/today';

afterEach(() => {
  vi.useRealTimers();
  setUserTz(null);
});

it('el cielo cambia a la hora debida con la app abierta', () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-18T18:59:30Z'));
  setUserTz('UTC');
  const { container } = render(
    <Diorama isToday items={{ food: false, workout: false, recovery: false }} mood="happy" onMascot={() => {}} />,
  );
  const time = () => container.querySelector('.diorama')!.getAttribute('data-time');
  expect(time()).toBe('afternoon');
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(time()).toBe('night');
});

it('muestra la escena guardada y la planta viva crece con el agua del día', () => {
  localStorage.setItem('brazada.tali_scene', 'playa');
  const { container, rerender } = render(
    <Diorama
      isToday
      items={{ food: false, workout: false, recovery: false }}
      mood="happy"
      waterMl={0}
      onMascot={() => {}}
    />,
  );
  expect(container.querySelector('.diorama')?.getAttribute('data-scene')).toBe('playa');
  expect(container.querySelector('[data-item="plant"]')).toBeNull();

  rerender(
    <Diorama
      isToday
      items={{ food: false, workout: false, recovery: false }}
      mood="happy"
      waterMl={1600}
      onMascot={() => {}}
    />,
  );
  expect(container.querySelector('[data-item="plant"]')?.getAttribute('data-stage')).toBe('3');
  localStorage.clear();
});
