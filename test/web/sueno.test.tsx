import 'fake-indexeddb/auto';
import { it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/preact';
import { localDb } from '../../src/web/db/local';
import { todayLocal } from '../../src/web/today';
import { Sueno } from '../../src/web/screens/Sueno';

const stages = [
  ['light', '2026-12-09T06:00:00Z', '2026-12-09T07:10:00Z'],
  ['awake', '2026-12-09T07:10:00Z', '2026-12-09T07:20:00Z'],
  ['deep', '2026-12-09T07:20:00Z', '2026-12-09T08:10:00Z'],
  ['rem', '2026-12-09T08:10:00Z', '2026-12-09T09:00:00Z'],
];
const put = (over: Record<string, unknown> = {}) => localDb.table('wellness').put({
  id: todayLocal(), local_date: todayLocal(), sleep_h: 3, bed_time: '00:00', wake_time: '03:00', awakenings: 1,
  sleep_stages: JSON.stringify(stages), updated_at: '2026-12-09T10:00:00Z', ...over,
});

beforeEach(async () => { await localDb.table('wellness').clear(); window.history.replaceState({}, '', '/sueno'); });

it('muestra hipnograma y minutos por fase', async () => {
  await put();
  render(<Sueno />);
  await waitFor(() => expect(screen.getByRole('img', { name: /Hipnograma/ })).toBeTruthy());
  expect(screen.getByText('3 h')).toBeTruthy();
  expect(screen.getByText(/1 despertar$/)).toBeTruthy();
  expect(screen.getAllByText('Profundo')).toHaveLength(2); // leyenda + tarjeta
  expect(screen.getAllByText('50 min')).toHaveLength(2); // profundo y REM
  expect(screen.getByRole('img', { name: /Profundo 28 %/ })).toBeTruthy();
  await waitFor(() => expect(screen.getByRole('img', { name: /Puntuación \d+ de 100/ })).toBeTruthy());
  expect(screen.getByText('Duración')).toBeTruthy();
  // 3 h dormidas: bajo; profundo 28 %: alto
  expect(screen.getByRole('img', { name: 'Duración del sueño: Bajo' })).toBeTruthy();
  expect(screen.getByRole('img', { name: 'Profundo: Alto' })).toBeTruthy();
});

it('FC en reposo y VFC se comparan con tu línea base (≥7 noches previas)', async () => {
  const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`;
  for (let n = 1; n <= 8; n++) await put({ id: day(n), local_date: day(n), resting_hr: 58 + (n % 3), hrv_ms: 40 + (n % 4), sleep_stages: null });
  await put({ id: day(9), local_date: day(9), resting_hr: 75, hrv_ms: 41, sleep_stages: null });
  window.history.replaceState({}, '', '/sueno?date=2026-12-09');
  render(<Sueno />);
  await waitFor(() => expect(screen.getByRole('img', { name: 'FC en reposo: Alto' })).toBeTruthy());
  expect(screen.getByRole('img', { name: 'VFC: Estable' })).toBeTruthy();
});

it('sin línea base suficiente no muestra medidor de FC', async () => {
  await put({ resting_hr: 60, sleep_stages: null });
  render(<Sueno />);
  await waitFor(() => expect(screen.getByText('FC en reposo')).toBeTruthy());
  expect(screen.queryByRole('img', { name: /FC en reposo:/ })).toBeNull();
});

it('compara con el promedio de noches previas', async () => {
  const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`;
  for (const n of [6, 7, 8]) {
    await put({ id: day(n), local_date: day(n), bed_time: '23:00', sleep_h: 8,
      sleep_stages: JSON.stringify([['awake', '2026-12-01T00:00:00Z', '2026-12-01T00:24:00Z'], ['light', '2026-12-01T00:24:00Z', '2026-12-01T03:12:00Z'], ['rem', '2026-12-01T03:12:00Z', '2026-12-01T04:48:00Z'], ['deep', '2026-12-01T04:48:00Z', '2026-12-01T06:24:00Z'], ['light', '2026-12-01T06:24:00Z', '2026-12-01T08:00:00Z']]) });
  }
  await put({ id: day(9), local_date: day(9) });
  window.history.replaceState({}, '', '/sueno?date=2026-12-09');
  render(<Sueno />);
  await waitFor(() => expect(screen.getByText(/vs tu promedio/)).toBeTruthy());
});

it('sin fases: duración y aviso', async () => {
  await put({ sleep_stages: null });
  render(<Sueno />);
  await waitFor(() => expect(screen.getByText(/no envió las fases/)).toBeTruthy());
  expect(screen.queryByRole('img', { name: /Hipnograma/ })).toBeNull();
});

it('sin noche registrada: estado vacío', async () => {
  render(<Sueno />);
  await waitFor(() => expect(screen.getByText('Sin datos de sueño')).toBeTruthy());
});
