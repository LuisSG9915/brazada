import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));

import { CheckIn } from '../../src/web/screens/CheckIn';

beforeEach(() => save.mockClear());
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it('tres toques guardan el check-in en escala Hooper y terminan solos', async () => {
  const onDone = vi.fn();
  render(<CheckIn onDone={onDone} />);
  tap('¿Cómo dormiste? Bien');
  tap('¿Y tu energía? Baja');
  expect(save).not.toHaveBeenCalled();
  tap('¿Algún dolor o molestia? No');
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith('wellness', expect.objectContaining({
    sleep_quality: 2, fatigue: 6, stress: 4, soreness: 2, pain_regions: null, source: 'manual', local_date: expect.any(String),
  }));
});

it('responder de nuevo cambia la respuesta antes del tercer toque', async () => {
  const onDone = vi.fn();
  render(<CheckIn onDone={onDone} />);
  tap('¿Cómo dormiste? Mal');
  tap('¿Cómo dormiste? Regular');
  tap('¿Y tu energía? Alta');
  tap('¿Algún dolor o molestia? Sí');
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith('wellness', expect.objectContaining({ sleep_quality: 4, fatigue: 2, soreness: 5 }));
});

it('"Más detalle" abre el formulario completo con captura, dolor y peso', () => {
  render(<CheckIn />);
  expect(screen.queryByLabelText('Peso (kg, opcional)')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Más detalle/ }));
  expect(screen.getByLabelText('Peso (kg, opcional)')).toBeTruthy();
  expect(screen.getByLabelText('Subir captura de Health Connect (opcional)')).toBeTruthy();
});
