import type { DayValue } from '../../shared/history';
import { localDb } from './local';

export type HistoryMetric = 'peso' | 'entreno' | 'sueno' | 'proteina' | 'kcal';
type Dated = { id: string; local_date: string; updated_at?: string; deleted_at?: string | null } & Record<
  string,
  unknown
>;

const alive = async (t: string) => ((await localDb.table(t).toArray()) as Dated[]).filter((r) => !r.deleted_at);

/** Un valor por día de todo lo guardado: el teléfono tiene el historial completo, así que funciona sin conexión. */
export async function loadHistory(metric: HistoryMetric): Promise<DayValue[]> {
  const days = new Map<string, number>();
  const add = (date: string, v: number) => days.set(date, (days.get(date) ?? 0) + v);
  if (metric === 'peso') {
    // El último peso del día gana, igual que en Progreso.
    const rows = (await alive('body_metric'))
      .filter((r) => r.weight_kg != null)
      .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)));
    for (const r of rows) days.set(r.local_date, Number(r.weight_kg));
  } else if (metric === 'entreno') {
    for (const r of await alive('workout')) add(r.local_date, Number(r.duration_min) || 0);
  } else if (metric === 'sueno') {
    for (const r of await alive('wellness')) if (r.sleep_h != null) days.set(r.local_date, Number(r.sleep_h));
  } else {
    const col = metric === 'kcal' ? 'kcal' : 'protein_g';
    const meals = new Map((await alive('meal')).map((m) => [m.id, m.local_date]));
    for (const i of await alive('meal_item')) {
      const date = meals.get(String(i.meal_id));
      if (date) add(date, Number(i[col]) || 0);
    }
  }
  return [...days].map(([date, value]) => ({ date, value }));
}

/** Días de un mes con comidas y con entrenos. */
export async function loadMonth(month: string): Promise<{ meals: Set<string>; workouts: Set<string> }> {
  const read = async (t: 'meal' | 'workout') =>
    new Set(
      (
        (await localDb
          .table(t)
          .where('local_date')
          .between(`${month}-01`, `${month}-31`, true, true)
          .toArray()) as Dated[]
      )
        .filter((r) => !r.deleted_at)
        .map((r) => r.local_date),
    );
  const [meals, workouts] = await Promise.all([read('meal'), read('workout')]);
  return { meals, workouts };
}

/** Mes del primer registro; null sin registros. */
export async function firstMonth(): Promise<string | null> {
  const firsts = await Promise.all(
    ['meal', 'workout'].map(async (t) => {
      const r = (await localDb
        .table(t)
        .orderBy('local_date')
        .filter((x: Dated) => !x.deleted_at)
        .first()) as Dated | undefined;
      return r?.local_date.slice(0, 7);
    }),
  );
  return firsts.filter((m): m is string => !!m).sort()[0] ?? null;
}
