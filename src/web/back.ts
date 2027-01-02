import { useLayoutEffect, useRef } from 'preact/hooks';
import { isLocalDate } from '../shared/dates';
import { todayLocal } from './today';

type RouteFn = (url: string, replace?: boolean) => void;

type BackEntry = {
  id: number;
  fn: () => void;
  sentinelActive: boolean;
  sentinelUrl: string;
};

declare global {
  interface Window {
    __brazadaBack?: () => 'handled' | 'exit';
  }
}

const EXIT_WINDOW_MS = 2000;
const EXIT_TOAST_TEXT = 'Toca atrás otra vez para salir';

let nextId = 1;
const stack: BackEntry[] = [];
let activeRouteFn: RouteFn | null = null;
let popListenerAttached = false;
let ignorePopCount = 0;
const pendingSentinelPops = new Set<number>();
let flushScheduled = false;
let lastExitAttempt = 0;
let exitToastEl: HTMLElement | null = null;
let exitToastTimer: ReturnType<typeof setTimeout> | null = null;

function isLayerState(state: unknown): state is { __brazadaLayer: number } {
  return (
    typeof state === 'object' && state !== null && typeof (state as Record<string, unknown>).__brazadaLayer === 'number'
  );
}

function pushSentinel(id: number): string {
  const url = typeof location !== 'undefined' ? location.href : '';
  if (typeof history !== 'undefined' && typeof history.pushState === 'function') {
    const base = typeof history.state === 'object' && history.state !== null ? history.state : {};
    history.pushState({ ...base, __brazadaLayer: id }, '');
  }
  return url;
}

function flushSentinelPops(): void {
  flushScheduled = false;
  const ids = new Set(pendingSentinelPops);
  const count = ids.size;
  pendingSentinelPops.clear();
  if (count <= 0 || typeof history === 'undefined') return;
  // Solo retrocedemos si seguimos parados sobre una capa sentinel (si el usuario navegó a otra ruta, no tocar history).
  // Tampoco si arriba ya hay otra capa viva, p. ej. la cámara que abrió la pantalla a la que se navegó.
  if (!isLayerState(history.state) || !ids.has(history.state.__brazadaLayer)) return;
  ignorePopCount += 1;
  history.go(-count);
}

function scheduleSentinelPop(id: number): void {
  pendingSentinelPops.add(id);
  if (!flushScheduled) {
    flushScheduled = true;
    queueMicrotask(flushSentinelPops);
  }
}

function onPopState(): void {
  if (ignorePopCount > 0) {
    ignorePopCount -= 1;
    return;
  }
  if (stack.length === 0) return;
  const top = stack[stack.length - 1];
  top.sentinelActive = false;
  top.fn();
  // Si el handler sigue activo tras actualizar estado (p. ej. asistente paso 3 -> paso 2),
  // reponemos un sentinel para que el siguiente Back del navegador también lo capture.
  setTimeout(() => {
    if (stack.includes(top) && !top.sentinelActive) {
      top.sentinelUrl = pushSentinel(top.id);
      top.sentinelActive = true;
    }
  }, 0);
}

