import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

let configured = false;
const apiJson = vi.fn(async (path: string, init?: RequestInit) => {
  if (init?.method === 'POST') {
    configured = true;
    return { token: 'bz_abc123' };
  }
  if (init?.method === 'DELETE') {
    configured = false;
    return { ok: true };
  }
  return { configured };
});
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));
import { IngestTokenCard } from '../../src/web/components/IngestTokenCard';

beforeEach(() => {
  configured = false;
  apiJson.mockClear();
});
afterEach(() => vi.restoreAllMocks());

it('genera el token, lo muestra una vez y permite revocarlo', async () => {
  render(<IngestTokenCard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Generar token' }));
  const input = (await screen.findByLabelText('Token de ingesta')) as HTMLInputElement;
  expect(input.value).toBe('bz_abc123');
  expect(screen.getByText(/no se vuelve a mostrar/)).toBeTruthy();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: 'Revocar' }));
  await waitFor(() => expect(screen.queryByLabelText('Token de ingesta')).toBeNull());
  expect(screen.getByRole('button', { name: 'Generar token' })).toBeTruthy();
});

it('rotar pide confirmación y si se cancela no llama a la API', async () => {
  configured = true;
  render(<IngestTokenCard />);
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(await screen.findByRole('button', { name: 'Generar token nuevo' }));
  expect(apiJson.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === 'POST')).toHaveLength(0);
});

it('403 al generar token pide confirmación de identidad', async () => {
  apiJson.mockImplementationOnce(async () => ({ configured: false }));
  apiJson.mockRejectedValueOnce(Object.assign(new Error('api 403'), { status: 403 }));
  render(<IngestTokenCard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Generar token' }));
  expect(await screen.findByRole('group', { name: 'Confirma que eres tú' })).toBeTruthy();
});
