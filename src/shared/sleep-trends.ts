import { addDays, weekOf } from './dates';
import { scoreAll, stageTotals, isHHMM, STAGE_ORDER, type NightRow, type StageName } from './sleep';

export type TrendView = 'week' | 'month' | 'year';
export type TrendRow = NightRow & {
  wake_time: string | null;
  resting_hr?: number | null;
  hrv_ms?: number | null;
  spo2_pct?: number | null;
};

const pad = (n: number) => String(n).padStart(2, '0');
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
const vals = (rs: TrendRow[], k: 'resting_hr' | 'hrv_ms' | 'spo2_pct') =>
  rs.map((r) => r[k]).filter((v): v is number => v != null && Number.isFinite(v));
const round = (n: number | null, d = 0) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

/** Primer día del mes `n` meses después (o antes) del de `date`. */
export function shiftMonths(date: string, n: number): string {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}

/** Rango del periodo que contiene `date`. `keys` son las columnas del gráfico: días (semana y mes) o meses "YYYY-MM" (año). */
export function trendRange(view: TrendView, date: string): { start: string; end: string; keys: string[] } {
  if (view === 'week') {
    const days = weekOf(date);
    return { start: days[0], end: days[6], keys: days };
  }
  if (view === 'month') {
    const start = `${date.slice(0, 8)}01`;
    const end = addDays(shiftMonths(start, 1), -1);
    const keys: string[] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) keys.push(d);
    return { start, end, keys };
  }
  const y = date.slice(0, 4);
  return { start: `${y}-01-01`, end: `${y}-12-31`, keys: Array.from({ length: 12 }, (_, i) => `${y}-${pad(i + 1)}`) };
}

/** Una fecha dentro del periodo anterior (n = -1) o siguiente (n = 1). */
export function shiftPeriod(view: TrendView, date: string, n: number): string {
  if (view === 'week') return addDays(date, 7 * n);
  if (view === 'month') return shiftMonths(date, n);
  return `${Number(date.slice(0, 4)) + n}-01-01`;
}

/** Hora media de reloj ("HH:MM"), circular alrededor de la medianoche (origen a las 12:00). */
export function meanClock(times: (string | null)[]): string | null {
  const xs = times
    .filter((t): t is string => !!t && isHHMM(t))
    .map((t) => {
      const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
      return (m - 720 + 1440) % 1440;
    });
  const avg = mean(xs);
  if (avg == null) return null;
  const m = (Math.round(avg) + 720) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

export type TrendBucket = {
  key: string;
  sleep_h: number | null;
  score: number | null;
  nights: number;
  hr: number | null;
  hrv: number | null;
  spo2: number | null;
};
export type TrendSummary = {
  nights: number;
  avgH: number | null;
  avgScore: number | null;
  avgBed: string | null;
  avgWake: string | null;
  avgHr: number | null;
  avgHrv: number | null;
  avgSpo2: number | null;
  stages: Record<StageName, { min: number; pct: number }> | null;
};

/**
 * Agrega las noches de `rows` dentro del periodo de `date`. `rows` puede traer noches previas al rango:
 * sirven solo para la regularidad de la puntuación.
 */
export function aggregateTrend(
  rows: TrendRow[],
  view: TrendView,
  date: string,
): { range: ReturnType<typeof trendRange>; buckets: TrendBucket[]; summary: TrendSummary } {
  const range = trendRange(view, date);
  const scores = scoreAll(rows);
  // Una fila puede traer solo FC/VFC (sin sueño): cuenta para los vitales, no para las noches.
  const inRange = rows.filter((r) => r.date >= range.start && r.date <= range.end);
  const sleepRows = inRange.filter((r) => r.sleep_h != null);
  const keyOf = (d: string) => (view === 'year' ? d.slice(0, 7) : d);
  const buckets = range.keys.map((key): TrendBucket => {
    const all = inRange.filter((r) => keyOf(r.date) === key);
    const rs = all.filter((r) => r.sleep_h != null);
    const sc = rs.map((r) => scores[r.date]?.score).filter((s): s is number => s != null);
    return {
      key,
      sleep_h: round(mean(rs.map((r) => r.sleep_h as number)), 2),
      score: round(mean(sc)),
      nights: rs.length,
      hr: round(mean(vals(all, 'resting_hr'))),
      hrv: round(mean(vals(all, 'hrv_ms')), 1),
      spo2: round(mean(vals(all, 'spo2_pct')), 1),
    };
  });
  const withStages = sleepRows.filter((r) => r.stages.length).map((r) => stageTotals(r.stages));
  const stages = withStages.length
    ? (Object.fromEntries(
        STAGE_ORDER.map((k) => [
          k,
          {
            min: Math.round(mean(withStages.map((t) => t.stages[k].min)) as number),
            pct: Math.round(mean(withStages.map((t) => t.stages[k].pct)) as number),
          },
        ]),
      ) as TrendSummary['stages'])
    : null;
  const allScores = sleepRows.map((r) => scores[r.date]?.score).filter((s): s is number => s != null);
  return {
    range,
    buckets,
    summary: {
      nights: sleepRows.length,
      avgH: round(mean(sleepRows.map((r) => r.sleep_h as number)), 2),
      avgScore: round(mean(allScores)),
      avgBed: meanClock(sleepRows.map((r) => r.bed_time)),
      avgWake: meanClock(sleepRows.map((r) => r.wake_time)),
      stages,
      avgHr: round(mean(vals(inRange, 'resting_hr'))),
      avgHrv: round(mean(vals(inRange, 'hrv_ms')), 1),
      avgSpo2: round(mean(vals(inRange, 'spo2_pct')), 1),
    },
  };
}
