import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/preact';
import { totalDistance, seriesMeters } from '../../src/web/screens/NuevoEntreno';

const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
const exApi = vi.fn(async (_path: string) => [
  {
    id: 'fx_Rope_Jumping',
    name: 'Salto con cuerda',
    muscle_groups: ['pantorrilla'],
    place: 'casa',
    images: ['/ex/Rope_Jumping/0.jpg', '/ex/Rope_Jumping/1.jpg'],
  },
]);
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (exApi as any)(...a), apiFetch: vi.fn() }));

import { NuevoEntreno } from '../../src/web/screens/NuevoEntreno';
import { CheckIn } from '../../src/web/screens/CheckIn';
import { ExerciseImages } from '../../src/web/components/ExerciseImages';

import { localDb } from '../../src/web/db/local';

beforeEach(async () => {
  window.history.replaceState(null, '', '/entreno/nuevo');
  localStorage.clear();
  save.mockClear();
  exApi.mockReset();
  exApi.mockResolvedValue([
    {
      id: 'fx_Rope_Jumping',
      name: 'Salto con cuerda',
      muscle_groups: ['pantorrilla'],
      place: 'casa',
      images: ['/ex/Rope_Jumping/0.jpg', '/ex/Rope_Jumping/1.jpg'],
    },
  ]);
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('metros de una serie = reps × largos × largo de alberca', () => {
  expect(seriesMeters(6, 4, 25)).toBe(600);
  expect(seriesMeters(4, 1, 50)).toBe(200);
  expect(
    totalDistance([
      { reps: 6, distance_m: 100 },
      { reps: 4, distance_m: 50 },
    ]),
  ).toBe(800);
});

const setVal = (label: string, v: string) => fireEvent.input(screen.getByLabelText(label), { target: { value: v } });

it('natación rápida: largos → metros con alberca de 25 m y esfuerzo por botones', async () => {
  render(<NuevoEntreno />);
  setVal('Duración (min)', '52');
  setVal('Tiempo nadando (min)', '43');
  setVal('Largos', '80');
  expect((screen.getByLabelText('Metros') as HTMLInputElement).value).toBe('2000');
  setVal('SWOLF', '41');
  fireEvent.click(screen.getByRole('radio', { name: /Duro/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'workout',
      expect.objectContaining({
        kind: 'swim',
        duration_min: 52,
        moving_min: 43,
        distance_m: 2000,
        swolf: 41,
        rpe: 7,
        stroke: 'crol',
        local_date: expect.any(String),
        id: expect.any(String),
      }),
    ),
  );
});

it('si escribes metros (del reloj) se calculan los largos y vueltas', () => {
  render(<NuevoEntreno />);
  setVal('Metros', '1500');
  expect((screen.getByLabelText('Largos') as HTMLInputElement).value).toBe('60');
  expect((screen.getByLabelText('Vueltas') as HTMLInputElement).value).toBe('30');
});

it('5 vueltas de crol con alberca de 25 m actualiza largos/metros y guarda sin tiempo manual usando el estimado', async () => {
  render(<NuevoEntreno />);
  setVal('Vueltas', '5');
  expect((screen.getByLabelText('Largos') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText('Metros') as HTMLInputElement).value).toBe('250');
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  expect(screen.getByRole('status').textContent).toMatch(/~8 min/);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'workout',
      expect.objectContaining({
        kind: 'swim',
        distance_m: 250,
        duration_min: 8,
        moving_min: null,
        stroke: 'crol',
        rpe: 5,
      }),
    ),
  );
});

it('con alberca de 50 m, 5 vueltas son 10 largos y 500 metros', async () => {
  await localDb.table('profile').put({ id: 'profile', pool_length_m: 50 });
  render(<NuevoEntreno />);
  expect(await screen.findByText(/Alberca de 50 m/)).toBeTruthy();
  setVal('Vueltas', '5');
  expect((screen.getByLabelText('Largos') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText('Metros') as HTMLInputElement).value).toBe('500');
  await localDb.table('profile').delete('profile');
});

it('si escribes duración manual manda sobre el estimado', async () => {
  render(<NuevoEntreno />);
  setVal('Vueltas', '5');
  setVal('Duración (min)', '12');
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'workout',
      expect.objectContaining({
        distance_m: 250,
        duration_min: 12,
        moving_min: null,
        rpe: 5,
      }),
    ),
  );
});

