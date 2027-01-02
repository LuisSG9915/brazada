import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/preact';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/consent-gate', () => ({
  isMinorProfile: vi.fn(async () => false),
  needsConsent: vi.fn(async () => false),
}));

vi.mock('../../src/web/api', () => ({
  apiFetch: vi.fn(),
  apiJson: vi.fn(async () => {
    throw new Error('sin red');
  }),
}));

import { todayLocal } from '../../src/web/today';
import { localDb } from '../../src/web/db/local';
import { Medidas } from '../../src/web/screens/Medidas';

beforeEach(async () => {
  localStorage.clear();
  await localDb.table('body_metric').clear();
  await localDb.outbox.clear();
});

afterEach(cleanup);

const put = (id: string, local_date: string, extra: object) =>
  localDb
    .table('body_metric')
    .put({ id, local_date, source: 'manual', updated_at: `${local_date}T10:00:00Z`, ...extra });
const rows = async () => (await localDb.table('body_metric').toArray()).filter((r) => !r.deleted_at);
const add = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Agregar medidas|Corregir las de hoy/ }));
  return within(screen.getByRole('dialog'));
};
const type = (sheet: ReturnType<typeof within>, label: string, value: string) =>
  fireEvent.input(sheet.getByLabelText(label), { target: { value } });
const saveSheet = async (sheet: ReturnType<typeof within>) => {
  fireEvent.click(sheet.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
};

describe('Medidas', () => {
  it('primero muestra lo guardado; el formulario va en una hoja', async () => {
    await put('b0', '2026-11-01', { waist_cm: 90 });
    render(<Medidas />);
    expect(await screen.findByText('90')).toBeTruthy();
    expect(screen.queryByLabelText('Cintura (cm)')).toBeNull();
  });

  it('guarda solo las medidas escritas en un registro y muestra el cambio contra la anterior', async () => {
    await put('b0', '2026-11-01', { waist_cm: 90 });
    render(<Medidas />);
    const sheet = await add();
    type(sheet, 'Cintura (cm)', '88.5');
    type(sheet, 'Brazo (cm)', '31');
    await saveSheet(sheet);
    const added = (await rows()).filter((r) => r.id !== 'b0');
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ waist_cm: 88.5, arm_cm: 31, source: 'manual' });
    expect(added[0]).not.toHaveProperty('hip_cm');
    expect(await screen.findByText(/-1.5 cm desde la anterior/)).toBeTruthy();
    expect(screen.getByText('Guardado.')).toBeTruthy();
  });

  it('el mismo día corrige la medición en vez de crear otra', async () => {
    render(<Medidas />);
    let sheet = await add();
    type(sheet, 'Cintura (cm)', '88');
    await saveSheet(sheet);
    await screen.findByRole('button', { name: 'Corregir las de hoy' });
    sheet = await add();
    expect((sheet.getByLabelText('Cintura (cm)') as HTMLInputElement).value).toBe('88');
    type(sheet, 'Cintura (cm)', '87');
    await saveSheet(sheet);
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({ waist_cm: 87, local_date: todayLocal() });
  });

  it('corregir un día anterior conserva fecha y peso, y vaciar un campo lo quita', async () => {
    await put('b0', '2026-11-01', { waist_cm: 90, hip_cm: 100, weight_kg: 70 });
    render(<Medidas />);
    fireEvent.click(await screen.findByRole('button', { name: /1 nov/ }));
    const sheet = within(screen.getByRole('dialog'));
    type(sheet, 'Cintura (cm)', '89');
    type(sheet, 'Cadera (cm)', '');
    await saveSheet(sheet);
    expect(await rows()).toMatchObject([
      { id: 'b0', local_date: '2026-11-01', waist_cm: 89, hip_cm: null, weight_kg: 70 },
    ]);
    expect((await localDb.outbox.toArray()).at(-1)!.data).toMatchObject({ hip_cm: null, weight_kg: 70 });
  });

  it('borrar pide confirmación, limpia todo el día y no se lleva el peso', async () => {
    await put('b0', '2026-11-01', { waist_cm: 90, weight_kg: 70 });
    await put('b1', '2026-11-01', { waist_cm: 91 });
    render(<Medidas />);
    fireEvent.click(await screen.findByRole('button', { name: /1 nov/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }));
    expect(await rows()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Sí, borrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await rows()).toMatchObject([{ id: 'b0', waist_cm: null, weight_kg: 70 }]);
    expect(await screen.findByText('Aún no hay medidas.')).toBeTruthy();
  });

  it('el historial muestra 5 días y el resto al pedirlo', async () => {
    for (let i = 1; i <= 7; i++) await put(`b${i}`, `2026-11-0${i}`, { waist_cm: 80 + i });
    render(<Medidas />);
    const history = within(await screen.findByRole('region', { name: 'Historial' }));
    expect(history.getAllByRole('button', { name: /Cintura/ })).toHaveLength(5);
    fireEvent.click(history.getByRole('button', { name: 'Ver los 7 días' }));
    expect(history.getAllByRole('button', { name: /Cintura/ })).toHaveLength(7);
    expect(history.queryByRole('button', { name: 'Ver los 7 días' })).toBeNull();
  });

  it('en pulgadas no cambia lo que no se tocó', async () => {
    localStorage.setItem('brazada.units', 'imperial');
    await put('b0', '2026-11-01', { waist_cm: 88.5, hip_cm: 100 });
    render(<Medidas />);
    fireEvent.click(await screen.findByRole('button', { name: /1 nov/ }));
    const sheet = within(screen.getByRole('dialog'));
    type(sheet, 'Cadera (in)', '40');
    await saveSheet(sheet);
    expect((await rows())[0]).toMatchObject({ waist_cm: 88.5, hip_cm: 101.6 });
  });

  it('valida rangos y exige al menos una medida', async () => {
    render(<Medidas />);
    const sheet = await add();
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar' }));
    expect((await sheet.findByRole('alert')).textContent).toMatch(/al menos una/);
    type(sheet, 'Muslo (cm)', '5');
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(sheet.getByRole('alert').textContent).toMatch(/Muslo/));
    expect(await localDb.table('body_metric').count()).toBe(0);
  });

  it('en modo suave está oculta y no hay formulario', async () => {
    localStorage.setItem('brazada.gentle_mode', '1');
    render(<Medidas />);
    await screen.findByText(/oculta mientras uses el modo suave/);
    expect(screen.queryByRole('button', { name: /medidas/i })).toBeNull();
  });
});

