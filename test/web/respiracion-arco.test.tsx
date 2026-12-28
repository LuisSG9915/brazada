import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/preact';

const save = vi.fn(async (..._a: any[]) => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));
const sound = vi.hoisted(() => ({
  prepare: vi.fn(async () => true),
  start: vi.fn(),
  setMode: vi.fn(),
  update: vi.fn(),
  setMuted: vi.fn(),
  bell: vi.fn(),
  phaseChime: vi.fn(),
  stop: vi.fn(),
}));
vi.mock('../../src/web/breath/audio', () => ({ createBreathSound: () => sound }));

const careMock = vi.hoisted(() => ({ value: null as { holds: string; hideActivation: boolean } | null }));
vi.mock('../../src/web/breath/use-care', () => ({ useBreathCare: () => careMock.value }));
const hourMock = vi.hoisted(() => vi.fn(() => 12));
vi.mock('../../src/web/today', async (orig) => ({ ...(await orig<any>()), hourInTz: () => hourMock() }));

import { Respiracion } from '../../src/web/screens/Respiracion';
import { localDb } from '../../src/web/db/local';

const vibrate = vi.fn((..._a: any[]) => true);

beforeEach(async () => {
  careMock.value = { holds: 'libre', hideActivation: false };
  hourMock.mockReturnValue(12);
  save.mockClear();
  vibrate.mockClear();
  for (const f of Object.values(sound)) f.mockClear();
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  await localDb.table('profile').clear();
  await localDb.table('wellness').clear();
  await localDb.table('workout').clear();
  await localDb.table('practice_log').clear();
  vi.useFakeTimers();
});

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.useRealTimers();
  delete (navigator as any).vibrate;
});

const phaseText = () => document.querySelector('.breath-phase')?.textContent ?? '';
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const flush = async () => {
  await act(async () => {});
  await act(async () => {
    await Promise.resolve();
  });
};
const showControls = () => click('Mostrar controles');
const sesion = (ritmo: RegExp, minutos: string) => {
  render(<Respiracion />);
  click(ritmo);
  click(minutos);
  click('Empezar');
  tick(3100);
  tick(20);
};
const ciclo = () => document.querySelector('.breath-cycle')?.textContent?.replace(/\s+/g, ' ').trim();
const tiempo = () => document.querySelector('.breath-time')?.textContent;
const estado = () => screen.getAllByRole('status').map((e) => e.textContent);

it('Suave de 3 min: entrada, principal y cierre, y guarda la sesión completa', async () => {
  sesion(/Suave 4-6/, '3 min');
  expect(ciclo()).toBe('Entrada · Ciclo 1 de 5');
  expect(tiempo()).toBe('3:02');
  tick(40_000);
  expect(ciclo()).toBe('Principal · Ciclo 1 de 12');
  expect(phaseText()).toBe('Inhala');
  expect(estado()).toContain('Parte principal. Inhala');
  tick(5_000);
  expect(estado()).toContain('Exhala');
  tick(115_000);
  expect(ciclo()).toBe('Cierre · Ciclo 1 de 2');
  expect(estado()).toContain('Cierre. Inhala');
  tick(22_000);
  await flush();
  expect(screen.getByText('Sesión completada')).toBeTruthy();
  const fila = save.mock.calls[0][1];
  // 19 ciclos en 182 s: el ritmo guardado es el promedio de toda la sesión.
  expect(fila).toMatchObject({ pattern: 'suave', cycles: 19, duration_sec: 182, minutes: 3, rate_guided: 6.3 });
  expect(fila.custom_phases).toBeUndefined();
});

it('4-7-8 entra sin retener y termina sin retener', () => {
  sesion(/4-7-8/, '3 min');
  expect(ciclo()).toBe('Entrada · Ciclo 1 de 4');
  tick(4_000);
  expect(phaseText()).toBe('Exhala');
  tick(44_000);
  expect(ciclo()).toBe('Principal · Ciclo 1 de 6');
  tick(4_000);
  expect(phaseText()).toBe('Sostén');
});

it('terminar a media parte principal guarda solo los ciclos completos', async () => {
  sesion(/Suave 4-6/, '3 min');
  tick(55_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ cycles: 6, duration_sec: 55, rate_guided: 7.2 });
});

it('Caja de 6 s conserva sus fases propias al guardar', async () => {
  render(<Respiracion />);
  click(/Caja 4-4-4-4/);
  click('6 s');
  click('Empezar');
  tick(3100);
  expect(ciclo()).toMatch(/^Entrada · Ciclo 1/);
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  const fases = JSON.parse(save.mock.calls[0][1].custom_phases);
  expect(fases.map((p: { ms: number }) => p.ms)).toEqual([6000, 6000, 6000, 6000]);
});

it('en pausa, el ritmo y +2 min actualizan la pantalla sin moverla de sitio', () => {
  sesion(/Suave 4-6/, '3 min');
  tick(45_000);
  showControls();
  click('Pausa');
  expect(ciclo()).toBe('Principal · Ciclo 1 de 12');
  click('+2 min');
  expect(ciclo()).toBe('Principal · Ciclo 1 de 24');
  click('Más lento (+0.5 s)');
  // El ciclo en curso más 228 s entre 11 s: 21 ciclos.
  expect(ciclo()).toBe('Principal · Ciclo 1 de 22');
  click('Continuar');
  tick(1_000);
  expect(ciclo()).toBe('Principal · Ciclo 1 de 22');
});

it('SOS y las sesiones cortas no tienen partes', () => {
  render(<Respiracion />);
  click('SOS · 90 s');
  tick(3100);
  tick(20);
  expect(ciclo()).toBe('Ciclo 1 de 10');
  cleanup();
  sesion(/Suave 4-6/, '1 min');
  expect(ciclo()).toBe('Ciclo 1 de 6');
});
