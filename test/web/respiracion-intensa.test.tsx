import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';

const save = vi.hoisted(() => vi.fn(async (..._a: any[]) => {}));
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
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
const mocks = vi.hoisted(() => ({
  care: null as { holds: string; hideActivation: boolean } | null,
  adult: (async () => true) as () => Promise<boolean | null>,
}));
vi.mock('../../src/web/breath/use-care', () => ({ useBreathCare: () => mocks.care }));
vi.mock('../../src/web/consent-gate', async (orig) => ({
  ...(await orig<any>()),
  isConfirmedAdultProfile: () => mocks.adult(),
}));

import { CRISIS_RESOURCES_LINE } from '../../src/shared/crisis';
import { installBackCoordinator } from '../../src/web/back';
import { resetIntenseMemory } from '../../src/web/breath/intense-store';
import { savePrefs, loadPrefs } from '../../src/web/breath/presets';
import { RespiracionIntensa } from '../../src/web/screens/RespiracionIntensa';

const LABELS = ['Rondas con retención', 'Apnea en seco', 'Kapalabhati', 'Respiración conectada'];

beforeEach(() => {
  mocks.care = { holds: 'libre', hideActivation: false };
  mocks.adult = async () => true;
  save.mockClear();
  localStorage.clear();
  resetIntenseMemory();
  window.history.replaceState({}, '', '/respiracion/intensas');
  vi.useFakeTimers();
});
afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.useRealTimers();
});

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
const open = async () => {
  const r = render(<RespiracionIntensa />);
  await flush();
  return r;
};
const run = (sec: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(sec * 1000);
  });
const button = (name: string | RegExp) => screen.queryByRole('button', { name }) as HTMLButtonElement | null;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const boxes = () => screen.getAllByRole('checkbox') as HTMLInputElement[];
const accept = () => boxes().forEach((b) => fireEvent.click(b));
const begin = async (label: RegExp) => {
  click(label);
  accept();
  click('Empezar');
  await run(3.1);
};
const body = () => document.body.textContent ?? '';

it('mientras carga no se ve ni se puede empezar nada', async () => {
  mocks.adult = () => new Promise(() => {});
  await open();
  expect(button('Empezar')).toBeNull();
  for (const l of LABELS) expect(body()).not.toContain(l);
});

it.each([
  ['menor', async () => false, { holds: 'libre' }, 'Solo para mayores de 18 años'],
  ['sin fecha', async () => null, { holds: 'libre' }, 'Solo para mayores de 18 años'],
  ['con condición', async () => true, { holds: 'evitar' }, 'No disponible por lo que marcaste en tu perfil'],
  [
    'ilegible',
    async () => true,
    { holds: 'sin_dato' },
    'No pudimos leer tu perfil, así que no podemos abrir estas prácticas',
  ],
])('%s: explica el motivo y no deja empezar', async (_n, adult, care, text) => {
  mocks.adult = adult;
  mocks.care = { ...care, hideActivation: true };
  await open();
  expect(body()).toContain(text);
  expect(body()).not.toMatch(/embarazo|hipertensi/i);
  expect(button('Empezar')).toBeNull();
  expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
});

it('pide las dos casillas y las borra al cambiar de práctica', async () => {
  await open();
  click(/Rondas con retención/);
  expect(button('Empezar')!.disabled).toBe(true);
  fireEvent.click(boxes()[0]);
  expect(button('Empezar')!.disabled).toBe(true);
  fireEvent.click(boxes()[1]);
  expect(button('Empezar')!.disabled).toBe(false);
  click(/Kapalabhati/);
  expect(boxes().map((b) => b.checked)).toEqual([false, false]);
  expect(button('Empezar')!.disabled).toBe(true);
});

it.each([
  [/Rondas con retención/, 'incluso sin sentir antes que te falta el aire'],
  [/Apnea en seco/, 'puede hacerte perder el conocimiento sin aviso'],
  [/Kapalabhati/, 'lesionar un pulmón'],
  [/Respiración conectada/, 'emociones intensas'],
])('%s muestra su riesgo antes de empezar', async (label, risk) => {
  await open();
  click(label);
  expect(body()).toContain(risk);
  expect(body()).toContain('En el agua o manejando puede ser mortal');
});

it('la retención empieza en 30 s y solo está donde toca', async () => {
  await open();
  click(/Rondas con retención/);
  expect(button('30 s')!.getAttribute('aria-pressed')).toBe('true');
  expect(body()).toContain('8:36');
  click('90 s');
  expect(body()).toContain('11:36');
  click(/Apnea en seco/);
  expect(button('30 s')!.getAttribute('aria-pressed')).toBe('true');
  expect(body()).toContain('11:00');
  click('90 s');
  expect(body()).toContain('17:00');
  click(/Kapalabhati/);
  expect(button('30 s')).toBeNull();
});

