import { addDays } from './dates';
import { TRAVESIAS } from './progress';

export type PostcardMeal = { local_date: string; slot?: string | null; eaten_at?: string | null };
export type PostcardWorkout = {
  id: string;
  local_date: string;
  kind: string;
  activity?: string | null;
  duration_min?: number | null;
  distance_m?: number | null;
  started_at?: string | null;
};
export type Postcard = {
  id: string;
  title: string;
  /** Lo que va en el sello. */
  stamp: string;
  /** El día en que se logró por primera vez. */
  date: string;
  message: string;
  workoutId?: string;
};

/** Entre postales del mismo día, la primera de la lista va arriba. */
const ORDER = [
  't:mancha',
  't:cozumel',
  'workouts-10',
  't:5k',
  'streak-14',
  'streak-7',
  'streak-3',
  't:1k',
  'first-workout',
  'first-meal',
];
const STREAKS = [
  { n: 3, id: 'streak-3', title: 'Tres días seguidos' },
  { n: 7, id: 'streak-7', title: 'Semana completa' },
  { n: 14, id: 'streak-14', title: 'Dos semanas' },
];
const SLOT: Record<string, string> = {
  desayuno: 'Un desayuno',
  colacion_am: 'Una colación',
  comida: 'Una comida',
  colacion_pm: 'Una colación',
  cena: 'Una cena',
  post_entreno: 'Una comida después de entrenar',
};
/** Como se dice dentro de una frase; las etiquetas de las listas no encajan. */
const DONE: Record<string, string> = {
  natacion: 'natación',
  fuerza: 'fuerza',
  casa: 'entreno en casa',
  caminata: 'caminata',
  carrera: 'carrera',
  bici: 'bici',
  futbol: 'fútbol',
  cardio: 'cardio',
};

const dayMonth = (date: string, month = true) =>
  new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', day: 'numeric', ...(month ? { month: 'long' } : {}) }).format(
    new Date(`${date}T00:00:00Z`),
  );

const minutes = (w: PostcardWorkout) => {
  const n = Math.round(Number(w.duration_min) || 0);
  return `${n} ${n === 1 ? 'minuto' : 'minutos'}`;
};
const meters = (w: PostcardWorkout) => Math.round(Number(w.distance_m) || 0).toLocaleString('es-MX');

function whatWasDone(w: PostcardWorkout): string {
  if (w.kind === 'swim' && w.distance_m) return `Nadaste ${meters(w)} m en ${minutes(w)}`;
  const byKind = w.kind === 'swim' ? 'natacion' : w.kind === 'gym' ? 'fuerza' : '';
  const name = DONE[w.activity || byKind];
  return name ? `Ese día fue ${name}, ${minutes(w)}` : `Ese día entrenaste ${minutes(w)}`;
}

/** Las primeras veces de toda la vida, de la más reciente a la más antigua. Recibe solo registros vivos. */
export function postcards(
  meals: PostcardMeal[],
  workouts: PostcardWorkout[],
  { gentle = false }: { gentle?: boolean } = {},
): Postcard[] {
  const out: Postcard[] = [];
  const dated = meals
    .filter((m) => m.local_date)
    .sort(
      (a, b) =>
        a.local_date.localeCompare(b.local_date) || String(a.eaten_at ?? '').localeCompare(String(b.eaten_at ?? '')),
    );
  const done = workouts
    .filter((w) => w.local_date)
    .sort(
      (a, b) =>
        a.local_date.localeCompare(b.local_date) ||
        String(a.started_at ?? '').localeCompare(String(b.started_at ?? '')) ||
        a.id.localeCompare(b.id),
    );

  const meal = dated[0];
  if (meal)
    out.push({
      id: 'first-meal',
      title: 'Primera comida',
      stamp: '1',
      date: meal.local_date,
      message: `${SLOT[meal.slot ?? ''] ?? 'Una comida'}. Con eso empezó tu historial.`,
    });

  const ofWorkout = (id: string, title: string, stamp: string, w: PostcardWorkout, extra = '') =>
    out.push({ id, title, stamp, date: w.local_date, message: `${whatWasDone(w)}${extra}.`, workoutId: w.id });
  if (done[0]) ofWorkout('first-workout', 'Primer entreno', '1', done[0]);
  if (done[9]) ofWorkout('workouts-10', 'Diez entrenos', '10', done[9]);

  let total = 0;
  let next = 0;
  for (const w of done) {
    if (w.kind !== 'swim') continue;
    const meterCount = Number(w.distance_m) || 0;
    total += meterCount;
    for (; next < TRAVESIAS.length && total >= TRAVESIAS[next]!.km * 1000; next++) {
      const t = TRAVESIAS[next]!;
      const extra = total > meterCount ? ` y llegaste a ${(total / 1000).toFixed(1)} km en total` : '';
      ofWorkout(`t:${t.id}`, t.id === '5k' ? 'Cinco kilómetros' : t.label, `${t.km} km`, w, extra);
    }
  }

  if (!gentle) {
    const days = [...new Set([...dated.map((m) => m.local_date), ...done.map((w) => w.local_date)])].sort();
    let run = 0;
    let pending = STREAKS;
    days.forEach((date, i) => {
      run = i > 0 && addDays(days[i - 1]!, 1) === date ? run + 1 : 1;
      const s = pending[0];
      if (!s || run < s.n) return;
      pending = pending.slice(1);
      const from = addDays(date, 1 - s.n);
      out.push({
        id: s.id,
        title: s.title,
        stamp: String(s.n),
        date,
        message: `Del ${dayMonth(from, from.slice(0, 7) !== date.slice(0, 7))} al ${dayMonth(date)} anotaste algo cada día.`,
      });
    });
  }

  return out.sort((a, b) => b.date.localeCompare(a.date) || ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
}
