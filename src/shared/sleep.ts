const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const minutes = (t: string) => { const m = HHMM.exec(t); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** Horas dormidas entre "HH:MM" de dormir y de despertar (cruza la medianoche). null si falta o es inválido. */
export function sleepHours(bed: string, wake: string): number | null {
  const b = minutes(bed), w = minutes(wake);
  if (b == null || w == null || b === w) return null;
  const diff = (w - b + 24 * 60) % (24 * 60);
  return Math.round((diff / 60) * 100) / 100;
}

export function formatHours(h: number): string {
  const total = Math.round(h * 60);
  const hh = Math.floor(total / 60), mm = total % 60;
  if (!hh) return `${mm} min`;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

export const isHHMM = (t: string) => HHMM.test(t);

export type StageName = 'awake' | 'rem' | 'light' | 'deep';
export const STAGE_ORDER: StageName[] = ['awake', 'rem', 'light', 'deep'];
export const STAGE_LABEL: Record<StageName, string> = { awake: 'Despierto', rem: 'REM', light: 'Ligero', deep: 'Profundo' };
export type StageSegment = { stage: StageName; start: number; end: number };

/** Segmentos guardados en wellness.sleep_stages (JSON de [fase, inicio ISO, fin ISO]). Ignora lo inválido y ordena por inicio. */
export function parseSleepStages(raw: unknown): StageSegment[] {
  let arr: unknown = raw;
  if (typeof raw === 'string') {
    try { arr = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(arr)) return [];
  const out: StageSegment[] = [];
  for (const x of arr) {
    if (!Array.isArray(x) || !STAGE_ORDER.includes(x[0])) continue;
    const start = Date.parse(x[1]), end = Date.parse(x[2]);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) out.push({ stage: x[0], start, end });
  }
  return out.sort((a, b) => a.start - b.start);
}

export type StageTotals = { total_min: number; stages: Record<StageName, { min: number; pct: number }> };

/** Minutos y % de la sesión por fase (el % incluye el tiempo despierto). */
export function stageTotals(segs: StageSegment[]): StageTotals {
  const ms: Record<StageName, number> = { awake: 0, rem: 0, light: 0, deep: 0 };
  for (const s of segs) ms[s.stage] += s.end - s.start;
  const total = STAGE_ORDER.reduce((a, k) => a + ms[k], 0);
  const stages = Object.fromEntries(STAGE_ORDER.map((k) => [k, { min: Math.round(ms[k] / 60_000), pct: total ? Math.round((ms[k] / total) * 100) : 0 }])) as StageTotals['stages'];
  return { total_min: Math.round(total / 60_000), stages };
}
