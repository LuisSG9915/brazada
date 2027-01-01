import { addDays } from './dates';
import { finishedDays, type Progress, type ProgressDay } from './progress';
import { trendSeries } from './tdee';

/** Un día cuenta como "proteína lograda" si llegó a esta fracción de la meta. */
export const PROTEIN_HIT = 0.9;
/** A partir de esta distancia relativa entre el promedio y la meta de calorías, la revisión no felicita. */
const KCAL_FAR = 0.2;

export type WeeklyReviewExtras = {
  avg_sleep_h?: number | null;
  swim_m?: number | null;
  /** Cambio de cintura (cm) respecto a la medición previa a la semana; negativo = bajó. */
  waist_delta_cm?: number | null;
  /** Fecha local de hoy: ese día va incompleto y no entra en los promedios. */
  today?: string;
  /** Modo suave: la revisión no menciona cambios de peso. */
  gentle?: boolean;
};

export type WeekReview = {
  start: string;
  end: string;
  /** Ni comidas, ni entrenos, ni sueño. */
  empty: boolean;
  /** 0: la persona no registra comida, y la revisión no la menciona. */
  loggedDays: number;
  avgKcal: number | null;
  avgProtein: number | null;
  proteinDaysHit: number | null;
  workouts: number;
  workoutDays: number;
  weightDeltaKg: number | null;
  weight_ema_kg: number | null;
  weight_delta_kg: number | null;
  waist_delta_cm: number | null;
  recomposition_signal: boolean;
  avg_sleep_h: number | null;
  swim_m: number | null;
  targets: Progress['targets'];
  prev: { loggedDays: number; workouts: number } | null;
  highlights: string[];
  tip: string;
  next_week_action: string;
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Revisión de los 7 días que terminan en `p.end` frente a los 7 anteriores. Determinista: sin IA. */
export function weekReview(p: Progress, extras?: WeeklyReviewExtras): WeekReview {
  const days: ProgressDay[] = p.days.slice(-7);
  const prevDays: ProgressDay[] = p.days.slice(-14, -7);
  const logged = days.filter((d) => d.meals > 0);
  const start = days[0]?.date ?? p.end;
  const loggedDays = logged.length;
  const workouts = sum(days.map((d) => d.workouts));
  const workoutDays = days.filter((d) => d.workouts > 0).length;
  const averaged = finishedDays(logged, (d) => d.date === extras?.today);
  const avgKcal = loggedDays ? Math.round(sum(averaged.map((d) => d.kcal)) / averaged.length) : null;
  const avgProtein = loggedDays ? round1(sum(averaged.map((d) => d.protein_g)) / averaged.length) : null;
  const proteinDaysHit =
    p.targets && loggedDays ? logged.filter((d) => d.protein_g >= PROTEIN_HIT * p.targets!.protein_g).length : null;

  const lastWeight = [...p.weights].reverse().find((w) => w.date <= p.end);
  const baseWeight = [...p.weights].reverse().find((w) => w.date < start);
  const weightDeltaKg =
    lastWeight && baseWeight && lastWeight.date >= start ? round1(lastWeight.kg - baseWeight.kg) : null;

  const trend = trendSeries(p.weights, p.end);
  const emaEnd = trend.get(p.end);
  const emaPrev = trend.get(addDays(start, -1));
  const weight_ema_kg = emaEnd != null ? round1(emaEnd) : null;
  const weight_delta_kg =
    lastWeight && lastWeight.date >= start && emaEnd != null && emaPrev != null
      ? round1(emaEnd - emaPrev)
      : weightDeltaKg;

  const avg_sleep_h =
    extras?.avg_sleep_h != null && Number.isFinite(extras.avg_sleep_h) ? round1(extras.avg_sleep_h) : null;
  const swim_m =
    extras?.swim_m != null && Number.isFinite(extras.swim_m) ? Math.max(0, Math.round(extras.swim_m)) : null;
  const waist_delta_cm =
    extras?.waist_delta_cm != null && Number.isFinite(extras.waist_delta_cm) ? round1(extras.waist_delta_cm) : null;
  const goodProtein = proteinDaysHit != null ? proteinDaysHit >= 4 : avgProtein != null && avgProtein >= 100;
  // Modo suave: sin mensajes sobre cuerpo ni medidas.
  const recomposition_signal = Boolean(
    !extras?.gentle &&
    waist_delta_cm != null &&
    waist_delta_cm <= -0.5 &&
    weight_delta_kg != null &&
    Math.abs(weight_delta_kg) <= 0.5 &&
    goodProtein,
  );

  const prev =
    prevDays.length === 7
      ? { loggedDays: prevDays.filter((d) => d.meals > 0).length, workouts: sum(prevDays.map((d) => d.workouts)) }
      : null;

  // Lo que ya va con su comparación en «Los números» (natación, sueño, peso) no se repite aquí.
  const highlights: string[] = [];
  const food = loggedDays > 0;
  if (food) highlights.push(`Registraste comida ${loggedDays} de 7 días`);
  if (proteinDaysHit)
    highlights.push(`Llegaste al ${PROTEIN_HIT * 100} % o más de tu proteína ${plural(proteinDaysHit, 'día', 'días')}`);
  if (workouts) highlights.push(`${plural(workouts, 'entreno', 'entrenos')} en ${plural(workoutDays, 'día', 'días')}`);
  else if (food) highlights.push('Sin entrenos registrados');
  if (recomposition_signal) {
    highlights.push(`Recomposición corporal: cintura ${waist_delta_cm} cm con peso tendencia estable y buena proteína`);
  }

  const kcalFar = p.targets != null && avgKcal != null && Math.abs(avgKcal / p.targets.kcal - 1) > KCAL_FAR;

  let tip: string;
  if (!food && workouts) tip = 'Mantuviste tu entreno. Repite el ritmo la próxima semana.';
  else if (food && loggedDays < 5)
    tip =
      'Apunta aunque sea una comida al día. Cuando registres todo, marca el día como completo: con 5 se afinan tus metas.';
  else if (proteinDaysHit != null && proteinDaysHit < 4)
    tip = 'Tu reto: sumar proteína en la cena o una colación. Prueba "Cierra tu día".';
  else if (workouts === 0) tip = 'Agenda un entreno corto para la semana que viene, aunque sean 20 minutos.';
  else if (recomposition_signal)
    tip = 'Señal de recomposición corporal: mantienes peso mientras bajas cintura con buena proteína. Sigue así.';
  // Modo suave y lejos de la meta: ni elogio ni calorías.
  else if (kcalFar && extras?.gentle) tip = 'Gracias por cuidarte esta semana.';
  else if (kcalFar) tip = 'Tus calorías promedio quedaron lejos de tu meta. Revisa si faltó apuntar algo.';
  else tip = 'Vas muy bien. Mantén el ritmo la próxima semana.';

  let next_week_action: string;
  if (food && loggedDays < 5) {
    next_week_action = 'Registra todo lo que comes durante 5 días y marca cada uno como completo.';
  } else if (avg_sleep_h != null && avg_sleep_h < 6.5) {
    next_week_action = 'Acuéstate 30 minutos antes al menos 3 noches para mejorar tu recuperación.';
  } else if (proteinDaysHit != null && proteinDaysHit < 4) {
    next_week_action = 'Usa "Cierra tu día" por la tarde para sumar 25–30 g de proteína en tu cena.';
  } else if (workouts === 0) {
    next_week_action = 'Bloquea 2 sesiones cortas de 25 minutos en tu calendario de la próxima semana.';
  } else if (!food) {
    next_week_action = 'Repite tus días de entreno de esta semana.';
  } else if (kcalFar) {
    next_week_action = extras?.gentle
      ? 'Haz espacio para algo que te haga bien esta semana.'
      : 'Registra todo lo que comes y marca cada día como completo.';
  } else if (swim_m != null && swim_m > 0) {
    next_week_action = 'Mantén tus metros de natación y añade 2 pesajes en la semana para afinar tus metas.';
  } else {
    next_week_action = 'Repite tu ritmo de comidas y haz 2 pesajes esta semana para calibrar tus calorías.';
  }

  return {
    start,
    end: p.end,
    empty: !food && !workouts && avg_sleep_h == null,
    loggedDays,
    avgKcal,
    avgProtein,
    proteinDaysHit,
    workouts,
    workoutDays,
    weightDeltaKg,
    weight_ema_kg,
    weight_delta_kg,
    waist_delta_cm,
    recomposition_signal,
    avg_sleep_h,
    swim_m,
    targets: p.targets,
    prev,
    highlights,
    tip,
    next_week_action,
  };
}

/** Texto corto para la notificación del domingo. */
export function weekPushBody(r: WeekReview): string {
  const parts = r.loggedDays ? [`${r.loggedDays}/7 días registrados`] : [];
  if (r.workouts) parts.push(plural(r.workouts, 'entreno', 'entrenos'));
  if (r.swim_m != null && r.swim_m > 0) parts.push(`${r.swim_m} m`);
  // Sin peso: la notificación se lee en la pantalla de bloqueo (dispositivo compartido) y puede detonar a quien tiene TCA.
  return `${parts.join(' · ')}. Toca para ver tu revisión.`;
}
