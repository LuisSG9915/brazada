import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { GYM_TEMPLATES } from '../../src/shared/workout-templates';
vi.mock('../../src/web/api', () => ({
  apiJson: vi.fn(async () => {
    throw new Error('offline');
  }),
  apiFetch: vi.fn(async () => {
    throw new Error('offline');
  }),
}));
import { sessionOfDay } from '../../src/shared/exercise-library';
import { localDb } from '../../src/web/db/local';
import { loadLibrary, loadRecentLoad } from '../../src/web/picked-session';
import { todayLocal } from '../../src/web/today';
import { addDays } from '../../src/shared/dates';

const D = todayLocal();
beforeEach(async () => {
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('la carga reciente cuenta 7 días, por músculo principal y sin lo borrado', async () => {
  await localDb.exercises.bulkPut([
    { id: 'press', name: 'Press', muscle_groups: ['pecho', 'tríceps'] },
    { id: 'aperturas', name: 'Aperturas', muscle_groups: ['pecho'] },
    { id: 'remo', name: 'Remo', muscle_groups: ['espalda'] },
  ] as never[]);
  await localDb.table('workout').bulkPut([
    { id: 'a', local_date: D },
    { id: 'viejo', local_date: addDays(D, -7) },
    { id: 'quitado', local_date: D, deleted_at: 'x' },
  ]);
  await localDb.table('gym_set').bulkPut(
    ['a', 'a', 'viejo', 'quitado'].map((workout_id, i) => ({
      id: `s${i}`,
      workout_id,
      exercise_id: 'press',
      reps: 8,
      ord: i,
    })),
  );
  const { load, last } = await loadRecentLoad(D);
  expect([...last]).toEqual(['press']);
  expect([load('aperturas'), load('remo'), load('nada')]).toEqual([2, 0, 0]);
  // Lo de hace días pesa menos: así toca lo que lleva más tiempo sin trabajarse.
  await localDb.table('workout').put({ id: 'b', local_date: addDays(D, -5) });
  await localDb
    .table('gym_set')
    .bulkPut([1, 2, 3].map((k) => ({ id: `r${k}`, workout_id: 'b', exercise_id: 'remo', reps: 8, ord: k })));
  expect((await loadRecentLoad(D)).load('remo')).toBeLessThan(1);
});

it('tras entrenar una sesión, «Empezar» propone otra', async () => {
  const ids = [...new Set(GYM_TEMPLATES.flatMap((t) => t.slots.flatMap((s) => s.candidates)))];
  const zone = (id: string) =>
    /Press|Push|banca|lagart|pecho/i.test(id)
      ? 'pecho'
      : /Row|Pull|remo|jalon/i.test(id)
        ? 'espalda'
        : /Squat|Lunge|sentad|zanc|Leg/i.test(id)
          ? 'cuádriceps'
          : 'core';
  await localDb.exercises.bulkPut(
    ids.map((id) => ({ id, name: id, muscle_groups: [zone(id)], place: 'casa', images: [] })) as never[],
  );
  const list = (await loadLibrary(D)).sessions.filter((s) => s.sport === 'pesas');
  const pick = async () => {
    const r = await loadRecentLoad(D);
    return sessionOfDay(list, D, r.load, r.last)!;
  };
  const first = await pick();
  await localDb.table('workout').put({ id: 'w', local_date: D, kind: 'gym' });
  await localDb.table('gym_set').bulkPut(
    first.workout!.gym_exercises!.flatMap((e, i) =>
      [0, 1, 2].map((k) => ({
        id: `${i}-${k}`,
        workout_id: 'w',
        exercise_id: e.exercise_id,
        reps: 10,
        ord: i * 3 + k,
      })),
    ),
  );
  expect((await pick()).id).not.toBe(first.id);
});
