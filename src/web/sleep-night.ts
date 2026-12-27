import { localDb } from './db/local';
import { addDays } from '../shared/dates';
import { parseSleepStages, scoreAll, type NightRow, type StageSegment } from '../shared/sleep';

export type NightSummary = { segments: StageSegment[]; score: number | null };

/** Fases y puntuación de la noche de `date` desde la base local (la regularidad usa hasta 6 noches previas). Null sin fases. */
export async function loadNightSummary(date: string): Promise<NightSummary | null> {
  const rows = await localDb
    .table('wellness')
    .where('local_date')
    .between(addDays(date, -6), date, true, true)
    .toArray();
  const nights: NightRow[] = rows
    .filter((r) => !r.deleted_at && r.sleep_h != null)
    .map((r) => ({
      date: String(r.local_date),
      sleep_h: Number(r.sleep_h),
      bed_time: (r.bed_time as string) ?? null,
      stages: parseSleepStages(r.sleep_stages),
    }));
  const cur = nights.find((n) => n.date === date);
  if (!cur?.stages.length) return null;
  return { segments: cur.stages, score: scoreAll(nights)[date]?.score ?? null };
}
