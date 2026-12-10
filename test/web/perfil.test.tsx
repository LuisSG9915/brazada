import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { Perfil } from '../../src/web/screens/Perfil';

it('guarda perfil y, si se captura, el peso', async () => {
  render(<Perfil />);
  fireEvent.click(screen.getByLabelText('Hombre'));
  fireEvent.input(screen.getByLabelText('Fecha de nacimiento'), { target: { value: '1991-03-02' } });
  fireEvent.input(screen.getByLabelText('Estatura (cm)'), { target: { value: '178' } });
  fireEvent.input(screen.getByLabelText('Peso de hoy (kg)'), { target: { value: '80.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar perfil' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('profile', expect.objectContaining({ sex: 'M', birth_date: '1991-03-02', height_cm: 178, goal: 'mantener', protein_g_per_kg: 1.8, pool_length_m: 25 })));
  expect(save).toHaveBeenCalledWith('body_metric', expect.objectContaining({ weight_kg: 80.5, id: expect.any(String) }));
});

it('proteína fuera de 1.6–2.2 no se guarda', async () => {
  save.mockClear();
  render(<Perfil />);
  fireEvent.input(screen.getByLabelText('Proteína (g por kg)'), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar perfil' }));
  expect(await screen.findByText('La proteína va de 1.6 a 2.2 g por kg.')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});
