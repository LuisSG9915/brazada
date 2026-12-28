import { addDays } from './dates';
import { levelOf } from './exercise-meta';
import { weightsFor, type ResolvedGear } from './home-gear';
import { isExplosive, isOneSided } from './exercise-swap';
import {
  BODYWEIGHT_UPGRADE,
  didReps,
  GOAL_RANGES,
  WEIGHT_STEP,
  foldMuscle,
  homeReps,
  MIN_HOME_REPS,
  e1rmWithRir,
  isLb,
  isStalled,
  isTimedExercise,
  isTooHeavy,
  lighterWeight,
  mainSets,
  nextGymPrescription,
  deloadWeight,
  type Goal,
  type LoggedSet,
  type RepRange,
} from './progression';
import type { DerivedConstraints } from './readiness';
import { LOAD } from './starting-weight';
import {
  ALLOWED_SHOULDER_REHAB_IDS,
  estimateGymMinutes,
  isCardioExercise,
  isExerciseAllowed,
  minRirFor,
  scaleGymSets,
  type CatalogExercise,
  type ShoulderCare,
  type SuggestedGymExercise,
  type SuggestedWorkout,
} from './workout-templates';

/*
 * Progresión de pesas compartida por el servidor y el teléfono.
 * Los umbrales (días, porcentajes, rangos) son criterio propio y prudente, no salen de un estudio.
 */

/** Sesión de un ejercicio con sus series de trabajo. */
export type GymSession = { date: string; sets: LoggedSet[] };
export type GymSetRow = { exercise_id: string; workout_id: string; date: string } & LoggedSet;

/** Más antiguo que esto ya no dice con cuánto seguir: se vuelve a estimar. */
const RECENT_DAYS = 56;
/** Una pausa mayor corta el historial: al volver no se arrastra un estancamiento viejo. */
const PAUSE_DAYS = 28;
/** Lo que alcanza a leer el servidor; el teléfono se limita a lo mismo para decidir igual. */
const HISTORY_DAYS = 120;
const HISTORY_SESSIONS = 24;
/** Bajar más que esto de un golpe no es retomar, es empezar otra vez. */
const MIN_STEP_DOWN = 0.8;
const EASED_REPS = 0.85;
/** Lo que se mantiene una variante antes de volver al ejercicio original. */
const VARIANT_DAYS = 42;
const COMPOUND = new Set(['pecho', 'hombro', 'jalon', 'rodilla', 'cadera']);
/** De cuidado aunque no estén permitidos con dolor de hombro como los de rehabilitación. */
const CAREFUL_IDS = new Set([
  'ex_superman',
  'fx_Cable_Internal_Rotation',
  'fx_External_Rotation_with_Cable',
  'fx_Cuban_Press',
]);
/** Un solo músculo chico o una sola articulación, para lo que no tiene carga de referencia. */
const SMALL_MUSCLES = new Set([
  'biceps',
  'antebrazo',
  'antebrazos',
  'pantorrilla',
  'pantorrillas',
  'abductores',
  'aductores',
  'trapecio',
  'cuello',
]);
const ISOLATION_NAME = /\b(curl|elevacion(es)?|aperturas?|extension(es)?|patada|cruce)\b/;
/** Por salud o edad: menos peso y más repeticiones, aunque el objetivo sea fuerza. */
const LIGHT_MIN_REPS = 8;
export const CAREFUL: RepRange = { min: 12, max: 15, sets: 3, rir: 3, rest_s: 45 };

/** `rows` del entreno más reciente al más antiguo y, dentro de cada uno, en orden. */
export function groupGymSessions(rows: readonly GymSetRow[]): Map<string, GymSession[]> {
  const out = new Map<string, GymSession[]>();
  const current = new Map<string, string>();
  for (const { exercise_id, workout_id, date, reps, weight_kg, rir } of rows) {
    let list = out.get(exercise_id);
    if (!list) out.set(exercise_id, (list = []));
    if (current.get(exercise_id) !== workout_id) {
      current.set(exercise_id, workout_id);
      list.push({ date, sets: [] });
    }
    list[list.length - 1]!.sets.push({ reps, weight_kg, rir });
  }
  return out;
}

/** Cuidado del hombro y core sin carga: buscan control, no acercarse al límite. */
function isCareful(id: string, cat?: Pick<CatalogExercise, 'muscle_groups'>): boolean {
  return (
    ALLOWED_SHOULDER_REHAB_IDS.has(id) ||
    CAREFUL_IDS.has(id) ||
    (!LOAD[id] && foldMuscle(cat?.muscle_groups[0] ?? '') === 'core')
  );
}

