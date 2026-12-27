/** Lo entrenado hace poco: cuánto se trabajó el músculo de un ejercicio y cuáles se hicieron en el último entreno. */
export type RecentLoad = { load: (exerciseId: string) => number; last: Set<string> };

/** Los primeros ejercicios dicen de qué es la sesión; los últimos son accesorios que casi todas comparten. */
const MAIN_EXERCISES = 2;

/** La opción que trabaja lo menos entrenado; no repite el último entreno si hay otra y, entre iguales, rota cada día. */
export function leastTrained<T>(
  list: T[],
  exerciseIds: (item: T) => string[],
  date: string,
  { load, last }: RecentLoad,
): T | null {
  const least = (from: T[], exercises?: number) => {
    const score = from.map((s) => {
      const ids = exerciseIds(s).slice(0, exercises);
      return ids.length ? ids.reduce((a, id) => a + load(id), 0) / ids.length : 0;
    });
    const min = Math.min(...score);
    return from.filter((_, i) => score[i]! <= min + 1e-6);
  };
  const repeats = (s: T) => {
    const ids = exerciseIds(s);
    return ids.length > 0 && ids.filter((id) => last.has(id)).length > ids.length / 2;
  };
  const fresh = list.filter((s) => !repeats(s));
  // Si empatan en lo principal, la que menos repite lo recién hecho.
  const ok = least(least(fresh.length ? fresh : list, MAIN_EXERCISES));
  return ok.length ? ok[Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000) % ok.length]! : null;
}
