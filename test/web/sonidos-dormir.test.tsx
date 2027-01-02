import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import type { AudioEngineState } from '../../src/web/audio-engine/types';

const IDLE: AudioEngineState = { status: 'idle', trackId: null, volume: 1, sleepAt: null, error: null };
const MIN = 60_000;

/** Un motor de mentira que lleva su estado como los de verdad. */
const h = vi.hoisted(() => {
  const x = {
    kind: 'native' as 'native' | 'web',
    android: true,
    state: null as any,
    fail: null as string | null,
    calls: [] as [string, any][],
    subs: new Set<(s: any) => void>(),
    set(change: object) {
      x.state = { ...x.state, ...change };
      x.subs.forEach((fn) => fn(x.state));
      return x.state;
    },
    sent: (m: string) => x.calls.filter(([n]) => n === m).map(([, a]) => a),
  };
  return x;
});
vi.mock('@capacitor/core', async (orig) => ({
  ...(await orig<any>()),
  Capacitor: {
    isNativePlatform: () => h.android,
    getPlatform: () => (h.android ? 'android' : 'web'),
    isPluginAvailable: () => false,
  },
}));
vi.mock('../../src/web/audio-engine', () => {
  const log = (name: string, arg?: any) => void h.calls.push([name, arg]);
  const engine = {
    get kind() {
      return h.kind;
    },
    async play(o: any) {
      log('play', o);
      if (h.fail) return h.set({ status: 'error', trackId: null, sleepAt: null, error: h.fail });
      return h.set({
        status: 'playing',
        trackId: o.track.id,
        volume: o.volume,
        sleepAt: Date.now() + o.sleepMs,
        error: null,
      });
    },
    async pause() {
      log('pause');
      return h.set({ status: 'paused' });
    },
    async resume() {
      log('resume');
      return h.state.trackId ? h.set({ status: 'playing' }) : h.state;
    },
    async stop() {
      log('stop');
      return h.set({ status: 'idle', trackId: null, sleepAt: null });
    },
    async setVolume(volume: number) {
      log('setVolume', volume);
      return h.set({ volume });
    },
    async setSleepTimer(ms: number) {
      log('setSleepTimer', ms);
      return h.set({ sleepAt: Date.now() + ms });
    },
    getState: async () => h.state,
    subscribe(fn: any) {
      h.subs.add(fn);
      return () => void h.subs.delete(fn);
    },
  };
  return { getAudioEngine: () => engine, stopTracks: async () => {} };
});

import { SonidosDormir } from '../../src/web/screens/SonidosDormir';
import { SleepSoundLine } from '../../src/web/components/SleepSoundLine';
import { NightInviteCard } from '../../src/web/components/NightInviteCard';
import { NightEnd } from '../../src/web/components/NightEnd';
import { loadSleepPrefs, saveSleepPrefs, SLEEP_OPTIONS, timeLeft } from '../../src/web/sleep-sounds';
import { todayLocal } from '../../src/web/today';

const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const tap = (name: string | RegExp) => act(async () => void fireEvent.click(btn(name)));
const pressed = (name: string) => btn(name).getAttribute('aria-pressed') === 'true';
const open = async () => {
  render(<SonidosDormir />);
  await act(async () => {});
};
const at = (hh: number, mm: number) => vi.setSystemTime(new Date(2026, 11, 29, hh, mm, 0));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(23, 15);
  Object.assign(h, { kind: 'native', android: true, state: IDLE, fail: null, calls: [] });
  h.subs.clear();
  localStorage.clear();
  history.replaceState(null, '', '/sonidos-dormir');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('ofrece cuatro sonidos y empieza en 30 min y 50 %', async () => {
  await open();
  for (const t of ['Ruido rosa', 'Ruido café', 'Olas', 'Lluvia']) expect(pressed(t)).toBe(false);
  expect(SLEEP_OPTIONS.map((o) => o.label)).toEqual(['15 min', '30 min', '1 h', '2 h', '8 h']);
  expect(pressed('30 min')).toBe(true);
  expect((screen.getByRole('slider', { name: 'Volumen' }) as HTMLInputElement).value).toBe('50');
});

