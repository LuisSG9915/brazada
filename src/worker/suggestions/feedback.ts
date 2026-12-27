import { addDays } from '../../shared/dates';
import { scoped } from '../db/scoped';

/** Sesiones (sugerencia + entreno hecho) mínimas para ajustar por RPE. */
export const MIN_RPE_SAMPLES = 6;
/** Solo se miran las sesiones más recientes. */
const RPE_WINDOW = 6;
/** Sesgo medio (RPE real − objetivo) a partir del cual se ajusta. */
const BIAS_THRESHOLD = 1;
/** Decisiones mínimas para usar la tasa de aceptación como pista. */
export const MIN_DECISIONS = 6;

export type RpePair = { local_date: string; target_rpe: number; rpe: number };

/**
 * Sesgo medio entre el RPE que la persona reportó y el objetivo de la sugerencia que siguió,
 * en las últimas sesiones. null si no hay muestras suficientes.
 */
export function rpeBias(pairs: RpePair[]): { bias: number; samples: number } | null {
  const recent = [...pairs].sort((a, b) => b.local_date.localeCompare(a.local_date)).slice(0, RPE_WINDOW);
  if (recent.length < MIN_RPE_SAMPLES) return null;
  const bias = recent.reduce((s, p) => s + (p.rpe - p.target_rpe), 0) / recent.length;
  return { bias: Math.round(bias * 10) / 10, samples: recent.length };
}

/**
 * Ajuste cerrado y acotado: si las sesiones se sienten ≥1 RPE más duras que lo planeado, baja el techo 1 punto
 * y el volumen 10%. Si se sienten más fáciles no sube nada por sí solo (las restricciones de seguridad mandan):
 * solo deja una nota para la IA.
 */
export function rpeAdjustment(b: { bias: number; samples: number } | null): {
  rpeDelta: number;
  volumeFactor: number;
  note: string | null;
} {
  if (!b) return { rpeDelta: 0, volumeFactor: 1, note: null };
  if (b.bias >= BIAS_THRESHOLD) {
    return {
      rpeDelta: -1,
      volumeFactor: 0.9,
      note: `Las últimas ${b.samples} sesiones se sintieron +${b.bias} RPE más duras de lo planeado: baja un poco la exigencia.`,
    };
  }
  if (b.bias <= -BIAS_THRESHOLD) {
    return {
      rpeDelta: 0,
      volumeFactor: 1,
      note: `Las últimas ${b.samples} sesiones se sintieron ${b.bias} RPE más fáciles de lo planeado: puedes acercarte al rpe_max si nada lo impide.`,
    };
  }
  return { rpeDelta: 0, volumeFactor: 1, note: null };
}

/** Pista suave: tasa de aceptación por tipo de sesión; solo se usa como nota para la IA, nunca excluye un tipo. */
export function acceptanceNote(rows: { kind: string; accepted: number }[]): string | null {
  const byKind = new Map<string, { yes: number; n: number }>();
  for (const r of rows) {
    const k = byKind.get(r.kind) ?? { yes: 0, n: 0 };
    k.n++;
    if (r.accepted === 1) k.yes++;
    byKind.set(r.kind, k);
  }
  const low = [...byKind].filter(([, k]) => k.n >= MIN_DECISIONS && k.yes / k.n < 0.3);
  if (!low.length) return null;
  const label: Record<string, string> = { swim: 'natación', gym: 'fuerza', walk: 'caminata', sport: 'deporte' };
  return `Rechaza a menudo las sugerencias de ${low.map(([k]) => label[k] ?? k).join(' y ')}: varía el enfoque respecto a lo habitual.`;
}

/** Carga pares (objetivo sugerido, RPE real) y decisiones de aceptación de las últimas 6 semanas. */
export async function loadSuggestionFeedback(
  db: D1Database,
  userId: string,
  date: string,
): Promise<{
  pairs: RpePair[];
  decisions: { kind: string; accepted: number }[];
}> {
  const q = scoped(db, userId);
  const from = addDays(date, -42);
  const [sugRes, workRes] = await db.batch([
    q.stmt(
      `SELECT for_date, output, accepted FROM suggestions
        WHERE user_id = :uid AND kind = 'suggest_workout' AND for_date >= ? AND for_date < ?
        ORDER BY created_at DESC`,
      from,
      date,
    ),
    q.stmt(
      `SELECT local_date, kind, rpe FROM workouts
        WHERE user_id = :uid AND deleted_at IS NULL AND rpe IS NOT NULL AND local_date >= ? AND local_date < ?`,
      from,
      date,
    ),
  ]);
  const latest = new Map<string, { kind: string; target_rpe: number | null; accepted: number | null }>();
  for (const r of sugRes.results as { for_date: string; output: string; accepted: number | null }[]) {
    if (latest.has(r.for_date)) continue;
    try {
      const w = (JSON.parse(r.output) as { workout?: { kind?: string; target_rpe?: number } }).workout;
      if (!w?.kind) continue;
      latest.set(r.for_date, {
        kind: w.kind,
        target_rpe: Number.isFinite(w.target_rpe) ? Number(w.target_rpe) : null,
        accepted: r.accepted,
      });
    } catch {
      /* salida ilegible */
    }
  }
  const works = workRes.results as { local_date: string; kind: string; rpe: number }[];
  const pairs: RpePair[] = [];
  for (const [d, s] of latest) {
    if (s.target_rpe == null || (s.kind !== 'swim' && s.kind !== 'gym')) continue;
    const done = works.filter((w) => w.local_date === d && w.kind === s.kind);
    if (done.length !== 1) continue; // ambiguo o no se hizo
    pairs.push({ local_date: d, target_rpe: s.target_rpe, rpe: done[0].rpe });
  }
  const decisions = [...latest.values()]
    .filter((s) => s.accepted === 0 || s.accepted === 1)
    .map((s) => ({ kind: s.kind, accepted: s.accepted as number }));
  return { pairs, decisions };
}
