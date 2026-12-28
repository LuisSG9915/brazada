import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/preact';

const startAuthentication = vi.fn();
vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => true,
  startAuthentication: (...a: any[]) => startAuthentication(...a),
  startRegistration: vi.fn(),
}));

import { Login } from '../../src/web/screens/Login';

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const fetchFn = vi.fn(async (url: string) =>
  url.endsWith('options') ? json({ challenge_id: 'c', options: {} }) : json({ userId: 'u' }),
);
beforeEach(() => {
  vi.stubGlobal('fetch', fetchFn);
  startAuthentication.mockReset();
  fetchFn.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('entra con passkey', async () => {
  startAuthentication.mockResolvedValue({ id: 'k' });
  const onDone = vi.fn();
  render(<Login onDone={onDone} />);
  fireEvent.click(screen.getByText('Entrar con passkey'));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
});

it('cancelar el diálogo no muestra error', async () => {
  startAuthentication.mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
  const onDone = vi.fn();
  render(<Login onDone={onDone} />);
  fireEvent.click(screen.getByText('Entrar con passkey'));
  await waitFor(() => expect((screen.getByText('Entrar con passkey') as HTMLButtonElement).disabled).toBe(false));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(onDone).not.toHaveBeenCalled();
});
