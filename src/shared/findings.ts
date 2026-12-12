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
};

export type Finding = { id: string; title: string; detail: string; samples: number };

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

  // 1. Cómo come tras dormir poco frente a dormir bien (comida del día siguiente a la noche).
  const byDate = new Map(days.map((d) => [d.date, d]));
  const after = (pred: (h: number) => boolean) => days
    .filter((d) => d.sleep_h != null && pred(d.sleep_h))
    .map((d) => byDate.get(nextDay(d.date)))
    .filter((n): n is FindingDay => !!n && logged(n));
  const sleepCmp = compare(after((h) => h < SHORT_SLEEP_H), after((h) => h >= GOOD_SLEEP_H));
  if (sleepCmp) {
    out.push({
      id: 'sueno_calorias',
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
        title: `Los ${DAY_NAMES[worst.w]} se te olvida registrar`,
        detail: `Registraste el ${Math.round(worst.r * 100)} % de tus ${DAY_NAMES[worst.w]}, frente al ${Math.round(othersAvg * 100)} % de los demás días.`,
        samples: worst.n,
      });
    }
  }
  return out;
}

function nextDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
