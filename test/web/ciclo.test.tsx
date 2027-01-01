import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const save = vi.fn(async (_t: string, _r: Record<string, unknown>) => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));

import { Ciclo } from '../../src/web/screens/Ciclo';
import { localDb } from '../../src/web/db/local';
import { todayLocal } from '../../src/web/today';
import { addDays, formatShortDateEs } from '../../src/shared/dates';

beforeEach(async () => {
  save.mockClear();
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('sin registros muestra el aviso vacío y el disclaimer', async () => {
  render(<Ciclo />);
  expect(await screen.findByText(/Aún no hay días de sangrado registrados/)).toBeTruthy();
  expect(screen.getByText(/No es un método anticonceptivo/)).toBeTruthy();
});

it('con dos periodos muestra promedio, próximo periodo y día del ciclo', async () => {
  await localDb.table('cycle_log').bulkPut([
    { id: 'c1', local_date: addDays(todayLocal(), -58), flow: 2, updated_at: '2026-11-01T00:00:00Z' },
    { id: 'c2', local_date: addDays(todayLocal(), -30), flow: 2, updated_at: '2026-11-01T00:00:00Z' },
    { id: 'c3', local_date: addDays(todayLocal(), -2), flow: 1, updated_at: '2026-11-01T00:00:00Z' },
  ]);
  render(<Ciclo />);
  const resumen = await screen.findByText(/promedio/);
  expect(resumen.textContent).toMatch(/promedio 28 días/);
  expect(resumen.textContent).toMatch(/próximo periodo estimado/);
  expect(screen.getByText(/No es un método anticonceptivo/)).toBeTruthy();
});

it('guardar un día envía flujo, síntomas y notas reutilizando el id del registro', async () => {
  const today = todayLocal();
  await localDb
    .table('cycle_log')
    .put({ id: 'c_exist', local_date: today, notes: 'previo', updated_at: '2026-12-01T00:00:00Z' });
  render(<Ciclo />);
  // Espera a que el registro cargue y el borrador del día se inicialice (nota previa visible).
  await waitFor(() => expect((screen.getByLabelText('Notas') as HTMLInputElement).value).toBe('previo'));
  fireEvent.click(screen.getByRole('button', { name: 'Normal' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cólicos' }));
  fireEvent.input(screen.getByLabelText('Notas'), { target: { value: 'día difícil' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar día' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'cycle_log',
      expect.objectContaining({
        id: 'c_exist',
        local_date: today,
        flow: 2,
        symptoms: '["colicos"]',
        notes: 'día difícil',
      }),
    ),
  );
});

it('un día nuevo se guarda con id propio y el sangrado se puede quitar', async () => {
  render(<Ciclo />);
  const today = todayLocal();
  // Nombre exacto: como regex, «1 ene» también coincide con «11 ene», «21 ene» y «31 ene».
  await screen.findByRole('button', { name: `${formatShortDateEs(today)}: sin registro` });
  fireEvent.click(screen.getByRole('button', { name: 'Mucho más' })); // flujo 4
  fireEvent.click(screen.getByRole('button', { name: 'Guardar día' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'cycle_log',
      expect.objectContaining({
        local_date: today,
        flow: 4,
        symptoms: null,
        notes: null,
      }),
    ),
  );
  const savedId = (save.mock.calls[0][1] as Record<string, unknown>).id;
  expect(typeof savedId).toBe('string');
  expect(savedId).not.toBe('');
});

it('el calendario navega de mes y marca los días con sangrado', async () => {
  const today = todayLocal();
  await localDb.table('cycle_log').put({ id: 'c1', local_date: today, flow: 3, updated_at: '2026-12-01T00:00:00Z' });
  const { container } = render(<Ciclo />);
  await screen.findByRole('button', { name: new RegExp(`${formatShortDateEs(today)}: sangrado`) });
  expect(container.querySelector('.ciclo-day.flow')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }));
  // El título cambia al mes anterior y hoy deja de estar en el mes mostrado.
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: new RegExp(`${formatShortDateEs(today)}: sangrado`) })).toBeNull(),
  );
});

it('con retraso dice la fecha esperada y no muestra fase ni un próximo periodo ya pasado', async () => {
  const today = todayLocal();
  await localDb.table('cycle_log').bulkPut([
    { id: 'c1', local_date: addDays(today, -60), flow: 2, updated_at: '2026-11-01T00:00:00Z' },
    { id: 'c2', local_date: addDays(today, -32), flow: 2, updated_at: '2026-11-01T00:00:00Z' },
  ]);
  render(<Ciclo />);
  const resumen = await screen.findByText(/promedio/);
  expect(resumen.textContent).toContain(`se esperaba el ${formatShortDateEs(addDays(today, -4))}`);
  expect(resumen.textContent).toMatch(/hace 4 días/);
  expect(resumen.textContent).not.toMatch(/próximo periodo estimado/);
  expect(screen.queryByText(/Fase/)).toBeNull();
});

it('más de 45 días sin inicio: sugiere revisar registros en vez de contar retraso', async () => {
  const today = todayLocal();
  await localDb.table('cycle_log').bulkPut([
    { id: 'c1', local_date: addDays(today, -100), flow: 2, updated_at: '2026-11-01T00:00:00Z' },
    { id: 'c2', local_date: addDays(today, -72), flow: 2, updated_at: '2026-11-01T00:00:00Z' },
  ]);
  render(<Ciclo />);
  expect(await screen.findByText(/Más de 45 días sin un inicio registrado/)).toBeTruthy();
  expect(screen.queryByText(/se esperaba/)).toBeNull();
});
