import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const apiFetch = vi.fn(async () => new Response(null, { status: 204 }));
const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({
  apiFetch: (...a: any[]) => (apiFetch as any)(...a),
  apiJson: (...a: any[]) => (apiJson as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
const patchProfile = vi.fn();
vi.mock('../../src/web/db/preferences', async (orig) => {
  const m = await orig<any>();
  return {
    ...m,
    patchProfile: (...a: any[]) => {
      patchProfile(...a);
      return m.patchProfile(...a);
    },
  };
});

import { Perfil } from '../../src/web/screens/Perfil';
import { localDb } from '../../src/web/db/local';
import { getMovementProfile, cacheMovementProfile } from '../../src/web/db/preferences';
import { todayLocal } from '../../src/web/today';
import { addDays } from '../../src/shared/dates';
import { defaultTrainingProfile } from '../../src/shared/training-profile';

// Espera señales observables (fetch del entrenamiento y lectura de Dexie) antes de afirmar un negativo.
async function settle() {
  await waitFor(() => expect(apiJson).toHaveBeenCalledWith('/api/training-profile'));
  await localDb.table('workout').toArray();
  await new Promise((r) => setTimeout(r, 0));
}

const DISMISS = 'brazada.movement_profile_hint_dismissed';

async function workout(id: string, activity: string, daysAgo: number, deleted = false) {
  await localDb.table('workout').put({
    id,
    activity,
    local_date: addDays(todayLocal(), -daysAgo),
    deleted_at: deleted ? '2026-12-01T00:00:00Z' : null,
  });
}

beforeEach(async () => {
  apiJson.mockReset();
  patchProfile.mockClear();
  localStorage.clear();
  await localDb.table('workout').clear();
  await localDb.table('profile').clear();
  await localDb.table('profile').put({ id: 'profile', movement_profile: 'sedentario' });
  cacheMovementProfile('sedentario');
});

it('selector de perfil guarda con patchProfile y cachea', async () => {
  render(<Perfil seccion="entrenamiento" />);
  fireEvent.click(await screen.findByLabelText('Gimnasio'));
  await waitFor(() => expect(patchProfile).toHaveBeenCalledWith({ movement_profile: 'gym' }));
  await waitFor(() => expect(getMovementProfile()).toBe('gym'));
});

it('sedentario con 2 entrenos de fuerza en 14 días ve el aviso a Gimnasio', async () => {
  await workout('w1', 'fuerza', 1);
  await workout('w2', 'fuerza', 5);
  render(<Perfil seccion="entrenamiento" />);
  expect(await screen.findByText(/Últimamente entrenas más/)).toBeTruthy();
  expect(screen.getByText(/«Gimnasio»/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Sí, cambiar' }));
  await waitFor(() => expect(patchProfile).toHaveBeenCalledWith({ movement_profile: 'gym' }));
  await waitFor(() => expect(getMovementProfile()).toBe('gym'));
  await waitFor(() => expect(screen.queryByText(/Últimamente entrenas más/)).toBeNull());
});

it('entrenos borrados o fuera de la ventana no cuentan', async () => {
  await workout('w1', 'fuerza', 1, true);
  await workout('w2', 'fuerza', 14);
  render(<Perfil seccion="entrenamiento" />);
  await screen.findByLabelText('Gimnasio');
  await settle();
  expect(screen.queryByText(/Últimamente entrenas más/)).toBeNull();
});

it('"Ahora no" oculta el aviso y no reaparece al recargar', async () => {
  await workout('w1', 'fuerza', 1);
  await workout('w2', 'fuerza', 2);
  const a = render(<Perfil seccion="entrenamiento" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ahora no' }));
  expect(screen.queryByText(/Últimamente entrenas más/)).toBeNull();
  expect(localStorage.getItem(DISMISS)).toBe('gym');
  a.unmount();
  render(<Perfil seccion="entrenamiento" />);
  await screen.findByLabelText('Gimnasio');
  await settle();
  expect(screen.queryByText(/Últimamente entrenas más/)).toBeNull();
});

it('descarte de gym no oculta una sugerencia distinta (deporte)', async () => {
  localStorage.setItem(DISMISS, 'gym');
  await workout('w1', 'futbol', 1);
  await workout('w2', 'futbol', 2);
  render(<Perfil seccion="entrenamiento" />);
  expect(await screen.findByText(/«Deporte»/)).toBeTruthy();
});

it('perfil deporte nunca muestra aviso', async () => {
  await localDb.table('profile').put({ id: 'profile', movement_profile: 'deporte' });
  cacheMovementProfile('deporte');
  await workout('w1', 'fuerza', 1);
  await workout('w2', 'fuerza', 2);
  render(<Perfil seccion="entrenamiento" />);
  await screen.findByLabelText('Deporte');
  await settle();
  expect(screen.queryByText(/Últimamente entrenas más/)).toBeNull();
});

const radios = () => screen.getAllByRole('radio') as HTMLInputElement[];

it('sin perfil guardado y sin entrenamiento cargado: sin aviso ni radio marcado', async () => {
  await localDb.table('profile').put({ id: 'profile' });
  cacheMovementProfile(null);
  await workout('w1', 'fuerza', 1);
  await workout('w2', 'fuerza', 2);
  render(<Perfil seccion="entrenamiento" />);
  await screen.findByLabelText('Gimnasio');
  await settle();
  expect(screen.queryByText(/Últimamente entrenas más/)).toBeNull();
  expect(radios().some((r) => r.checked)).toBe(false);
});

it('sin perfil guardado, con entrenamiento cargado se infiere: Gimnasio marcado, sin aviso', async () => {
  await localDb.table('profile').put({ id: 'profile' });
  cacheMovementProfile(null);
  apiJson.mockImplementation(async (url: string) =>
    url === '/api/training-profile'
      ? { ...defaultTrainingProfile(), activities: ['gimnasio'], onboarding_state: 'done', updated_at: 'x' }
      : undefined,
  );
  await workout('w1', 'fuerza', 1);
  await workout('w2', 'fuerza', 2);
  render(<Perfil seccion="entrenamiento" />);
  await waitFor(() => expect((screen.getByRole('radio', { name: 'Gimnasio' }) as HTMLInputElement).checked).toBe(true));
  await settle();
  expect(screen.queryByText(/Últimamente entrenas más/)).toBeNull();
});

it('entrenos sin actividad no cuentan como deporte', async () => {
  await localDb.table('workout').bulkPut([
    { id: 'w1', activity: null, local_date: todayLocal() },
    { id: 'w2', local_date: todayLocal() },
    { id: 'w3', activity: '', local_date: todayLocal() },
  ]);
  render(<Perfil seccion="entrenamiento" />);
  await screen.findByLabelText('Gimnasio');
  await settle();
  expect(screen.queryByText(/Últimamente entrenas más/)).toBeNull();
});

it('sin perfil descargado no finge guardar: avisa y no cachea', async () => {
  await localDb.table('profile').clear();
  cacheMovementProfile(null);
  render(<Perfil seccion="entrenamiento" />);
  fireEvent.click(await screen.findByLabelText('Gimnasio'));
  expect(await screen.findByText('Conéctate a internet para guardar cómo te mueves.')).toBeTruthy();
  expect(getMovementProfile()).toBeNull();
  expect(radios().some((r) => r.checked)).toBe(false);
  // En cuanto el perfil llega, elegir de nuevo guarda y quita el aviso.
  await localDb.table('profile').put({ id: 'profile' });
  fireEvent.click(screen.getByLabelText('Gimnasio'));
  await waitFor(() => expect(getMovementProfile()).toBe('gym'));
  await waitFor(() => expect(screen.queryByText(/Conéctate a internet para guardar cómo/)).toBeNull());
});