function ensurePopListener(): void {
  if (popListenerAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', onPopState);
  popListenerAttached = true;
}

function detachPopListenerIfIdle(): void {
  if (!popListenerAttached || activeRouteFn || stack.length > 0 || typeof window === 'undefined') return;
  window.removeEventListener('popstate', onPopState);
  popListenerAttached = false;
}

function hideExitToast(): void {
  if (exitToastTimer) {
    clearTimeout(exitToastTimer);
    exitToastTimer = null;
  }
  if (exitToastEl) {
    exitToastEl.remove();
    exitToastEl = null;
  }
}

function showExitToast(): void {
  if (typeof document === 'undefined' || !document.body) return;
  hideExitToast();
  const el = document.createElement('div');
  el.className = 'back-exit-toast';
  el.setAttribute('role', 'status');
  el.textContent = EXIT_TOAST_TEXT;
  document.body.appendChild(el);
  exitToastEl = el;
  exitToastTimer = setTimeout(() => {
    hideExitToast();
  }, EXIT_WINDOW_MS);
}

/** Pestaña de Ejercicio desde la que se abrió una ficha (`?ver=pesas`), en el mismo día. */
export function exerciseHomeFor(search: string): string {
  const q = new URLSearchParams(search);
  const keep = new URLSearchParams();
  const ver = q.get('ver');
  const date = q.get('date');
  if (ver && /^[a-z]+$/.test(ver)) keep.set('ver', ver);
  if (date && isLocalDate(date)) keep.set('date', date);
  const qs = keep.toString();
  return qs ? `/entreno/sugerido?${qs}` : '/entreno/sugerido';
}

/** Calcula la ruta padre a la que debe volver el botón atrás desde `pathname`. */
export function parentRouteFor(pathname: string, search = ''): string {
  const clean = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  if (
    clean === '/hallazgos' ||
    clean === '/revision' ||
    clean === '/historial' ||
    clean === '/progreso/musculatura' ||
    clean === '/progreso/postales'
  )
    return '/progreso';
  if (clean === '/habitos') {
    const q = new URLSearchParams(search);
    const date = q.get('date');
    if (q.get('desde') !== 'hoy') return '/descubre';
    return date && isLocalDate(date) && date !== todayLocal() ? `/?date=${date}` : '/';
  }
  if (clean === '/respiracion/intensas') return '/respiracion';
  if (clean === '/sonidos-dormir') {
    const q = new URLSearchParams(search);
    const from = q.get('desde');
    const date = q.get('date');
    if (from === 'hoy') return '/';
    if (from === 'descubre') return '/descubre';
    if (from === 'sueno') return date && isLocalDate(date) ? `/sueno?date=${date}` : '/sueno';
    return '/buenas-noches';
  }
  if (
    clean.startsWith('/perfil/') ||
    clean === '/revisar' ||
    clean === '/uso' ||
    clean === '/estado' ||
    clean === '/ayuda'
  )
    return '/perfil';
  if (clean === '/prueba-css') return '/perfil/entrenamiento';
  if (clean === '/privacidad') return '/perfil/datos';
  if (clean === '/medidas')
    return new URLSearchParams(search).get('desde') === 'descubre' ? '/descubre' : '/perfil/cuerpo';
  if (clean === '/metas') return new URLSearchParams(search).get('desde') === 'hoy' ? '/' : '/progreso';
  if (clean === '/medicamentos') {
    const q = new URLSearchParams(search);
    const date = q.get('date');
    if (q.get('desde') === 'descubre') return '/descubre';
    if (q.get('desde') !== 'hoy') return '/perfil/salud';
    return date && isLocalDate(date) && date !== todayLocal() ? `/?date=${date}` : '/';
  }
  if (clean === '/salud') return '/perfil/salud';
  if (clean.startsWith('/entreno/editar/')) {
    const from = new URLSearchParams(search).get('desde');
    if (from === 'historial') return '/entreno/historial';
    if (from === 'postales') return '/progreso/postales';
    if (from === 'progreso') return '/progreso';
  }
  if (clean === '/entreno/guiado' || clean === '/entreno/historial') return '/entreno/sugerido';
  if (
    clean.startsWith('/entreno/sesion/') ||
    clean.startsWith('/entreno/ejercicio/') ||
    clean.startsWith('/entreno/rutina/')
  )
    return exerciseHomeFor(search);
  if (clean === '/entreno/sugerido' && new URLSearchParams(search).get('desde') === 'plan') return '/plan';
  const d = new URLSearchParams(search).get('date');
  if (d && isLocalDate(d) && d !== todayLocal()) return `/?date=${d}`;
  return '/';
}

/**
 * Registra un manejador LIFO para el botón atrás (navegador/PWA y Android Capacitor).
 * Mientras `active` sea true, pulsar atrás invoca `onBack` sin salir de la pantalla.
 */
export function useBackHandler(active: boolean, onBack: () => void): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useLayoutEffect(() => {
    if (!active) return;
    ensurePopListener();
    const id = nextId++;
    const entry: BackEntry = {
      id,
      fn: () => onBackRef.current(),
      sentinelActive: true,
      sentinelUrl: pushSentinel(id),
    };
    stack.push(entry);
    return () => {
      const idx = stack.lastIndexOf(entry);
      if (idx !== -1) stack.splice(idx, 1);
      if (entry.sentinelActive) {
        entry.sentinelActive = false;
        scheduleSentinelPop(entry.id);
      }
      detachPopListenerIfIdle();
    };
  }, [active]);
}

/**
 * Navega a la ruta padre/fallback reemplazando el historial para evitar bucles
 * `Hoy -> Subpantalla -> Hoy`.
 */
export function navigateBack(fallback = '/'): void {
  lastExitAttempt = 0;
  hideExitToast();
  if (activeRouteFn) {
    activeRouteFn(fallback, true);
    return;
  }
  if (typeof history !== 'undefined' && typeof window !== 'undefined') {
    history.replaceState(null, '', fallback);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
}

/**
 * Instala el coordinador global de navegación atrás (Android `window.__brazadaBack` y `popstate`).
 * Devuelve una función de limpieza para desmontaje/tests.
 */
export function installBackCoordinator(routeFn: RouteFn): () => void {
  activeRouteFn = routeFn;
  ensurePopListener();

  const handleHardwareBack = (): 'handled' | 'exit' => {
    if (stack.length > 0) {
      lastExitAttempt = 0;
      hideExitToast();
      stack[stack.length - 1].fn();
      return 'handled';
    }
    const pathname = typeof location !== 'undefined' ? location.pathname : '/';
    const search = typeof location !== 'undefined' ? location.search : '';
    if (pathname !== '/' && pathname !== '/login') {
      navigateBack(parentRouteFor(pathname, search));
      return 'handled';
    }
    const now = Date.now();
    if (lastExitAttempt > 0 && now - lastExitAttempt < EXIT_WINDOW_MS) {
      lastExitAttempt = 0;
      hideExitToast();
      return 'exit';
    }
    lastExitAttempt = now;
    showExitToast();
    return 'handled';
  };

  if (typeof window !== 'undefined') {
    window.__brazadaBack = handleHardwareBack;
  }

  return () => {
    if (typeof window !== 'undefined' && window.__brazadaBack === handleHardwareBack) {
      delete window.__brazadaBack;
    }
    activeRouteFn = null;
    lastExitAttempt = 0;
    hideExitToast();
    ignorePopCount = 0;
    pendingSentinelPops.clear();
    detachPopListenerIfIdle();
  };
}
