import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/preact';
import type { StatusReport } from '../../src/shared/status';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));
/** La bandeja de mensajes pide lo suyo aparte. */
const serve = (r: StatusReport) =>
  apiJson.mockImplementation(async (path: string) => (path === '/api/status' ? r : []));
import { Estado } from '../../src/web/screens/Estado';

const today = { day: '2026-12-28', cost_usd: 0.254, runs: 12 };
const base: StatusReport = {
  ai: { budget_usd: 1, paused: false, today, days: [today, { day: '2026-12-26', cost_usd: 0.1, runs: 5 }] },
  errors: { last_24h: 0, groups: [] },
  photos: { last: { at: new Date().toISOString(), total: 6, pending: 0 }, cleanup_paused: false },
};
beforeEach(() => {
  apiJson.mockReset();
});

it('muestra el gasto de hoy contra el tope y dice cuando no hay errores', async () => {
  serve(base);
  render(<Estado />);
  expect(await screen.findByText(/Hoy: 0\.25 de 1\.00 USD/)).toBeTruthy();
  expect(screen.getByText(/Sin errores en los últimos 30 días/)).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('un gasto muy chico no se muestra como cero', async () => {
  serve({ ...base, ai: { ...base.ai, days: [{ day: '2026-12-26', cost_usd: 0.004, runs: 1 }] } });
  render(<Estado />);
  expect(await screen.findByText('<0.01 USD · 1 uso')).toBeTruthy();
});

it('avisa cuando la IA está en pausa', async () => {
  serve({ ...base, ai: { ...base.ai, paused: true } });
  render(<Estado />);
  expect((await screen.findByRole('alert')).textContent).toMatch(/IA está en pausa.*Vuelve a las 6:00/);
});

it('lista cada error con cuántas veces pasó, dónde y de qué lado', async () => {
  const g = {
    message: 'x is undefined',
    route: '/progreso',
    n: 3,
    last_at: '2026-12-28T10:00:00Z',
    stack: 'en Progreso.tsx',
  };
  serve({
    ...base,
    errors: {
      last_24h: 4,
      groups: [
        { ...g, source: 'app' },
        { ...g, message: 'sin tabla', route: 'GET /api/me', n: 1, stack: null, source: 'servidor' },
      ],
    },
  });
  render(<Estado />);
  expect(await screen.findByText('x is undefined')).toBeTruthy();
  expect(screen.getByText(/App · \/progreso · 3 veces/)).toBeTruthy();
  expect(screen.getByText(/Servidor · GET \/api\/me · 1 vez/)).toBeTruthy();
  expect(screen.getByText('en Progreso.tsx')).toBeTruthy();
});

it('quien no es revisor lo ve explicado', async () => {
  apiJson.mockImplementation(async () => {
    throw Object.assign(new Error('x'), { status: 403 });
  });
  render(<Estado />);
  expect(await screen.findByText(/Solo los revisores/)).toBeTruthy();
});

it('avisa si las fotos no se han copiado o la copia dejó de correr', async () => {
  serve({ ...base, photos: { last: null, cleanup_paused: false } });
  const r = render(<Estado />);
  expect((await screen.findByRole('alert')).textContent).toMatch(/no tienen copia/);
  r.unmount();
  const at = new Date(Date.now() - 4 * 3_600_000).toISOString();
  serve({ ...base, photos: { last: { at, total: 6, pending: 2 }, cleanup_paused: true } });
  render(<Estado />);
  expect((await screen.findByRole('alert')).textContent).toMatch(/más de 3 horas/);
  expect(screen.getByText(/6 fotos · faltan 2/)).toBeTruthy();
  expect(screen.getByText(/limpieza de fotos sin registro está en pausa/)).toBeTruthy();
});
