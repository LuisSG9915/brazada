import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';
import { todayLocal } from '../../src/web/today';

let latest: any = null;
let history: any[] = [];
const apiJson = vi.fn(async (_p: string, init?: RequestInit) => {
  if (init?.method === 'POST') {
    const b = JSON.parse(String(init.body));
    latest = { id: 'b', local_date: todayLocal(), ...b, css_pace_100_s: (b.t400_s - b.t200_s) / 2 };
    history = [latest, ...history];
    return latest;
  }
  return { latest, history };
});
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));
import { PruebaCSS } from '../../src/web/screens/PruebaCSS';
import { localDb } from '../../src/web/db/local';

beforeEach(async () => {
  await localDb.meta.clear();
  latest = null;
  history = [];
  apiJson.mockClear();
});
const type = (label: RegExp, v: string) => fireEvent.input(screen.getByLabelText(label), { target: { value: v } });

it('calcula el ritmo en vivo, guarda en segundos y muestra las zonas', async () => {
  render(<PruebaCSS />);
  type(/400 m/, '6:40');
  type(/200 m/, '3:10');
  expect(await screen.findByText('1:45', { selector: 'strong' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }));
  await waitFor(() => expect(screen.getByText(/Guardado/)).toBeTruthy());
  const post = apiJson.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'POST')!;
  expect(JSON.parse(String((post[1] as RequestInit).body))).toEqual({ t400_s: 400, t200_s: 190, date: todayLocal() });
  expect(screen.getByLabelText('Tu ritmo actual').textContent).toMatch(/1:45.*Aeróbico.*1:52/);
});

it('tiempos imposibles muestran el error y no guardan', async () => {
  render(<PruebaCSS />);
  type(/400 m/, '6:00');
  type(/200 m/, '3:10');
  expect((await screen.findByRole('alert')).textContent).toMatch(/más del doble/);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }));
  expect(apiJson.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'POST')).toBe(false);
});

it('texto que no es tiempo pide el formato minutos:segundos', async () => {
  render(<PruebaCSS />);
  type(/400 m/, 'rápido');
  type(/200 m/, '3:10');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/minutos:segundos/);
});

it('muestra evolución histórica con tendencia en s/100 m y aviso suave si pasaron >42 días', async () => {
  const today = todayLocal();
  const dOld = addDays(today, -90);
  const dLast = addDays(today, -50);
  latest = { id: 'c2', local_date: dLast, t400_s: 392, t200_s: 188, css_pace_100_s: 102 };
  history = [latest, { id: 'c1', local_date: dOld, t400_s: 404, t200_s: 192, css_pace_100_s: 106 }];
  render(<PruebaCSS />);
  expect(await screen.findByText(/Han pasado más de 6 semanas: buen momento para repetir tu prueba CSS/)).toBeTruthy();
  const evo = screen.getByLabelText('Evolución de tu ritmo');
  expect(evo.textContent).toMatch(/−4 s\/100 m/);
  expect(screen.getByRole('img', { name: /Evolución CSS: de 1:46 a 1:42 por 100 m/ })).toBeTruthy();
});

it('no muestra el aviso de 6 semanas cuando la última prueba es reciente', async () => {
  const dRecent = addDays(todayLocal(), -10);
  latest = { id: 'c1', local_date: dRecent, t400_s: 400, t200_s: 190, css_pace_100_s: 105 };
  history = [latest];
  render(<PruebaCSS />);
  expect(await screen.findByLabelText('Tu ritmo actual')).toBeTruthy();
  expect(screen.queryByText(/Han pasado más de 6 semanas/)).toBeNull();
});

it('sin conexión los tiempos se conservan, con su fecha, hasta que el servidor los guarda', async () => {
  const { unmount } = render(<PruebaCSS />);
  type(/400 m/, '6:40');
  type(/200 m/, '3:10');
  apiJson.mockRejectedValueOnce(new Error('sin red'));
  apiJson.mockRejectedValueOnce(new Error('sin red'));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/quedan en este teléfono/);
  unmount();
  await localDb.meta.put({ key: 'css_result_pending', value: { t400_s: 400, t200_s: 190, date: '2026-12-01' } });
  apiJson.mockReset();
  apiJson.mockImplementation(async (_p: string, init?: RequestInit) =>
    init?.method === 'POST'
      ? { id: 'b', local_date: '2026-12-01', t400_s: 400, t200_s: 190, css_pace_100_s: 105 }
      : { latest: null, history: [] },
  );
  render(<PruebaCSS />);
  await waitFor(() => expect((screen.getByLabelText(/400 m/) as HTMLInputElement).value).toBe('6:40'));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }));
  await screen.findByText(/Guardado/);
  const post = apiJson.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'POST')!;
  expect(JSON.parse(String((post[1] as RequestInit).body)).date).toBe('2026-12-01');
  expect(await localDb.meta.get('css_result_pending')).toBeUndefined();
});
