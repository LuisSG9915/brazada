import 'fake-indexeddb/auto';
import { it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/preact';
import { VitalsStrip } from '../../src/web/components/VitalsStrip';
import { localDb } from '../../src/web/db/local';
import { medLogId, MEDS_EVENT } from '../../src/web/meds';
import { DAY_CHANGED_EVENT } from '../../src/web/components/QuickLog';
import { addDays } from '../../src/shared/dates';
import { todayLocal } from '../../src/web/today';
import { DATA_PULLED_EVENT } from '../../src/web/sync-status';

const today = todayLocal();
const yesterday = addDays(today, -1);
const wellness = (hr: number | null) => ({ hooper: null, sleep_h: null, resting_hr: hr });

beforeEach(async () => {
  await Promise.all(
    ['practice_log', 'medication', 'medication_log', 'cycle_log', 'profile'].map((t) => localDb.table(t).clear()),
  );
});

it('sin datos muestra sueño, FC y respiración vacíos y no muestra medicinas ni ciclo', async () => {
  render(<VitalsStrip date={today} night={null} wellness={null} />);
  expect(await screen.findByRole('link', { name: 'Sueño, sin datos de anoche, ver detalle' })).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Frecuencia cardiaca en reposo, sin datos, ver detalle' }).textContent,
  ).toContain('—');
  expect(screen.getByRole('link', { name: 'Respiración, 0 minutos hoy, empezar una sesión' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: /Medicinas/ })).toBeNull();
  expect(screen.queryByRole('link', { name: /Ciclo/ })).toBeNull();
});

it('con datos del reloj y una sesión de respiración de hoy', async () => {
  await localDb.table('practice_log').put({ id: 'p1', kind: 'respiracion', local_date: today, minutes: 2 });
  render(<VitalsStrip date={today} night={{ score: 90, segments: [] }} wellness={wellness(58)} />);
  expect(await screen.findByRole('link', { name: 'Respiración, 2 minutos hoy, empezar una sesión' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Sueño, puntuación 90, ver detalle' })).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Frecuencia cardiaca en reposo, 58 latidos por minuto, ver detalle' }),
  ).toBeTruthy();
});

it('medicinas: cuenta las tomas de hoy', async () => {
  await localDb.table('medication').put({ id: 'm1', name: 'Vitamina D', kind: 'suplemento', status: 'activo' });
  await localDb.table('medication_log').put({ id: medLogId('m1', today), medication_id: 'm1', local_date: today });
  render(<VitalsStrip date={today} night={null} wellness={null} />);
  expect(await screen.findByRole('link', { name: 'Medicinas, 1 de 1 tomadas hoy' })).toBeTruthy();
});

it('medicinas no aparece en un perfil de menor de edad', async () => {
  await localDb.table('medication').put({ id: 'm1', name: 'Vitamina D', kind: 'suplemento', status: 'activo' });
  await localDb.table('profile').put({ id: 'profile', birth_date: addDays(today, -365 * 10) });
  render(<VitalsStrip date={today} night={null} wellness={null} />);
  await screen.findByRole('link', { name: 'Respiración, 0 minutos hoy, empezar una sesión' });
  await new Promise((r) => setTimeout(r, 100));
  expect(screen.queryByRole('link', { name: /Medicinas/ })).toBeNull();
});

it('ciclo con registros pero sin estimación de día muestra registrar', async () => {
  await localDb.table('cycle_log').put({ id: 'c1', local_date: today, flow: null });
  render(<VitalsStrip date={today} night={null} wellness={null} />);
  const a = await screen.findByRole('link', { name: /^Ciclo/ });
  expect(a.getAttribute('href')).toBe('/ciclo');
  expect(a.textContent).not.toMatch(/null|NaN/);
});

it('con la fecha de ayer solo cuentan las sesiones de ayer', async () => {
  await localDb.table('practice_log').put({ id: 'p1', kind: 'respiracion', local_date: today, minutes: 5 });
  await localDb.table('practice_log').put({ id: 'p2', kind: 'respiracion', local_date: yesterday, minutes: 3 });
  render(<VitalsStrip date={yesterday} night={null} wellness={null} />);
  expect(await screen.findByRole('link', { name: 'Respiración, 3 minutos ese día, abrir' })).toBeTruthy();
});

it('el anillo de medicinas se actualiza al marcar una toma en la misma pantalla', async () => {
  await localDb.table('medication').put({ id: 'm1', name: 'Vitamina D', kind: 'suplemento', status: 'activo' });
  render(<VitalsStrip date={today} night={null} wellness={null} />);
  expect(await screen.findByRole('link', { name: 'Medicinas, 0 de 1 tomadas hoy' })).toBeTruthy();
  await localDb.table('medication_log').put({ id: medLogId('m1', today), medication_id: 'm1', local_date: today });
  window.dispatchEvent(new Event(MEDS_EVENT));
  await waitFor(() => expect(screen.getByRole('link', { name: 'Medicinas, 1 de 1 tomadas hoy' })).toBeTruthy());
});

it('recarga cuando el día cambia por una sincronización', async () => {
  render(<VitalsStrip date={today} night={null} wellness={null} />);
  await screen.findByRole('link', { name: 'Respiración, 0 minutos hoy, empezar una sesión' });
  await localDb.table('practice_log').put({ id: 'p9', kind: 'respiracion', local_date: today, minutes: 4 });
  window.dispatchEvent(new Event(DAY_CHANGED_EVENT));
  await waitFor(() =>
    expect(screen.getByRole('link', { name: 'Respiración, 4 minutos hoy, empezar una sesión' })).toBeTruthy(),
  );
});

it('en un día pasado el encabezado y los textos no dicen «hoy»', async () => {
  render(<VitalsStrip date={yesterday} night={null} wellness={null} />);
  expect(await screen.findByRole('heading', { name: 'Tu cuerpo ese día' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Respiración, 0 minutos ese día, abrir' })).toBeTruthy();
});

it('medicinas: relee cuando llegan datos de otro teléfono', async () => {
  await localDb.table('medication').put({ id: 'm1', name: 'Vitamina D', kind: 'suplemento', status: 'activo' });
  render(<VitalsStrip date={today} night={null} wellness={null} />);
  await screen.findByRole('link', { name: 'Medicinas, 0 de 1 tomadas hoy' });
  await localDb.table('medication_log').put({ id: medLogId('m1', today), medication_id: 'm1', local_date: today });
  window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  expect(await screen.findByRole('link', { name: 'Medicinas, 1 de 1 tomadas hoy' })).toBeTruthy();
});