it('tocar un sonido lo pone en bucle, 30 minutos, y dice a qué hora se apaga', async () => {
  await open();
  await tap('Olas');
  expect(h.sent('play')).toEqual([
    { track: expect.objectContaining({ id: 'olas' }), loop: true, volume: 0.5, sleepMs: 30 * MIN },
  ]);
  expect(pressed('Olas')).toBe(true);
  expect(screen.getByText(/Se apaga a las 23:45/)).toBeTruthy();
});

it('otro sonido conserva la hora de apagado, también desde la pausa', async () => {
  await open();
  await tap('Olas');
  at(23, 25);
  await tap('Lluvia');
  expect(h.sent('play')[1]).toMatchObject({ track: { id: 'lluvia' }, sleepMs: 20 * MIN });
  await tap('Pausar');
  at(23, 30);
  await tap('Ruido rosa');
  expect(h.sent('play')[2]).toMatchObject({ track: { id: 'ruido-rosa' }, sleepMs: 15 * MIN });
});

it('tocar el que suena lo pausa y otra vez lo sigue; una pausa del sistema se ve igual', async () => {
  await open();
  await tap('Olas');
  await tap('Olas');
  expect(h.sent('pause')).toHaveLength(1);
  expect(btn('Seguir')).toBeTruthy();
  await tap('Olas');
  expect(h.sent('resume')).toHaveLength(1);
  expect(h.sent('play')).toHaveLength(1);
  act(() => void h.set({ status: 'paused' }));
  expect(btn('Seguir')).toBeTruthy();
  expect(screen.getByRole('status').textContent).toContain('En pausa');
});

it('si el reproductor se cerró en pausa, seguir vuelve a ponerlo', async () => {
  await open();
  await tap('Olas');
  await tap('Pausar');
  h.state = IDLE; // sin aviso
  await tap('Seguir');
  expect(h.sent('play')).toHaveLength(2);
  expect(pressed('Olas')).toBe(true);
});

it('«8 h» son 8 horas, y lo dice', async () => {
  await open();
  await tap('8 h');
  expect(h.sent('setSleepTimer')).toEqual([]);
  expect(screen.getByText(/Tope de 8 horas/)).toBeTruthy();
  await tap('Olas');
  expect(h.sent('play')[0].sleepMs).toBe(480 * MIN);
  expect(screen.getByText(/Se apaga a las 07:15/)).toBeTruthy();
});

it('cambiar el tiempo o el volumen con algo sonando se aplica desde ese momento, también en pausa', async () => {
  await open();
  await tap('Olas');
  at(23, 40);
  await tap('1 h');
  expect(h.sent('setSleepTimer')).toEqual([60 * MIN]);
  expect(screen.getByText(/Se apaga a las 00:40/)).toBeTruthy();
  await tap('Pausar');
  await tap('15 min');
  expect(h.sent('setSleepTimer')).toEqual([60 * MIN, 15 * MIN]);
  act(() => void fireEvent.input(screen.getByRole('slider', { name: 'Volumen' }), { target: { value: '20' } }));
  expect(h.sent('setVolume')).toEqual([0.2]);
});

it('recuerda el sonido, el tiempo y el volumen, y ofrece poner el último', async () => {
  await open();
  await tap('1 h');
  act(() => void fireEvent.input(screen.getByRole('slider', { name: 'Volumen' }), { target: { value: '35' } }));
  await tap('Lluvia');
  cleanup();
  Object.assign(h, { state: IDLE, calls: [] });
  await open();
  expect(pressed('1 h')).toBe(true);
  await tap('Poner Lluvia');
  expect(h.sent('play')[0]).toMatchObject({ track: { id: 'lluvia' }, volume: 0.35, sleepMs: 60 * MIN });
});

it('ignora preferencias dañadas', () => {
  for (const raw of ['{', 'null', '{"sound":"marea","ms":5,"volume":7}']) {
    localStorage.setItem('brazada.sleep_sounds', raw);
    expect(loadSleepPrefs()).toEqual({ sound: null, ms: 30 * MIN, volume: 0.5 });
  }
});

