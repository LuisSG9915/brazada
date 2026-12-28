import { PARITY_PROFILE } from '../helpers/home-parity';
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
      {
        exercise_id: 'ex_plancha',
        name: 'Plancha',
        images: ['/ex/Plank/0.jpg', '/ex/Plank/1.jpg'],
        sets: 3,
        reps: 40,
        rir: 2,
        rest_s: 45,
      },
      {
        exercise_id: 'fx_Dead_Bug',
        name: 'Dead bug',
        images: ['/ex/Dead_Bug/0.jpg', '/ex/Dead_Bug/1.jpg'],
        sets: 3,
        reps: 12,
        rir: 3,
        rest_s: 45,
      },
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
  // El nombre se guarda aparte: las notas quedan para la persona.
  expect((screen.getByLabelText('Notas') as HTMLTextAreaElement).value).toBe('');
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
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify({
      activities,
      equipment: { natacion: [], gimnasio: [], casa: [] },
      week: [],
      onboarding_state: 'done',
      updated_at: 'x',
    }),
  );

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
  apiJson.mockResolvedValueOnce(
    cfgGet(
      {
        kind: 'walk',
        template_id: 'walk',
        title: 'Caminata',
        focus: 'x',
        estimated_duration_min: 40,
        target_rpe: 3,
        rationale_es: 'ok',
        walk: { minutes: 40, distance_km: 3.3, pace: 'ligero' },
        activity: 'caminata',
      },
      { activity: 'caminata', minutes: 40, coach: false },
    ),
  );
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('40 min · ≈3.3 km · paso ligero')).toBeTruthy();
});

it('kind coach muestra el enfoque y un botón "Registrar entreno" a /entreno/nuevo', async () => {
  apiJson.mockResolvedValueOnce(
    cfgGet(
      {
        kind: 'coach',
        template_id: 'coach',
        title: 'Día con entrenador',
        focus: 'x',
        estimated_duration_min: 60,
        target_rpe: 5,
        rationale_es: 'ok',
        coach: { activity: 'natacion', focus_es: 'Técnica de crol' },
        activity: 'natacion',
      },
      { activity: 'natacion', minutes: 60, coach: true },
    ),
  );
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Técnica de crol')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Registrar entreno' }).getAttribute('href')).toBe('/entreno/nuevo');
  expect(screen.queryByText('Enfoque en alberca')).toBeNull();
});

it('ejercicio con weight_kg y progression_note muestra "10 kg" y la nota', async () => {
  apiJson.mockResolvedValueOnce(
    cfgGet(
      {
        ...gymResponse.workout,
        activity: 'gimnasio',
        gym_exercises: [
          {
            ...gymResponse.workout.gym_exercises[0],
            weight_kg: 10,
            progression_note: 'Sube 2 kg: completaste todo',
            place: 'mancuernas',
          },
        ],
      },
      { activity: 'gimnasio', minutes: 45, coach: false },
    ),
  );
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
    swim_blocks: [
      {
        block: 'tecnica',
        reps: 6,
        distance_m: 50,
        stroke: 'patada',
        rest_s: 20,
        send_off_s: null,
        equipment: ['aletas'],
      },
    ],
  };
  apiJson
    .mockResolvedValueOnce(cfgGet(withFins))
    .mockResolvedValueOnce({ equipment: {}, activities: [], week: [] })
    .mockResolvedValueOnce({
      ...swimResponse,
      training_configured: true,
      today_plan: null,
      workout: { ...swimResponse.workout, title: 'Sin aletas' },
    });
  render(<SugerenciaEntreno />);
  fireEvent.click(await screen.findByRole('button', { name: 'No tengo aletas' }));
  expect(await screen.findByText('Sin aletas')).toBeTruthy();
  expect(apiJson).toHaveBeenCalledWith('/api/training-profile/remove-equipment', {
    method: 'POST',
    body: JSON.stringify({ place: 'natacion', item: 'aletas' }),
  });
  expect(apiJson).toHaveBeenLastCalledWith('/api/suggestions/workout', expect.objectContaining({ method: 'POST' }));
});