/** Repeticiones, series y reserva según el objetivo y el tipo de ejercicio. */
export function rangeFor(
  goal: Goal,
  id: string,
  cat?: Pick<CatalogExercise, 'muscle_groups'> & { name?: string },
): RepRange {
  if (isCareful(id, cat)) return CAREFUL;
  const g = GOAL_RANGES[goal];
  const family = LOAD[id]?.family;
  const small = family
    ? !COMPOUND.has(family)
    : SMALL_MUSCLES.has(foldMuscle(cat?.muscle_groups[0] ?? '')) || ISOLATION_NAME.test(foldMuscle(cat?.name ?? ''));
  if (!small) return g;
  // En músculos chicos un salto de peso pesa más: más repeticiones y menos series.
  return {
    min: Math.max(g.min, 10),
    max: Math.max(g.max, 15),
    sets: Math.min(g.sets, 3),
    rir: Math.max(g.rir, 2),
    rest_s: Math.min(g.rest_s, 60),
  };
}

type Args = {
  date: string;
  goal: Goal;
  durationMin: number;
  constraints: DerivedConstraints;
  sessions: Map<string, GymSession[]>;
  catalog: Map<string, CatalogExercise>;
  holdProgress: boolean;
  allowedPlaces?: Set<string>;
  protectShoulders?: ShoulderCare;
  /** Equipo de casa; solo se manda si la sesión es en casa. */
  gear?: ResolvedGear;
  /** Sin semana configurada: solo se toca lo que la persona registró hace poco. */
  onlyLogged?: boolean;
};

const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
/** Media distancia entre dos múltiplos de 5 lb. */
const LB_ROUND_KG = 1.15;
const weightOf = (s: GymSession) => mainSets(s.sets).weight ?? 0;

/**
 * Historial para progresar, sin las sesiones de una semana de descarga: así no se acumula y al terminar se retoma el peso de antes.
 * No se sabe qué sesiones fueron de descarga, así que se reconocen por el peso exacto que receta la app y porque se hicieron menos
 * series o con más reserva. En la duda se conserva el peso menor: pudo bajarse a propósito, por molestia o por estar atascado.
 */
function withoutDeload(
  list: GymSession[],
  range: RepRange,
  place: string,
  deloadNow: boolean,
  avail?: readonly number[],
): GymSession[] {
  const kg = list.length ? weightOf(list[0]!) : 0;
  // Si cambió de kilos a libras a media descarga, el redondeo deja unas sesiones apenas más pesadas que otras: siguen siendo de descarga.
  const heavy =
    kg > 0 ? list.findIndex((s) => weightOf(s) > kg + (isLb(kg) !== isLb(weightOf(s)) ? LB_ROUND_KG : 0)) : -1;
  if (heavy < 1 || days(list[heavy]!.date, list[0]!.date) > 14) return list;
  const before = list.slice(heavy);
  const eased = deloadWeight(weightOf(before[0]!), place, avail);
  // Con historial en kilos y pantalla en libras, lo que se anota es la receta llevada al múltiplo de 5 lb más cercano.
  const isEased = (w: number) => eased != null && Math.abs(eased - w) <= (isLb(w) ? LB_ROUND_KG : 1e-6);
  // Con la unidad cambiada a media descarga, la receta se reconoce en su primera sesión.
  const opening = weightOf(list[heavy - 1]!);
  if (!isEased(kg) && !(isLb(kg) !== isLb(opening) && isEased(opening))) return list;
  const setsBefore = mainSets(before[0]!.sets).sets.length;
  const light = list.slice(0, heavy).every((s) => {
    const work = mainSets(s.sets).sets;
    const easy = work.every((x) => x.rir != null && x.rir >= 3);
    return didReps(s.sets, range) && (deloadNow || easy || work.length < setsBefore);
  });
  return light &&
    !isTooHeavy(before[0]!.sets, range, avail) &&
    !isStalled(
      before.map((s) => s.sets),
      range,
    )
    ? before
    : list;
}

/** Variante que se entrena igual: mismo movimiento y músculo principal, equipo y carga parecida, y no más difícil. */
function pickVariant(base: CatalogExercise, used: Set<string>, a: Args): CatalogExercise | null {
  const ref = LOAD[base.id];
  if (!ref) return null;
  const isRow = (e: CatalogExercise) => /\bremo\b/i.test(e.name);
  const hard = { principiante: 0, intermedio: 1, experto: 2 } as Record<string, number>;
  const level = (id: string) => hard[levelOf(id) ?? ''] ?? 1;
  const gap = (e: CatalogExercise) => Math.abs(Math.log(LOAD[e.id]!.ratio / ref.ratio));
  return (
    [...a.catalog.values()]
      .filter((e) => {
        const load = LOAD[e.id];
        return (
          load &&
          !used.has(e.id) &&
          e.id !== base.id &&
          load.family === ref.family &&
          foldMuscle(e.muscle_groups[0] ?? '') === foldMuscle(base.muscle_groups[0] ?? '') &&
          load.equip === ref.equip &&
          load.load === ref.load &&
          load.ratio / ref.ratio >= 0.75 &&
          load.ratio / ref.ratio <= 1.34 &&
          level(e.id) <= level(base.id) &&
          !isExplosive(e) &&
          isOneSided(e) === isOneSided(base) &&
          (ref.family !== 'jalon' || isRow(e) === isRow(base)) &&
          !isTimedExercise(e) &&
          !isCardioExercise(e) &&
          isExerciseAllowed(e, a.constraints, 'cualquiera', true, a.allowedPlaces, a.protectShoulders)
        );
      })
      .sort(
        (x, y) =>
          Number(a.sessions.has(y.id)) - Number(a.sessions.has(x.id)) || gap(x) - gap(y) || x.id.localeCompare(y.id),
      )[0] ?? null
  );
}

