import { addDays } from './dates';
import { isMobility } from './exercise-meta';
import type { GymSession } from './gym-progression';
import { muscleOf } from './muscle-group';
import type { RecentLoad } from './rotation';
import { ALLOWED_SHOULDER_REHAB_IDS, type CatalogExercise } from './workout-templates';

const DAYS = 7;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * Lo entrenado en los 7 días anteriores, sin contar hoy: si contara, la rutina cambiaría al terminarla.
 * Sale de las mismas sesiones en el servidor y en el teléfono. `catalog` debe ser el completo, no el filtrado por equipo.
 */
export function recentLoad(
  sessions: ReadonlyMap<string, GymSession[]>,
  catalog: CatalogExercise[],
  date: string,
): RecentLoad & { upperSets: number } {
  const muscles = new Map(catalog.map((e) => [e.id, muscleOf(e)]));
  const from = addDays(date, -DAYS);
  const done = new Map<string, number>();
  let upperSets = 0;
  let lastDate = '';
  let last = new Set<string>();
  for (const [id, list] of sessions) {
    if (isMobility(id)) continue;
    const muscle = muscles.get(id);
    for (const s of list) {
      if (s.date < from || s.date >= date) continue;
      if (s.date > lastDate) {
        lastDate = s.date;
        last = new Set();
      }
      if (s.date === lastDate) last.add(id);
      if (!muscle) continue;
      const weight = 1 - (daysBetween(s.date, date) - 1) / DAYS;
      done.set(muscle, (done.get(muscle) ?? 0) + s.sets.length * weight);
      const upper = muscle === 'pecho' || muscle === 'espalda' || muscle === 'hombro';
      if (upper && !ALLOWED_SHOULDER_REHAB_IDS.has(id)) upperSets += s.sets.length;
    }
  }
  return { load: (id) => done.get(muscles.get(id) ?? '') ?? 0, last, upperSets };
}