it('natación sin duración ni vueltas/largos muestra error y no guarda', async () => {
  render(<NuevoEntreno />);
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  expect(await screen.findByText('Escribe los minutos o las vueltas/largos que nadaste.')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

it('series: estima duración al agregar series sin escribir minutos', async () => {
  render(<NuevoEntreno />);
  fireEvent.click(screen.getByRole('tab', { name: 'Series' }));
  fireEvent.click(screen.getByRole('button', { name: 'Agregar 6×100' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Descanso 20 s, serie 1' }));
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'workout',
      expect.objectContaining({
        kind: 'swim',
        distance_m: 600,
        duration_min: 16,
        moving_min: null,
        rpe: 5,
      }),
    ),
  );
});

it('sin elegir esfuerzo no guarda y lo explica', async () => {
  render(<NuevoEntreno />);
  setVal('Duración (min)', '30');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  expect(await screen.findByText('Elige qué tan duro fue.')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

it('series: botón 6×100 y serie propia en largos, con descanso por botones', async () => {
  render(<NuevoEntreno />);
  fireEvent.click(screen.getByRole('tab', { name: 'Series' }));
  setVal('Duración (min)', '45');
  fireEvent.click(screen.getByRole('button', { name: 'Agregar 6×100' }));
  expect((screen.getByLabelText('Largos por repetición, serie 1') as HTMLInputElement).value).toBe('4');
  fireEvent.click(screen.getByRole('radio', { name: 'Descanso 20 s, serie 1' }));
  fireEvent.click(screen.getByRole('button', { name: 'Agregar serie' }));
  setVal('Repeticiones, serie 2', '4');
  setVal('Largos por repetición, serie 2', '2');
  expect(document.querySelector('.total')!.textContent).toMatch(/Total: 800 m/);
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('workout', expect.objectContaining({ distance_m: 800, rpe: 5 })),
  );
  const sets = save.mock.calls.filter((c: any[]) => c[0] === 'swim_set').map((c: any[]) => c[1]);
  expect(sets).toEqual([
    expect.objectContaining({ ord: 1, reps: 6, distance_m: 100, rest_s: 20 }),
    expect.objectContaining({ ord: 2, reps: 4, distance_m: 50, rest_s: null }),
  ]);
});

it('con alberca de 50 m los botones se ajustan y 8×25 no se ofrece', async () => {
  const { localDb } = await import('../../src/web/db/local');
  await localDb.table('profile').put({ id: 'profile', pool_length_m: 50 });
  render(<NuevoEntreno />);
  fireEvent.click(screen.getByRole('tab', { name: 'Series' }));
  expect(await screen.findByText(/Alberca de 50 m/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Agregar 4×50' }));
  expect((screen.getByLabelText('Largos por repetición, serie 1') as HTMLInputElement).value).toBe('1');
  expect(screen.queryByRole('button', { name: 'Agregar 8×25' })).toBeNull();
  await localDb.table('profile').delete('profile');
});

it('check-in con peso guarda wellness y body_metric', async () => {
  render(<CheckIn detailed />);
  for (const [name, v] of [
    ['Calidad del sueño', '3'],
    ['Fatiga', '4'],
    ['Estrés', '2'],
    ['Dolor muscular', '5'],
  ]) {
    fireEvent.click(screen.getByRole('radio', { name: `${name}: ${v}` }));
  }
  fireEvent.input(screen.getByLabelText('Horas que marca mi reloj (opcional)'), { target: { value: '7.25' } });
  fireEvent.input(screen.getByLabelText('Peso (kg, opcional)'), { target: { value: '79.8' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'wellness',
      expect.objectContaining({
        sleep_quality: 3,
        fatigue: 4,
        stress: 2,
        soreness: 5,
        sleep_h: 7.25,
        local_date: expect.any(String),
      }),
    ),
  );
  expect(save).toHaveBeenCalledWith('body_metric', expect.objectContaining({ weight_kg: 79.8 }));
});

it('check-in sin peso no crea body_metric', async () => {
  render(<CheckIn detailed />);
  fireEvent.click(screen.getByRole('radio', { name: 'Fatiga: 2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('wellness', expect.anything()));
  expect(save.mock.calls.some((c: any[]) => c[0] === 'body_metric')).toBe(false);
});

it('check-in guarda dolor por región', async () => {
  render(<CheckIn detailed />);
  fireEvent.input(screen.getByLabelText('Hombro derecho'), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'wellness',
      expect.objectContaining({ pain_regions: JSON.stringify([{ region: 'hombro_der', level: 4 }]) }),
    ),
  );
});

it('check-in: hora de dormir y despertar calculan las horas de sueño', async () => {
  render(<CheckIn detailed />);
  fireEvent.input(screen.getByLabelText('Me dormí a las'), { target: { value: '23:30' } });
  fireEvent.input(screen.getByLabelText('Desperté a las'), { target: { value: '06:45' } });
  expect(screen.getByText('Dormiste 7 h 15 min')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'wellness',
      expect.objectContaining({ bed_time: '23:30', wake_time: '06:45', sleep_h: 7.25 }),
    ),
  );
});

it('check-in: las horas que marca el reloj mandan sobre el cálculo', async () => {
  render(<CheckIn detailed />);
  fireEvent.input(screen.getByLabelText('Me dormí a las'), { target: { value: '23:30' } });
  fireEvent.input(screen.getByLabelText('Desperté a las'), { target: { value: '06:45' } });
  fireEvent.input(screen.getByLabelText('Horas que marca mi reloj (opcional)'), { target: { value: '6.8' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('wellness', expect.objectContaining({ sleep_h: 6.8, bed_time: '23:30' })),
  );
});

it('ejercicios: filtra por lugar, muestra fotos y guarda las series', async () => {
  render(<NuevoEntreno />);
  fireEvent.click(screen.getByRole('tab', { name: 'Ejercicios' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Casa' }));
  await waitFor(() => expect(exApi).toHaveBeenCalledWith('/api/exercises?q=&place=casa'));
  const pick = await screen.findByRole('button', { name: /Salto con cuerda/ });
  expect(pick.querySelector('img')!.getAttribute('src')).toBe('/ex/Rope_Jumping/0.jpg');
  fireEvent.click(pick);
  expect(screen.getByRole('img', { name: 'Animación de Salto con cuerda' })).toBeTruthy();
  setVal('Duración (min)', '20');
  fireEvent.input(screen.getByLabelText('Reps Salto con cuerda 1'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'gym_set',
      expect.objectContaining({ exercise_id: 'fx_Rope_Jumping', reps: 100, ord: 1 }),
    ),
  );
});

it('ejercicios sin conexión usa la caché local filtrando por texto y lugar', async () => {
  await localDb.exercises.bulkPut([
    { id: 'e1', name: 'Remo con liga', muscle_groups: ['espalda'], place: 'ligas', images: [] },
    { id: 'e2', name: 'Press con mancuerna', muscle_groups: ['pecho'], place: 'mancuernas', images: [] },
  ]);
  exApi.mockRejectedValue(new TypeError('offline'));

  render(<NuevoEntreno />);
  fireEvent.click(screen.getByRole('tab', { name: 'Ejercicios' }));
  expect(await screen.findByText(/Sin conexión: mostrando ejercicios guardados/)).toBeTruthy();
  expect(screen.getByRole('button', { name: /Remo con liga/ })).toBeTruthy();

  fireEvent.click(screen.getByRole('radio', { name: 'Mancuernas' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: /Remo con liga/ })).toBeNull());
  expect(screen.getByRole('button', { name: /Press con mancuerna/ })).toBeTruthy();
});

it('Nuevo entreno permite elegir "En casa" y guarda activity casa con kind gym', async () => {
  render(<NuevoEntreno />);
  fireEvent.click(screen.getByRole('tab', { name: 'En casa' }));
  const pick = await screen.findByRole('button', { name: /Salto con cuerda/ });
  fireEvent.click(pick);
  setVal('Duración (min)', '20');
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('workout', expect.objectContaining({ kind: 'gym', activity: 'casa' })),
  );
});

it('borrador de casa abre pestaña En casa, prellena peso, deja RIR vacío y guarda activity casa', async () => {
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      date: '2026-12-10',
      suggestionId: 's1',
      workout: {
        kind: 'gym',
        activity: 'casa',
        template_id: 'gym_casa_fuerza_core',
        title: 'Fuerza en casa',
        focus: 'casa',
        estimated_duration_min: 30,
        target_rpe: 5,
        rationale_es: 'ok',
        gym_exercises: [
          {
            exercise_id: 'fx_Dumbbell_Squat',
            name: 'Sentadilla con mancuernas',
            images: [],
            sets: 2,
            reps: 10,
            rir: 2,
            rest_s: 60,
            weight_kg: 10,
          },
        ],
      },
    },
  });
  window.history.replaceState(null, '', '/entreno/nuevo?draft=1');
  render(<NuevoEntreno />);
  expect(await screen.findByText(/Cargado desde tu sugerencia/)).toBeTruthy();
  expect(screen.getByRole('tab', { name: 'En casa' }).getAttribute('aria-selected')).toBe('true');
  expect((screen.getByLabelText('Kg cada una, Sentadilla con mancuernas 1') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText('RIR Sentadilla con mancuernas 1') as HTMLInputElement).value).toBe('');

  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('workout', expect.objectContaining({ kind: 'gym', activity: 'casa' })),
  );
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('gym_set', expect.objectContaining({ weight_kg: 10, rir: null })),
  );
  window.history.replaceState(null, '', '/entreno/nuevo');
});

it('«Usar este entreno» conserva calentamiento e intervalos con sus segundos', async () => {
  const t = (exercise_id: string, name: string, work_s: number) => ({
    exercise_id,
    name,
    images: [],
    place: 'casa',
    work_s,
    rest_s: 10,
  });
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      date: '2026-12-10',
      suggestionId: 's1',
      workout: {
        kind: 'gym',
        activity: 'casa',
        template_id: 't',
        title: 'Fuerza y cuerda',
        focus: 'casa',
        estimated_duration_min: 45,
        target_rpe: 7,
        rationale_es: 'ok',
        warmup_block: { duration_min: 1, exercises: [t('fx_Dead_Bug', 'Bicho muerto', 50)] },
        gym_exercises: [
          {
            exercise_id: 'fx_Dumbbell_Squat',
            name: 'Sentadilla con mancuernas',
            images: [],
            sets: 1,
            reps: 10,
            rir: 2,
            rest_s: 60,
            weight_kg: 10,
          },
        ],
        cardio_block: {
          ...t('fx_Rope_Jumping', 'Salto con cuerda', 30),
          duration_min: 2,
          rounds: 2,
          level: 2,
          impact: true,
        },
      },
    },
  });
  window.history.replaceState(null, '', '/entreno/nuevo?draft=1');
  render(<NuevoEntreno />);
  expect(((await screen.findByLabelText('Segundos Bicho muerto 1')) as HTMLInputElement).value).toBe('50');
  expect(screen.queryByLabelText('Reps Bicho muerto 1')).toBeNull();
  fireEvent.input(screen.getByLabelText('Segundos Salto con cuerda 3'), { target: { value: '25' } });
  fireEvent.input(screen.getByLabelText('Segundos Salto con cuerda 4'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  const sets = () => (save.mock.calls as any[][]).filter((c) => c[0] === 'gym_set').map((c) => c[1]);
  await waitFor(() => expect(sets()).toHaveLength(3));
  expect(sets()).toEqual([
    expect.objectContaining({
      ord: 1,
      exercise_id: 'fx_Dead_Bug',
      block: 'calentamiento',
      duration_s: 50,
      reps: null,
      weight_kg: null,
      rir: null,
    }),
    expect.objectContaining({ ord: 2, exercise_id: 'fx_Dumbbell_Squat', reps: 10, weight_kg: 10 }),
    expect.objectContaining({
      ord: 3,
      exercise_id: 'fx_Rope_Jumping',
      block: 'cardio',
      duration_s: 25,
      rounds: 2,
      reps: null,
    }),
  ]);
  expect('block' in sets()[1]).toBe(false);
  window.history.replaceState(null, '', '/entreno/nuevo');
});

it('?tab=caminata&dur=40 abre Otro/Caminata con duración 40 y ?tab=gym abre Ejercicios', async () => {
  window.history.replaceState(null, '', '/entreno/nuevo?tab=caminata&dur=40');
  const { unmount } = render(<NuevoEntreno />);
  expect(screen.getByRole('tab', { name: 'Otro' }).getAttribute('aria-selected')).toBe('true');
  expect((screen.getByRole('radio', { name: 'Caminata' }) as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText('Duración (min)') as HTMLInputElement).value).toBe('40');
  unmount();

  window.history.replaceState(null, '', '/entreno/nuevo?tab=gym');
  render(<NuevoEntreno />);
  expect(screen.getByRole('tab', { name: 'Ejercicios' }).getAttribute('aria-selected')).toBe('true');
  window.history.replaceState(null, '', '/entreno/nuevo');
});

it('?tab=otro&act=futbol abre Otro/Fútbol y guarda kind other, activity futbol', async () => {
  window.history.replaceState(null, '', '/entreno/nuevo?tab=otro&act=futbol&dur=60');
  render(<NuevoEntreno />);
  expect(screen.getByRole('tab', { name: 'Otro' }).getAttribute('aria-selected')).toBe('true');
  expect((screen.getByRole('radio', { name: 'Fútbol' }) as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText('Duración (min)') as HTMLInputElement).value).toBe('60');
  fireEvent.click(screen.getByRole('radio', { name: /Duro/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'workout',
      expect.objectContaining({ kind: 'other', activity: 'futbol', duration_min: 60 }),
    ),
  );
  window.history.replaceState(null, '', '/entreno/nuevo');
});

it('filtro Gimnasio sin conexión incluye barra, máquinas y poleas', async () => {
  await localDb.exercises.bulkPut([
    { id: 'e_b', name: 'Press barra', muscle_groups: ['pecho'], place: 'barra', images: [] },
    { id: 'e_m', name: 'Prensa', muscle_groups: ['cuádriceps'], place: 'maquinas', images: [] },
    { id: 'e_p', name: 'Face pull', muscle_groups: ['hombro'], place: 'poleas', images: [] },
    { id: 'e_c', name: 'Plancha', muscle_groups: ['core'], place: 'casa', images: [] },
  ]);
  exApi.mockRejectedValue(new TypeError('offline'));

  render(<NuevoEntreno />);
  fireEvent.click(screen.getByRole('tab', { name: 'Ejercicios' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Gimnasio' }));
  expect(await screen.findByRole('button', { name: /Press barra/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Prensa/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Face pull/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Plancha/ })).toBeNull();
});

it('pestaña En casa con perfil solo ligas oculta Gimnasio/Mancuernas y filtra ejercicios al equipo de casa', async () => {
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify({
      activities: ['casa'],
      equipment: { natacion: [], gimnasio: [], casa: ['ligas'] },
      week: [],
      onboarding_state: 'done',
      updated_at: 'x',
    }),
  );
  exApi.mockResolvedValue([
    { id: 'e_casa', name: 'Plancha', muscle_groups: ['core'], place: 'casa', images: [] },
    { id: 'e_liga', name: 'Remo con liga', muscle_groups: ['espalda'], place: 'ligas', images: [] },
    { id: 'e_barra', name: 'Sentadilla con barra', muscle_groups: ['cuádriceps'], place: 'barra', images: [] },
  ]);

  render(<NuevoEntreno />);
  fireEvent.click(screen.getByRole('tab', { name: 'En casa' }));
  expect(await screen.findByRole('button', { name: /Remo con liga/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Plancha/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Sentadilla con barra/ })).toBeNull();
  expect(screen.queryByRole('radio', { name: 'Gimnasio' })).toBeNull();
  expect(screen.queryByRole('radio', { name: 'Mancuernas' })).toBeNull();
  localStorage.clear();
});

it('búsqueda de ejercicios hace debounce de 250 ms y reutiliza caché en memoria por query normalizada', async () => {
  render(<NuevoEntreno />);
  fireEvent.click(screen.getByRole('tab', { name: 'Ejercicios' }));
  await waitFor(() => expect(exApi).toHaveBeenCalledWith('/api/exercises?q='));
  exApi.mockClear();

  const search = screen.getByLabelText('Buscar ejercicio');
  fireEvent.input(search, { target: { value: 'r' } });
  fireEvent.input(search, { target: { value: 're' } });
  fireEvent.input(search, { target: { value: '  Remo  ' } });
  expect(exApi).not.toHaveBeenCalled();

  await waitFor(() => expect(exApi).toHaveBeenCalledTimes(1));
  expect(exApi).toHaveBeenCalledWith('/api/exercises?q=remo');

  // Volver a "" y luego "REMO" usa caché sin disparar más requests
  fireEvent.input(search, { target: { value: '' } });
  fireEvent.input(search, { target: { value: 'REMO' } });
  await new Promise((r) => setTimeout(r, 320));
  expect(exApi).toHaveBeenCalledTimes(1);
});

it('ExerciseImages pausa el intervalo cuando IntersectionObserver indica fuera de viewport y limpia al desmontar', () => {
  vi.useFakeTimers();
  let ioCb: ((entries: { isIntersecting: boolean }[]) => void) | null = null;
  const disconnect = vi.fn();
  const observe = vi.fn();
  const origIO = (globalThis as any).IntersectionObserver;
  (globalThis as any).IntersectionObserver = class {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      ioCb = cb;
    }
    observe = observe;
    disconnect = disconnect;
  };
  try {
    const { container, unmount } = render(<ExerciseImages name="Remo" images={['/ex/a/0.jpg', '/ex/a/1.jpg']} />);
    expect(observe).toHaveBeenCalledTimes(1);
    const imgs = () => Array.from(container.querySelectorAll('img')).map((img) => img.className);
    expect(imgs()).toEqual(['on', '']);

    // Sale del viewport -> se pausa
    act(() => {
      ioCb?.([{ isIntersecting: false }]);
    });
    act(() => {
      vi.advanceTimersByTime(3300);
    });
    expect(imgs()).toEqual(['on', '']);

    // Vuelve al viewport -> reanuda alternancia
    act(() => {
      ioCb?.([{ isIntersecting: true }]);
    });
    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(imgs()).toEqual(['', 'on']);

    act(() => {
      unmount();
    });
    expect(disconnect).toHaveBeenCalledTimes(1);
  } finally {
    (globalThis as any).IntersectionObserver = origIO;
    vi.useRealTimers();
  }
});

it('abre en lo que entrena la persona y respeta lo que pida la URL', async () => {
  const { TP_CACHE_KEY } = await import('../../src/web/training-profile');
  const { defaultTrainingProfile } = await import('../../src/shared/training-profile');
  const base = defaultTrainingProfile();
  const cache = (activity: string) =>
    localStorage.setItem(
      TP_CACHE_KEY,
      JSON.stringify({
        ...base,
        activities: [activity],
        week: base.week.map(() => ({ activity, minutes: 30, coach: false })),
        onboarding_state: 'done',
        updated_at: 'x',
      }),
    );
  const selected = () => screen.getByRole('tab', { selected: true }).textContent;
  cache('gimnasio');
  const a = render(<NuevoEntreno />);
  expect(selected()).toBe('Ejercicios');
  a.unmount();
  cache('caminata');
  const b = render(<NuevoEntreno />);
  expect(selected()).toBe('Otro');
  b.unmount();
  window.history.replaceState(null, '', '/entreno/nuevo?tab=casa');
  render(<NuevoEntreno />);
  expect(selected()).toBe('En casa');
});

it('peso estimado en el registro: solo es ayuda y no se guarda si no se escribe', async () => {
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      date: '2026-12-10',
      suggestionId: null,
      workout: {
        kind: 'gym',
        activity: 'casa',
        template_id: 't',
        title: 'Fuerza',
        focus: 'casa',
        estimated_duration_min: 30,
        target_rpe: 5,
        rationale_es: 'ok',
        gym_exercises: [
          {
            exercise_id: 'fx_Dumbbell_Squat',
            name: 'Sentadilla con mancuernas',
            images: [],
            sets: 1,
            reps: 10,
            rir: 2,
            rest_s: 60,
            weight_kg: null,
            est_weight_kg: 12,
          },
        ],
      },
    },
  });
  window.history.replaceState(null, '', '/entreno/nuevo?draft=1');
  save.mockClear();
  render(<NuevoEntreno />);
  const kg = (await screen.findByLabelText('Kg cada una, Sentadilla con mancuernas 1')) as HTMLInputElement;
  expect(kg.value).toBe('');
  expect(kg.placeholder).toBe('~12 kg');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'gym_set',
      expect.objectContaining({ exercise_id: 'fx_Dumbbell_Squat', weight_kg: null }),
    ),
  );
  window.history.replaceState(null, '', '/entreno/nuevo');
});

// ---- Guardar una sola vez y no perder lo escrito ----
const openGym = async (url = '/entreno/nuevo?tab=gym') => {
  window.history.replaceState(null, '', url);
  const v = render(<NuevoEntreno />);
  fireEvent.click(await screen.findByRole('button', { name: /Salto con cuerda/ }));
  setVal('Duración (min)', '20');
  setVal('Reps Salto con cuerda 1', '100');
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  return v;
};
const DRAFT = 'brazada.workout_form_draft';
const saveBtn = () => screen.getByRole('button', { name: 'Guardar entreno' });

it('dos toques en Guardar dejan un solo entreno', async () => {
  const onDone = vi.fn();
  window.history.replaceState(null, '', '/entreno/nuevo?tab=gym');
  render(<NuevoEntreno onDone={onDone} />);
  fireEvent.click(await screen.findByRole('button', { name: /Salto con cuerda/ }));
  setVal('Duración (min)', '20');
  setVal('Reps Salto con cuerda 1', '100');
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  const b = saveBtn();
  b.click();
  b.click();
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save.mock.calls.filter((c: any[]) => c[0] === 'workout')).toHaveLength(1);
  expect(onDone).toHaveBeenCalledTimes(1);
});

it('si falla una serie no queda un entreno a medias, avisa y se puede reintentar', async () => {
  // Se carga antes: esperar otra cosa dentro de la transacción la cerraría.
  const { save: realSave } = await vi.importActual<any>('../../src/web/db/local');
  let calls = 0;
  save.mockImplementation((async (...a: any[]) => {
    if (++calls === 2) throw new Error('sin espacio');
    return realSave(...a);
  }) as any);
  try {
    await openGym();
    fireEvent.click(saveBtn());
    expect(await screen.findByText(/No se pudo guardar el entreno/)).toBeTruthy();
    expect(await localDb.table('workout').count()).toBe(0);
    expect(await localDb.outbox.count()).toBe(0);
    fireEvent.click(saveBtn());
    await waitFor(async () => expect(await localDb.table('workout').count()).toBe(1));
    expect(await localDb.table('gym_set').count()).toBe(1);
  } finally {
    save.mockImplementation(async () => {});
  }
});

it('una serie sin repeticiones se avisa y no se guarda', async () => {
  await openGym();
  fireEvent.click(screen.getByRole('button', { name: /^Otra serie/ }));
  setVal('Reps Salto con cuerda 2', '');
  expect(screen.getByText('1 serie sin repeticiones no se guardará.')).toBeTruthy();
  fireEvent.click(saveBtn());
  await waitFor(() => expect(save.mock.calls.filter((c: any[]) => c[0] === 'gym_set')).toHaveLength(1));
});

it('salir y volver recupera lo escrito; guardar lo olvida', async () => {
  const v = await openGym();
  v.unmount();
  window.history.replaceState(null, '', '/entreno/nuevo');
  const second = render(<NuevoEntreno />);
  expect(await screen.findByText(/Recuperamos lo que habías escrito/)).toBeTruthy();
  expect((screen.getByLabelText('Reps Salto con cuerda 1') as HTMLInputElement).value).toBe('100');
  expect((screen.getByLabelText('Duración (min)') as HTMLInputElement).value).toBe('20');
  fireEvent.click(saveBtn());
  await waitFor(() => expect(save).toHaveBeenCalledWith('gym_set', expect.objectContaining({ reps: 100 })));
  await waitFor(() => expect(localStorage.getItem(DRAFT)).toBeNull());
  second.unmount();
});

it('«Empezar de cero» borra lo recuperado', async () => {
  (await openGym()).unmount();
  render(<NuevoEntreno />);
  fireEvent.click(await screen.findByRole('button', { name: 'Empezar de cero' }));
  await waitFor(() => expect(screen.queryByLabelText('Reps Salto con cuerda 1')).toBeNull());
  expect((screen.getByLabelText('Duración (min)') as HTMLInputElement).value).toBe('');
  expect(localStorage.getItem(DRAFT)).toBeNull();
});

it('registrar otro ejercicio desde su ficha lo suma a lo que se estaba escribiendo', async () => {
  (await openGym()).unmount();
  await localDb.exercises.put({
    id: 'e1',
    name: 'Remo con liga',
    muscle_groups: ['espalda'],
    place: 'ligas',
    images: [],
  } as any);
  window.history.replaceState(null, '', '/entreno/nuevo?tab=gym&ejercicio=e1');
  render(<NuevoEntreno />);
  expect(await screen.findByLabelText('Reps Remo con liga 2')).toBeTruthy();
  expect((screen.getByLabelText('Reps Salto con cuerda 1') as HTMLInputElement).value).toBe('100');
});

it('lo escrito no aparece en otra fecha ni sobre una sugerencia distinta', async () => {
  (await openGym()).unmount();
  window.history.replaceState(null, '', '/entreno/nuevo?date=2026-12-01');
  const other = render(<NuevoEntreno />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(screen.queryByText(/Recuperamos/)).toBeNull();
  other.unmount();
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      workout: {
        kind: 'gym',
        title: 'Sugerida',
        estimated_duration_min: 33,
        target_rpe: 5,
        gym_exercises: [{ exercise_id: 'e9', name: 'Press', images: [], sets: 1, reps: 8, rir: 2, rest_s: 60 }],
      },
    },
  });
  window.history.replaceState(null, '', '/entreno/nuevo?draft=1');
  render(<NuevoEntreno />);
  expect(await screen.findByLabelText('Reps Press 1')).toBeTruthy();
  expect(screen.queryByText(/Recuperamos/)).toBeNull();
});

it('abrir sin tocar nada no deja borrador', async () => {
  window.history.replaceState(null, '', '/entreno/nuevo?tab=caminata&dur=40');
  render(<NuevoEntreno />);
  await waitFor(() => expect((screen.getByLabelText('Duración (min)') as HTMLInputElement).value).toBe('40'));
  expect(localStorage.getItem(DRAFT)).toBeNull();
});

it('si cambió la alberca, los metros recuperados se recalculan desde los largos', async () => {
  const v = render(<NuevoEntreno />);
  setVal('Largos', '20');
  v.unmount();
  await localDb.table('profile').put({ id: 'profile', pool_length_m: 50 });
  render(<NuevoEntreno />);
  await screen.findByText(/Recuperamos/);
  expect((screen.getByLabelText('Metros') as HTMLInputElement).value).toBe('1000');
});

it('sin semana configurada, el registro abre en lo que la persona dijo que hace', async () => {
  const opens = async (row: object, tab: string) => {
    await localDb.table('profile').put({ id: 'profile', ...row });
    const v = render(<NuevoEntreno />);
    await waitFor(() => expect(screen.getByRole('tab', { selected: true }).textContent).toBe(tab));
    v.unmount();
  };
  await opens({ movement_profile: 'gym' }, 'Ejercicios');
  await opens({ movement_profile: 'sedentario' }, 'Otro');
  await opens({ movement_profile: 'gym', goal: 'rendimiento' }, 'Natación');
  window.history.replaceState(null, '', '/entreno/nuevo?tab=caminata');
  await opens({ movement_profile: 'gym' }, 'Otro');
});

it('al cambiar de alberca, las series de una sugerencia conservan sus metros y las escritas sus largos', async () => {
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      workout: {
        kind: 'swim',
        title: 'Series',
        estimated_duration_min: 30,
        target_rpe: 5,
        swim_blocks: [
          { block: 'principal', reps: 8, distance_m: 100, stroke: 'crol', rest_s: 20, send_off_s: null, equipment: [] },
        ],
      },
    },
  });
  window.history.replaceState(null, '', '/entreno/nuevo?draft=1');
  const v = render(<NuevoEntreno />);
  await screen.findByDisplayValue('4');
  fireEvent.click(screen.getByRole('button', { name: 'Agregar serie' }));
  setVal('Largos por repetición, serie 2', '3');
  v.unmount();
  await localDb.table('profile').put({ id: 'profile', pool_length_m: 50 });
  render(<NuevoEntreno />);
  await screen.findByText(/Recuperamos/);
  expect((screen.getByLabelText('Largos por repetición, serie 1') as HTMLInputElement).value).toBe('2');
  expect((screen.getByLabelText('Largos por repetición, serie 2') as HTMLInputElement).value).toBe('3');
});

