import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

let latest: any = null;
const apiJson = vi.fn(async (_p: string, init?: RequestInit) => {
  if (init?.method === 'POST') { const b = JSON.parse(String(init.body)); latest = { id: 'b', local_date: '2026-12-09', ...b, css_pace_100_s: (b.t400_s - b.t200_s) / 2 }; return latest; }
  return { latest };
});
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));
import { PruebaCSS } from '../../src/web/screens/PruebaCSS';

beforeEach(() => { latest = null; apiJson.mockClear(); });
const type = (label: RegExp, v: string) => fireEvent.input(screen.getByLabelText(label), { target: { value: v } });

it('calcula el ritmo en vivo, guarda en segundos y muestra las zonas', async () => {
  render(<PruebaCSS />);
  type(/400 m/, '6:40'); type(/200 m/, '3:10');
  expect(await screen.findByText('1:45', { selector: 'strong' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }));
  await waitFor(() => expect(screen.getByText(/Guardado/)).toBeTruthy());
  const post = apiJson.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'POST')!;
  expect(JSON.parse(String((post[1] as RequestInit).body))).toEqual({ t400_s: 400, t200_s: 190 });
  expect(screen.getByLabelText('Tu ritmo actual').textContent).toMatch(/1:45.*Aeróbico.*1:53/);
});

it('tiempos imposibles muestran el error y no guardan', async () => {
  render(<PruebaCSS />);
  type(/400 m/, '6:00'); type(/200 m/, '3:10');
  expect((await screen.findByRole('alert')).textContent).toMatch(/más del doble/);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }));
  expect(apiJson.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'POST')).toBe(false);
});

it('texto que no es tiempo pide el formato minutos:segundos', async () => {
  render(<PruebaCSS />);
  type(/400 m/, 'rápido'); type(/200 m/, '3:10');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/minutos:segundos/);
});
