import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';
import { todayLocal } from '../../src/web/today';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));

import { Progreso } from '../../src/web/screens/Progreso';
import { localDb } from '../../src/web/db/local';

function data(over: Record<string, unknown> = {}) {
  const end = todayLocal();
  const days = Array.from({ length: 28 }, (_, i) => {
    const date = addDays(end, i - 27);
    const logged = i >= 24; // últimos 4 días
    return { date, kcal: logged ? 2000 : 0, protein_g: logged ? 120 : 0, meals: logged ? 2 : 0, workouts: i === 27 ? 1 : 0 };
  });
  return {
    end, days, targets: { kcal: 2400, protein_g: 144 },
    weights: [{ date: addDays(end, -20), kg: 82 }, { date: addDays(end, -10), kg: 81.4 }, { date: end, kg: 80.6 }],
    totals: { logged_days: 12, workouts: 3, swim_m: 400 }, ...over,
  };
}

beforeEach(async () => { apiJson.mockReset(); await Promise.all(localDb.tables.map((t) => t.clear())); });

it('muestra racha, peso e insignias ganadas', async () => {
  apiJson.mockResolvedValue(data());
  render(<Progreso />);
  expect(await screen.findByText('días seguidos')).toBeTruthy();
  expect(screen.getByLabelText('Racha').textContent).toMatch(/4/);
  expect(screen.getByText('80.6 kg')).toBeTruthy();
  expect(screen.getByText(/−1\.4 kg desde/)).toBeTruthy();
  expect(screen.getByLabelText('3 días seguidos: lograda')).toBeTruthy();
  expect(screen.getByLabelText(/Semana completa: Registra comidas 7 días seguidos/)).toBeTruthy();
  expect(screen.getByText(/\/7/)).toBeTruthy();
});

it('sin peso suficiente da una pista en vez de gráfica', async () => {
  apiJson.mockResolvedValue(data({ weights: [] }));
  render(<Progreso />);
  expect(await screen.findByText(/Registra tu peso un par de veces/)).toBeTruthy();
});

it('sin conexión usa lo último guardado', async () => {
  await localDb.meta.put({ key: 'progress:last', value: data() });
  apiJson.mockRejectedValue(new Error('offline'));
  render(<Progreso />);
  expect(await screen.findByText(/Sin conexión\. Mostrando lo último guardado/)).toBeTruthy();
  expect(screen.getByText('80.6 kg')).toBeTruthy();
});

it('sin conexión y sin caché lo dice', async () => {
  apiJson.mockRejectedValue(new Error('offline'));
  render(<Progreso />);
  expect(await screen.findByText('Sin conexión')).toBeTruthy();
});

it('muestra el nivel de la mascota con XP, progreso al siguiente y accesorios', async () => {
  apiJson.mockResolvedValue(data({ totals: { logged_days: 75, workouts: 0, swim_m: 0 } }));
  render(<Progreso />);
  const card = await screen.findByLabelText('Nivel 2 de 5: Exploradora');
  expect(card.textContent).toMatch(/150 XP/);
  expect(card.textContent).toMatch(/faltan 250 para Nadadora/);
  expect(screen.getByLabelText('Lentes de natación: conseguido')).toBeTruthy();
  expect(screen.getByLabelText('Gorro de natación: se consigue en el nivel 3')).toBeTruthy();
  expect(screen.getByLabelText('Medalla: se consigue en el nivel 5')).toBeTruthy();
  // La mascota de la racha también lleva el accesorio desbloqueado.
  expect(screen.getByLabelText('Racha').querySelector('.mascot-gear')).toBeTruthy();
});

it('nivel máximo: barra completa, sin siguiente nivel y todos los accesorios', async () => {
  apiJson.mockResolvedValue(data({ totals: { logged_days: 750, workouts: 0, swim_m: 0 } }));
  render(<Progreso />);
  const card = await screen.findByLabelText('Nivel 5 de 5: Leyenda');
  expect(card.textContent).toMatch(/¡nivel máximo!/);
  expect((card.querySelector('progress') as HTMLProgressElement).value).toBe(100);
  expect(screen.getByLabelText('Medalla: conseguido')).toBeTruthy();
});

it('muestra tarjeta de estado del TDEE adaptativo (calibrado y en calibración)', async () => {
  apiJson.mockResolvedValue(data({
    tdee_status: {
      confidence: 'media',
      valid_weeks: 4,
      is_adaptive: true,
      tdee_kcal: 2540,
      week_logged_days: 5,
      week_weigh_ins: 2,
      min_logged_days: 5,
      min_weigh_ins: 2,
    },
  }));
  const { unmount } = render(<Progreso />);
  const card = await screen.findByLabelText('Calibración de calorías');
  expect(card.textContent).toMatch(/Metas calibradas · confianza media/);
  expect(card.textContent).toMatch(/2540 kcal\/día/);
  unmount();

  apiJson.mockResolvedValue(data({
    tdee_status: {
      confidence: 'baja',
      valid_weeks: 0,
      is_adaptive: false,
      tdee_kcal: null,
      week_logged_days: 5,
      week_weigh_ins: 1,
      min_logged_days: 5,
      min_weigh_ins: 2,
    },
  }));
  render(<Progreso />);
  const card2 = await screen.findByLabelText('Calibración de calorías');
  expect(card2.textContent).toMatch(/Te falta 1 pesaje esta semana para afinar tus kcal/);
});