it('muestra tomorrow_note cuando viene', async () => {
  apiJson.mockResolvedValueOnce(
    cfgGet({ ...swimResponse.workout, tomorrow_note: 'Mañana toca gimnasio, descansa los hombros.' }),
  );
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Mañana toca gimnasio, descansa los hombros.')).toBeTruthy();
});

it('sin training_configured se ve igual que antes (chips visibles)', async () => {
  apiJson.mockResolvedValueOnce({
    date: '2026-12-10',
    pool_length_m: 25,
    has_checkin: true,
    readiness: swimResponse.readiness,
    constraints: swimResponse.constraints,
    suggestion: swimResponse,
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
  apiJson.mockResolvedValueOnce(cfgGet(swimResponse.workout)).mockResolvedValueOnce({
    activities: ['natacion', 'gimnasio'],
    equipment: {},
    week: [],
    onboarding_state: 'done',
    updated_at: 'x',
  });
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('radio', { name: 'Gimnasio' })).toBeTruthy();
  expect(screen.queryByRole('radio', { name: 'Caminata' })).toBeNull();
  expect(screen.queryByRole('radio', { name: 'En casa' })).toBeNull();
});

it('Registrar caminata marca aceptada y navega a /entreno/nuevo con pestaña de caminata y duración', async () => {
  const onUseDraft = vi.fn();
  apiJson.mockResolvedValue(
    cfgGet(
      {
        kind: 'walk',
        template_id: 'walk',
        title: 'Caminata',
        focus: 'x',
        estimated_duration_min: 40,
        target_rpe: 3,
        rationale_es: 'ok',
        walk: { minutes: 40, distance_km: 3.3, pace: 'ligero' },
        activity: 'caminata',
      },
      { activity: 'caminata', minutes: 40, coach: false },
    ),
  );
  render(<SugerenciaEntreno onUseDraft={onUseDraft} />);
  fireEvent.click(await screen.findByRole('button', { name: /Registrar caminata/ }));
  expect(onUseDraft).toHaveBeenCalledWith('/entreno/nuevo?tab=caminata&dur=40');
  expect(apiJson).toHaveBeenCalledWith('/api/suggestions/sug_cfg', {
    method: 'PATCH',
    body: JSON.stringify({ accepted: 1 }),
  });
});

it('Registrar entreno de deporte navega con tab=otro&act=futbol&dur', async () => {
  const onUseDraft = vi.fn();
  apiJson.mockResolvedValue(
    cfgGet(
      {
        kind: 'sport',
        template_id: 'sport_auto',
        title: 'Fútbol',
        focus: 'x',
        estimated_duration_min: 60,
        target_rpe: 6,
        rationale_es: 'Fútbol 60 min a ritmo medio',
        sport: {
          kind: 'sport',
          activity: 'futbol',
          minutes: 60,
          intensity: 'media',
          rpe: 6,
          text: 'Fútbol 60 min a ritmo medio',
        },
        activity: 'futbol',
      },
      { activity: 'futbol', minutes: 60, coach: false },
    ),
  );
  render(<SugerenciaEntreno onUseDraft={onUseDraft} />);
  fireEvent.click(await screen.findByRole('button', { name: /Registrar entreno/ }));
  expect(onUseDraft).toHaveBeenCalledWith('/entreno/nuevo?tab=otro&act=futbol&dur=60');
});

it('primer POST con today_plan presente sigue mandando mode auto para respetar descanso por estado', async () => {
  cachedProfile(['natacion']);
  apiJson
    .mockResolvedValueOnce({
      ...cfgGet(swimResponse.workout, { activity: 'natacion', minutes: 60, coach: false }),
      suggestion: null,
    })
    .mockResolvedValueOnce({
      ...swimResponse,
      training_configured: true,
      today_plan: { activity: 'natacion', minutes: 60, coach: false },
    });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Aeróbico en series de 100 m')).toBeTruthy();
  const post = apiJson.mock.calls.find((c) => c[0] === '/api/suggestions/workout')!;
  expect(JSON.parse(post[1].body).mode).toBe('auto');
});

it('"No tengo" usa EQUIP_LABEL (máquinas, barra y discos)', async () => {
  apiJson.mockResolvedValueOnce(
    cfgGet(
      {
        ...gymResponse.workout,
        activity: 'gimnasio',
        gym_exercises: [
          { ...gymResponse.workout.gym_exercises[0], exercise_id: 'ex_prensa', name: 'Prensa', place: 'maquinas' },
          {
            ...gymResponse.workout.gym_exercises[1],
            exercise_id: 'ex_press_banca',
            name: 'Press banca',
            place: 'barra',
          },
        ],
      },
      { activity: 'gimnasio', minutes: 45, coach: false },
    ),
  );
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('button', { name: 'No tengo máquinas' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'No tengo barra y discos' })).toBeTruthy();
});

