import { levelOf, type Level } from './exercise-meta';
import { fold, singular } from './food-query';
import type { DerivedConstraints } from './readiness';
import {
  GYM_TEMPLATES,
  SWIM_TEMPLATES,
  filterGymTemplates,
  filterSwimTemplates,
  resolveGymTemplate,
  scaleSwimTemplate,
  type CatalogExercise,
  type SuggestedWorkout,
  type SwimFocus,
} from './workout-templates';

export type Sport = 'alberca' | 'pesas' | 'cardio' | 'movilidad';
export type HistorySport = Exclude<Sport, 'movilidad'>;

/* ── Entrenos guardados ── */

export type WorkoutRow = {
  id: string;
  local_date: string;
  kind: string;
  activity?: string | null;
  stroke?: string | null;
  duration_min: number;
  distance_m?: number | null;
  started_at?: string | null;
  deleted_at?: string | null;
  title?: string | null;
  notes?: string | null;
};

const TEMPLATE_TITLES = new Set(GYM_TEMPLATES.map((t) => t.title));
/**
 * Nombre de la rutina, o de la máquina de cardio, con que se hizo; null si no tiene. Las versiones anteriores lo guardaban en las notas:
 * solo cuenta si es el título de una rutina de la app, porque una nota de la persona no es un nombre.
 */
export function workoutName(
  w: Pick<WorkoutRow, 'kind' | 'title' | 'notes'> & { activity?: string | null },
): string | null {
  if (w.kind === 'other' && w.activity === 'cardio') return w.title?.trim() || null;
  if (w.kind !== 'gym') return null;
  return w.title?.trim() || (w.notes && TEMPLATE_TITLES.has(w.notes) ? w.notes : null);
}

/** Deporte de un entreno guardado; null = actividad libre, que solo sale en «Todos». */
export function sportOf(w: Pick<WorkoutRow, 'kind' | 'activity'>): HistorySport | null {
  if (w.kind === 'swim') return 'alberca';
  if (w.kind === 'gym') return 'pesas';
  return w.activity && ['caminata', 'carrera', 'bici', 'futbol', 'cardio'].includes(w.activity) ? 'cardio' : null;
}

const live = (rows: WorkoutRow[]) => rows.filter((w) => !w.deleted_at);
const sum = (rows: WorkoutRow[], k: 'duration_min' | 'distance_m') => rows.reduce((s, w) => s + (Number(w[k]) || 0), 0);

export type Totals = { sessions: number; minutes: number; distance_m: number };
const totals = (rows: WorkoutRow[]): Totals => ({
  sessions: rows.length,
  minutes: Math.round(sum(rows, 'duration_min')),
  distance_m: sum(rows, 'distance_m'),
});

/** Totales del mes de `date` para un deporte. */
export function monthSummary(rows: WorkoutRow[], sport: HistorySport, date: string): Totals {
  return totals(live(rows).filter((w) => w.local_date.slice(0, 7) === date.slice(0, 7) && sportOf(w) === sport));
}

export type MonthGroup = { month: string; rows: WorkoutRow[]; totals: Totals };

/** Entrenos por mes, del más reciente al más antiguo. */
export function groupByMonth(rows: WorkoutRow[], sport: HistorySport | null = null): MonthGroup[] {
  const sorted = live(rows)
    .filter((w) => !sport || sportOf(w) === sport)
    .sort(
      (a, b) =>
        b.local_date.localeCompare(a.local_date) ||
        String(b.started_at ?? '').localeCompare(String(a.started_at ?? '')) ||
        b.id.localeCompare(a.id),
    );
  const months = new Map<string, WorkoutRow[]>();
  for (const w of sorted) {
    const m = w.local_date.slice(0, 7);
    months.set(m, [...(months.get(m) ?? []), w]);
  }
  return [...months].map(([month, list]) => ({ month, rows: list, totals: totals(list) }));
}

/* ── Ejercicios ── */

export type MuscleGroup = 'pecho' | 'espalda' | 'hombro' | 'brazo' | 'pierna' | 'gluteo' | 'core';
export const MUSCLE_GROUPS: [MuscleGroup, string][] = [
  ['pecho', 'Pecho'],
  ['espalda', 'Espalda'],
  ['hombro', 'Hombro'],
  ['brazo', 'Brazo'],
  ['pierna', 'Pierna'],
  ['gluteo', 'Glúteo'],
  ['core', 'Core'],
];
const GROUP_OF: Record<string, MuscleGroup> = {
  pecho: 'pecho',
  espalda: 'espalda',
  trapecio: 'espalda',
  'espalda baja': 'espalda',
  cuello: 'espalda',
  hombro: 'hombro',
  biceps: 'brazo',
  triceps: 'brazo',
  antebrazo: 'brazo',
  cuadriceps: 'pierna',
  femoral: 'pierna',
  pantorrilla: 'pierna',
  aductores: 'pierna',
  abductores: 'gluteo',
  gluteo: 'gluteo',
  core: 'core',
};

