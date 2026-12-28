import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/preact';

const saveMock = vi.fn(async (..._a: unknown[]) => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  save: (...a: unknown[]) => saveMock(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({
  apiJson: vi.fn(async () => ({ latest: null, history: [] })),
  apiFetch: vi.fn(),
}));

import { localDb } from '../../src/web/db/local';
import { installBackCoordinator } from '../../src/web/back';
import { ReproductorPiscina, poolMetaKey, type SwimDraft } from '../../src/web/screens/ReproductorPiscina';
import { SPLASH_HOLD_MS } from '../../src/web/components/HoldButton';
import { CSS_TEST_META_KEY } from '../../src/web/screens/CronoPruebaCSS';
import { PruebaCSS } from '../../src/web/screens/PruebaCSS';

const draft: SwimDraft = {
  date: '2026-12-14',
  workout: {
    kind: 'swim',
    title: 'Series CSS',
    template_id: 'swim-css-1',
    swim_blocks: [
      {
        block: 'calentamiento',
        reps: 2,
        distance_m: 100,
        stroke: 'libre',
        rest_s: 10,
        send_off_s: null,
        equipment: [],
      },
      {
        block: 'principal',
        reps: 4,
        distance_m: 100,
        stroke: 'crol',
        rest_s: null,
        send_off_s: 10,
        equipment: ['paletas'],
      },
    ],
  } as SwimDraft['workout'],
};

beforeEach(async () => {
  saveMock.mockClear();
  sessionStorage.clear();
  await localDb.meta.clear();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('ReproductorPiscina — hardening anti-gotas y persistencia', () => {
  it('intercepta el botón atrás con useBackHandler y no abandona la sesión sin confirmar', async () => {
    const uninstall = installBackCoordinator(vi.fn());
    const onDone = vi.fn();
    try {
      render(<ReproductorPiscina draft={draft} onDone={onDone} />);
      expect(screen.getByText('2 × 100 libre')).toBeTruthy();

      // Primer atrás: abre diálogo de confirmación, no llama onDone.
      expect(window.__brazadaBack?.()).toBe('handled');
      expect(await screen.findByRole('dialog', { name: 'Confirmar salida de alberca' })).toBeTruthy();
      expect(onDone).not.toHaveBeenCalled();

      // Segundo atrás: cierra el diálogo y sigue en la sesión.
      expect(window.__brazadaBack?.()).toBe('handled');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(onDone).not.toHaveBeenCalled();

      // Confirmando en el botón "Salir" del diálogo sí llama onDone.
      expect(window.__brazadaBack?.()).toBe('handled');
      const dlg = await screen.findByRole('dialog', { name: 'Confirmar salida de alberca' });
      const exitBtn = Array.from(dlg.querySelectorAll('button')).find((b) => b.textContent === 'Salir')!;
      fireEvent.click(exitBtn);
      expect(onDone).toHaveBeenCalledTimes(1);
    } finally {
      uninstall();
    }
  });

  it('persiste el estado activo en localDb.meta (sin sessionStorage) y lo restaura tras recargar', async () => {
    const key = poolMetaKey(draft);
    const { unmount } = render(<ReproductorPiscina draft={draft} onDone={vi.fn()} />);

    fireEvent.click(screen.getByText('Bloque listo ✓'));
    fireEvent.click(screen.getByRole('button', { name: 'Hice las 2' }));
    await waitFor(() => expect(screen.getByText('4 × 100 crol')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Reloj 60s/i }));

    await waitFor(async () => {
      const row = await localDb.meta.get(key);
      expect(row?.value).toMatchObject({ block: 1, done: [2, 0], paceClock: true });
    });
    expect(sessionStorage.getItem(key)).toBeNull();

    // Simula cierre de Android WebView y nueva instancia.
    unmount();
    render(<ReproductorPiscina draft={draft} onDone={vi.fn()} />);

    await waitFor(() => expect(screen.getByText('4 × 100 crol')).toBeTruthy());
    expect(screen.getByRole('button', { name: /Reloj 60s: sí/i })).toBeTruthy();
  });

  it('Modo gotas ignora toques accidentales y requiere mantener pulsado ~600 ms', async () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<ReproductorPiscina draft={draft} onDone={onDone} />);

    // Activar Modo gotas (un toque cuando está apagado).
    fireEvent.click(screen.getByRole('button', { name: 'Modo gotas' }));
    expect(screen.getByText(/Anti-gotas activo/i)).toBeTruthy();

    const advanceBtn = screen.getByRole('button', { name: 'Bloque listo ✓' });

    // Toque simple (gota): ignorado.
    fireEvent.click(advanceBtn, { detail: 1 });
    expect(screen.getByText('2 × 100 libre')).toBeTruthy();

    // Pulsación corta (<600 ms): ignorada.
    fireEvent.pointerDown(advanceBtn);
    act(() => {
      vi.advanceTimersByTime(SPLASH_HOLD_MS - 150);
    });
    fireEvent.pointerUp(advanceBtn);
    expect(screen.getByText('2 × 100 libre')).toBeTruthy();

    // Pulsación mantenida (>=600 ms): abre la pregunta de cuántas hizo.
    fireEvent.pointerDown(advanceBtn);
    act(() => {
      vi.advanceTimersByTime(SPLASH_HOLD_MS);
    });
    fireEvent.pointerUp(advanceBtn);
    // La pregunta tampoco se contesta con una gota.
    const all = screen.getByRole('button', { name: 'Hice las 2' });
    fireEvent.click(all, { detail: 1 });
    expect(screen.getByText('2 × 100 libre')).toBeTruthy();
    fireEvent.pointerDown(all);
    act(() => {
      vi.advanceTimersByTime(SPLASH_HOLD_MS);
    });
    expect(screen.getByText('4 × 100 crol')).toBeTruthy();
  });

  it('Modo gotas se puede usar con teclado o lector de pantalla', () => {
    render(<ReproductorPiscina draft={draft} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Modo gotas' }));
    // Enter y los lectores de pantalla mandan un clic sin puntero (detail 0).
    fireEvent.click(screen.getByRole('button', { name: 'Bloque listo ✓' }), { detail: 0 });
    expect(screen.getByRole('button', { name: 'Hice las 2' })).toBeTruthy();
  });

  it('muestra pulso visual de pantalla completa 3-2-1 antes de cada salida', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));

    render(<ReproductorPiscina draft={draft} onDone={vi.fn()} />);
    // Pasamos al bloque 2 (send_off_s: 10, 4 reps).
    fireEvent.click(screen.getByText('Bloque listo ✓'));
    fireEvent.click(screen.getByRole('button', { name: 'Hice las 2' }));
    expect(screen.getByText('4 × 100 crol')).toBeTruthy();

    fireEvent.click(screen.getByText('Salir a nadar'));
    expect(document.querySelector('.pool-countdown')).toBeNull();

    // A los 7 s transcurridos quedan 3 s para la siguiente salida.
    act(() => {
      vi.advanceTimersByTime(7250);
    });
    expect(document.querySelector('.pool-countdown')?.getAttribute('data-count')).toBe('3');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(document.querySelector('.pool-countdown')?.getAttribute('data-count')).toBe('2');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(document.querySelector('.pool-countdown')?.getAttribute('data-count')).toBe('1');

    // Al llegar a 0 dispara la siguiente repetición y limpia el pulso.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(document.querySelector('.pool-countdown')).toBeNull();
    expect(screen.getByText(/Rep 2\/4/)).toBeTruthy();
  });

  it('ofrece toggle de reloj olímpico 00–59 s en cifras gigantes', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:42.000Z'));

    render(<ReproductorPiscina draft={draft} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reloj 60s' }));

    const timer = screen.getByRole('timer', { name: /Reloj olímpico/i });
    expect(timer.textContent).toBe('42');

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(timer.textContent).toBe('47');
  });
});

