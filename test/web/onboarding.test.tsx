import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/preact';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiFetch: vi.fn(), apiJson: (...a: any[]) => (apiJson as any)(...a) }));
const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { Bienvenida, bodyDataError, screeningComplete } from '../../src/web/screens/Bienvenida';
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
const acceptDisclaimer = () => { fireEvent.click(screen.getByRole('checkbox')); fireEvent.click(screen.getByRole('button', { name: 'Entendido, continuar' })); };
function fillBody(birth = '1991-03-15') {
  fireEvent.click(screen.getByRole('radio', { name: 'Hombre' }));
  input('Fecha de nacimiento', birth); input('Estatura (cm)', '178'); input('Peso (kg)', '80');
}
function answerScreening(yes: number[] = []) {
  const groups = screen.getAllByRole('radiogroup');
  expect(groups).toHaveLength(5);
  groups.forEach((g, i) => fireEvent.click(within(g).getByRole('radio', { name: yes.includes(i) ? 'Sí' : 'No' })));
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

it('screeningComplete exige las 5 respuestas', () => {
  expect(screeningComplete([true, false, false, false, false])).toBe(true);
  expect(screeningComplete([true, false, false, false, null])).toBe(false);
  expect(screeningComplete([])).toBe(false);
});

it('el paso 1 muestra el aviso de salud y las 3 opciones de movimiento', () => {
  render(<Bienvenida onDone={vi.fn()} onWeek={vi.fn()} />);
  expect(screen.getByText('Antes de empezar')).toBeTruthy();
  expect(screen.getByText(/No es un dispositivo médico/)).toBeTruthy();
  expect(screen.getByRole('progressbar').getAttribute('aria-valuemax')).toBe('7');
  acceptDisclaimer();
  expect(screen.getByText('¿Cómo te mueves hoy?')).toBeTruthy();
  pick(/Me muevo poco \(caminar, casa, oficina\)/);
  pick(/Voy al gimnasio o entreno en casa/);
  fireEvent.click(screen.getByRole('radio', { name: /Hago un deporte \(nadar, correr, bici, fútbol…\)/ }));
});

it('sin elegir cómo se mueve, Siguiente pide una opción', () => {
  render(<Bienvenida onDone={vi.fn()} onWeek={vi.fn()} />);
  acceptDisclaimer();
  next();
  expect(screen.getByRole('alert').textContent).toBe('Elige una opción.');
});

it('no avanza sin objetivo, sin cribado completo ni con datos inválidos', () => {
  render(<Bienvenida onDone={vi.fn()} onWeek={vi.fn()} />);
  acceptDisclaimer(); pick(/Voy al gimnasio/); next();
  next();
  expect(screen.getByRole('alert').textContent).toMatch(/Elige una opción/);
  fillBody(); next();
  next();
  next();
  expect(screen.getByRole('alert').textContent).toMatch(/Responde las 5 preguntas/);
  answerScreening(); next();
  next();
  expect(screen.getByRole('alert').textContent).toMatch(/Elige tu objetivo/);
});

it('6 pantallas guardan perfil, peso, nombre, cribado y aviso; entrenamiento en "skipped"', async () => {
  const onDone = vi.fn();
  render(<Bienvenida onDone={onDone} onWeek={vi.fn()} />);
  acceptDisclaimer(); pick(/Voy al gimnasio/); next();
  fillBody(); next();
  next();
  answerScreening(); next();
  fireEvent.click(screen.getByRole('radio', { name: /Ganar músculo/ }));
  next();
  input('Nombre de tu Tali', 'Nutri');
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith('profile', expect.objectContaining({
    movement_profile: 'gym', goal: 'ganar', sex: 'M', birth_date: '1991-03-15', height_cm: 178,
    protein_g_per_kg: 1.8, pool_length_m: 25, ed_screen_positive: 0,
    ed_screen_at: expect.any(String), health_disclaimer_at: expect.any(String),
    allergies: null, conditions: null, medications: null,
  }));
  expect(save).toHaveBeenCalledWith('body_metric', expect.objectContaining({ weight_kg: 80, source: 'manual' }));
  expect(localStorage.getItem('brazada.mascot_name')).toBe('Nutri');
  expect(localStorage.getItem('brazada.movement_profile')).toBe('gym');
  const put = apiJson.mock.calls.find((c) => c[1]?.method === 'PUT')!;
  expect(JSON.parse(put[1].body).onboarding_state).toBe('skipped');
});

it('cribado positivo bloquea bajar grasa y recomposición y muestra apoyo', async () => {
  render(<Bienvenida onDone={vi.fn()} onWeek={vi.fn()} />);
  acceptDisclaimer(); pick(/Me muevo poco/); next();
  fillBody(); next();
  next();
  answerScreening([0, 1]);
  expect(screen.getByRole('status').textContent).toMatch(/profesional de la salud/);
  next();
  expect(screen.queryByRole('radio', { name: /Bajar grasa/ })).toBeNull();
  expect(screen.queryByRole('radio', { name: /Recomposición/ })).toBeNull();
  expect(screen.getByRole('radio', { name: /Mantener/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: /Mantener/ }));
  next();
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('profile', expect.objectContaining({ ed_screen_positive: 1, goal: 'mantener' })));
});

