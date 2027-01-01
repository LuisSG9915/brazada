import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { computeMuscleSnapshot } from '../../src/shared/muscle-volume';
import { weekSummary } from '../../src/shared/training-week';

it('Musculatura cuenta las mismas series que Progreso con todo el catálogo', async () => {
  const { results } = await env.DB.prepare('SELECT id, name, muscle_groups FROM exercises').all<{
    id: string;
    name: string;
    muscle_groups: string;
  }>();
  const today = '2026-12-10';
  const workouts = [{ id: 'w', local_date: today, kind: 'gym', duration_min: 60 }];
  const sets = results.map((e) => ({ workout_id: 'w', exercise_id: e.id, reps: 10 }));
  const groups = new Map(results.map((e) => [e.id, JSON.parse(e.muscle_groups) as string[]]));

  const progreso = weekSummary(workouts, sets, (id) => groups.get(id), today);
  const snap = computeMuscleSnapshot({
    today,
    period: 'week',
    offset: 0,
    workouts,
    gymSets: sets,
    swimSets: [],
    exercises: results,
  });

  for (const m of progreso.muscles) {
    if (m.id === 'otros') expect(snap.otherSets).toBe(m.sets);
    else {
      expect(snap.muscles[m.id].series, m.id).toBe(m.sets);
      expect(snap.muscles[m.id].load, m.id).toBeGreaterThan(0);
    }
  }
  expect(snap.totalSeries).toBe(progreso.muscles.reduce((s, m) => s + m.sets, 0));
});
