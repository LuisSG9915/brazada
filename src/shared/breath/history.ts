/**
 * Resumen e historial local de sesiones de respiración (`practice_log`). Puro y sin Dexie.
 */
import type { z } from 'zod';
import { addDays } from '../dates';
import type { practiceLogSchema } from '../entities';

type BaseRow = z.infer<typeof practiceLogSchema>;

export type PracticeHistoryRow = Pick<BaseRow, 'id' | 'local_date' | 'kind' | 'pattern' | 'minutes' | 'logged_at'> &
  Partial<
    Pick<
      BaseRow,
      'duration_sec' | 'cycles' | 'mood_before' | 'mood_after' | 'trigger_context' | 'custom_phases' | 'deleted_at'
    >
  >;

export type BreathWeekSummary = {
  sessions: number;
  minutes: number;
  moodSamples: number;
  /** Diferencia media (`mood_after - mood_before`) solo con `moodSamples >= 2`; null en otro caso. */
  avgMoodDelta: number | null;
};

export type BreathHistorySnapshot = {
  week: BreathWeekSummary;
  recent: PracticeHistoryRow[];
};

const WEEK_DAYS = 7;
const RECENT_LIMIT = 5;
const isMood = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5;

const round1 = (n: number) => Math.round(n * 10) / 10;

function loggedMs(row: PracticeHistoryRow): number {
  const parsed = Date.parse(row.logged_at);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function summarizeBreathHistory(
  rows: readonly PracticeHistoryRow[],
  todayLocalDate: string,
): BreathHistorySnapshot {
  const live = rows.filter((r) => r.kind === 'respiracion' && !r.deleted_at);
  const start = addDays(todayLocalDate, -(WEEK_DAYS - 1));

  let minutesSum = 0;
  let moodSum = 0;
  let moodSamples = 0;
  let sessions = 0;

  for (const r of live) {
    if (r.local_date < start || r.local_date > todayLocalDate) continue;
    sessions += 1;
    if (typeof r.minutes === 'number' && Number.isFinite(r.minutes) && r.minutes > 0) {
      minutesSum += r.minutes;
    }
    if (isMood(r.mood_before) && isMood(r.mood_after)) {
      moodSum += r.mood_after - r.mood_before;
      moodSamples += 1;
    }
  }

  const recent = [...live]
    .sort((a, b) => {
      const ta = loggedMs(a);
      const tb = loggedMs(b);
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return tb - ta;
      if (a.local_date !== b.local_date) return a.local_date < b.local_date ? 1 : -1;
      return b.id.localeCompare(a.id);
    })
    .slice(0, RECENT_LIMIT);

  return {
    week: {
      sessions,
      minutes: round1(minutesSum),
      moodSamples,
      avgMoodDelta: moodSamples >= 2 ? round1(moodSum / moodSamples) : null,
    },
    recent,
  };
}
