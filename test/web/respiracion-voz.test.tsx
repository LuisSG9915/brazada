import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/preact';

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
const voice = vi.hoisted(() => ({
  download: vi.fn(async () => true),
  prepare: vi.fn(async () => true),
  say: vi.fn((_w: string, _max?: number) => 700),
  stop: vi.fn(),
}));
vi.mock('../../src/web/breath/voice', () => ({ createBreathVoice: () => voice }));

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
  for (const f of Object.values(voice)) f.mockClear();
  voice.say.mockImplementation(() => 700);
  voice.download.mockImplementation(async () => true);
  voice.prepare.mockImplementation(async () => true);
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
const ajustar = (p: Record<string, unknown>) => localStorage.setItem('breath-prefs', JSON.stringify(p));
const dicho = () => voice.say.mock.calls.map(([w]) => w);
const estado = () => screen.getAllByRole('status').map((e) => e.textContent);
const abrir = (ritmo: RegExp, minutos: string) => {
  const r = render(<Respiracion />);
  click(ritmo);
  click(minutos);
  return r;
};
const empezar = () => {
  click('Empezar');
  tick(3100);
  tick(20);
};
const vozAntes = () => within(screen.getByRole('group', { name: 'Voz' }));
const vozEnSesion = (name: string) =>
  fireEvent.click(within(screen.getByRole('group', { name: 'Voz de la sesión' })).getByRole('button', { name }));

it('empieza en «No»: no descarga ni dice nada', () => {
  abrir(/Suave 4-6/, '3 min');
  expect(vozAntes().getByRole('button', { name: 'No' }).getAttribute('aria-pressed')).toBe('true');
  empezar();
  tick(20_000);
  expect(voice.download).not.toHaveBeenCalled();
  expect(voice.prepare).not.toHaveBeenCalled();
  expect(voice.say).not.toHaveBeenCalled();
});

it('elegir la voz la descarga y se recuerda', () => {
  const r = render(<Respiracion />);
  fireEvent.click(vozAntes().getByRole('button', { name: 'Al inicio' }));
  expect(voice.download).toHaveBeenCalled();
  r.unmount();
  render(<Respiracion />);
  expect(vozAntes().getByRole('button', { name: 'Al inicio' }).getAttribute('aria-pressed')).toBe('true');
});

it('con «Silencio» la voz suena desde el primer toque: prepara, nombra, cierra y termina', async () => {
  ajustar({ soundscape: 'silencio', voice: 'inicio' });
  abrir(/Suave 4-6/, '3 min');
  click('Empezar');
  expect(sound.prepare).toHaveBeenCalled();
  expect(voice.prepare).toHaveBeenCalled();
  tick(100);
  expect(dicho()).toEqual(['Busca una postura cómoda.']);
  tick(3000);
  tick(20);
  expect(dicho()).toEqual(['Busca una postura cómoda.', 'Inhala.']);
  tick(4000);
  expect(dicho().at(-1)).toBe('Exhala.');
  tick(36_000);
  voice.say.mockClear();
  tick(4000);
  expect(voice.say).not.toHaveBeenCalled(); // parte principal
  tick(116_000);
  expect(dicho()).toEqual(['Vamos cerrando.']);
  tick(22_000);
  await flush();
  expect(dicho().at(-1)).toBe('Listo. Respira normal.');
  expect(sound.bell).not.toHaveBeenCalled(); // «Silencio» sigue sin campanas
});

it('la voz sustituye a la campana de su fase y la final espera a la frase', async () => {
  ajustar({ soundscape: 'campana', voice: 'inicio' });
  abrir(/Suave 4-6/, '1 min');
  empezar();
  expect(sound.bell).not.toHaveBeenCalled();
  tick(4000);
  expect(sound.phaseChime).not.toHaveBeenCalled();
  tick(26_000); // cuarto ciclo: ya calla
  expect(sound.phaseChime).toHaveBeenCalledWith('inhale');
  tick(30_000);
  await flush();
  expect(dicho().at(-1)).toBe('Listo. Respira normal.');
  expect(sound.bell).not.toHaveBeenCalled();
  tick(700);
  expect(sound.bell).toHaveBeenCalledWith('end');
});

