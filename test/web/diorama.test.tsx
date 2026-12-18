import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/preact';
import { Diorama } from '../../src/web/components/Diorama';
import { setUserTz } from '../../src/web/today';

afterEach(() => { vi.useRealTimers(); setUserTz(null); });

it('el cielo cambia a la hora debida con la app abierta', () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-18T18:59:30Z'));
  setUserTz('UTC');
  const { container } = render(<Diorama isToday items={{ food: false, workout: false, recovery: false }} mood="happy" onMascot={() => {}} />);
  const time = () => container.querySelector('.diorama')!.getAttribute('data-time');
  expect(time()).toBe('afternoon');
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(time()).toBe('night');
});
