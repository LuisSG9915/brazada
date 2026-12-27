import { formatShortDateEs } from '../../shared/dates';
import type { EntityName } from '../../shared/entities';
import { ENTITIES, getRejected, localDb, remove, save, type RejectedEntry, type Row } from './local';

const LABEL: Record<EntityName, string> = {
  meal: 'Comida',
  meal_item: 'Alimento de una comida',
  recipe: 'Receta',
  recipe_item: 'Ingrediente de una receta',
  water_log: 'Agua',
  workout: 'Entreno',
  swim_set: 'Serie de natación',
  gym_set: 'Serie de fuerza',
  wellness: 'Check-in o sueño',
  body_metric: 'Peso o medidas',
  profile: 'Perfil',
  plan: 'Plan de entrenamiento',
  cycle_log: 'Ciclo menstrual',
  practice_log: 'Respiración o descanso',
  medication: 'Medicamento',
  medication_log: 'Toma de medicamento',
  day_status: 'Día completo',
  goal: 'Meta',
  week_goal: 'Meta de la semana',
  habit: 'Hábito',
  habit_log: 'Registro de un hábito',
  routine: 'Rutina',
};
const PARENT: Partial<Record<EntityName, [EntityName, string]>> = {
  meal_item: ['meal', 'meal_id'],
  swim_set: ['workout', 'workout_id'],
  gym_set: ['workout', 'workout_id'],
  recipe_item: ['recipe', 'recipe_id'],
};

const REASON: Record<string, string> = {
  datos_invalidos: 'hay un dato fuera de lo permitido',
  consentimiento_requerido: 'falta tu permiso para usar datos de salud',
  padre_inexistente: 'faltó enviar el registro al que pertenece',
  alimento_inexistente: 'un alimento ya no está en el catálogo',
  ejercicio_inexistente: 'un ejercicio ya no está en el catálogo',
  meta_no_segura: 'esa meta no es segura con tus datos',
  conflicto: 'chocó con otro cambio',
};
/** Motivos que pueden resolverse mandando lo mismo otra vez. */
const RETRYABLE = new Set(['padre_inexistente', 'alimento_inexistente', 'ejercicio_inexistente', 'conflicto']);

/** Motivos en palabras de la persona, sin repetir; nunca el código interno. */
export function rejectedReasons(entries: RejectedEntry[]): string {
  return [...new Set(entries.map((r) => REASON[r.reason] ?? 'el servidor no lo aceptó'))].join('; ');
}

export const canRetry = (r: RejectedEntry): boolean => RETRYABLE.has(r.reason);

/** Vuelve a encolar lo reintentable con lo que sigue en el teléfono; el registro padre va antes que sus hijos. */
export async function requeueRejected(): Promise<number> {
  const targets = new Map<string, [EntityName, string]>();
  const add = (entity: EntityName, id: string) => targets.set(`${entity}:${id}`, [entity, id]);
  for (const r of (await getRejected()).filter(canRetry)) {
    add(r.entity, r.id);
    const parent = PARENT[r.entity];
    const row = parent && r.reason === 'padre_inexistente' ? await localDb.table(r.entity).get(r.id) : null;
    if (parent && row?.[parent[1]]) add(parent[0], String(row[parent[1]]));
  }
  const ordered = [...targets.values()].sort((a, b) => ENTITIES.indexOf(a[0]) - ENTITIES.indexOf(b[0]));
  let n = 0;
  for (const [entity, id] of ordered) {
    const row = (await localDb.table(entity).get(id)) as Row | undefined;
    if (!row) continue;
    if (row.deleted_at) await remove(entity, id);
    else await save(entity, row as Record<string, unknown>);
    n++;
  }
  return n;
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const EDIT: Partial<Record<EntityName, string>> = {
  meal: '/comida/editar/',
  meal_item: '/comida/editar/',
  workout: '/entreno/editar/',
  gym_set: '/entreno/editar/',
  swim_set: '/entreno/editar/',
  routine: '/entreno/rutina/',
};

/** Dónde se corrige; sin enlace si no hay una pantalla para editarlo. `ownerId`: la comida, entreno o rutina que sigue viva. */
function fixHref(r: RejectedEntry, ownerId: unknown): string | undefined {
  if (r.entity === 'goal' || r.entity === 'week_goal') return '/metas';
  if (r.entity === 'profile') return '/perfil/cuerpo';
  return ownerId && EDIT[r.entity] ? `${EDIT[r.entity]}${ownerId}` : undefined;
}

export type RejectedLine = { text: string; href?: string };

/** Una línea por registro rechazado («Comida · 9 dic»), sin repetir; la fecha sale de lo guardado en el teléfono. */
export async function describeRejected(entries: RejectedEntry[]): Promise<RejectedLine[]> {
  const lines = await Promise.all(
    entries.map(async (r): Promise<RejectedLine> => {
      const label = LABEL[r.entity] ?? 'Registro';
      try {
        let row = await localDb.table(r.entity).get(r.id);
        const parent = PARENT[r.entity];
        if (row && !row.local_date && parent) row = await localDb.table(parent[0]).get(row[parent[1]]);
        return {
          text: DATE.test(row?.local_date) ? `${label} · ${formatShortDateEs(row.local_date)}` : label,
          href: fixHref(r, row && !row.deleted_at ? row.id : null),
        };
      } catch {
        return { text: label };
      }
    }),
  );
  return [...new Map(lines.map((l) => [`${l.text}|${l.href ?? ''}`, l])).values()];
}
