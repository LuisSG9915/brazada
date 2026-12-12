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