it('en descanso con perfil solo de casa no ofrece nadar suave', async () => {
  cachedProfile(['casa']);
  apiJson.mockResolvedValueOnce({
    ...cfgGet(
      {
        kind: 'rest',
        template_id: 'rest_active_01',
        title: 'Descanso',
        focus: 'recuperacion',
        estimated_duration_min: 20,
        target_rpe: 2,
        rationale_es: 'Hoy toca descanso.',
        rest_activities: ['Movilidad'],
      },
      { activity: 'descanso', minutes: 30, coach: false },
    ),
    training_activities: ['casa'],
  });
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('heading', { level: 2, name: 'Descanso' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /nadar/i })).toBeNull();
  expect(screen.getByRole('button', { name: /Igual quiero movilidad\/ejercicios/ })).toBeTruthy();
  expect(screen.queryByText(/Alberca de/)).toBeNull();
});

it('coach de gimnasio abre ?tab=gym y caminata rápida muestra acento', async () => {
  apiJson.mockResolvedValueOnce(
    cfgGet(
      {
        kind: 'coach',
        template_id: 'coach_focus',
        title: 'Clase con entrenador',
        focus: 'Hoy puedes apretar.',
        estimated_duration_min: 60,
        target_rpe: 7,
        rationale_es: 'ok',
        coach: { activity: 'gimnasio', focus_es: 'Hoy puedes apretar.' },
        activity: 'gimnasio',
      },
      { activity: 'gimnasio', minutes: 60, coach: true },
    ),
  );
  const { unmount } = render(<SugerenciaEntreno />);
  expect((await screen.findByRole('link', { name: 'Registrar entreno' })).getAttribute('href')).toBe(
    '/entreno/nuevo?tab=gym',
  );
  expect(screen.queryByRole('button', { name: 'Otra opción' })).toBeNull();
  unmount();

  apiJson.mockResolvedValueOnce(
    cfgGet(
      {
        kind: 'walk',
        template_id: 'walk_auto',
        title: 'Caminata',
        focus: 'Caminata',
        estimated_duration_min: 40,
        target_rpe: 5,
        rationale_es: 'ok',
        walk: { minutes: 40, distance_km: 4, pace: 'rapido' },
        activity: 'caminata',
      },
      { activity: 'caminata', minutes: 40, coach: false },
    ),
  );
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('40 min · ≈4 km · paso rápido')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Otra opción' })).toBeNull();
});

it('sin conexión respeta el perfil guardado en localStorage (día de caminata)', async () => {
  apiJson.mockRejectedValue(new TypeError('offline'));
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify({
      activities: ['caminata'],
      equipment: { natacion: [], gimnasio: [], casa: [] },
      week: Array.from({ length: 7 }, () => ({ activity: 'caminata', minutes: 35, coach: false })),
      onboarding_state: 'done',
      updated_at: '2026-12-01T00:00:00Z',
    }),
  );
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
  apiJson.mockResolvedValue(
    cfgGet({ ...gymResponse.workout, activity: 'casa' }, { activity: 'casa', minutes: 30, coach: false }),
  );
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
  expect(
    await screen.findByText('Tu VFC amaneció por debajo de tu rango habitual: bajamos 15 % el volumen.'),
  ).toBeTruthy();
});

it('elegir el chip Fútbol en día de natación manda mode sport y activity futbol', async () => {
  cachedProfile(['natacion', 'futbol']);
  apiJson
    .mockResolvedValueOnce(cfgGet(swimResponse.workout))
    .mockResolvedValueOnce({ ...swimResponse, training_configured: true });
  render(<SugerenciaEntreno />);
  fireEvent.click(await screen.findByRole('radio', { name: 'Fútbol' }));
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar sugerencia' }));
  await waitFor(() => expect(apiJson).toHaveBeenCalledTimes(2));
  expect(JSON.parse(apiJson.mock.calls[1][1].body)).toMatchObject({
    mode: 'sport',
    activity: 'futbol',
    duration_min: 60,
  });
});

