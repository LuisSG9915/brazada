import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/preact';

const apiJson = vi.fn();
const route = vi.fn();
vi.mock('../../src/web/api', () => ({ apiFetch: vi.fn(), apiJson: (...a: any[]) => (apiJson as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('preact-iso', async (orig) => ({ ...(await orig<any>()), useLocation: () => ({ route }) }));

import { BienvenidaSemana as Bienvenida } from '../../src/web/screens/BienvenidaSemana';
import { Perfil } from '../../src/web/screens/Perfil';
import { Hoy } from '../../src/web/screens/Hoy';
import { localDb } from '../../src/web/db/local';
import { defaultTrainingProfile } from '../../src/shared/training-profile';

const pending = { ...defaultTrainingProfile(), updated_at: null };
const reply =
  (extra: Record<string, unknown> = {}) =>
  async (path: string, init?: RequestInit) => {
    if (path === '/api/training-profile' && init?.method === 'PUT')
      return { ...JSON.parse(String(init.body)), updated_at: 'x' };
    if (path === '/api/training-profile') return pending;
    return extra[path];
  };

beforeEach(() => {
  apiJson.mockReset();
  route.mockReset();
  localStorage.clear();
  apiJson.mockImplementation(reply());
});

const chip = (name: string) => screen.getByLabelText(name);
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));

it('paso 1 → Caminata y En casa; paso 2 equipo de casa; paso 3 semana; Guardar envía PUT done', async () => {
  const onDone = vi.fn();
  render(<Bienvenida onDone={onDone} />);
  expect(screen.getByText(/Paso 1 de 2/)).toBeTruthy();
  for (const l of ['Natación', 'Gimnasio', 'En casa', 'Caminata']) chip(l);
  fireEvent.click(chip('Caminata'));
  fireEvent.click(chip('En casa'));
  expect(screen.getByText(/Paso 1 de 3/)).toBeTruthy();
  next();
  expect(screen.getByText(/Paso 2 de 3/)).toBeTruthy();
  for (const l of ['Ligas', 'Mancuernas', 'Kettlebell', 'Pelota', 'Tapete', 'Nada, solo mi cuerpo']) chip(l);
  fireEvent.click(chip('Ligas'));
  next();
  openDay('Lunes');
  const sel = screen.getByLabelText('Lunes: actividad') as unknown as HTMLSelectElement;
  expect([...sel.options].map((o) => o.text)).toEqual(['En casa', 'Caminata', 'Descanso']);
  fireEvent.change(sel, { target: { value: 'casa' } });
  const mins = screen.getByLabelText('Lunes: minutos') as unknown as HTMLSelectElement;
  expect([...mins.options].map((o) => o.value)).toEqual(['15', '30', '45', '60', '75', '90', '105', '120']);
  fireEvent.change(mins, { target: { value: '45' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  const call = apiJson.mock.calls.find((c) => c[1]?.method === 'PUT')!;
  expect(call[0]).toBe('/api/training-profile');
  const body = JSON.parse(call[1].body);
  expect(body.onboarding_state).toBe('done');
  expect(body.activities).toEqual(['casa', 'caminata']);
  expect(body.equipment.casa).toEqual(['ligas']);
  expect(body.week[0]).toEqual({ activity: 'casa', minutes: 45, coach: false });
});

it('con solo Caminata marcada se salta el paso 2', () => {
  render(<Bienvenida onDone={vi.fn()} />);
  fireEvent.click(chip('Caminata'));
  next();
  expect(screen.getByText(/Paso 2 de 2/)).toBeTruthy();
  expect(screen.getByText('Tu semana')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
  expect(screen.getByText(/Paso 1 de 2/)).toBeTruthy();
});

it('con natación aparece la línea de alberca y al tocarla muestra chips marcados', () => {
  render(<Bienvenida onDone={vi.fn()} />);
  fireEvent.click(chip('Natación'));
  next();
  const line = screen.getByRole('button', {
    name: 'Suponemos que tu alberca tiene aletas, paletas, pull buoy, snorkel y tabla. ¿Falta algo?',
  });
  expect(screen.queryByLabelText('Aletas')).toBeNull();
  fireEvent.click(line);
  for (const l of ['Aletas', 'Paletas', 'Pull buoy', 'Snorkel', 'Tabla'])
    expect((chip(l) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(chip('Snorkel'));
  expect((chip('Snorkel') as HTMLInputElement).checked).toBe(false);
});

it('"Con entrenador" solo aparece en días de natación o gimnasio', () => {
  render(<Bienvenida onDone={vi.fn()} />);
  fireEvent.click(chip('Natación'));
  fireEvent.click(chip('Caminata'));
  next();
  next();
  openDay('Lunes');
  expect(screen.queryAllByLabelText('Lunes: con entrenador')).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('Lunes: actividad'), { target: { value: 'natacion' } });
  fireEvent.click(screen.getByLabelText('Lunes: con entrenador'));
  fireEvent.change(screen.getByLabelText('Lunes: actividad'), { target: { value: 'caminata' } });
  expect(screen.queryByLabelText('Lunes: con entrenador')).toBeNull();
  fireEvent.change(screen.getByLabelText('Lunes: actividad'), { target: { value: 'natacion' } });
  expect((screen.getByLabelText('Lunes: con entrenador') as HTMLInputElement).checked).toBe(false);
});

it('"Saltar por ahora" envía skipped y llama onDone', async () => {
  const onDone = vi.fn();
  render(<Bienvenida onDone={onDone} />);
  fireEvent.click(screen.getByRole('button', { name: 'Saltar por ahora' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  const call = apiJson.mock.calls.find((c) => c[1]?.method === 'PUT')!;
  expect(JSON.parse(call[1].body).onboarding_state).toBe('skipped');
});

it('Perfil muestra Entrenamiento y avisa si no hay día de descanso', async () => {
  const week = pending.week.map(() => ({ activity: 'caminata', minutes: 30, coach: false }));
  apiJson.mockImplementation(reply());
  apiJson.mockImplementation(async (path: string) =>
    path === '/api/training-profile'
      ? { ...pending, activities: ['caminata'], week, onboarding_state: 'done' }
      : undefined,
  );
  render(<Perfil seccion="entrenamiento" />);
  expect(await screen.findByText(/Tu semana no tiene ningún día de descanso/)).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Entrenamiento', level: 1 })).toBeTruthy();
  expect(
    within(screen.getByRole('region', { name: 'Entrenamiento' })).getByRole('button', {
      name: 'Guardar entrenamiento',
    }),
  ).toBeTruthy();
});

it('Perfil quita «guardado» en cuanto se vuelve a cambiar la semana', async () => {
  apiJson.mockImplementation(async (path: string) =>
    path === '/api/training-profile' ? { ...pending, activities: ['caminata'], onboarding_state: 'done' } : undefined,
  );
  render(<Perfil seccion="entrenamiento" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Guardar entrenamiento' }));
  await screen.findByText('Entrenamiento guardado.');
  openDay('Lunes');
  fireEvent.change(screen.getByLabelText('Lunes: actividad'), { target: { value: 'caminata' } });
  expect(screen.queryByText('Entrenamiento guardado.')).toBeNull();
});

it('Hoy redirige a /bienvenida cuando el perfil está pending, y no sin red', async () => {
  render(<Hoy />);
  await waitFor(() => expect(route).toHaveBeenCalledWith('/bienvenida', true));
});

it('Hoy no redirige sin red', async () => {
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<Hoy />);
  await waitFor(() => expect(apiJson).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 30));
  expect(route).not.toHaveBeenCalled();
});

it('Hoy no redirige con caché pending si la red falla', async () => {
  const { TP_CACHE_KEY } = await import('../../src/web/training-profile');
  localStorage.setItem(TP_CACHE_KEY, JSON.stringify(pending));
  apiJson.mockRejectedValue(new Error('api 500'));
  render(<Hoy />);
  await waitFor(() => expect(apiJson).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 30));
  expect(route).not.toHaveBeenCalled();
});

it('Hoy redirige con replace', async () => {
  render(<Hoy />);
  await waitFor(() => expect(route).toHaveBeenCalledWith('/bienvenida', true));
});

it('desmarcar una actividad pasa sus días a descanso', async () => {
  render(<Bienvenida onDone={vi.fn()} />);
  fireEvent.click(chip('Caminata'));
  fireEvent.click(chip('En casa'));
  next();
  next();
  openDay('Lunes');
  fireEvent.change(screen.getByLabelText('Lunes: actividad'), { target: { value: 'caminata' } });
  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
  fireEvent.click(chip('Caminata'));
  next();
  next();
  openDay('Lunes');
  expect((screen.getByLabelText('Lunes: actividad') as unknown as HTMLSelectElement).value).toBe('descanso');
});

it('"Nada, solo mi cuerpo" no aparece marcado al inicio y limpia los demás chips', () => {
  render(<Bienvenida onDone={vi.fn()} />);
  fireEvent.click(chip('En casa'));
  next();
  expect((chip('Nada, solo mi cuerpo') as HTMLInputElement).checked).toBe(false);
  fireEvent.click(chip('Ligas'));
  fireEvent.click(chip('Tapete'));
  fireEvent.click(chip('Nada, solo mi cuerpo'));
  expect((chip('Nada, solo mi cuerpo') as HTMLInputElement).checked).toBe(true);
  expect((chip('Ligas') as HTMLInputElement).checked).toBe(false);
  expect((chip('Tapete') as HTMLInputElement).checked).toBe(false);
});

it('el perfil que llega tarde no pisa lo que la persona ya marcó', async () => {
  let resolve!: (v: unknown) => void;
  apiJson.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  render(<Bienvenida onDone={vi.fn()} />);
  fireEvent.click(chip('Caminata'));
  resolve({ ...pending, activities: ['natacion'] });
  await new Promise((r) => setTimeout(r, 20));
  expect((chip('Caminata') as HTMLInputElement).checked).toBe(true);
  expect((chip('Natación') as HTMLInputElement).checked).toBe(false);
});

it('Perfil: el interruptor de modo detalle se guarda y se lee', async () => {
  apiJson.mockImplementation(async (path: string) => (path === '/api/training-profile' ? pending : undefined));
  render(<Perfil seccion="datos" />);
  const sw = (await screen.findByRole('switch', { name: /Modo detalle/ })) as HTMLInputElement;
  expect(sw.checked).toBe(false);
  fireEvent.click(sw);
  expect(localStorage.getItem('brazada.detail_mode')).toBe('1');
  fireEvent.click(sw);
  expect(localStorage.getItem('brazada.detail_mode')).toBeNull();
});

const openDay = (d: string) => {
  const row = screen.getByRole('button', { name: new RegExp(`^${d}`) });
  if (row.getAttribute('aria-expanded') !== 'true') fireEvent.click(row);
};
const weekOf = () =>
  (['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] as const).map((d) => {
    openDay(d);
    const act = (screen.getByLabelText(`${d}: actividad`) as unknown as HTMLSelectElement).value;
    return {
      act,
      min: act === 'descanso' ? '' : (screen.getByLabelText(`${d}: minutos`) as unknown as HTMLSelectElement).value,
    };
  });
const waitReady = () => waitFor(() => expect(document.querySelector('[data-ready="1"]')).not.toBeNull());
async function openWeekWith(mp: string) {
  await localDb.table('profile').put({ id: 'profile', movement_profile: mp });
  render(<Bienvenida onDone={vi.fn()} />);
  await waitReady();
  next();
  if (mp === 'gym') next();
}

it('con perfil gym precarga lun/mié/vie gimnasio 60 min', async () => {
  await openWeekWith('gym');
  const w = weekOf();
  expect([0, 2, 4].map((i) => w[i])).toEqual(Array(3).fill({ act: 'gimnasio', min: '60' }));
  expect([1, 3, 5, 6].map((i) => w[i].act)).toEqual(Array(4).fill('descanso'));
});

it('con perfil sedentario precarga lun–vie caminata 30 min', async () => {
  await openWeekWith('sedentario');
  const w = weekOf();
  expect(w.slice(0, 5)).toEqual(Array(5).fill({ act: 'caminata', min: '30' }));
  expect(w.slice(5).map((d) => d.act)).toEqual(['descanso', 'descanso']);
});

it('con perfil deporte no precarga y ofrece los deportes nuevos', async () => {
  await localDb.table('profile').put({ id: 'profile', movement_profile: 'deporte' });
  render(<Bienvenida onDone={vi.fn()} />);
  await waitReady();
  for (const l of ['Natación', 'Correr', 'Bici', 'Fútbol']) chip(l);
  for (const l of ['Natación', 'Gimnasio', 'En casa', 'Caminata', 'Correr', 'Bici', 'Fútbol'])
    expect((chip(l) as HTMLInputElement).checked).toBe(false);
  next();
  expect(weekOf().map((d) => d.act)).toEqual(Array(7).fill('descanso'));
});

it('no pisa una semana existente aunque el perfil local sea gym', async () => {
  const week = pending.week.map((d) => ({ ...d }));
  week[0] = { activity: 'natacion', minutes: 45, coach: false };
  week[3] = { activity: 'natacion', minutes: 90, coach: false };
  apiJson.mockImplementation(async (path: string) =>
    path === '/api/training-profile' ? { ...pending, activities: ['natacion'], week } : undefined,
  );
  await localDb.table('profile').put({ id: 'profile', movement_profile: 'gym' });
  render(<Bienvenida onDone={vi.fn()} />);
  await waitReady();
  expect((chip('Natación') as HTMLInputElement).checked).toBe(true);
  expect((chip('Gimnasio') as HTMLInputElement).checked).toBe(false);
  next(); // natación pide equipo de alberca
  next();
  const w = weekOf();
  expect(w[0]).toEqual({ act: 'natacion', min: '45' });
  expect(w[3]).toEqual({ act: 'natacion', min: '90' });
  expect(w.map((d) => d.act).filter((a) => a === 'gimnasio')).toHaveLength(0);
  expect([1, 2, 4, 5, 6].map((i) => w[i].act)).toEqual(Array(5).fill('descanso'));
});
