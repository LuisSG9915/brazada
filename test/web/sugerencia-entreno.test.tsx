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
  expect(screen.getByRole('img', { name: 'Animación de Plancha' })).toBeTruthy();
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

it('Registrar caminata marca aceptada y navega a /entreno/nuevo con pestaña de caminata y duración', async () => {
  const onUseDraft = vi.fn();
  apiJson.mockResolvedValue(cfgGet({
    kind: 'walk', template_id: 'walk', title: 'Caminata', focus: 'x', estimated_duration_min: 40, target_rpe: 3,
    rationale_es: 'ok', walk: { minutes: 40, distance_km: 3.3, pace: 'ligero' }, activity: 'caminata',
  }, { activity: 'caminata', minutes: 40, coach: false }));
  render(<SugerenciaEntreno onUseDraft={onUseDraft} />);
  fireEvent.click(await screen.findByRole('button', { name: /Registrar caminata/ }));
  expect(onUseDraft).toHaveBeenCalledWith('/entreno/nuevo?tab=caminata&dur=40');
  expect(apiJson).toHaveBeenCalledWith('/api/suggestions/sug_cfg', { method: 'PATCH', body: JSON.stringify({ accepted: 1 }) });
});

it('Registrar entreno de deporte navega con tab=otro&act=futbol&dur', async () => {
  const onUseDraft = vi.fn();
  apiJson.mockResolvedValue(cfgGet({
    kind: 'sport', template_id: 'sport_auto', title: 'Fútbol', focus: 'x', estimated_duration_min: 60, target_rpe: 6,
    rationale_es: 'Fútbol 60 min a ritmo medio', sport: { kind: 'sport', activity: 'futbol', minutes: 60, intensity: 'media', rpe: 6, text: 'Fútbol 60 min a ritmo medio' },
    activity: 'futbol',
  }, { activity: 'futbol', minutes: 60, coach: false }));
  render(<SugerenciaEntreno onUseDraft={onUseDraft} />);
  fireEvent.click(await screen.findByRole('button', { name: /Registrar entreno/ }));
  expect(onUseDraft).toHaveBeenCalledWith('/entreno/nuevo?tab=otro&act=futbol&dur=60');
});

it('primer POST con today_plan presente sigue mandando mode auto para respetar descanso por estado', async () => {
  cachedProfile(['natacion']);
  apiJson
    .mockResolvedValueOnce({ ...cfgGet(swimResponse.workout, { activity: 'natacion', minutes: 60, coach: false }), suggestion: null })
    .mockResolvedValueOnce({ ...swimResponse, training_configured: true, today_plan: { activity: 'natacion', minutes: 60, coach: false } });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Aeróbico en series de 100 m')).toBeTruthy();
  const post = apiJson.mock.calls.find((c) => c[0] === '/api/suggestions/workout')!;
  expect(JSON.parse(post[1].body).mode).toBe('auto');
});

it('"No tengo" usa EQUIP_LABEL (máquinas, barra y discos)', async () => {
  apiJson.mockResolvedValueOnce(cfgGet({
    ...gymResponse.workout,
    activity: 'gimnasio',
    gym_exercises: [
      { ...gymResponse.workout.gym_exercises[0], exercise_id: 'ex_prensa', name: 'Prensa', place: 'maquinas' },
      { ...gymResponse.workout.gym_exercises[1], exercise_id: 'ex_press_banca', name: 'Press banca', place: 'barra' },
    ],
  }, { activity: 'gimnasio', minutes: 45, coach: false }));
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('button', { name: 'No tengo máquinas' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'No tengo barra y discos' })).toBeTruthy();
});