it('escribir en otro registro no pisa el que estaba pendiente', async () => {
  (await openGym()).unmount();
  window.history.replaceState(null, '', '/entreno/nuevo?tab=otro&act=carrera');
  const run = render(<NuevoEntreno />);
  await waitFor(() => expect((screen.getByRole('radio', { name: 'Carrera' }) as HTMLInputElement).checked).toBe(true));
  setVal('Duración (min)', '25');
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  fireEvent.click(saveBtn());
  await waitFor(() => expect(save).toHaveBeenCalledWith('workout', expect.objectContaining({ activity: 'carrera' })));
  run.unmount();
  window.history.replaceState(null, '', '/entreno/nuevo?tab=gym');
  render(<NuevoEntreno />);
  expect(((await screen.findByLabelText('Reps Salto con cuerda 1')) as HTMLInputElement).value).toBe('100');
});

it('pedir carrera no abre la caminata que quedó pendiente', async () => {
  window.history.replaceState(null, '', '/entreno/nuevo?tab=otro&act=caminata');
  const v = render(<NuevoEntreno />);
  setVal('Duración (min)', '20');
  v.unmount();
  window.history.replaceState(null, '', '/entreno/nuevo?tab=otro&act=carrera');
  render(<NuevoEntreno />);
  await waitFor(() => expect((screen.getByRole('radio', { name: 'Carrera' }) as HTMLInputElement).checked).toBe(true));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(screen.queryByText(/Recuperamos/)).toBeNull();
  expect((screen.getByLabelText('Duración (min)') as HTMLInputElement).value).toBe('');
});

