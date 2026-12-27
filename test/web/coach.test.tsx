import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));
vi.mock('../../src/web/back', async (orig) => ({ ...(await orig<any>()), navigateBack: vi.fn() }));

import { Coach } from '../../src/web/screens/Coach';

beforeEach(() => {
  apiJson.mockReset();
});

afterEach(() => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

const clickSuggestion = () => fireEvent.click(screen.getByRole('button', { name: '¿Cómo voy esta semana?' }));

it('una pregunta sugerida se envía con clave de idempotencia y muestra la respuesta', async () => {
  apiJson.mockResolvedValue({ answer: 'Vas bien esta semana.' });
  render(<Coach />);
  clickSuggestion();
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith(
      '/api/ai/coach',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('¿Cómo voy esta semana?'),
        headers: expect.objectContaining({ 'idempotency-key': expect.any(String) }),
      }),
    ),
  );
  expect(await screen.findByText('Vas bien esta semana.')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Tali responde' })).toBeTruthy();
  expect(screen.getByText(/Preguntaste: ¿Cómo voy esta semana\?/)).toBeTruthy();
});

it('escribir la pregunta y pulsar Preguntar también funciona', async () => {
  apiJson.mockResolvedValue({ answer: 'Claro que sí.' });
  render(<Coach />);
  fireEvent.input(screen.getByLabelText('Tu pregunta'), { target: { value: '¿Qué como hoy?' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preguntar' }));
  expect(await screen.findByText('Claro que sí.')).toBeTruthy();
});

it('muestra el estado de carga mientras responde', async () => {
  let resolve!: (v: unknown) => void;
  apiJson.mockReturnValue(
    new Promise((r) => {
      resolve = r;
    }),
  );
  render(<Coach />);
  clickSuggestion();
  expect(screen.getByRole('status').textContent).toContain('Revisando tus datos');
  expect((screen.getByRole('button', { name: 'Preguntando…' }) as HTMLButtonElement).disabled).toBe(true);
  resolve({ answer: 'Listo.' });
  expect(await screen.findByText('Listo.')).toBeTruthy();
});

it('cuota agotada (429) muestra el aviso del límite diario', async () => {
  apiJson.mockRejectedValue(Object.assign(new Error('api 429'), { status: 429 }));
  render(<Coach />);
  clickSuggestion();
  expect(await screen.findByText(/Llegaste al límite de preguntas con IA de hoy/)).toBeTruthy();
});

it('respuesta no entendida pide reintentar', async () => {
  apiJson.mockResolvedValue({ error: 'no_entendido' });
  render(<Coach />);
  clickSuggestion();
  expect(await screen.findByText(/No pude armar una respuesta/)).toBeTruthy();
});

it('sin señal avisa que el coach necesita conexión y no llama a la API', async () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
  render(<Coach />);
  clickSuggestion();
  expect(await screen.findByText(/necesita señal/)).toBeTruthy();
  expect(apiJson).not.toHaveBeenCalled();
});

it('error de red muestra el aviso de conexión', async () => {
  apiJson.mockRejectedValue(new TypeError('Failed to fetch'));
  render(<Coach />);
  clickSuggestion();
  expect(await screen.findByText(/No hubo respuesta/)).toBeTruthy();
});

it('hilo: la segunda pregunta se suma a la primera y se puede valorar', async () => {
  apiJson.mockResolvedValueOnce({ answer: 'Primera.' }).mockResolvedValueOnce({ answer: 'Segunda.' });
  render(<Coach />);
  clickSuggestion();
  expect(await screen.findByText('Primera.')).toBeTruthy();
  fireEvent.input(screen.getByLabelText('Tu siguiente pregunta'), { target: { value: '¿Y mañana?' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preguntar' }));
  expect(await screen.findByText('Segunda.')).toBeTruthy();
  expect(screen.getByText('Primera.')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'No me sirvió' })[1]!);
  expect(screen.getAllByRole('button', { name: 'No me sirvió' })[1]!.getAttribute('aria-pressed')).toBe('true');
});

it('respuesta de crisis no pide valoración', async () => {
  apiJson.mockResolvedValue({ answer: 'Estoy aquí.', crisis: 'crisis' });
  render(<Coach />);
  clickSuggestion();
  expect(await screen.findByText('Estoy aquí.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'No me sirvió' })).toBeNull();
});

it('la segunda pregunta manda el hilo previo como historial', async () => {
  apiJson.mockResolvedValueOnce({ answer: 'Primera.' }).mockResolvedValueOnce({ answer: 'Segunda.' });
  render(<Coach />);
  clickSuggestion();
  await screen.findByText('Primera.');
  fireEvent.input(screen.getByLabelText('Tu siguiente pregunta'), { target: { value: '¿Y mañana?' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preguntar' }));
  await screen.findByText('Segunda.');
  const body = JSON.parse(apiJson.mock.calls[1]![1].body);
  expect(body.history).toEqual([{ q: '¿Cómo voy esta semana?', a: 'Primera.' }]);
});

it('muestra tarjetas accionables según el tema y las omite en crisis', async () => {
  apiJson.mockResolvedValueOnce({ answer: 'Descansa bien esta noche y cuida tu espalda.' });
  const first = render(<Coach />);
  fireEvent.click(screen.getByRole('button', { name: '¿Cómo duermo mejor?' }));
  expect(await screen.findByText(/Descansa bien/)).toBeTruthy();
  expect(screen.getByRole('link', { name: /Ritual de buenas noches/ }).getAttribute('href')).toBe('/buenas-noches');
  first.unmount();

  apiJson.mockResolvedValueOnce({ answer: 'Estoy aquí.', crisis: 'crisis' });
  render(<Coach />);
  fireEvent.click(screen.getByRole('button', { name: '¿Cómo duermo mejor?' }));
  expect(await screen.findByText('Estoy aquí.')).toBeTruthy();
  expect(screen.queryByRole('group', { name: 'Acciones sugeridas' })).toBeNull();
});
