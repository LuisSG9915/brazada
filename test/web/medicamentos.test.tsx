import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/preact';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/consent-gate', () => ({
  isMinorProfile: vi.fn(async () => false),
  needsConsent: vi.fn(async () => false),
}));

import { localDb } from '../../src/web/db/local';
import { isMinorProfile } from '../../src/web/consent-gate';
import { MedsTodayCard } from '../../src/web/components/MedsTodayCard';
import { Medicamentos } from '../../src/web/screens/Medicamentos';
import { medLogId, MEDS_EVENT } from '../../src/web/meds';
import { DATA_PULLED_EVENT } from '../../src/web/sync-status';
import { todayLocal } from '../../src/web/today';
import { addDays } from '../../src/shared/dates';

const D = '2026-12-18';
const at = '2026-12-18T00:00:00.000Z';

afterEach(cleanup);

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

const med = (id: string, name: string, extra: object = {}) =>
  localDb.table('medication').put({ id, name, kind: 'suplemento', status: 'activo', updated_at: at, ...extra });
const sheet = () => within(screen.getByRole('dialog'));
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
const edit = async (name: string) => {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^Editar ${name}`) }));
  return sheet();
};

describe('Medicamentos', () => {
  it('primero muestra lo que tienes; el alta va en una hoja', async () => {
    render(<Medicamentos />);
    await screen.findByText('Aún no agregas ninguno.');
    expect(screen.queryByLabelText('Nombre')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    const s = sheet();
    fireEvent.click(s.getByRole('button', { name: 'Guardar' }));
    expect((await s.findByRole('alert')).textContent).toMatch(/nombre/);
    fireEvent.input(s.getByLabelText('Nombre'), { target: { value: 'Omega 3' } });
    fireEvent.input(s.getByLabelText('Dosis (opcional)'), { target: { value: '1 cápsula' } });
    fireEvent.click(s.getByRole('button', { name: 'Suplemento' }));
    fireEvent.click(s.getByRole('button', { name: 'Guardar' }));
    await closed();
    await screen.findByText('Omega 3');
    expect((await localDb.table('medication').toArray())[0]).toMatchObject({
      name: 'Omega 3',
      dose: '1 cápsula',
      kind: 'suplemento',
      status: 'activo',
    });
  });

  it('se marca la toma de hoy desde la lista y se puede deshacer', async () => {
    await med('m1', 'Hierro');
    render(<Medicamentos />);
    const box = (await screen.findByRole('checkbox', { name: 'Tomado hoy: Hierro' })) as HTMLInputElement;
    const log = () => localDb.table('medication_log').get(medLogId('m1', todayLocal()));
    fireEvent.click(box);
    await waitFor(async () => expect((await log())?.medication_id).toBe('m1'));
    fireEvent.click(box);
    await waitFor(async () => expect((await log())?.deleted_at).toBeTruthy());
  });

  it('al volver otro día, la toma de ayer no sale marcada ni se escribe sobre ella', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-18T18:00:00Z') });
    try {
      await med('m1', 'Hierro');
      render(<Medicamentos />);
      const box = () => screen.getByRole('checkbox', { name: 'Tomado hoy: Hierro' }) as HTMLInputElement;
      fireEvent.click(await screen.findByRole('checkbox', { name: 'Tomado hoy: Hierro' }));
      await waitFor(() => expect(box().checked).toBe(true));
      vi.setSystemTime(new Date('2026-12-19T18:00:00Z'));
      // Sin aviso de que volvió: el toque solo recarga.
      fireEvent.click(box());
      await waitFor(() => expect(box().checked).toBe(false));
      expect(await localDb.table('medication_log').toArray()).toMatchObject([{ local_date: '2026-12-18' }]);
      expect((await localDb.table('medication_log').toArray())[0].deleted_at).toBeFalsy();
      fireEvent.click(box());
      await waitFor(() => expect(box().checked).toBe(true));
      vi.setSystemTime(new Date('2026-12-20T18:00:00Z'));
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => expect(box().checked).toBe(false));
    } finally {
      vi.useRealTimers();
    }
  });

  it('tocar el nombre marca la toma; editar es un botón aparte', async () => {
    await med('m1', 'Hierro');
    render(<Medicamentos />);
    fireEvent.click(await screen.findByText('Hierro'));
    await waitFor(async () => expect(await localDb.table('medication_log').count()).toBe(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /^Editar Hierro/ }).textContent).toBe('Editar');
  });

  it('guardar dos veces seguidas no duplica', async () => {
    render(<Medicamentos />);
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar' }));
    const s = sheet();
    fireEvent.input(s.getByLabelText('Nombre'), { target: { value: 'Omega 3' } });
    const guardar = s.getByRole('button', { name: 'Guardar' });
    fireEvent.click(guardar);
    fireEvent.click(guardar);
    await closed();
    await new Promise((r) => setTimeout(r, 30));
    expect(await localDb.table('medication').count()).toBe(1);
  });

  it('se corrige sin crear otro', async () => {
    await med('m1', 'Hierro', { time_hhmm: '08:00' });
    render(<Medicamentos />);
    const s = await edit('Hierro');
    expect((s.getByLabelText('Nombre') as HTMLInputElement).value).toBe('Hierro');
    fireEvent.input(s.getByLabelText('Dosis (opcional)'), { target: { value: '2 tabletas' } });
    fireEvent.input(s.getByLabelText('Hora (opcional)'), { target: { value: '' } });
    fireEvent.click(s.getByRole('button', { name: 'Guardar' }));
    await closed();
    const all = await localDb.table('medication').toArray();
    expect(all).toMatchObject([{ id: 'm1', dose: '2 tabletas', time_hhmm: null, status: 'activo' }]);
  });

  it('se archiva y se reactiva desde la hoja', async () => {
    await med('m1', 'Hierro');
    render(<Medicamentos />);
    fireEvent.click((await edit('Hierro')).getByRole('button', { name: 'Archivar' }));
    await closed();
    expect((await localDb.table('medication').get('m1'))?.status).toBe('archivado');
    expect(screen.queryByRole('checkbox', { name: /Hierro/ })).toBeNull();
    fireEvent.click((await edit('Hierro')).getByRole('button', { name: 'Reactivar' }));
    await closed();
    expect((await localDb.table('medication').get('m1'))?.status).toBe('activo');
  });

  it('eliminar pide confirmación y borra también sus tomas', async () => {
    await med('m9', 'Hierro');
    await localDb
      .table('medication_log')
      .put({ id: medLogId('m9', D), medication_id: 'm9', local_date: D, taken_at: at, updated_at: at });
    render(<Medicamentos />);
    const s = await edit('Hierro');
    fireEvent.click(s.getByRole('button', { name: 'Eliminar' }));
    expect(s.getByText(/se borran también sus tomas/)).toBeTruthy();
    fireEvent.click(s.getByRole('button', { name: 'Cancelar' }));
    expect((await localDb.table('medication').get('m9'))?.deleted_at).toBeFalsy();
    fireEvent.click(s.getByRole('button', { name: 'Eliminar' }));
    fireEvent.click(s.getByRole('button', { name: 'Sí, eliminar' }));
    await closed();
    expect((await localDb.table('medication').get('m9'))?.deleted_at).toBeTruthy();
    expect((await localDb.table('medication_log').get(medLogId('m9', D)))?.deleted_at).toBeTruthy();
  });

  it('con menor de edad solo muestra el aviso, sin alta', async () => {
    vi.mocked(isMinorProfile).mockResolvedValue(true);
    render(<Medicamentos />);
    await screen.findByText(/mayores de 18/);
    expect(screen.queryByRole('button', { name: 'Agregar' })).toBeNull();
  });
});

it('«Volver» regresa a Hoy cuando se llegó desde ahí', () => {
  history.replaceState(null, '', '/medicamentos?desde=hoy');
  try {
    render(<Medicamentos />);
    expect(screen.getByRole('link', { name: 'Volver' }).getAttribute('href')).toBe('/');
  } finally {
    history.replaceState(null, '', '/');
  }
});

describe('MedsTodayCard al día', () => {
  it.each([DATA_PULLED_EVENT, MEDS_EVENT])('relee con %s', async (event) => {
    await localDb.table('medication').put({ id: 'm1', name: 'Hierro', kind: 'suplemento', status: 'activo' });
    render(<MedsTodayCard date={D} />);
    const box = (await screen.findByRole('checkbox')) as HTMLInputElement;
    await localDb.table('medication_log').put({ id: medLogId('m1', D), medication_id: 'm1', local_date: D });
    window.dispatchEvent(new Event(event));
    await waitFor(() => expect(box.checked).toBe(true));
  });
});

describe('Medicamentos: otro día y dos tomas', () => {
  const put = (id: string, time_hhmm: string) =>
    localDb
      .table('medication')
      .put({ id, name: 'Metformina', dose: '500 mg', time_hhmm, kind: 'medicamento', status: 'activo' });

  it('cada toma se distingue por su dosis y hora', async () => {
    await put('a', '08:00');
    await put('b', '20:00');
    render(<Medicamentos />);
    expect(await screen.findByRole('checkbox', { name: 'Tomado hoy: Metformina, 500 mg, 08:00' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar Metformina, 500 mg, 20:00' })).toBeTruthy();
  });

  it('llegando desde un día pasado, marca ese día y no hoy', async () => {
    const past = addDays(todayLocal(), -1);
    await put('a', '08:00');
    history.replaceState(null, '', `/medicamentos?desde=hoy&date=${past}`);
    try {
      render(<Medicamentos />);
      fireEvent.click(await screen.findByRole('checkbox', { name: /^Tomado el .*: Metformina/ }));
      await waitFor(async () =>
        expect((await localDb.table('medication_log').get(medLogId('a', past)))?.local_date).toBe(past),
      );
      expect(await localDb.table('medication_log').get(medLogId('a', todayLocal()))).toBeUndefined();
      expect(screen.getByText(/Marca lo que tomaste el /)).toBeTruthy();
    } finally {
      history.replaceState(null, '', '/');
    }
  });

  it('en un día pasado la tarjeta de Hoy lo dice', async () => {
    await put('a', '08:00');
    render(<MedsTodayCard date={addDays(todayLocal(), -1)} />);
    expect((await screen.findByRole('heading')).textContent).toMatch(/^Medicamentos del /);
  });
});
