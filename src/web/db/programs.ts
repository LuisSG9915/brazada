import { addDays } from '../../shared/dates';
import { newId } from '../../shared/ids';
import { activePlan, programOf, trainingForDate, weekEntry, type DayTraining, type PlanRow } from '../../shared/plan';
import { PROGRAMS, programBlocked, programSession, type ProgramId } from '../../shared/programs';
import type { DayPlanEntry } from '../../shared/training-profile';
import type { SuggestedWorkout } from '../../shared/workout-templates';
import { loadLocalContext } from '../local-context';
import { refreshLocalReminders } from '../local-reminders';
import { cachedTrainingProfile } from '../training-profile';
import { localDb, save } from './local';

export type WorkoutLite = {
  id: string;
  local_date: string;
  activity: string | null;
  rpe: number | null;
  deleted_at?: string | null;
};

/** Entrenos que hacen falta para saber qué toca: todos los del programa o los de la semana del plan. */
export async function planWorkouts(plan: PlanRow | null, date: string): Promise<WorkoutLite[]> {
  if (!plan) return [];
  const week = addDays(date, -6);
  const from = programOf(plan) && plan.start_date < week ? plan.start_date : week;
  return (await localDb.table('workout').where('local_date').aboveOrEqual(from).toArray()) as WorkoutLite[];
}

/** Lo que toca ese día según el plan o programa y el perfil guardados en el teléfono. */
export async function localDayTraining(date: string): Promise<DayTraining | null> {
  return (await localTrainings([date]))[0]!;
}

/** Igual para varios días seguidos, con una sola lectura de la base. */
export async function localTrainings(dates: string[]): Promise<(DayTraining | null)[]> {
  const plans = (await localDb.table('plan').toArray()) as PlanRow[];
  const profile = cachedTrainingProfile();
  const workouts = await planWorkouts(activePlan(plans, dates[0]), dates[0]!);
  return dates.map((d) => trainingForDate(activePlan(plans, d), profile, d, workouts));
}

/** La actividad de cada día para la sugerencia, con la misma regla que Hoy; null sin semana configurada. */
export async function localWeekEntries(dates: string[]): Promise<DayPlanEntry[] | null> {
  const profile = cachedTrainingProfile();
  if (!profile?.activities.length) return null;
  const plans = (await localDb.table('plan').toArray()) as PlanRow[];
  const workouts = await planWorkouts(activePlan(plans, dates[0]), dates[0]!);
  return dates.map((d) => weekEntry(plans, profile, d, workouts));
}

/** Empieza un programa hoy y archiva los planes activos: solo hay uno a la vez. */
export async function startProgram(program: ProgramId, days: string, date: string): Promise<void> {
  const info = PROGRAMS[program];
  await localDb.transaction('rw', localDb.table('plan'), localDb.outbox, async () => {
    for (const p of (await localDb.table('plan').toArray()) as PlanRow[]) {
      if (p.status === 'activo' && !p.deleted_at) await save('plan', { ...p, status: 'archivado' });
    }
    await save('plan', {
      id: newId(),
      name: info.name,
      goal: 'rendimiento',
      start_date: date,
      weeks: info.weeks,
      days_per_week: days.length,
      status: 'activo',
      program,
      program_days: days,
    });
  });
  void refreshLocalReminders();
}

/** Sesión con las imágenes del catálogo y el motivo para no hacerla hoy, si lo hay. */
export async function loadProgramSession(
  program: ProgramId,
  session: number,
  date: string,
): Promise<{ workout: SuggestedWorkout; blocked: string | null }> {
  const workout = programSession(program, session);
  const { readiness, constraints } = await loadLocalContext(date);
  const rows = await localDb.exercises.bulkGet((workout.gym_exercises ?? []).map((e) => e.exercise_id));
  return {
    blocked: programBlocked(
      program,
      constraints,
      readiness.pain.map((p) => p.region),
    ),
    workout: workout.gym_exercises
      ? {
          ...workout,
          gym_exercises: workout.gym_exercises.map((e, i) => ({
            ...e,
            images: Array.isArray(rows[i]?.images) ? (rows[i]!.images as string[]) : [],
          })),
        }
      : workout,
  };
}

export async function prepareProgramSession(
  plan: PlanRow,
  session: number,
  workout: SuggestedWorkout,
  date: string,
): Promise<void> {
  await localDb.meta.put({
    key: 'workout_draft',
    value: { date, suggestionId: null, workout, program: { planId: plan.id, session } },
  });
}
