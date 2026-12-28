import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));
vi.mock('../../src/web/breath/use-care', () => ({
  useBreathCare: () => ({ holds: 'libre', hideActivation: false }),
}));
const hora = vi.hoisted(() => vi.fn(() => 12));
vi.mock('../../src/web/today', async (orig) => ({ ...(await orig<any>()), hourInTz: () => hora() }));

import { addDays } from '../../src/shared/dates';
import { loadProgress } from '../../src/web/breath/progress-store';
import { Respiracion } from '../../src/web/screens/Respiracion';
import { localDb } from '../../src/web/db/local';
import { todayLocal } from '../../src/web/today';

const CLAVE = 'breath-progress';
const PREGUNTA = '¿Probamos 5 minutos la próxima vez?';
const pregunta = () => screen.queryByText(PREGUNTA);
const boton = (name: string | RegExp) => screen.getByRole('button', { name });
const elegida = (name: string) => boton(name).getAttribute('aria-pressed');
const cuadros = () => act(() => new Promise<void>((r) => setTimeout(r, 80)));

beforeEach(async () => {
  localStorage.clear();
  hora.mockReturnValue(12);
  window.history.replaceState({}, '', '/');
  for (const t of ['profile', 'wellness', 'workout', 'practice_log']) await localDb.table(t).clear();
  const logged_at = new Date().toISOString();
  await localDb.table('practice_log').bulkPut(
    [1, 2].map((d) => ({
      id: `previa${d}`,
      kind: 'respiracion',
      pattern: 'suave',
      minutes: 3,
      duration_sec: 182,
      local_date: addDays(todayLocal(), -d),
      logged_at,
      updated_at: logged_at,
    })),
  );
});

/** Suave de 3 min de principio a fin, adelantando el reloj de la sesión. */
async function practicar(segundos = 183) {
  const r = render(<Respiracion />);
  fireEvent.click(boton(/Suave 4-6/));
  await correr(() => fireEvent.click(boton('Empezar')), segundos);
  return r;
}
async function correr(empezar: () => void, segundos: number) {
  const real = performance.now.bind(performance);
  let salto = 0;
  const reloj = vi.spyOn(performance, 'now').mockImplementation(() => real() + salto);
  empezar();
  salto = 3100;
  await cuadros();
  salto += segundos * 1000;
  await cuadros();
  reloj.mockRestore();
  await screen.findByText('Guardada en tu teléfono.');
}

it('«Sí, 5 minutos» cambia la duración inicial de ese ritmo y solo de ese', async () => {
  const r = await practicar();
  await waitFor(() => expect(pregunta()).toBeTruthy());
  expect(loadProgress().minutes).toEqual({}); // sin un «Sí» no cambia nada
  fireEvent.click(boton('Sí, 5 minutos'));
  expect(pregunta()).toBeNull();
  expect(screen.getByText('Listo: Suave 4-6 empezará en 5 minutos.')).toBeTruthy();
  fireEvent.click(boton('Listo'));
  expect(elegida('5 min')).toBe('true');
  fireEvent.click(boton(/Bajar tras entrenar/));
  expect(elegida('3 min')).toBe('true');
  await act(async () => r.unmount());
  render(<Respiracion />);
  fireEvent.click(boton(/Suave 4-6/));
  expect(elegida('5 min')).toBe('true');
});

it('«Otra vez» después del «Sí» ya dura 5 minutos', async () => {
  await practicar();
  await waitFor(() => expect(pregunta()).toBeTruthy());
  fireEvent.click(boton('Sí, 5 minutos'));
  fireEvent.click(boton('Otra vez'));
  await cuadros();
  fireEvent.click(boton('Mostrar controles'));
  const real = performance.now.bind(performance);
  const reloj = vi.spyOn(performance, 'now').mockImplementation(() => real() + 3100);
  await cuadros();
  expect(document.querySelector('.breath-time')?.textContent).toBe('4:57');
  reloj.mockRestore();
});

it('«Así está bien» conserva los 3 minutos y espera 30 días', async () => {
  const r = await practicar();
  await waitFor(() => expect(pregunta()).toBeTruthy());
  fireEvent.click(boton('Así está bien'));
  expect(screen.getByText('Seguimos con 3 minutos.')).toBeTruthy();
  fireEvent.click(boton('Listo'));
  expect(elegida('3 min')).toBe('true');
  expect(loadProgress().asked).toEqual({ suave: todayLocal() });
  await act(async () => r.unmount());
  const r2 = await practicar();
  await cuadros();
  expect(pregunta()).toBeNull();
  await act(async () => r2.unmount());
  localStorage.setItem(CLAVE, JSON.stringify({ asked: { suave: addDays(todayLocal(), -30) } }));
  await practicar();
  await waitFor(() => expect(pregunta()).toBeTruthy());
});

it('ignorarla cuenta igual', async () => {
  const r = await practicar();
  await waitFor(() => expect(pregunta()).toBeTruthy());
  await act(async () => r.unmount());
  expect(loadProgress().asked).toEqual({ suave: todayLocal() });
});

it('con ánimo final bajo desaparece y no gasta los 30 días', async () => {
  const antes = addDays(todayLocal(), -40);
  localStorage.setItem(CLAVE, JSON.stringify({ asked: { suave: antes } }));
  await practicar();
  await waitFor(() => expect(pregunta()).toBeTruthy());
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Cómo te sientes ahora' })).getByRole('button', { name: 'Mal' }),
  );
  await waitFor(() => expect(pregunta()).toBeNull());
  expect(loadProgress().asked).toEqual({ suave: antes });
});

