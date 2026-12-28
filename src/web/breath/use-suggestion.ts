import { useEffect, useMemo, useState } from 'preact/hooks';
import { localDb } from '../db/local';
import { useEnergy } from '../use-energy';
import { hourInTz, todayLocal } from '../today';
import type { BreathCare } from '../../shared/breath/care';
import type { PracticeHistoryRow } from '../../shared/breath/history';
import { learnFrom, withLearning } from '../../shared/breath/learning';
import { withAcceptedMinutes, type AcceptedMinutes } from '../../shared/breath/progress';
import { recommend, type Recommendation } from '../../shared/breath/recommender';

type Context = {
  lastWorkoutEndMs: number | null;
  sleepH: number | null;
  mood: number | null;
  stress: number | null;
  sessions: PracticeHistoryRow[];
};

const NONE: AcceptedMinutes = {};
const hourOf = (iso: string) => hourInTz(undefined, new Date(iso));

const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

type WorkoutRow = { started_at?: unknown; duration_min?: unknown; deleted_at?: unknown };

/** Instante en que terminó el último entreno con hora; null si ninguno la tiene. */
export function lastWorkoutEnd(rows: WorkoutRow[]): number | null {
  let latest = -Infinity;
  for (const w of rows) {
    if (w.deleted_at || typeof w.started_at !== 'string') continue;
    const start = Date.parse(w.started_at);
    const dur = numOrNull(w.duration_min);
    if (!Number.isFinite(start) || dur == null) continue;
    latest = Math.max(latest, start + dur * 60_000);
  }
  return latest === -Infinity ? null : latest;
}

/** Minutos desde que terminó el último entreno de hoy; null si no hubo, no tiene hora o sigue en curso. */
export function minutesSinceLastWorkout(rows: WorkoutRow[], nowMs: number): number | null {
  const end = lastWorkoutEnd(rows);
  return end === null || end > nowMs ? null : (nowMs - end) / 60_000;
}

/**
 * «Sugerido ahora» con lo guardado en el teléfono (sin red). null mientras carga, también el cuidado del perfil.
 * `accepted`: duraciones que la persona aceptó alargar. `learn`: usa también el ánimo de sesiones anteriores. `refreshKey` cambia cuando se guarda una sesión.
 */
export function useSuggestion(
  care: BreathCare | null,
  {
    learn = true,
    refreshKey = 0,
    accepted = NONE,
  }: { learn?: boolean; refreshKey?: number; accepted?: AcceptedMinutes } = {},
): Recommendation | null {
  const date = todayLocal();
  const energy = useEnergy(date);
  const [ctx, setCtx] = useState<Context | null>(null);
  // La hora y los minutos desde el entreno avanzan: se recalcula cada minuto mientras la pantalla está abierta.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      localDb
        .table('wellness')
        .get(date)
        .catch(() => undefined),
      localDb
        .table('workout')
        .where('local_date')
        .equals(date)
        .toArray()
        .catch(() => []),
      learn
        ? localDb
            .table('practice_log')
            .where('local_date')
            .aboveOrEqual(learnFrom(date))
            .toArray()
            .catch(() => [])
        : [],
    ]).then(([w, workouts, sessions]) => {
      if (!alive) return;
      const row = w && !w.deleted_at ? w : null;
      setCtx({
        sleepH: numOrNull(row?.sleep_h),
        mood: numOrNull(row?.mood),
        stress: numOrNull(row?.stress),
        lastWorkoutEndMs: lastWorkoutEnd(workouts),
        sessions,
      });
    });
    return () => {
      alive = false;
    };
  }, [date, learn, refreshKey]);

  return useMemo(() => {
    if (!ctx || !care) return null;
    const hour = hourInTz(undefined, new Date(now));
    const byRule = recommend({
      sleepH: ctx.sleepH,
      mood: ctx.mood,
      stress: ctx.stress,
      minutesSinceWorkout:
        ctx.lastWorkoutEndMs === null || ctx.lastWorkoutEndMs > now ? null : (now - ctx.lastWorkoutEndMs) / 60_000,
      hour,
      energyLevel: energy?.level ?? null,
    });
    return withAcceptedMinutes(withLearning(byRule, ctx.sessions, { today: date, hour, care, hourOf }), accepted);
  }, [ctx, care, energy, now, date, accepted]);
}
