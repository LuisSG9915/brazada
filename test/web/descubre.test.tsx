import 'fake-indexeddb/auto';
import { it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { Descubre } from '../../src/web/screens/Descubre';
import { localDb } from '../../src/web/db/local';
import { PROGRESS_CACHE_KEY } from '../../src/web/tali';
import { addDays } from '../../src/shared/dates';
import { todayLocal } from '../../src/web/today';

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([localDb.meta.clear(), localDb.table('plan').clear()]);
});

it('lista las funciones extra como enlaces directos y oculta medidas en modo suave', async () => {
  const { unmount } = render(<Descubre />);
  expect(screen.getByRole('heading', { level: 1, name: 'Descubre' })).toBeTruthy();
  expect(screen.getByRole('link', { name: /Lo que vemos en tus datos/ }).getAttribute('href')).toBe('/hallazgos');
  expect(screen.getByRole('link', { name: /Recordatorios/ }).getAttribute('href')).toBe('/perfil#recordatorios');
  expect(screen.getByRole('link', { name: /Medidas del cuerpo/ })).toBeTruthy();
  unmount();
  localStorage.setItem('brazada.gentle_mode', '1');
  render(<Descubre />);
  expect(screen.queryByRole('link', { name: /Medidas del cuerpo/ })).toBeNull();
});

it('pone arriba lo que está en progreso: semana del plan y racha', async () => {
  const today = todayLocal();
  const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(today, i - 6), kcal: 0, protein_g: 0, meals: i >= 4 ? 1 : 0, workouts: 0 }));
  await localDb.meta.put({ key: PROGRESS_CACHE_KEY, value: { end: today, days, targets: null, weights: [], totals: { logged_days: 3, workouts: 0, swim_m: 0 } } });
  await localDb.table('plan').put({ id: 'p1', name: 'Base de otoño', goal: null, start_date: addDays(today, -8), weeks: 4, days_per_week: 3, status: 'activo' });
  render(<Descubre />);
  expect(await screen.findByText('Semana 2 de 4')).toBeTruthy();
  expect(await screen.findByText('3 días')).toBeTruthy();
  expect(screen.getByText('3 de 7 días con registro esta semana')).toBeTruthy();
});

it('sin plan no presenta "crear plan" como progreso; la travesía no repite la distancia', async () => {
  const today = todayLocal();
  const days = [{ date: today, kcal: 0, protein_g: 0, meals: 1, workouts: 1 }];
  await localDb.meta.put({ key: PROGRESS_CACHE_KEY, value: { end: today, days, targets: null, weights: [], totals: { logged_days: 1, workouts: 1, swim_m: 1500 } } });
  render(<Descubre />);
  expect(await screen.findByText(/Siguiente meta: 5 km\./)).toBeTruthy();
  expect(screen.queryByText(/5 kilómetros/)).toBeNull();
  expect(screen.queryByText(/Crea un plan/)).toBeNull();
  const progreso = screen.getByRole('heading', { name: 'En progreso' }).parentElement!;
  expect(progreso.querySelector('a[href="/plan"]')).toBeNull();
  expect(screen.getByRole('link', { name: /Plan de entrenamiento/ }).getAttribute('href')).toBe('/plan');
});
