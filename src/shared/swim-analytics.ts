import { addDays } from './dates';
import { swimZones, type SwimZones } from './css';

/** Días tras los cuales una prueba CSS 400/200 se considera antigua (6 semanas). */
export const CSS_STALE_DAYS = 42;

export type SwimAnalyticsSet = {
  workout_id?: string;
  ord: number;
  block: 'calentamiento' | 'tecnica' | 'principal' | 'afloje' | string | null;
  reps: number;
  distance_m: number;
  stroke?: string | null;
  rest_s?: number | null;
  send_off_s?: number | null;
  avg_pace_100_s: number | null;
};

export type SwimAnalyticsSession = {
  id: string;
  date: string;
  distance_m: number | null;
  moving_min: number | null;
  duration_min: number | null;
  avg_hr: number | null;
  swolf: number | null;
  rpe?: number | null;
  sets?: SwimAnalyticsSet[];
};

export type CssBenchmarkRef = {
  local_date: string;
  css_pace_100_s: number;
};

export type SessionEfficiency = {
  pace_100_s: number | null;
  speed_m_per_s: number | null;
  /** Eficiencia aeróbica: speed_m_per_s / avg_hr (mayor = más velocidad por latido). */
  aerobic_efficiency: number | null;
  /** SWOLF normalizado a un ritmo de referencia de 100 s/100 m: swolf / (pace_100_s / 100). */
  normalized_swolf: number | null;
};

export type PaceDriftStatus = 'negativo' | 'estable' | 'leve' | 'alto';

export type SessionPaceDrift = {
  first_half_pace_100_s: number;
  second_half_pace_100_s: number;
  /** Diferencia en s/100 m (positivo = desaceleración en la segunda mitad). */
  drift_s: number;
  /** Porcentaje de deriva respecto a la primera mitad. */
  drift_pct: number;
  status: PaceDriftStatus;
  sets_used: number;
};

export type PassiveCssEstimate = {
  needed: boolean;
  days_since_test: number | null;
  benchmark_css_100_s: number | null;
  benchmark_date: string | null;
  estimated_css_100_s: number | null;
  confidence: 'alta' | 'media' | 'baja' | null;
  sample_sets: number;
  effective_css_100_s: number | null;
  source: 'test' | 'pasivo' | 'test_antiguo' | 'ninguno';
};

export type SwimProgressComparison = {
  has_comparison: boolean;
  baseline_sessions: number;
  recent_sessions: number;
  baseline_pace_100_s: number | null;
  recent_pace_100_s: number | null;
  /** Negativo = más rápido (menos segundos por 100 m). */
  pace_delta_s: number | null;
  baseline_avg_hr: number | null;
  recent_avg_hr: number | null;
  hr_delta_bpm: number | null;
  baseline_efficiency: number | null;
  recent_efficiency: number | null;
  efficiency_delta_pct: number | null;
  baseline_normalized_swolf: number | null;
  recent_normalized_swolf: number | null;
  swolf_delta: number | null;
  summary_es: string;
};