it('en descanso con perfil solo de casa no ofrece nadar suave', async () => {
  cachedProfile(['casa']);
  apiJson.mockResolvedValueOnce({
    ...cfgGet({
      kind: 'rest', template_id: 'rest_active_01', title: 'Descanso', focus: 'recuperacion',
      estimated_duration_min: 20, target_rpe: 2, rationale_es: 'Hoy toca descanso.', rest_activities: ['Movilidad'],
    }, { activity: 'descanso', minutes: 30, coach: false }),
    training_activities: ['casa'],
  });
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('heading', { level: 2, name: 'Descanso' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /nadar/i })).toBeNull();
  expect(screen.getByRole('button', { name: /Igual quiero movilidad\/ejercicios/ })).toBeTruthy();
  expect(screen.queryByText(/Alberca de/)).toBeNull();
});

it('coach de gimnasio abre ?tab=gym y caminata rápida muestra acento', async () => {
  apiJson.mockResolvedValueOnce(cfgGet({
    kind: 'coach', template_id: 'coach_focus', title: 'Clase con entrenador', focus: 'Hoy puedes apretar.',
    estimated_duration_min: 60, target_rpe: 7, rationale_es: 'ok',
    coach: { activity: 'gimnasio', focus_es: 'Hoy puedes apretar.' }, activity: 'gimnasio',
  }, { activity: 'gimnasio', minutes: 60, coach: true }));
  const { unmount } = render(<SugerenciaEntreno />);
  expect((await screen.findByRole('link', { name: 'Registrar entreno' })).getAttribute('href')).toBe('/entreno/nuevo?tab=gym');
  expect(screen.queryByRole('button', { name: 'Otra opción' })).toBeNull();
  unmount();

  apiJson.mockResolvedValueOnce(cfgGet({
    kind: 'walk', template_id: 'walk_auto', title: 'Caminata', focus: 'Caminata',
    estimated_duration_min: 40, target_rpe: 5, rationale_es: 'ok',
    walk: { minutes: 40, distance_km: 4, pace: 'rapido' }, activity: 'caminata',
  }, { activity: 'caminata', minutes: 40, coach: false }));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('40 min · ≈4 km · paso rápido')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Otra opción' })).toBeNull();
});

it('sin conexión respeta el perfil guardado en localStorage (día de caminata)', async () => {
  apiJson.mockRejectedValue(new TypeError('offline'));
  localStorage.setItem('brazada.training_profile', JSON.stringify({
    activities: ['caminata'],
    equipment: { natacion: [], gimnasio: [], casa: [] },
    week: Array.from({ length: 7 }, () => ({ activity: 'caminata', minutes: 35, coach: false })),
    onboarding_state: 'done',
    updated_at: '2026-12-01T00:00:00Z',
  }));
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('heading', { level: 2, name: 'Caminata' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Otra opción' })).toBeNull();
});

it('oculta "Alberca de 25 m" cuando la sugerencia no es natación aunque el perfil incluya natación', async () => {
  cachedProfile(['natacion', 'gimnasio']);
  apiJson.mockResolvedValueOnce({
    ...cfgGet({ ...gymResponse.workout, activity: 'gimnasio' }, { activity: 'gimnasio', minutes: 45, coach: false }),
    training_activities: ['natacion', 'gimnasio'],
  });
  const { unmount } = render(<SugerenciaEntreno />);
  expect(await screen.findByText('Fuerza y core en casa')).toBeTruthy();
  expect(screen.queryByText(/Alberca de/)).toBeNull();
  unmount();

  apiJson.mockResolvedValueOnce({
    ...cfgGet(swimResponse.workout, { activity: 'natacion', minutes: 45, coach: false }),
    training_activities: ['natacion', 'gimnasio'],
  });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/Alberca de 25 m/)).toBeTruthy();
});

it('"Empezar rutina" en sesión de ejercicios marca aceptada, guarda borrador y navega a /entreno/guiado', async () => {
  const onUseDraft = vi.fn();
  apiJson.mockResolvedValue(cfgGet({ ...gymResponse.workout, activity: 'casa' }, { activity: 'casa', minutes: 30, coach: false }));
  render(<SugerenciaEntreno onUseDraft={onUseDraft} />);
  fireEvent.click(await screen.findByRole('button', { name: /Empezar rutina/ }));
  await waitFor(() => expect(onUseDraft).toHaveBeenCalledWith('/entreno/guiado'));
  expect(apiJson).toHaveBeenCalledWith('/api/suggestions/sug_cfg', {
    method: 'PATCH',
    body: JSON.stringify({ accepted: 1 }),
  });
  const draft = await localDb.meta.get('workout_draft');
  expect((draft?.value as any)?.workout?.template_id).toBe('gym_casa_fuerza_core');
});