it('sin conexión, elegir Fútbol en día de caminata arma fútbol', async () => {
  apiJson.mockRejectedValue(new TypeError('offline'));
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify({
      activities: ['caminata', 'futbol'],
      equipment: { natacion: [], gimnasio: [], casa: [] },
      week: Array.from({ length: 7 }, () => ({ activity: 'caminata', minutes: 30, coach: false })),
      onboarding_state: 'done',
      updated_at: '2026-12-01T00:00:00Z',
    }),
  );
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
  apiJson.mockResolvedValueOnce(
    cfgGet(
      {
        ...gymResponse.workout,
        activity: 'gimnasio',
        gym_exercises: [
          {
            ...gymResponse.workout.gym_exercises[0],
            exercise_id: 'ex_press_inclinado',
            weight_kg: null,
            est_weight_kg: 12,
            place: 'mancuernas',
          },
        ],
      },
      { activity: 'gimnasio', minutes: 45, coach: false },
    ),
  );
  render(<SugerenciaEntreno />);
  expect(
    await screen.findByText('Empieza con ~12 kg cada una · estimado. Si te sobran más de 4 repeticiones, sube.'),
  ).toBeTruthy();
});

it('sin conexión estima desde lo guardado en el teléfono e ignora lo borrado', async () => {
  const { buildLocalFallback } = await import('../../src/web/screens/SugerenciaEntreno');
  const { LOAD } = await import('../../src/shared/starting-weight');
  const d = '2026-12-10';
  const { GYM_TEMPLATES } = await import('../../src/shared/workout-templates');
  const ids = [...new Set(GYM_TEMPLATES.flatMap((t) => t.slots.flatMap((x) => x.candidates)))].filter((id) => LOAD[id]); // solo con carga
  await localDb.exercises.bulkPut(
    ids.map((id) => ({ id, name: id, muscle_groups: ['core'], place: 'mancuernas', images: [] })) as any,
  );
  const estimates = async () =>
    (await buildLocalFallback(d, { mode: 'gym', duration_min: 45, place: 'mancuernas' })).workout.gym_exercises!.filter(
      (e) => e.est_weight_kg != null,
    );
  await localDb
    .table('body_metric')
    .put({ id: 'b0', local_date: '2026-01-01', weight_kg: 80, deleted_at: '2026-01-02' });
  expect(await estimates()).toEqual([]);
  await localDb.table('body_metric').put({ id: 'b1', local_date: '2026-01-01', weight_kg: 80 });
  expect((await estimates()).length).toBeGreaterThan(0);
});

