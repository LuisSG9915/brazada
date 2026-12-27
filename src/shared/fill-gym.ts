import { isMobility, levelOf } from './exercise-meta';
import { missingFor, type ResolvedGear } from './home-gear';
import { MUSCLE_GROUPS, muscleOf, type MuscleGroup } from './muscle-group';
import type { CatalogExercise, SuggestedGymExercise } from './workout-templates';

/** Con menos ejercicios la rutina se queda corta. */
export const MIN_EXERCISES = 3;
/** `catalog` es el completo: dice de qué músculo es un hueco aunque su ejercicio no se pueda hacer en casa. */
export type HomeFill = { catalog: CatalogExercise[]; gear: ResolvedGear };
type Dose = Pick<SuggestedGymExercise, 'sets' | 'reps' | 'rir' | 'rest_s'>;
type Allowed = (e: CatalogExercise) => boolean;

const LEVEL: Record<string, number> = { principiante: 0, intermedio: 1, experto: 2 };
/** Se miden en segundos o van a toda velocidad: no sustituyen a un ejercicio de fuerza. */
const NOT_STRENGTH = /plancha|colgarse|salto|sprint|skipping|despegue/i;
const EXPLOSIVE_ID = /swing|slam|throw|clean|snatch|jerk|jump|plyo|pass/i;
export const strengthOnly: Allowed = (e) =>
  e.muscle_groups.length > 0 &&
  !e.muscle_groups.includes('cardio') &&
  !isMobility(e.id) &&
  !NOT_STRENGTH.test(e.name) &&
  !EXPLOSIVE_ID.test(e.id);

/**
 * Otro ejercicio del mismo grupo: el más parecido a `like` por los músculos que usa, el más sencillo y, de preferencia, con carga.
 * No depende del orden del catálogo.
 */
export function pickFill(
  group: MuscleGroup,
  used: ReadonlySet<string>,
  catalog: CatalogExercise[],
  isAllowed: Allowed,
  like?: CatalogExercise,
): CatalogExercise | undefined {
  const other = (e: CatalogExercise) =>
    like ? e.muscle_groups.filter((m) => !like.muscle_groups.includes(m)).length : 0;
  const rank = (e: CatalogExercise) => (LEVEL[levelOf(e.id) ?? ''] ?? 1) * 2 + ((e.place ?? 'casa') === 'casa' ? 1 : 0);
  return (
    catalog
      // Uno de experto no se receta para tapar un hueco: mejor decir qué falta.
      .filter(
        (e) =>
          muscleOf(e) === group && !used.has(e.id) && levelOf(e.id) !== 'experto' && strengthOnly(e) && isAllowed(e),
      )
      .sort((a, b) => other(a) - other(b) || rank(a) - rank(b) || (a.id < b.id ? -1 : 1))[0]
  );
}

export const asSuggested = (e: CatalogExercise, dose: Dose): SuggestedGymExercise => ({
  exercise_id: e.id,
  name: e.name,
  images: e.images,
  ...dose,
  place: e.place,
});

/** Completa hasta tres ejercicios: primero con los grupos que se buscaban y luego con los que no se han tocado. */
export function fillGym(a: {
  exercises: SuggestedGymExercise[];
  wanted: MuscleGroup[];
  catalog: CatalogExercise[];
  isAllowed: Allowed;
  dose: Dose;
}): SuggestedGymExercise[] {
  const out = [...a.exercises];
  const used = new Set(out.map((e) => e.exercise_id));
  const byId = new Map(a.catalog.map((e) => [e.id, e]));
  const done = new Set(out.map((e) => byId.get(e.exercise_id)).map((e) => e && muscleOf(e)));
  const rest = MUSCLE_GROUPS.map(([g]) => g).filter((g) => !a.wanted.includes(g));
  const order = [...a.wanted, ...rest.filter((g) => !done.has(g)), ...rest.filter((g) => done.has(g))];
  // Dos vueltas: con pocos grupos disponibles puede hacer falta repetir uno.
  for (const g of [...order, ...order]) {
    if (out.length >= MIN_EXERCISES) break;
    const ex = pickFill(g, used, a.catalog, a.isAllowed);
    if (!ex) continue;
    used.add(ex.id);
    out.push(asSuggested(ex, a.dose));
  }
  return out;
}

const NOT_HOME = new Set(['equipo de gimnasio', 'barra y discos', 'máquinas', 'poleas']);

/** Por qué no hubo nada de `group`, si lo que falta es equipo que se puede tener en casa. */
export function shortNote(group: MuscleGroup, home: HomeFill, isAllowed: Allowed): string | undefined {
  const count = new Map<string, number>();
  for (const e of home.catalog) {
    if (muscleOf(e) !== group || !strengthOnly(e) || !isAllowed(e)) continue;
    const missing = missingFor(e, home.gear);
    if (missing.length === 1 && !NOT_HOME.has(missing[0]!)) count.set(missing[0]!, (count.get(missing[0]!) ?? 0) + 1);
  }
  const [item] = [...count].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0] ?? [];
  if (!item) return undefined;
  const label = MUSCLE_GROUPS.find(([g]) => g === group)![1].toLowerCase();
  return `Sin ${item} quedan pocas opciones de ${label}`;
}
