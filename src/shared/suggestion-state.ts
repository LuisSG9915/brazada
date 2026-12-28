import { needsLowImpact } from './combined-session';
import type { PainEntry } from './pain';
import {
  deriveReadinessAndConstraints,
  type ConstraintCode,
  type DerivedConstraints,
  type ReadinessSummary,
} from './readiness';
import {
  isExerciseAllowed,
  isJumpExercise,
  swimBlockIssue,
  type CatalogExercise,
  type SuggestedWorkout,
} from './workout-templates';

/** Estado con que se armó una rutina. */
export type DayState = { readiness: ReadinessSummary; constraints: DerivedConstraints };
export type UnsafeItems = { exercise_ids: string[]; swim_blocks: number[] };

/** Límites que salen de lo que la persona anota (dolor, cansancio, perfil, entrenos de hoy): cambian la rutina en los dos sentidos. */
const NOTED_CODES = [
  'sin_paletas',
  'sin_mariposa',
  'pull_limitado',
  'sin_empuje_hombro',
  'prehab_hombro',
  'sin_pecho_patada_fuerte',
  'sin_impacto_pierna',
  'sin_carga_axial',
  'cuello_sensible',
  'cuidar_cuello',
  'dolor_general',
  'dolor_fuerte',
  'cansancio',
  'cuidar_muneca',
  'cuidar_codo',
  'cuidar_cadera',
  'intensidad_moderada',
  'sin_acostarse',
  'bajo_impacto',
  'progresivo',
  'entreno_hoy',
  'entreno_fuerte_hoy',
] as const;
function tiredness(r: ReadinessSummary): number {
  if (r.sleep_h != null && r.sleep_h < 5 && r.hooper != null && r.hooper >= 22) return 2;
  return (r.sleep_h != null && r.sleep_h < 6) || (r.hooper != null && r.hooper >= 20) ? 1 : 0;
}
/** Lo anotado que de verdad limita algo; una molestia que no cambia ningún límite no aparece. */
function notedLimits({ readiness, constraints }: DayState): string[] {
  const low = needsLowImpact(readiness, constraints);
  return [
    ...NOTED_CODES.filter((c) => constraints.codes.includes(c)),
    ...(low === 'dolor_pierna' || low === 'dolor_espalda' || low === 'dolor' ? ['sin_saltos'] : []),
  ];
}
const known = (s: Partial<DayState> | null | undefined): s is DayState =>
  Boolean(s?.readiness && Array.isArray(s.readiness.pain) && Array.isArray(s.constraints?.codes));
const adds = (before: readonly string[], now: readonly string[]) => now.some((x) => !before.includes(x));

/** Algún límite quedó más estricto. Que se aflojen no cuenta: los datos del reloj van y vienen durante el día. */
function tighter(before: DerivedConstraints, now: DerivedConstraints): boolean {
  return (
    now.rpe_max < before.rpe_max ||
    now.volume_factor < before.volume_factor ||
    adds(
      before.codes,
      now.codes.filter((c) => c !== 'recarga_carbs'),
    )
  );
}

/** ¿Cambió algo que obliga a rehacer la rutina? Sin estado guardado no se supone nada. */
export function stateChanged(before: Partial<DayState> | null | undefined, now: DayState): boolean {
  if (!known(before)) return false;
  return (
    notedLimits(before).join() !== notedLimits(now).join() ||
    tiredness(before.readiness) !== tiredness(now.readiness) ||
    tighter(before.constraints, now.constraints)
  );
}

/** ¿La persona anotó algo que limita más (dolor, sueño, cansancio, perfil u otro entreno hoy) que al armarla? */
export const checkinWorsened = (before: Partial<DayState> | null | undefined, now: DayState): boolean =>
  known(before) &&
  (adds(notedLimits(before), notedLimits(now)) || tiredness(now.readiness) > tiredness(before.readiness));

/** Igual, contando también los límites por carga y reloj. */
export const stateWorsened = (before: Partial<DayState> | null | undefined, now: DayState): boolean =>
  known(before) && (checkinWorsened(before, now) || tighter(before.constraints, now.constraints));

