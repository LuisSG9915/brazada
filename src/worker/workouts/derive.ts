import { srpe } from '../../shared/load';
import { exerciseKcalNet } from '../../shared/targets';
import { scoped } from '../db/scoped';

/** Carga y calorías netas de un entreno, con el peso vigente ese día. Sin esfuerzo no hay ninguna de las dos. */
export async function workoutDerived(
  db: D1Database,
  userId: string,
  w: Record<string, unknown>,
): Promise<{ load_srpe: number | null; kcal_net: number | null }> {
  const rpe = w.rpe as number | null | undefined;
  if (rpe == null) return { load_srpe: null, kcal_net: null };
  const body = await scoped(db, userId).first<{ weight_kg: number }>(
    `SELECT weight_kg FROM body_metrics WHERE user_id = :uid AND deleted_at IS NULL AND weight_kg IS NOT NULL
       AND local_date <= ? ORDER BY local_date DESC, updated_at DESC LIMIT 1`,
    w.local_date,
  );
  return {
    load_srpe: srpe(rpe, Number(w.duration_min)),
    kcal_net: body
      ? exerciseKcalNet(
          {
            kind: w.kind as 'swim' | 'gym' | 'other',
            rpe,
            durationMin: Number(w.duration_min),
            movingMin: w.moving_min as number | null | undefined,
            stroke: w.stroke as string | null | undefined,
            activity: w.activity as string | null | undefined,
          },
          body.weight_kg,
        )
      : null,
  };
}
