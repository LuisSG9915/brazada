import { DEVICE_METRICS } from './workout-metrics';

/** Unir un entreno registrado en la app con el mismo entreno marcado por el reloj. Lo usan el servidor y el teléfono. */

export type LinkRow = {
  id: string;
  local_date?: unknown;
  kind: string;
  activity?: unknown;
  source?: unknown;
  external_id?: unknown;
  watch_id?: unknown;
  started_at?: unknown;
  duration_min?: unknown;
  deleted_at?: unknown;
} & Record<string, unknown>;

type Span = { started_at?: unknown; duration_min?: unknown };
const span = (r: Span) => {
  const start = Date.parse(String(r.started_at ?? ''));
  return { start, end: start + Number(r.duration_min) * 60_000 };
};

/** Solapamiento entre dos entrenos como fracción del más corto (0 si alguno no tiene hora válida). */
export function overlapRatio(a: Span, b: Span): number {
  const x = span(a);
  const y = span(b);
  if (!Number.isFinite(x.start) || !Number.isFinite(y.start)) return 0;
  const shorter = Math.min(x.end - x.start, y.end - y.start);
  if (shorter <= 0) return 0;
  const inter = Math.min(x.end, y.end) - Math.max(x.start, y.start);
  return Math.max(0, inter) / shorter;
}

/** Se llenan solo si faltan: lo que escribió la persona manda. */
const GAPS = ['distance_m', 'moving_min', 'rpe', 'notes', 'started_at'] as const;
/** No son mediciones: solo se toman al unir. Después, dejarlos vacíos es decisión de la persona. */
const ONLY_FIRST = new Set<string>(['rpe', 'notes']);
export const LINK_COLS = [...DEVICE_METRICS, ...GAPS] as const;

/**
 * Lo que el entreno de la app toma del reloj; solo los campos que cambian.
 * - `first`: se unen ahora, así que en pulso, calorías y demás métricas manda el reloj.
 * - `prev`: el entreno del reloj antes de esta actualización. Lo que sigue igual a él vino del reloj y se pone al día;
 *   lo distinto lo corrigió la persona y se queda.
 */
export function watchFill(
  own: LinkRow,
  watch: LinkRow,
  { first = false, prev }: { first?: boolean; prev?: LinkRow } = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of LINK_COLS) {
    const next = watch[c] ?? null;
    const cur = own[c] ?? null;
    if (next == null || next === cur) continue;
    if (!first && ONLY_FIRST.has(c)) continue;
    if (c === 'distance_m' && own.kind === 'gym') continue;
    if (c === 'started_at' && (own.local_date ?? null) !== (watch.local_date ?? null)) continue;
    const metric = (DEVICE_METRICS as readonly string[]).includes(c);
    if (cur == null || (first && metric) || (prev && (prev[c] ?? null) === cur)) out[c] = next;
  }
  // «Otro» no dice qué fue; el reloj sí. «Cardio» se queda: es la máquina que la persona eligió.
  if (
    first &&
    own.kind === 'other' &&
    (own.activity == null || own.activity === 'otro') &&
    watch.activity != null &&
    watch.activity !== own.activity
  )
    out.activity = watch.activity;
  return out;
}

const VAGUE = new Set(['otro', 'cardio']);
/** Uno puede durar más que el otro, pero no más del doble. */
const SIMILAR = 0.5;

/**
 * Entrenos de la app que podrían ser el mismo que marcó el reloj y no se unieron solos (sin hora, o sin coincidir lo suficiente).
 * Solo sirve para preguntar: nada se une sin que la persona lo diga.
 */
export function watchCandidates<T extends LinkRow>(rows: T[]): { own: T; watch: T[] }[] {
  const alive = rows.filter((r) => !r.deleted_at);
  const taken = new Set(alive.flatMap((r) => (r.watch_id ? [r.watch_id] : [])));
  const watches = alive.filter((r) => r.external_id && !taken.has(r.id));
  return alive
    .filter((r) => !r.external_id && !r.watch_id)
    .flatMap((own) => {
      const mins = Number(own.duration_min);
      const list = watches
        .filter((w) => {
          if (w.local_date !== own.local_date || w.kind !== own.kind) return false;
          if (
            own.kind === 'other' &&
            own.activity !== w.activity &&
            ![own.activity, w.activity].some((a) => a == null || VAGUE.has(String(a)))
          )
            return false;
          if (own.started_at && w.started_at && overlapRatio(own, w) === 0) return false;
          const m = Number(w.duration_min);
          return Math.min(m, mins) >= SIMILAR * Math.max(m, mins);
        })
        .sort((a, b) => Math.abs(Number(a.duration_min) - mins) - Math.abs(Number(b.duration_min) - mins));
      return list.length ? [{ own, watch: list }] : [];
    });
}
