import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConsentCard } from '../../src/web/components/ConsentCard';
import { ProgressPhotos } from '../../src/web/components/ProgressPhotos';
import { clearLocalData, localDb } from '../../src/web/db/local';

const { apiJson, apiFetch } = vi.hoisted(() => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));
vi.mock('../../src/web/api', () => ({ apiJson, apiFetch }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => undefined) }));
vi.mock('../../src/web/image', () => ({ compressMealPhoto: vi.fn(async () => 'data:image/webp;base64,AAAA') }));

const P = (id: string, local_date: string, pose = 'frente') => ({ id, local_date, pose, ext: 'webp' });
let state: { consent: boolean; photos: ReturnType<typeof P>[] };
beforeEach(async () => {
  apiJson.mockReset();
  apiFetch.mockReset();
  localStorage.clear();
  apiJson.mockImplementation(async (_p: string, init?: RequestInit) => (init?.method ? { ok: true } : state));
  await localDb.table('body_metric').clear();
});
afterEach(cleanup);

it('sin permiso no deja subir; al aceptar se activa', async () => {
  state = { consent: false, photos: [] };
  render(<ProgressPhotos />);
  const btn = (await screen.findByRole('button', { name: 'Activar fotos' })) as HTMLButtonElement;
  expect(btn.disabled).toBe(true);
  expect(screen.queryByLabelText('Elegir foto')).toBeNull();
  fireEvent.click(screen.getByRole('checkbox'));
  state = { consent: true, photos: [] };
  fireEvent.click(btn);
  expect(await screen.findByLabelText('Elegir foto')).toBeTruthy();
  expect(apiJson).toHaveBeenCalledWith('/api/progress-photos/consent', { method: 'POST', body: '{}' });
});

it('compara la primera con la última y muestra el peso de cada día', async () => {
  state = {
    consent: true,
    photos: [P('a', '2026-01-01'), P('b', '2026-02-01'), P('c', '2026-03-02'), P('d', '2026-03-02', 'lado')],
  };
  await localDb.table('body_metric').put({ id: 'w', local_date: '2026-01-01', weight_kg: 82, updated_at: 'x' });
  render(<ProgressPhotos />);
  expect(await screen.findByText(/60 días/)).toBeTruthy();
  expect((await screen.findAllByText(/82 kg/)).length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText('Segunda'), { target: { value: 'b' } });
  expect(await screen.findByText(/31 días/)).toBeTruthy();
});

it('avisa antes de reemplazar, guarda y conserva la foto si falla la red', async () => {
  state = { consent: true, photos: [P('a', '2026-01-01')] };
  render(<ProgressPhotos />);
  fireEvent.input(await screen.findByLabelText('Fecha'), { target: { value: '2026-01-01' } });
  fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-01-01' } });
  fireEvent.change(screen.getByLabelText('Elegir foto'), {
    target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] },
  });
  expect(await screen.findByText(/la reemplaza/)).toBeTruthy();
  apiJson.mockRejectedValueOnce(new Error('red'));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar foto' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/sigue aquí/);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar foto' }));
  expect(await screen.findByText('Foto guardada.')).toBeTruthy();
});

it('con la sección oculta no muestra imágenes, pero deja borrarlas', async () => {
  state = { consent: true, photos: [P('a', '2026-01-01')] };
  const { container } = render(<ProgressPhotos onlyDelete />);
  fireEvent.click(await screen.findByRole('button', { name: /Borrar todas/ }));
  expect(container.querySelector('img')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Sí, borrar todas' }));
  await waitFor(() => expect(apiJson).toHaveBeenCalledWith('/api/progress-photos', { method: 'DELETE' }));
});

it('retirar el permiso general manda JSON: sin cuerpo el servidor responde 415', async () => {
  apiFetch.mockResolvedValue(new Response('{}'));
  const done = vi.fn();
  render(<ConsentCard onWithdrawn={done} />);
  fireEvent.click(screen.getByRole('button', { name: 'Retirar mi permiso' }));
  fireEvent.click(screen.getByRole('button', { name: 'Retirar permiso' }));
  await waitFor(() => expect(done).toHaveBeenCalled());
  expect(apiFetch).toHaveBeenCalledWith('/api/account/consent/withdraw', { method: 'POST', body: '{}' });
});

const NOTICE = 'Aviso sobre tus fotos';

it('avisa de la copia de seguridad una sola vez, y otra cuenta en el teléfono vuelve a verlo', async () => {
  state = { consent: true, photos: [P('a', '2026-01-01')] };
  render(<ProgressPhotos />);
  expect((await screen.findByRole('group', { name: NOTICE })).textContent).toMatch(/30 días como máximo/);
  fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
  expect(screen.queryByRole('group', { name: NOTICE })).toBeNull();
  cleanup();
  render(<ProgressPhotos />);
  await screen.findByLabelText('Elegir foto');
  expect(screen.queryByRole('group', { name: NOTICE })).toBeNull();
  cleanup();
  await clearLocalData();
  render(<ProgressPhotos />);
  expect(await screen.findByRole('group', { name: NOTICE })).toBeTruthy();
});

it('el aviso de la copia sale con la sección oculta si hay fotos, y no a quien nunca dio permiso', async () => {
  state = { consent: false, photos: [P('a', '2026-01-01')] };
  render(<ProgressPhotos onlyDelete />);
  expect(await screen.findByRole('group', { name: NOTICE })).toBeTruthy();
  cleanup();
  state = { consent: false, photos: [] };
  render(<ProgressPhotos />);
  await screen.findByRole('button', { name: 'Activar fotos' });
  expect(screen.queryByRole('group', { name: NOTICE })).toBeNull();
});