it('sin sonido ni vibración avisa que no se cierren los ojos', async () => {
  savePrefs({ ...loadPrefs(), soundscape: 'silencio', sound: false, haptics: false });
  await open();
  click(/Rondas con retención/);
  expect(body()).toContain('Con sonido y vibración apagados, no cierres los ojos');
});

it('Apnea espera 30 minutos después de respirar rápido, aunque durara segundos', async () => {
  await open();
  await begin(/Respiración conectada/);
  await run(5);
  click('Parar');
  expect(body()).toContain('Menos de 30 segundos: no se guardó.');
  expect(save).not.toHaveBeenCalled();
  click('Listo');
  click(/Apnea en seco/);
  accept();
  expect(body()).toContain('Espera un rato: no conviene aguantar la respiración después de respirar rápido');
  expect(button('Empezar')!.disabled).toBe(true);
  await run(29 * 60);
  expect(button('Empezar')!.disabled).toBe(true);
  await run(61);
  expect(button('Empezar')!.disabled).toBe(false);
});

it.each([
  [/Respiración conectada/, 360, { pattern: 'conectada', duration_sec: 360, minutes: 6, cycles: 75, rate_guided: 15 }],
  [/Rondas con retención/, 516, { pattern: 'rondas', duration_sec: 516, minutes: 8.6, cycles: 90 }],
  [/Apnea en seco/, 660, { pattern: 'apnea', duration_sec: 660, minutes: 11, cycles: 6 }],
  [/Kapalabhati/, 240, { pattern: 'kapalabhati', duration_sec: 240, minutes: 4, cycles: 90 }],
])('%s completa se guarda sin la retención', async (label, sec, row) => {
  await open();
  await begin(label);
  await run(sec);
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith('practice_log', {
    id: expect.any(String),
    local_date: expect.any(String),
    logged_at: expect.any(String),
    kind: 'respiracion',
    trigger_context: 'manual',
    ...row,
  });
});

it('el final es sereno, pregunta el ánimo y actualiza la misma fila', async () => {
  await open();
  await begin(/Kapalabhati/);
  await run(240);
  expect(body()).toContain('Quédate sentado/a un momento antes de levantarte');
  expect(button('Otra vez')).toBeNull();
  expect(body()).not.toMatch(/ciclos|retenci|resp\/min/i);
  expect(body()).not.toContain(CRISIS_RESOURCES_LINE);
  click('Mal');
  await flush();
  expect(body()).toContain(CRISIS_RESOURCES_LINE);
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1][1]).toEqual({ ...save.mock.calls[0][1], mood_after: 2 });
  click('Listo');
  click(/Kapalabhati/);
  expect(boxes().map((b) => b.checked)).toEqual([false, false]);
});

it('Atrás a media retención termina y muestra el final, sin salir', async () => {
  await open();
  await begin(/Rondas con retención/);
  await run(95);
  expect(button('Respirar ya')).toBeTruthy();
  const route = vi.fn();
  const uninstall = installBackCoordinator(route);
  await act(async () => {
    expect(window.__brazadaBack!()).toBe('handled');
  });
  await flush();
  uninstall();
  expect(route).not.toHaveBeenCalled();
  expect(body()).toContain('Quédate sentado/a un momento antes de levantarte');
  expect(window.location.pathname).toBe('/respiracion/intensas');
  expect(save.mock.calls[0][1]).toMatchObject({ pattern: 'rondas', cycles: 30 });
});

it('si la app pasa al fondo durante la cuenta, hay que confirmar otra vez y la retención vuelve a 30 s', async () => {
  await open();
  click(/Rondas con retención/);
  click('90 s');
  accept();
  click('Empezar');
  await run(1);
  let state = 'hidden';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  state = 'visible';
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  delete (document as any).visibilityState;
  expect(boxes().map((b) => b.checked)).toEqual([false, false]);
  expect(button('30 s')!.getAttribute('aria-pressed')).toBe('true');
  expect(button('Empezar')!.disabled).toBe(true);
});

it('solo con sonido, avisa que tampoco se cierren los ojos', async () => {
  savePrefs({ ...loadPrefs(), soundscape: 'campana', sound: true, haptics: true }); // aquí no se puede vibrar
  await open();
  click(/Rondas con retención/);
  expect(body()).toContain('Sin vibración, no cierres los ojos');
});

it('al terminar, el foco va al título del final', async () => {
  await open();
  await begin(/Kapalabhati/);
  await run(240);
  expect(document.activeElement?.textContent).toBe('Práctica completada');
});

it('mientras falta leer las condiciones no se ve nada', async () => {
  mocks.care = null;
  await open();
  for (const l of LABELS) expect(body()).not.toContain(l);
});
