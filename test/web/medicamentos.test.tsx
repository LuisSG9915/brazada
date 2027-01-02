import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/consent-gate', () => ({
  isMinorProfile: vi.fn(async () => false),
  needsConsent: vi.fn(async () => false),
}));

import { localDb } from '../../src/web/db/local';
import { isMinorProfile } from '../../src/web/consent-gate';
import { MedsTodayCard } from '../../src/web/components/MedsTodayCard';
import { Medicamentos } from '../../src/web/screens/Medicamentos';
import { medLogId } from '../../src/web/meds';

const D = '2026-12-18';
const at = '2026-12-18T00:00:00.000Z';

beforeEach(async () => {
  await localDb.table('medication').clear();
  await localDb.table('medication_log').clear();
  await localDb.outbox.clear();
  vi.mocked(isMinorProfile).mockResolvedValue(false);
});

describe('MedsTodayCard', () => {
  it('sin medicamentos activos no pinta nada', async () => {
    const { container } = render(<MedsTodayCard date={D} />);
    await new Promise((r) => setTimeout(r, 30));
    expect(container.innerHTML).toBe('');
  });

  it('un toque marca la toma con id determinista y otro la deshace', async () => {
    await localDb
      .table('medication')
      .put({ id: 'm1', name: 'Vitamina D', kind: 'suplemento', time_hhmm: '08:00', status: 'activo', updated_at: at });
    await localDb
      .table('medication')
      .put({ id: 'm2', name: 'Archivado', kind: 'medicamento', status: 'archivado', updated_at: at });
    render(<MedsTodayCard date={D} />);
    const box = (await screen.findByRole('checkbox')) as HTMLInputElement;
    expect(screen.queryByText('Archivado')).toBeNull();
    fireEvent.click(box);
    await waitFor(async () =>
      expect((await localDb.table('medication_log').get(medLogId('m1', D)))?.medication_id).toBe('m1'),
    );
    expect((await localDb.outbox.toArray()).some((o) => o.entity === 'medication_log' && o.op === 'upsert')).toBe(true);
    fireEvent.click(box);
    await waitFor(async () =>
      expect((await localDb.table('medication_log').get(medLogId('m1', D)))?.deleted_at).toBeTruthy(),
    );
  });

  it('no aparece para menores', async () => {
    vi.mocked(isMinorProfile).mockResolvedValue(true);
    await localDb
      .table('medication')
      .put({ id: 'm1', name: 'X', kind: 'suplemento', status: 'activo', updated_at: at });
    const { container } = render(<MedsTodayCard date={D} />);
    await new Promise((r) => setTimeout(r, 30));
    expect(container.innerHTML).toBe('');
  });
});

describe('Medicamentos', () => {
  it('agrega, archiva y elimina (borra también sus tomas)', async () => {
    render(<Medicamentos />);
    fireEvent.input(await screen.findByLabelText('Nombre'), { target: { value: 'Omega 3' } });
    fireEvent.input(screen.getByLabelText('Dosis (opcional)'), { target: { value: '1 cápsula' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suplemento' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await screen.findByText('Omega 3');
    const row = (await localDb.table('medication').toArray())[0]!;
    expect(row).toMatchObject({ name: 'Omega 3', dose: '1 cápsula', kind: 'suplemento', status: 'activo' });

    await localDb
      .table('medication_log')
      .put({ id: medLogId(row.id, D), medication_id: row.id, local_date: D, taken_at: at, updated_at: at });
    fireEvent.click(screen.getByRole('button', { name: 'Archivar' }));
    await waitFor(async () => expect((await localDb.table('medication').get(row.id))?.status).toBe('archivado'));
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar Omega 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
    await waitFor(async () => expect((await localDb.table('medication').get(row.id))?.deleted_at).toBeTruthy());
    expect((await localDb.table('medication_log').get(medLogId(row.id, D)))?.deleted_at).toBeTruthy();
  });

  it('con menor de edad solo muestra el aviso, sin formulario', async () => {
    vi.mocked(isMinorProfile).mockResolvedValue(true);
    render(<Medicamentos />);
    await screen.findByText(/mayores de 18/);
    expect(screen.queryByLabelText('Nombre')).toBeNull();
  });
});

it('eliminar un medicamento pide confirmación: borra también sus tomas', async () => {
  await localDb
    .table('medication')
    .put({ id: 'm9', name: 'Hierro', kind: 'suplemento', status: 'activo', updated_at: at });
  await localDb
    .table('medication_log')
    .put({ id: medLogId('m9', D), medication_id: 'm9', local_date: D, taken_at: at, updated_at: at });
  render(<Medicamentos />);
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar Hierro' }));
  expect(screen.getByText(/se borran también sus tomas/)).toBeTruthy();
  expect((await localDb.table('medication').get('m9'))?.deleted_at).toBeFalsy();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar Hierro' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
  await waitFor(async () => expect((await localDb.table('medication').get('m9'))?.deleted_at).toBeTruthy());
});
