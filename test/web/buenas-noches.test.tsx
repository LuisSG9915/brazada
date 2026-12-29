// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { LocationProvider } from 'preact-iso';

vi.mock('../../src/web/today', async (orig) => ({
  ...(await orig<typeof import('../../src/web/today')>()),
  todayLocal: () => '2026-12-26',
}));

const careMock = vi.hoisted(() => ({ value: null as { holds: string; hideActivation: boolean } | null }));
vi.mock('../../src/web/breath/use-care', () => ({ useBreathCare: () => careMock.value }));

import { BuenasNoches } from '../../src/web/screens/BuenasNoches';

beforeEach(() => {
  localStorage.clear();
  careMock.value = { holds: 'libre', hideActivation: false };
});

afterEach(() => {
  cleanup();
});

it('guarda checkboxes y estado nocturno en brazada.night_ritual', () => {
  render(
    <LocationProvider>
      <BuenasNoches />
    </LocationProvider>,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Dejé el celular en silencio' }));
  fireEvent.click(screen.getByRole('button', { name: 'En calma' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar la noche' }));

  expect(screen.getByText(/Buenas noches\. Que descanses con calma\./)).toBeTruthy();
  const saved = JSON.parse(localStorage.getItem('brazada.night_ritual') ?? '{}');
  expect(saved).toMatchObject({ date: '2026-12-26', checks: ['phone'], mood: 'En calma' });
});

it('Empezar lleva a la sesión nocturna y guarda el ritual antes de salir', () => {
  render(
    <LocationProvider>
      <BuenasNoches />
    </LocationProvider>,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Bajé la luz del cuarto' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mente inquieta' }));
  const link = screen.getByRole('link', { name: 'Empezar' });
  expect(link.getAttribute('href')).toBe('/respiracion?p=478&t=night&m=3&go=1');
  fireEvent.click(link);
  cleanup();
  render(
    <LocationProvider>
      <BuenasNoches />
    </LocationProvider>,
  );
  expect(screen.getByRole('checkbox', { name: 'Bajé la luz del cuarto' }).getAttribute('aria-checked')).toBe('true');
  expect(screen.getByRole('button', { name: 'Mente inquieta' }).getAttribute('aria-pressed')).toBe('true');
});

it('muestra el ritmo que de verdad empezará', () => {
  const r = render(
    <LocationProvider>
      <BuenasNoches />
    </LocationProvider>,
  );
  expect(screen.getByText('4-7-8 · 3 min')).toBeTruthy();
  careMock.value = { holds: 'evitar', hideActivation: true };
  r.rerender(
    <LocationProvider>
      <BuenasNoches />
    </LocationProvider>,
  );
  expect(screen.getByText('Suave 4-6 · 3 min')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Respirar' })).toBeNull();
});

it('lee un ritual antiguo con cyclesDone', () => {
  localStorage.setItem(
    'brazada.night_ritual',
    JSON.stringify({ date: '2026-12-26', checks: ['phone'], mood: null, cyclesDone: 4 }),
  );
  render(
    <LocationProvider>
      <BuenasNoches />
    </LocationProvider>,
  );
  expect(screen.getByRole('checkbox', { name: 'Dejé el celular en silencio' }).getAttribute('aria-checked')).toBe(
    'true',
  );
});

it('mientras se lee el perfil no promete un ritmo, pero ya se puede empezar', () => {
  careMock.value = null;
  render(
    <LocationProvider>
      <BuenasNoches />
    </LocationProvider>,
  );
  expect(screen.queryByText(/· 3 min/)).toBeNull();
  expect(screen.getByRole('link', { name: 'Empezar' })).toBeTruthy();
});

it('el toque prepara el audio solo si hay un sonido elegido', () => {
  const resume = vi.fn(async () => undefined);
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'suspended';
      resume = resume;
    },
  );
  render(
    <LocationProvider>
      <BuenasNoches />
    </LocationProvider>,
  );
  fireEvent.click(screen.getByRole('link', { name: 'Empezar' }));
  expect(resume).not.toHaveBeenCalled();
  localStorage.setItem('breath-prefs', JSON.stringify({ soundscape: 'oleaje' }));
  fireEvent.click(screen.getByRole('link', { name: 'Empezar' }));
  expect(resume).toHaveBeenCalledTimes(1);
  localStorage.setItem('breath-prefs', JSON.stringify({ soundscape: 'silencio', voice: 'inicio' }));
  fireEvent.click(screen.getByRole('link', { name: 'Empezar' }));
  expect(resume).toHaveBeenCalledTimes(2); // solo la voz también lo necesita
  vi.unstubAllGlobals();
});

it('salir a respirar no dice que la noche ya se cerró', () => {
  const pantalla = () =>
    render(
      <LocationProvider>
        <BuenasNoches />
      </LocationProvider>,
    );
  pantalla();
  fireEvent.click(screen.getByRole('link', { name: 'Empezar' }));
  cleanup();
  pantalla();
  expect(screen.queryByText('Ritual guardado para esta noche.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar la noche' }));
  fireEvent.click(screen.getByRole('link', { name: 'Empezar' }));
  cleanup();
  pantalla();
  expect(screen.getByText('Ritual guardado para esta noche.')).toBeTruthy();
});

it('ir a los sonidos para dormir guarda lo marcado', () => {
  render(
    <LocationProvider>
      <BuenasNoches />
    </LocationProvider>,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Bajé la luz del cuarto' }));
  const link = screen.getByRole('link', { name: 'Elegir un sonido' });
  expect(link.getAttribute('href')).toBe('/sonidos-dormir');
  fireEvent.click(link);
  expect(JSON.parse(localStorage.getItem('brazada.night_ritual') ?? '{}')).toMatchObject({
    checks: ['lights'],
    closed: false,
  });
});
