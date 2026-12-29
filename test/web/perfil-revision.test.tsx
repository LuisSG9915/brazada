import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';

vi.mock('../../src/web/api', () => ({ apiFetch: vi.fn(), apiJson: vi.fn(async () => ({})) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/local-reminders', async (orig) => ({ ...(await orig<any>()), isNativeReminders: () => true }));

import { getLocalReminders } from '../../src/web/local-reminders';
import { Perfil } from '../../src/web/screens/Perfil';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('brazada.local_reminders', JSON.stringify({ on: true, desayuno: '11:00' }));
});
afterEach(cleanup);

it('«Revisión del domingo» empieza apagada, propone las 20:00 y se guarda', async () => {
  render(<Perfil seccion="avisos" />);
  const box = (await screen.findByRole('checkbox', { name: 'Revisión del domingo' })) as HTMLInputElement;
  const time = screen.getByLabelText('Hora recordatorio revisión del domingo') as HTMLInputElement;
  expect(box.checked).toBe(false);
  expect(time.disabled).toBe(true);
  expect(time.value).toBe('20:00');
  fireEvent.click(box);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar horarios' }));
  await waitFor(() => expect(getLocalReminders().revision).toBe('20:00'));
  expect(getLocalReminders().desayuno).toBe('11:00');
});