export type SwimAnalyticsReport = {
  today: string;
  sessions_analyzed: number;
  summary_es: string;
  comparison: SwimProgressComparison;
  latest_efficiency: SessionEfficiency | null;
  latest_drift: (SessionPaceDrift & { date: string }) | null;
  avg_drift_pct: number | null;
  passive_css: PassiveCssEstimate;
  zones: SwimZones | null;
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const round5 = (n: number) => Math.round(n * 100000) / 100000;

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function weightedMean(items: { value: number; weight: number }[]): number | null {
  let sumW = 0;
  let sumV = 0;
  for (const it of items) {
    if (!Number.isFinite(it.value) || !Number.isFinite(it.weight) || it.weight <= 0) continue;
    sumW += it.weight;
    sumV += it.value * it.weight;
  }
  return sumW > 0 ? sumV / sumW : null;
}

function isValidPositive(n: number | null | undefined): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

/** Deriva el ritmo promedio (s/100 m) de una sesión de nado. */
export function sessionPace100s(session: SwimAnalyticsSession): number | null {
  const minutes = isValidPositive(session.moving_min)
    ? session.moving_min
    : isValidPositive(session.duration_min)
      ? session.duration_min
      : null;

  if (isValidPositive(session.distance_m) && minutes != null) {
    const pace = (minutes * 60) / (session.distance_m / 100);
    if (Number.isFinite(pace) && pace >= 40 && pace <= 420) return round1(pace);
  }

  if (session.sets && session.sets.length > 0) {
    const weighted = session.sets
      .filter((s) => isValidPositive(s.avg_pace_100_s) && s.avg_pace_100_s >= 40 && s.avg_pace_100_s <= 420)
      .map((s) => ({ value: s.avg_pace_100_s!, weight: Math.max(1, (s.reps || 1) * (s.distance_m || 100)) }));
    const avg = weightedMean(weighted);
    if (avg != null) return round1(avg);
  }

  return null;
}

/** Velocidad de nado en m/s a partir del ritmo por 100 m. */
export function swimSpeedMPerS(pace100s: number | null): number | null {
  if (!isValidPositive(pace100s)) return null;
  return round3(100 / pace100s);
}

/** Eficiencia aeróbica acuática: speed_m_per_s / avg_hr. */
export function aerobicSwimEfficiency(pace100s: number | null, avgHr: number | null): number | null {
  if (!isValidPositive(pace100s) || !isValidPositive(avgHr)) return null;
  const speed = 100 / pace100s;
  return round5(speed / avgHr);
}

/**
 * SWOLF normalizado por ritmo (referencia 100 s/100 m): swolf / (pace_100_s / 100).
 * Permite comparar eficiencia de brazada aislando el efecto directo del tiempo por largo.
 */
export function normalizedSwolfByPace(swolf: number | null, pace100s: number | null): number | null {
  if (!isValidPositive(swolf) || !isValidPositive(pace100s)) return null;
  return round1(swolf / (pace100s / 100));
}

/** Calcula ritmo, velocidad, eficiencia aeróbica y SWOLF normalizado para una sesión. */
export function computeSessionEfficiency(session: SwimAnalyticsSession): SessionEfficiency {
  const pace_100_s = sessionPace100s(session);
  const speed_m_per_s = swimSpeedMPerS(pace_100_s);
  const aerobic_efficiency = aerobicSwimEfficiency(pace_100_s, session.avg_hr);
  const normalized_swolf = normalizedSwolfByPace(session.swolf, pace_100_s);
  return { pace_100_s, speed_m_per_s, aerobic_efficiency, normalized_swolf };
}

/**
 * Calcula la deriva intra-sesión de ritmo comparando la primera mitad contra la segunda mitad
 * de `swim_sets.avg_pace_100_s` (priorizando bloques `principal` si hay al menos 2).
 */
export function computeSessionPaceDrift(sets: SwimAnalyticsSet[]): SessionPaceDrift | null {
  const valid = sets
    .filter((s) => isValidPositive(s.avg_pace_100_s) && s.avg_pace_100_s >= 40 && s.avg_pace_100_s <= 420)
    .sort((a, b) => a.ord - b.ord);

  const principal = valid.filter((s) => s.block === 'principal');
  const pool = principal.length >= 2 ? principal : valid;
  if (pool.length < 2) return null;

  const half = Math.floor(pool.length / 2);
  const firstHalf = pool.slice(0, half);
  const secondHalf = pool.slice(pool.length - half);

  const firstPace = weightedMean(
    firstHalf.map((s) => ({ value: s.avg_pace_100_s!, weight: Math.max(1, (s.reps || 1) * (s.distance_m || 100)) })),
  );
  const secondPace = weightedMean(
    secondHalf.map((s) => ({ value: s.avg_pace_100_s!, weight: Math.max(1, (s.reps || 1) * (s.distance_m || 100)) })),
  );
  if (firstPace == null || secondPace == null || firstPace <= 0) return null;

  const driftS = round1(secondPace - firstPace);
  const driftPct = round1(((secondPace - firstPace) / firstPace) * 100);
  let status: PaceDriftStatus;
  if (driftPct <= -1.5) status = 'negativo';
  else if (driftPct <= 1.5) status = 'estable';
  else if (driftPct <= 4) status = 'leve';
  else status = 'alto';

  return {
    first_half_pace_100_s: round1(firstPace),
    second_half_pace_100_s: round1(secondPace),
    drift_s: driftS,
    drift_pct: driftPct,
    status,
    sets_used: pool.length,
  };
}

function daysBetween(fromDate: string, toDate: string): number | null {
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

/** Determina si la última prueba CSS es ausente o tiene más de 6 semanas (>42 días). */
export function isCssTestStale(latestBenchmark: CssBenchmarkRef | null, today: string): boolean {
  if (!latestBenchmark) return true;
  const days = daysBetween(latestBenchmark.local_date, today);
  return days == null || days > CSS_STALE_DAYS;
}

const FREESTYLE_STROKES = new Set(['crol', 'libre']);

/**
 * Estima una CSS pasiva a partir de series `principal` recientes (últimas 6 semanas)
 * cuando la prueba formal CSS está ausente o tiene más de 6 semanas.
 */
export function estimatePassiveCss(
  sessions: SwimAnalyticsSession[],
  latestBenchmark: CssBenchmarkRef | null,
  today: string,
): PassiveCssEstimate {
  const daysSinceTest = latestBenchmark ? daysBetween(latestBenchmark.local_date, today) : null;
  const needed = isCssTestStale(latestBenchmark, today);

  if (!needed && latestBenchmark) {
    return {
      needed: false,
      days_since_test: daysSinceTest,
      benchmark_css_100_s: latestBenchmark.css_pace_100_s,
      benchmark_date: latestBenchmark.local_date,
      estimated_css_100_s: null,
      confidence: null,
      sample_sets: 0,
      effective_css_100_s: latestBenchmark.css_pace_100_s,
      source: 'test',
    };
  }

  const windowStart = addDays(today, -CSS_STALE_DAYS);
  const qualifying: { pace: number; volume: number; sessionId: string }[] = [];

  for (const session of sessions) {
    if (session.date < windowStart || session.date > today) continue;
    for (const set of session.sets ?? []) {
      if (set.block !== 'principal') continue;
      if (set.stroke && !FREESTYLE_STROKES.has(set.stroke)) continue;
      if (!isValidPositive(set.avg_pace_100_s) || set.avg_pace_100_s < 50 || set.avg_pace_100_s > 300) continue;
      const volume = Math.max(0, (set.reps || 0) * (set.distance_m || 0));
      if (volume < 200) continue;
      qualifying.push({ pace: set.avg_pace_100_s, volume, sessionId: session.id });
    }
  }

  const totalVolume = qualifying.reduce((acc, q) => acc + q.volume, 0);
  if (qualifying.length < 2 && totalVolume < 400) {
    return {
      needed: true,
      days_since_test: daysSinceTest,
      benchmark_css_100_s: latestBenchmark?.css_pace_100_s ?? null,
      benchmark_date: latestBenchmark?.local_date ?? null,
      estimated_css_100_s: null,
      confidence: null,
      sample_sets: qualifying.length,
      effective_css_100_s: latestBenchmark?.css_pace_100_s ?? null,
      source: latestBenchmark ? 'test_antiguo' : 'ninguno',
    };
  }

  // Tomamos la mitad más rápida de series principales sostenidas (~103 % del ritmo CSS).
  const sorted = [...qualifying].sort((a, b) => a.pace - b.pace);
  const topCount = Math.max(1, Math.ceil(sorted.length / 2));
  const topSets = sorted.slice(0, topCount);
  const repPace = weightedMean(topSets.map((q) => ({ value: q.pace, weight: q.volume })));
  const estimated = repPace != null ? round1(repPace / 1.03) : null;

  const uniqueSessions = new Set(qualifying.map((q) => q.sessionId)).size;
  const confidence: 'alta' | 'media' | 'baja' =
    qualifying.length >= 4 && uniqueSessions >= 3 ? 'alta' : qualifying.length >= 2 ? 'media' : 'baja';

  return {
    needed: true,
    days_since_test: daysSinceTest,
    benchmark_css_100_s: latestBenchmark?.css_pace_100_s ?? null,
    benchmark_date: latestBenchmark?.local_date ?? null,
    estimated_css_100_s: estimated,
    confidence: estimated != null ? confidence : null,
    sample_sets: qualifying.length,
    effective_css_100_s: estimated ?? latestBenchmark?.css_pace_100_s ?? null,
    source: estimated != null ? 'pasivo' : latestBenchmark ? 'test_antiguo' : 'ninguno',
  };
}

/**
 * Compara sesiones recientes contra referencia previa y genera una frase humana en español.
 */
export function buildSwimProgressSummary(sessions: SwimAnalyticsSession[]): SwimProgressComparison {
  const ordered = [...sessions].sort((a, b) => a.date.localeCompare(b.date));
  const enriched = ordered
    .map((s) => ({ session: s, eff: computeSessionEfficiency(s) }))
    .filter((x) => x.eff.pace_100_s != null);

  if (enriched.length < 2) {
    return {
      has_comparison: false,
      baseline_sessions: 0,
      recent_sessions: enriched.length,
      baseline_pace_100_s: null,
      recent_pace_100_s: enriched[0]?.eff.pace_100_s ?? null,
      pace_delta_s: null,
      baseline_avg_hr: null,
      recent_avg_hr: enriched[0]?.session.avg_hr ?? null,
      hr_delta_bpm: null,
      baseline_efficiency: null,
      recent_efficiency: enriched[0]?.eff.aerobic_efficiency ?? null,
      efficiency_delta_pct: null,
      baseline_normalized_swolf: null,
      recent_normalized_swolf: enriched[0]?.eff.normalized_swolf ?? null,
      swolf_delta: null,
      summary_es:
        enriched.length === 1
          ? 'Registra una sesión más de nado para ver cómo evoluciona tu ritmo.'
          : 'Registra un par de sesiones de nado y aquí verás cómo evoluciona tu ritmo.',
    };
  }

  let baselineSlice: typeof enriched;
  let recentSlice: typeof enriched;
  if (enriched.length >= 6) {
    recentSlice = enriched.slice(-3);
    baselineSlice = enriched.slice(Math.max(0, enriched.length - 9), enriched.length - 3);
  } else {
    const mid = Math.floor(enriched.length / 2);
    baselineSlice = enriched.slice(0, mid);
    recentSlice = enriched.slice(mid);
  }

  const basePace = mean(baselineSlice.map((x) => x.eff.pace_100_s!));
  const recPace = mean(recentSlice.map((x) => x.eff.pace_100_s!));
  const paceDelta = basePace != null && recPace != null ? Math.round(recPace - basePace) : null;

  const baseHr = mean(baselineSlice.map((x) => x.session.avg_hr).filter(isValidPositive));
  const recHr = mean(recentSlice.map((x) => x.session.avg_hr).filter(isValidPositive));
  const hrDelta = baseHr != null && recHr != null ? Math.round(recHr - baseHr) : null;

  const baseEff = mean(baselineSlice.map((x) => x.eff.aerobic_efficiency).filter(isValidPositive));
  const recEff = mean(recentSlice.map((x) => x.eff.aerobic_efficiency).filter(isValidPositive));
  const effDeltaPct = baseEff != null && recEff != null ? round1(((recEff - baseEff) / baseEff) * 100) : null;

  const baseSwolf = mean(baselineSlice.map((x) => x.eff.normalized_swolf).filter(isValidPositive));
  const recSwolf = mean(recentSlice.map((x) => x.eff.normalized_swolf).filter(isValidPositive));
  const swolfDelta = baseSwolf != null && recSwolf != null ? round1(recSwolf - baseSwolf) : null;

  let summary_es: string;
  if (paceDelta != null && paceDelta <= -1 && hrDelta != null && hrDelta <= 3) {
    const absS = Math.abs(paceDelta);
    summary_es =
      hrDelta <= -3
        ? `Nadas 100 m ${absS} s más rápido y con menos esfuerzo.`
        : `Nadas 100 m ${absS} s más rápido con el mismo esfuerzo.`;
  } else if (paceDelta != null && Math.abs(paceDelta) <= 1 && hrDelta != null && hrDelta <= -3) {
    summary_es = `Mantienes tu ritmo con ${Math.abs(hrDelta)} lpm menos de esfuerzo.`;
  } else if (paceDelta != null && paceDelta <= -1) {
    summary_es = `Nadas 100 m ${Math.abs(paceDelta)} s más rápido que en tus sesiones anteriores.`;
  } else if (swolfDelta != null && swolfDelta <= -1 && paceDelta != null && paceDelta <= 1) {
    // Al nadar más lento el SWOLF normalizado baja solo: eso no es mejorar.
    summary_es = `Tu brazada rinde más: bajaste ${Math.abs(Math.round(swolfDelta))} puntos de SWOLF normalizado.`;
  } else if (paceDelta != null && paceDelta >= 2) {
    summary_es = `Tus últimas sesiones fueron ${paceDelta} s/100 m más tranquilas que tu referencia.`;
  } else {
    summary_es = 'Tu ritmo en el agua se mantiene estable y consistente.';
  }

  return {
    has_comparison: true,
    baseline_sessions: baselineSlice.length,
    recent_sessions: recentSlice.length,
    baseline_pace_100_s: basePace != null ? round1(basePace) : null,
    recent_pace_100_s: recPace != null ? round1(recPace) : null,
    pace_delta_s: paceDelta,
    baseline_avg_hr: baseHr != null ? Math.round(baseHr) : null,
    recent_avg_hr: recHr != null ? Math.round(recHr) : null,
    hr_delta_bpm: hrDelta,
    baseline_efficiency: baseEff != null ? round5(baseEff) : null,
    recent_efficiency: recEff != null ? round5(recEff) : null,
    efficiency_delta_pct: effDeltaPct,
    baseline_normalized_swolf: baseSwolf != null ? round1(baseSwolf) : null,
    recent_normalized_swolf: recSwolf != null ? round1(recSwolf) : null,
    swolf_delta: swolfDelta,
    summary_es,
  };
}

/** Genera el reporte completo de analítica acuática ("Ritmo Invisible"). */
export function analyzeSwimProgress(input: {
  sessions: SwimAnalyticsSession[];
  latestBenchmark: CssBenchmarkRef | null;
  today: string;
}): SwimAnalyticsReport {
  const ordered = [...input.sessions].sort((a, b) => a.date.localeCompare(b.date));
  const comparison = buildSwimProgressSummary(ordered);
  const passive_css = estimatePassiveCss(ordered, input.latestBenchmark, input.today);

  let latest_efficiency: SessionEfficiency | null = null;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const eff = computeSessionEfficiency(ordered[i]);
    if (eff.pace_100_s != null || eff.aerobic_efficiency != null || eff.normalized_swolf != null) {
      latest_efficiency = eff;
      break;
    }
  }

  const drifts: (SessionPaceDrift & { date: string })[] = [];
  for (const s of ordered) {
    if (!s.sets || s.sets.length < 2) continue;
    const d = computeSessionPaceDrift(s.sets);
    if (d) drifts.push({ ...d, date: s.date });
  }

  const latest_drift = drifts.length > 0 ? drifts[drifts.length - 1] : null;
  const avgDrift = mean(drifts.slice(-5).map((d) => d.drift_pct));

  return {
    today: input.today,
    sessions_analyzed: ordered.length,
    summary_es: comparison.summary_es,
    comparison,
    latest_efficiency,
    latest_drift,
    avg_drift_pct: avgDrift != null ? round1(avgDrift) : null,
    passive_css,
    zones: passive_css.effective_css_100_s != null ? swimZones(passive_css.effective_css_100_s) : null,
  };
}
