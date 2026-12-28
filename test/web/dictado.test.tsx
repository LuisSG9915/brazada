import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const tortilla = {
  name_es: 'Tortilla de maíz',
  food_id: 'usda_2707823',
  grams: 60,
  ai_grams: 60,
  confidence: 0.9,
  nutrients: {
    kcal: 130.8,
    protein_g: 3.4,
    carbs_g: 26.8,
    fat_g: 1.7,
    fiber_g: 3.8,
    sodium_mg: 27,
    potassium_mg: 111.6,
    magnesium_mg: 43.2,
    calcium_mg: 48.6,
    iron_mg: 0.7,
  },
};

let transcribe: () => Promise<any>;
const apiJson = vi.fn(async (path: string, _init?: RequestInit): Promise<any> => {
  if (path === '/api/meals/transcribe') return transcribe();
  if (path === '/api/meals/parse') return { items: [tortilla], hidden_additions: [], question: null, ai_run_id: 'r1' };
  return [];
});
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));
const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
  remove: vi.fn(),
}));
vi.mock('../../src/web/db/sync', () => ({
  syncNow: vi.fn(async () => ({ sent: 0, received: 0 })),
  processPendingAi: vi.fn(async () => ({ processed: 0, ready: 0, failed: 0 })),
}));

let startRecording: (onAutoStop?: () => void) => Promise<any>;
vi.mock('../../src/web/voice', () => ({
  voiceSupported: () => true,
  startRecording: (onAutoStop?: () => void) => startRecording(onAutoStop),
}));

import { NuevaComida } from '../../src/web/screens/NuevaComida';
import { localDb } from '../../src/web/db/local';

beforeEach(async () => {
  localStorage.removeItem('brazada.meal_draft');
  save.mockClear();
  apiJson.mockClear();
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
  await waitFor(() =>
    expect((screen.getByLabelText('¿Qué comiste?') as HTMLTextAreaElement).value).toBe('dos tortillas'),
  );
  const call = apiJson.mock.calls.find((c) => c[0] === '/api/meals/transcribe')!;
  expect(JSON.parse(String(call[1]!.body))).toEqual({ audio: 'data:audio/webm;base64,AAAA' });
  fireEvent.click(screen.getByRole('button', { name: 'Interpretar' }));
  await screen.findByText('Tortilla de maíz');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'meal',
      expect.objectContaining({ input_mode: 'voice', raw_input: 'dos tortillas' }),
    ),
  );
});

it('lo dictado se agrega al texto que ya había', async () => {
  render(<NuevaComida />);
  fireEvent.input(screen.getByLabelText('¿Qué comiste?'), { target: { value: 'café' } });
  await dictate();
  await waitFor(() =>
    expect((screen.getByLabelText('¿Qué comiste?') as HTMLTextAreaElement).value).toBe('café dos tortillas'),
  );
});

it('si no se entiende o excede la cuota lo avisa', async () => {
  transcribe = async () => ({ error: 'no_entendido' });
  render(<NuevaComida />);
  await dictate();
  expect(await screen.findByText(/No te entendimos/)).toBeTruthy();
  transcribe = async () => {
    throw Object.assign(new Error('x'), { status: 429 });
  };
  await dictate();
  expect(await screen.findByText(/límite de usos de IA/)).toBeTruthy();
});

it('sin permiso de micrófono avisa y deja escribir', async () => {
  startRecording = async () => {
    throw new Error('denied');
  };
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('button', { name: /Dictar/ }));
  expect(await screen.findByText(/No pudimos usar el micrófono/)).toBeTruthy();
});

it('onAutoStop (45 s) detiene la grabación y transcribe automáticamente', async () => {
  let triggerAutoStop: (() => void) | undefined;
  startRecording = async (onAutoStop?: () => void) => {
    triggerAutoStop = onAutoStop;
    return { stop: async () => 'data:audio/webm;base64,AUTO', cancel: vi.fn() };
  };
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('button', { name: /Dictar/ }));
  await screen.findByRole('button', { name: /Detener/ });
  expect(triggerAutoStop).toBeTypeOf('function');
  triggerAutoStop!();
  await waitFor(() =>
    expect((screen.getByLabelText('¿Qué comiste?') as HTMLTextAreaElement).value).toBe('dos tortillas'),
  );
  expect(screen.getByRole('button', { name: /Dictar/ })).toBeTruthy();
});

it('desmontar durante grabación cancela y libera el micrófono', async () => {
  const cancel = vi.fn();
  startRecording = async () => ({ stop: async () => 'data:audio/webm;base64,AAAA', cancel });
  const { unmount } = render(<NuevaComida />);
  fireEvent.click(screen.getByRole('button', { name: /Dictar/ }));
  await screen.findByRole('button', { name: /Detener/ });
  unmount();
  await waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
});

it('voice.startRecording libera las pistas del micrófono y rechaza stop() si MediaRecorder emite onerror', async () => {
  const actualVoice = await vi.importActual<typeof import('../../src/web/voice')>('../../src/web/voice');
  const stopTrack = vi.fn();
  const fakeStream = { getTracks: () => [{ stop: stopTrack }] };
  const origMedia = navigator.mediaDevices;
  const origMR = (globalThis as any).MediaRecorder;
  const recorders: any[] = [];
  class FakeMediaRecorder {
    state = 'inactive';
    mimeType = 'audio/webm';
    ondataavailable: any = null;
    onstop: any = null;
    onerror: any = null;
    constructor(_s: any) {
      recorders.push(this);
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      this.onstop?.();
    }
  }
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn(async () => fakeStream) },
  });
  (globalThis as any).MediaRecorder = FakeMediaRecorder;
  try {
    const rec = await actualVoice.startRecording();
    recorders[0].onerror({ error: new Error('mic_fallo') });
    expect(stopTrack).toHaveBeenCalledTimes(1);
    await expect(rec.stop()).rejects.toThrow('mic_fallo');
  } finally {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: origMedia });
    (globalThis as any).MediaRecorder = origMR;
  }
});

it('sin permiso de salud dice cómo darlo, no culpa a la conexión', async () => {
  transcribe = async () => {
    throw Object.assign(new Error('x'), { status: 403, body: { error: 'consentimiento_requerido' } });
  };
  render(<NuevaComida />);
  await dictate();
  expect(await screen.findByText(/necesitamos tu permiso sobre tus datos de salud/)).toBeTruthy();
});
