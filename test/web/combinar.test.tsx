import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { useState } from 'preact/hooks';

const apiJson = vi.fn();
const apiFetch = vi.fn();
vi.mock('../../src/web/api', () => ({
  apiJson: (...a: unknown[]) => apiJson(...a),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { SugerenciaEntreno, buildLocalFallback } from '../../src/web/screens/SugerenciaEntreno';
import { localCardioSessions } from '../../src/web/local-context';
import { Plan } from '../../src/web/screens/Plan';
import { TrainingProfileForm } from '../../src/web/components/TrainingProfileForm';
import { todayLocal } from '../../src/web/today';
import { addDays } from '../../src/shared/dates';
import { mondayOf } from '../../src/shared/tdee';
import { defaultTrainingProfile, weekdayIndex, type DayPlanEntry } from '../../src/shared/training-profile';

const READY = {
  sleep_h: null,
  hooper: null,
  acwr: null,
  acute_7d: 0,
  chronic_28d: 0,
  pain: [],
  high_rpe_streak: 0,
  gym_upper_push_yesterday: false,
  last_workout: null,
  median_swim_m: null,
  has_gym_history: true,
};
const CONSTR = { codes: [], labels_es: [], volume_factor: 1, rpe_max: 9, biofeedback_notes: [] };
const timed = (exercise_id: string, name: string, work_s: number, rest_s: number) => ({
  exercise_id,
  name,
  images: [`/ex/${exercise_id}/0.jpg`, `/ex/${exercise_id}/1.jpg`],
  place: 'casa',
  work_s,
  rest_s,
});
const WARM = { duration_min: 5, exercises: [timed('fx_Dead_Bug', 'Bicho muerto', 50, 10)] };
const ROPE = {
  ...timed('fx_Rope_Jumping', 'Salto con cuerda', 20, 40),
  duration_min: 8,
  rounds: 8,
  level: 0,
  impact: true,
};
const gymW = (extra: object = {}) => ({
  kind: 'gym',
  template_id: 't',
  title: 'Fuerza',
  focus: 'x',
  estimated_duration_min: 45,
  target_rpe: 6,
  rationale_es: 'ok',
  activity: 'gimnasio',
  gym_exercises: [{ exercise_id: 'ex_plancha', name: 'Plancha', images: [], sets: 3, reps: 40, rir: 2, rest_s: 45 }],
  warmup_block: WARM,
  ...extra,
});
const day = (o: Partial<DayPlanEntry> = {}): DayPlanEntry => ({
  activity: 'gimnasio',
  minutes: 45,
  coach: false,
  ...o,
});
const getRes = (workout: object | null, plan = day()) => ({
  date: todayLocal(),
  pool_length_m: 25,
  has_checkin: false,
  readiness: READY,
  constraints: CONSTR,
  today_plan: plan,
  training_configured: true,
  training_activities: ['gimnasio', 'natacion'],
  suggestion: workout && { id: 's1', for_date: todayLocal(), accepted: null, source: 'ai', created_at: 'x', workout },
});
const postRes = (workout: object) => ({ ...getRes(null), id: 's2', source: 'ai', accepted: null, workout });
const bodies = () =>
  apiJson.mock.calls
    .filter((c) => c[0] === '/api/suggestions/workout' && c[1]?.method === 'POST')
    .map((c) => JSON.parse(c[1].body));
const profile = (week: DayPlanEntry[]) => ({
  ...defaultTrainingProfile(),
  activities: ['gimnasio', 'natacion'],
  week,
  onboarding_state: 'done',
  updated_at: 'x',
});
const update = async () => fireEvent.click(await screen.findByRole('button', { name: 'Actualizar sugerencia' }));
const radio = (name: string) => screen.getByRole('radio', { name }) as HTMLInputElement;

beforeEach(async () => {
  apiJson.mockReset();
  apiFetch.mockReset();
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  window.history.replaceState(null, '', '/entreno/sugerido');
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

it('el primer POST no lleva combine; elegir Cuerda o Nada sí', async () => {
  apiJson
    .mockResolvedValueOnce(getRes(null))
    .mockResolvedValue(postRes(gymW({ combine: 'cuerda', cardio_block: ROPE })));
  render(<SugerenciaEntreno />);
  await screen.findByText('Fuerza');
  expect(bodies()[0]).not.toHaveProperty('combine');
  fireEvent.click(radio('Cuerda'));
  await update();
  await waitFor(() => expect(bodies()).toHaveLength(2));
  expect(bodies()[1].combine).toBe('cuerda');
  fireEvent.click(radio('Nada'));
  await update();
  await waitFor(() => expect(bodies()).toHaveLength(3));
  expect(bodies()[2].combine).toBe('ninguno');
});

it('«Agregar cuerda» rehace la sesión con un toque y «Otra opción» conserva la combinación', async () => {
  apiJson
    .mockResolvedValueOnce(getRes(gymW()))
    .mockResolvedValue(postRes(gymW({ combine: 'cuerda', cardio_block: ROPE })));
  render(<SugerenciaEntreno />);
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar cuerda' }));
  expect(await screen.findByText('8 × 20 s / 40 s de descanso')).toBeTruthy();
  expect(bodies()[0].combine).toBe('cuerda');
  expect(screen.queryByRole('button', { name: 'Agregar cuerda' })).toBeNull();
  expect(radio('Cuerda').checked).toBe(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Otra opción' }));
  await waitFor(() => expect(bodies()).toHaveLength(2));
  expect(bodies()[1].combine).toBe('cuerda');
});

it('una sesión de pesas fuera del plan conserva su tipo al agregar cuerda o pedir otra', async () => {
  apiJson
    .mockResolvedValueOnce(getRes(gymW(), day({ activity: 'natacion' })))
    .mockResolvedValue(postRes(gymW({ combine: 'cuerda', cardio_block: ROPE })));
  render(<SugerenciaEntreno />);
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar cuerda' }));
  await screen.findByText('8 × 20 s / 40 s de descanso');
  expect(bodies()[0]).toMatchObject({ mode: 'gym', combine: 'cuerda' });
  expect(radio('Gimnasio').checked).toBe(true);
  expect(radio('Cuerda').checked).toBe(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Otra opción' }));
  await waitFor(() => expect(bodies()).toHaveLength(2));
  expect(bodies()[1]).toMatchObject({ mode: 'gym', combine: 'cuerda' });
});

it('sin perfil, «Agregar cuerda» pide ejercicios y no deja elegir a Auto', async () => {
  apiJson
    .mockResolvedValueOnce({
      ...getRes(gymW()),
      training_configured: false,
      training_activities: null,
      today_plan: null,
    })
    .mockResolvedValue({
      ...postRes(gymW({ combine: 'cuerda', cardio_block: ROPE })),
      training_configured: false,
      training_activities: null,
      today_plan: null,
    });
  render(<SugerenciaEntreno />);
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar cuerda' }));
  await waitFor(() => expect(bodies()[0]).toMatchObject({ mode: 'gym', combine: 'cuerda' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Otra opción' }));
  await waitFor(() => expect(bodies()[1]).toMatchObject({ mode: 'gym', combine: 'cuerda' }));
});

it('al reabrir usa la duración de la rutina guardada, no la del plan', async () => {
  const res = getRes(gymW(), day({ minutes: 15 }));
  (res.suggestion as any).duration_min = 45;
  apiJson.mockResolvedValueOnce(res).mockResolvedValue(postRes(gymW()));
  render(<SugerenciaEntreno />);
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar cuerda' }));
  await waitFor(() => expect(bodies()[0]).toMatchObject({ duration_min: 45, combine: 'cuerda' }));
});

it('sin conexión, la rutina guardada conserva su duración y pierde la cuerda si ya hay dolor', async () => {
  await seedOffline();
  await localDb.meta.put({
    key: `suggestion:workout:${todayLocal()}`,
    value: {
      ...getRes(null, day({ minutes: 60 })),
      id: 's1',
      accepted: 1,
      source: 'ai',
      workout: gymW({ combine: 'cuerda', cardio_block: ROPE }),
    },
  });
  await localDb.table('wellness').put({
    id: todayLocal(),
    local_date: todayLocal(),
    pain_regions: JSON.stringify([{ region: 'tobillo_izq', level: 2 }]),
    updated_at: 'x',
  });
  apiJson.mockRejectedValue(new Error('offline'));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/marcaste dolor en la pierna/)).toBeTruthy();
  expect(screen.queryByText('Salto con cuerda')).toBeNull();
  expect(radio('60 min').checked).toBe(true);
});

it('sin conexión y sin perfil, el sustituto respeta el lugar elegido', async () => {
  await seedOffline();
  await localDb.exercises.bulkPut([
    {
      id: 'fx_Bicycling_Stationary',
      name: 'Bicicleta fija',
      muscle_groups: ['cardio'],
      place: 'maquinas',
      images: ['/x.jpg'],
    },
    { id: 'fx_Air_Bike', name: 'Bicicleta abdominal', muscle_groups: ['core'], place: 'casa', images: ['/x.jpg'] },
  ] as any);
  await localDb.meta.put({
    key: `suggestion:workout:${todayLocal()}`,
    value: {
      ...getRes(null),
      training_configured: false,
      training_activities: null,
      today_plan: null,
      id: 's1',
      accepted: 1,
      source: 'ai',
      place: 'casa',
      workout: gymW({ activity: undefined, combine: 'cuerda', cardio_block: ROPE }),
    },
  });
  await localDb.table('wellness').put({
    id: todayLocal(),
    local_date: todayLocal(),
    pain_regions: JSON.stringify([{ region: 'tobillo_izq', level: 2 }]),
    updated_at: 'x',
  });
  apiJson.mockRejectedValue(new Error('offline'));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/no es cardio real/)).toBeTruthy();
  expect(screen.queryByText('Bicicleta fija')).toBeNull();
});

it('una sesión sin cuerda no manda «Nada» salvo que la persona lo haya pedido', async () => {
  apiJson.mockResolvedValueOnce(getRes(gymW(), day({ combine: 'cuerda' }))).mockResolvedValue(postRes(gymW()));
  const r = render(<SugerenciaEntreno />);
  fireEvent.click(await screen.findByRole('button', { name: 'Otra opción' }));
  await waitFor(() => expect(bodies()).toHaveLength(1));
  expect(bodies()[0]).not.toHaveProperty('combine');
  expect(radio('Nada').checked).toBe(true);
  r.unmount();
  apiJson.mockReset();
  const asked = getRes(gymW(), day({ combine: 'cuerda' }));
  (asked.suggestion as any).combine_requested = 'ninguno';
  apiJson.mockResolvedValueOnce(asked).mockResolvedValue(postRes(gymW()));
  render(<SugerenciaEntreno />);
  fireEvent.click(await screen.findByRole('button', { name: 'Otra opción' }));
  await waitFor(() => expect(bodies()).toHaveLength(1));
  expect(bodies()[0].combine).toBe('ninguno');
});

it('con dolor de pierna el botón ofrece cardio sin impacto', async () => {
  const res = getRes(gymW());
  res.readiness = { ...READY, pain: [{ region: 'rodilla_der', level: 2 }] } as any;
  apiJson.mockResolvedValueOnce(res).mockResolvedValue(postRes(gymW()));
  render(<SugerenciaEntreno />);
  const button = await screen.findByRole('button', { name: 'Agregar cardio sin impacto' });
  expect(screen.queryByRole('button', { name: 'Agregar cuerda' })).toBeNull();
  fireEvent.click(button);
  await waitFor(() => expect(bodies()[0].combine).toBe('sin_impacto'));
});

it('sin conexión, dos sesiones del mismo día sin hora se ordenan como en el servidor', async () => {
  for (const id of ['wa', 'wb']) {
    await localDb
      .table('workout')
      .put({ id, local_date: addDays(todayLocal(), -2), kind: 'gym', duration_min: 45, rpe: 6, updated_at: 'x' });
    await localDb.table('gym_set').put({
      id: `${id}1`,
      workout_id: id,
      ord: 1,
      exercise_id: 'fx_Rope_Jumping',
      block: 'cardio',
      duration_s: id === 'wb' ? 25 : 20,
      rounds: 1,
      updated_at: 'x',
    });
  }
  expect((await localCardioSessions(todayLocal())).map((s) => s.seconds[0])).toEqual([25, 20]);
});

it('sin conexión y sin perfil, una sesión de casa usa solo ejercicios de casa', async () => {
  await seedOffline();
  const res = await buildLocalFallback(todayLocal(), { mode: 'casa', duration_min: 45, place: 'cualquiera' });
  const places = new Map((await localDb.exercises.toArray()).map((e) => [e.id, e.place]));
  const ids = [...(res.workout.gym_exercises ?? []), ...(res.workout.warmup_block?.exercises ?? [])].map(
    (e) => e.exercise_id,
  );
  expect(ids.length).toBeGreaterThan(0);
  expect(ids.filter((id) => places.get(id) !== 'casa')).toEqual([]);
});

it('el calentamiento muestra los pasos de cada ejercicio', async () => {
  apiJson.mockResolvedValueOnce(getRes(gymW())).mockResolvedValue(postRes(gymW()));
  render(<SugerenciaEntreno />);
  const steps = await screen.findByRole('list', { name: 'Cómo hacer Bicho muerto' });
  expect(steps.querySelectorAll('li').length).toBeGreaterThanOrEqual(2);
});

it('muestra calentamiento con fotos, pesas, cardio y el motivo del cambio', async () => {
  apiJson.mockResolvedValueOnce(
    getRes(
      gymW({
        combine: 'cuerda',
        cardio_block: {
          ...ROPE,
          exercise_id: 'fx_Air_Bike',
          name: 'Bicicleta abdominal',
          impact: false,
          substitution: 'dolor_pierna',
          notes: 'Sin máquinas, esto no es cardio real: mantiene el movimiento sin impacto.',
        },
      }),
    ),
  );
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('heading', { name: /Calentamiento/ })).toBeTruthy();
  expect(screen.getByLabelText('Video de Bicho muerto')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Pesas' })).toBeTruthy();
  expect(screen.getByText(/marcaste dolor en la pierna/)).toBeTruthy();
  expect(screen.getByText(/no es cardio real/)).toBeTruthy();
});

it('«Combinar con» no aparece en natación ni con entrenador, y pide 30 min', async () => {
  apiJson.mockResolvedValueOnce(getRes(gymW()));
  const r = render(<SugerenciaEntreno />);
  await screen.findByText('Fuerza');
  fireEvent.click(radio('15 min'));
  expect(radio('Cuerda').disabled).toBe(true);
  expect(screen.getByText('Desde 30 min.')).toBeTruthy();
  fireEvent.click(radio('Natación'));
  expect(screen.queryByRole('radio', { name: 'Cuerda' })).toBeNull();
  r.unmount();
  apiJson.mockResolvedValueOnce(
    getRes(
      {
        ...gymW(),
        kind: 'coach',
        gym_exercises: undefined,
        warmup_block: undefined,
        coach: { activity: 'gimnasio', focus_es: 'x' },
      },
      day({ coach: true }),
    ),
  );
  render(<SugerenciaEntreno />);
  await screen.findByText('Fuerza');
  expect(screen.queryByRole('radio', { name: 'Cuerda' })).toBeNull();
});

async function seedOffline() {
  const ex = (id: string, name: string, muscle_groups: string[], place = 'casa') => ({
    id,
    name,
    muscle_groups,
    place,
    images: [`/ex/${id}/0.jpg`],
  });
  await localDb.exercises.bulkPut([
    ex('fx_Rope_Jumping', 'Salto con cuerda', ['cardio']),
    ex('ex_lagartijas', 'Lagartijas', ['pecho']),
    ex('ex_plancha', 'Plancha', ['core']),
    ex('fx_Dead_Bug', 'Bicho muerto', ['core']),
    ex('fx_Bodyweight_Squat', 'Sentadilla sin peso', ['cuádriceps']),
    ex('ex_sentadilla', 'Sentadilla', ['cuádriceps'], 'barra'),
    ex('fx_Inchworm', 'Gusano', ['femoral']),
    ex('fx_Butt_Lift_Bridge', 'Puente', ['glúteo']),
    ex('fx_Glute_Kickback', 'Patada', ['glúteo']),
    ex('fx_Hip_Circles_prone', 'Círculos', ['abductores']),
    ex('ex_remo_mancuerna', 'Remo', ['espalda'], 'mancuernas'),
    ex('ex_press_inclinado', 'Press', ['pecho'], 'mancuernas'),
  ] as any);
  for (const [w, ago] of [
    ['w1', -3],
    ['w2', -6],
  ] as const) {
    await localDb.table('workout').put({
      id: w,
      local_date: addDays(todayLocal(), ago),
      kind: 'gym',
      activity: 'fuerza',
      duration_min: 45,
      rpe: 6,
      updated_at: 'x',
    });
    for (let i = 0; i < 8; i++) {
      await localDb.table('gym_set').put({
        id: `${w}${i}`,
        workout_id: w,
        ord: i,
        exercise_id: 'fx_Rope_Jumping',
        reps: null,
        block: 'cardio',
        duration_s: 20,
        updated_at: 'x',
      });
    }
  }
}

it('sin conexión y con perfil: usa la combinación del plan y el historial local', async () => {
  await seedOffline();
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify(profile(Array.from({ length: 7 }, () => day({ combine: 'cuerda' })))),
  );
  apiJson.mockRejectedValue(new Error('offline'));
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('8 × 25 s / 35 s de descanso')).toBeTruthy();
  expect(screen.getByRole('heading', { name: /Calentamiento/ })).toBeTruthy();
});

it('sin conexión y sin perfil: elegir Cuerda arma los mismos bloques', async () => {
  await seedOffline();
  apiJson
    .mockResolvedValueOnce({
      ...getRes(gymW()),
      training_configured: false,
      training_activities: null,
      today_plan: null,
    })
    .mockRejectedValue(new Error('offline'));
  render(<SugerenciaEntreno />);
  await screen.findByText('Fuerza');
  fireEvent.click(radio('Ejercicios'));
  fireEvent.click(radio('Cuerda'));
  await update();
  expect(await screen.findByText('8 × 25 s / 35 s de descanso')).toBeTruthy();
});

it('sin conexión y sin catálogo guardado no falla', async () => {
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify(profile(Array.from({ length: 7 }, () => day({ combine: 'cuerda' })))),
  );
  apiJson.mockRejectedValue(new Error('offline'));
  render(<SugerenciaEntreno />);
  expect(await screen.findByRole('region', { name: 'Sesión sugerida' })).toBeTruthy();
  expect(screen.queryByText(/de descanso$/)).toBeNull();
});

it('con conexión guarda el catálogo de ejercicios una vez por semana para poder armar rutinas sin red', async () => {
  apiFetch.mockImplementation(async () =>
    Response.json(
      ['ex_plancha', 'fx_Childs_Pose'].map((id) => ({
        id,
        name: id,
        muscle_groups: ['core'],
        place: 'casa',
        images: [],
      })),
    ),
  );
  apiJson.mockResolvedValue(getRes(gymW()));
  const r = render(<SugerenciaEntreno />);
  await waitFor(async () => expect(await localDb.exercises.count()).toBe(2));
  expect(apiFetch).toHaveBeenCalledWith('/api/exercises?archived=1');
  await waitFor(async () => expect(await localDb.meta.get('exercise_catalog_at_2')).toBeTruthy());
  r.unmount();
  render(<SugerenciaEntreno />);
  await screen.findByText('Fuerza');
  await new Promise((ok) => setTimeout(ok, 50));
  expect(apiFetch).toHaveBeenCalledTimes(1);
});

const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
async function openPlan() {
  const i = weekdayIndex(todayLocal());
  const week = defaultTrainingProfile().week.map((d, j) => (j === i ? day({ combine: 'cuerda' }) : d));
  await localDb.table('plan').put({
    id: 'p1',
    name: 'Mi plan',
    goal: null,
    start_date: mondayOf(todayLocal()),
    weeks: 4,
    days_per_week: 3,
    status: 'activo',
    updated_at: 'x',
  });
  apiJson.mockImplementation(async (_u: string, init?: { body?: string }) =>
    init?.body ? { ...JSON.parse(init.body), updated_at: 'y' } : profile(week),
  );
  render(<Plan />);
  return { i, select: (await screen.findByLabelText(/Combinar con/)) as unknown as HTMLSelectElement };
}

it('Plan muestra la combinación y cambiarla guarda ese día de todas las semanas', async () => {
  const { i, select } = await openPlan();
  expect(screen.getByText(/Gimnasio \+ cuerda/)).toBeTruthy();
  expect(select.value).toBe('cuerda');
  fireEvent.change(select, { target: { value: '' } });
  expect(await screen.findByText(`Guardado: se aplica cada ${WEEKDAYS[i]}.`)).toBeTruthy();
  const put = apiJson.mock.calls.find((c) => c[1]?.method === 'PUT')!;
  expect('combine' in JSON.parse(put[1].body).week[i]).toBe(false);
  expect(screen.queryByText(/Gimnasio \+ cuerda/)).toBeNull();
});

it('Plan sin conexión no deja cambiar la combinación y lo explica', async () => {
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  const { select } = await openPlan();
  expect(select.disabled).toBe(true);
  expect(screen.getByText(/Necesitas conexión/)).toBeTruthy();
});

it('el perfil ofrece combinar y lo quita al cambiar de actividad o marcar entrenador', () => {
  let current: any;
  const Host = () => {
    const [v, setV] = useState<any>({
      ...defaultTrainingProfile(),
      activities: ['gimnasio', 'natacion'],
      week: [day(), ...defaultTrainingProfile().week.slice(1)],
    });
    current = v;
    return <TrainingProfileForm value={v} onChange={setV} />;
  };
  render(<Host />);
  fireEvent.click(screen.getByRole('button', { name: /^Lunes/ }));
  const combine = () => screen.queryByLabelText('Lunes: combinar con') as HTMLSelectElement | null;
  const pick = () => fireEvent.change(combine()!, { target: { value: 'cuerda' } });
  pick();
  expect(current.week[0].combine).toBe('cuerda');
  fireEvent.click(screen.getByLabelText('Lunes: con entrenador'));
  expect('combine' in current.week[0]).toBe(false);
  expect(combine()).toBeNull();
  fireEvent.click(screen.getByLabelText('Lunes: con entrenador'));
  pick();
  fireEvent.change(screen.getByLabelText('Lunes: actividad'), { target: { value: 'natacion' } });
  expect('combine' in current.week[0]).toBe(false);
});