it('muestra notas de biofeedback cuando existen en la sugerencia', async () => {
  apiJson.mockResolvedValueOnce({
    date: '2026-12-10',
    pool_length_m: 25,
    has_checkin: true,
    readiness: swimResponse.readiness,
    constraints: {
      ...swimResponse.constraints,
      biofeedback_notes: ['Tu VFC amaneció por debajo de tu rango habitual: bajamos 15 % el volumen.'],
    },
    biofeedback_notes: ['Tu VFC amaneció por debajo de tu rango habitual: bajamos 15 % el volumen.'],
    suggestion: swimResponse,
  });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Tu VFC amaneció por debajo de tu rango habitual: bajamos 15 % el volumen.')).toBeTruthy();
});

it('elegir el chip Fútbol en día de natación manda mode sport y activity futbol', async () => {
  cachedProfile(['natacion', 'futbol']);
  apiJson.mockResolvedValueOnce(cfgGet(swimResponse.workout)).mockResolvedValueOnce({ ...swimResponse, training_configured: true });
  render(<SugerenciaEntreno />);
  fireEvent.click(await screen.findByRole('radio', { name: 'Fútbol' }));
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar sugerencia' }));
  await waitFor(() => expect(apiJson).toHaveBeenCalledTimes(2));
  expect(JSON.parse(apiJson.mock.calls[1][1].body)).toMatchObject({ mode: 'sport', activity: 'futbol', duration_min: 60 });
});

it('sin conexión, elegir Fútbol en día de caminata arma fútbol', async () => {
  apiJson.mockRejectedValue(new TypeError('offline'));
  localStorage.setItem('brazada.training_profile', JSON.stringify({
    activities: ['caminata', 'futbol'],
    equipment: { natacion: [], gimnasio: [], casa: [] },
    week: Array.from({ length: 7 }, () => ({ activity: 'caminata', minutes: 30, coach: false })),
    onboarding_state: 'done',
    updated_at: '2026-12-01T00:00:00Z',
  }));
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('heading', { level: 2, name: 'Caminata' })).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: 'Fútbol' }));
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar sugerencia' }));
  expect(await screen.findByRole('heading', { level: 2, name: 'Fútbol' })).toBeTruthy();
});