it('sin conexión, la estimación no sube si el servidor ya había frenado la carga por sueño', async () => {
  const d = todayLocal();
  await localDb.table('body_metric').put({ id: 'b1', local_date: '2026-01-01', weight_kg: 80 });
  await localDb.table('profile').put({ id: 'profile', sex: 'M', goal: 'mantener' });
  await localDb.table('wellness').put({ id: d, local_date: d, sleep_h: 8, hooper: 8 });
  const full = cfgGet(
    {
      ...gymResponse.workout,
      activity: 'gimnasio',
      gym_exercises: [
        {
          ...gymResponse.workout.gym_exercises[0],
          exercise_id: 'ex_prensa',
          name: 'Prensa',
          reps: 10,
          rir: 2,
          weight_kg: null,
          est_weight_kg: 65,
          place: 'maquinas',
        },
      ],
    },
    null,
  ) as any;
  const cached = {
    ...full,
    ...full.suggestion,
    constraints: { ...full.constraints, codes: ['deuda_sueno'], volume_factor: 1 },
  };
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
  await localDb.exercises.bulkPut(
    ids.map((id) => ({ id, name: id, muscle_groups: ['core'], place: 'mancuernas', images: [] })) as any,
  );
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

it('sin conexión, las pesas avanzan igual que en el servidor e ignoran lo borrado y el cardio', async () => {
  const { buildLocalFallback } = await import('../../src/web/screens/SugerenciaEntreno');
  const { GYM_TEMPLATES } = await import('../../src/shared/workout-templates');
  const d = '2026-12-10';
  const ids = [...new Set(GYM_TEMPLATES.flatMap((t) => t.slots.flatMap((x) => x.candidates)))];
  await localDb.exercises.bulkPut(
    ids.map((id) => ({ id, name: id, muscle_groups: ['espalda'], place: 'mancuernas', images: [] })) as any,
  );
  await localDb.table('profile').put({ id: 'profile', goal: 'mantener', movement_profile: 'gym' });
  const first = (await buildLocalFallback(d, { mode: 'gym', duration_min: 45 })).workout.gym_exercises!.find(
    (e) => e.exercise_id === 'ex_remo_mancuerna' || e.reps <= 12,
  )!;
  const log = (id: string, date: string, over: object = {}, set: object = {}) =>
    Promise.all([
      localDb.table('workout').put({ id, local_date: date, kind: 'gym', duration_min: 45, rpe: 5, ...over }),
      ...[1, 2, 3].map((ord) =>
        localDb.table('gym_set').put({
          id: `${id}_${ord}`,
          workout_id: id,
          ord,
          exercise_id: first.exercise_id,
          reps: 12,
          weight_kg: 20,
          rir: 2,
          ...set,
        }),
      ),
    ]);
  await log('w1', '2026-12-04');
  await log('w2', '2026-12-06', { deleted_at: 'x' }, { weight_kg: 60 });
  await log('w3', '2026-12-07', {}, { weight_kg: 60, block: 'cardio' });
  const ex = (await buildLocalFallback(d, { mode: 'gym', duration_min: 45 })).workout.gym_exercises!.find(
    (e) => e.exercise_id === first.exercise_id,
  )!;
  expect(ex.weight_kg).toBe(22);
});

// ---- El estado cambió después de armar la rutina ----
const press = {
  ...gymResponse.workout,
  title: 'Empuje',
  gym_exercises: [
    { exercise_id: 'ex_press_banca', name: 'Press de banca', images: [], sets: 3, reps: 10, rir: 2, rest_s: 60 },
    gymResponse.workout.gym_exercises[0],
  ],
};
const calmState = {
  readiness: { ...swimResponse.readiness, pain: [], sleep_h: 7.5, hooper: 10 },
  constraints: { codes: [], labels_es: [], volume_factor: 1, rpe_max: 10, biofeedback_notes: [] },
};
const PRESS_ROWS = [
  { id: 'ex_press_banca', name: 'Press de banca', muscle_groups: ['pecho'], place: 'casa', images: [] },
  ...[
    'ex_plancha',
    'ex_bird_dog',
    'fx_Dead_Bug',
    'ex_plancha_lateral',
    'fx_Butt_Lift_Bridge',
    'fx_Bodyweight_Squat',
  ].map((id) => ({ id, name: id, muscle_groups: ['core'], place: 'casa', images: [] })),
];
const cachedRoutine = async (over: object = {}) => {
  const d = todayLocal();
  await localDb.exercises.bulkPut(PRESS_ROWS as any);
  await localDb.meta.put({
    key: `suggestion:workout:${d}`,
    value: {
      id: 'sug_p',
      for_date: d,
      accepted: null,
      source: 'ai',
      pool_length_m: 25,
      has_checkin: false,
      ...calmState,
      workout: press,
      duration_min: 45,
      requested: { mode: 'gym' },
      ...over,
    },
  });
  await localDb.table('wellness').put({
    id: d,
    local_date: d,
    sleep_h: 7.5,
    hooper: 10,
    pain_regions: JSON.stringify([{ region: 'hombro_der', level: 6 }]),
  });
  return d;
};

it('rutina aceptada con el estado cambiado: avisa, marca lo que no conviene y permite actualizar pidiendo lo mismo', async () => {
  apiJson
    .mockResolvedValueOnce({
      date: '2026-12-10',
      pool_length_m: 25,
      has_checkin: true,
      ...calmState,
      today_plan: null,
      training_configured: false,
      suggestion: {
        id: 'sug_p',
        accepted: 1,
        source: 'ai',
        created_at: 'x',
        workout: press,
        duration_min: 30,
        place: 'mancuernas',
        requested: { mode: 'gym' },
        state_change: { exercise_ids: ['ex_press_banca'], swim_blocks: [] },
      },
    })
    .mockResolvedValueOnce({ ...gymResponse, accepted: null });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/Tu estado cambió después de elegir esta rutina/)).toBeTruthy();
  expect(screen.getAllByText('Hoy no conviene')).toHaveLength(1);
  expect(screen.getByText('Press de banca').closest('li')!.textContent).toContain('Hoy no conviene');
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar rutina' }));
  await waitFor(() => expect(apiJson).toHaveBeenCalledTimes(2));
  expect(JSON.parse(apiJson.mock.calls[1][1].body)).toMatchObject({
    mode: 'gym',
    duration_min: 30,
    place: 'mancuernas',
  });
  await waitFor(() => expect(screen.queryByText(/Tu estado cambió/)).toBeNull());
});

