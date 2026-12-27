import { clampGrams } from './nutrition';
import { GRAM_ERROR, type GramSource } from './kcal-range';

/** Mínimo de correcciones por grupo para sacar conclusiones (mismo umbral que la calibración). */
export const MIN_ACCURACY_SAMPLES = 5;
/** Razones absurdas (error de captura) no cuentan como error de la IA. */
const RATIO_MIN = 0.2;
const RATIO_MAX = 5;
/** Los márgenes de kcal son hacia cada lado y se redondean a múltiplos de 5 %. */
const MARGIN_STEP = 0.05;

export type AccuracyRow = {
  input_mode: string;
  grams: number;
  ai_grams: number | null;
  ai_confidence: number | null;
  cal_factor: number | null;
  grams_source?: string | null;
  food_id: string | null;
  ai_food_id?: string | null;
  ai_name?: string | null;
};

export type AccuracyBucket = 'alta' | 'media' | 'baja';
export type AccuracySource = 'foto' | 'texto' | 'cuenta';

export type AccuracyGroup = {
  source: AccuracySource;
  bucket: AccuracyBucket;
  n: number;
  /** Error absoluto mediano (fracción: 0.2 = 20 %). */
  medianAbs: number | null;
  /** Percentil 90 del error absoluto. */
  p90Abs: number | null;
  /** Error con signo mediano: positivo = la IA se quedó corta. */
  medianSigned: number | null;
  configuredMargin: number;
  /** Margen sugerido (p90 redondeado hacia arriba a 5 %); solo con muestras suficientes. */
  suggestedMargin: number | null;
  enough: boolean;
};

export type AccuracyReport = {
  totalItems: number;
  unchanged: number;
  excluded: number;
  correctedSamples: number;
  groups: AccuracyGroup[];
  misidentified: { total: number; changed: number; rate: number | null };
};

export function percentile(xs: number[], p: number): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 1) return s[0];
  const idx = (s.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

export function bucketOf(confidence: number | null | undefined): AccuracyBucket {
  if (confidence != null && confidence >= 0.8) return 'alta';
  if (confidence != null && confidence >= 0.5) return 'media';
  return 'baja';
}

const BUCKET_INDEX: Record<AccuracyBucket, 0 | 1 | 2> = { alta: 0, media: 1, baja: 2 };
const BUCKET_ORDER: AccuracyBucket[] = ['alta', 'media', 'baja'];
const SOURCE_ORDER: AccuracySource[] = ['foto', 'texto', 'cuenta'];

export function sourceOf(row: Pick<AccuracyRow, 'input_mode' | 'grams_source'>): AccuracySource {
  if (row.grams_source === 'cuenta') return 'cuenta';
  return row.input_mode === 'photo' ? 'foto' : 'texto';
}

/**
 * Compara la estimación de la IA con lo que la persona dejó al final.
 * Solo cuentan las correcciones (la persona cambió los gramos) de alimentos bien identificados.
 */
export function buildAccuracyReport(rows: AccuracyRow[]): AccuracyReport {
  const buckets = new Map<
    string,
    { source: AccuracySource; bucket: AccuracyBucket; abs: number[]; signed: number[] }
  >();
  let totalItems = 0;
  let unchanged = 0;
  let excluded = 0;
  let correctedSamples = 0;
  let misTotal = 0;
  let misChanged = 0;

  for (const r of rows) {
    if (!(r.ai_grams != null && r.ai_grams > 0) || !(r.grams > 0) || !r.food_id) continue;
    if (!['text', 'voice', 'photo'].includes(r.input_mode)) continue;
    totalItems++;

    if (r.ai_food_id != null) {
      misTotal++;
      if (r.ai_food_id !== r.food_id) misChanged++;
    }
    // Un platillo mal identificado tiene otro error (macros del alimento equivocado): va aparte.
    if (r.ai_food_id != null && r.ai_food_id !== r.food_id) {
      excluded++;
      continue;
    }
    // Menos/Más es un ajuste grueso de la persona, no una estimación de la IA.
    if (r.grams_source === 'ajuste') {
      excluded++;
      continue;
    }

    const proposed = clampGrams(r.ai_grams * (r.cal_factor ?? 1)).grams;
    if (!(proposed > 0)) {
      excluded++;
      continue;
    }
    if (Math.abs(r.grams - proposed) <= Math.max(1, proposed * 0.02)) {
      unchanged++;
      continue;
    }

    const ratio = r.grams / proposed;
    if (ratio < RATIO_MIN || ratio > RATIO_MAX) {
      excluded++;
      continue;
    }

    const source = sourceOf(r);
    const bucket = bucketOf(r.ai_confidence);
    const key = `${source}|${bucket}`;
    const g = buckets.get(key) ?? { source, bucket, abs: [], signed: [] };
    g.abs.push(Math.abs(ratio - 1));
    g.signed.push(ratio - 1);
    buckets.set(key, g);
    correctedSamples++;
  }

  const groups: AccuracyGroup[] = [...buckets.values()]
    .sort(
      (a, b) =>
        SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source) ||
        BUCKET_ORDER.indexOf(a.bucket) - BUCKET_ORDER.indexOf(b.bucket),
    )
    .map((g) => {
      const enough = g.abs.length >= MIN_ACCURACY_SAMPLES;
      const p90 = percentile(g.abs, 0.9);
      const suggested = enough && p90 != null ? Math.min(1, Math.ceil(p90 / MARGIN_STEP) * MARGIN_STEP) : null;
      return {
        source: g.source,
        bucket: g.bucket,
        n: g.abs.length,
        medianAbs: round3(percentile(g.abs, 0.5)),
        p90Abs: round3(p90),
        medianSigned: round3(percentile(g.signed, 0.5)),
        configuredMargin: GRAM_ERROR[g.source as GramSource][BUCKET_INDEX[g.bucket]],
        suggestedMargin: suggested == null ? null : round3(suggested),
        enough,
      };
    });

  return {
    totalItems,
    unchanged,
    excluded,
    correctedSamples,
    groups,
    misidentified: { total: misTotal, changed: misChanged, rate: misTotal > 0 ? round3(misChanged / misTotal) : null },
  };
}

const round3 = (n: number | null) => (n == null ? null : Math.round(n * 1000) / 1000);
