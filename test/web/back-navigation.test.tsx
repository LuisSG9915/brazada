// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { LocationProvider } from 'preact-iso';

import { installBackCoordinator, navigateBack, parentRouteFor, useBackHandler } from '../../src/web/back';
import { TabBar } from '../../src/web/components/TabBar';
import { Login } from '../../src/web/screens/Login';
import { Bienvenida } from '../../src/web/screens/Bienvenida';
import { Camara } from '../../src/web/components/Camara';

describe('back navigation coordinator', () => {
  let routeSpy: ReturnType<typeof vi.fn<(url: string, replace?: boolean) => void>>;
  let uninstall: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    routeSpy = vi.fn<(url: string, replace?: boolean) => void>((url) => {
      history.replaceState(null, '', url);
    });
    history.replaceState(null, '', '/');
    uninstall = installBackCoordinator(routeSpy);
  });

  afterEach(() => {
    cleanup();
    uninstall?.();
    uninstall = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('invoca handlers en orden LIFO con window.__brazadaBack()', () => {
    const order: string[] = [];
    function Layers() {
      const [outer, setOuter] = useState(true);
      const [inner, setInner] = useState(true);
      useBackHandler(outer, () => {
        order.push('outer');
        setOuter(false);
      });
      useBackHandler(inner, () => {
        order.push('inner');
        setInner(false);
      });
      return (
        <div>
          {outer ? 'outer' : 'none'}:{inner ? 'inner' : 'none'}
        </div>
      );
    }

    render(<Layers />);
    expect(screen.getByText('outer:inner')).toBeTruthy();

    act(() => {
      expect(window.__brazadaBack?.()).toBe('handled');
    });
    expect(order).toEqual(['inner']);
    expect(screen.getByText('outer:none')).toBeTruthy();

    act(() => {
      expect(window.__brazadaBack?.()).toBe('handled');
    });
    expect(order).toEqual(['inner', 'outer']);
    expect(screen.getByText('none:none')).toBeTruthy();
  });

  it('no duplica entradas en el historial cuando cambia la identidad de onBack', () => {
    const pushSpy = vi.spyOn(history, 'pushState');
    function RerenderHost({ tick }: { tick: number }) {
      useBackHandler(true, () => {
        void tick;
      });
      return <div>{tick}</div>;
    }

    const { rerender } = render(<RerenderHost tick={1} />);
    expect(pushSpy).toHaveBeenCalledTimes(1);
    rerender(<RerenderHost tick={2} />);
    rerender(<RerenderHost tick={3} />);
    expect(pushSpy).toHaveBeenCalledTimes(1);
  });

  it('soporta popstate (Back de navegador/PWA) y asistentes multipaso (3 -> 2 -> 1)', () => {
    function Wizard() {
      const [step, setStep] = useState(1);
      useBackHandler(step > 1, () => setStep((s) => s - 1));
      return (
        <div>
          <span>Paso {step}</span>
          <button type="button" onClick={() => setStep((s) => s + 1)}>
            Avanzar
          </button>
        </div>
      );
    }

    render(<Wizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Avanzar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Avanzar' }));
    expect(screen.getByText('Paso 3')).toBeTruthy();
    expect((history.state as { __brazadaLayer?: number })?.__brazadaLayer).toBeTypeOf('number');

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByText('Paso 2')).toBeTruthy();

    // Se repone el sentinel tras el tick para que el siguiente popstate también retroceda.
    act(() => {
      vi.runAllTimers();
    });
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByText('Paso 1')).toBeTruthy();
  });

  it('navega a la ruta padre correcta cuando la pila de overlays está vacía', () => {
    const cases: [string, string][] = [
      ['/hallazgos', '/progreso'],
      ['/revision', '/progreso'],
      ['/progreso/musculatura', '/progreso'],
      ['/prueba-css', '/perfil/entrenamiento'],
      ['/perfil/salud', '/perfil'],
      ['/medidas', '/perfil/cuerpo'],
      ['/medidas?desde=descubre', '/descubre'],
      ['/metas', '/progreso'],
      ['/metas?desde=hoy', '/'],
      ['/medicamentos', '/perfil/salud'],
      ['/medicamentos?desde=hoy', '/'],
      ['/medicamentos?desde=hoy&date=2025-03-01', '/?date=2025-03-01'],
      ['/medicamentos?desde=descubre', '/descubre'],
      ['/revisar', '/perfil'],
      ['/privacidad', '/perfil/datos'],
      ['/entreno/guiado', '/entreno/sugerido'],
      ['/entreno/historial', '/entreno/sugerido'],
      ['/entreno/sesion/swim_tec_01?ver=alberca', '/entreno/sugerido?ver=alberca'],
      ['/entreno/ejercicio/ex_plancha?ver=pesas&date=2026-12-10', '/entreno/sugerido?ver=pesas&date=2026-12-10'],
      ['/progreso', '/'],
      ['/buenas-noches', '/'],
      ['/sonidos-dormir', '/buenas-noches'],
      ['/sonidos-dormir?desde=otra', '/buenas-noches'],
      ['/sonidos-dormir?desde=descubre', '/descubre'],
      ['/sonidos-dormir?desde=hoy', '/'],
      ['/sonidos-dormir?desde=sueno', '/sueno'],
      ['/sonidos-dormir?desde=sueno&date=2025-03-01', '/sueno?date=2025-03-01'],
      ['/comida/nueva', '/'],
      ['/sueno?date=2025-03-01', '/?date=2025-03-01'],
    ];

    for (const [from, expected] of cases) {
      routeSpy.mockClear();
      history.replaceState(null, '', from);
      expect(window.__brazadaBack?.()).toBe('handled');
      expect(routeSpy).toHaveBeenCalledWith(expected, true);
    }
    expect(parentRouteFor('/perfil')).toBe('/');
    expect(parentRouteFor('/respiracion/intensas')).toBe('/respiracion');
    expect(parentRouteFor('/entreno/sugerido', '?date=2026-12-01&desde=plan')).toBe('/plan');
    expect(parentRouteFor('/entreno/sugerido')).toBe('/');
    expect(parentRouteFor('/entreno/editar/x', '?desde=historial')).toBe('/entreno/historial');
    expect(parentRouteFor('/entreno/editar/x', '?date=2026-12-01')).toBe('/?date=2026-12-01');
    expect(parentRouteFor('/entreno/rutina/x', '?ver=pesas')).toBe('/entreno/sugerido?ver=pesas');
  });

  it('muestra toast de doble-atrás en / y devuelve exit en el segundo toque dentro de 2s', () => {
    history.replaceState(null, '', '/');

    expect(window.__brazadaBack?.()).toBe('handled');
    const toast = document.querySelector('.back-exit-toast');
    expect(toast?.textContent).toBe('Toca atrás otra vez para salir');

    vi.advanceTimersByTime(500);
    expect(window.__brazadaBack?.()).toBe('exit');
    expect(document.querySelector('.back-exit-toast')).toBeNull();
  });

  it('expira la ventana de doble-atrás pasados 2 segundos', () => {
    history.replaceState(null, '', '/');

    expect(window.__brazadaBack?.()).toBe('handled');
    expect(document.querySelector('.back-exit-toast')).toBeTruthy();

    vi.advanceTimersByTime(2100);
    expect(document.querySelector('.back-exit-toast')).toBeNull();

    // Pasados 2s, vuelve a pedir confirmación en lugar de salir.
    expect(window.__brazadaBack?.()).toBe('handled');
    expect(document.querySelector('.back-exit-toast')).toBeTruthy();
  });

  it('navigateBack usa replace=true para evitar bucles de historial', () => {
    navigateBack('/progreso');
    expect(routeSpy).toHaveBeenCalledWith('/progreso', true);
  });

  it('TabBar: hoja + tiene Cerrar y Check-in, QuickLog tiene Volver, y atrás cierra por capas', () => {
    render(
      <LocationProvider>
        <TabBar />
      </LocationProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
    expect(screen.getByRole('dialog', { name: 'Registrar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cerrar' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Check-in/ }).getAttribute('href')).toBe('/checkin');

    // Entrar a Dictar entreno o agua y probar botón Volver
    fireEvent.click(screen.getByRole('button', { name: /Dictar entreno o agua/ }));
    expect(screen.getByRole('button', { name: 'Volver' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    expect(screen.getByRole('link', { name: /Comida/ })).toBeTruthy();

    // Volver a entrar a Dictar entreno o agua y retroceder con hardware back (LIFO: QuickLog -> hoja +)
    fireEvent.click(screen.getByRole('button', { name: /Dictar entreno o agua/ }));
    expect(screen.getByRole('button', { name: 'Volver' })).toBeTruthy();

    act(() => {
      expect(window.__brazadaBack?.()).toBe('handled');
    });
    expect(screen.queryByRole('button', { name: 'Volver' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Registrar' })).toBeTruthy();

    act(() => {
      expect(window.__brazadaBack?.()).toBe('handled');
    });
    expect(screen.queryByRole('dialog', { name: 'Registrar' })).toBeNull();
  });

  it('TabBar: cambiar entre Hoy y Progreso reemplaza historial sin pushState', () => {
    const pushSpy = vi.spyOn(history, 'pushState');
    const replaceSpy = vi.spyOn(history, 'replaceState');
    render(
      <LocationProvider>
        <TabBar />
      </LocationProvider>,
    );

    fireEvent.click(screen.getByRole('link', { name: 'Progreso' }));
    expect(pushSpy).not.toHaveBeenCalled();
    expect(replaceSpy).toHaveBeenCalled();
    expect(location.pathname).toBe('/progreso');
  });

  it('Login: atrás en paso de código vuelve al paso de correo; en paso 1 activa doble-atrás', async () => {
    vi.useRealTimers();
    history.replaceState(null, '', '/login');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );

    render(<Login onDone={() => {}} />);
    fireEvent.input(screen.getByLabelText('Correo'), { target: { value: 'a@b.com' } });
    fireEvent.submit(screen.getByLabelText('Correo').closest('form')!);

    await screen.findByLabelText('Código');

    act(() => {
      expect(window.__brazadaBack?.()).toBe('handled');
    });
    expect(screen.getByLabelText('Correo')).toBeTruthy();

    // En paso 1 de /login ya no hay handler: doble-atrás para salir
    expect(window.__brazadaBack?.()).toBe('handled');
    expect(document.querySelector('.back-exit-toast')).toBeTruthy();
    expect(window.__brazadaBack?.()).toBe('exit');
  });

  it('Bienvenida: atrás en paso 2 regresa al paso 1', () => {
    render(<Bienvenida onDone={() => {}} onWeek={() => {}} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Acepto/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Entendido, continuar' }));
    expect(screen.getByText('Cuéntanos de ti')).toBeTruthy();

    act(() => {
      expect(window.__brazadaBack?.()).toBe('handled');
    });
    expect(screen.getByText('Antes de empezar')).toBeTruthy();
  });

  it('Camara: atrás cierra la cámara invocando onClose', () => {
    const onClose = vi.fn();
    render(<Camara mode="photo" onPhoto={() => {}} onClose={onClose} />);
    expect(screen.getByRole('dialog', { name: 'Tomar foto' })).toBeTruthy();

    act(() => {
      expect(window.__brazadaBack?.()).toBe('handled');
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
