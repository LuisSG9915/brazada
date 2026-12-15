import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiFetch: vi.fn(), apiJson: (...a: any[]) => (apiJson as any)(...a) }));
const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { Bienvenida, bodyDataError } from '../../src/web/screens/Bienvenida';
import { defaultTrainingProfile } from '../../src/shared/training-profile';

const pending = { ...defaultTrainingProfile(), updated_at: null };
beforeEach(() => {
  apiJson.mockReset(); save.mockClear(); localStorage.clear();
  apiJson.mockImplementation(async (path: string, init?: RequestInit) =>
    init?.method === 'PUT' ? { ...JSON.parse(String(init.body)), updated_at: 'x' } : path === '/api/training-profile' ? pending : undefined);
});

const pick = (re: RegExp) => fireEvent.click(screen.getByRole('radio', { name: re }));
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
const input = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
function fillBody() {
  fireEvent.click(screen.getByRole('radio', { name: 'Hombre' }));
  input('Fecha de nacimiento', '1991-03-15'); input('Estatura (cm)', '178'); input('Peso (kg)', '80');
}

it('valida los datos del cuerpo', () => {
  const ok = { sex: 'M' as const, birth_date: '1991-03-15', height_cm: '178', weight_kg: '80' };
  expect(bodyDataError(ok, '2026-12-12')).toBe('');
  expect(bodyDataError({ ...ok, sex: '' })).toMatch(/Elige/);
  expect(bodyDataError({ ...ok, birth_date: '' })).toMatch(/nacimiento/);
  expect(bodyDataError({ ...ok, birth_date: '2020-01-01' }, '2026-12-12')).toMatch(/nacimiento/);
  expect(bodyDataError({ ...ok, height_cm: '50' })).toMatch(/estatura/);
  expect(bodyDataError({ ...ok, weight_kg: '10' })).toMatch(/peso/);
});

it('el paso 1 muestra las 3 opciones y no avanza sin elegir', () => {
  render(<Bienvenida onDone={vi.fn()} onWeek={vi.fn()} />);
  expect(screen.getByText('¿Cómo te mueves hoy?')).toBeTruthy();
  pick(/Me muevo poco \(caminar, casa, oficina\)/);
  pick(/Voy al gimnasio o entreno en casa/);
  fireEvent.click(screen.getByRole('radio', { name: /Hago un deporte \(nadar, correr, bici, fútbol…\)/ }));
  expect(screen.getByRole('progressbar').getAttribute('aria-valuemax')).toBe('4');
});

it('sin elegir cómo se mueve, Siguiente pide una opción', () => {
  render(<Bienvenida onDone={vi.fn()} onWeek={vi.fn()} />);
  next();
  expect(screen.getByRole('alert').textContent).toBe('Elige una opción.');
});

it('no avanza sin objetivo ni con datos inválidos', () => {
  render(<Bienvenida onDone={vi.fn()} onWeek={vi.fn()} />);
  pick(/Voy al gimnasio/); next();
  next();
  expect(screen.getByRole('alert').textContent).toMatch(/Elige tu objetivo/);
  fireEvent.click(screen.getByRole('radio', { name: /Ganar músculo/ }));
  next();
  next();
  expect(screen.getByRole('alert').textContent).toMatch(/Elige una opción/);
});

it('4 pantallas guardan perfil, peso, nombre y dejan el entrenamiento en "skipped"', async () => {
  const onDone = vi.fn();
  render(<Bienvenida onDone={onDone} onWeek={vi.fn()} />);
  pick(/Voy al gimnasio/); next();
  fireEvent.click(screen.getByRole('radio', { name: /Ganar músculo/ }));
  next();
  fillBody();
  next();
  input('Nombre de tu nutria', 'Nutri');
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith('profile', expect.objectContaining({ movement_profile: 'gym', goal: 'ganar', sex: 'M', birth_date: '1991-03-15', height_cm: 178, protein_g_per_kg: 1.8, pool_length_m: 25 }));
  expect(save).toHaveBeenCalledWith('body_metric', expect.objectContaining({ weight_kg: 80, source: 'manual' }));
  expect(localStorage.getItem('brazada.mascot_name')).toBe('Nutri');
  expect(localStorage.getItem('brazada.movement_profile')).toBe('gym');
  const put = apiJson.mock.calls.find((c) => c[1]?.method === 'PUT')!;
  expect(JSON.parse(put[1].body).onboarding_state).toBe('skipped');
});

it('"Armar mi semana" guarda y abre el flujo de entrenos', async () => {
  const onWeek = vi.fn(), onDone = vi.fn();
  render(<Bienvenida onDone={onDone} onWeek={onWeek} />);
  pick(/Me muevo poco/); next();
  fireEvent.click(screen.getByRole('radio', { name: /Mantener/ }));
  next(); fillBody(); next();
  fireEvent.click(screen.getByRole('button', { name: /Armar mi semana/ }));
  await waitFor(() => expect(onWeek).toHaveBeenCalled());
  expect(onDone).not.toHaveBeenCalled();
});

it('si falla el guardado remoto avisa y un reintento no duplica el peso', async () => {
  apiJson.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method === 'PUT') throw new Error('offline');
    return path === '/api/training-profile' ? pending : undefined;
  });
  render(<Bienvenida onDone={vi.fn()} onWeek={vi.fn()} />);
  pick(/Me muevo poco/); next();
  fireEvent.click(screen.getByRole('radio', { name: /Mantener/ }));
  next(); fillBody(); next();
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/No se pudo guardar/);
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  await waitFor(() => expect(apiJson.mock.calls.filter((c) => c[1]?.method === 'PUT').length).toBe(2));
  expect((save.mock.calls as unknown[][]).filter((c) => c[0] === "body_metric")).toHaveLength(1);
});
