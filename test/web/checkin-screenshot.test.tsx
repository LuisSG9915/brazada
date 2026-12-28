import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));

const compressScreenshot = vi.fn(async () => 'data:image/webp;base64,AAAA');
vi.mock('../../src/web/image', async (orig) => ({
  ...(await orig<any>()),
  compressScreenshot: (...a: any[]) => (compressScreenshot as any)(...a),
}));

import { CheckIn } from '../../src/web/screens/CheckIn';

beforeEach(() => {
  save.mockClear();
  apiJson.mockReset();
  compressScreenshot.mockReset();
  compressScreenshot.mockResolvedValue('data:image/webp;base64,AAAA');
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

function pickFile() {
  const input = screen.getByLabelText('Subir captura de Health Connect (opcional)') as HTMLInputElement;
  const file = new File(['png'], 'sleep.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  fireEvent.change(input);
}

it('subir captura de Health Connect prellena sueño, fases, FC/VFC y guarda con source screenshot', async () => {
  apiJson.mockResolvedValue({
    sleep_h: 7.25,
    bed_time: '23:30',
    wake_time: '06:45',
    deep_min: 85,
    rem_min: 110,
    light_min: 240,
    awake_min: 18,
    score: 81,
    resting_hr: 54,
    hrv_ms: 48,
    note: null,
    ai_run_id: 'run1',
  });

  render(<CheckIn detailed />);
  pickFile();

  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith('/api/wellness/parse-sleep', {
      method: 'POST',
      body: JSON.stringify({ image: 'data:image/webp;base64,AAAA' }),
    }),
  );

  expect((screen.getByLabelText('Me dormí a las') as HTMLInputElement).value).toBe('23:30');
  expect((screen.getByLabelText('Desperté a las') as HTMLInputElement).value).toBe('06:45');
  expect((screen.getByLabelText('Horas que marca mi reloj (opcional)') as HTMLInputElement).value).toBe('7.25');
  expect((screen.getByLabelText('FC en reposo (lpm)') as HTMLInputElement).value).toBe('54');
  expect((screen.getByLabelText('VFC / HRV (ms)') as HTMLInputElement).value).toBe('48');
  expect(screen.getByText(/Profundo 85 min · REM 110 min · Ligero 240 min · Despierto 18 min/)).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'wellness',
      expect.objectContaining({
        sleep_h: 7.25,
        bed_time: '23:30',
        wake_time: '06:45',
        resting_hr: 54,
        hrv_ms: 48,
        source: 'screenshot',
      }),
    ),
  );
});

it('permite corregir las horas después de leer la captura', async () => {
  apiJson.mockResolvedValue({
    sleep_h: 7.25,
    bed_time: '23:30',
    wake_time: '06:45',
    deep_min: null,
    rem_min: null,
    light_min: null,
    awake_min: null,
    score: null,
    resting_hr: null,
    hrv_ms: null,
    note: null,
  });

  render(<CheckIn detailed />);
  pickFile();

  await waitFor(() =>
    expect((screen.getByLabelText('Horas que marca mi reloj (opcional)') as HTMLInputElement).value).toBe('7.25'),
  );
  fireEvent.input(screen.getByLabelText('Horas que marca mi reloj (opcional)'), { target: { value: '7.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'wellness',
      expect.objectContaining({ sleep_h: 7.5, bed_time: '23:30', wake_time: '06:45', source: 'screenshot' }),
    ),
  );
});

it('si falla la lectura (no_entendido o 429) muestra aviso y deja capturar a mano', async () => {
  apiJson.mockResolvedValueOnce({ error: 'no_entendido', note: 'Imagen borrosa.' });

  render(<CheckIn detailed />);
  pickFile();
  expect(await screen.findByText('Imagen borrosa.')).toBeTruthy();

  apiJson.mockRejectedValueOnce(Object.assign(new Error('cuota'), { status: 429 }));
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText(/límite de lecturas con IA/)).toBeTruthy();

  fireEvent.input(screen.getByLabelText('Horas que marca mi reloj (opcional)'), { target: { value: '6.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('wellness', expect.objectContaining({ sleep_h: 6.5, source: 'manual' })),
  );
});

it('sin permiso de salud dice cómo darlo, no culpa a la conexión', async () => {
  apiJson.mockRejectedValueOnce(
    Object.assign(new Error('x'), { status: 403, body: { error: 'consentimiento_requerido' } }),
  );
  render(<CheckIn detailed />);
  pickFile();
  expect(await screen.findByText(/necesitamos tu permiso sobre tus datos de salud/)).toBeTruthy();
});