it('al abrir con algo sonando lo muestra sin volver a ponerlo', async () => {
  h.state = { ...IDLE, status: 'playing', trackId: 'olas', sleepAt: Date.now() + 10 * MIN };
  await open();
  expect(pressed('Olas')).toBe(true);
  expect(screen.getByText(/Se apaga a las 23:25/)).toBeTruthy();
  expect(h.sent('play')).toEqual([]);
});

it('al volver a la app pregunta de nuevo qué suena', async () => {
  await open();
  await tap('Olas');
  h.state = IDLE; // terminó con la página dormida
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  expect(pressed('Olas')).toBe(false);
});

it('avisa de que puede cortarse solo cuando suena la página', async () => {
  await open();
  expect(screen.queryByText(/puede cortarse/)).toBeNull();
  cleanup();
  h.kind = 'web';
  await open();
  expect(screen.getByText(/puede cortarse al bloquear la pantalla/).textContent).toMatch(/[Aa]ctualiza la app/);
  cleanup();
  h.android = false;
  await open();
  expect(screen.getByText(/puede cortarse al bloquear la pantalla/).textContent).not.toMatch(/ctualiza/);
});

it.each([
  ['sin_conexion', 'Necesitas conexión la primera vez que uses este sonido.'],
  ['bloqueado', 'Toca el sonido otra vez para que empiece.'],
  ['no_disponible', 'No se pudo poner el sonido. Inténtalo otra vez.'],
])('si falla (%s) lo dice y se puede reintentar', async (error, text) => {
  h.fail = error;
  await open();
  await tap('Olas');
  expect(screen.getByRole('alert').textContent).toBe(text);
  h.fail = null;
  await tap('Olas');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(h.sent('play')[1].sleepMs).toBe(30 * MIN);
});

