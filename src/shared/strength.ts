import { isMobility } from './exercise-meta';
import { e1rmWithRir, isTimedExercise } from './progression';

/** Con más repeticiones efectivas la fórmula del 1RM deja de ser fiable. */
export const MAX_REPS_E1RM = 12;

export type StrengthSet = {
  workout_id: string;
  exercise_id: string;
  reps?: number | null;
  weight_kg?: number | null;
  rir?: number | null;
  block?: string | null;
  duration_s?: number | null;
  deleted_at?: string | null;
};
export type StrengthWorkout = { id: string; local_date: string; deleted_at?: string | null };
/** `weight`: kg; `reps`: repeticiones sin peso; `time`: segundos (planchas). */
export type StrengthMode = 'weight' | 'reps' | 'time';
export type StrengthSession = {
  date: string;
  sets: number;
  /** Mejor serie: la más pesada o, sin peso, la de más repeticiones o segundos. */
  best: { weight_kg: number | null; reps: number };
  /** 1RM estimado (kg); null sin peso o con demasiadas repeticiones. */
  e1rm: number | null;
};
export type StrengthHistory = {
  mode: StrengthMode;
  /** De la más antigua a la más reciente, una por día. */
  sessions: StrengthSession[];
  record: { value: number; reps: number; date: string };
  e1rm: { value: number; date: string } | null;
  /** La última sesión superó la mejor marca anterior. */
  isNew: boolean;
};

/** Serie de fuerza hecha: sin calentamiento, movilidad ni bloques cronometrados. */
export const isStrengthSet = (s: StrengthSet) =>
  !isMobility(s.exercise_id) &&
  !s.deleted_at &&
  !s.duration_s &&
  (!s.block || s.block === 'principal') &&
  (s.reps ?? 0) > 0;

/** Historial por ejercicio desde los registros; sin series útiles, el ejercicio no aparece. */
export function strengthHistories(
  workouts: StrengthWorkout[],
  sets: StrengthSet[],
  nameOf: (id: string) => string | undefined,
): Map<string, StrengthHistory> {
  const dateOf = new Map(workouts.filter((w) => !w.deleted_at).map((w) => [w.id, w.local_date]));
  const byExercise = new Map<string, Map<string, StrengthSet[]>>();
  for (const s of sets) {
    const date = dateOf.get(s.workout_id);
    if (!date || !isStrengthSet(s)) continue;
    const days = byExercise.get(s.exercise_id) ?? new Map<string, StrengthSet[]>();
    days.set(date, [...(days.get(date) ?? []), s]);
    byExercise.set(s.exercise_id, days);
  }
  return new Map([...byExercise].map(([id, days]) => [id, historyOf(id, days, nameOf(id))]));
}

function historyOf(id: string, days: Map<string, StrengthSet[]>, name: string | undefined): StrengthHistory {
  const all = [...days.values()].flat();
  const mode: StrengthMode =
    name && isTimedExercise({ id, name }) ? 'time' : all.some((s) => (s.weight_kg ?? 0) > 0) ? 'weight' : 'reps';
  const kg = (s: StrengthSet) => (mode === 'weight' ? (s.weight_kg ?? 0) : 0);
  const sessions = [...days]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, own]): StrengthSession => {
      const top = own.reduce((a, b) => (kg(b) > kg(a) || (kg(b) === kg(a) && b.reps! > a.reps!) ? b : a));
      const e =
        mode === 'weight'
          ? Math.max(
              0,
              ...own
                .filter((s) => kg(s) > 0 && s.reps! + (s.rir ?? 0) <= MAX_REPS_E1RM)
                .map((s) => e1rmWithRir({ reps: s.reps!, weight_kg: s.weight_kg!, rir: s.rir ?? null })),
            )
          : 0;
      return {
        date,
        sets: own.length,
        best: { weight_kg: kg(top) || null, reps: top.reps! },
        e1rm: e > 0 ? Math.round(e * 10) / 10 : null,
      };
    });
  const value = (s: StrengthSession) => (mode === 'weight' ? (s.best.weight_kg ?? 0) : s.best.reps);
  // Con el mismo peso, más repeticiones también es marca.
  const beats = (a: StrengthSession, b: StrengthSession) =>
    value(a) > value(b) || (value(a) === value(b) && a.best.reps > b.best.reps);
  const bestOf = (list: StrengthSession[]) => list.reduce((a, b) => (beats(b, a) ? b : a));
  const rec = bestOf(sessions);
  const withE = sessions.filter((s) => s.e1rm != null);
  const e = withE.length ? withE.reduce((a, b) => (b.e1rm! > a.e1rm! ? b : a)) : null;
  return {
    mode,
    sessions,
    record: { value: value(rec), reps: rec.best.reps, date: rec.date },
    e1rm: e && { value: e.e1rm!, date: e.date },
    isNew: sessions.length > 1 && beats(sessions.at(-1)!, bestOf(sessions.slice(0, -1))),
  };
}

/** Sesiones recientes con las que se compara un peso nuevo. */
const USUAL_SESSIONS = 5;

/** Peso que suele mover: mediana del mayor de cada una de las últimas sesiones. No es el récord, que un error de captura inflaría. */
export function usualWeight(
  workouts: StrengthWorkout[],
  sets: StrengthSet[],
  exerciseId: string,
  exceptWorkoutId?: string,
): number | null {
  const dateOf = new Map(
    workouts.filter((w) => !w.deleted_at && w.id !== exceptWorkoutId).map((w) => [w.id, w.local_date]),
  );
  const top = new Map<string, number>();
  for (const s of sets) {
    if (s.exercise_id !== exerciseId || !dateOf.has(s.workout_id) || !isStrengthSet(s) || !((s.weight_kg ?? 0) > 0))
      continue;
    top.set(s.workout_id, Math.max(top.get(s.workout_id) ?? 0, s.weight_kg!));
  }
  const recent = [...top]
    .sort(([a], [b]) => dateOf.get(b)!.localeCompare(dateOf.get(a)!))
    .slice(0, USUAL_SESSIONS)
    .map(([, kg]) => kg)
    .sort((a, b) => a - b);
  return recent.length ? recent[Math.floor((recent.length - 1) / 2)]! : null;
}

/** ¿Parece un error de captura? Umbrales propios: la mitad más de lo habitual y al menos 10 kg de diferencia. */
export const isUnusualWeight = (kg: number, usual: number | null): boolean =>
  usual == null ? kg > 300 : kg >= usual * 1.5 && kg - usual >= 10;
