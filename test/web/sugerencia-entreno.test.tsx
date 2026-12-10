import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { localDb } from '../../src/web/db/local';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { SugerenciaEntreno } from '../../src/web/screens/SugerenciaEntreno';
import { NuevoEntreno } from '../../src/web/screens/NuevoEntreno';
import { todayLocal } from '../../src/web/today';

const swimResponse = {
  id: 'sug_1',
  for_date: '2026-12-10',
  accepted: null,
  source: 'ai',
  pool_length_m: 25,
  has_checkin: true,
  readiness: {
    sleep_h: 7.4,
    hooper: 11,
    acwr: 1.05,
    acute_7d: 800,
    chronic_28d: 760,
    pain: [{ region: 'hombro_der', level: 3 }],
    high_rpe_streak: 0,
    gym_upper_push_yesterday: false,
    last_workout: null,
    median_swim_m: 1500,
    has_gym_history: true,
  },
  constraints: {
    codes: ['sin_paletas'],
    labels_es: ['Hombro sensible: sin paletas, volumen −10 %'],
    volume_factor: 0.9,
    rpe_max: 9,
  },
  workout: {
    kind: 'swim',
    template_id: 'swim_aer_01',
    title: 'Aeróbico en series de 100 m',
    focus: 'aerobico',
    estimated_duration_min: 38,
    target_rpe: 5,
    total_distance_m: 1500,
    rationale_es: 'Hombro derecho en 3/10: sin paletas, volumen −10 %.',
    swim_blocks: [
      { block: 'calentamiento', reps: 3, distance_m: 100, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      { block: 'principal', reps: 10, distance_m: 100, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      { block: 'afloje', reps: 2, distance_m: 100, stroke: 'dorso', rest_s: 15, send_off_s: null, equipment: [] },
    ],
  },
};

const gymResponse = {
  ...swimResponse,
  id: 'sug_2',
  workout: {
    kind: 'gym',
    template_id: 'gym_casa_fuerza_core',
    title: 'Fuerza y core en casa',
    focus: 'casa',
    estimated_duration_min: 30,
    target_rpe: 5,
    rationale_es: 'Sesión sin equipo en casa.',
    gym_exercises: [
      { exercise_id: 'ex_plancha', name: 'Plancha', images: ['/ex/Plank/0.jpg', '/ex/Plank/1.jpg'], sets: 3, reps: 40, rir: 2, rest_s: 45 },
      { exercise_id: 'fx_Dead_Bug', name: 'Dead bug', images: ['/ex/Dead_Bug/0.jpg', '/ex/Dead_Bug/1.jpg'], sets: 3, reps: 12, rir: 3, rest_s: 45 },
      { exercise_id: 'ex_bird_dog', name: 'Bird dog', images: [], sets: 3, reps: 12, rir: 3, rest_s: 45 },
    ],
  },
};

beforeEach(async () => {
  apiJson.mockReset();
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  window.history.replaceState(null, '', '/entreno/sugerido');
});

it('auto-genera sugerencia cuando GET devuelve null y muestra estado y bloques de nado', async () => {
  apiJson
    .mockResolvedValueOnce({
      date: '2026-12-10',
      pool_length_m: 25,
      has_checkin: true,
      readiness: swimResponse.readiness,
      constraints: swimResponse.constraints,
      suggestion: null,
    })
    .mockResolvedValueOnce(swimResponse);

  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Aeróbico en series de 100 m')).toBeTruthy();
  expect(screen.getByText(/Hombro sensible: sin paletas/)).toBeTruthy();
  expect(screen.getByText('10×100 m')).toBeTruthy();
  expect(apiJson).toHaveBeenCalledWith('/api/suggestions/workout', expect.objectContaining({ method: 'POST' }));
});

it('permite cambiar a Ejercicios en Casa y regenerar mostrando imágenes del ejercicio', async () => {
  apiJson
    .mockResolvedValueOnce({
      date: '2026-12-10',
      pool_length_m: 25,
      has_checkin: true,
      readiness: swimResponse.readiness,
      constraints: swimResponse.constraints,
      suggestion: swimResponse,
    })
    .mockResolvedValueOnce(gymResponse);

  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Aeróbico en series de 100 m')).toBeTruthy();

  fireEvent.click(screen.getByRole('radio', { name: 'Ejercicios' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Casa' }));
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar sugerencia' }));

  expect(await screen.findByText('Fuerza y core en casa')).toBeTruthy();
  expect(screen.getByText('Plancha')).toBeTruthy();
  expect(screen.getAllByAltText(/Plancha:/)[0].getAttribute('src')).toBe('/ex/Plank/0.jpg');
});

it('Usar este entreno guarda el borrador y NuevoEntreno ?draft=1 lo pre-llena ajustando largos a alberca de 50 m', async () => {
  apiJson.mockResolvedValue({
    date: '2026-12-10',
    pool_length_m: 50,
    has_checkin: true,
    readiness: swimResponse.readiness,
    constraints: swimResponse.constraints,
    suggestion: { ...swimResponse, id: 'sug_50', accepted: null, created_at: '2026-12-10T10:00:00Z' },
  });

  const onUseDraft = vi.fn();
  render(<SugerenciaEntreno onUseDraft={onUseDraft} />);
  expect(await screen.findByText('Aeróbico en series de 100 m')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /Usar este entreno/ }));
  await waitFor(() => expect(onUseDraft).toHaveBeenCalledWith('/entreno/nuevo?draft=1'));
  expect(apiJson).toHaveBeenCalledWith('/api/suggestions/sug_50', {
    method: 'PATCH',
    body: JSON.stringify({ accepted: 1 }),
  });

  // Simular navegación a /entreno/nuevo?draft=1 con alberca de 50 m
  await localDb.table('profile').put({ id: 'profile', pool_length_m: 50 });
  window.history.replaceState(null, '', '/entreno/nuevo?draft=1');
  render(<NuevoEntreno />);

  expect(await screen.findByText(/Cargado desde tu sugerencia/)).toBeTruthy();
  // 100 m en alberca de 50 m = 2 largos por repetición
  expect((screen.getByLabelText('Repeticiones, serie 2') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText('Largos por repetición, serie 2') as HTMLInputElement).value).toBe('2');
  expect((screen.getByLabelText('Notas') as HTMLTextAreaElement).value).toBe('Aeróbico en series de 100 m');
});

it('sin conexión genera sugerencia determinística local con datos de IndexedDB', async () => {
  apiJson.mockRejectedValue(new TypeError('offline'));
  const d = todayLocal();
  await localDb.table('wellness').put({
    id: d,
    local_date: d,
    sleep_h: 5.2,
    hooper: 21,
  });

  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/Sin conexión: usando cálculo local/)).toBeTruthy();
  expect(screen.getAllByText(/Solo técnica o recuperación/).length).toBeGreaterThanOrEqual(1);
});

const cfgGet = (workout: unknown, plan: unknown = { activity: 'natacion', minutes: 60, coach: false }) => ({
  date: '2026-12-10',
  pool_length_m: 25,
  has_checkin: true,
  readiness: swimResponse.readiness,
  constraints: swimResponse.constraints,
  training_configured: true,
  today_plan: plan,
  suggestion: { ...swimResponse, id: 'sug_cfg', workout, created_at: '2026-12-10T10:00:00Z' },
});

const cachedProfile = (activities: string[]) =>
  localStorage.setItem('brazada.training_profile', JSON.stringify({
    activities, equipment: { natacion: [], gimnasio: [], casa: [] }, week: [], onboarding_state: 'done', updated_at: 'x',
  }));

it('con training_configured oculta los chips de equipo y lugar y ofrece solo las actividades del perfil', async () => {
  cachedProfile(['natacion', 'caminata']);
  apiJson.mockResolvedValueOnce(cfgGet(swimResponse.workout));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Aeróbico en series de 100 m')).toBeTruthy();
  expect(screen.queryByText('Equipo disponible')).toBeNull();
  expect(screen.queryByRole('radio', { name: 'Ejercicios' })).toBeNull();
  expect(screen.getByRole('radio', { name: 'Natación' })).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'Caminata' })).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'Descanso' })).toBeTruthy();
  expect(screen.queryByRole('radio', { name: 'Gimnasio' })).toBeNull();
  expect((screen.getByRole('radio', { name: '60 min' }) as HTMLInputElement).checked).toBe(true);
  expect(screen.getByRole('radio', { name: '120 min' })).toBeTruthy();
});

