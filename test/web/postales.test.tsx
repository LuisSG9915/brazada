import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { addDays } from '../../src/shared/dates';
import { parentRouteFor } from '../../src/web/back';
import { PostcardsAlbum, PostcardsCard } from '../../src/web/components/Postcards';
import { localDb } from '../../src/web/db/local';
import { DATA_PULLED_EVENT } from '../../src/web/sync-status';
import { todayLocal } from '../../src/web/today';

const workout = (id: string, local_date: string, extra = {}) =>
  localDb.table('workout').put({ id, local_date, kind: 'gym', duration_min: 30, updated_at: 'x', ...extra });
const meal = (id: string, local_date: string) =>
  localDb.table('meal').put({ id, local_date, slot: 'comida', eaten_at: `${local_date}T18:00:00Z`, updated_at: 'x' });
const none = { logged_days: 0, workouts: 0, swim_m: 0 };

beforeEach(async () => {
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});
afterEach(cleanup);

it('sin registros explica qué llegará', async () => {
  render(<PostcardsCard totals={none} />);
  expect(await screen.findByText(/Aquí llegan tus primeras veces/)).toBeTruthy();
});

it('no dice que no hay nada mientras los registros aún no bajan', async () => {
  render(<PostcardsCard totals={{ logged_days: 3, workouts: 1, swim_m: 0 }} />);
  await new Promise((r) => setTimeout(r, 30));
  expect(screen.queryByText(/Aquí llegan/)).toBeNull();
  await workout('w1', todayLocal());
  window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  expect(await screen.findByRole('button', { name: /Primer entreno/ })).toBeTruthy();
});

it('la más reciente en grande, tres más y «Ver las N» solo con más de cuatro; lo borrado no cuenta', async () => {
  for (let i = 0; i < 7; i++) await meal(`m${i}`, addDays('2026-12-01', i));
  await workout('w1', '2026-12-09');
  await workout('w0', '2026-11-01', { deleted_at: 'x' });
  render(<PostcardsCard totals={none} />);
  const card = within(await screen.findByRole('region', { name: 'Tus postales' }));
  expect(await card.findAllByRole('button', { name: /dic/ })).toHaveLength(4);
  expect(card.queryByRole('link')).toBeNull();
  cleanup();
  await workout('s1', '2026-12-10', { kind: 'swim', distance_m: 1200 });
  render(<PostcardsCard totals={none} />);
  expect((await screen.findByRole('link', { name: 'Ver las 5' })).getAttribute('href')).toBe('/progreso/postales');
});

it('al tocar una se ve la fecha, lo que pasó y el entreno', async () => {
  await workout('w1', '2026-12-09');
  render(<PostcardsCard totals={none} />);
  fireEvent.click(await screen.findByRole('button', { name: /Primer entreno/ }));
  const sheet = within(screen.getByRole('dialog'));
  expect(sheet.getByText('miércoles, 9 de diciembre de 2026')).toBeTruthy();
  expect(sheet.getByText('Ese día fue fuerza, 30 minutos.')).toBeTruthy();
  expect(sheet.getByRole('link', { name: 'Ver ese entreno' }).getAttribute('href')).toBe(
    '/entreno/editar/w1?desde=progreso',
  );
  expect(document.querySelector('[style]')).toBeNull();
});

it('el álbum agrupa por mes y el modo suave no trae días seguidos', async () => {
  for (let i = 0; i < 7; i++) await meal(`m${i}`, addDays('2026-11-28', i));
  render(<PostcardsAlbum />);
  expect(await screen.findByRole('heading', { name: 'Diciembre de 2026' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Noviembre de 2026' })).toBeTruthy();
  cleanup();
  localStorage.setItem('brazada.gentle_mode', '1');
  render(<PostcardsAlbum />);
  await screen.findByRole('button', { name: /Primera comida/ });
  expect(screen.queryByRole('button', { name: /Semana completa/ })).toBeNull();
});

it('atrás vuelve a las postales o a Progreso', () => {
  expect(parentRouteFor('/progreso/postales', '')).toBe('/progreso');
  expect(parentRouteFor('/entreno/editar/w1', '?desde=postales')).toBe('/progreso/postales');
  expect(parentRouteFor('/entreno/editar/w1', '?desde=progreso')).toBe('/progreso');
});
