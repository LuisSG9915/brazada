// @vitest-environment jsdom
import { render, screen } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { ScreenErrorBoundary } from '../../src/web/components/ScreenErrorBoundary';

function Boom(): never {
  throw new Error('boom error boundary test');
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('ScreenErrorBoundary muestra respaldo accesible y reporta el error', () => {
  const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);

  render(
    <ScreenErrorBoundary>
      <Boom />
    </ScreenErrorBoundary>,
  );

  expect(screen.getByRole('heading', { name: 'Algo salió mal' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Recargar' })).toBeTruthy();
  // `_top` recarga de verdad: el enrutador cambiaría la URL y este respaldo seguiría a la vista.
  for (const name of ['Volver a hoy', 'Contarnos qué pasó'])
    expect(screen.getByRole('link', { name }).getAttribute('target')).toBe('_top');
  expect(screen.getByRole('link', { name: 'Contarnos qué pasó' }).getAttribute('href')).toMatch(/^\/ayuda\?desde=%2F/);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
  expect(url).toBe('/api/client-errors');
  expect(JSON.parse(init.body).message).toBe('boom error boundary test');
});