it('kind walk muestra "40 min · ≈3.3 km · paso ligero"', async () => {
  apiJson.mockResolvedValueOnce(cfgGet({
    kind: 'walk', template_id: 'walk', title: 'Caminata', focus: 'x', estimated_duration_min: 40, target_rpe: 3,
    rationale_es: 'ok', walk: { minutes: 40, distance_km: 3.3, pace: 'ligero' }, activity: 'caminata',
  }, { activity: 'caminata', minutes: 40, coach: false }));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('40 min · ≈3.3 km · paso ligero')).toBeTruthy();
});

it('kind coach muestra el enfoque y un botón "Registrar entreno" a /entreno/nuevo', async () => {
  apiJson.mockResolvedValueOnce(cfgGet({
    kind: 'coach', template_id: 'coach', title: 'Día con entrenador', focus: 'x', estimated_duration_min: 60, target_rpe: 5,
    rationale_es: 'ok', coach: { activity: 'natacion', focus_es: 'Técnica de crol' }, activity: 'natacion',
  }, { activity: 'natacion', minutes: 60, coach: true }));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Técnica de crol')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Registrar entreno' }).getAttribute('href')).toBe('/entreno/nuevo');
  expect(screen.queryByText('Enfoque en alberca')).toBeNull();
});

it('ejercicio con weight_kg y progression_note muestra "10 kg" y la nota', async () => {
  apiJson.mockResolvedValueOnce(cfgGet({
    ...gymResponse.workout, activity: 'gimnasio',
    gym_exercises: [{ ...gymResponse.workout.gym_exercises[0], weight_kg: 10, progression_note: 'Sube 2 kg: completaste todo', place: 'mancuernas' }],
  }, { activity: 'gimnasio', minutes: 45, coach: false }));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/· 10 kg ·/)).toBeTruthy();
  expect(screen.getByText('Sube 2 kg: completaste todo')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'No tengo mancuernas' })).toBeTruthy();
});

