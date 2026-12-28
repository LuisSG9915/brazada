import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import type { FeedbackItem } from '../../src/shared/feedback';

const apiFetch = vi.fn();
const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({
  apiJson: (...a: unknown[]) => apiJson(...a),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
}));
import { Ayuda } from '../../src/web/screens/Ayuda';
import { FeedbackInbox } from '../../src/web/components/FeedbackInbox';

beforeEach(() => {
  apiFetch.mockReset();
  apiJson.mockReset();
  history.replaceState(null, '', '/ayuda');
});

const ok = () => new Response(null, { status: 204 });
const write = (text: string) => fireEvent.input(screen.getByLabelText('Cuéntanos'), { target: { value: text } });
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
const sent = (i = 0) => JSON.parse(apiFetch.mock.calls[i]![1].body);

it('envía el tipo, el mensaje y la pantalla de la que venía, y lo confirma', async () => {
  history.replaceState(null, '', '/ayuda?desde=%2Fprogreso');
  apiFetch.mockResolvedValue(ok());
  render(<Ayuda />);
  fireEvent.click(screen.getByRole('radio', { name: 'Una idea' }));
  write('  Quiero gráficas  ');
  send();
  expect(await screen.findByText(/Recibimos tu mensaje/)).toBeTruthy();
  expect(apiFetch.mock.calls[0]![0]).toBe('/api/feedback');
  expect(sent()).toMatchObject({ kind: 'idea', message: 'Quiero gráficas', route: '/progreso' });
});

it('sin texto no envía y pide escribir algo', () => {
  render(<Ayuda />);
  send();
  expect(screen.getByRole('alert').textContent).toMatch(/Escribe/);
  write('Ya escribí');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(apiFetch).not.toHaveBeenCalled();
});

it('si falla conserva el texto, ofrece el correo y reintenta con el mismo id', async () => {
  apiFetch.mockResolvedValueOnce(new Response(null, { status: 500 })).mockResolvedValueOnce(ok());
  render(<Ayuda />);
  write('No abre');
  send();
  expect((await screen.findByRole('alert')).textContent).toMatch(/No se pudo enviar/);
  expect((screen.getByLabelText('Cuéntanos') as HTMLTextAreaElement).value).toBe('No abre');
  send();
  await screen.findByText(/Recibimos tu mensaje/);
  expect(sent(1).id).toBe(sent(0).id);
});

it('explica el límite diario', async () => {
  apiFetch.mockResolvedValue(new Response(null, { status: 429 }));
  render(<Ayuda />);
  write('Otra cosa');
  send();
  expect((await screen.findByRole('alert')).textContent).toMatch(/mañana/);
});

it('si el mensaje suena a crisis, muestra a quién llamar: aquí nadie contesta al momento', () => {
  render(<Ayuda />);
  expect(screen.queryByText(/800 911 2000/)).toBeNull();
  write('ya no quiero vivir');
  expect(screen.getByRole('status').textContent).toMatch(/800 911 2000/);
});

const item: FeedbackItem = {
  id: 'fb-1',
  kind: 'problema',
  message: 'No guarda mi cena',
  route: '/comida/nueva',
  device: 'Pixel 8',
  email: 'ana@x.com',
  created_at: '2026-12-28T10:00:00Z',
  resolved_at: null,
};

it('el revisor ve los mensajes, contesta por correo y los marca como atendidos', async () => {
  apiJson.mockResolvedValue([item]);
  apiFetch.mockResolvedValue(ok());
  render(<FeedbackInbox />);
  expect(await screen.findByText('No guarda mi cena')).toBeTruthy();
  expect(screen.getByText(/1 sin atender/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Contestar a ana@x.com' }).getAttribute('href')).toMatch(
    /^mailto:ana@x\.com\?/,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Marcar atendido' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reabrir' })).toBeTruthy());
  expect(apiFetch.mock.calls[0]![0]).toBe('/api/feedback/fb-1/resolve');
  expect(sent()).toEqual({ resolved: true });
});

it('si no se pudo marcar, lo dice y lo deja pendiente', async () => {
  apiJson.mockResolvedValue([item]);
  apiFetch.mockResolvedValue(new Response(null, { status: 500 }));
  render(<FeedbackInbox />);
  fireEvent.click(await screen.findByRole('button', { name: 'Marcar atendido' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/No se pudo/);
  expect(screen.getByRole('button', { name: 'Marcar atendido' })).toBeTruthy();
});
