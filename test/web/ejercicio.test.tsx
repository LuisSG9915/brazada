import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { LocationProvider } from 'preact-iso';
import { GYM_TEMPLATES } from '../../src/shared/workout-templates';
import { localDb } from '../../src/web/db/local';

vi.mock('../../src/web/api', () => ({
  apiJson: vi.fn(async () => {
    throw new Error('offline');
  }),
  apiFetch: vi.fn(async () => {
    throw new Error('offline');
  }),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { apiFetch } from '../../src/web/api';
import { refreshExerciseCatalog } from '../../src/web/exercise-catalog';
import { forgetExerciseListOutside } from '../../src/web/exercise-list-memory';
import { Ejercicio } from '../../src/web/screens/Ejercicio';
import { FichaEjercicio } from '../../src/web/screens/FichaEjercicio';
import { HistorialEntrenos } from '../../src/web/screens/HistorialEntrenos';
import { NuevoEntreno } from '../../src/web/screens/NuevoEntreno';
import { SesionEntreno } from '../../src/web/screens/SesionEntreno';
import { seededCatalog } from '../helpers/catalog';
import { PARITY_PROFILE } from '../helpers/home-parity';
import { todayLocal } from '../../src/web/today';

const today = todayLocal();
const ids = [...new Set(GYM_TEMPLATES.flatMap((t) => t.slots.flatMap((s) => s.candidates)))];
const mount = (path: string, node: preact.ComponentChildren) => {
  history.replaceState(null, '', path);
  return render(<LocationProvider>{node}</LocationProvider>);
};

beforeEach(async () => {
  localStorage.clear();
  await Promise.all(
    [
      localDb.exercises,
      localDb.meta,
      localDb.table('workout'),
      localDb.table('wellness'),
      localDb.table('gym_set'),
    ].map((t) => t.clear()),
  );
  await localDb.exercises.bulkPut(
    ids.map((id) => ({
      id,
      name: id,
      muscle_groups: [id === 'ex_lagartijas' ? 'pecho' : 'core'],
      place: 'casa',
      images: [],
    })) as any,
  );
  await localDb.exercises.put({
    id: 'fx_Rope_Jumping',
    name: 'Saltar la cuerda',
    muscle_groups: ['cardio'],
    place: 'casa',
    images: [],
  } as any);
});

it('abre en Para ti y cambia de deporte sin llenar el historial del navegador', async () => {
  mount('/entreno/sugerido', <Ejercicio />);
  const nav = screen.getByRole('navigation', { name: 'Deportes' });
  expect(
    within(nav)
      .getAllByRole('button')
      .map((b) => b.textContent),
  ).toEqual(['Para ti', 'Alberca', 'Pesas', 'Cardio', 'Movilidad']);
  expect(within(nav).getByRole('button', { name: 'Para ti' }).getAttribute('aria-current')).toBe('true');
  const before = history.length;
  fireEvent.click(within(nav).getByRole('button', { name: 'Alberca' }));
  expect(await screen.findByRole('heading', { name: 'Sesiones' })).toBeTruthy();
  expect(location.search).toBe('?ver=alberca');
  expect(history.length).toBe(before);
});

it('desde el plan no hay pestañas', () => {
  mount(`/entreno/sugerido?date=${today}&desde=plan`, <Ejercicio />);
  expect(screen.queryByRole('navigation', { name: 'Deportes' })).toBeNull();
});

it('Alberca filtra por objetivo', async () => {
  mount('/entreno/sugerido?ver=alberca', <Ejercicio />);
  fireEvent.click(await screen.findByRole('button', { name: 'Umbral' }));
  // La sesión del día rota con la fecha y no pasa por el filtro: aquí solo cuenta la lista.
  const list = { ignore: '.sport-next' };
  await waitFor(() => expect(screen.queryByText('Técnica de crol y deslizamiento', list)).toBeNull());
  expect(screen.getByText('Umbral en series de 100 m', list)).toBeTruthy();
});

it('Pesas filtra ejercicios por músculo y Cardio lista los suyos', async () => {
  const v = mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
  fireEvent.click(await screen.findByRole('button', { name: 'Pecho' }));
  await waitFor(() => expect(document.querySelectorAll('.ex-pick')).toHaveLength(1));
  expect(screen.getByRole('link', { name: /ex_lagartijas/ }).getAttribute('href')).toBe(
    '/entreno/ejercicio/ex_lagartijas?ver=pesas',
  );
  v.unmount();
  mount('/entreno/sugerido?ver=cardio', <Ejercicio />);
  expect(await screen.findByRole('link', { name: /Saltar la cuerda/ })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Carrera' }).getAttribute('href')).toBe(
    '/entreno/nuevo?tab=otro&act=carrera',
  );
});

it('Movilidad lista los estiramientos y Pesas no; Nivel filtra y los propios solo salen en Todos', async () => {
  await localDb.exercises.bulkPut([
    { id: 'fx_Childs_Pose', name: 'Postura del niño', muscle_groups: ['espalda baja'], place: 'casa', images: [] },
    {
      id: 'fx_Front_Barbell_Squat',
      name: 'Sentadilla frontal',
      muscle_groups: ['cuádriceps'],
      place: 'barra',
      images: [],
    },
    { id: 'mio1', name: 'A mi manera', muscle_groups: ['core'], place: 'casa', images: [], owner: 'mio' },
  ] as any);
  const v = mount('/entreno/sugerido?ver=movilidad', <Ejercicio />);
  expect(await screen.findByRole('link', { name: /Postura del niño/ })).toBeTruthy();
  v.unmount();
  mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
  const level = await screen.findByLabelText('Nivel');
  const list = () => [...document.querySelectorAll('.ex-pick')].map((x) => x.textContent);
  expect(list().some((t) => t?.includes('A mi manera'))).toBe(true);
  fireEvent.input(screen.getByLabelText('Buscar ejercicio'), { target: { value: 'postura' } });
  expect(await screen.findByText(/Ningún ejercicio coincide/)).toBeTruthy();
  fireEvent.input(screen.getByLabelText('Buscar ejercicio'), { target: { value: '' } });
  fireEvent.change(level, { target: { value: 'experto' } });
  await waitFor(() => expect(list()).toHaveLength(1));
  expect(list()[0]).toMatch(/Sentadilla frontal.*experto/);
});

it('al volver de una ficha la lista conserva búsqueda, filtros y posición, una sola vez', async () => {
  const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  let top = 420;
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top }) as DOMRect);
  const search = () => screen.findByLabelText<HTMLInputElement>('Buscar ejercicio');
  const openCard = async () => {
    const v = mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
    fireEvent.input(await search(), { target: { value: 'lagartijas' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pecho' }));
    await waitFor(() => expect(document.querySelectorAll('.ex-pick')).toHaveLength(1));
    fireEvent.click(screen.getByRole('link', { name: /ex_lagartijas/ }));
    v.unmount();
  };
  try {
    await openCard();
    top = 1500;
    let v = mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
    expect((await search()).value).toBe('lagartijas');
    expect(screen.getByRole('button', { name: 'Pecho' }).getAttribute('aria-pressed')).toBe('true');
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith(0, 1080);
    v.unmount();

    v = mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
    expect((await search()).value).toBe('');
    v.unmount();

    await openCard();
    forgetExerciseListOutside('/entreno/ejercicio/ex_lagartijas');
    forgetExerciseListOutside('/');
    v = mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
    expect((await search()).value).toBe('');
    v.unmount();

    await openCard();
    mount('/entreno/sugerido?ver=movilidad', <Ejercicio />);
    expect((await search()).value).toBe('');
  } finally {
    scrollBy.mockRestore();
    rect.mockRestore();
  }
});

it('al volver de una ficha sigue abierta la parte de la lista de «Ver más»', async () => {
  await localDb.exercises.bulkPut(
    Array.from({ length: 60 }, (_, i) => ({
      id: `mio${i}`,
      name: `Propio ${i}`,
      muscle_groups: ['core'],
      place: 'casa',
      images: [],
      owner: 'mio',
    })) as any,
  );
  const v = mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
  fireEvent.click(await screen.findByRole('button', { name: /Ver más/ }));
  await waitFor(() => expect(document.querySelectorAll('.ex-pick')).toHaveLength(48));
  fireEvent.click(document.querySelectorAll('.ex-pick')[40]!);
  v.unmount();
  mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
  await screen.findByLabelText('Buscar ejercicio');
  await new Promise((r) => setTimeout(r, 50));
  expect(document.querySelectorAll('.ex-pick')).toHaveLength(48);
});

it('la ficha dice el nivel; la de un ejercicio propio abre sin nivel ni pasos', async () => {
  await localDb.exercises.put({
    id: 'mio1',
    name: 'A mi manera',
    muscle_groups: ['core'],
    place: 'casa',
    images: [],
    owner: 'mio',
  } as any);
  const v = mount('/entreno/ejercicio/ex_plancha?ver=pesas', <FichaEjercicio id="ex_plancha" />);
  expect((await screen.findByText('Nivel')).nextElementSibling?.textContent).toBe('Principiante');
  v.unmount();
  mount('/entreno/ejercicio/mio1?ver=pesas', <FichaEjercicio id="mio1" />);
  expect(await screen.findByRole('heading', { name: 'A mi manera' })).toBeTruthy();
  expect(screen.queryByText('Nivel')).toBeNull();
});

it('un teléfono con el catálogo anterior recién descargado vuelve a pedirlo', async () => {
  await localDb.meta.put({ key: 'exercise_catalog_at', value: Date.now() });
  vi.mocked(apiFetch).mockClear();
  await refreshExerciseCatalog();
  expect(apiFetch).toHaveBeenCalledWith('/api/exercises?archived=1');
  // Si el servidor todavía no tiene los nuevos, se vuelve a pedir en la próxima visita en lugar de esperar la semana.
  vi.mocked(apiFetch).mockResolvedValueOnce(
    Response.json([{ id: 'ex_plancha', name: 'Plancha', muscle_groups: ['core'] }]),
  );
  await refreshExerciseCatalog();
  await refreshExerciseCatalog();
  expect(apiFetch).toHaveBeenCalledTimes(3);
});

it('un estiramiento se registra en segundos, sin kg; una plancha, en segundos con kg', async () => {
  await localDb.exercises.put({
    id: 'fx_Childs_Pose',
    name: 'Postura del niño',
    muscle_groups: ['espalda baja'],
    place: 'casa',
    images: [],
  } as any);
  const v = mount('/entreno/nuevo?tab=casa&ejercicio=fx_Childs_Pose', <NuevoEntreno />);
  expect((await screen.findByLabelText('Segundos Postura del niño 1')).getAttribute('placeholder')).toBe('segundos');
  expect(screen.queryByLabelText('Kg Postura del niño 1')).toBeNull();
  v.unmount();
  await localDb.exercises.put({
    id: 'ex_plancha',
    name: 'Plancha',
    muscle_groups: ['core'],
    place: 'casa',
    images: [],
  } as any);
  mount('/entreno/nuevo?tab=casa&ejercicio=ex_plancha', <NuevoEntreno />);
  expect(await screen.findByLabelText('Segundos Plancha 1')).toBeTruthy();
  expect(screen.getByLabelText('Kg Plancha 1')).toBeTruthy();
});

it('sin catálogo explica qué hacer', async () => {
  await localDb.exercises.clear();
  mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
  expect(await screen.findByText(/Conéctate a internet una vez/)).toBeTruthy();
});

it('Empezar deja el borrador propio y no toca la sugerencia de Hoy', async () => {
  mount('/entreno/sesion/swim_tec_01?ver=alberca', <SesionEntreno id="swim_tec_01" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Empezar en la alberca' }));
  await waitFor(() => expect(location.pathname).toBe('/entreno/guiado'));
  const draft = (await localDb.meta.get('workout_draft'))?.value as any;
  expect(draft).toMatchObject({
    date: today,
    suggestionId: null,
    workout: { kind: 'swim', template_id: 'manual:swim_tec_01:45' },
  });
  expect(await localDb.meta.get(`day_suggestion:${today}`)).toBeUndefined();
});

it('con dolor de hombro, el enlace directo a la sesión de empuje no deja empezar', async () => {
  await localDb
    .table('wellness')
    .put({ id: today, local_date: today, pain_regions: JSON.stringify([{ region: 'hombro_der', level: 6 }]) });
  mount('/entreno/sesion/gym_empuje_tren_sup', <SesionEntreno id="gym_empuje_tren_sup" />);
  expect(await screen.findByText(/Hoy no conviene esta sesión/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Empezar rutina' })).toBeNull();
});

it('un id que no existe da salida', async () => {
  const v = mount('/entreno/sesion/nada', <SesionEntreno id="nada" />);
  expect(await screen.findByText(/No encontramos esa sesión/)).toBeTruthy();
  v.unmount();
  mount('/entreno/ejercicio/nada', <FichaEjercicio id="nada" />);
  expect(await screen.findByText(/No encontramos ese ejercicio/)).toBeTruthy();
});

it('la ficha lleva al registro con el ejercicio ya puesto', async () => {
  const v = mount('/entreno/ejercicio/ex_plancha?ver=pesas', <FichaEjercicio id="ex_plancha" />);
  const href = (await screen.findByRole('link', { name: 'Registrar este ejercicio' })).getAttribute('href')!;
  expect(href).toBe('/entreno/nuevo?tab=gym&ejercicio=ex_plancha');
  v.unmount();
  mount(href, <NuevoEntreno />);
  expect(await screen.findByLabelText('Segundos ex_plancha 1')).toBeTruthy();
});

it('Historial agrupa por mes, filtra y omite borrados', async () => {
  await localDb.table('workout').bulkPut([
    { id: '1', local_date: '2026-12-02', kind: 'swim', duration_min: 40, distance_m: 1500 },
    { id: '2', local_date: '2026-11-02', kind: 'gym', activity: 'fuerza', duration_min: 50 },
    { id: '3', local_date: '2026-12-03', kind: 'swim', duration_min: 40, deleted_at: '2026-12-04T00:00:00Z' },
  ]);
  mount('/entreno/historial', <HistorialEntrenos />);
  expect((await screen.findAllByRole('heading', { level: 2 })).map((h) => h.textContent)).toEqual([
    'Diciembre de 2026',
    'Noviembre de 2026',
  ]);
  expect(document.querySelectorAll('.workout-row')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Pesas' }));
  await waitFor(() => expect(document.querySelectorAll('.workout-row')).toHaveLength(1));
});

it('la sesión elegida lleva el peso estimado', async () => {
  const { loadLibrary } = await import('../../src/web/picked-session');
  await localDb.exercises.bulkPut(
    ids.map((id) => ({ id, name: id, muscle_groups: ['pecho'], place: 'mancuernas', images: [] })) as any,
  );
  await localDb.table('body_metric').put({ id: 'b1', local_date: '2026-01-01', weight_kg: 80 });
  const lib = await loadLibrary(today);
  await localDb.table('body_metric').clear();
  expect(lib.sessions.flatMap((s) => s.workout?.gym_exercises ?? []).some((e) => (e.est_weight_kg ?? 0) > 0)).toBe(
    true,
  );
});

it('Historial: nombre de la rutina, corregir, quitar con deshacer y repetir', async () => {
  await localDb.table('workout').bulkPut([
    { id: 'a', local_date: today, kind: 'gym', activity: 'fuerza', duration_min: 50, title: 'Mi pecho' },
    {
      id: 'b',
      local_date: '2026-01-02',
      kind: 'gym',
      activity: 'fuerza',
      duration_min: 50,
      notes: GYM_TEMPLATES[0]!.title,
    },
    { id: 'c', local_date: '2026-01-01', kind: 'gym', activity: 'fuerza', duration_min: 50, notes: 'hombro tenso' },
  ]);
  await localDb.table('gym_set').put({ id: 's', workout_id: 'a', ord: 1, exercise_id: 'ex_lagartijas', reps: 12 });
  mount('/entreno/historial', <HistorialEntrenos />);
  await waitFor(() =>
    expect([...document.querySelectorAll('.workout-row > strong')].map((e) => e.textContent)).toEqual([
      'Mi pecho',
      GYM_TEMPLATES[0]!.title,
      expect.not.stringContaining('hombro'),
    ]),
  );
  expect(screen.getByRole('link', { name: /^Corregir Mi pecho/ }).getAttribute('href')).toBe(
    '/entreno/editar/a?desde=historial',
  );
  fireEvent.click(screen.getByRole('button', { name: /^Quitar Mi pecho/ }));
  await waitFor(() => expect(document.querySelectorAll('.workout-row')).toHaveLength(2));
  fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
  await waitFor(() => expect(document.querySelectorAll('.workout-row')).toHaveLength(3));
  fireEvent.click(await screen.findByRole('button', { name: 'Repetir' }));
  await waitFor(() => expect(location.pathname).toBe('/entreno/guiado'));
  expect(((await localDb.meta.get('workout_draft'))!.value as any).workout).toMatchObject({
    title: 'Mi pecho',
    gym_exercises: [{ exercise_id: 'ex_lagartijas', sets: 1, reps: 12 }],
  });
});

it('Historial pregunta cuál del reloj es y al unir deja uno solo', async () => {
  const w = (o: object) => ({
    local_date: today,
    kind: 'other',
    activity: 'carrera',
    source: 'health_connect',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...o,
  });
  await localDb
    .table('workout')
    .bulkPut([
      w({ id: 'm1', duration_min: 30, rpe: 6, source: 'manual' }),
      w({ id: 'd1', duration_min: 31, distance_m: 5000, started_at: `${today}T13:00:00Z`, external_id: 'a' }),
      w({ id: 'd2', duration_min: 45, distance_m: 7000, started_at: `${today}T20:00:00Z`, external_id: 'b' }),
    ]);
  mount('/entreno/historial', <HistorialEntrenos />);
  expect(await screen.findByText('¿Es uno de los que marcó tu reloj?')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /31 min · 5 km/ }));
  await waitFor(() => expect(screen.getAllByRole('link', { name: /^Corregir/ })).toHaveLength(2));
  expect(await localDb.table('workout').get('m1')).toMatchObject({ watch_id: 'd1', distance_m: 5000, rpe: 6 });
  await waitFor(() => expect(screen.queryByText(/marcó tu reloj/)).toBeNull());
});

describe('cardio de máquina', () => {
  const machine = (id: string, name: string) =>
    localDb.exercises.put({
      id,
      name,
      muscle_groups: ['cuádriceps', 'cardio'],
      place: 'gimnasio',
      images: [],
    } as never);

  it('de la ficha se registra en minutos, cuenta en Cardio y lleva su nombre', async () => {
    await machine('fx_Elliptical_Trainer', 'Elíptica');
    const v = mount(
      '/entreno/ejercicio/fx_Elliptical_Trainer?ver=cardio',
      <FichaEjercicio id="fx_Elliptical_Trainer" />,
    );
    const href = (await screen.findByRole('link', { name: 'Registrar este ejercicio' })).getAttribute('href')!;
    expect(href).toBe('/entreno/nuevo?tab=otro&act=cardio&ejercicio=fx_Elliptical_Trainer');
    v.unmount();
    const form = mount(href, <NuevoEntreno />);
    expect(await screen.findByText('Elíptica')).toBeTruthy();
    expect(screen.queryByLabelText(/Repeticiones|Peso/)).toBeNull();
    fireEvent.input(screen.getByLabelText('Duración (min)'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('radio', { name: /^Moderado/ }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    await waitFor(async () => expect(await localDb.table('workout').count()).toBe(1));
    expect((await localDb.table('workout').toArray())[0]).toMatchObject({
      kind: 'other',
      activity: 'cardio',
      title: 'Elíptica',
      duration_min: 25,
    });
    expect(await localDb.table('gym_set').count()).toBe(0);
    form.unmount();
    mount('/entreno/historial', <HistorialEntrenos />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cardio' }));
    expect(await screen.findByText('Elíptica')).toBeTruthy();
  });

  it('la caminadora va a Carrera, también con un enlace anterior, y un borrador de pesas no se mezcla', async () => {
    await machine('fx_Running_Treadmill', 'Correr en caminadora');
    const v = mount('/entreno/nuevo?tab=gym&ejercicio=ex_plancha', <NuevoEntreno />);
    fireEvent.input(await screen.findByLabelText('Segundos ex_plancha 1'), { target: { value: '40' } });
    v.unmount();
    mount('/entreno/nuevo?tab=gym&ejercicio=fx_Running_Treadmill', <NuevoEntreno />);
    await waitFor(() =>
      expect((screen.getByRole('radio', { name: 'Carrera' }) as HTMLInputElement).checked).toBe(true),
    );
    expect(screen.queryByText(/Recuperamos/)).toBeNull();
    expect(screen.queryByLabelText('Segundos ex_plancha 1')).toBeNull();
  });
});

it('preselecciona el grupo muscular desde ?grupo= y enlaza a Musculatura en Para ti', async () => {
  const v = mount('/entreno/sugerido', <Ejercicio />);
  expect(await screen.findByRole('link', { name: 'Musculatura' })).toBeTruthy();
  v.unmount();

  mount('/entreno/sugerido?ver=pesas&grupo=pecho', <Ejercicio />);
  await waitFor(() => expect(document.querySelectorAll('.ex-pick')).toHaveLength(1));
  expect(screen.getByRole('button', { name: 'Pecho' }).getAttribute('aria-pressed')).toBe('true');
});

it('FichaEjercicio muestra Alternativas suaves del mismo grupo y enlace a Musculatura', async () => {
  await localDb.exercises.bulkPut([
    { id: 'ex_lagartijas_suaves', name: 'Lagartijas inclinadas', muscle_groups: ['pecho'], place: 'casa', images: [] },
    { id: 'ex_press_manc', name: 'Press con mancuernas', muscle_groups: ['pecho'], place: 'mancuernas', images: [] },
  ] as any);
  mount('/entreno/ejercicio/ex_lagartijas?ver=pesas', <FichaEjercicio id="ex_lagartijas" />);
  expect(await screen.findByRole('heading', { name: 'Alternativas suaves' })).toBeTruthy();
  expect(screen.getByRole('link', { name: /Lagartijas inclinadas/ }).getAttribute('href')).toBe(
    '/entreno/ejercicio/ex_lagartijas_suaves?ver=pesas',
  );
  expect(screen.getByRole('link', { name: /Ver en tu musculatura/ }).getAttribute('href')).toBe(
    '/progreso/musculatura',
  );
});

it('con casa y gimnasio, el selector rehace las sesiones con el equipo de ese lugar', async () => {
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify({
      ...PARITY_PROFILE,
      activities: ['casa', 'gimnasio'],
      equipment: { ...PARITY_PROFILE.equipment, gimnasio: ['barra', 'maquinas', 'poleas', 'mancuernas', 'ligas'] },
    }),
  );
  await localDb.exercises.bulkPut(seededCatalog() as any);
  mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
  const group = await screen.findByRole('group', { name: '¿Dónde entrenas hoy?' });
  const on = () =>
    within(group)
      .getAllByRole('button')
      .find((b) => b.getAttribute('aria-pressed') === 'true')!.textContent;
  expect(on()).toBe('Gimnasio');
  expect(screen.queryByText('Falta equipo o el catálogo')).toBeNull();
  fireEvent.click(within(group).getByRole('button', { name: 'Casa' }));
  expect(await screen.findByText('Falta equipo o el catálogo')).toBeTruthy();
  expect(on()).toBe('Casa');
  const { loadLibrary } = await import('../../src/web/picked-session');
  expect((await loadLibrary(today)).gear).not.toBeNull();
});

const homeOnly = (casa_detalle?: object) =>
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify({ ...PARITY_PROFILE, equipment: { ...PARITY_PROFILE.equipment, casa_detalle } }),
  );

it('si entrena en casa y no ha dicho qué tiene, lo pide una vez', async () => {
  homeOnly();
  const v = mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
  const card = await screen.findByRole('region', { name: 'Dinos qué pesos tienes' });
  expect(within(card).getByRole('link', { name: 'Completar mi equipo' }).getAttribute('href')).toBe('/perfil/equipo');
  fireEvent.click(within(card).getByRole('button', { name: 'Ahora no' }));
  expect(screen.queryByRole('region', { name: 'Dinos qué pesos tienes' })).toBeNull();
  v.unmount();
  mount('/entreno/sugerido', <Ejercicio />);
  await screen.findByRole('navigation', { name: 'Deportes' });
  expect(screen.queryByRole('region', { name: 'Dinos qué pesos tienes' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Mi equipo' }).getAttribute('href')).toBe('/perfil/equipo');
});

it('la lista dice qué falta y se puede ver solo lo que tiene; al volver sigue filtrada', async () => {
  homeOnly(PARITY_PROFILE.equipment.casa_detalle);
  await localDb.exercises.clear();
  const few = ['fx_Dumbbell_Bench_Press', 'fx_Dumbbell_Floor_Press', 'ex_lagartijas'];
  await localDb.exercises.bulkPut(seededCatalog().filter((e) => few.includes(e.id)) as any);
  const v = mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
  const bench = await screen.findByRole('link', { name: /Press de pecho con mancuernas/ });
  expect(within(bench).getByText('Te falta: banco')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Equipo'), { target: { value: 'mio' } });
  expect(screen.queryByRole('link', { name: /Press de pecho con mancuernas/ })).toBeNull();
  const floor = screen.getByRole('link', { name: /Press de pecho en el piso/ });
  fireEvent.click(floor);
  v.unmount();
  mount('/entreno/sugerido?ver=pesas', <Ejercicio />);
  await waitFor(() => expect(screen.getByDisplayValue('Con lo que tengo')).toBeTruthy());
});