it('un error que quedó de la rutina no se muestra aquí', async () => {
  h.state = { ...IDLE, status: 'error', error: 'no_disponible' };
  await open();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('no promete dormir mejor', async () => {
  h.kind = 'web';
  await open();
  await tap('8 h');
  await tap('Olas');
  expect(document.body.textContent).not.toMatch(/insomnio|\bcura|mejora tu sueño|garantiza/i);
  expect(document.querySelector('[style]')).toBeNull();
});

it('«Volver» regresa a donde se abrió', async () => {
  for (const [search, href] of [
    ['', '/buenas-noches'],
    ['?desde=descubre', '/descubre'],
    ['?desde=sueno&date=2026-12-20', '/sueno?date=2026-12-20'],
    ['?desde=hoy', '/'],
  ]) {
    history.replaceState(null, '', `/sonidos-dormir${search}`);
    await open();
    expect(screen.getByRole('link', { name: 'Volver' }).getAttribute('href')).toBe(href);
    cleanup();
  }
});

it('Hoy muestra la línea solo con un sonido para dormir en marcha', async () => {
  render(<SleepSoundLine />);
  await act(async () => {});
  expect(screen.queryByRole('link')).toBeNull();
  act(() => void h.set({ status: 'playing', trackId: 'marea' }));
  expect(screen.queryByRole('link')).toBeNull();
  act(() => void h.set({ trackId: 'olas', sleepAt: Date.now() + 30 * MIN }));
  await waitFor(() => expect(screen.getByRole('link').textContent).toBe('Sonando: Olas · se apaga a las 23:45'));
  expect(screen.getByRole('link').getAttribute('href')).toBe('/sonidos-dormir?desde=hoy');
  act(() => void h.set({ status: 'paused' }));
  expect(screen.queryByRole('link')).toBeNull();
});

it('dice cuánto queda, sin bajar de cero', () => {
  const now = Date.now();
  expect(timeLeft(now + 24 * MIN - 1000, now)).toBe('Quedan 24 min');
  expect(timeLeft(now + 30_000, now)).toBe('Queda 1 min');
  expect(timeLeft(now + 80 * MIN, now)).toBe('Quedan 1 h 20 min');
  expect(timeLeft(now + 120 * MIN, now)).toBe('Quedan 2 h');
  expect(timeLeft(now - MIN, now)).toBe('Queda 0 min');
});

it('con algo sonando: quedan, +15 min y Apagar; ningún tiempo queda marcado', async () => {
  await open();
  expect(screen.queryByRole('button', { name: 'Apagar' })).toBeNull();
  await tap('Olas');
  expect(screen.getByText('Quedan 30 min')).toBeTruthy();
  expect(pressed('30 min')).toBe(false);
  await tap('+15 min');
  expect(h.sent('setSleepTimer')).toEqual([45 * MIN]);
  expect(screen.getByText('Quedan 45 min')).toBeTruthy();
  expect(loadSleepPrefs().ms).toBe(30 * MIN);
  await tap('Apagar');
  expect(h.sent('stop')).toHaveLength(1);
  expect(btn('Poner Olas')).toBeTruthy();
});

it('+15 min no pasa de 8 horas, y cada sonido trae su descripción', async () => {
  await open();
  await tap('8 h');
  await tap('Olas');
  await tap('+15 min');
  expect(h.sent('setSleepTimer')).toEqual([480 * MIN]);
  const about = btn('Olas').getAttribute('aria-describedby')!;
  expect(document.getElementById(about)?.textContent).toBe('Va y viene, despacio');
});

/** `bun test` corre en UTC; la persona está en Ciudad de México (UTC−6). */
const mexico = (hh: number, mm: number) => vi.setSystemTime(new Date(Date.UTC(2026, 11, 29, hh + 6, mm)));

const invite = async () => {
  render(<NightInviteCard date={todayLocal()} />);
  await act(async () => {});
};

it.each([
  [20, 59, false],
  [21, 0, true],
  [0, 30, true],
  [5, 0, false],
])('en Hoy a las %i:%i la invitación aparece: %s', async (hh, mm, shown) => {
  mexico(hh, mm);
  await invite();
  expect(screen.queryByText('¿Ya vas a dormir?') !== null).toBe(shown);
});

it('la invitación de Hoy pone lo último sin salir, y sin último deja elegir', async () => {
  mexico(22, 0);
  await invite();
  expect(screen.getByRole('link', { name: 'Elegir un sonido' }).getAttribute('href')).toBe('/sonidos-dormir?desde=hoy');
  expect(screen.getByRole('link', { name: 'Respirar 3 min' }).getAttribute('href')).toContain('t=night');
  cleanup();
  saveSleepPrefs({ sound: 'lluvia', ms: 30 * MIN, volume: 0.35 });
  await invite();
  expect(screen.getByText('Lo último: Lluvia, 30 min.')).toBeTruthy();
  await tap('Poner Lluvia');
  expect(h.sent('play')[0]).toMatchObject({ track: { id: 'lluvia' }, volume: 0.35, sleepMs: 30 * MIN });
  expect(screen.queryByText('¿Ya vas a dormir?')).toBeNull();
});

const end = async (saved = true) => {
  history.replaceState(null, '', '/respiracion');
  render(<NightEnd short={!saved} />);
  await act(async () => {});
};

it('al terminar de respirar de noche se pone el último sonido y se abre el reproductor', async () => {
  saveSleepPrefs({ sound: 'lluvia', ms: 30 * MIN, volume: 0.5 });
  await end();
  expect(screen.getByText('Tu respiración quedó guardada.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Terminar en silencio' }).getAttribute('href')).toBe('/');
  await tap('Poner Lluvia · 30 min');
  expect(h.sent('play')).toHaveLength(1);
  expect(location.pathname).toBe('/sonidos-dormir');
});

it('si no se puede poner lo dice ahí; sin guardado no presume; sin último sonido deja elegir', async () => {
  saveSleepPrefs({ sound: 'lluvia', ms: 30 * MIN, volume: 0.5 });
  h.fail = 'sin_conexion';
  await end(false);
  expect(screen.queryByText(/quedó guardada/)).toBeNull();
  await tap('Poner Lluvia · 30 min');
  expect(screen.getByRole('alert').textContent).toMatch(/Necesitas conexión/);
  expect(location.pathname).toBe('/respiracion');
  cleanup();
  localStorage.clear();
  await end();
  expect(screen.getByRole('link', { name: 'Elegir un sonido' }).getAttribute('href')).toBe('/sonidos-dormir');
});
