import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { LocationProvider } from 'preact-iso';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({
  sync: vi.fn(async (_s: any) => ({ active: true, canAlert: true })),
  stop: vi.fn(async () => {}),
}));
vi.mock('@capacitor/core', async (orig) => ({
  ...(await orig<any>()),
  Capacitor: {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    isPluginAvailable: (n: string) => n === 'RestTimer',
  },
  registerPlugin: (name: string) => (name === 'RestTimer' ? { sync: native.sync, stop: native.stop } : {}),
}));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: { checkPermissions: async () => ({ display: 'granted' }), requestPermissions: vi.fn() },
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { ContinuarRutina } from '../../src/web/components/RutinaPendiente';
import {
  ACTIVE_KEY,
  asSummary,
  catchUpLegs,
  playerSteps,
  readActive,
  writeActive,
  type ActiveRoutine,
} from '../../src/web/rutina-player';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';
import { todayLocal } from '../../src/web/today';

const step = (name: string, work_s: number) => ({
  exercise_id: name,
  name,
  images: [],
  place: null,
  work_s,
  rest_s: 0,
});
const workout = {
  kind: 'sport',
  activity: 'carrera',
  template_id: 'prog:x:1',
  title: 'Correr',
  focus: '',
  estimated_duration_min: 4,
  target_rpe: 5,
  rationale_es: '',
  interval_steps: [step('Camina', 60), step('Corre suave', 90), step('Camina lento', 60)],
} as any;
const draft = { date: todayLocal(), workout };
const visibility = (v: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: v });
  document.dispatchEvent(new Event('visibilitychange'));
};
const flush = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
/** La app congelada: pasa el tiempo sin que corra ningún temporizador, y al volver llega un solo tic. */
const frozen = async (ms: number) => {
  await act(async () => {
    vi.setSystemTime(Date.now() + ms);
    vi.advanceTimersByTime(250);
  });
  await flush();
};
const pass = async (ms: number) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flush();
};
const last = () => native.sync.mock.calls.at(-1)![0];

async function start() {
  await localDb.meta.put({ key: 'workout_draft', value: draft });
  render(<ReproductorRutina />);
  await screen.findByText('Tramo 1 de 3');
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  fireEvent.click(screen.getByRole('button', { name: /Empezar 1 min/ }));
  await flush();
}

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  native.sync.mockClear();
  native.stop.mockClear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  visibility('visible');
});

it('catchUpLegs encadena cada tramo desde el fin del anterior', () => {
  const s = playerSteps(workout);
  expect(catchUpLegs(s, 0, 1_000, 999)).toMatchObject({ entries: [], exIdx: 0, endAtMs: 1_000, finishedAtMs: null });
  expect(catchUpLegs(s, 0, 1_000, 1_200)).toMatchObject({ exIdx: 1, endAtMs: 91_000, finishedAtMs: null });
  const two = catchUpLegs(s, 0, 1_000, 100_000);
  expect(two.entries.map((e) => e.duration_s)).toEqual([60, 90]);
  expect(two).toMatchObject({ exIdx: 2, endAtMs: 151_000, finishedAtMs: null });
  expect(catchUpLegs(s, 0, 1_000, 9_000_000)).toMatchObject({ exIdx: 2, endAtMs: null, finishedAtMs: 151_000 });
});

