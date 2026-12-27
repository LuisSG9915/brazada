import { it, expect, vi } from 'vitest';
import { watchSwUpdates } from '../../src/web/sw-update';

function mkSwContainer() {
  const swListeners: Record<string, (() => void)[]> = {};
  const regListeners: Record<string, (() => void)[]> = {};
  const workerListeners: Record<string, (() => void)[]> = {};

  const installing = {
    state: 'installing',
    postMessage: vi.fn(),
    addEventListener: (ev: string, fn: () => void) => {
      (workerListeners[ev] ??= []).push(fn);
    },
  };
  const waiting = { state: 'installed', postMessage: vi.fn() };
  const reg: any = {
    waiting: null as any,
    installing: null as any,
    update: vi.fn(async () => {}),
    addEventListener: (ev: string, fn: () => void) => {
      (regListeners[ev] ??= []).push(fn);
    },
    removeEventListener: (ev: string, fn: () => void) => {
      regListeners[ev] = (regListeners[ev] ?? []).filter((f) => f !== fn);
    },
  };
  const sw: any = {
    controller: {},
    register: vi.fn(async () => reg),
    addEventListener: (ev: string, fn: () => void) => {
      (swListeners[ev] ??= []).push(fn);
    },
    removeEventListener: (ev: string, fn: () => void) => {
      swListeners[ev] = (swListeners[ev] ?? []).filter((f) => f !== fn);
    },
  };

  return {
    sw,
    reg,
    installing,
    waiting,
    emitReg: (ev: string) => (regListeners[ev] ?? []).forEach((fn) => fn()),
    emitWorker: (ev: string) => (workerListeners[ev] ?? []).forEach((fn) => fn()),
    emitSw: (ev: string) => (swListeners[ev] ?? []).forEach((fn) => fn()),
  };
}

it('notifica si ya hay worker en waiting y manda SKIP_WAITING al activar', async () => {
  const m = mkSwContainer();
  m.reg.waiting = m.waiting;
  let activate: (() => void) | undefined;
  const reload = vi.fn();

  const cleanup = await watchSwUpdates(
    (fn) => {
      activate = fn;
    },
    { sw: m.sw, reload },
  );
  expect(activate).toBeTypeOf('function');
  activate!();
  expect(m.waiting.postMessage).toHaveBeenCalledWith('SKIP_WAITING');

  m.emitSw('controllerchange');
  m.emitSw('controllerchange');
  expect(reload).toHaveBeenCalledTimes(1);
  cleanup();
});

it('notifica cuando updatefound termina de instalarse', async () => {
  const m = mkSwContainer();
  let activate: (() => void) | undefined;
  const cleanup = await watchSwUpdates(
    (fn) => {
      activate = fn;
    },
    { sw: m.sw, reload: vi.fn() },
  );
  expect(activate).toBeUndefined();

  m.reg.installing = m.installing;
  m.emitReg('updatefound');
  expect(activate).toBeUndefined();

  m.installing.state = 'installed';
  m.emitWorker('statechange');
  expect(activate).toBeTypeOf('function');
  activate!();
  expect(m.installing.postMessage).toHaveBeenCalledWith('SKIP_WAITING');
  cleanup();
});