it('lo que se cambia tras recuperar también queda guardado', async () => {
  (await openGym()).unmount();
  const v = render(<NuevoEntreno />);
  await screen.findByText(/Recuperamos/);
  fireEvent.click(screen.getByRole('tab', { name: 'En casa' }));
  v.unmount();
  window.history.replaceState(null, '', '/entreno/nuevo');
  render(<NuevoEntreno />);
  await screen.findByText(/Recuperamos/);
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('En casa');
});

it('el nombre de la rutina se conserva al recuperar el registro desde el botón normal', async () => {
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      date: '2026-12-10',
      suggestionId: null,
      workout: {
        kind: 'gym',
        activity: 'casa',
        template_id: 't',
        title: 'Pecho y tríceps',
        focus: 'x',
        estimated_duration_min: 30,
        target_rpe: 5,
        rationale_es: '',
        gym_exercises: [
          {
            exercise_id: 'fx_Dumbbell_Squat',
            name: 'Sentadilla con mancuernas',
            images: [],
            sets: 1,
            reps: 10,
            rir: 2,
            rest_s: 60,
            weight_kg: 10,
          },
        ],
      },
    },
  });
  window.history.replaceState(null, '', '/entreno/nuevo?draft=1');
  const v = render(<NuevoEntreno />);
  fireEvent.input(await screen.findByLabelText('Reps Sentadilla con mancuernas 1'), { target: { value: '9' } });
  await new Promise((r) => setTimeout(r, 700));
  v.unmount();
  window.history.replaceState(null, '', '/entreno/nuevo');
  render(<NuevoEntreno />);
  expect(((await screen.findByLabelText('Reps Sentadilla con mancuernas 1')) as HTMLInputElement).value).toBe('9');
  fireEvent.click(screen.getByRole('radio', { name: /Moderado/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('workout', expect.objectContaining({ title: 'Pecho y tríceps', notes: null })),
  );
});
