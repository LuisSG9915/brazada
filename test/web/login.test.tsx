import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const apiFetch = vi.fn(async (path: string) => new Response(path.endsWith('verify') ? '{"userId":"u1"}' : null, { status: path.endsWith('verify') ? 200 : 204 }));
vi.mock('../../src/web/api', () => ({ apiFetch: (...a: any[]) => (apiFetch as any)(...a), apiJson: vi.fn() }));

import { Login } from '../../src/web/screens/Login';

it('pide email, luego código de 6 dígitos y entra', async () => {
  const onDone = vi.fn();
  render(<Login onDone={onDone} />);
  fireEvent.input(screen.getByLabelText('Correo'), { target: { value: 'a@b.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
  const code = await screen.findByLabelText('Código');
  expect(code.getAttribute('autocomplete')).toBe('one-time-code');
  fireEvent.input(code, { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(JSON.parse((apiFetch.mock.calls[1] as any)[1].body)).toEqual({ email: 'a@b.com', code: '123456' });
});

it('código incorrecto muestra cómo seguir', async () => {
  apiFetch.mockImplementation(async (path: string) => new Response(null, { status: path.endsWith('verify') ? 401 : 204 }));
  render(<Login onDone={vi.fn()} />);
  fireEvent.input(screen.getByLabelText('Correo'), { target: { value: 'a@b.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
  fireEvent.input(await screen.findByLabelText('Código'), { target: { value: '000000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(await screen.findByText('Código incorrecto o vencido. Revisa el correo o pide uno nuevo.')).toBeTruthy();
});

it('si el servidor no puede enviar el correo, lo dice sin culpar al correo', async () => {
  apiFetch.mockImplementation(async () => new Response(null, { status: 503 }));
  render(<Login onDone={vi.fn()} />);
  fireEvent.input(screen.getByLabelText('Correo'), { target: { value: 'a@b.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
  expect(await screen.findByText('No pudimos enviar el correo. Inténtalo en unos minutos.')).toBeTruthy();
});