it('menor de 18 años no puede continuar (la app es solo para adultos)', () => {
  render(<Bienvenida onDone={vi.fn()} onWeek={vi.fn()} />);
  acceptDisclaimer(); pick(/Me muevo poco/); next();
  fillBody('2010-05-01'); next();
  expect(screen.getByText(/mayores de 18 años/)).toBeTruthy();
  expect(bodyDataError({ sex: 'M', birth_date: '2010-05-01', height_cm: '175', weight_kg: '70' }, '2026-12-12')).toMatch(/18 años/);
  expect(bodyDataError({ sex: 'M', birth_date: '2008-12-13', height_cm: '175', weight_kg: '70' }, '2026-12-12')).toMatch(/18 años/);
  expect(bodyDataError({ sex: 'M', birth_date: '2008-12-12', height_cm: '175', weight_kg: '70' }, '2026-12-12')).toBe('');
});

it('"Armar mi semana" guarda y abre el flujo de entrenos', async () => {
  const onWeek = vi.fn(), onDone = vi.fn();
  render(<Bienvenida onDone={onDone} onWeek={onWeek} />);
  acceptDisclaimer(); pick(/Me muevo poco/); next();
  fillBody(); next();
  next();
  answerScreening(); next();
  fireEvent.click(screen.getByRole('radio', { name: /Mantener/ }));
  next();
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
  acceptDisclaimer(); pick(/Me muevo poco/); next();
  fillBody(); next();
  next();
  answerScreening(); next();
  fireEvent.click(screen.getByRole('radio', { name: /Mantener/ }));
  next();
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/No se pudo guardar/);
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  await waitFor(() => expect(apiJson.mock.calls.filter((c) => c[1]?.method === 'PUT').length).toBe(2));
  expect((save.mock.calls as unknown[][]).filter((c) => c[0] === 'body_metric')).toHaveLength(1);
});

it('contexto clínico: embarazo bloquea déficit y guarda alergias, condiciones y medicamentos', async () => {
  render(<Bienvenida onDone={vi.fn()} onWeek={vi.fn()} />);
  acceptDisclaimer(); pick(/Me muevo poco/); next();
  fillBody(); next();
  expect(screen.getByText('¿Algo que debamos cuidar?')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Leche' }));
  fireEvent.click(screen.getByRole('button', { name: 'Embarazo' }));
  input('Medicamentos que tomes (opcional)', 'Levotiroxina 50 mcg');
  next();
  answerScreening(); next();
  expect(screen.queryByRole('radio', { name: /Bajar grasa/ })).toBeNull();
  expect(screen.getByText(/En embarazo o lactancia no calculamos metas para bajar de peso/)).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: /Mantener/ }));
  next();
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('profile', expect.objectContaining({
    allergies: '["leche"]', conditions: '["embarazo"]', medications: 'Levotiroxina 50 mcg',
  })));
});
