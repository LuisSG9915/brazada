// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { LocationProvider } from 'preact-iso';

vi.mock('../../src/web/exercise-catalog', () => ({ refreshExerciseCatalog: vi.fn(async () => {}) }));
vi.mock('../../src/web/today', async (orig) => ({
  ...(await orig<typeof import('../../src/web/today')>()),
  todayLocal: () => '2026-12-26',
}));

import { localDb } from '../../src/web/db/local';
import { Musculatura } from '../../src/web/screens/Musculatura';

beforeEach(async () => {
  await Promise.all([
    localDb.table('workout').clear(),
    localDb.table('gym_set').clear(),
    localDb.table('swim_set').clear(),
    localDb.exercises.clear(),
  ]);
});

it('renderiza estado vacío sereno cuando no hay entrenos registrados', async () => {
  render(
    <LocationProvider>
      <Musculatura />
    </LocationProvider>,
  );
  expect(await screen.findByText(/Descansar también es parte del ritmo/)).toBeTruthy();
  expect(screen.getByText('Tu musculatura')).toBeTruthy();
  expect(screen.getByText('Flor de equilibrio')).toBeTruthy();
  expect(screen.getByRole('link', { name: /Ver ejercicios de/i }).getAttribute('href')).toBe(
    '/entreno/sugerido?ver=pesas&grupo=espalda',
  );
});

it('sincroniza periodo, stepper, vista Frente/Espalda, mapa SVG y filtro del inspector', async () => {
  await localDb.exercises.bulkPut([
    { id: 'ex_remo', name: 'Remo con mancuerna', muscle_groups: ['Espalda', 'Bíceps'] },
    { id: 'ex_sentadilla', name: 'Sentadilla goblet', muscle_groups: ['Cuádriceps', 'Glúteo'] },
  ]);
  await localDb.table('workout').bulkPut([
    { id: 'w1', local_date: '2026-12-26', kind: 'gym', duration_min: 35, title: 'Fuerza hoy' },
    { id: 'w2', local_date: '2026-12-18', kind: 'gym', duration_min: 40, title: 'Semana pasada' },
  ]);
  await localDb.table('gym_set').bulkPut([
    { id: 's1', workout_id: 'w1', ord: 0, exercise_id: 'ex_remo', reps: 10 },
    { id: 's2', workout_id: 'w1', ord: 1, exercise_id: 'ex_remo', reps: 10 },
    { id: 's3', workout_id: 'w2', ord: 0, exercise_id: 'ex_sentadilla', reps: 12 },
  ]);

  render(
    <LocationProvider>
      <Musculatura />
    </LocationProvider>,
  );
  await waitFor(() => expect(screen.getByText(/Remo con mancuerna/)).toBeTruthy());

  // Cambia vista a Frente y selecciona Pecho desde la lista
  fireEvent.click(screen.getByRole('button', { name: 'Frente' }));
  expect(screen.queryByRole('group', { name: 'Mapa muscular vista posterior' })).toBeNull();
  expect(screen.getByRole('group', { name: 'Mapa muscular vista frontal' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Pecho' }));
  expect(screen.getByRole('link', { name: 'Ver ejercicios de Pecho →' }).getAttribute('href')).toBe(
    '/entreno/sugerido?ver=pesas&grupo=pecho',
  );

  // Ir a semana pasada muestra Sentadilla goblet
  fireEvent.click(screen.getByRole('button', { name: 'Periodo anterior' }));
  await waitFor(() => expect(screen.getByText(/Semana pasada/)).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: 'Pierna' }));
  expect(screen.getByText(/Sentadilla goblet/)).toBeTruthy();

  // Cambiar a pestaña Mes
  fireEvent.click(screen.getByRole('tab', { name: 'Mes' }));
  await waitFor(() => expect(screen.getByText(/Este mes · Diciembre/)).toBeTruthy());
});
