import { it, expect, vi, afterEach } from 'vitest';
import { apiFetch, apiJson } from '../../src/web/api';

afterEach(() => vi.unstubAllGlobals());

it('apiFetch manda credenciales y redirige a /login en 401', async () => {
  const fetchMock = vi.fn(async () => new Response('{}', { status: 401 }));
  const assign = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('location', { pathname: '/', assign });
  await apiFetch('/api/me');
  expect((fetchMock.mock.calls[0] as any)[1].credentials).toBe('include');
  expect(assign).toHaveBeenCalledWith('/login');
});

it('apiJson lanza con status y body en error', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"error":"cuota_ia"}', { status: 429 })),
  );
  vi.stubGlobal('location', { pathname: '/', assign: vi.fn() });
  await expect(apiJson('/api/meals/parse', { method: 'POST', body: '{}' })).rejects.toMatchObject({
    status: 429,
    body: { error: 'cuota_ia' },
  });
});