it('"No tengo esto" en el bloque con aletas llama removeEquipmentRemote(natacion, aletas) y pide una sugerencia nueva', async () => {
  cachedProfile(['natacion']);
  const withFins = {
    ...swimResponse.workout,
    activity: 'natacion',
    swim_blocks: [{ block: 'tecnica', reps: 6, distance_m: 50, stroke: 'patada', rest_s: 20, send_off_s: null, equipment: ['aletas'] }],
  };
  apiJson
    .mockResolvedValueOnce(cfgGet(withFins))
    .mockResolvedValueOnce({ equipment: {} , activities: [], week: [] })
    .mockResolvedValueOnce({ ...swimResponse, training_configured: true, today_plan: null, workout: { ...swimResponse.workout, title: 'Sin aletas' } });
  render(<SugerenciaEntreno />);
  fireEvent.click(await screen.findByRole('button', { name: 'No tengo aletas' }));
  expect(await screen.findByText('Sin aletas')).toBeTruthy();
  expect(apiJson).toHaveBeenCalledWith('/api/training-profile/remove-equipment', {
    method: 'POST', body: JSON.stringify({ place: 'natacion', item: 'aletas' }),
  });
  expect(apiJson).toHaveBeenLastCalledWith('/api/suggestions/workout', expect.objectContaining({ method: 'POST' }));
});

it('muestra tomorrow_note cuando viene', async () => {
  apiJson.mockResolvedValueOnce(cfgGet({ ...swimResponse.workout, tomorrow_note: 'Mañana toca gimnasio, descansa los hombros.' }));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Mañana toca gimnasio, descansa los hombros.')).toBeTruthy();
});

it('sin training_configured se ve igual que antes (chips visibles)', async () => {
  apiJson.mockResolvedValueOnce({
    date: '2026-12-10', pool_length_m: 25, has_checkin: true, readiness: swimResponse.readiness,
    constraints: swimResponse.constraints, suggestion: swimResponse,
  });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Aeróbico en series de 100 m')).toBeTruthy();
  expect(screen.getByText('Equipo disponible')).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'Ejercicios' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /No tengo/ })).toBeNull();
});

it('primer POST de un perfil configurado no manda equipment ni place', async () => {
  cachedProfile(['natacion']);
  apiJson
    .mockResolvedValueOnce({ ...cfgGet(swimResponse.workout, null), suggestion: null })
    .mockResolvedValueOnce({ ...swimResponse, training_configured: true, today_plan: null });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Aeróbico en series de 100 m')).toBeTruthy();
  const post = apiJson.mock.calls.find((c) => c[0] === '/api/suggestions/workout')!;
  const body = JSON.parse(post[1].body);
  expect(body).not.toHaveProperty('equipment');
  expect(body).not.toHaveProperty('place');
  expect(body.mode).toBe('auto');
});

it('sin perfil guardado trae el perfil y solo ofrece las actividades marcadas', async () => {
  apiJson
    .mockResolvedValueOnce(cfgGet(swimResponse.workout))
    .mockResolvedValueOnce({ activities: ['natacion', 'gimnasio'], equipment: {}, week: [], onboarding_state: 'done', updated_at: 'x' });
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('radio', { name: 'Gimnasio' })).toBeTruthy();
  expect(screen.queryByRole('radio', { name: 'Caminata' })).toBeNull();
  expect(screen.queryByRole('radio', { name: 'En casa' })).toBeNull();
});

it('Registrar caminata marca aceptada y navega a /entreno/nuevo', async () => {
  const onUseDraft = vi.fn();
  apiJson.mockResolvedValue(cfgGet({
    kind: 'walk', template_id: 'walk', title: 'Caminata', focus: 'x', estimated_duration_min: 40, target_rpe: 3,
    rationale_es: 'ok', walk: { minutes: 40, distance_km: 3.3, pace: 'ligero' }, activity: 'caminata',
  }, { activity: 'caminata', minutes: 40, coach: false }));
  render(<SugerenciaEntreno onUseDraft={onUseDraft} />);
  fireEvent.click(await screen.findByRole('button', { name: /Registrar caminata/ }));
  expect(onUseDraft).toHaveBeenCalledWith('/entreno/nuevo');
  expect(apiJson).toHaveBeenCalledWith('/api/suggestions/sug_cfg', { method: 'PATCH', body: JSON.stringify({ accepted: 1 }) });
});