it('si la voz no puede hablar, la campana y el lector siguen como siempre', () => {
  voice.say.mockImplementation(() => 0);
  ajustar({ soundscape: 'campana', voice: 'toda' });
  abrir(/Suave 4-6/, '1 min');
  empezar();
  expect(sound.bell).toHaveBeenCalledWith('start');
  expect(estado()).toContain('Inhala');
  tick(4000);
  expect(sound.phaseChime).toHaveBeenCalledWith('exhale');
  expect(estado()).toContain('Exhala');
});

it('«Otra vez» al terminar no arrastra la campana final a la sesión nueva', async () => {
  ajustar({ soundscape: 'oleaje', voice: 'inicio' });
  abrir(/Suave 4-6/, '1 min');
  empezar();
  tick(60_000);
  await flush();
  voice.stop.mockClear();
  click('Otra vez');
  expect(voice.stop).toHaveBeenCalled();
  tick(2000);
  expect(sound.bell).not.toHaveBeenCalled();
});

it('pausar, terminar, salir o ir al fondo cortan la voz; al continuar habla en la fase siguiente', async () => {
  ajustar({ soundscape: 'silencio', voice: 'toda' });
  const r = abrir(/Suave 4-6/, '1 min');
  empezar();
  tick(1000);
  showControls();
  voice.stop.mockClear();
  voice.say.mockClear();
  click('Pausa');
  expect(voice.stop).toHaveBeenCalled();
  click('Continuar');
  tick(500);
  expect(voice.say).not.toHaveBeenCalled();
  tick(3000);
  expect(dicho()).toEqual(['Exhala.']);
  voice.stop.mockClear();
  click('Terminar');
  expect(voice.stop).toHaveBeenCalled();
  expect(dicho()).toEqual(['Exhala.']); // terminar antes no felicita
  voice.stop.mockClear();
  await act(async () => {
    r.unmount();
  });
  expect(voice.stop).toHaveBeenCalled();
});

it('en la cuenta 3-2-1, irse al fondo corta la frase y al volver se repite', () => {
  ajustar({ soundscape: 'silencio', voice: 'toda' });
  abrir(/Suave 4-6/, '1 min');
  click('Empezar');
  tick(500);
  const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  voice.stop.mockClear();
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  expect(voice.stop).toHaveBeenCalled();
  tick(1000);
  expect(dicho()).toEqual(['Busca una postura cómoda.']);
  vis.mockReturnValue('visible');
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  tick(100);
  expect(dicho()).toEqual(['Busca una postura cómoda.', 'Busca una postura cómoda.']);
  vis.mockRestore();
});

it('silenciar calla voz y fondo, y reactivar los devuelve como estaban', () => {
  ajustar({ soundscape: 'acorde', voice: 'toda' });
  abrir(/Suave 4-6/, '1 min');
  empezar();
  showControls();
  voice.stop.mockClear();
  click('Silenciar sonido');
  expect(voice.stop).toHaveBeenCalled();
  voice.say.mockClear();
  tick(4000);
  expect(voice.say).not.toHaveBeenCalled();
  click('Activar sonido');
  expect(sound.setMode).toHaveBeenLastCalledWith('acorde');
  tick(6000);
  expect(dicho()).toEqual(['Inhala.']);
});

it('activar solo la voz a mitad de sesión no enciende el fondo, tampoco tras silenciar', () => {
  abrir(/Suave 4-6/, '1 min');
  empezar();
  showControls();
  vozEnSesion('Toda la sesión');
  expect(voice.prepare).toHaveBeenCalled();
  tick(4000);
  expect(dicho()).toEqual(['Exhala.']);
  click('Silenciar sonido');
  click('Activar sonido');
  tick(6000);
  expect(dicho()).toEqual(['Exhala.', 'Inhala.']);
  expect(sound.setMode).not.toHaveBeenCalled();
  expect(JSON.parse(localStorage.getItem('breath-prefs') ?? '{}').voice ?? 'no').toBe('no'); // solo esta sesión
});

it('el lector no repite la fase que dijo la voz, pero sí la parte, la pausa y la reanudación', () => {
  ajustar({ soundscape: 'silencio', voice: 'toda' });
  abrir(/Suave 4-6/, '3 min');
  empezar();
  expect(estado()).toContain('Entrada.');
  tick(4000);
  expect(estado()).not.toContain('Exhala');
  showControls();
  click('Pausa');
  expect(estado()).toContain('En pausa');
  click('Continuar');
  expect(estado()).toContain('Exhala');
});

