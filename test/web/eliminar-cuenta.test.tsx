import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/preact';

const { apiFetch, clearLocalData } = vi.hoisted(() => ({ apiFetch: vi.fn(), clearLocalData: vi.fn(async () => {}) }));
vi.mock('../../src/web/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), clearLocalData: () => clearLocalData() }));
import { EliminarCuenta } from '../../src/web/screens/EliminarCuenta';
import { isPublicPage } from '../../src/web/public-pages';

beforeEach(() => {
  apiFetch.mockReset();
  clearLocalData.mockClear();
});

const type = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const reply = (status: number, body?: object) =>
  apiFetch.mockResolvedValueOnce(new Response(body ? JSON.stringify(body) : null, { status }));

async function toCode() {
  render(<EliminarCuenta />);
  reply(204);
  type('Correo de tu cuenta', 'ana@x.com');
  press('Enviarme un código');
  await screen.findByLabelText('Código de 6 dígitos');
}
async function confirm(status: number, body?: object) {
  await toCode();
  type('Código de 6 dígitos', '123456');
  type('Escribe ELIMINAR para confirmar', 'eliminar');
  reply(status, body);
  press('Eliminar definitivamente');
}

it('se abre sin sesión, igual que el acceso y la privacidad', () => {
  for (const p of ['/login', '/privacidad', '/eliminar-cuenta']) expect(isPublicPage(p)).toBe(true);
  for (const p of ['/', '/perfil/datos']) expect(isPublicPage(p)).toBe(false);
});

it('explica qué se borra y qué se conserva antes de pedir nada', () => {
  render(<EliminarCuenta />);
  const text = document.body.textContent!.replace(/\s+/g, ' ');
  expect(text).toContain('Tali Fitness');
  for (const t of [/Qué se borra/, /Qué se conserva/, /hasta 30 días/, /60 días/, /sin tu nombre ni tu correo/])
    expect(text).toMatch(t);
});

it('pide código, exige ELIMINAR y borra', async () => {
  await toCode();
  const btn = screen.getByRole('button', { name: 'Eliminar definitivamente' }) as HTMLButtonElement;
  type('Código de 6 dígitos', '123456');
  expect(btn.disabled).toBe(true);
  type('Escribe ELIMINAR para confirmar', 'eliminar');
  expect(btn.disabled).toBe(false);
  reply(200, { deleted: true, current: false });
  press('Eliminar definitivamente');
  expect(await screen.findByText(/Tu cuenta y tus datos se eliminaron/)).toBeTruthy();
  expect(apiFetch.mock.calls[1]![0]).toBe('/api/auth/delete-account');
  expect(JSON.parse(apiFetch.mock.calls[1]![1].body)).toEqual({
    email: 'ana@x.com',
    code: '123456',
    confirm: 'ELIMINAR',
  });
  // En este navegador puede haber otra cuenta abierta: sus datos no se tocan.
  expect(clearLocalData).not.toHaveBeenCalled();
});

it('si era la cuenta de este navegador, también limpia lo guardado aquí', async () => {
  await confirm(200, { deleted: true, current: true });
  await screen.findByText(/Tu cuenta y tus datos se eliminaron/);
  expect(clearLocalData).toHaveBeenCalledTimes(1);
});

it('dice cuando ese correo no tiene cuenta', async () => {
  await confirm(200, { deleted: false, current: false });
  expect(await screen.findByText(/No hay ninguna cuenta con ese correo/)).toBeTruthy();
});

it('código incorrecto y falla del servidor se explican sin dar por borrada la cuenta', async () => {
  await confirm(401);
  expect((await screen.findByRole('alert')).textContent).toMatch(/Código incorrecto o vencido/);
  reply(500);
  press('Eliminar definitivamente');
  expect(await screen.findByText(/No se pudo eliminar/)).toBeTruthy();
  expect(screen.queryByText(/se eliminaron/)).toBeNull();
});