describe('Test CSS guiado en pared (PruebaCSS + CronoPruebaCSS)', () => {
  it('cronometra 400 m -> descanso configurable (5–10 min) -> 200 m y autocompleta/calcula CSS', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T10:00:00.000Z'));

    render(<PruebaCSS />);
    fireEvent.click(screen.getByRole('button', { name: /Iniciar test guiado en pared/i }));

    // Configurar descanso en 5 min (dentro de 5–10 min).
    expect(screen.getByRole('button', { name: '5 min' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '10 min' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '5 min' }));

    // Paso 1: 400 m en 6:40 (400 s).
    fireEvent.click(screen.getByRole('button', { name: 'Salir 400 m' }));
    act(() => {
      vi.advanceTimersByTime(400_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Terminé 400 m' }));

    // Paso 2: descanso de 5 min (300 s) con pulso 3-2-1 al final.
    expect(screen.getByText(/Descanso \(5 min\)/)).toBeTruthy();
    expect(screen.getByText(/6:40/)).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(297_250);
    });
    expect(document.querySelector('.pool-countdown')?.getAttribute('data-count')).toBe('3');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(document.querySelector('.pool-countdown')?.getAttribute('data-count')).toBe('2');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(document.querySelector('.pool-countdown')?.getAttribute('data-count')).toBe('1');

    // Al terminar el descanso arranca automáticamente los 200 m.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText('Nadando 200 m')).toBeTruthy();

    // Paso 3: 200 m en 3:10 (190 s).
    act(() => {
      vi.advanceTimersByTime(190_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Terminé 200 m' }));

    // Regresa a PruebaCSS con campos autocompletados y cálculo CSS (400 - 190) / 2 = 105 s = 1:45 /100 m.
    vi.useRealTimers();
    await waitFor(() => {
      const i400 = screen.getByLabelText(/400 m/) as HTMLInputElement;
      const i200 = screen.getByLabelText(/200 m/) as HTMLInputElement;
      expect(i400.value).toBe('6:40');
      expect(i200.value).toBe('3:10');
    });
    expect(screen.getByText('1:45', { selector: 'strong' })).toBeTruthy();
    expect(await localDb.meta.get(CSS_TEST_META_KEY)).toBeUndefined();
  });
});

describe('ReproductorPiscina — salir no suma metros', () => {
  const key = poolMetaKey(draft);
  const T0 = new Date('2026-12-14T10:00:00Z').getTime();
  const at = { block: 1, done: [2, 1], startedAtMs: T0 - 300_000 };
  const open = (onDone = vi.fn()) => {
    const v = render(<ReproductorPiscina draft={draft} onDone={onDone} />);
    return { ...v, onDone };
  };
  const stored = async () => (await localDb.meta.get(key))?.value as any;
  const useClock = () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(T0);
  };

  it('salir con reloj de salida lo detiene: al volver sigue la misma repetición y la ausencia no cuenta', async () => {
    useClock();
    await localDb.meta.put({ key, value: { ...at, phase: 'ready', clockAtMs: null } });
    const v = open();
    await screen.findByText('En la pared · Rep 2/4');
    fireEvent.click(screen.getByText('Salir a nadar'));
    fireEvent.click(screen.getByText('Salir'));
    const dlg = await screen.findByRole('dialog', { name: 'Confirmar salida de alberca' });
    fireEvent.click(Array.from(dlg.querySelectorAll('button')).find((b) => b.textContent === 'Salir')!);
    expect(v.onDone).toHaveBeenCalledTimes(1);
    await waitFor(async () => expect(await stored()).toMatchObject({ phase: 'ready', clockAtMs: null, done: [2, 1] }));
    v.unmount();
    vi.setSystemTime(T0 + 20 * 60_000);
    open();
    expect(await screen.findByText('En la pared · Rep 2/4')).toBeTruthy();
    fireEvent.click(screen.getByText('Terminar'));
    expect(((await screen.findByRole('spinbutton')) as HTMLInputElement).value).toBe('5');
  });

  it('si la app se cerró nadando, pregunta cuántas hizo en vez de sumarlas', async () => {
    useClock();
    await localDb.meta.put({ key, value: { ...at, phase: 'swim', clockAtMs: T0 - 15_000 } });
    open();
    expect(await screen.findByText('¿Cuántas repeticiones hiciste?')).toBeTruthy();
    expect((await stored()).done).toEqual([2, 1]);
    expect(screen.queryByText('Bloque listo ✓')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(await screen.findByText('En la pared · Rep 3/4')).toBeTruthy();
    expect(screen.queryByText('¿Cuántas repeticiones hiciste?')).toBeNull();
  });

  it('el tiempo con la app cerrada no cuenta como nado', async () => {
    useClock();
    await localDb.meta.put({
      key,
      value: { ...at, startedAtMs: T0 - 180 * 60_000, savedAtMs: T0 - 160 * 60_000, phase: 'ready', clockAtMs: null },
    });
    open();
    await screen.findByText('En la pared · Rep 2/4');
    fireEvent.click(screen.getByText('Terminar'));
    expect(((await screen.findByRole('spinbutton')) as HTMLInputElement).value).toBe('20');
  });

  it('guarda el ritmo medido de cada serie', async () => {
    const { save: realSave } = await vi.importActual<any>('../../src/web/db/local');
    await localDb.table('swim_set').clear();
    await localDb.meta.put({
      key,
      value: {
        block: 1,
        done: [2, 4],
        startedAtMs: T0,
        phase: 'summary',
        clockAtMs: null,
        swum: [
          { ms: 0, reps: 0 },
          { ms: 400_000, reps: 4 },
        ],
      },
    });
    const { onDone } = open();
    fireEvent.input(await screen.findByRole('spinbutton'), { target: { value: '30' } });
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    saveMock.mockImplementation((async (...a: unknown[]) => realSave(...a)) as any);
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
      await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
      const sets = (await localDb.table('swim_set').toArray()) as any[];
      expect(sets.map((x) => x.avg_pace_100_s ?? null).sort()).toEqual([100, null]);
    } finally {
      saveMock.mockImplementation(async () => {});
    }
  });

  it('un descanso vencido con la app cerrada no arranca solo', async () => {
    useClock();
    await localDb.meta.put({
      key,
      value: { block: 0, done: [1, 0], startedAtMs: T0 - 60_000, phase: 'rest', clockAtMs: T0 - 5_000 },
    });
    open();
    expect(await screen.findByText('En la pared · Rep 2/2')).toBeTruthy();
  });

  it('dos toques guardan un entreno y un fallo a la mitad no deja restos', async () => {
    const { save: realSave } = await vi.importActual<any>('../../src/web/db/local');
    await Promise.all(['workout', 'swim_set'].map((t) => localDb.table(t).clear()));
    await localDb.outbox.clear();
    await localDb.meta.put({
      key,
      value: { block: 1, done: [2, 4], startedAtMs: T0, phase: 'summary', clockAtMs: null },
    });
    const { onDone } = open();
    fireEvent.input(await screen.findByRole('spinbutton'), { target: { value: '30' } });
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    let calls = 0;
    saveMock.mockImplementation((async (...a: unknown[]) => {
      if (++calls === 2) throw new Error('sin espacio');
      return realSave(...a);
    }) as any);
    try {
      const b = screen.getByRole('button', { name: 'Guardar entreno' });
      fireEvent.click(b);
      expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
      expect(await localDb.table('workout').count()).toBe(0);
      b.click();
      b.click();
      await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
      expect(await localDb.table('workout').count()).toBe(1);
      expect(await localDb.table('swim_set').count()).toBe(2);
      expect(await stored()).toBeUndefined();
    } finally {
      saveMock.mockImplementation(async () => {});
    }
  });

  it('mirar la sesión sin nadar y volver después no resta minutos', async () => {
    useClock();
    const v = open();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    fireEvent.click(screen.getByText('Salir'));
    const dlg = await screen.findByRole('dialog', { name: 'Confirmar salida de alberca' });
    fireEvent.click(Array.from(dlg.querySelectorAll('button')).find((b) => b.textContent === 'Salir')!);
    v.unmount();
    vi.setSystemTime(T0 + 60 * 60_000);
    const again = open();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    fireEvent.click(screen.getByText('Salir a nadar'));
    vi.setSystemTime(T0 + 100 * 60_000);
    fireEvent.click(screen.getByText('Terminar'));
    expect(((await screen.findByRole('spinbutton')) as HTMLInputElement).value).toBe('40');
    again.unmount();
  });

  it('«Bloque listo» pregunta cuántas y se puede deshacer', async () => {
    useClock();
    await localDb.meta.put({ key, value: { ...at, phase: 'ready', clockAtMs: null, block: 0, done: [0, 0] } });
    open();
    await screen.findByText('En la pared · Rep 1/2');
    fireEvent.click(screen.getByText('Bloque listo ✓'));
    expect(screen.getByText('2 × 100 libre')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hice 1' }));
    expect(await screen.findByText('4 × 100 crol')).toBeTruthy();
    await waitFor(async () => expect((await stored()).done).toEqual([1, 0]));
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer bloque anterior' }));
    expect(await screen.findByText('En la pared · Rep 1/2')).toBeTruthy();
    // Al salir a nadar ya no hay qué deshacer.
    fireEvent.click(screen.getByText('Salir a nadar'));
    fireEvent.click(screen.getByText('Llegué'));
    expect(screen.queryByRole('button', { name: 'Deshacer bloque anterior' })).toBeNull();
  });

  it('mientras pregunta el reloj no suma; al seguir en el bloque se pone al día', async () => {
    useClock();
    await localDb.meta.put({ key, value: { ...at, phase: 'swim', clockAtMs: T0 + 4_000 } });
    open();
    await screen.findByText('Próxima salida · Rep 2/4');
    fireEvent.click(screen.getByText('Bloque listo ✓'));
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    expect((await stored()).done).toEqual([2, 1]);
    fireEvent.click(screen.getByRole('button', { name: 'Seguir en el bloque' }));
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByText('Próxima salida · Rep 3/4')).toBeTruthy();
  });

  it('en el resumen se corrige cada bloque y los metros van con eso', async () => {
    useClock();
    await localDb.meta.put({ key, value: { ...at, phase: 'ready', clockAtMs: null } });
    const { onDone } = open();
    await screen.findByText('En la pared · Rep 2/4');
    fireEvent.click(screen.getByText('Bloque listo ✓'));
    fireEvent.click(screen.getByRole('button', { name: 'Hice las 4' }));
    expect(await screen.findByText(/600/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Menos repeticiones, Principal, 4 × 100 crol' }));
    expect(screen.getByText('Hiciste 3 de 4')).toBeTruthy();
    expect(screen.getByText(/500/)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Más repeticiones, Calentamiento, 2 × 100 libre' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(saveMock.mock.calls[0]).toMatchObject(['workout', { distance_m: 500 }]);
    expect(saveMock.mock.calls.filter((c) => c[0] === 'swim_set').map((c) => (c[1] as any).reps)).toEqual([2, 3]);
  });

  it('volver a la alberca regresa al bloque en que ibas, con lo corregido y sin sumar minutos', async () => {
    useClock();
    await localDb.meta.put({ key, value: { ...at, phase: 'ready', clockAtMs: null, block: 0, done: [1, 0] } });
    open();
    await screen.findByText('En la pared · Rep 2/2');
    fireEvent.click(screen.getByText('Bloque listo ✓'));
    await screen.findByText('4 × 100 crol');
    fireEvent.click(screen.getByText('Terminar'));
    const min = ((await screen.findByRole('spinbutton')) as HTMLInputElement).value;
    fireEvent.click(screen.getByRole('button', { name: 'Menos repeticiones, Calentamiento, 2 × 100 libre' }));
    vi.setSystemTime(T0 + 30 * 60_000);
    fireEvent.click(screen.getByRole('button', { name: 'Volver a la alberca' }));
    // Al bloque 2, no al 1 que ya estaba cerrado.
    expect(await screen.findByText('En la pared · Rep 1/4')).toBeTruthy();
    await waitFor(async () => expect((await stored()).done).toEqual([1, 0]));
    fireEvent.click(screen.getByText('Terminar'));
    expect(((await screen.findByRole('spinbutton')) as HTMLInputElement).value).toBe(min);
  });

  it('cerrar por error el último bloque se deshace desde el resumen', async () => {
    useClock();
    await localDb.meta.put({ key, value: { ...at, phase: 'ready', clockAtMs: null } });
    open();
    await screen.findByText('En la pared · Rep 2/4');
    fireEvent.click(screen.getByText('Bloque listo ✓'));
    fireEvent.click(screen.getByRole('button', { name: 'Hice las 4' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Volver a la alberca' }));
    expect(await screen.findByText('En la pared · Rep 2/4')).toBeTruthy();
  });

  it('reabrir en el resumen conserva los minutos', async () => {
    useClock();
    await localDb.meta.put({
      key,
      value: { ...at, startedAtMs: T0 - 30 * 60_000, phase: 'summary', clockAtMs: null, pausedAtMs: T0 - 5 * 60_000 },
    });
    open();
    expect(((await screen.findByRole('spinbutton')) as HTMLInputElement).value).toBe('25');
  });

  it('volver del resumen conserva lo hecho o corregido; solo «Hice las N» sin corregir se toma como error', async () => {
    useClock();
    await localDb.meta.put({ key, value: { ...at, phase: 'ready', clockAtMs: null } });
    open();
    await screen.findByText('En la pared · Rep 2/4');
    fireEvent.click(screen.getByText('Bloque listo ✓'));
    fireEvent.click(screen.getByRole('button', { name: 'Hice 2' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Más repeticiones, Principal, 4 × 100 crol' }));
    fireEvent.click(screen.getByRole('button', { name: 'Volver a la alberca' }));
    expect(await screen.findByText('En la pared · Rep 4/4')).toBeTruthy();
    fireEvent.click(screen.getByText('Bloque listo ✓'));
    fireEvent.click(await screen.findByRole('button', { name: 'Volver a la alberca' }));
    fireEvent.click(screen.getByText('Terminar'));
    expect(await screen.findByText('Hiciste 3 de 4')).toBeTruthy();
  });

  it('un bloque completo no acepta repeticiones de más, y al volver sigue el que falta', async () => {
    useClock();
    await localDb.meta.put({ key, value: { ...at, phase: 'ready', clockAtMs: null, block: 0, done: [1, 0] } });
    open();
    await screen.findByText('En la pared · Rep 2/2');
    fireEvent.click(screen.getByText('Terminar'));
    fireEvent.click(await screen.findByRole('button', { name: 'Más repeticiones, Calentamiento, 2 × 100 libre' }));
    fireEvent.click(screen.getByRole('button', { name: 'Volver a la alberca' }));
    expect(await screen.findByText('En la pared · Rep 1/4')).toBeTruthy();
    // Con todo completo se queda en el último, sin pasarse.
    fireEvent.click(screen.getByText('Terminar'));
    for (let i = 0; i < 4; i++)
      fireEvent.click(await screen.findByRole('button', { name: 'Más repeticiones, Principal, 4 × 100 crol' }));
    fireEvent.click(screen.getByRole('button', { name: 'Volver a la alberca' }));
    fireEvent.click(await screen.findByText('Bloque listo ✓'));
    expect(await screen.findByText('Hiciste 4 de 4')).toBeTruthy();
  });

  it('los minutos y el esfuerzo escritos sobreviven a reabrir y a volver a la alberca', async () => {
    useClock();
    await localDb.meta.put({ key, value: { ...at, phase: 'ready', clockAtMs: null } });
    const v = open();
    await screen.findByText('En la pared · Rep 2/4');
    fireEvent.click(screen.getByText('Terminar'));
    fireEvent.input(await screen.findByRole('spinbutton'), { target: { value: '45' } });
    fireEvent.click(screen.getAllByRole('radio')[2]!);
    await waitFor(async () => expect(await stored()).toMatchObject({ minutes: '45', rpe: 7 }));
    v.unmount();
    open();
    await waitFor(() => expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('45'));
    expect((screen.getAllByRole('radio')[2] as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Volver a la alberca' }));
    await screen.findByText('En la pared · Rep 2/4');
    vi.setSystemTime(Date.now() + 10 * 60_000);
    fireEvent.click(screen.getByText('Terminar'));
    // Lo escrito más lo nadado después.
    expect(((await screen.findByRole('spinbutton')) as HTMLInputElement).value).toBe('55');
  });

  it('al cerrar un bloque salta los que ya están completos', async () => {
    useClock();
    await localDb.meta.put({ key, value: { ...at, phase: 'ready', clockAtMs: null, block: 0, done: [1, 4] } });
    open();
    await screen.findByText('En la pared · Rep 2/2');
    fireEvent.click(screen.getByText('Bloque listo ✓'));
    expect(await screen.findByText('Entreno terminado')).toBeTruthy();
  });
});
