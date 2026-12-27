import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const { apiFetch, shareFile, isNativePlatform, getPlatform, clearLocalData } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  shareFile: vi.fn(),
  isNativePlatform: vi.fn(() => false),
  getPlatform: vi.fn(() => 'web'),
  clearLocalData: vi.fn(async () => {}),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => isNativePlatform(),
    getPlatform: () => getPlatform(),
  },
  registerPlugin: () => ({ shareFile }),
}));
vi.mock('../../src/web/api', () => ({ apiFetch: (...a: any[]) => apiFetch(...a) }));
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), clearLocalData: () => clearLocalData() }));

import { DeleteAccountCard } from '../../src/web/components/DeleteAccountCard';
import { ExportCard } from '../../src/web/components/ExportCard';

beforeEach(() => {
  apiFetch.mockReset();
  shareFile.mockReset();
  clearLocalData.mockClear();
  isNativePlatform.mockReset();
  isNativePlatform.mockReturnValue(false);
  getPlatform.mockReset();
  getPlatform.mockReturnValue('web');
});

it('eliminar cuenta exige escribir ELIMINAR y luego llama al endpoint, limpia lo local y avisa', async () => {
  apiFetch.mockResolvedValue(new Response(null, { status: 204 }));
  const onDeleted = vi.fn();
  render(<DeleteAccountCard onDeleted={onDeleted} />);
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar mi cuenta' }));
  const final = screen.getByRole('button', { name: 'Eliminar definitivamente' }) as HTMLButtonElement;
  expect(final.disabled).toBe(true);
  fireEvent.input(screen.getByLabelText('Escribe ELIMINAR para confirmar'), { target: { value: 'eliminar' } });
  expect(final.disabled).toBe(false);
  fireEvent.click(final);
  await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  expect(apiFetch).toHaveBeenCalledWith('/api/account/delete', {
    method: 'POST',
    body: JSON.stringify({ confirm: 'ELIMINAR' }),
  });
  expect(clearLocalData).toHaveBeenCalled();
});

it('si falla el borrado muestra error y no limpia ni navega', async () => {
  apiFetch.mockResolvedValue(new Response(null, { status: 500 }));
  const onDeleted = vi.fn();
  render(<DeleteAccountCard onDeleted={onDeleted} />);
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar mi cuenta' }));
  fireEvent.input(screen.getByLabelText('Escribe ELIMINAR para confirmar'), { target: { value: 'ELIMINAR' } });
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar definitivamente' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/No se pudo eliminar/);
  expect(clearLocalData).not.toHaveBeenCalled();
  expect(onDeleted).not.toHaveBeenCalled();
});

it('en web ofrece abrir el reporte para imprimir', () => {
  render(<ExportCard />);
  const link = screen.getByRole('link', { name: 'Abrir reporte para imprimir' });
  expect(link.getAttribute('href')).toMatch(/^\/api\/export\/report\/\d{4}-\d{2}-\d{2}$/);
  expect(link.getAttribute('target')).toBe('_blank');
});

it('en Android la exportación usa el plugin nativo en lugar de ocultarse', async () => {
  isNativePlatform.mockReturnValue(true);
  getPlatform.mockReturnValue('android');
  shareFile.mockResolvedValue({ shared: true });
  render(<ExportCard />);
  expect(screen.getByText('Tus datos')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Todo en JSON' }));
  await waitFor(() =>
    expect(shareFile).toHaveBeenCalledWith({
      path: '/api/export/data.json',
      filename: 'tali-fitness-datos.json',
      mimeType: 'application/json',
    }),
  );
  expect(apiFetch).not.toHaveBeenCalled();
});

it('en Android el reporte y CSV también pasan por el plugin nativo', async () => {
  isNativePlatform.mockReturnValue(true);
  getPlatform.mockReturnValue('android');
  shareFile.mockResolvedValue({ shared: true });
  render(<ExportCard />);
  fireEvent.click(screen.getByRole('button', { name: 'Reporte de 4 semanas' }));
  await waitFor(() =>
    expect(shareFile).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'tali-fitness-reporte.html', mimeType: 'text/html' }),
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Peso (CSV)' }));
  await waitFor(() =>
    expect(shareFile).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'tali-fitness-body_metrics.csv', mimeType: 'text/csv' }),
    ),
  );
});

it('403 reautenticacion_requerida: pide código, y tras confirmar repite el borrado', async () => {
  const onDeleted = vi.fn();
  apiFetch.mockImplementation(async (path: string) => {
    if (path === '/api/account/delete') {
      return apiFetch.mock.calls.filter((c) => c[0] === '/api/account/delete').length === 1
        ? new Response('{"error":"reautenticacion_requerida"}', { status: 403 })
        : new Response(null, { status: 204 });
    }
    if (path === '/api/me') return new Response('{"email":"a@b.co"}', { status: 200 });
    if (path === '/api/auth/request') return new Response(null, { status: 204 });
    if (path === '/api/auth/verify') return new Response('{"userId":"u"}', { status: 200 });
    return new Response(null, { status: 404 });
  });
  render(<DeleteAccountCard onDeleted={onDeleted} />);
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar mi cuenta' }));
  fireEvent.input(screen.getByLabelText('Escribe ELIMINAR para confirmar'), { target: { value: 'ELIMINAR' } });
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar definitivamente' }));
  const send = await screen.findByRole('button', { name: 'Enviarme un código' });
  await waitFor(() => expect((send as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(send);
  fireEvent.input(await screen.findByLabelText('Código que te llegó al correo'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
  await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  expect(clearLocalData).toHaveBeenCalled();
});