/** ¿Alguno de los entrenos registrados ese día es el que se sugirió? */
export function isSuggestionDone(
  w: SuggestedWorkout,
  rows: readonly { kind?: unknown; activity?: unknown }[],
): boolean {
  if (w.kind === 'walk' || w.kind === 'sport') {
    const activity = w.kind === 'walk' ? 'caminata' : w.sport?.activity;
    return rows.some((r) => r.activity === activity);
  }
  const kind = w.kind === 'coach' ? (w.coach?.activity === 'natacion' ? 'swim' : 'gym') : w.kind;
  return kind !== 'rest' && rows.some((r) => r.kind === kind);
}

/** ¿Se registró hoy esta misma rutina de pesas o alberca? Se compara el nombre, que los reproductores guardan recortado a 120. */
export function isRoutineLogged(w: SuggestedWorkout, rows: readonly { kind?: unknown; title?: unknown }[]): boolean {
  const title = w.title.slice(0, 120);
  return (w.kind === 'gym' || w.kind === 'swim') && rows.some((r) => r.kind === w.kind && r.title === title);
}

/** Partes de una rutina ya armada que hoy no convienen. */
export function unsafeItems(
  w: SuggestedWorkout,
  readiness: ReadinessSummary,
  constraints: DerivedConstraints,
  catalog: CatalogExercise[],
): UnsafeItems {
  const byId = new Map(catalog.map((e) => [e.id, e]));
  const noJumps = needsLowImpact(readiness, constraints) != null;
  const items = [
    ...(w.warmup_block?.exercises ?? []),
    ...(w.gym_exercises ?? []),
    ...(w.cardio_block ? [w.cardio_block] : []),
  ];
  const bad = items.filter(({ exercise_id, name }) => {
    const ex = byId.get(exercise_id);
    return (
      (noJumps && isJumpExercise({ id: exercise_id, name })) || (ex != null && !isExerciseAllowed(ex, constraints))
    );
  });
  const codes = new Set<string>(constraints.codes);
  return {
    exercise_ids: [...new Set(bad.map((e) => e.exercise_id))],
    swim_blocks: (w.swim_blocks ?? []).flatMap((b, i) => (swimBlockIssue(b, codes) ? [i] : [])),
  };
}

/** Tope de cada límite que el teléfono no puede calcular; los mismos valores con que los pone el servidor. */
const SERVER_CAPS: Partial<Record<ConstraintCode, { volume: number; rpe: number }>> = {
  descarga: { volume: 0.6, rpe: 6 },
  deuda_sueno: { volume: 0.85, rpe: 6 },
  acwr_alto: { volume: 0.75, rpe: 7 },
  monotonia_alta: { volume: 0.9, rpe: 7 },
  recarga_carbs: { volume: 0.85, rpe: 7 },
};
/** Las señales del reloj solo dejan una nota. */
const NOTE_CAP = { volume: 0.85, rpe: 6 };

/** Límites guardados sin lo que venía de un dolor que ya bajó; lo que anota la persona se vuelve a calcular aparte. */
export function withoutPain(c: DerivedConstraints, pain: readonly PainEntry[]): DerivedConstraints {
  const { constraints: own } = deriveReadinessAndConstraints({
    date: '2000-01-01',
    wellness: { pain_regions: JSON.stringify(pain) },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  const codes = c.codes.filter((x) => !own.codes.includes(x));
  const caps = [...codes.flatMap((x) => SERVER_CAPS[x] ?? []), ...(c.biofeedback_notes?.length ? [NOTE_CAP] : [])];
  return {
    ...c,
    codes,
    labels_es: c.labels_es.filter((x) => !own.labels_es.includes(x)),
    volume_factor: Math.min(1, ...caps.map((x) => x.volume)),
    rpe_max: Math.min(9, ...caps.map((x) => x.rpe)),
  };
}

export const hasUnsafe = (u: UnsafeItems): boolean => u.exercise_ids.length + u.swim_blocks.length > 0;
