import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/preact';

const report = vi.hoisted(() => vi.fn());
vi.mock('../../src/web/client-errors', () => ({ reportClientError: report }));
import { loadScreen } from '../../src/web/load-screen';

const missing = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/X-1.js'));
const reload = vi.fn();
const online = (v: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(v);
/** Resuelve con la pantalla, o `pendiente` si se quedó esperando la recarga. */
const settle = (p: Promise<unknown>) =>
  Promise.race([p, new Promise((r) => setTimeout(() => r('pendiente'), 20))]) as Promise<any>;

beforeEach(() => {
  sessionStorage.clear();
  reload.mockReset();
  report.mockReset();
  online(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

it('si la pantalla carga, la entrega sin recargar', async () => {
  const Ok = () => <p>hola</p>;
  expect(await loadScreen(async () => Ok, reload)()).toBe(Ok);
  expect(reload).not.toHaveBeenCalled();
});

it('si falta el archivo, recarga una vez; si vuelve a faltar, lo dice y lo reporta', async () => {
  expect(await settle(loadScreen(missing, reload)())).toBe('pendiente');
  expect(reload).toHaveBeenCalledTimes(1);
  expect(report).not.toHaveBeenCalled();

  const Failed = await settle(loadScreen(missing, reload)());
  expect(reload).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledTimes(1);
  render(<Failed />);
  expect(screen.getByRole('heading', { name: 'No pudimos abrir esta pantalla' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Recargar' }));
  expect(reload).toHaveBeenCalledTimes(2);
});

it('pasado un minuto puede volver a recargar: ya es otra versión', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  await settle(loadScreen(missing, reload)());
  now.mockReturnValue(1_061_000);
  await settle(loadScreen(missing, reload)());
  expect(reload).toHaveBeenCalledTimes(2);
});

it('sin conexión no recarga, porque podría dejar la página en blanco: lo explica', async () => {
  online(false);
  const Failed = await settle(loadScreen(missing, reload)());
  expect(reload).not.toHaveBeenCalled();
  expect(report).not.toHaveBeenCalled();
  render(<Failed />);
  expect(screen.getByText(/Parece que no hay conexión/)).toBeTruthy();
});

it('sin almacenamiento no recarga: no habría cómo evitar un bucle', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('bloqueado');
  });
  expect(await settle(loadScreen(missing, reload)())).not.toBe('pendiente');
  expect(reload).not.toHaveBeenCalled();
});
