// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/preact';
import { clearLocalData } from '../../src/web/db/local';
import { TravesiaMap } from '../../src/web/components/TravesiaMap';
import { PostalesCard } from '../../src/web/components/PostalesCard';

beforeEach(() => {
  localStorage.clear();
});

it('TravesiaMap muestra el avance real y actualiza la nota al tocar paradas', () => {
  render(<TravesiaMap swimM={6500} />);
  expect(screen.getByText(/Llevas 6\.5 km acumulados/)).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /1 km/i }));
  expect(screen.getByText(/1 km completados a tu ritmo/)).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /Cozumel/i }));
  expect(screen.getByText(/a 11\.5 km de Cozumel a Playa del Carmen/)).toBeTruthy();
});

it('TravesiaMap mantiene redondeo consistente entre km acumulados y restantes', () => {
  render(<TravesiaMap swimM={1250} />);
  fireEvent.click(screen.getByRole('button', { name: /Cozumel/i }));
  expect(screen.getByText('Llevas 1.3 km acumulados · a 16.7 km de Cozumel a Playa del Carmen (18 km).')).toBeTruthy();
});

it('PostalesCard muestra estado vacío cálido sin hitos', () => {
  render(<PostalesCard totals={{ logged_days: 2, workouts: 0, swim_m: 0 }} />);
  expect(screen.getByText(/Tus primeras postales aparecerán aquí/)).toBeTruthy();
});

it('PostalesCard genera postales reales, despliega detalle y persiste guardadas', async () => {
  render(<PostalesCard totals={{ logged_days: 12, workouts: 4, swim_m: 2400 }} />);
  expect(screen.getByText('3 recuerdos')).toBeTruthy();

  const viewBtns = screen.getAllByRole('button', { name: 'Ver postal' });
  fireEvent.click(viewBtns[0]);
  expect(screen.getByText(/Has sumado 2,400 m nadados/)).toBeTruthy();

  const saveBtns = screen.getAllByRole('button', { name: 'Guardar' });
  fireEvent.click(saveBtns[0]);
  expect(screen.getByRole('button', { name: 'Guardada ✓' }).getAttribute('aria-pressed')).toBe('true');
  expect(JSON.parse(localStorage.getItem('brazada.saved_postcards') ?? '[]')).toEqual(['swim-km']);

  await clearLocalData();
  expect(localStorage.getItem('brazada.saved_postcards')).toBeNull();
});
