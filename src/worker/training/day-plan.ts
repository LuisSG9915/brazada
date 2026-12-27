import { addDays } from '../../shared/dates';
import { activePlan, programOf, trainingForDate, type DayTraining, type PlanRow } from '../../shared/plan';
import type { TrainingProfile } from '../../shared/training-profile';
import { scoped } from '../db/scoped';

/** Lo que toca un día según el plan o programa activo y, si no, la semana del perfil. */
export async function loadDayTraining(
  db: D1Database,
  userId: string,
  date: string,
  profile: TrainingProfile | null,
): Promise<DayTraining | null> {
  const q = scoped(db, userId);
  const plan = activePlan(
    await q.all<PlanRow>(
      `SELECT id, name, goal, start_date, weeks, days_per_week, status, program, program_days, deleted_at
       FROM plans WHERE user_id = :uid AND status = 'activo' AND deleted_at IS NULL`,
    ),
    date,
  );
  if (!plan) return trainingForDate(null, profile, date, []);
  // La semana del plan empieza cualquier día: 6 días a cada lado la cubren entera.
  const from = programOf(plan) ? plan.start_date : addDays(date, -6);
  const workouts = await q.all<{ id: string; local_date: string; activity: string | null; rpe: number | null }>(
    'SELECT id, local_date, activity, rpe FROM workouts WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ?',
    from < addDays(date, -6) ? from : addDays(date, -6),
    addDays(date, 6),
  );
  return trainingForDate(plan, profile, date, workouts);
}