/** Grupo del músculo principal (el primero de la lista). */
export const muscleOf = (ex: Pick<CatalogExercise, 'muscle_groups'>): MuscleGroup | null =>
  GROUP_OF[fold(ex.muscle_groups[0] ?? '')] ?? null;

export const LEVEL_OPTIONS: [Level, string][] = [
  ['principiante', 'Principiante'],
  ['intermedio', 'Intermedio'],
  ['experto', 'Experto'],
];

export const PLACE_OPTIONS: [string, string][] = [
  ['', 'Todos'],
  ['casa', 'Casa'],
  ['ligas', 'Ligas'],
  ['mancuernas', 'Mancuernas'],
  ['kettlebell', 'Kettlebell'],
  ['pelota', 'Pelota'],
  ['gimnasio', 'Gimnasio'],
];
const GYM_PLACES = new Set(['gimnasio', 'barra', 'maquinas', 'poleas']);
/** «Gimnasio» abarca barra, máquinas y poleas. */
export const matchesPlace = (rowPlace: string | null | undefined, filter: string): boolean =>
  !filter || (filter === 'gimnasio' ? GYM_PLACES.has(rowPlace ?? '') : rowPlace === filter);

const SKIP = new Set(['de', 'del', 'con', 'en', 'la', 'el', 'los', 'las', 'a', 'para', 'y']);
/** Cómo lo llama la gente y cómo está en el catálogo. Sin acentos y en singular. */
const ALSO: Record<string, string[]> = {
  flexion: ['lagartija'],
  desplante: ['zancada'],
  estocada: ['zancada'],
  abdomen: ['abdominal', 'core'],
  abdominal: ['core'],
  abs: ['abdominal', 'core'],
  chamorro: ['pantorrilla'],
  gemelo: ['pantorrilla'],
  pompa: ['gluteo'],
  nalga: ['gluteo'],
  isquiotibial: ['femoral'],
  isquio: ['femoral'],
  lumbar: ['espalda baja'],
  dorsal: ['espalda'],
  deltoide: ['hombro'],
  deltoid: ['hombro'],
  pectoral: ['pecho'],
  cristo: ['apertura'],
  banda: ['liga', 'caminadora'],
  brinco: ['salto'],
  saltar: ['salto'],
  crunche: ['crunch'],
};
/** «sentadillas» → «sentadilla». «Press» no es plural, y «pies» o «tres» quedarían irreconocibles. */
const one = (w: string) => {
  const s = singular(w);
  return w.endsWith('ss') || s.length < 4 ? w : s;
};

const MUSCLE_WORDS = new Set([...Object.keys(GROUP_OF), ...Object.values(GROUP_OF)]);

type Searchable = Pick<CatalogExercise, 'name' | 'muscle_groups'>;
/**
 * Busca por nombre y, después, por músculo principal o su grupo. Todas las palabras deben coincidir, ellas o un sinónimo.
 * Conserva el orden de `list`. La usan el teléfono y el servidor.
 */
export function searchByText<T extends Searchable>(list: T[], q: string): T[] {
  const typed = fold(q).split(/\s+/).filter(Boolean);
  const useful = typed.filter((w) => !SKIP.has(w));
  const words = (useful.length ? useful : typed).map((w) => [one(w), ...(ALSO[one(w)] ?? [])]);
  if (!words.length) return list;
  const byName: T[] = [],
    byMuscle: T[] = [];
  for (const x of list) {
    const name = fold(x.name);
    const muscle = `${fold(x.muscle_groups[0] ?? '')} ${muscleOf(x) ?? ''}`;
    if (words.every((alts) => alts.some((w) => name.includes(w)))) byName.push(x);
    else if (words.every((alts) => alts.some((w) => name.includes(w) || muscle.includes(w)))) byMuscle.push(x);
  }
  // Si lo escrito es un músculo, primero los que lo trabajan: «pecho» no debe empezar por «Rodillas al pecho».
  const asMuscle = words.length === 1 && words[0]!.some((w) => MUSCLE_WORDS.has(w));
  if (!asMuscle) return [...byName, ...byMuscle];
  const works = (x: T) => words[0]!.some((w) => `${fold(x.muscle_groups[0] ?? '')} ${muscleOf(x) ?? ''}`.includes(w));
  const hits = new Set([...byName, ...byMuscle]);
  return [...list.filter((x) => hits.has(x) && works(x)), ...byName.filter((x) => !works(x))];
}

