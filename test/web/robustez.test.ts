// @vitest-environment jsdom
import { it, expect, vi, afterEach } from 'vitest';
import { requestPersistentStorage } from '../../src/web/storage-persist';
import { installClientErrorReporting } from '../../src/web/client-errors';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('persist: pide una sola vez y devuelve true si se concede', async () => {
  const persist = vi.fn(async () => true);
  vi.stubGlobal('navigator', { storage: { persist, persisted: async () => false } });
  expect(await requestPersistentStorage()).toBe(true);
  expect(persist).toHaveBeenCalledTimes(1);
});

it('persist: ya concedido no vuelve a pedir; sin API devuelve false sin lanzar', async () => {
  const persist = vi.fn(async () => true);
  vi.stubGlobal('navigator', { storage: { persist, persisted: async () => true } });
  expect(await requestPersistentStorage()).toBe(true);
  expect(persist).not.toHaveBeenCalled();
  vi.stubGlobal('navigator', {});
  expect(await requestPersistentStorage()).toBe(false);
});

it('errores del cliente: se reporta uno, sin repetir el mismo mensaje', () => {
  const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
  installClientErrorReporting();
  window.dispatchEvent(new ErrorEvent('error', { message: 'boom robustez', error: new Error('boom robustez') }));
  window.dispatchEvent(new ErrorEvent('error', { message: 'boom robustez', error: new Error('boom robustez') }));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
  expect(url).toBe('/api/client-errors');
  expect(JSON.parse(init.body).message).toBe('boom robustez');
});
