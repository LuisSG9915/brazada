import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));
const careMock = vi.hoisted(() => ({ value: { holds: 'libre', hideActivation: false } }));
vi.mock('../../src/web/breath/use-care', () => ({ useBreathCare: () => careMock.value }));

import { addDays } from '../../src/shared/dates';
import { Respiracion } from '../../src/web/screens/Respiracion';
import { localDb } from '../../src/web/db/local';
import { setUserTz, todayLocal } from '../../src/web/today';

let n = 0;
const sesion = (pattern: string, logged_at: string, antes: number, despues: number | null, dias = 1) => ({
  id: `s${n++}`,
  kind: 'respiracion',
  pattern,
  minutes: 3,
  local_date: addDays(todayLocal(), -dias),
  logged_at,
  updated_at: logged_at,
  mood_before: antes,
  mood_after: despues,
  trigger_context: 'manual',
});
/** Una hora del mismo momento del día que ahora, para que la prueba valga a cualquier hora. */
const AHORA = () => new Date().toISOString();
const tabla = () => localDb.table('practice_log');
const sugerido = () => screen.getByRole('region', { name: 'Sugerido ahora' });
const guardar = async (pattern: string, cambios: number[]) =>
  tabla().bulkPut(cambios.map((c) => sesion(pattern, AHORA(), 2, 2 + c)));

beforeEach(async () => {
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  for (const t of ['profile', 'wellness', 'workout', 'practice_log', 'outbox'])
    await localDb
      .table(t)
      .clear()
      .catch(() => undefined);
});

it('muestra el ritmo aprendido y su motivo, y arranca con él en un toque', async () => {
  await guardar('coherente', [0, 0, 0]);
  await guardar('suave', [1, 1, 1, 1]);
  render(<Respiracion />);
  await waitFor(() =>
    expect(within(sugerido()).getByText(/sueles terminar mejor con Suave 4-6 \(4 sesiones\)\./)).toBeTruthy(),
  );
  fireEvent.click(within(sugerido()).getByRole('button', { name: 'Empezar ahora' }));
  expect(document.querySelector('.breath-phase')?.textContent).toBe('Prepárate');
});

it('el interruptor está encendido al inicio; al apagarlo vuelve la regla, se recuerda y no borra sesiones', async () => {
  await guardar('coherente', [0, 0, 0]);
  await guardar('suave', [1, 1, 1]);
  const r = render(<Respiracion />);
  await waitFor(() => expect(sugerido().textContent).toMatch(/sueles terminar mejor/));
  fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }));
  const toggle = screen.getByRole('switch', { name: 'Aprender de mis sesiones' }) as HTMLInputElement;
  expect(toggle.checked).toBe(true);
  fireEvent.click(toggle);
  await waitFor(() => expect(sugerido().textContent).not.toMatch(/sueles terminar mejor/));
  expect(await tabla().count()).toBe(6);
  await act(async () => {
    r.unmount();
  });
  render(<Respiracion />);
  await waitFor(() => expect(sugerido()).toBeTruthy());
  expect(sugerido().textContent).not.toMatch(/sueles terminar mejor/);
});

it('si el historial no se puede leer, queda la regla normal', async () => {
  await guardar('coherente', [0, 0, 0]);
  await guardar('suave', [1, 1, 1]);
  const real = localDb.table.bind(localDb);
  const spy = vi.spyOn(localDb, 'table').mockImplementation(((name: string) => {
    if (name !== 'practice_log') return real(name);
    const roto = { toArray: () => Promise.reject(new Error('dañada')) };
    return {
      where: () => ({ aboveOrEqual: () => roto }),
      orderBy: () => ({ reverse: () => ({ limit: () => roto }) }),
    };
  }) as unknown as typeof localDb.table);
  try {
    render(<Respiracion />);
    await waitFor(() => expect(sugerido()).toBeTruthy());
    expect(sugerido().textContent).not.toMatch(/sueles terminar mejor/);
  } finally {
    spy.mockRestore();
  }
});

it('la hora de cada sesión es la de la persona, no UTC', async () => {
  // 03:30 UTC son las 21:30 en Ciudad de México: noche. 15:00 UTC son las 9:00: día.
  setUserTz('America/Mexico_City');
  const ayer = addDays(todayLocal(), -1);
  const spy = vi.spyOn(Date, 'now').mockImplementation(() => Date.parse(`${ayer}T03:45:00.000Z`));
  try {
    const fila = (p: string, hora: string, c: number) => ({
      ...sesion(p, `${ayer}T${hora}:00.000Z`, 2, 2 + c),
      local_date: ayer,
    });
    await tabla().bulkPut([1, 2, 3].flatMap(() => [fila('478', '03:30', 0), fila('suave', '03:30', 1)]));
    await tabla().bulkPut([1, 2, 3].map(() => fila('caja', '15:00', 3)));
    render(<Respiracion />);
    await waitFor(() => expect(sugerido().textContent).toMatch(/Por la noche sueles terminar mejor con Suave 4-6/));
  } finally {
    spy.mockRestore();
  }
});

it('al guardar el ánimo final la sugerencia se actualiza sin salir de la pantalla', async () => {
  await guardar('coherente', [0, 0, 0]);
  await guardar('suave', [1, 1]);
  window.history.pushState({}, '', '/respiracion?p=suave&m=1');
  render(<Respiracion />);
  await waitFor(() => expect(sugerido()).toBeTruthy());
  expect(sugerido().textContent).not.toMatch(/sueles terminar mejor/);
  fireEvent.click(within(screen.getByRole('region', { name: 'Cómo llegas' })).getByRole('button', { name: 'Mal' }));
  // Reloj de la sesión adelantado: 3 s de cuenta y 40 s de práctica.
  const real = performance.now.bind(performance);
  let salto = 0;
  const reloj = vi.spyOn(performance, 'now').mockImplementation(() => real() + salto);
  const cuadros = () => act(() => new Promise<void>((r) => setTimeout(r, 80)));
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  salto = 3100;
  await cuadros();
  salto += 40_000;
  await cuadros();
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar controles' }));
  fireEvent.click(screen.getByRole('button', { name: 'Terminar' }));
  reloj.mockRestore();
  await screen.findByText('Guardada en tu teléfono.');
  fireEvent.click(screen.getByRole('button', { name: 'Muy bien' }));
  await waitFor(async () => expect((await tabla().toArray()).some((f) => f.mood_after === 5)).toBe(true));
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
  await waitFor(() => expect(sugerido().textContent).toMatch(/Suave 4-6 \(3 sesiones\)/));
});