it('la palabra lleva la duración de su fase para no pisar la siguiente', () => {
  ajustar({ soundscape: 'silencio', voice: 'toda' });
  render(<Respiracion />);
  click('SOS · 90 s');
  tick(3100);
  tick(20);
  tick(2000);
  expect(voice.say).toHaveBeenLastCalledWith('Y más.', 1000);
});

it('sin conexión y sin clips lo dice una nota', async () => {
  voice.download.mockImplementation(async () => false);
  ajustar({ soundscape: 'silencio', voice: 'toda' });
  render(<Respiracion />);
  await flush();
  expect(screen.getByText(/La voz aún no está en este teléfono/)).toBeTruthy();
});

it('voz con audio bloqueado ofrece activarlo; todo en silencio no avisa', async () => {
  sound.prepare.mockImplementation(async () => false);
  ajustar({ soundscape: 'silencio', voice: 'toda' });
  const r = abrir(/Suave 4-6/, '1 min');
  empezar();
  await flush();
  sound.prepare.mockImplementation(async () => true);
  click('Audio bloqueado — toca para activar');
  await flush();
  expect(screen.queryByText(/Audio bloqueado/)).toBeNull();
  r.unmount();
  sound.prepare.mockImplementation(async () => false);
  ajustar({ soundscape: 'silencio' });
  abrir(/Suave 4-6/, '1 min');
  empezar();
  await flush();
  expect(screen.queryByText(/Audio bloqueado/)).toBeNull();
  sound.prepare.mockImplementation(async () => true);
});

const irAlFondo = (estado: 'hidden' | 'visible') => {
  const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(estado);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  return vis;
};

it('Continuar vuelve a pedir el audio: el sistema pudo suspenderlo en segundo plano', async () => {
  ajustar({ soundscape: 'silencio', voice: 'toda' });
  abrir(/Suave 4-6/, '1 min');
  empezar();
  irAlFondo('hidden');
  irAlFondo('visible').mockRestore();
  sound.prepare.mockClear();
  sound.prepare.mockImplementationOnce(async () => false);
  click('Continuar');
  await flush();
  expect(sound.prepare).toHaveBeenCalled();
  expect(screen.getByText(/Audio bloqueado/)).toBeTruthy();
  // Si el audio vuelve solo, el aviso se quita en la fase siguiente.
  tick(4000);
  await flush();
  expect(screen.queryByText(/Audio bloqueado/)).toBeNull();
});

it.each(['Listo', 'fondo'])('al terminar, %s corta la frase y la campana final', async (salida) => {
  ajustar({ soundscape: 'oleaje', voice: 'inicio' });
  abrir(/Suave 4-6/, '1 min');
  empezar();
  tick(60_000);
  await flush();
  voice.stop.mockClear();
  if (salida === 'Listo') click('Listo');
  else irAlFondo('hidden').mockRestore();
  expect(voice.stop).toHaveBeenCalled();
  tick(2000);
  expect(sound.bell).not.toHaveBeenCalled();
});

it('al volver la conexión se descarga la voz que faltaba', async () => {
  voice.download.mockImplementation(async () => false);
  render(<Respiracion />);
  fireEvent.click(vozAntes().getByRole('button', { name: 'Toda la sesión' }));
  await flush();
  expect(screen.getByText(/La voz aún no está en este teléfono/)).toBeTruthy();
  voice.download.mockImplementation(async () => true);
  act(() => void window.dispatchEvent(new Event('online')));
  await flush();
  expect(screen.queryByText(/La voz aún no está en este teléfono/)).toBeNull();
});

it('en el cierre, el lector sí dice la fase que la voz no nombra', () => {
  ajustar({ soundscape: 'campana', voice: 'inicio' });
  abrir(/Suave 4-6/, '3 min');
  empezar();
  tick(159_000);
  sound.phaseChime.mockClear();
  tick(1100);
  expect(dicho().at(-1)).toBe('Vamos cerrando.');
  expect(estado()).toContain('Cierre. Inhala');
  expect(sound.phaseChime).not.toHaveBeenCalled();
});
