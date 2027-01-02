// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/preact';
import { TravesiaMap } from '../../src/web/components/TravesiaMap';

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
