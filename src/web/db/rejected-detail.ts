import { formatShortDateEs } from '../../shared/dates';
import type { EntityName } from '../../shared/entities';
import { localDb, type RejectedEntry } from './local';

const LABEL: Record<EntityName, string> = {
  meal: 'Comida', meal_item: 'Alimento de una comida', recipe: 'Receta', recipe_item: 'Ingrediente de una receta',
  water_log: 'Agua', workout: 'Entreno', swim_set: 'Serie de natación', gym_set: 'Serie de fuerza',
  wellness: 'Check-in o sueño', body_metric: 'Peso o medidas', profile: 'Perfil', plan: 'Plan de entrenamiento',
  cycle_log: 'Ciclo menstrual', practice_log: 'Respiración o descanso', medication: 'Medicamento', medication_log: 'Toma de medicamento', day_status: 'Día completo', goal: 'Meta', week_goal: 'Meta de la semana',
  habit: 'Hábito', habit_log: 'Registro de un hábito',
};
const PARENT: Partial<Record<EntityName, [EntityName, string]>> = {
  meal_item: ['meal', 'meal_id'], swim_set: ['workout', 'workout_id'], gym_set: ['workout', 'workout_id'],
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Una línea por registro rechazado («Comida · 9 dic»), sin repetir; la fecha sale de lo guardado en el teléfono. */
export async function describeRejected(entries: RejectedEntry[]): Promise<string[]> {
  const lines = await Promise.all(entries.map(async (r) => {
    const label = LABEL[r.entity] ?? 'Registro';
    try {
      let row = await localDb.table(r.entity).get(r.id);
      const parent = PARENT[r.entity];
      if (row && !row.local_date && parent) row = await localDb.table(parent[0]).get(row[parent[1]]);
      return DATE.test(row?.local_date) ? `${label} · ${formatShortDateEs(row.local_date)}` : label;
    } catch { return label; }
  }));
  return [...new Set(lines)];
}
