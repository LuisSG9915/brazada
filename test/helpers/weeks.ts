import { addDays } from '../../src/shared/dates';
import type { GymSession } from '../../src/shared/gym-progression';
import type { SuggestedWorkout } from '../../src/shared/workout-templates';

/** Anota una rutina como hecha: la más reciente va primero, como la leen el servidor y el teléfono. */
export function logWorkout(sessions: Map<string, GymSession[]>, w: SuggestedWorkout, date: string): void {
  for (const e of w.gym_exercises ?? []) {
    const sets = Array.from({ length: e.sets }, () => ({ reps: e.reps, weight_kg: e.weight_kg ?? null, rir: 2 }));
    sessions.set(e.exercise_id, [{ date, sets }, ...(sessions.get(e.exercise_id) ?? [])]);
  }
}
export const daysFrom = (start: string, n: number, step = 1) =>
  Array.from({ length: n }, (_, i) => addDays(start, i * step));
