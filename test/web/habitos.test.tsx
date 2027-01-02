import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONSENT_VERSION } from '../../src/shared/consent';
import { addDays, formatShortDateEs } from '../../src/shared/dates';
import { habitLogId } from '../../src/shared/habits';
import { parentRouteFor } from '../../src/web/back';
import { HabitsCard } from '../../src/web/components/HabitsCard';
import { addHabit, loadHabits, logHabit, setHabitStatus, updateHabit } from '../../src/web/db/habits';
import { localDb } from '../../src/web/db/local';
import { Habitos } from '../../src/web/screens/Habitos';
import { DATA_PULLED_EVENT } from '../../src/web/sync-status';
import { todayLocal } from '../../src/web/today';

vi.mock('../../src/web/api', () => ({
  apiJson: vi.fn(async () => Promise.reject(new Error('sin red'))),
  apiFetch: vi.fn(),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

const T = todayLocal();
const AT = '2026-01-01T00:00:00.000Z';
const live = async () => (await localDb.table('habit_log').toArray()).filter((l) => !l.deleted_at);
const byName = async (name: string) => (await loadHabits()).find((h) => h.name === name)!;

beforeEach(async () => {
  localStorage.clear();
  history.replaceState(null, '', '/habitos');
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb
    .table('profile')
    .put({ id: 'profile', health_consent_at: AT, health_consent_version: CONSENT_VERSION, updated_at: AT });
});
afterEach(cleanup);

describe('sincronización', () => {
  const pulled = async () => {
    await localDb.table('habit').put({ id: 'h1', name: 'Leer', kind: 'check', source: 'manual', status: 'activo' });
    window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  };
  it('la pantalla muestra lo que llega del servidor', async () => {
    render(<Habitos />);
    await screen.findByText('Empieza con uno');
    await pulled();
    expect(await screen.findByRole('button', { name: 'Editar Leer' })).toBeTruthy();
  });
  it('la tarjeta de Hoy también', async () => {
    render(<HabitsCard date={T} />);
    await new Promise((r) => setTimeout(r, 30));
    await pulled();
    expect(await screen.findByLabelText('Leer')).toBeTruthy();
  });
});

it('en un máximo, sumar y restar deja el día sin registro; «Nada» se marca y desmarca', async () => {
  await addHabit({ name: 'Alcohol', kind: 'max', target: 0, unit: 'copas', source: 'manual' });
  render(<HabitsCard date={T} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Sumar 1 a Alcohol' }));
  await waitFor(async () => expect((await live())[0]?.value).toBe(1));
  fireEvent.click(screen.getByRole('button', { name: 'Restar 1 a Alcohol' }));
  await waitFor(async () => expect(await live()).toHaveLength(0));
  const none = await screen.findByRole('button', { name: 'Nada de Alcohol' });
  fireEvent.click(none);
  await waitFor(async () => expect((await live())[0]?.value).toBe(0));
  await waitFor(() => expect(none.getAttribute('aria-pressed')).toBe('true'));
  fireEvent.click(none);
  await waitFor(async () => expect(await live()).toHaveLength(0));
});

it('no quedan dos hábitos activos con el mismo nombre al reactivar ni al renombrar', async () => {
  await addHabit({ name: 'Leer', kind: 'check', source: 'manual' });
  const old = await byName('Leer');
  await setHabitStatus(old, 'archivado');
  await addHabit({ name: 'Leer', kind: 'check', source: 'manual' });
  await expect(setHabitStatus(old, 'activo')).rejects.toThrow('Ya tienes');
  await addHabit({ name: 'Meditar', kind: 'check', source: 'manual' });
  await expect(updateHabit(await byName('Meditar'), { name: 'leer', target: null })).rejects.toThrow('Ya tienes');
  await updateHabit(await byName('Leer'), { name: 'Leer', target: null });
});

it('se corrige un día pasado sin salir de Hábitos', async () => {
  await addHabit({ name: 'Leer', kind: 'check', source: 'manual' });
  const day = addDays(T, -3);
  render(<Habitos />);
  fireEvent.click(await screen.findByRole('button', { name: formatShortDateEs(day) }));
  fireEvent.click(screen.getByLabelText('Leer'));
  const h = await byName('Leer');
  await waitFor(async () => expect((await live())[0]?.id).toBe(habitLogId(h.id, day)));
  const marks = within(screen.getByRole('list', { name: 'Últimos 7 días de Leer' }));
  expect(await marks.findByLabelText(`${formatShortDateEs(day)}: cumplido`)).toBeTruthy();
});

it('un valor que llega después sustituye a lo tocado', async () => {
  await addHabit({ name: 'Agua', kind: 'min', target: 8, unit: 'vasos', source: 'manual' });
  render(<HabitsCard date={T} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Sumar 1 a Agua' }));
  await waitFor(async () => expect((await live())[0]?.value).toBe(1));
  await new Promise((r) => setTimeout(r, 30));
  await logHabit(await byName('Agua'), T, 5);
  await waitFor(() => expect((screen.getByLabelText('Agua, vasos') as HTMLInputElement).value).toBe('5'));
});

it('agregar desde la hoja la cierra; editar cambia el nombre y eliminar pide confirmación', async () => {
  render(<Habitos />);
  fireEvent.click(await screen.findByRole('button', { name: 'Crear el tuyo' }));
  fireEvent.input(screen.getByLabelText('Nombre'), { target: { value: 'Leer' } });
  fireEvent.click(screen.getByRole('button', { name: 'Agregar a mis hábitos' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Leer' }));
  fireEvent.input(screen.getByLabelText('Nombre'), { target: { value: 'Leer 10 min' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Leer 10 min' }));
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
  expect(await loadHabits()).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar con sus registros' }));
  await waitFor(async () => expect(await loadHabits()).toHaveLength(0));
});

it('atrás vuelve a Hoy en el mismo día si se entró desde ahí', () => {
  expect(parentRouteFor('/habitos', '')).toBe('/descubre');
  expect(parentRouteFor('/habitos', `?desde=hoy&date=${T}`)).toBe('/');
  expect(parentRouteFor('/habitos', '?desde=hoy&date=2026-12-01')).toBe('/?date=2026-12-01');
});

it('«Nada» marcado se distingue a la vista', async () => {
  await addHabit({ name: 'Alcohol', kind: 'max', target: 0, unit: 'copas', source: 'manual' });
  render(<HabitsCard date={T} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Nada de Alcohol' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Nada de Alcohol' }).classList).toContain('on'));
});

it('el error al reactivar un duplicado sale junto a «Archivados»', async () => {
  await addHabit({ name: 'Leer', kind: 'check', source: 'manual' });
  await setHabitStatus(await byName('Leer'), 'archivado');
  await addHabit({ name: 'Leer', kind: 'check', source: 'manual' });
  render(<Habitos />);
  fireEvent.click(await screen.findByRole('button', { name: 'Reactivar Leer' }));
  const section = within(screen.getByRole('region', { name: 'Archivados' }));
  expect((await section.findByRole('alert')).textContent).toMatch(/Ya tienes/);
});

it('«Anotar» enfoca el campo y lo escrito no se borra si llega una sincronización', async () => {
  await addHabit({ name: 'Caminar', kind: 'min', target: 7000, unit: 'pasos', source: 'steps' });
  render(<HabitsCard date={T} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Anotar Caminar' }));
  const field = () => screen.getByLabelText('Caminar, pasos') as HTMLInputElement;
  expect(document.activeElement).toBe(field());
  fireEvent.input(field(), { target: { value: '8000' } });
  await addHabit({ name: 'Leer', kind: 'check', source: 'manual' });
  window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  await screen.findByLabelText('Leer');
  expect(field().value).toBe('8000');
  fireEvent.change(field());
  await waitFor(async () => expect((await live())[0]?.value).toBe(8000));
});

it('la hoja pregunta cómo lo mides y no cambia las mayúsculas de la unidad', async () => {
  render(<Habitos />);
  fireEvent.click(await screen.findByRole('button', { name: 'Crear el tuyo' }));
  fireEvent.input(screen.getByLabelText('Nombre'), { target: { value: 'Agua' } });
  expect(screen.getByText('Cómo lo mides')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Al menos' }));
  fireEvent.input(screen.getByLabelText('Cantidad'), { target: { value: '2' } });
  fireEvent.input(screen.getByLabelText('Unidad'), { target: { value: 'L' } });
  expect(screen.getByText(/Lo verás así/).textContent).toBe('Lo verás así: Agua, al menos 2 L al día.');
});