describe('Medidas: pantalla abierta y texto libre', () => {
  it('pasada la medianoche no corrige las de ayer', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T20:00:00Z') });
    try {
      await put('a', '2027-01-01', { waist_cm: 88 });
      render(<Medidas />);
      await screen.findByRole('button', { name: 'Corregir las de hoy' });
      vi.setSystemTime(new Date('2027-01-02T08:00:00Z'));
      fireEvent.click(screen.getByRole('button', { name: 'Corregir las de hoy' }));
      const sheet = within(screen.getByRole('dialog'));
      expect((sheet.getByLabelText('Cintura (cm)') as HTMLInputElement).value).toBe('');
      fireEvent.click(sheet.getByRole('button', { name: 'Cerrar' }));
      document.dispatchEvent(new Event('visibilitychange'));
      expect(await screen.findByRole('button', { name: 'Agregar medidas' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['abc', '88..5'])('«%s» avisa y no borra lo guardado', async (bad) => {
    await put('a', todayLocal(), { waist_cm: 88, hip_cm: 100 });
    render(<Medidas />);
    await screen.findByRole('button', { name: 'Corregir las de hoy' });
    const sheet = await add();
    type(sheet, 'Cintura (cm)', bad);
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar' }));
    expect(await sheet.findByRole('alert')).toBeTruthy();
    expect((await rows())[0].waist_cm).toBe(88);
  });

  it('acepta coma decimal', async () => {
    render(<Medidas />);
    const sheet = await add();
    expect((sheet.getByLabelText('Cintura (cm)') as HTMLInputElement).type).toBe('text');
    type(sheet, 'Cintura (cm)', '88,5');
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar' }));
    await waitFor(async () => expect((await rows())[0]?.waist_cm).toBe(88.5));
  });
});
