/**
 * Preferencia aprendida: con qué ritmo sueles terminar mejor en este momento del día, según el ánimo antes y
 * después de tus sesiones. Compara, no explica: el motivo nunca dice que un ritmo «ayude».
 */
import { addDays } from '../dates';
import { careSuggestion, hasHolds, type BreathCare } from './care';
import type { PracticeHistoryRow } from './history';
import { BREATH_PATTERNS, defaultMinutes, type CatalogPatternId } from './patterns';
import { isNightHour, type Recommendation } from './recommender';

/** Días que cuentan, con hoy incluido. */
export const LEARN_DAYS = 90;
const MIN_SESSIONS = 3;
/** Puntos de ánimo que hacen falta para cambiar la regla. */
const MIN_GAP = 0.5;
/** Margen para promedios que no son exactos en binario. */
const EPS = 1e-9;
const DAY: CatalogPatternId[] = ['suave', 'suspiro', 'coherente', 'caja'];
const NIGHT: CatalogPatternId[] = [...DAY, '478'];

export type LearningContext = {
  /** Fecha local de hoy. */
  today: string;
  /** Hora local, 0–23. */
  hour: number;
  care: BreathCare;
  /** Hora local de un instante guardado. */
  hourOf: (iso: string) => number;
};

export const learnFrom = (today: string): string => addDays(today, -(LEARN_DAYS - 1));

const isMood = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5;

type Score = { id: CatalogPatternId; sessions: number; mean: number };

function scores(rows: readonly PracticeHistoryRow[], ctx: LearningContext): Score[] {
  const night = isNightHour(ctx.hour);
  const from = learnFrom(ctx.today);
  const candidates = (night ? NIGHT : DAY).filter(
    (id) => ctx.care.holds === 'libre' || !hasHolds(BREATH_PATTERNS[id].phases),
  );
  const changes = new Map<CatalogPatternId, number[]>();
  for (const r of rows) {
    const id = candidates.find((c) => c === r.pattern);
    // Una Caja de 6 s por lado se guarda con fases propias: no es el ritmo que se propondría.
    if (!id || r.custom_phases || r.kind !== 'respiracion' || r.deleted_at || r.trigger_context === 'sos') continue;
    if (r.local_date < from || r.local_date > ctx.today) continue;
    // Quien empieza en 5 ya no puede subir: contarla castigaría al ritmo.
    if (!isMood(r.mood_before) || !isMood(r.mood_after) || r.mood_before === 5) continue;
    if (!Number.isFinite(Date.parse(r.logged_at)) || isNightHour(ctx.hourOf(r.logged_at)) !== night) continue;
    changes.set(id, [...(changes.get(id) ?? []), r.mood_after - r.mood_before]);
  }
  return [...changes]
    .filter(([, list]) => list.length >= MIN_SESSIONS)
    .map(([id, list]) => ({ id, sessions: list.length, mean: list.reduce((a, b) => a + b, 0) / list.length }))
    .sort((a, b) => b.mean - a.mean);
}

/** El ritmo que gana con claridad al de la regla; null si no hay datos o la diferencia es pequeña. */
function preferred(rule: CatalogPatternId, rows: readonly PracticeHistoryRow[], ctx: LearningContext): Score | null {
  const [best, second, ...rest] = scores(rows, ctx);
  if (!best || !second || best.id === rule || best.mean <= EPS) return null;
  if (best.mean - second.mean <= EPS) return null; // empate: manda la regla
  const rival = [second, ...rest].find((s) => s.id === rule) ?? second;
  return best.mean - rival.mean >= MIN_GAP - EPS ? best : null;
}

/** Aplica la preferencia y el cuidado, en ese orden. SOS y el entreno reciente no se tocan. */
export function withLearning(
  suggestion: Recommendation,
  rows: readonly PracticeHistoryRow[],
  ctx: LearningContext,
): Recommendation {
  const base = careSuggestion(suggestion, ctx.care);
  if (base.trigger === 'sos' || base.trigger === 'post_workout') return base;
  const best = preferred(base.patternId, rows, ctx);
  if (!best) return base;
  const moment = isNightHour(ctx.hour) ? 'Por la noche' : 'De día';
  return careSuggestion(
    {
      ...base,
      patternId: best.id,
      minutes: best.id === 'suspiro' ? defaultMinutes('suspiro') : base.minutes,
      reason: `${moment} sueles terminar mejor con ${BREATH_PATTERNS[best.id].label} (${best.sessions} sesiones).`,
    },
    ctx.care,
  );
}
