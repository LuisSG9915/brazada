// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('../../src/web/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
import { SessionsCard, deviceLabel } from '../../src/web/components/SessionsCard';

it('deviceLabel resume el user-agent', () => {
  expect(deviceLabel('Mozilla/5.0 (Linux; Android 14) AppleWebKit Chrome/120 Mobile Safari/537')).toBe(
    'Chrome en Android',
  );
  expect(deviceLabel(null)).toBe('Dispositivo desconocido');
});

it('lista sesiones, marca la actual y cierra otra', async () => {
  const sessions = [
    { id: 'h:a', user_agent: 'Chrome/1 Android', created_at: null, last_seen_at: null, current: true },
    { id: 'h:b', user_agent: 'Firefox/1 Windows', created_at: null, last_seen_at: null, current: false },
  ];
  apiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (path === '/api/sessions') return new Response(JSON.stringify({ sessions }), { status: 200 });
    if (init?.method === 'DELETE') {
      sessions.pop();
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  });
  render(<SessionsCard />);
  expect(await screen.findByText(/esta sesión/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull());
  expect(apiFetch).toHaveBeenCalledWith('/api/sessions/h%3Ab', { method: 'DELETE' });
});
