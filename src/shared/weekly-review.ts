import type { Progress, ProgressDay } from './progress';

/** Un día cuenta como "proteína lograda" si llegó a esta fracción de la meta. */
export const PROTEIN_HIT = 0.9;

export type WeekReview = {
  start: string;
  end: string;
  loggedDays: number;
  avgKcal: number | null;
  avgProtein: number | null;
  proteinDaysHit: number | null;
  workouts: number;
  workoutDays: number;
  weightDeltaKg: number | null;
  targets: Progress['targets'];
  prev: { loggedDays: number; workouts: number } | null;
  highlights: string[];
  tip: string;
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Revisión de los 7 días que terminan en `p.end` frente a los 7 anteriores. Determinista: sin IA. */
export function weekReview(p: Progress): WeekReview {
  const days: ProgressDay[] = p.days.slice(-7);
  const prevDays: ProgressDay[] = p.days.slice(-14, -7);
  const logged = days.filter((d) => d.meals > 0);
  const start = days[0]?.date ?? p.end;
  const loggedDays = logged.length;
  const workouts = sum(days.map((d) => d.workouts));
  const workoutDays = days.filter((d) => d.workouts > 0).length;
  const avgKcal = loggedDays ? Math.round(sum(logged.map((d) => d.kcal)) / loggedDays) : null;
  const avgProtein = loggedDays ? round1(sum(logged.map((d) => d.protein_g)) / loggedDays) : null;
  const proteinDaysHit = p.targets && loggedDays ? logged.filter((d) => d.protein_g >= PROTEIN_HIT * p.targets!.protein_g).length : null;

  const lastWeight = [...p.weights].reverse().find((w) => w.date <= p.end);
  const baseWeight = [...p.weights].reverse().find((w) => w.date < start);
  const weightDeltaKg = lastWeight && baseWeight && lastWeight.date >= start ? round1(lastWeight.kg - baseWeight.kg) : null;

  const prev = prevDays.length === 7
    ? { loggedDays: prevDays.filter((d) => d.meals > 0).length, workouts: sum(prevDays.map((d) => d.workouts)) }
    : null;

  const highlights: string[] = [];
  highlights.push(`Registraste comida ${loggedDays} de 7 días`);
  if (proteinDaysHit != null) highlights.push(`Llegaste a tu proteína ${plural(proteinDaysHit, 'día', 'días')}`);
  highlights.push(workouts ? `${plural(workouts, 'entreno', 'entrenos')} en ${plural(workoutDays, 'día', 'días')}` : 'Sin entrenos registrados');
  if (weightDeltaKg != null && weightDeltaKg !== 0) highlights.push(`Tu peso ${weightDeltaKg < 0 ? 'bajó' : 'subió'} ${Math.abs(weightDeltaKg)} kg`);

  let tip: string;
  if (loggedDays === 0) tip = 'Esta semana no registraste comidas. Empieza mañana con una sola: ya cuenta.';
  else if (loggedDays < 5) tip = 'Apunta aunque sea una comida al día: con 5 días la tendencia ya es confiable.';
  else if (proteinDaysHit != null && proteinDaysHit < 4) tip = 'Tu reto: sumar proteína en la cena o una colación. Prueba "Cierra tu día".';
  else if (workouts === 0) tip = 'Agenda un entreno corto para la semana que viene, aunque sean 20 minutos.';
  else tip = 'Vas muy bien. Mantén el ritmo la próxima semana.';

  return { start, end: p.end, loggedDays, avgKcal, avgProtein, proteinDaysHit, workouts, workoutDays, weightDeltaKg, targets: p.targets, prev, highlights, tip };
}

/** Texto corto para la notificación del domingo. */
export function weekPushBody(r: WeekReview): string {
  const parts = [`${r.loggedDays}/7 días registrados`];
  if (r.workouts) parts.push(plural(r.workouts, 'entreno', 'entrenos'));
  if (r.weightDeltaKg != null && r.weightDeltaKg !== 0) parts.push(`${r.weightDeltaKg > 0 ? '+' : ''}${r.weightDeltaKg} kg`);
  return `${parts.join(' · ')}. Toca para ver tu revisión.`;
}