export function applyGymProgression(workout: SuggestedWorkout, a: Args): SuggestedWorkout {
  const list = workout.gym_exercises ?? [];
  const minRir = minRirFor(a.constraints);
  const deload = (a.constraints.codes as string[]).includes('descarga');
  const light = a.constraints.codes.includes('intensidad_moderada') || a.constraints.codes.includes('progresivo');
  const since = addDays(a.date, -RECENT_DAYS);
  const used = new Set(list.map((e) => e.exercise_id));
  const from = addDays(a.date, -HISTORY_DAYS);
  const history = (id: string) =>
    (a.sessions.get(id) ?? []).filter((s, i) => i === 0 || (i < HISTORY_SESSIONS && s.date >= from));
  const recent = (id: string) => (a.sessions.get(id)?.[0]?.date ?? '') >= since;
  const lastSets = (id: string) => (recent(id) ? a.sessions.get(id)![0]!.sets : null);
  const weights = (id: string, place: string) => (a.gear ? weightsFor({ id, place }, a.gear) : undefined);
  let changed = false;

  const dose = (id: string, cat: CatalogExercise | undefined, ex: SuggestedGymExercise) => {
    const base = rangeFor(a.goal, id, cat);
    const range =
      light && base.min < LIGHT_MIN_REPS ? { ...base, min: LIGHT_MIN_REPS, max: Math.max(base.max, 12) } : base;
    const careful = range === CAREFUL;
    const place = cat?.place ?? ex.place ?? 'casa';
    const avail = weights(id, place);
    const past = recent(id) ? withoutDeload(history(id), range, place, deload, avail) : [];
    const resumed = past.length > 0 && past[0] !== a.sessions.get(id)![0];
    const rx = nextGymPrescription({
      goal: a.goal,
      place,
      last: past[0]?.sets ?? null,
      prev: past[1]?.sets,
      holdProgress: a.holdProgress,
      deload,
      range,
      capReps: careful,
      avail,
    });
    const reps = !careful
      ? rx.reps
      : !recent(id)
        ? Math.min(range.max, Math.max(range.min, ex.reps))
        : // Quien venía de una dosis demasiado pesada regresa a una suave.
          Math.min(range.max, rx.weight_kg == null ? Math.max(rx.reps, range.min) : rx.reps);
    return {
      rx,
      fields: {
        sets: scaleGymSets(range.sets, a.durationMin, a.constraints),
        reps,
        rir: Math.max(range.rir, minRir, ex.rir),
        rest_s: range.rest_s,
        weight_kg: rx.weight_kg,
        ...(rx.capped ? { capped: true as const } : {}),
        ...(avail?.length && rx.weight_kg != null ? { exact_weight: true as const } : {}),
        progression_note:
          resumed && rx.progression_note
            ? rx.progression_note.replace(/^La vez pasada/, 'Antes de la descarga')
            : rx.progression_note,
      },
    };
  };
  const swapTo = (cat: CatalogExercise, ex: SuggestedGymExercise, note: string | null): SuggestedGymExercise => {
    used.delete(ex.exercise_id);
    used.add(cat.id);
    const { fields } = dose(cat.id, cat, { ...ex, rir: 0 });
    return {
      exercise_id: cat.id,
      name: cat.name,
      images: cat.images,
      place: cat.place ?? 'casa',
      ...fields,
      progression_note: fields.progression_note ?? note,
    };
  };

  const exercises = list.map((ex): SuggestedGymExercise => {
    const cat = a.catalog.get(ex.exercise_id);
    const place = cat?.place ?? ex.place ?? 'casa';
    if (a.onlyLogged && !recent(ex.exercise_id)) {
      if (!light || ex.reps >= LIGHT_MIN_REPS) return ex;
      changed = true;
      return { ...ex, reps: LIGHT_MIN_REPS };
    }
    changed = true;
    // Planchas: las "reps" son segundos; se conserva la prescripción de la plantilla o de la IA.
    if (isTimedExercise({ id: ex.exercise_id, name: cat?.name ?? ex.name }))
      return { ...ex, place, weight_kg: null, progression_note: null };

    // Peso corporal al tope: se sigue con el siguiente ejercicio, con su propio historial.
    let up: CatalogExercise | undefined;
    for (let id = ex.exercise_id; ;) {
      const next = BODYWEIGHT_UPGRADE[id] ? a.catalog.get(BODYWEIGHT_UPGRADE[id]!) : undefined;
      if (
        !next ||
        used.has(next.id) ||
        !isExerciseAllowed(next, a.constraints, 'cualquiera', true, a.allowedPlaces, a.protectShoulders)
      )
        break;
      const own = a.sessions.get(id)?.[0]?.sets ?? null;
      const atTop = nextGymPrescription({
        goal: a.goal,
        place: a.catalog.get(id)?.place ?? 'casa',
        last: own,
        holdProgress: false,
      }).upgrade_ready;
      if (!atTop || (!recent(next.id) && (a.holdProgress || !recent(id)))) break;
      up = next;
      id = next.id;
    }
    if (up) {
      const own = lastSets(ex.exercise_id);
      return swapTo(
        up,
        ex,
        own ? `La vez pasada ${own.length}×${own[0]!.reps} en ${ex.name} → pasamos a ${up.name}` : null,
      );
    }

    const { rx, fields } = dose(ex.exercise_id, cat, ex);
    const base: SuggestedGymExercise = { ...ex, place, ...fields };
    const range = rangeFor(a.goal, ex.exercise_id, cat);
    const step = WEIGHT_STEP[place];
    if (!cat || range === CAREFUL || step === undefined || !recent(ex.exercise_id)) return base;

    const avail = weights(ex.exercise_id, place);
    const all = withoutDeload(history(ex.exercise_id), range, place, deload, avail);
    const cut = all.findIndex((s, i) => i > 0 && days(s.date, all[i - 1]!.date) > PAUSE_DAYS);
    const stretch = cut < 0 ? all : all.slice(0, cut);
    const kg = weightOf(stretch[0]!);
    if (
      kg <= 0 ||
      rx.weight_kg == null ||
      !isStalled(
        stretch.map((s) => s.sets),
        range,
      )
    )
      return base;

    const lighter = lighterWeight(kg * 0.9, kg, place, avail);
    const { sets: work, best } = mainSets(stretch[0]!.sets);
    const oneRm = work.reduce((sum, s) => sum + e1rmWithRir(s), 0) / work.length;
    /** Con pocos pesos, el anterior puede quedar tan lejos que volver a él borraría el avance: se bajan las repeticiones. */
    const stay = Boolean(avail?.length) && (lighter < kg * MIN_STEP_DOWN || lighter >= kg || best > range.max);
    const drop = (): SuggestedGymExercise =>
      stay
        ? {
            ...base,
            weight_kg: rx.weight_kg,
            reps: Math.max(Math.min(range.min, MIN_HOME_REPS), Math.floor(best * EASED_REPS)),
            progression_note: `Varias sesiones sin avanzar con ${fmt(kg)} kg: menos repeticiones para retomar`,
          }
        : lighter < kg
          ? {
              ...base,
              weight_kg: lighter,
              reps: avail?.length
                ? homeReps(oneRm, lighter, range, avail)
                : Math.min(range.max, Math.max(range.min, best)),
              progression_note: `Varias sesiones sin avanzar con ${fmt(kg)} kg → ${fmt(lighter)} kg para retomar`,
            }
          : base;

    // Ya se bajó una vez por lo mismo y volvió a atascarse sin superar aquel peso.
    const droppedBefore = stretch.some(
      (s, i) =>
        i > 0 &&
        (weightOf(stretch[i - 1]!) < weightOf(s) || (stay && i >= 4)) &&
        weightOf(s) >= kg &&
        isStalled(
          stretch.slice(i).map((x) => x.sets),
          range,
        ),
    );
    if (droppedBefore) {
      const variant = pickVariant(cat, used, a);
      const started =
        variant &&
        a.sessions
          .get(variant.id)
          ?.filter((s) => s.date > stretch[0]!.date)
          .at(-1);
      if (variant && started && days(started.date, a.date) < VARIANT_DAYS) return swapTo(variant, ex, null);
      if (variant && !started && !a.holdProgress)
        return swapTo(variant, ex, `Varias sesiones sin avanzar en ${ex.name} → prueba ${variant.name}`);
    }
    return a.holdProgress ? base : drop();
  });
  if (!changed) return workout;
  return { ...workout, estimated_duration_min: estimateGymMinutes(exercises, a.durationMin), gym_exercises: exercises };
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);