it('sin conexión, la rutina sin aceptar se rehace sin lo que duele', async () => {
  await cachedRoutine();
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/Sin conexión/)).toBeTruthy();
  await waitFor(() => expect(document.querySelector('.sugg-ex-list')).toBeTruthy());
  expect(screen.queryByText('Press de banca')).toBeNull();
});

it('sin conexión, la aceptada se conserva con aviso; si ya se entrenó, sin él', async () => {
  const d = await cachedRoutine({ accepted: 1 });
  apiJson.mockRejectedValue(new TypeError('offline'));
  const v = render(<SugerenciaEntreno />);
  expect(await screen.findByText(/Tu estado cambió después de elegir esta rutina/)).toBeTruthy();
  expect(screen.getByText('Press de banca')).toBeTruthy();
  v.unmount();
  await localDb.table('workout').put({ id: 'w1', local_date: d, kind: 'gym', duration_min: 40 });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Press de banca')).toBeTruthy();
  expect(screen.queryByText(/Tu estado cambió/)).toBeNull();
});

it('aceptar sin red queda guardado y se avisa al servidor antes de volver a pedir la rutina', async () => {
  const d = await cachedRoutine();
  await localDb.table('wellness').clear();
  apiJson.mockRejectedValue(new TypeError('offline'));
  const v = render(<SugerenciaEntreno onUseDraft={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /Usar este entreno/ }));
  await waitFor(async () =>
    expect((await localDb.meta.get(`suggestion:workout:${d}`))?.value).toMatchObject({
      accepted: 1,
      accept_pending: true,
    }),
  );
  v.unmount();
  apiJson.mockReset();
  apiJson.mockResolvedValue({
    date: d,
    pool_length_m: 25,
    has_checkin: false,
    ...calmState,
    suggestion: { id: 'sug_p', accepted: 1, source: 'ai', created_at: 'x', workout: press },
  });
  render(<SugerenciaEntreno />);
  await screen.findByText('Press de banca');
  const urls = apiJson.mock.calls.map((c: any[]) => c[0] as string);
  expect(urls[0]).toBe('/api/suggestions/sug_p');
  expect(urls[1]).toContain('/api/suggestions/workout?date=');
  await waitFor(async () =>
    expect((await localDb.meta.get(`suggestion:workout:${d}`))?.value).not.toHaveProperty('accept_pending'),
  );
});

it('sin conexión, un entreno del mismo tipo ya hecho quita el aviso también en caminata, deporte y clase', async () => {
  apiJson.mockRejectedValue(new TypeError('offline'));
  for (const [workout, row] of [
    [
      { kind: 'walk', walk: { minutes: 30, distance_km: 2.5, pace: 'ligero' } },
      { kind: 'other', activity: 'caminata' },
    ],
    [
      { kind: 'sport', sport: { activity: 'futbol', minutes: 60, text: 'Fútbol' } },
      { kind: 'other', activity: 'futbol' },
    ],
    [
      { kind: 'coach', coach: { activity: 'gimnasio', focus_es: 'Pierna' } },
      { kind: 'gym', activity: 'fuerza' },
    ],
  ] as [any, any][]) {
    const d = await cachedRoutine({
      accepted: 1,
      workout: {
        template_id: 't',
        title: 'Hecho hoy',
        focus: 'x',
        estimated_duration_min: 30,
        target_rpe: 5,
        rationale_es: '',
        ...workout,
      },
    });
    await localDb.table('workout').clear();
    await localDb.table('workout').put({ id: 'w1', local_date: d, duration_min: 40, ...row });
    const v = render(<SugerenciaEntreno />);
    expect(await screen.findByText('Hecho hoy')).toBeTruthy();
    expect(screen.queryByText(/Tu estado cambió/)).toBeNull();
    v.unmount();
  }
});

