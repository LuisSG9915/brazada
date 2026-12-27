const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const minutes = (t: string) => {
  const m = HHMM.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Horas dormidas entre "HH:MM" de dormir y de despertar (cruza la medianoche). null si falta o es inválido. */
export function sleepHours(bed: string, wake: string): number | null {
  const b = minutes(bed),
    w = minutes(wake);
  if (b == null || w == null || b === w) return null;
  const diff = (w - b + 24 * 60) % (24 * 60);
  return Math.round((diff / 60) * 100) / 100;
}

export function formatHours(h: number): string {
  const total = Math.round(h * 60);
  const hh = Math.floor(total / 60),
    mm = total % 60;
  if (!hh) return `${mm} min`;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

export const isHHMM = (t: string) => HHMM.test(t);

export type StageName = 'awake' | 'rem' | 'light' | 'deep';
export const STAGE_ORDER: StageName[] = ['awake', 'rem', 'light', 'deep'];
export const STAGE_LABEL: Record<StageName, string> = {
  awake: 'Despierto',
  rem: 'REM',
  light: 'Ligero',
  deep: 'Profundo',
};
export type StageSegment = { stage: StageName; start: number; end: number };

/** Segmentos guardados en wellness.sleep_stages (JSON de [fase, inicio ISO, fin ISO]). Ignora lo inválido y ordena por inicio. */
export function parseSleepStages(raw: unknown): StageSegment[] {
  let arr: unknown = raw;
  if (typeof raw === 'string') {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  const out: StageSegment[] = [];
  for (const x of arr) {
    if (!Array.isArray(x) || !STAGE_ORDER.includes(x[0])) continue;
    const start = Date.parse(x[1]),
      end = Date.parse(x[2]);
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
  const stages = Object.fromEntries(
    STAGE_ORDER.map((k) => [
      k,
      { min: Math.round(ms[k] / 60_000), pct: total ? Math.round((ms[k] / total) * 100) : 0 },
    ]),
  ) as StageTotals['stages'];
  return { total_min: Math.round(total / 60_000), stages };
}

/** Noche mínima para puntuar. `bed_time` en "HH:MM" local; las fases vienen de wellness.sleep_stages. */
export type ScoreNight = { sleep_h: number | null; bed_time: string | null; stages: StageSegment[] };

export type ScoreParts = { duration: number; deep: number; rem: number; continuity: number; regularity: number | null };
export type SleepScore = { score: number; parts: ScoreParts };

export const SCORE_WEIGHTS = { duration: 45, deep: 15, rem: 15, continuity: 15, regularity: 10 } as const;
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Minutos desde las 12:00, para que acostarse a las 23:30 y a las 00:30 queden cerca (continuo alrededor de la medianoche). */
const bedOffset = (bed: string) => {
  const m = minutes(bed);
  return m == null ? null : (m - 12 * 60 + 24 * 60) % (24 * 60);
};

/**
 * Regularidad 0–1 por la desviación estándar de la hora de acostarse en la ventana (≤30 min = 1, ≥120 min = 0).
 * null con menos de 3 noches con hora.
 */
export function regularity(bedTimes: (string | null)[]): number | null {
  const xs = bedTimes.map((b) => (b ? bedOffset(b) : null)).filter((x): x is number => x != null);
  if (xs.length < 3) return null;
  const mean = xs.reduce((a, x) => a + x, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length);
  return clamp01(1 - (sd - 30) / 90);
}

/**
 * Puntuación propia de Tali Fitness (no clínica). Pesos: duración 45, profundo 15, REM 15, continuidad 15, regularidad 10.
 * Sin historial para regularidad, esos 10 puntos se reparten proporcionalmente. null sin duración o sin fases.
 */
export function sleepScore(night: ScoreNight, window: (string | null)[] = []): SleepScore | null {
  if (night.sleep_h == null || !night.stages.length) return null;
  const t = stageTotals(night.stages);
  const p = (k: StageName) => t.stages[k].pct;
  const h = night.sleep_h;
  const duration = h < 7 ? (h / 7) ** 2 : h <= 9.5 ? 1 : 0.85;
  const deep = p('deep') >= 13 ? 1 : p('deep') / 13;
  const rem = p('rem') >= 18 ? 1 : p('rem') / 18;
  const continuity = clamp01(1 - (p('awake') - 5) / 20);
  const reg = regularity(window);
  const parts: ScoreParts = {
    duration: clamp01(duration),
    deep: clamp01(deep),
    rem: clamp01(rem),
    continuity,
    regularity: reg,
  };
  const w = SCORE_WEIGHTS;
  const total = w.duration + w.deep + w.rem + w.continuity + (reg == null ? 0 : w.regularity);
  const pts =
    parts.duration * w.duration +
    parts.deep * w.deep +
    parts.rem * w.rem +
    parts.continuity * w.continuity +
    (reg ?? 0) * w.regularity;
  return { score: Math.round((pts / total) * 100), parts };
}

export type ScoreBand = 'low' | 'fair' | 'good' | 'great';
export const scoreBand = (s: number): ScoreBand => (s >= 85 ? 'great' : s >= 70 ? 'good' : s >= 50 ? 'fair' : 'low');
export const SCORE_BAND_LABEL: Record<ScoreBand, string> = {
  low: 'Bajo',
  fair: 'Regular',
  good: 'Bueno',
  great: 'Excelente',
};

export type NightRow = ScoreNight & { date: string };

/**
 * Puntuación de `date` y promedio de las noches anteriores que entregaron `rows` (el llamador limita el rango, p. ej. 30 días).
 * La regularidad de cada noche usa su hora de acostarse y las 6 noches previas disponibles.
 */
export function scoreWithHistory(
  rows: NightRow[],
  date: string,
): { current: SleepScore | null; avg: number | null; nights: number } {
  const all = scoreAll(rows);
  const prev = Object.entries(all)
    .filter(([d, s]) => d < date && s != null)
    .map(([, s]) => s as SleepScore);
  const avg = prev.length >= 3 ? Math.round(prev.reduce((a, s) => a + s.score, 0) / prev.length) : null;
  return { current: all[date] ?? null, avg, nights: prev.length };
}

/** Puntuación de cada noche por fecha (null si no hay fases); la regularidad usa la noche y las 6 previas disponibles. */
export function scoreAll(rows: NightRow[]): Record<string, SleepScore | null> {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  return Object.fromEntries(
    sorted.map((r, i) => [
      r.date,
      sleepScore(
        r,
        sorted.slice(Math.max(0, i - 6), i + 1).map((x) => x.bed_time),
      ),
    ]),
  );
}

export type Zone = 'low' | 'ok' | 'high';
export const ZONE_LABEL: Record<Zone, string> = { low: 'Bajo', ok: 'Estable', high: 'Alto' };
export type Range = { low: number; high: number };

export const zoneFor = (v: number, r: Range): Zone => (v < r.low ? 'low' : v > r.high ? 'high' : 'ok');

/** Rangos de referencia de adultos sanos: % de la sesión por fase y horas de sueño. Orientativos, no clínicos. */
export const STAGE_RANGE: Record<StageName, Range> = {
  awake: { low: 0, high: 10 },
  rem: { low: 18, high: 28 },
  light: { low: 40, high: 65 },
  deep: { low: 13, high: 23 },
};
export const DURATION_RANGE: Range = { low: 7, high: 9.5 };

/** Línea base personal: media ± 1 desviación estándar. null con menos de `minN` valores (por defecto 7). */
export function personalRange(values: (number | null | undefined)[], minN = 7): Range | null {
  const xs = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (xs.length < minN) return null;
  const mean = xs.reduce((a, x) => a + x, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length);
  const pad = Math.max(sd, mean * 0.03); // evita un rango de ancho 0 con datos casi idénticos
  return { low: mean - pad, high: mean + pad };
}
