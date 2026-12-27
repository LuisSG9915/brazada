import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const apiFetch = vi.fn(
  async (path: string) =>
    new Response(path.endsWith('verify') ? '{"userId":"u1"}' : null, { status: path.endsWith('verify') ? 200 : 204 }),
);
const apiJson = vi.fn(async () => {
  throw new Error('offline');
});
const startAutoSync = vi.fn();
const stopAutoSync = vi.fn();
const autoSyncHealthConnect = vi.fn(async () => {});
const setUserTz = vi.fn();

vi.mock('../../src/web/api', () => ({
  apiFetch: (...a: any[]) => (apiFetch as any)(...a),
  apiJson: (...a: any[]) => (apiJson as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({
  AUTH_EXPIRED_EVENT: 'brazada:auth-expired',
  syncNow: vi.fn(async () => ({ sent: 0, received: 0 })),
  startAutoSync: (...a: any[]) => (startAutoSync as any)(...a),
  stopAutoSync: (...a: any[]) => (stopAutoSync as any)(...a),
}));
vi.mock('../../src/web/health-connect', () => ({
  autoSyncHealthConnect: (...a: any[]) => (autoSyncHealthConnect as any)(...a),
  isHealthConnectHost: () => false,
  hcStatus: vi.fn(),
  hcConnect: vi.fn(),
  hcSync: vi.fn(),
  lastSync: () => null,
}));
vi.mock('../../src/web/today', async (orig) => ({
  ...(await orig<any>()),
  setUserTz: (...a: any[]) => (setUserTz as any)(...a),
}));

import { Login } from '../../src/web/screens/Login';
import { App, initSession, resetSession } from '../../src/web/app';

beforeEach(() => {
  resetSession();
  apiFetch.mockReset();
  apiFetch.mockImplementation(
    async (path: string) =>
      new Response(path.endsWith('verify') ? '{"userId":"u1"}' : null, { status: path.endsWith('verify') ? 200 : 204 }),
  );
  apiJson.mockReset();
  apiJson.mockRejectedValue(new Error('offline'));
  startAutoSync.mockClear();
  stopAutoSync.mockClear();
  autoSyncHealthConnect.mockClear();
  setUserTz.mockClear();
});

afterEach(() => {
  resetSession();
  vi.unstubAllGlobals();
});

it('pide email, luego código de 6 dígitos y entra', async () => {
  const onDone = vi.fn();
  render(<Login onDone={onDone} />);
  fireEvent.input(screen.getByLabelText('Correo'), { target: { value: 'a@b.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
  const code = await screen.findByLabelText('Código');
  expect(code.getAttribute('autocomplete')).toBe('one-time-code');
  fireEvent.input(code, { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(JSON.parse((apiFetch.mock.calls[1] as any)[1].body)).toEqual({ email: 'a@b.com', code: '123456' });
});

it('código incorrecto muestra cómo seguir', async () => {
  apiFetch.mockImplementation(
    async (path: string) => new Response(null, { status: path.endsWith('verify') ? 401 : 204 }),
  );
  render(<Login onDone={vi.fn()} />);
  fireEvent.input(screen.getByLabelText('Correo'), { target: { value: 'a@b.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
  fireEvent.input(await screen.findByLabelText('Código'), { target: { value: '000000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(await screen.findByText('Código incorrecto o vencido. Revisa el correo o pide uno nuevo.')).toBeTruthy();
});

it('si el servidor no puede enviar el correo, lo dice sin culpar al correo', async () => {
  apiFetch.mockImplementation(async () => new Response(null, { status: 503 }));
  render(<Login onDone={vi.fn()} />);
  fireEvent.input(screen.getByLabelText('Correo'), { target: { value: 'a@b.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
  expect(await screen.findByText('No pudimos enviar el correo. Inténtalo en unos minutos.')).toBeTruthy();
});

it('initSession es idempotente y se reinicia con resetSession', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ tz: 'America/Monterrey' }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);

  await initSession();
  await initSession();

  expect(startAutoSync).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith('/api/me', { credentials: 'include' });
  expect(setUserTz).toHaveBeenCalledWith('America/Monterrey');
  expect(autoSyncHealthConnect).toHaveBeenCalledWith('America/Monterrey');

  resetSession();
  expect(stopAutoSync).toHaveBeenCalledTimes(1);

  await initSession();
  expect(startAutoSync).toHaveBeenCalledTimes(2);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('autenticar vía SPA en /login invoca initSession (auto-sync, /api/me -> tz y Health Connect)', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ tz: 'America/Mexico_City' }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  history.replaceState({}, '', '/login');

  render(<App />);
  fireEvent.input(await screen.findByLabelText('Correo'), { target: { value: 'swim@brazada.app' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
  fireEvent.input(await screen.findByLabelText('Código'), { target: { value: '654321' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

  await waitFor(() => expect(autoSyncHealthConnect).toHaveBeenCalledWith('America/Mexico_City'));
  expect(startAutoSync).toHaveBeenCalledTimes(1);
  expect(setUserTz).toHaveBeenCalledWith('America/Mexico_City');
  expect(location.pathname).toBe('/');
});

it('error de red al pedir código muestra aviso y libera el botón', async () => {
  apiFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  render(<Login onDone={vi.fn()} />);
  fireEvent.input(screen.getByLabelText('Correo'), { target: { value: 'a@b.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
  expect(await screen.findByText(/Sin conexión/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Enviar código' }) as HTMLButtonElement).disabled).toBe(false);
});

it('error de red al verificar código muestra aviso y libera el botón', async () => {
  apiFetch
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const onDone = vi.fn();
  render(<Login onDone={onDone} />);
  fireEvent.input(screen.getByLabelText('Correo'), { target: { value: 'a@b.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
  fireEvent.input(await screen.findByLabelText('Código'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(await screen.findByText(/Sin conexión/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Entrar' }) as HTMLButtonElement).disabled).toBe(false);
  expect(onDone).not.toHaveBeenCalled();
});