it('la rutina aceptada sin red y sin id no se cambia por otra al volver la conexión', async () => {
  const d = await cachedRoutine({ id: undefined, accepted: 1, source: 'deterministic' });
  apiJson.mockResolvedValue({
    date: d,
    pool_length_m: 25,
    has_checkin: true,
    ...calmState,
    suggestion: {
      id: 'srv',
      accepted: null,
      source: 'ai',
      created_at: 'x',
      workout: { ...press, title: 'Otra del servidor' },
    },
  });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Empuje')).toBeTruthy();
  expect(screen.queryByText('Otra del servidor')).toBeNull();
  expect((await localDb.meta.get(`suggestion:workout:${d}`))?.value).toMatchObject({ accepted: 1 });
});

it('si el aviso de aceptada falla, se queda pendiente y no se pide otra rutina', async () => {
  const d = await cachedRoutine({ accepted: 1, accept_pending: true });
  await localDb.table('wellness').clear();
  apiJson.mockRejectedValue(Object.assign(new Error('api 503'), { status: 503 }));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Empuje')).toBeTruthy();
  expect(apiJson.mock.calls.map((c: any[]) => c[0])).toEqual(['/api/suggestions/sug_p']);
  expect((await localDb.meta.get(`suggestion:workout:${d}`))?.value).toMatchObject({
    accepted: 1,
    accept_pending: true,
  });
});

it('la aceptada sin red también avisa si después se anotó dolor, y el aviso no se pierde al reabrir', async () => {
  const d = await cachedRoutine({ id: undefined, accepted: 1, source: 'deterministic' });
  const pain = {
    readiness: { ...calmState.readiness, pain: [{ region: 'hombro_der', level: 6 }] },
    constraints: { ...calmState.constraints, codes: ['sin_empuje_hombro'] },
  };
  apiJson.mockResolvedValue({
    date: d,
    pool_length_m: 25,
    has_checkin: true,
    ...pain,
    suggestion: { id: 'srv', accepted: null, source: 'ai', created_at: 'x', workout: gymResponse.workout },
  });
  for (let i = 0; i < 2; i++) {
    const v = render(<SugerenciaEntreno />);
    expect(await screen.findByText(/Tu estado cambió después de elegir esta rutina/)).toBeTruthy();
    expect(screen.getByText('Press de banca').closest('li')!.textContent).toContain('Hoy no conviene');
    v.unmount();
  }
});

/* ── Equipo de casa ── */
const homeWorkout = (exs: object[], over: object = {}) => ({
  kind: 'gym',
  activity: 'casa',
  template_id: 't',
  title: 'En casa',
  focus: 'x',
  estimated_duration_min: 30,
  target_rpe: 5,
  rationale_es: 'ok',
  gym_exercises: exs.map((e) => ({ images: [], sets: 3, reps: 10, rir: 2, rest_s: 60, ...e })),
  ...over,
});
const homePlan = { activity: 'casa', minutes: 45, coach: false };
const homeProfile = (bench: string) =>
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify({
      ...PARITY_PROFILE,
      equipment: {
        ...PARITY_PROFILE.equipment,
        casa_detalle: { ...PARITY_PROFILE.equipment.casa_detalle, bench, extras: ['rueda'] },
      },
    }),
  );

it('«No tengo banco» quita el banco y no las mancuernas; la rueda también se puede quitar', async () => {
  homeProfile('plano');
  const w = homeWorkout([
    { exercise_id: 'ex_aperturas', name: 'Aperturas', place: 'mancuernas' },
    { exercise_id: 'ex_rueda', name: 'Rueda', place: 'casa' },
    { exercise_id: 'fx_Dumbbell_Squat', name: 'Sentadilla', place: 'mancuernas' },
  ]);
  apiJson.mockImplementation(async (_url: string, o?: { method?: string }) =>
    o?.method === 'POST' ? { ...swimResponse, training_configured: true, workout: w } : cfgGet(w, homePlan),
  );
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('button', { name: 'No tengo rueda abdominal' })).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'No tengo mancuernas' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'No tengo banco' }));
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith(
      '/api/training-profile/remove-equipment',
      expect.objectContaining({ body: JSON.stringify({ place: 'casa', item: 'banco_plano' }) }),
    ),
  );
});

