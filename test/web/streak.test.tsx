import 'fake-indexeddb/auto';
import { it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';
import { localDb } from '../../src/web/db/local';
import { localStreak } from '../../src/web/streak';
import { StreakBadge } from '../../src/web/components/StreakBadge';

const TODAY = '2026-12-12';
const meal = (date: string, extra: Record<string, unknown> = {}) =>
  localDb.table('meal').put({ id: `m_${date}_${Math.random()}`, local_date: date, ...extra });

beforeEach(async () => {
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('cuenta días seguidos hasta hoy', async () => {
  for (const d of [0, 1, 2]) await meal(addDays(TODAY, -d));
  await meal(addDays(TODAY, -5));
  expect(await localStreak(TODAY)).toBe(3);
});

it('si hoy aún no hay comida la racha cuenta desde ayer', async () => {
  for (const d of [1, 2]) await meal(addDays(TODAY, -d));
  expect(await localStreak(TODAY)).toBe(2);
});

it('comidas borradas no cuentan; un hueco se perdona y dos seguidos la cortan', async () => {
  await meal(TODAY);
  await meal(addDays(TODAY, -1), { deleted_at: '2026-12-11T00:00:00Z' });
  await meal(addDays(TODAY, -2));
  expect(await localStreak(TODAY)).toBe(2);
  expect(await localStreak('2025-01-01')).toBe(0);
});

it('la insignia muestra la racha y no aparece con 0 (sin castigo)', () => {
  const { container, rerender } = render(<StreakBadge streak={5} />);
  expect(screen.getByRole('link', { name: 'Racha: 5 días seguidos' }).getAttribute('href')).toBe('/progreso#racha');
  rerender(<StreakBadge streak={1} />);
  expect(screen.getByRole('link', { name: 'Racha: 1 día seguido' })).toBeTruthy();
  rerender(<StreakBadge streak={0} />);
  expect(container.querySelector('.streak-badge')).toBeNull();
});
