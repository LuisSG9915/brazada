import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/preact';

let reply: () => Promise<any>;
vi.mock('../../src/web/api', () => ({ apiJson: () => reply(), apiFetch: vi.fn() }));
import { Hallazgos } from '../../src/web/screens/Hallazgos';

it('muestra cada hallazgo con su detalle y la nota de que no son causas', async () => {
  reply = async () => ({ days_logged: 50, findings: [{ id: 'entreno_calorias', title: 'Comes más los días que entrenas', detail: 'Los días con entreno promedias 2400 kcal.', samples: 40 }] });
  render(<Hallazgos />);
  expect(await screen.findByText('Comes más los días que entrenas')).toBeTruthy();
  expect(screen.getByText('Basado en 40 días.')).toBeTruthy();
  expect(screen.getByText(/no causas ni consejo médico/)).toBeTruthy();
});

it('sin patrones: explica cuántos días lleva y que faltan datos', async () => {
  reply = async () => ({ days_logged: 1, findings: [] });
  render(<Hallazgos />);
  expect(await screen.findByText('Todavía no hay patrones claros')).toBeTruthy();
  expect(screen.getByText(/Llevas 1 día registrado/)).toBeTruthy();
});

it('sin conexión', async () => {
  reply = async () => { throw new Error('offline'); };
  render(<Hallazgos />);
  expect(await screen.findByText('Sin conexión')).toBeTruthy();
});

it('muestra la categoría de los nuevos hallazgos (sueño, entreno, micronutrientes)', async () => {
  reply = async () => ({
    days_logged: 35,
    findings: [
      { id: 'cena_tardia_sueno', category: 'sueno', title: 'Cuando cenas tarde duermes menos', detail: 'Detalle sueño.', samples: 20 },
      { id: 'micronutrientes_bajos', category: 'micronutrientes', title: 'Algunos micronutrientes estuvieron bajos esta semana', detail: 'Detalle micros.', samples: 7 },
    ],
  });
  render(<Hallazgos />);
  expect(await screen.findByText('Cuando cenas tarde duermes menos')).toBeTruthy();
  expect(screen.getByText('Sueño')).toBeTruthy();
  expect(screen.getByText('Micronutrientes')).toBeTruthy();
});