it('una rutina aceptada que ya no se puede hacer dice qué falta, y se ve por qué quedó corta', async () => {
  homeProfile('no');
  const w = homeWorkout([{ exercise_id: 'ex_aperturas', name: 'Aperturas', place: 'mancuernas' }], {
    short_note: 'Sin banco quedan pocas opciones de pecho',
  });
  const res = cfgGet(w, homePlan);
  apiJson.mockResolvedValue({ ...res, suggestion: { ...res.suggestion, accepted: 1 } });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Te falta: banco')).toBeTruthy();
  expect(screen.queryByText('Hoy no conviene')).toBeNull();
  expect(screen.getByText('Sin banco quedan pocas opciones de pecho.')).toBeTruthy();
});

it('una rutina aceptada avisa si ya no tienes ese peso', async () => {
  homeProfile('no');
  const w = homeWorkout([
    { exercise_id: 'fx_Dumbbell_Squat', name: 'Sentadilla', place: 'mancuernas', weight_kg: 12, exact_weight: true },
    { exercise_id: 'fx_Dumbbell_Lunges', name: 'Zancadas', place: 'mancuernas', weight_kg: 8, exact_weight: true },
  ]);
  const res = cfgGet(w, homePlan);
  apiJson.mockResolvedValue({ ...res, suggestion: { ...res.suggestion, accepted: 1 } });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Te falta: par de mancuernas de 12 kg')).toBeTruthy();
  expect(screen.getAllByText(/^Te falta/)).toHaveLength(1);
});

const shownToday = (workout: object) => ({
  date: todayLocal(),
  pool_length_m: 25,
  has_checkin: true,
  readiness: swimResponse.readiness,
  constraints: swimResponse.constraints,
  today_plan: null,
  training_configured: false,
  suggestion: { id: 'sug_h', accepted: 1, source: 'ai', created_at: 'x', workout, duration_min: 30 },
});

it('la rutina ya hecha hoy lo dice y no ofrece empezarla otra vez; otra opción sí se puede empezar', async () => {
  const d = todayLocal();
  await localDb
    .table('workout')
    .put({ id: 'w1', local_date: d, kind: 'gym', duration_min: 36, title: gymResponse.workout.title });
  apiJson
    .mockResolvedValueOnce(shownToday({ ...gymResponse.workout, warmup_block: { title: 'x', exercises: [] } }))
    .mockResolvedValueOnce({ ...gymResponse, workout: { ...gymResponse.workout, title: 'Otra distinta' } });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Ya la hiciste hoy.')).toBeTruthy();
  for (const name of [/Empezar rutina/, /Usar este entreno/, /Agregar c/, /No me convence/])
    expect(screen.queryByRole('button', { name })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Otra opción/ }));
  expect(await screen.findByRole('button', { name: /Empezar rutina/ })).toBeTruthy();
  expect(screen.queryByText('Ya la hiciste hoy.')).toBeNull();
});

it('otra rutina, una borrada o la de otro día no dan por hecha la de hoy', async () => {
  const d = todayLocal();
  const title = gymResponse.workout.title;
  await localDb.table('workout').bulkPut([
    { id: 'w1', local_date: d, kind: 'gym', duration_min: 36, title: 'Otra distinta' },
    { id: 'w2', local_date: d, kind: 'gym', duration_min: 36, title, deleted_at: '2026-12-27T00:00:00Z' },
    { id: 'w3', local_date: '2026-01-02', kind: 'gym', duration_min: 36, title },
    { id: 'w4', local_date: d, kind: 'gym', duration_min: 36, title: null },
  ]);
  apiJson.mockResolvedValueOnce(shownToday(gymResponse.workout));
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('button', { name: /Empezar rutina/ })).toBeTruthy();
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.getByRole('button', { name: /Empezar rutina/ })).toBeTruthy();
  expect(screen.queryByText('Ya la hiciste hoy.')).toBeNull();
});
