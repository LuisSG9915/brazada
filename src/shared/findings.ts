import { addDays } from './dates';
import { personalRange } from './sleep';
import { trendSeries } from './tdee';
import { weekdayIndex } from './training-profile';

/** Un día con lo que se registró: la entrada común de todos los hallazgos. */
export type FindingDay = {
  date: string;
  kcal: number;
  protein_g: number;
  meals: number;
  /** false: el día no se marcó completo. Un día a medio registrar no sirve para comparar calorías ni nutrientes. */
  complete?: boolean;
  workouts: number;
  /** Horas dormidas esa noche (la que termina en `date`); null si no hay dato. */
  sleep_h: number | null;
  /** Hora local decimal de la última comida del día (p. ej. 21.5 = 21:30). */
  last_meal_hour?: number | null;
  /** Puntuación de sueño (0–100) de la noche que termina en `date`. */
  sleep_score?: number | null;
  /** FC en reposo (lpm) registrada en `date`. */
  resting_hr?: number | null;
  /** VFC (ms) registrada en `date`. */
  hrv_ms?: number | null;
  /** Carbohidratos totales del día (g). */
  carbs_g?: number | null;
  /** Carbohidratos ingeridos antes del primer entreno del día (eaten_at < workout.started_at). */
  pre_workout_carbs_g?: number | null;
  /** Agua total registrada en `date` (ml). */
  water_ml?: number | null;
  /** Minutos de sueño profundo de la noche que termina en `date`. */
  deep_min?: number | null;
  /** Minutos de sueño REM de la noche que termina en `date`. */
  rem_min?: number | null;
  /** Peso corporal (kg) registrado en `date`. */
  weight_kg?: number | null;
  /** Cintura (cm) registrada en `date`. */
  waist_cm?: number | null;
  /** SWOLF promedio en natación ese día. */
  swim_swolf?: number | null;
  /** RPE promedio de los entrenos del día. */
  workout_rpe?: number | null;
  /** Distancia total de entreno del día (m). */
  workout_distance_m?: number | null;
  /** Si hubo natación registrada ese día. */
  has_swim?: boolean;
  /** Micronutrientes diarios acumulados. */
  fiber_g?: number | null;
  iron_mg?: number | null;
  potassium_mg?: number | null;
  magnesium_mg?: number | null;
  sodium_mg?: number | null;
  /** El día tiene algún alimento sin sodio conocido: `sodium_mg` es un mínimo. */
  sodium_incomplete?: boolean;
};

export type FindingCategory = 'nutricion' | 'sueno' | 'entreno' | 'micronutrientes' | 'habitos';

export type Finding = {
  id: string;
  title: string;
  detail: string;
  samples: number;
  category?: FindingCategory;
};

/**
 * Hallazgos que hablan de calorías, nutrientes, horarios de comida, cuerpo o de «olvidar registrar».
 * Con el modo suave (cribado de conducta alimentaria positivo) no se muestran: no sirven y pueden empujar el control de la comida.
 */
const GENTLE_HIDDEN = new Set([
  'sueno_calorias',
  'entreno_calorias',
  'fin_de_semana',
  'dia_olvidado',
  'cena_tardia_sueno',
  'recomposicion_corporal',
  'carbs_rendimiento',
  'carbs_pre_entreno',
  'micronutrientes_bajos',
  'sodio_alto',
]);

export const forGentleMode = (findings: Finding[]): Finding[] => findings.filter((f) => !GENTLE_HIDDEN.has(f.id));

/** Mínimo de días por grupo para comparar; con menos, no se afirma nada. */
export const MIN_GROUP = 5;
/** Diferencia mínima para considerar que hay un patrón: 150 kcal y 8 %. */
export const MIN_KCAL_DIFF = 150;
export const MIN_KCAL_PCT = 0.08;
export const SHORT_SLEEP_H = 6.5;
export const GOOD_SLEEP_H = 7.5;
/** Comparaciones que se intentan en cada búsqueda: con tantas, un 5 % daría patrones falsos con frecuencia. */
const COMPARISONS = 12;
/** Umbral de significancia (Welch bilateral, corrección de Bonferroni) y tamaño de efecto mínimo (Hedges' g). */
export const STAT_ALPHA = 0.05 / COMPARISONS;
export const MIN_HEDGES_G = 0.5;
const MIN_SPAN_DAYS = 28;
const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const variance = (xs: number[], mean: number) =>
  xs.length > 1 ? xs.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (xs.length - 1) : 0;
const round1 = (n: number) => Math.round(n * 10) / 10;
const isNum = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
const logged = (d: FindingDay) => d.meals > 0;
const plural = (day: string) => (day.endsWith('o') ? `${day}s` : day);
const significantKcal = (a: number, b: number) =>
  Math.abs(a - b) >= MIN_KCAL_DIFF && Math.abs(a - b) / Math.max(a, b) >= MIN_KCAL_PCT;
const gap = (a: number, b: number) => Math.round(Math.abs(a - b) / 10) * 10;

// --- Estadística pura en TS: Hedges' g + prueba t de Welch ---

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