export function filterExercises<T extends Pick<CatalogExercise, 'name' | 'muscle_groups' | 'place'> & { id?: string }>(
  list: T[],
  f: { q?: string; place?: string; muscle?: MuscleGroup | null; level?: Level | null },
): T[] {
  return searchByText(
    list
      .filter(
        (x) =>
          matchesPlace(x.place, f.place ?? '') &&
          (!f.muscle || muscleOf(x) === f.muscle) &&
          (!f.level || levelOf(x.id ?? '') === f.level),
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    f.q ?? '',
  );
}

/* ── Sesiones ── */

const MOBILITY_SESSIONS = new Set(['gym_hombro_core', 'gym_core_movilidad']);

export const SWIM_FOCUS_LABEL: Record<Exclude<SwimFocus, 'auto'>, string> = {
  tecnica: 'Técnica',
  aerobico: 'Fondo',
  umbral: 'Umbral',
  velocidad: 'Velocidad',
  recuperacion: 'Recuperación',
};

export type SessionOption = {
  id: string;
  sport: Sport;
  title: string;
  summary: string;
  focus: string;
  /** null cuando hoy no se puede hacer; `blocked` dice por qué. */
  workout: SuggestedWorkout | null;
  blocked: 'avisos' | 'equipo' | null;
};

export type SessionContext = {
  durationMin: number;
  constraints: DerivedConstraints;
  poolLengthM: number;
  medianSwimM: number | null;
  swimEquipment: string[];
  catalog: CatalogExercise[];
  /** Equipo del perfil; sin perfil, cualquiera. */
  allowedPlaces?: Set<string>;
  gymActivity: 'gimnasio' | 'casa';
};

export function sessionSport(id: string): Sport | null {
  if (SWIM_TEMPLATES.some((t) => t.id === id)) return 'alberca';
  if (GYM_TEMPLATES.some((t) => t.id === id)) return MOBILITY_SESSIONS.has(id) ? 'movilidad' : 'pesas';
  return null;
}

/** Todas las sesiones ya armadas para hoy, con los mismos filtros de dolor, fatiga y equipo que la sugerencia automática. */
export function listSessions(ctx: SessionContext): SessionOption[] {
  const { constraints, durationMin } = ctx;
  const swimOk = new Set(
    filterSwimTemplates(constraints, { mode: 'swim', duration_min: durationMin }).map((t) => t.id),
  );
  const swim = SWIM_TEMPLATES.map((t): SessionOption => ({
    id: t.id,
    sport: 'alberca',
    title: t.title,
    summary: t.summary,
    focus: t.focus,
    workout: swimOk.has(t.id)
      ? {
          ...scaleSwimTemplate(t, {
            poolLengthM: ctx.poolLengthM,
            durationMin,
            constraints,
            medianSwimM: ctx.medianSwimM,
            equipment: ctx.swimEquipment,
          }),
          rationale_es: t.summary,
          activity: 'natacion',
        }
      : null,
    blocked: swimOk.has(t.id) ? null : 'avisos',
  }));

  const gymOk = new Map(
    filterGymTemplates(
      constraints,
      { mode: 'gym', duration_min: durationMin, allowedPlaces: ctx.allowedPlaces },
      ctx.catalog,
    ).map((x) => [x.template.id, x.resolved]),
  );
  const free: DerivedConstraints = { ...constraints, codes: [] };
  const gym = GYM_TEMPLATES.map((t): SessionOption => {
    const resolved = gymOk.get(t.id);
    // Sin avisos tampoco alcanzaría: lo que falta es equipo (o el catálogo).
    const wouldFit = () =>
      (resolveGymTemplate(t, {
        durationMin,
        constraints: free,
        place: 'cualquiera',
        allowedPlaces: ctx.allowedPlaces,
        catalog: ctx.catalog,
      })?.gym_exercises?.length ?? 0) >= 3;
    return {
      id: t.id,
      sport: MOBILITY_SESSIONS.has(t.id) ? 'movilidad' : 'pesas',
      title: t.title,
      summary: t.summary,
      focus: t.focus,
      workout: resolved ? { ...resolved, rationale_es: t.summary, activity: ctx.gymActivity } : null,
      blocked: resolved ? null : wouldFit() ? 'avisos' : 'equipo',
    };
  });
  return [...swim, ...gym];
}

/** Los primeros ejercicios dicen de qué es la sesión; los últimos son accesorios que casi todas comparten. */
const MAIN_EXERCISES = 2;
/**
 * Sesión que abre «Empezar»: la que trabaja lo que lleva más tiempo sin entrenarse; entre iguales, rota cada día.
 * `load` dice cuánto se ha trabajado hace poco el músculo de un ejercicio; `last`, los ejercicios del último entreno: esa sesión no se repite si hay otra.
 */
export function sessionOfDay(
  list: SessionOption[],
  date: string,
  load: (exerciseId: string) => number = () => 0,
  last: Set<string> = new Set(),
): SessionOption | null {
  const least = (from: SessionOption[], exercises?: number) => {
    const score = from.map((s) => {
      const ids = (s.workout?.gym_exercises ?? []).slice(0, exercises);
      return ids.length ? ids.reduce((a, e) => a + load(e.exercise_id), 0) / ids.length : 0;
    });
    const min = Math.min(...score);
    return from.filter((_, i) => score[i]! <= min + 1e-6);
  };
  // Si empatan en lo principal, la que menos repite lo recién hecho.
  const can = list.filter((s) => s.workout);
  const repeats = (s: SessionOption) => {
    const ids = s.workout?.gym_exercises ?? [];
    return ids.length > 0 && ids.filter((e) => last.has(e.exercise_id)).length > ids.length / 2;
  };
  const fresh = can.filter((s) => !repeats(s));
  const ok = least(least(fresh.length ? fresh : can, MAIN_EXERCISES));
  return ok.length ? ok[Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000) % ok.length] : null;
}