it('no pregunta de noche', async () => {
  hora.mockReturnValue(22);
  await practicar();
  await cuadros();
  expect(pregunta()).toBeNull();
  expect(loadProgress().asked).toEqual({});
});

it('la sugerencia usa la duración aceptada, y Ajustes permite volver', async () => {
  localStorage.setItem(CLAVE, JSON.stringify({ minutes: { bajar: 5 } }));
  await localDb.table('workout').put({
    id: 'w',
    local_date: todayLocal(),
    started_at: new Date(Date.now() - 50 * 60_000).toISOString(),
    duration_min: 30,
  });
  render(<Respiracion />);
  const heroe = () => screen.getByRole('region', { name: 'Sugerido ahora' });
  await waitFor(() => expect(within(heroe()).getByText('Bajar tras entrenar · 5 min')).toBeTruthy());
  fireEvent.click(boton('Ajustes'));
  fireEvent.click(boton('Volver a las duraciones iniciales'));
  expect(within(heroe()).getByText('Bajar tras entrenar · 3 min')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Volver a las duraciones iniciales' })).toBeNull();
  expect(loadProgress().minutes).toEqual({});
});

it('un enlace con duración manda sobre la aceptada', () => {
  localStorage.setItem(CLAVE, JSON.stringify({ minutes: { suave: 5 } }));
  window.history.pushState({}, '', '/respiracion?p=suave&m=3');
  render(<Respiracion />);
  expect(elegida('3 min')).toBe('true');
});

it('datos dañados no rompen ni cambian duraciones', () => {
  for (const raw of ['{mal', '7', 'null', '{"minutes":{"suave":10,"otro":5},"asked":{"suave":"ayer","caja":3}}']) {
    localStorage.setItem(CLAVE, raw);
    expect(loadProgress(), raw).toEqual({ minutes: {}, asked: {} });
  }
});

it('un «Sí» no alarga otro ritmo al que ya se le había elegido duración a mano', async () => {
  render(<Respiracion />);
  fireEvent.click(boton(/Suave 4-6/));
  fireEvent.click(boton('3 min'));
  await correr(() => fireEvent.click(boton('Empezar')), 183);
  await waitFor(() => expect(pregunta()).toBeTruthy());
  fireEvent.click(boton('Sí, 5 minutos'));
  fireEvent.click(boton('Listo'));
  expect(elegida('5 min')).toBe('true');
  fireEvent.click(boton(/Coherente 5\.5/));
  expect(elegida('3 min')).toBe('true');
  fireEvent.click(boton(/Suave 4-6/));
  expect(elegida('5 min')).toBe('true');
  fireEvent.click(boton('3 min'));
  expect(elegida('3 min')).toBe('true'); // elegir a mano sigue mandando
});

it('al responder, el foco pasa a la confirmación', async () => {
  await practicar();
  await waitFor(() => expect(pregunta()).toBeTruthy());
  boton('Así está bien').focus();
  fireEvent.click(boton('Así está bien'));
  expect(document.activeElement?.textContent).toBe('Seguimos con 3 minutos.');
});

it('ánimo bajo y «Listo» seguidos tampoco gastan los 30 días', async () => {
  await practicar();
  await waitFor(() => expect(pregunta()).toBeTruthy());
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Cómo te sientes ahora' })).getByRole('button', { name: 'Mal' }),
  );
  fireEvent.click(boton('Listo'));
  expect(loadProgress().asked).toEqual({});
});

it('volver a las duraciones iniciales también quita los 5 minutos ya cargados de la sugerencia', async () => {
  localStorage.setItem(CLAVE, JSON.stringify({ minutes: { bajar: 5 } }));
  await localDb.table('workout').put({
    id: 'w',
    local_date: todayLocal(),
    started_at: new Date(Date.now() - 50 * 60_000).toISOString(),
    duration_min: 30,
  });
  render(<Respiracion />);
  await waitFor(() => expect(screen.getByText('Bajar tras entrenar · 5 min')).toBeTruthy());
  fireEvent.click(boton('Ajustar'));
  expect(elegida('5 min')).toBe('true');
  fireEvent.click(boton('Ajustes'));
  fireEvent.click(boton('Volver a las duraciones iniciales'));
  expect(elegida('3 min')).toBe('true');
});

it('en Caja la confirmación no nombra otra duración', async () => {
  const tabla = localDb.table('practice_log');
  await tabla.toCollection().modify({
    pattern: 'caja',
    duration_sec: 180,
    custom_phases: JSON.stringify(['inhale', 'hold', 'exhale', 'hold'].map((type) => ({ type, ms: 5000 }))),
  });
  render(<Respiracion />);
  fireEvent.click(boton(/Caja 4-4-4-4/));
  fireEvent.click(boton('5 s'));
  await correr(() => fireEvent.click(boton('Empezar')), 200);
  await waitFor(() => expect(pregunta()).toBeTruthy());
  fireEvent.click(boton('Sí, 5 minutos'));
  expect(screen.getByText('Listo: Caja empezará en 5 minutos.')).toBeTruthy();
});
