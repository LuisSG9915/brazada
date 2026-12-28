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
import { holdNote, swapNote } from '../../src/shared/breath/care';
import { addPreset } from '../../src/web/breath/presets';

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
const evitar = { holds: 'evitar', hideActivation: true };
const empezar = () => screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement;

it('sin condición: muestra la nota y deja empezar', () => {
  render(<Respiracion />);
  click(/Caja 4-4-4-4/);
  expect(screen.getByText(holdNote('libre'))).toBeTruthy();
  expect(empezar().disabled).toBe(false);
});

it('con condición: pide aceptar, no la nombra y ofrece otro ritmo', () => {
  careMock.value = evitar;
  render(<Respiracion />);
  click(/Caja 4-4-4-4/);
  expect(document.body.textContent).not.toMatch(/embarazo|hipertensi/i);
  expect(empezar().disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Lo entiendo' }));
  expect(empezar().disabled).toBe(false);
  click('Usar un ritmo sin retención');
  expect(screen.getByRole('button', { name: /Coherente 5\.5/ }).getAttribute('aria-pressed')).toBe('true');
  click(/Caja 4-4-4-4/);
  expect(empezar().disabled).toBe(true); // la aceptación no se hereda
});

it('modo libre: cambiar el ritmo borra la aceptación y el botón quita las retenciones', () => {
  careMock.value = evitar;
  render(<Respiracion />);
  click(/Modo libre/);
  const hold = screen.getByRole('slider', { name: 'Sostén lleno' });
  fireEvent.input(hold, { target: { value: '4' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Lo entiendo' }));
  fireEvent.input(hold, { target: { value: '8' } });
  expect(empezar().disabled).toBe(true);
  click('Usar un ritmo sin retención');
  expect((hold as HTMLInputElement).value).toBe('0');
  expect(empezar().disabled).toBe(false);
});

it.each([
  ['478', /Suave 4-6/],
  ['caja', /Coherente 5\.5/],
  ['pausa_breve', /Suave 4-6/],
  ['descanso_exhalar', /Coherente 5\.5/],
])('un enlace a %s abre su equivalente', (id, name) => {
  careMock.value = evitar;
  window.history.pushState({}, '', `/respiracion?p=${id}&t=manual&m=3`);
  render(<Respiracion />);
  expect(screen.getByRole('button', { name }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: '3 min' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText(swapNote('evitar'))).toBeTruthy();
});

it('perfil lento: el enlace nocturno espera y luego arranca sin retención, en ámbar y con aviso', async () => {
  careMock.value = null;
  window.history.pushState({}, '', '/respiracion?p=478&t=night&m=3&go=1');
  const r = render(<Respiracion />);
  tick(5000);
  expect(document.querySelector('.breath-run')).toBeNull();
  expect(empezar().disabled).toBe(true);
  careMock.value = evitar;
  r.rerender(<Respiracion />);
  await flush();
  expect(phaseText()).toBe('Prepárate');
  expect(screen.getByText(swapNote('evitar'))).toBeTruthy();
  expect(document.querySelector('.breath-night')).toBeTruthy();
  tick(3200);
  expect(screen.queryByText(swapNote('evitar'))).toBeNull();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ pattern: 'suave', trigger_context: 'night' });
});

it('SOS no espera al perfil', () => {
  careMock.value = null;
  render(<Respiracion />);
  click('SOS · 90 s');
  expect(phaseText()).toBe('Prepárate');
});

it('condiciones ilegibles: cambia el ritmo sin afirmar que marcó algo', () => {
  careMock.value = { holds: 'sin_dato', hideActivation: true };
  window.history.pushState({}, '', '/respiracion?p=478&t=night&m=3');
  render(<Respiracion />);
  expect(screen.getByText(swapNote('sin_dato'))).toBeTruthy();
  expect(document.body.textContent).not.toContain('marcaste en tu perfil');
});

it('Activación no aparece si el cuidado la oculta', async () => {
  vi.useRealTimers();
  careMock.value = evitar;
  await localDb.table('profile').put({ id: 'profile', birth_date: '1990-01-01' });
  render(<Respiracion />);
  await new Promise((r) => setTimeout(r, 80));
  expect(screen.queryByRole('button', { name: /Activación suave/ })).toBeNull();
});

it('un ritmo guardado con retención también avisa', () => {
  careMock.value = evitar;
  addPreset(
    [
      { type: 'inhale', ms: 4000 },
      { type: 'hold', ms: 2000 },
      { type: 'exhale', ms: 6000 },
    ],
    'Mi pausa',
  );
  render(<Respiracion />);
  click(/Modo libre/);
  expect(empezar().disabled).toBe(false);
  click('Mi pausa');
  expect(screen.getByText(holdNote('evitar'))).toBeTruthy();
  expect(empezar().disabled).toBe(true);
});

it('usar SOS tras un enlace sustituido no arrastra su aviso', () => {
  careMock.value = evitar;
  window.history.pushState({}, '', '/respiracion?p=478&t=night&m=3');
  render(<Respiracion />);
  click('SOS · 90 s');
  expect(phaseText()).toBe('Prepárate');
  expect(screen.queryByText(swapNote('evitar'))).toBeNull();
});

const nocturno = '/respiracion?p=478&t=night&m=3&go=1';

it('go=1 se usa una sola vez: volver a abrir la misma dirección no reinicia la sesión', async () => {
  window.history.pushState({}, '', nocturno);
  const r = render(<Respiracion />);
  await flush();
  expect(phaseText()).toBe('Prepárate');
  expect(window.location.search).toBe('?p=478&t=night&m=3');
  r.unmount();
  render(<Respiracion />);
  await flush();
  expect(empezar()).toBeTruthy();
});

it('elegir otro ritmo antes de leer el perfil cancela el arranque automático', async () => {
  careMock.value = null;
  window.history.pushState({}, '', nocturno);
  const r = render(<Respiracion />);
  click(/Coherente 5\.5/);
  careMock.value = { holds: 'libre', hideActivation: false };
  r.rerender(<Respiracion />);
  await flush();
  expect(phaseText()).toBe('');
});

it('tras un SOS, el enlace nocturno pendiente no arranca otro ritmo', async () => {
  careMock.value = null;
  window.history.pushState({}, '', nocturno);
  const r = render(<Respiracion />);
  click('SOS · 90 s');
  tick(3200);
  showControls();
  click('Terminar');
  careMock.value = { holds: 'libre', hideActivation: false };
  r.rerender(<Respiracion />);
  await flush();
  click('Listo');
  click(/Caja 4-4-4-4/);
  await flush();
  expect(phaseText()).toBe('');
});

it('el lector de pantalla también recibe el aviso de sustitución', async () => {
  careMock.value = evitar;
  window.history.pushState({}, '', nocturno);
  render(<Respiracion />);
  await flush();
  tick(1200);
  const avisos = screen.getAllByRole('status').map((e) => e.textContent);
  expect(avisos).toContain(swapNote('evitar'));
});

it('Pausa breve pide aceptar y ofrece Suave', () => {
  careMock.value = evitar;
  render(<Respiracion />);
  click(/Pausa breve/);
  expect(empezar().disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Lo entiendo' }));
  expect(empezar().disabled).toBe(false);
  click('Usar un ritmo sin retención');
  expect(screen.getByRole('button', { name: /Suave 4-6/ }).getAttribute('aria-pressed')).toBe('true');
  expect(empezar().disabled).toBe(false);
});
