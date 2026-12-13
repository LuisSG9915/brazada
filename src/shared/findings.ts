import { addDays } from './dates';
import { personalRange } from './sleep';
import { weekdayIndex } from './training-profile';

/** Un día con lo que se registró: la entrada común de todos los hallazgos. */
export type FindingDay = {
  date: string;
  kcal: number;
  protein_g: number;
  meals: number;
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
};

export type FindingCategory = 'nutricion' | 'sueno' | 'entreno' | 'micronutrientes' | 'habitos';

export type Finding = {
  id: string;
  title: string;
  detail: string;
  samples: number;
  category?: FindingCategory;
};

/** Mínimo de días por grupo para comparar; con menos, no se afirma nada. */
export const MIN_GROUP = 5;
/** Diferencia mínima para considerar que hay un patrón: 150 kcal y 8 %. */
export const MIN_KCAL_DIFF = 150;
export const MIN_KCAL_PCT = 0.08;
export const SHORT_SLEEP_H = 6.5;
export const GOOD_SLEEP_H = 7.5;
const MIN_SPAN_DAYS = 28;
const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round1 = (n: number) => Math.round(n * 10) / 10;
const isNum = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
const logged = (d: FindingDay) => d.meals > 0;
const significant = (a: number, b: number) => Math.abs(a - b) >= MIN_KCAL_DIFF && Math.abs(a - b) / Math.max(a, b) >= MIN_KCAL_PCT;
const kcalOf = (ds: FindingDay[]) => Math.round(avg(ds.map((d) => d.kcal)));
const gap = (a: number, b: number) => Math.round(Math.abs(a - b) / 10) * 10;

/** Compara dos grupos de días; devuelve las medias solo si ambos tienen muestra y la diferencia es real. */
function compare(a: FindingDay[], b: FindingDay[]): { a: number; b: number; samples: number } | null {
  if (a.length < MIN_GROUP || b.length < MIN_GROUP) return null;
  const ka = kcalOf(a), kb = kcalOf(b);
  return significant(ka, kb) ? { a: ka, b: kb, samples: a.length + b.length } : null;
}

/**
 * Patrones en los datos de la propia persona. Son asociaciones, no causas, y solo se muestran
 * con muestra suficiente; el orden de `days` es ascendente y sin huecos.
 */
