import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const tortilla = { name_es: 'Tortilla de maíz', food_id: 'usda_2707823', grams: 60, ai_grams: 60, confidence: 0.9,
  nutrients: { kcal: 130.8, protein_g: 3.4, carbs_g: 26.8, fat_g: 1.7, fiber_g: 3.8, sodium_mg: 27, potassium_mg: 111.6, magnesium_mg: 43.2, calcium_mg: 48.6, iron_mg: 0.7 } };

let transcribe: () => Promise<any>;
const apiJson = vi.fn(async (path: string, _init?: RequestInit): Promise<any> => {
  if (path === '/api/meals/transcribe') return transcribe();
  if (path === '/api/meals/parse') return { items: [tortilla], hidden_additions: [], question: null, ai_run_id: 'r1' };
  return [];
});
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));
const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a), remove: vi.fn() }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

let startRecording: () => Promise<any>;
vi.mock('../../src/web/voice', () => ({ voiceSupported: () => true, startRecording: () => startRecording() }));

import { NuevaComida } from '../../src/web/screens/NuevaComida';
import { localDb } from '../../src/web/db/local';

beforeEach(async () => {
  save.mockClear(); apiJson.mockClear();
  transcribe = async () => ({ text: 'dos tortillas', ai_run_id: 'w1' });
  startRecording = async () => ({ stop: async () => 'data:audio/webm;base64,AAAA', cancel: vi.fn() });
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

async function dictate() {
  fireEvent.click(screen.getByRole('button', { name: /Dictar/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Detener/ }));
}

it('dictar llena el texto con la transcripción, se interpreta y se guarda como voz', async () => {
  render(<NuevaComida />);
  await dictate();
  await waitFor(() => expect((screen.getByLabelText('¿Qué comiste?') as HTMLTextAreaElement).value).toBe('dos tortillas'));
  const call = apiJson.mock.calls.find((c) => c[0] === '/api/meals/transcribe')!;
  expect(JSON.parse(String(call[1]!.body))).toEqual({ audio: 'data:audio/webm;base64,AAAA' });
  fireEvent.click(screen.getByRole('button', { name: 'Interpretar' }));
  await screen.findByText('Tortilla de maíz');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('meal', expect.objectContaining({ input_mode: 'voice', raw_input: 'dos tortillas' })));
});

it('lo dictado se agrega al texto que ya había', async () => {
  render(<NuevaComida />);
  fireEvent.input(screen.getByLabelText('¿Qué comiste?'), { target: { value: 'café' } });
  await dictate();
  await waitFor(() => expect((screen.getByLabelText('¿Qué comiste?') as HTMLTextAreaElement).value).toBe('café dos tortillas'));
});

it('si no se entiende o excede la cuota lo avisa', async () => {
  transcribe = async () => ({ error: 'no_entendido' });
  render(<NuevaComida />);
  await dictate();
  expect(await screen.findByText(/No te entendimos/)).toBeTruthy();
  transcribe = async () => { throw Object.assign(new Error('x'), { status: 429 }); };
  await dictate();
  expect(await screen.findByText(/límite de usos de IA/)).toBeTruthy();
});

it('sin permiso de micrófono avisa y deja escribir', async () => {
  startRecording = async () => { throw new Error('denied'); };
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('button', { name: /Dictar/ }));
  expect(await screen.findByText(/No pudimos usar el micrófono/)).toBeTruthy();
});