it('como pestaña no lleva Volver; abierta desde el plan vuelve al plan', async () => {
  apiJson.mockResolvedValue(swimResponse);
  history.replaceState(null, '', '/entreno/sugerido');
  const first = render(<SugerenciaEntreno />);
  expect(screen.getByRole('heading', { level: 1, name: 'Rutina' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Volver' })).toBeNull();
  first.unmount();
  history.replaceState(null, '', '/entreno/sugerido?date=2026-12-10&desde=plan');
  render(<SugerenciaEntreno />);
  expect(screen.getByRole('link', { name: 'Volver' }).getAttribute('href')).toBe('/plan');
  history.replaceState(null, '', '/');
});

it('peso estimado: se ve como estimación, no como dato', async () => {
  apiJson.mockResolvedValueOnce(cfgGet({
    ...gymResponse.workout, activity: 'gimnasio',
    gym_exercises: [{ ...gymResponse.workout.gym_exercises[0], exercise_id: 'ex_press_inclinado', weight_kg: null, est_weight_kg: 12, place: 'mancuernas' }],
  }, { activity: 'gimnasio', minutes: 45, coach: false }));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Empieza con ~12 kg cada una · estimado. Si te sobran más de 4 repeticiones, sube.')).toBeTruthy();
});

it('sin conexión estima desde lo guardado en el teléfono e ignora lo borrado', async () => {
  const { buildLocalFallback } = await import('../../src/web/screens/SugerenciaEntreno');
  const { LOAD } = await import('../../src/shared/starting-weight');
  const d = '2026-12-10';
  const { GYM_TEMPLATES } = await import('../../src/shared/workout-templates');
  const ids = [...new Set(GYM_TEMPLATES.flatMap((t) => t.slots.flatMap((x) => x.candidates)))].filter((id) => LOAD[id]); // solo con carga
  await localDb.exercises.bulkPut(ids.map((id) => ({ id, name: id, muscle_groups: ['core'], place: 'mancuernas', images: [] })) as any);
  const estimates = async () => (await buildLocalFallback(d, { mode: 'gym', duration_min: 45, place: 'mancuernas' }))
    .workout.gym_exercises!.filter((e) => e.est_weight_kg != null);
  await localDb.table('body_metric').put({ id: 'b0', local_date: '2026-01-01', weight_kg: 80, deleted_at: '2026-01-02' });
  expect(await estimates()).toEqual([]);
  await localDb.table('body_metric').put({ id: 'b1', local_date: '2026-01-01', weight_kg: 80 });
  expect((await estimates()).length).toBeGreaterThan(0);
});

it('sin conexión, la estimación no sube si el servidor ya había frenado la carga por sueño', async () => {
  const d = todayLocal();
  await localDb.table('body_metric').put({ id: 'b1', local_date: '2026-01-01', weight_kg: 80 });
  await localDb.table('profile').put({ id: 'profile', sex: 'M', goal: 'mantener' });
  await localDb.table('wellness').put({ id: d, local_date: d, sleep_h: 8, hooper: 8 });
  const full = cfgGet({
    ...gymResponse.workout, activity: 'gimnasio',
    gym_exercises: [{ ...gymResponse.workout.gym_exercises[0], exercise_id: 'ex_prensa', name: 'Prensa', reps: 10, rir: 2, weight_kg: null, est_weight_kg: 65, place: 'maquinas' }],
  }, null) as any;
  const cached = { ...full, ...full.suggestion, constraints: { ...full.constraints, codes: ['deuda_sueno'], volume_factor: 1 } };
  await localDb.meta.put({ key: `suggestion:workout:${d}`, value: { ...cached, for_date: d } });
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/Empieza con ~65 kg/)).toBeTruthy();
});

it('sin conexión y sin semana, la respuesta de la bienvenida decide', async () => {
  const { buildLocalFallback } = await import('../../src/web/screens/SugerenciaEntreno');
  const { GYM_TEMPLATES } = await import('../../src/shared/workout-templates');
  const d = '2026-12-10';
  const ids = [...new Set(GYM_TEMPLATES.flatMap((t) => t.slots.flatMap((x) => x.candidates)))];
  await localDb.exercises.bulkPut(ids.map((id) => ({ id, name: id, muscle_groups: ['core'], place: 'mancuernas', images: [] })) as any);
  const kind = async (movement_profile: string) => {
    await localDb.table('profile').put({ id: 'profile', goal: 'ganar', movement_profile });
    return (await buildLocalFallback(d, { mode: 'auto', duration_min: 45 })).workout;
  };
  const gym = await kind('gym');
  expect(gym.kind).toBe('gym');
  expect(gym.template_id).not.toBe('gym_hombro_core');
  expect((await kind('sedentario')).kind).toBe('walk');
  expect((await kind('deporte')).kind).toBe('swim');
  await localDb.table('workout').put({ id: 's1', local_date: '2026-12-02', kind: 'swim', duration_min: 40 });
  expect((await kind('gym')).kind).toBe('swim');
});

it('sin conexión, si ninguna rutina es apta no manda a la alberca a quien no nada', async () => {
  const { buildLocalFallback } = await import('../../src/web/screens/SugerenciaEntreno');
  await localDb.table('profile').put({ id: 'profile', goal: 'ganar', movement_profile: 'gym' });
  expect((await buildLocalFallback('2026-12-10', { mode: 'auto', duration_min: 45 })).workout.kind).toBe('rest');
});