export function findPatterns(days: FindingDay[]): Finding[] {
  const out: Finding[] = [];
  const loggedDays = days.filter(logged);

  // 1. Cómo come tras dormir poco frente a dormir bien (sueño de la noche que termina en `date` vs. calorías de ese mismo día).
  const withSleep = (pred: (h: number) => boolean) =>
    loggedDays.filter((d) => d.sleep_h != null && pred(d.sleep_h));
  const sleepCmp = compare(withSleep((h) => h < SHORT_SLEEP_H), withSleep((h) => h >= GOOD_SLEEP_H));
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
  const trainCmp = compare(loggedDays.filter((d) => d.workouts > 0), loggedDays.filter((d) => d.workouts === 0));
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
  const weekCmp = compare(loggedDays.filter(weekend), loggedDays.filter((d) => !weekend(d)));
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
  if (days.length >= MIN_SPAN_DAYS) {
    const rate = DAY_NAMES.map((_, w) => {
      const ds = days.filter((d) => weekdayIndex(d.date) === w);
      return { w, n: ds.length, r: ds.length ? ds.filter(logged).length / ds.length : 1 };
    });
    const worst = rate.reduce((m, x) => (x.r < m.r ? x : m));
    const others = rate.filter((x) => x.w !== worst.w);
    const othersAvg = avg(others.map((x) => x.r));
    if (worst.n >= 4 && worst.r <= 0.5 && othersAvg - worst.r >= 0.2) {
      out.push({
        id: 'dia_olvidado',
        category: 'habitos',
        title: `Los ${DAY_NAMES[worst.w]} se te olvida registrar`,
        detail: `Registraste el ${Math.round(worst.r * 100)} % de tus ${DAY_NAMES[worst.w]}, frente al ${Math.round(othersAvg * 100)} % de los demás días.`,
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

  if (lateScores.length >= MIN_GROUP && earlyScores.length >= MIN_GROUP && Math.abs(avg(lateScores) - avg(earlyScores)) >= 6) {
    const a = Math.round(avg(lateScores));
    const b = Math.round(avg(earlyScores));
    const worse = a < b;
    out.push({
      id: 'cena_tardia_sueno',
      category: 'sueno',
      title: worse ? 'Cenar tarde se asocia con peor calidad de sueño' : 'Cenar tarde se asocia con mejor calidad de sueño',
      detail: `Cuando tu última comida es a las 21:30 o después, tu puntuación de sueño promedia ${a}/100 frente a ${b}/100 cuando cenas antes de las 20:30.`,
      samples: lateScores.length + earlyScores.length,
    });
  } else if (lateSleepH.length >= MIN_GROUP && earlySleepH.length >= MIN_GROUP && Math.abs(avg(lateSleepH) - avg(earlySleepH)) >= 0.5) {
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
  } else if (lateRhr.length >= MIN_GROUP && earlyRhr.length >= MIN_GROUP && Math.abs(avg(lateRhr) - avg(earlyRhr)) >= 3) {
    const a = Math.round(avg(lateRhr));
    const b = Math.round(avg(earlyRhr));
    const higher = a > b;
    out.push({
      id: 'cena_tardia_sueno',
      category: 'sueno',
      title: higher ? 'Cenar tarde sube tu pulso en reposo' : 'Cenar tarde baja tu pulso en reposo',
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
    if (lowSwolf.length >= MIN_GROUP && normSwolf.length >= MIN_GROUP && Math.abs(avg(lowSwolf) - avg(normSwolf)) >= 2) {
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
    if (lowRpe.length >= MIN_GROUP && normRpe.length >= MIN_GROUP && Math.abs(avg(lowRpe) - avg(normRpe)) >= 1) {
      const a = round1(avg(lowRpe));
      const b = round1(avg(normRpe));
      out.push({
        id: 'sueno_vfc_alberca',
        category: 'entreno',
        title: a > b ? `${titlePrefix} el nado se siente más pesado` : `${titlePrefix} percibes menos esfuerzo en alberca`,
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
  const carbWorkoutDays = loggedDays.filter((d) => d.workouts > 0 && isNum(d.carbs_g) && d.carbs_g > 0);
  const splitByCarbs = (list: FindingDay[]) => {
    const sorted = [...list].sort((a, b) => (a.carbs_g ?? 0) - (b.carbs_g ?? 0));
    const half = Math.floor(sorted.length / 2);
    const low = sorted.slice(0, half);
    const high = sorted.slice(sorted.length - half);
    const lowC = Math.round(avg(low.map((d) => d.carbs_g!)));
    const highC = Math.round(avg(high.map((d) => d.carbs_g!)));
    return highC - lowC >= 40 ? { low, high, lowC, highC } : null;
  };
  const carbRpeDays = carbWorkoutDays.filter((d) => isNum(d.workout_rpe));
  const carbDistDays = carbWorkoutDays.filter((d) => isNum(d.workout_distance_m) && d.workout_distance_m > 0);
  let carbPatternFound = false;
  if (carbRpeDays.length >= MIN_GROUP * 2) {
    const split = splitByCarbs(carbRpeDays);
    if (split) {
      const highRpe = round1(avg(split.high.map((d) => d.workout_rpe!)));
      const lowRpe = round1(avg(split.low.map((d) => d.workout_rpe!)));
      if (Math.abs(highRpe - lowRpe) >= 1) {
        carbPatternFound = true;
        out.push({
          id: 'carbs_rendimiento',
          category: 'entreno',
          title: highRpe < lowRpe ? 'Con más carbohidratos el entreno se siente más ligero' : 'Los días de entreno más duro comes más carbohidratos',
          detail: `En días de entreno con más carbohidratos (~${split.highC} g) tu RPE promedia ${highRpe}, frente a ${lowRpe} con menos carbohidratos (~${split.lowC} g).`,
          samples: split.low.length + split.high.length,
        });
      }
    }
  }
  if (!carbPatternFound && carbDistDays.length >= MIN_GROUP * 2) {
    const split = splitByCarbs(carbDistDays);
    if (split) {
      const highDist = Math.round(avg(split.high.map((d) => d.workout_distance_m!)));
      const lowDist = Math.round(avg(split.low.map((d) => d.workout_distance_m!)));
      const diff = Math.abs(highDist - lowDist);
      if (diff >= 250 && diff / Math.max(highDist, lowDist) >= 0.1) {
        out.push({
          id: 'carbs_rendimiento',
          category: 'entreno',
          title: highDist > lowDist ? 'Con más carbohidratos cubres más distancia' : 'Con menos carbohidratos cubres más distancia',
          detail: `En días de entreno con ~${split.highC} g de carbohidratos promedias ${highDist} m, frente a ${lowDist} m con ~${split.lowC} g.`,
          samples: split.low.length + split.high.length,
        });
      }
    }
  }

  // 8. Alerta suave de micronutrientes en los últimos 7 días registrados.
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
      const vals = recentLogged.map(pick).filter(isNum);
      if (vals.length < 5) return null;
      const m = avg(vals);
      return m < threshold ? m : null;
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
    }
    if (lowParts.length > 0) {
      out.push({
        id: 'micronutrientes_bajos',
        category: 'micronutrientes',
        title: lowParts.length === 1 ? 'Un micronutriente estuvo un poco bajo esta semana' : 'Algunos micronutrientes estuvieron bajos esta semana',
        detail: `En tus últimos ${recentLogged.length} días registrados promediaste poco de ${lowParts.join(', ')}. Puedes sumarlos de forma sencilla con ${tips.slice(0, 2).join(' y ')}.`,
        samples: recentLogged.length,
      });
    }
  }

  return out;
}