describe('carrera con la app congelada', () => {
  it('al volver sigue en el tramo que toca por hora y cuenta los que pasaron', async () => {
    await start();
    await frozen(160_000);
    expect(screen.getByText('Tramo 3 de 3')).toBeTruthy();
    expect(screen.getByText('0:50')).toBeTruthy();
    expect(screen.getByText(/Contamos 2 tramos que pasaron/)).toBeTruthy();
    // El siguiente cambio ya no habla de lo recuperado.
    await pass(51_000);
    expect(screen.getByText('¡Rutina terminada!')).toBeTruthy();
    expect(screen.queryByText(/Contamos/)).toBeNull();
  });

  it('si volvió horas después, la carrera duró lo que dura, no el tiempo congelada', async () => {
    await start();
    await frozen(2 * 3_600_000);
    expect(screen.getByText('¡Rutina terminada!')).toBeTruthy();
    expect((screen.getByLabelText('Duración (min)') as HTMLInputElement).value).toBe('4');
    expect(screen.getByText(/3 tramos/, { selector: 'section p.muted' })).toBeTruthy();
  });

  it('«No los hice» regresa al tramo en que se durmió, en pausa', async () => {
    await start();
    await frozen(2 * 3_600_000);
    fireEvent.click(screen.getByRole('button', { name: 'No los hice' }));
    expect(screen.getByText('Tramo 1 de 3')).toBeTruthy();
    expect(screen.getByText(/Paso 1 de 3 · 0:00/)).toBeTruthy();
    await frozen(60_000);
    expect(screen.getByText('Tramo 1 de 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Seguir/ }));
    await pass(61_000);
    expect(screen.getByText('Tramo 2 de 3')).toBeTruthy();
    expect(screen.queryByText(/Contamos/)).toBeNull();
  });

  it('un solo tramo vencido hace rato también avisa', async () => {
    await start();
    await pass(60_500);
    await pass(90_500);
    await frozen(3 * 3_600_000);
    expect(screen.getByText('¡Rutina terminada!')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'No lo hice' }));
    expect(screen.getByText('Tramo 3 de 3')).toBeTruthy();
  });

  it('dos pulsos seguidos al despertar no se saltan un tramo', async () => {
    await start();
    // Sin `act`: la pantalla se vuelve a pintar entre un pulso y otro, pero el temporizador viejo aún no se limpia.
    await pass(4_990);
    vi.setSystemTime(Date.now() + 65_000);
    document.dispatchEvent(new Event('visibilitychange'));
    for (let i = 0; i < 20; i++) await Promise.resolve();
    vi.advanceTimersByTime(20);
    await flush();
    expect(screen.getByText('Tramo 2 de 3')).toBeTruthy();
    expect(screen.getByText(/Contamos 1 tramo/)).toBeTruthy();
  });

  it('deshacer conserva lo que sí se corrió antes de dormirse', async () => {
    await start();
    await pass(40_000);
    await frozen(300_000);
    fireEvent.click(screen.getByRole('button', { name: 'No los hice' }));
    expect(screen.getByText('Tramo 1 de 3')).toBeTruthy();
    expect(screen.getByText('0:20')).toBeTruthy();
    expect(screen.getByText(/· 0:40/)).toBeTruthy();
  });

  it('un tramo corrido a la vista no se suma al aviso', async () => {
    await start();
    visibility('hidden');
    await frozen(70_000);
    visibility('visible');
    await flush();
    expect(screen.getByText(/Contamos 1 tramo/)).toBeTruthy();
    await pass(81_000);
    expect(screen.getByText('Tramo 3 de 3')).toBeTruthy();
    expect(screen.queryByText(/Contamos/)).toBeNull();
  });

  it('el aviso sobrevive a que Android cierre la app', async () => {
    await start();
    visibility('hidden');
    await frozen(2 * 3_600_000);
    vi.useRealTimers();
    await vi.waitFor(async () => expect((await readActive())?.state.caught?.legs).toBe(3));
    cleanup();
    visibility('visible');
    history.replaceState(null, '', '/entreno/guiado?continuar=1');
    render(<ReproductorRutina />);
    fireEvent.click(await screen.findByRole('button', { name: 'No los hice' }));
    expect(screen.getByText('Tramo 1 de 3')).toBeTruthy();
  });

  it('dos siestas seguidas sin que nadie mire se avisan juntas', async () => {
    await start();
    visibility('hidden');
    await frozen(70_000);
    await frozen(90_000);
    visibility('visible');
    await flush();
    expect(screen.getByText('Tramo 3 de 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'No los hice' }));
    expect(screen.getByText('Tramo 1 de 3')).toBeTruthy();
  });

  it('el aviso no vuelve después de ir atrás y repetir un tramo', async () => {
    await start();
    await frozen(160_000);
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    fireEvent.click(screen.getByRole('button', { name: /Empezar|^Seguir/ }));
    await pass(5_000);
    fireEvent.click(screen.getByRole('button', { name: 'Terminar antes' }));
    expect(screen.getByText('Tramo 3 de 3')).toBeTruthy();
    expect(screen.queryByText(/Contamos/)).toBeNull();
  });

  it('pausar cuando el tramo ya venció pasa al que toca y sí queda en pausa', async () => {
    await start();
    act(() => {
      vi.setSystemTime(Date.now() + 60_100);
    });
    fireEvent.click(screen.getByRole('button', { name: /Pausar/ }));
    await flush();
    expect(screen.getByText('Tramo 2 de 3')).toBeTruthy();
    await frozen(600_000);
    expect(screen.getByText('Tramo 2 de 3')).toBeTruthy();
    expect(screen.getByText('1:30')).toBeTruthy();
  });

  it('un cambio a tiempo no muestra aviso, y en pausa no corre nada', async () => {
    await start();
    await pass(60_500);
    expect(screen.getByText('Tramo 2 de 3')).toBeTruthy();
    expect(screen.queryByText(/Contamos/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Pausar/ }));
    await frozen(3_600_000);
    expect(screen.getByText('Tramo 2 de 3')).toBeTruthy();
  });
});

describe('carrera con la app cerrada a la mitad', () => {
  async function killed(sinceKill: number) {
    await start();
    await pass(30_000);
    visibility('hidden');
    await flush();
    vi.useRealTimers();
    const row = (await vi.waitFor(async () => {
      const r = await readActive();
      expect(r?.state.timedEndAtMs).toBeTruthy();
      return r!;
    })) as ActiveRoutine;
    cleanup();
    visibility('visible');
    const back = sinceKill;
    const shift = (v: number | null | undefined) => (v == null ? v : v - back);
    await writeActive({
      ...row,
      savedAtMs: Date.now() - back,
      state: {
        ...row.state,
        startedAtMs: Date.now() - back - 30_000,
        sessionStartedAtMs: shift(row.state.sessionStartedAtMs),
        elapsedBaseMs: 0,
        timedEndAtMs: Date.now() - back + 30_000,
      },
    });
    history.replaceState(null, '', '/entreno/guiado?continuar=1');
    render(<ReproductorRutina />);
  }

  it('pregunta antes de contar; «sí» la pone al día', async () => {
    await killed(60_000);
    expect(await screen.findByText(/¿Seguiste corriendo\?/)).toBeTruthy();
    expect(screen.getByText('Tramo 1 de 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sí, ponerme al día' }));
    expect(await screen.findByText('Tramo 2 de 3')).toBeTruthy();
    expect(screen.queryByText(/¿Seguiste corriendo\?/)).toBeNull();
    const s = (
      await vi.waitFor(async () => {
        const r = (await localDb.meta.get(ACTIVE_KEY))!.value as ActiveRoutine;
        expect(r.state.exIdx).toBe(1);
        return r;
      })
    ).state;
    expect(s.paused).toBe(false);
    expect(s.elapsedBaseMs).toBeGreaterThan(88_000);
    expect(s.elapsedBaseMs).toBeLessThan(95_000);
  });

  it('«no» la deja donde iba, en pausa', async () => {
    await killed(600_000);
    fireEvent.click(await screen.findByRole('button', { name: 'No, seguir donde iba' }));
    expect(screen.queryByText(/¿Seguiste corriendo\?/)).toBeNull();
    expect(screen.getByText('Tramo 1 de 3')).toBeTruthy();
    expect(screen.getByText('0:30')).toBeTruthy();
  });

  it('«Seguir» es otra respuesta: la pregunta no reaparece al pausar', async () => {
    await killed(60_000);
    await screen.findByText(/¿Seguiste corriendo\?/);
    fireEvent.click(screen.getByRole('button', { name: /^Seguir/ }));
    expect(screen.queryByText(/¿Seguiste corriendo\?/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Pausar/ }));
    expect(screen.queryByText(/¿Seguiste corriendo\?/)).toBeNull();
  });

  it('en el primer tramo también se ofrece continuar en vez de borrarla', async () => {
    await killed(600_000);
    await screen.findByText(/¿Seguiste corriendo\?/);
    cleanup();
    render(
      <LocationProvider>
        <ContinuarRutina />
      </LocationProvider>,
    );
    expect(await screen.findByText(/Continuar rutina/)).toBeTruthy();
  });

  it('el primer tramo en pausa también se ofrece continuar', async () => {
    await killed(600_000);
    fireEvent.click(await screen.findByRole('button', { name: 'No, seguir donde iba' }));
    await vi.waitFor(async () => expect((await readActive())!.state.awayLeg).toBeNull());
    cleanup();
    render(
      <LocationProvider>
        <ContinuarRutina />
      </LocationProvider>,
    );
    expect(await screen.findByText(/Continuar rutina/)).toBeTruthy();
  });

  it('del resumen a la rutina sin contestar, la pregunta sigue ahí', async () => {
    await killed(60_000);
    await screen.findByText(/¿Seguiste corriendo\?/);
    cleanup();
    await writeActive(asSummary((await readActive())!));
    render(<ReproductorRutina />);
    fireEvent.click(await screen.findByRole('button', { name: 'Volver a la rutina' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sí, ponerme al día' }));
    expect(await screen.findByText('Tramo 2 de 3')).toBeTruthy();
    await vi.waitFor(async () => expect((await readActive())!.state.logged).toHaveLength(1));
  });

  it('«Terminarla y guardar» pregunta si siguió, y «sí» la completa sin contar doble', async () => {
    await killed(3_600_000);
    await screen.findByText(/¿Seguiste corriendo\?/);
    cleanup();
    await writeActive(asSummary((await readActive())!));
    render(<ReproductorRutina />);
    expect(await screen.findByText('¡Rutina terminada!')).toBeTruthy();
    expect(screen.getByText(/1 tramo/, { selector: 'section p.muted' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sí, ponerme al día' }));
    expect(await screen.findByText(/3 tramos/, { selector: 'section p.muted' })).toBeTruthy();
    expect((screen.getByLabelText('Duración (min)') as HTMLInputElement).value).toBe('4');
  });
});

describe('Android mantiene viva la carrera', () => {
  it('pide el servicio por lo que falta de toda la carrera y actualiza el tramo aunque esté oculta', async () => {
    await start();
    expect(last()).toMatchObject({
      state: 'rest',
      alert: true,
      title: 'Camina · Tramo 1 de 3',
      endTitle: 'Terminaste la carrera',
    });
    expect(last().remainingMs).toBeGreaterThan(209_000);
    expect(last().remainingMs).toBeLessThanOrEqual(210_000);
    visibility('hidden');
    await pass(61_000);
    expect(last()).toMatchObject({ state: 'rest', title: 'Corre suave · Tramo 2 de 3' });
    expect(last().remainingMs).toBeLessThanOrEqual(150_000);
    visibility('visible');
    fireEvent.click(screen.getByRole('button', { name: /Pausar/ }));
    await flush();
    expect(last().state).not.toBe('rest');
  });

  it('si termina bloqueada, no borra el aviso final hasta que vuelves', async () => {
    await start();
    visibility('hidden');
    native.stop.mockClear();
    for (let i = 0; i < 3; i++) await pass(75_000);
    expect(screen.getByText('¡Rutina terminada!')).toBeTruthy();
    expect(native.stop).not.toHaveBeenCalled();
    visibility('visible');
    await flush();
    expect(native.stop).toHaveBeenCalled();
  });

  it('si la terminaste antes con la pantalla bloqueada, para de inmediato', async () => {
    await start();
    visibility('hidden');
    await pass(60_500);
    await pass(90_500);
    native.stop.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Terminar antes' }));
    await flush();
    expect(screen.getByText('¡Rutina terminada!')).toBeTruthy();
    expect(native.stop).toHaveBeenCalled();
  });
});