function lgamma(z: number): number {
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
  const g = 7;
  const zm = z - 1;
  let x = LANCZOS[0];
  for (let i = 1; i < LANCZOS.length; i++) x += LANCZOS[i] / (zm + i);
  const t = zm + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Fracción continua de Lentz para la función beta incompleta regularizada I_x(a, b). */
function betacf(a: number, b: number, x: number): number {
  const MAX_ITER = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAX_ITER; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function betainc(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** Tamaño de efecto de Hedges' g (Cohen's d con corrección de sesgo para muestras pequeñas). */
export function hedgesG(a: number[], b: number[]): number {
  const na = a.length;
  const nb = b.length;
  if (na < 2 || nb < 2) return 0;
  const ma = avg(a);
  const mb = avg(b);
  const va = variance(a, ma);
  const vb = variance(b, mb);
  const df = na + nb - 2;
  const pooledVar = ((na - 1) * va + (nb - 1) * vb) / df;
  if (pooledVar === 0) {
    if (ma === mb) return 0;
    return ma > mb ? Infinity : -Infinity;
  }
  const d = (ma - mb) / Math.sqrt(pooledVar);
  const j = 1 - 3 / (4 * df - 1);
  return d * j;
}

/** Prueba t de Welch bilateral para dos muestras independientes con varianzas desiguales. */
export function welchTTest(a: number[], b: number[]): { t: number; df: number; p: number } {
  const na = a.length;
  const nb = b.length;
  if (na < 2 || nb < 2) return { t: 0, df: 0, p: 1 };
  const ma = avg(a);
  const mb = avg(b);
  const va = variance(a, ma);
  const vb = variance(b, mb);
  const se2 = va / na + vb / nb;
  if (se2 === 0) {
    if (ma === mb) return { t: 0, df: na + nb - 2, p: 1 };
    return { t: ma > mb ? Infinity : -Infinity, df: na + nb - 2, p: 0 };
  }
  const t = (ma - mb) / Math.sqrt(se2);
  const num = se2 * se2;
  const den = (va / na) ** 2 / (na - 1) + (vb / nb) ** 2 / (nb - 1);
  const df = den > 0 ? num / den : na + nb - 2;
  const x = df / (df + t * t);
  const p = Math.max(0, Math.min(1, betainc(df / 2, 0.5, x)));
  return { t, df, p };
}

/** Filtro estadístico combinado: exige muestra mínima, efecto real (|g| >= minG) y Welch p < alpha. */
export function isStatisticallyMeaningful(
  a: number[],
  b: number[],
  opts: { alpha?: number; minG?: number; minGroup?: number } = {},
): boolean {
  const minGroup = opts.minGroup ?? MIN_GROUP;
  const alpha = opts.alpha ?? STAT_ALPHA;
  const minG = opts.minG ?? MIN_HEDGES_G;
  if (a.length < minGroup || b.length < minGroup) return false;
  const g = hedgesG(a, b);
  if (Math.abs(g) < minG) return false;
  const { p } = welchTTest(a, b);
  return p < alpha;
}

/** Compara dos grupos de días por calorías; exige muestra, diferencia práctica y significancia estadística. */
function compare(a: FindingDay[], b: FindingDay[]): { a: number; b: number; samples: number } | null {
  if (a.length < MIN_GROUP || b.length < MIN_GROUP) return null;
  const xa = a.map((d) => d.kcal);
  const xb = b.map((d) => d.kcal);
  const ka = Math.round(avg(xa));
  const kb = Math.round(avg(xb));
  if (!significantKcal(ka, kb)) return null;
  if (!isStatisticallyMeaningful(xa, xb)) return null;
  return { a: ka, b: kb, samples: a.length + b.length };
}

/** Parte una lista en mitad baja y mitad alta según `score`, exigiendo separación mínima `minGap`. */
function medianSplit<T>(
  list: T[],
  score: (item: T) => number,
  minGap: number,
): { low: T[]; high: T[]; lowAvg: number; highAvg: number } | null {
  if (list.length < MIN_GROUP * 2) return null;
  const sorted = [...list].sort((a, b) => score(a) - score(b));
  const half = Math.floor(sorted.length / 2);
  const low = sorted.slice(0, half);
  const high = sorted.slice(sorted.length - half);
  const lowAvg = avg(low.map(score));
  const highAvg = avg(high.map(score));
  return highAvg - lowAvg >= minGap ? { low, high, lowAvg, highAvg } : null;
}

/**
 * Patrones en los datos de la propia persona. Son asociaciones, no causas, y solo se muestran
 * con muestra suficiente y filtro estadístico (Hedges' g + Welch t-test); el orden de `days` es ascendente y sin huecos.
 */
export function findPatterns(days: FindingDay[]): Finding[] {
  const out: Finding[] = [];
  const loggedDays = days.filter(logged);
  const fullDays = loggedDays.filter((d) => d.complete !== false);

  // 1. Cómo come tras dormir poco frente a dormir bien (sueño de la noche que termina en `date` vs. calorías de ese mismo día).
  const withSleep = (pred: (h: number) => boolean) => fullDays.filter((d) => d.sleep_h != null && pred(d.sleep_h));
  const sleepCmp = compare(
    withSleep((h) => h < SHORT_SLEEP_H),
    withSleep((h) => h >= GOOD_SLEEP_H),
  );
  if (sleepCmp) {
    out.push({
      id: 'sueno_calorias',
      category: 'sueno',
      title: sleepCmp.a > sleepCmp.b ? 'Comes más cuando duermes poco' : 'Comes menos cuando duermes poco',
      detail: `Tras dormir menos de ${SHORT_SLEEP_H} h comes en promedio ${sleepCmp.a} kcal; tras dormir ${GOOD_SLEEP_H} h o más, ${sleepCmp.b} kcal (${gap(sleepCmp.a, sleepCmp.b)} kcal de diferencia).`,
      samples: sleepCmp.samples,
    });
  }

  // 2. Días de entreno frente a días sin entreno.
  const trainCmp = compare(
    fullDays.filter((d) => d.workouts > 0),
    fullDays.filter((d) => d.workouts === 0),
  );
  if (trainCmp) {
    out.push({
      id: 'entreno_calorias',
      category: 'nutricion',
      title: trainCmp.a > trainCmp.b ? 'Comes más los días que entrenas' : 'Comes menos los días que entrenas',
      detail: `Los días con entreno promedias ${trainCmp.a} kcal y los días sin entreno ${trainCmp.b} kcal (${gap(trainCmp.a, trainCmp.b)} kcal de diferencia).`,
      samples: trainCmp.samples,
    });
  }

  // 3. Fin de semana frente a entre semana.
  const weekend = (d: FindingDay) => weekdayIndex(d.date) >= 5;
  const weekCmp = compare(
    fullDays.filter(weekend),
    fullDays.filter((d) => !weekend(d)),
  );
  if (weekCmp) {
    out.push({
      id: 'fin_de_semana',
      category: 'nutricion',
      title: weekCmp.a > weekCmp.b ? 'Los fines de semana comes más' : 'Los fines de semana comes menos',
      detail: `Sábado y domingo promedias ${weekCmp.a} kcal; de lunes a viernes, ${weekCmp.b} kcal (${gap(weekCmp.a, weekCmp.b)} kcal de diferencia).`,
      samples: weekCmp.samples,
    });
  }

  // 4. El día de la semana en que más se te olvida registrar (necesita al menos 4 semanas).
  // Se cuenta desde el primer registro: antes de usar la app no se «olvidó» nada.
  const sinceFirst = loggedDays.length ? days.filter((d) => d.date >= loggedDays[0].date) : [];
  if (sinceFirst.length >= MIN_SPAN_DAYS) {
    const rate = DAY_NAMES.map((_, w) => {
      const ds = sinceFirst.filter((d) => weekdayIndex(d.date) === w);
      return { w, n: ds.length, r: ds.length ? ds.filter(logged).length / ds.length : 1 };
    });
    const worst = rate.reduce((m, x) => (x.r < m.r ? x : m));
    const others = rate.filter((x) => x.w !== worst.w);
    const othersAvg = avg(others.map((x) => x.r));
    if (worst.n >= 4 && worst.r <= 0.5 && othersAvg - worst.r >= 0.2) {
      out.push({
        id: 'dia_olvidado',
        category: 'habitos',
        title: `Los ${plural(DAY_NAMES[worst.w])} registras menos`,
        detail: `Registraste el ${Math.round(worst.r * 100)} % de tus ${plural(DAY_NAMES[worst.w])}, frente al ${Math.round(othersAvg * 100)} % de los demás días.`,
        samples: worst.n,
      });
    }
  }

  // 5. Cena tardía (>= 21:30) vs. cena temprana (< 20:30) y su efecto en sueño / FC en reposo de esa noche.
  const lateNext: FindingDay[] = [];
  const earlyNext: FindingDay[] = [];
  for (let i = 1; i < days.length; i++) {
    const prev = days[i - 1];
    const curr = days[i];
    if (!logged(prev) || !isNum(prev.last_meal_hour) || addDays(prev.date, 1) !== curr.date) continue;
    if (prev.last_meal_hour >= 21.5) lateNext.push(curr);
    else if (prev.last_meal_hour < 20.5) earlyNext.push(curr);
  }
  const lateScores = lateNext.map((d) => d.sleep_score).filter(isNum);
  const earlyScores = earlyNext.map((d) => d.sleep_score).filter(isNum);
  const lateSleepH = lateNext.map((d) => d.sleep_h).filter(isNum);
  const earlySleepH = earlyNext.map((d) => d.sleep_h).filter(isNum);
  const lateRhr = lateNext.map((d) => d.resting_hr).filter(isNum);
  const earlyRhr = earlyNext.map((d) => d.resting_hr).filter(isNum);

  if (
    lateScores.length >= MIN_GROUP &&
    earlyScores.length >= MIN_GROUP &&
    Math.abs(avg(lateScores) - avg(earlyScores)) >= 6 &&
    isStatisticallyMeaningful(lateScores, earlyScores)
  ) {
    const a = Math.round(avg(lateScores));
    const b = Math.round(avg(earlyScores));
    const worse = a < b;
    out.push({
      id: 'cena_tardia_sueno',
      category: 'sueno',
      title: worse
        ? 'Cenar tarde se asocia con peor calidad de sueño'
        : 'Cenar tarde se asocia con mejor calidad de sueño',
      detail: `Cuando tu última comida es a las 21:30 o después, tu puntuación de sueño promedia ${a}/100 frente a ${b}/100 cuando cenas antes de las 20:30.`,
      samples: lateScores.length + earlyScores.length,
    });
  } else if (
    lateSleepH.length >= MIN_GROUP &&
    earlySleepH.length >= MIN_GROUP &&
    Math.abs(avg(lateSleepH) - avg(earlySleepH)) >= 0.5 &&
    isStatisticallyMeaningful(lateSleepH, earlySleepH)
  ) {
    const a = round1(avg(lateSleepH));
    const b = round1(avg(earlySleepH));
    const shorter = a < b;
    out.push({
      id: 'cena_tardia_sueno',
      category: 'sueno',
      title: shorter ? 'Cuando cenas tarde duermes menos' : 'Cuando cenas tarde duermes más',
      detail: `Tras cenar a las 21:30 o después duermes en promedio ${a} h; cuando cenas antes de las 20:30, ${b} h.`,
      samples: lateSleepH.length + earlySleepH.length,
    });
  } else if (
    lateRhr.length >= MIN_GROUP &&
    earlyRhr.length >= MIN_GROUP &&
    Math.abs(avg(lateRhr) - avg(earlyRhr)) >= 3 &&
    isStatisticallyMeaningful(lateRhr, earlyRhr)
  ) {
    const a = Math.round(avg(lateRhr));
    const b = Math.round(avg(earlyRhr));
    const higher = a > b;
    out.push({
      id: 'cena_tardia_sueno',
      category: 'sueno',
      title: higher
        ? 'Cenar tarde coincide con un pulso en reposo más alto'
        : 'Cenar tarde coincide con un pulso en reposo más bajo',
      detail: `Tras cenar a las 21:30 o después tu FC en reposo amanece en ${a} lpm; cuando cenas antes de las 20:30, en ${b} lpm.`,
      samples: lateRhr.length + earlyRhr.length,
    });
  }

  // 6. Sueño / VFC vs. esfuerzo en alberca (SWOLF o RPE).
  const swimDays = days.filter((d) => d.has_swim || isNum(d.swim_swolf));
  const checkSwimSplit = (
    low: FindingDay[],
    normal: FindingDay[],
    labelLow: string,
    labelNormal: string,
    titlePrefix: string,
  ): boolean => {
    const lowSwolf = low.map((d) => d.swim_swolf).filter(isNum);
    const normSwolf = normal.map((d) => d.swim_swolf).filter(isNum);
    if (
      lowSwolf.length >= MIN_GROUP &&
      normSwolf.length >= MIN_GROUP &&
      Math.abs(avg(lowSwolf) - avg(normSwolf)) >= 2 &&
      isStatisticallyMeaningful(lowSwolf, normSwolf)
    ) {
      const a = round1(avg(lowSwolf));
      const b = round1(avg(normSwolf));
      out.push({
        id: 'sueno_vfc_alberca',
        category: 'entreno',
        title: a > b ? `${titlePrefix} tu brazada es menos eficiente` : `${titlePrefix} tu SWOLF mejora`,
        detail: `En alberca ${labelLow} tu SWOLF promedia ${a}, frente a ${b} ${labelNormal}.`,
        samples: lowSwolf.length + normSwolf.length,
      });
      return true;
    }
    const lowRpe = low.map((d) => d.workout_rpe).filter(isNum);
    const normRpe = normal.map((d) => d.workout_rpe).filter(isNum);
    if (
      lowRpe.length >= MIN_GROUP &&
      normRpe.length >= MIN_GROUP &&
      Math.abs(avg(lowRpe) - avg(normRpe)) >= 1 &&
      isStatisticallyMeaningful(lowRpe, normRpe)
    ) {
      const a = round1(avg(lowRpe));
      const b = round1(avg(normRpe));
      out.push({
        id: 'sueno_vfc_alberca',
        category: 'entreno',
        title:
          a > b ? `${titlePrefix} el nado se siente más pesado` : `${titlePrefix} percibes menos esfuerzo en alberca`,
        detail: `En alberca ${labelLow} reportas RPE promedio de ${a}, frente a ${b} ${labelNormal}.`,
        samples: lowRpe.length + normRpe.length,
      });
      return true;
    }
    return false;
  };

  let swimPatternFound = false;
  if (swimDays.length >= MIN_GROUP * 2) {
    const shortSwim = swimDays.filter((d) => isNum(d.sleep_h) && d.sleep_h < SHORT_SLEEP_H);
    const goodSwim = swimDays.filter((d) => isNum(d.sleep_h) && d.sleep_h >= 7);
    swimPatternFound = checkSwimSplit(
      shortSwim,
      goodSwim,
      `tras dormir menos de ${SHORT_SLEEP_H} h`,
      'cuando duermes 7 h o más',
      'Cuando duermes poco',
    );
  }
  if (!swimPatternFound && swimDays.length >= MIN_GROUP * 2) {
    const hrvRange = personalRange(days.map((d) => d.hrv_ms));
    if (hrvRange) {
      const lowHrv = swimDays.filter((d) => isNum(d.hrv_ms) && d.hrv_ms < hrvRange.low);
      const normHrv = swimDays.filter((d) => isNum(d.hrv_ms) && d.hrv_ms >= hrvRange.low);
      checkSwimSplit(
        lowHrv,
        normHrv,
        'con VFC por debajo de tu rango habitual',
        'cuando tu VFC está estable',
        'Con VFC baja',
      );
    }
  }

  // 7. Carbohidratos vs. rendimiento percibido (RPE o distancia) en días de entreno.
  const carbWorkoutDays = fullDays.filter((d) => d.workouts > 0 && isNum(d.carbs_g) && d.carbs_g > 0);
  const carbRpeDays = carbWorkoutDays.filter((d) => isNum(d.workout_rpe));
  const carbDistDays = carbWorkoutDays.filter((d) => isNum(d.workout_distance_m) && d.workout_distance_m > 0);
  let carbPatternFound = false;
  const carbRpeSplit = medianSplit(carbRpeDays, (d) => d.carbs_g!, 40);
  if (carbRpeSplit) {
    const highVals = carbRpeSplit.high.map((d) => d.workout_rpe!);
    const lowVals = carbRpeSplit.low.map((d) => d.workout_rpe!);
    const highRpe = round1(avg(highVals));
    const lowRpe = round1(avg(lowVals));
    if (Math.abs(highRpe - lowRpe) >= 1 && isStatisticallyMeaningful(highVals, lowVals)) {
      carbPatternFound = true;
      out.push({
        id: 'carbs_rendimiento',
        category: 'entreno',
        title:
          highRpe < lowRpe
            ? 'Con más carbohidratos el entreno se siente más ligero'
            : 'Los días de entreno más duro comes más carbohidratos',
        detail: `En días de entreno con más carbohidratos (~${Math.round(carbRpeSplit.highAvg)} g) tu RPE promedia ${highRpe}, frente a ${lowRpe} con menos carbohidratos (~${Math.round(carbRpeSplit.lowAvg)} g).`,
        samples: carbRpeSplit.low.length + carbRpeSplit.high.length,
      });
    }
  }
  if (!carbPatternFound) {
    const carbDistSplit = medianSplit(carbDistDays, (d) => d.carbs_g!, 40);
    if (carbDistSplit) {
      const highVals = carbDistSplit.high.map((d) => d.workout_distance_m!);
      const lowVals = carbDistSplit.low.map((d) => d.workout_distance_m!);
      const highDist = Math.round(avg(highVals));
      const lowDist = Math.round(avg(lowVals));
      const diff = Math.abs(highDist - lowDist);
      if (diff >= 250 && diff / Math.max(highDist, lowDist) >= 0.1 && isStatisticallyMeaningful(highVals, lowVals)) {
        out.push({
          id: 'carbs_rendimiento',
          category: 'entreno',
          title:
            highDist > lowDist
              ? 'Con más carbohidratos cubres más distancia'
              : 'Con menos carbohidratos cubres más distancia',
          detail: `En días de entreno con ~${Math.round(carbDistSplit.highAvg)} g de carbohidratos promedias ${highDist} m, frente a ${lowDist} m con ~${Math.round(carbDistSplit.lowAvg)} g.`,
          samples: carbDistSplit.low.length + carbDistSplit.high.length,
        });
      }
    }
  }

  // 8. Alerta suave de micronutrientes en los últimos 7 días registrados (incluye sodio).
  const recentLogged = loggedDays.slice(-7);
  if (recentLogged.length >= 5) {
    const firstRecent = recentLogged[0].date;
    const lastRecent = recentLogged[recentLogged.length - 1].date;
    const hasRecentSwim = days.some(
      (d) =>
        d.date >= firstRecent &&
        d.date <= lastRecent &&
        (d.has_swim || isNum(d.swim_swolf) || (isNum(d.workout_distance_m) && d.workout_distance_m > 0)),
    );
    const lowMicro = (pick: (d: FindingDay) => number | null | undefined, threshold: number): number | null => {
      // A un día a medio registrar siempre le faltan nutrientes.
      const vals = recentLogged
        .filter((d) => d.complete !== false)
        .map(pick)
        .filter(isNum);
      if (vals.length < 5) return null;
      const m = avg(vals);
      return m < threshold ? m : null;
    };
    const highMicro = (pick: (d: FindingDay) => number | null | undefined, threshold: number): number | null => {
      const vals = recentLogged.map(pick).filter(isNum);
      if (vals.length < 5) return null;
      const m = avg(vals);
      return m > threshold ? m : null;
    };
    const lowParts: string[] = [];
    const tips: string[] = [];
    const fiberAvg = lowMicro((d) => d.fiber_g, 18);
    if (fiberAvg != null) {
      lowParts.push(`fibra (${round1(fiberAvg)} g/día)`);
      tips.push('avena, frijoles, frutas o verduras');
    }
    const ironAvg = lowMicro((d) => d.iron_mg, 8);
    if (ironAvg != null) {
      lowParts.push(`hierro (${round1(ironAvg)} mg/día)`);
      tips.push('lentejas, espinaca o carne magra');
    }
    if (hasRecentSwim) {
      const potAvg = lowMicro((d) => d.potassium_mg, 2000);
      if (potAvg != null) {
        lowParts.push(`potasio (${Math.round(potAvg)} mg/día)`);
        tips.push('plátano, aguacate o papa');
      }
      const magAvg = lowMicro((d) => d.magnesium_mg, 220);
      if (magAvg != null) {
        lowParts.push(`magnesio (${Math.round(magAvg)} mg/día)`);
        tips.push('semillas, almendras o leguminosas');
      }
      // Un mínimo no demuestra que el sodio sea bajo: solo cuentan los días completos.
      const lowSodiumAvg = lowMicro((d) => (d.sodium_incomplete ? null : d.sodium_mg), 1200);
      if (lowSodiumAvg != null) {
        lowParts.push(`sodio (${Math.round(lowSodiumAvg)} mg/día)`);
        tips.push('una pizca de sal o electrolitos tras nadar');
      }
    }
    if (lowParts.length > 0) {
      out.push({
        id: 'micronutrientes_bajos',
        category: 'micronutrientes',
        title:
          lowParts.length === 1
            ? 'Un micronutriente estuvo un poco bajo esta semana'
            : 'Algunos micronutrientes estuvieron bajos esta semana',
        detail: `En tus últimos ${recentLogged.length} días registrados promediaste poco de ${lowParts.join(', ')}. Puedes sumarlos de forma sencilla con ${tips.slice(0, 2).join(' y ')}.`,
        samples: recentLogged.length,
      });
    }
    const highSodiumAvg = highMicro((d) => d.sodium_mg, 2300);
    if (highSodiumAvg != null) {
      const atLeast = recentLogged.some((d) => isNum(d.sodium_mg) && d.sodium_incomplete) ? 'al menos ' : '';
      out.push({
        id: 'sodio_alto',
        category: 'micronutrientes',
        title: 'Tu consumo de sodio estuvo alto esta semana',
        detail: `En tus últimos ${recentLogged.length} días registrados promediaste ${atLeast}${Math.round(highSodiumAvg)} mg/día de sodio (referencia orientativa: ≤2300 mg). Puedes moderarlo reduciendo ultraprocesados, embutidos o salsas muy saladas.`,
        samples: recentLogged.length,
      });
    }
  }

  // 9. Timing de carbohidratos pre-entreno (eaten_at < workout.started_at) vs. SWOLF / RPE.
  const preCarbDays = loggedDays.filter((d) => d.workouts > 0 && isNum(d.pre_workout_carbs_g));
  const preCarbSwolfSplit = medianSplit(
    preCarbDays.filter((d) => isNum(d.swim_swolf)),
    (d) => d.pre_workout_carbs_g!,
    20,
  );
  let preCarbFound = false;
  if (preCarbSwolfSplit) {
    const highVals = preCarbSwolfSplit.high.map((d) => d.swim_swolf!);
    const lowVals = preCarbSwolfSplit.low.map((d) => d.swim_swolf!);
    const highSwolf = round1(avg(highVals));
    const lowSwolf = round1(avg(lowVals));
    if (Math.abs(highSwolf - lowSwolf) >= 1.5 && isStatisticallyMeaningful(highVals, lowVals)) {
      preCarbFound = true;
      out.push({
        id: 'carbs_pre_entreno',
        category: 'entreno',
        title:
          highSwolf < lowSwolf
            ? 'Más carbohidratos antes de nadar coinciden con mejor SWOLF'
            : 'Menos carbohidratos antes de nadar coinciden con mejor SWOLF',
        detail: `Cuando comes más carbohidratos antes de entrenar (~${Math.round(preCarbSwolfSplit.highAvg)} g) tu SWOLF promedia ${highSwolf}, frente a ${lowSwolf} con menos (~${Math.round(preCarbSwolfSplit.lowAvg)} g).`,
        samples: preCarbSwolfSplit.low.length + preCarbSwolfSplit.high.length,
      });
    }
  }
  if (!preCarbFound) {
    const preCarbRpeSplit = medianSplit(
      preCarbDays.filter((d) => isNum(d.workout_rpe)),
      (d) => d.pre_workout_carbs_g!,
      20,
    );
    if (preCarbRpeSplit) {
      const highVals = preCarbRpeSplit.high.map((d) => d.workout_rpe!);
      const lowVals = preCarbRpeSplit.low.map((d) => d.workout_rpe!);
      const highRpe = round1(avg(highVals));
      const lowRpe = round1(avg(lowVals));
      if (Math.abs(highRpe - lowRpe) >= 0.8 && isStatisticallyMeaningful(highVals, lowVals)) {
        out.push({
          id: 'carbs_pre_entreno',
          category: 'entreno',
          title:
            highRpe < lowRpe
              ? 'Más carbohidratos antes de entrenar coinciden con menos esfuerzo'
              : 'Más carbohidratos antes de entrenar coinciden con más esfuerzo',
          detail: `Con ~${Math.round(preCarbRpeSplit.highAvg)} g de carbohidratos antes del entreno tu RPE promedia ${highRpe}, frente a ${lowRpe} con ~${Math.round(preCarbRpeSplit.lowAvg)} g.`,
          samples: preCarbRpeSplit.low.length + preCarbRpeSplit.high.length,
        });
      }
    }
  }

  // 10. Hidratación (water_ml) vs. SWOLF o FC en reposo.
  const waterDays = days.filter((d) => isNum(d.water_ml) && d.water_ml > 0);
  const waterSwolfSplit = medianSplit(
    waterDays.filter((d) => isNum(d.swim_swolf)),
    (d) => d.water_ml!,
    400,
  );
  let waterFound = false;
  if (waterSwolfSplit) {
    const highVals = waterSwolfSplit.high.map((d) => d.swim_swolf!);
    const lowVals = waterSwolfSplit.low.map((d) => d.swim_swolf!);
    const highSwolf = round1(avg(highVals));
    const lowSwolf = round1(avg(lowVals));
    if (Math.abs(highSwolf - lowSwolf) >= 1.5 && isStatisticallyMeaningful(highVals, lowVals)) {
      waterFound = true;
      out.push({
        id: 'hidratacion_rendimiento',
        category: 'habitos',
        title:
          highSwolf < lowSwolf
            ? 'Los días que tomas más agua coinciden con mejor SWOLF'
            : 'Tu SWOLF cambia según tu hidratación diaria',
        detail: `En días con mejor hidratación (~${Math.round(waterSwolfSplit.highAvg)} ml) tu SWOLF promedia ${highSwolf}, frente a ${lowSwolf} en días con menos agua (~${Math.round(waterSwolfSplit.lowAvg)} ml).`,
        samples: waterSwolfSplit.low.length + waterSwolfSplit.high.length,
      });
    }
  }
  if (!waterFound) {
    const waterRhrSplit = medianSplit(
      waterDays.filter((d) => isNum(d.resting_hr)),
      (d) => d.water_ml!,
      400,
    );
    if (waterRhrSplit) {
      const highVals = waterRhrSplit.high.map((d) => d.resting_hr!);
      const lowVals = waterRhrSplit.low.map((d) => d.resting_hr!);
      const highRhr = Math.round(avg(highVals));
      const lowRhr = Math.round(avg(lowVals));
      if (Math.abs(highRhr - lowRhr) >= 2.5 && isStatisticallyMeaningful(highVals, lowVals)) {
        out.push({
          id: 'hidratacion_rendimiento',
          category: 'habitos',
          title:
            highRhr < lowRhr
              ? 'Beber más agua se asocia con pulso en reposo más bajo'
              : 'Tu pulso en reposo varía con tu hidratación',
          detail: `En días con ~${Math.round(waterRhrSplit.highAvg)} ml de agua tu FC en reposo promedia ${highRhr} lpm, frente a ${lowRhr} lpm con ~${Math.round(waterRhrSplit.lowAvg)} ml.`,
          samples: waterRhrSplit.low.length + waterRhrSplit.high.length,
        });
      }
    }
  }

  // 11. Sueño profundo + REM (de la noche previa, registrada en `date`) vs. rendimiento del entreno de ese día.
  const restorativeMin = (d: FindingDay) => (d.deep_min ?? 0) + (d.rem_min ?? 0);
  const stageWorkoutDays = days.filter(
    (d) => d.workouts > 0 && (isNum(d.deep_min) || isNum(d.rem_min)) && restorativeMin(d) > 0,
  );
  let stageFound = false;
  const stageSwolfSplit = medianSplit(
    stageWorkoutDays.filter((d) => isNum(d.swim_swolf)),
    restorativeMin,
    25,
  );
  if (stageSwolfSplit) {
    const highVals = stageSwolfSplit.high.map((d) => d.swim_swolf!);
    const lowVals = stageSwolfSplit.low.map((d) => d.swim_swolf!);
    const highSwolf = round1(avg(highVals));
    const lowSwolf = round1(avg(lowVals));
    if (Math.abs(highSwolf - lowSwolf) >= 1.5 && isStatisticallyMeaningful(highVals, lowVals)) {
      stageFound = true;
      out.push({
        id: 'sueno_profundo_rem_entreno',
        category: 'sueno',
        title:
          highSwolf < lowSwolf
            ? 'Más sueño profundo y REM coincide con mejor SWOLF al día siguiente'
            : 'Tu SWOLF varía según tu sueño profundo y REM',
        detail: `Tras noches con más sueño profundo + REM (~${Math.round(stageSwolfSplit.highAvg)} min) tu SWOLF promedia ${highSwolf}, frente a ${lowSwolf} tras noches con menos (~${Math.round(stageSwolfSplit.lowAvg)} min).`,
        samples: stageSwolfSplit.low.length + stageSwolfSplit.high.length,
      });
    }
  }
  if (!stageFound) {
    const stageRpeSplit = medianSplit(
      stageWorkoutDays.filter((d) => isNum(d.workout_rpe)),
      restorativeMin,
      25,
    );
    if (stageRpeSplit) {
      const highVals = stageRpeSplit.high.map((d) => d.workout_rpe!);
      const lowVals = stageRpeSplit.low.map((d) => d.workout_rpe!);
      const highRpe = round1(avg(highVals));
      const lowRpe = round1(avg(lowVals));
      if (Math.abs(highRpe - lowRpe) >= 0.8 && isStatisticallyMeaningful(highVals, lowVals)) {
        stageFound = true;
        out.push({
          id: 'sueno_profundo_rem_entreno',
          category: 'sueno',
          title:
            highRpe < lowRpe
              ? 'Más sueño profundo y REM coincide con un entreno más ligero al día siguiente'
              : 'Tu esfuerzo percibido cambia según tu sueño profundo y REM',
          detail: `Tras noches con ~${Math.round(stageRpeSplit.highAvg)} min de sueño profundo + REM tu RPE promedia ${highRpe}, frente a ${lowRpe} con ~${Math.round(stageRpeSplit.lowAvg)} min.`,
          samples: stageRpeSplit.low.length + stageRpeSplit.high.length,
        });
      }
    }
  }
  if (!stageFound) {
    const stageDistSplit = medianSplit(
      stageWorkoutDays.filter((d) => isNum(d.workout_distance_m) && d.workout_distance_m > 0),
      restorativeMin,
      25,
    );
    if (stageDistSplit) {
      const highVals = stageDistSplit.high.map((d) => d.workout_distance_m!);
      const lowVals = stageDistSplit.low.map((d) => d.workout_distance_m!);
      const highDist = Math.round(avg(highVals));
      const lowDist = Math.round(avg(lowVals));
      const diff = Math.abs(highDist - lowDist);
      if (diff >= 250 && diff / Math.max(highDist, lowDist) >= 0.1 && isStatisticallyMeaningful(highVals, lowVals)) {
        out.push({
          id: 'sueno_profundo_rem_entreno',
          category: 'sueno',
          title:
            highDist > lowDist
              ? 'Con más sueño profundo y REM cubres más distancia'
              : 'Tu volumen de entreno cambia según tu sueño profundo y REM',
          detail: `Tras noches con ~${Math.round(stageDistSplit.highAvg)} min de sueño profundo + REM promedias ${highDist} m, frente a ${lowDist} m con ~${Math.round(stageDistSplit.lowAvg)} min.`,
          samples: stageDistSplit.low.length + stageDistSplit.high.length,
        });
      }
    }
  }

  // 12. Recomposición corporal real: baja cintura + peso EMA estable + proteína consistente.
  const waistDays = days.filter((d) => isNum(d.waist_cm));
  const weightPoints = days.filter((d) => isNum(d.weight_kg)).map((d) => ({ date: d.date, kg: d.weight_kg! }));
  if (waistDays.length >= 2 && weightPoints.length >= 2) {
    const firstWaist = waistDays[0];
    const lastWaist = waistDays[waistDays.length - 1];
    const spanDays = Math.round((Date.parse(lastWaist.date) - Date.parse(firstWaist.date)) / 86_400_000);
    if (spanDays >= 14) {
      const splitCount = Math.max(1, Math.min(3, Math.floor(waistDays.length / 2)));
      const startWaistAvg = avg(waistDays.slice(0, splitCount).map((d) => d.waist_cm!));
      const endWaistAvg = avg(waistDays.slice(-splitCount).map((d) => d.waist_cm!));
      const waistDelta = round1(endWaistAvg - startWaistAvg);

      const trend = trendSeries(weightPoints, lastWaist.date);
      const startEma = trend.get(firstWaist.date) ?? trend.get(weightPoints[0].date);
      const endEma = trend.get(lastWaist.date) ?? trend.get(weightPoints[weightPoints.length - 1].date);

      const spanMeals = loggedDays.filter((d) => d.date >= firstWaist.date && d.date <= lastWaist.date);
      if (startEma != null && endEma != null && spanMeals.length >= MIN_GROUP) {
        const weightEmaDelta = round1(endEma - startEma);
        const avgProtein = avg(spanMeals.map((d) => d.protein_g));
        const minProtein = Math.min(120, Math.max(85, Math.round(endEma * 1.4)));
        if (waistDelta <= -1.0 && Math.abs(weightEmaDelta) <= 1.0 && avgProtein >= minProtein) {
          const sign = weightEmaDelta > 0 ? '+' : '';
          out.push({
            id: 'recomposicion_corporal',
            category: 'nutricion',
            title: 'Señales de recomposición corporal',
            detail: `Tu cintura bajó ${round1(Math.abs(waistDelta))} cm mientras tu peso tendencia se mantuvo estable (${sign}${weightEmaDelta} kg) con un promedio de ${Math.round(avgProtein)} g/día de proteína.`,
            samples: waistDays.length,
          });
        }
      }
    }
  }

  return out;
}
