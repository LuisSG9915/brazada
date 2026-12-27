import { isTimedExercise } from '../shared/progression';
import type { SuggestedGymExercise, SuggestedWorkout, TimedExercise } from '../shared/workout-templates';
import { EFFORTS } from './components/EffortPicker';
import { localDb } from './db/local';
import { queryDate, todayLocal } from './today';
import type { HrStats } from './heart-rate';
import type { SoundMode } from './workout-audio';

/** Modelo del reproductor de rutina guiada: tipos, persistencia de sesión y utilidades. */

export type Phase = 'work' | 'rest' | 'summary';
export type TimedBlock = 'calentamiento' | 'cardio' | 'intervalo';
/** Paso del reproductor. En los bloques cronometrados, `reps` son los segundos de trabajo. */
export type PlayerStep = SuggestedGymExercise & { block?: TimedBlock };
export type LoggedEntry = {
  exercise_id: string;
  name: string;
  reps: string;
  weight_kg: string;
  rir: string;
  block?: TimedBlock;
  /** Segundos hechos; solo en bloques cronometrados. */
  duration_s?: number;
  /** Intervalos recetados; solo en cardio. */
  rounds?: number;
  /** Ronda del bloque (base 0): al volver atrás solo se quita el registro de esa ronda. */
  round?: number;
  /** Superserie: 0 si es el primero de la pareja, 1 si es el segundo; `round` dice la vuelta. */
  slot?: number;
  /** Peso elegido para la siguiente serie de este ejercicio, en la unidad de la pantalla. No se guarda. */
  next_weight?: string;
};

export type Draft = {
  date?: string;
  suggestionId?: string | null;
  /** Sesión de un programa: el id del entreno marca cuál se hizo. */
  program?: { planId: string; session: number };
  workout: SuggestedWorkout;
  /** Series quitadas al saltar un ejercicio de una superserie: siguen contando para dar por hecha la sesión. */
  skipped_sets?: number;
  /** Series que la persona agregó, por ejercicio: no cuentan para dar por hecha la sesión del programa. */
  added?: Record<string, number>;
};

export type AwayLeg = { endAtMs: number; savedAtMs: number };
/**
 * Tramos contados por hora mientras la app estuvo dormida, y cómo quedar si no se hicieron: tramo, segundos que le faltaban y
 * tiempo de sesión al dormirse. Se muestra hasta el siguiente registro (`at`). `unseen`: se contaron con la pantalla oculta.
 */
export type CaughtLegs = {
  legs: number;
  at: number;
  logged: LoggedEntry[];
  exIdx: number;
  left: number;
  elapsedMs: number;
  unseen: boolean;
};

export type PersistedPlayerState = {
  phase: Phase;
  exIdx: number;
  setIdx: number;
  paused: boolean;
  startedAtMs: number | null;
  /** Inicio real de la sesión (no se reinicia al pausar/reanudar). */
  sessionStartedAtMs?: number | null;
  elapsedBaseMs: number;
  logged: LoggedEntry[];
  repsInput: string;
  weightInput: string;
  /** Peso elegido en el descanso para la serie que sigue. */
  nextWeight?: string | null;
  /** Series de aproximación marcadas del ejercicio actual. */
  rampDone?: number[];
  /** Pulso acumulado de la sesión. */
  hr?: HrStats;
  timedRunning: boolean;
  /** Lado en curso de un ejercicio que se aguanta por cada lado. */
  timedSide?: 1 | 2;
  /** Segundos aguantados en el primer lado. */
  firstSide?: number | null;
  timedLeft: number;
  timedEndAtMs: number | null;
  restLeft: number;
  restTotal: number;
  restEndAtMs: number | null;
  durationMin: string;
  rpe: number | null;
  notes: string;
  /** Pantalla desde la que se llegó al resumen, para poder regresar. */
  summaryFrom?: 'work' | 'rest';
  /** La app se cerró con un tramo de carrera en marcha: falta preguntar si la persona siguió. */
  awayLeg?: AwayLeg | null;
  caught?: CaughtLegs | null;
};

/** Formato anterior: el avance vivía en sessionStorage y no sobrevivía al cierre de la app. Solo se lee. */
export const PLAYER_STATE_PREFIX = 'brazada.player_state.';

/** Rutina guiada a medias. Va con su propia copia de la sesión: `workout_draft` lo reescriben otras pantallas. */
export const ACTIVE_KEY = 'player:active';
export type ActiveRoutine = { draft: Draft; state: PersistedPlayerState; savedAtMs: number };

export const SOUND_LABEL: Record<SoundMode, string> = {
  voice: 'Voz',
  beeps: 'Pitidos',
  mute: 'Silencio',
};
export const SOUND_ORDER: SoundMode[] = ['voice', 'beeps', 'mute'];

export const n = (v: string) => (v.trim() === '' ? null : Number(v));

/** Calentamiento, pesas y cardio en un solo recorrido. Sin bloques son los ejercicios tal cual. */
export function playerSteps(w: SuggestedWorkout): PlayerStep[] {
  const step = (block: TimedBlock, e: TimedExercise, sets: number): PlayerStep => ({
    exercise_id: e.exercise_id,
    name: e.name,
    images: e.images,
    place: e.place,
    sets,
    reps: e.work_s,
    rir: 0,
    rest_s: e.rest_s,
    block,
    ...(e.notes ? { notes: e.notes } : {}),
  });
  if (w.interval_steps) return w.interval_steps.map((e) => step('intervalo', e, 1));
  return [
    ...(w.warmup_block?.exercises ?? []).map((e) => step('calentamiento', e, 1)),
    ...(w.gym_exercises ?? []),
    ...(w.cardio_block
      ? [
          {
            ...step('cardio', w.cardio_block, w.cardio_block.rounds),
            progression_note: w.cardio_block.progression_note,
          },
        ]
      : []),
  ];
}

export const isTimedStep = (s: PlayerStep): boolean =>
  Boolean(s.block) || isTimedExercise({ id: s.exercise_id, name: s.name });
/** El mismo ejercicio puede estar en el calentamiento y en las pesas: son pasos distintos. */
export const isSameStep = (a: Pick<LoggedEntry, 'exercise_id' | 'block'>, b: PlayerStep): boolean =>
  a.exercise_id === b.exercise_id && a.block === b.block;

/** «Serie 2 de 4», «Intervalo 3 de 8» o «Paso 1 de 5». */
export function stepLabel(steps: PlayerStep[], exIdx: number, setIdx: number): string {
  const s = steps[exIdx];
  if (s.block === 'intervalo') return `Tramo ${exIdx + 1} de ${steps.length}`;
  if (s.block === 'cardio') return `Intervalo ${setIdx + 1} de ${s.sets}`;
  if (s.block === 'calentamiento')
    return `Paso ${exIdx + 1} de ${steps.filter((x) => x.block === 'calentamiento').length}`;
  return `Serie ${setIdx + 1} de ${s.sets}`;
}

/** «6 series, 5 pasos de calentamiento y 8 intervalos». */
export function loggedSummary(logged: LoggedEntry[]): string {
  const count = (b: TimedBlock | undefined, one: string, many: string) => {
    const c = logged.filter((l) => l.block === b).length;
    return c === 0 && b ? null : `${c} ${c === 1 ? one : many}`;
  };
  // Correr y caminar por tramos no lleva series.
  const legs = count('intervalo', 'tramo', 'tramos');
  if (legs) return legs;
  return new Intl.ListFormat('es', { type: 'conjunction' }).format(
    [
      count(undefined, 'serie', 'series'),
      count('calentamiento', 'paso de calentamiento', 'pasos de calentamiento'),
      count('cardio', 'intervalo', 'intervalos'),
    ].filter((x): x is string => x !== null),
  );
}

export function sessionKeyFor(d: Draft): string {
  const date = d.date ?? queryDate() ?? todayLocal();
  const id = d.workout.template_id || d.workout.title || 'rutina';
  const { warmup_block: warm, cardio_block: cardio } = d.workout;
  // Con bloques cambia el significado de exIdx: una sesión guardada sin ellos caería en otro ejercicio.
  const blocks =
    warm || cardio
      ? `.${(warm?.exercises ?? []).map((e) => e.exercise_id).join('+')}|${cardio ? `${cardio.exercise_id}x${cardio.rounds}x${cardio.work_s}` : ''}`
      : '';
  return `${PLAYER_STATE_PREFIX}${date}.${id}${blocks}`;
}

function validState(v: unknown): v is PersistedPlayerState {
  const p = v as Partial<PersistedPlayerState> | null;
  return (
    !!p &&
    typeof p === 'object' &&
    Array.isArray(p.logged) &&
    typeof p.exIdx === 'number' &&
    typeof p.setIdx === 'number' &&
    (p.phase === 'work' || p.phase === 'rest' || p.phase === 'summary')
  );
}

/** Avance guardado por versiones anteriores. */
export function readPersistedState(key: string): PersistedPlayerState | null {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    return validState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** ¿La sesión se hace en el reproductor de rutina? La alberca tiene el suyo. */
export const isGuided = (w?: SuggestedWorkout | null): boolean =>
  Boolean(w?.interval_steps?.length || (w?.kind === 'gym' && w.gym_exercises?.length));

export async function readActive(): Promise<ActiveRoutine | null> {
  const row = (await localDb.meta.get(ACTIVE_KEY))?.value as Partial<ActiveRoutine> | undefined;
  if (!row?.draft || !isGuided(row.draft.workout) || !validState(row.state) || typeof row.savedAtMs !== 'number')
    return null;
  const { exIdx, setIdx } = row.state;
  return exIdx >= 0 && setIdx >= 0 && exIdx < playerSteps(row.draft.workout).length ? (row as ActiveRoutine) : null;
}

export async function writeActive(row: ActiveRoutine): Promise<void> {
  await localDb.meta.put({ key: ACTIVE_KEY, value: row });
}

export async function clearActive(): Promise<void> {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PLAYER_STATE_PREFIX)) sessionStorage.removeItem(k);
  } catch {
    // sin almacenamiento de sesión
  }
  await localDb.meta.delete(ACTIVE_KEY);
}

/**
 * Deja la rutina en pausa tal como estaba en `savedAtMs`: el tiempo con la app cerrada no es entreno
 * y una plancha en marcha no se da por hecha. El descanso sí siguió corriendo.
 */
export function freezeState(s: PersistedPlayerState, savedAtMs: number, now: number): PersistedPlayerState {
  if (s.paused || s.phase === 'summary') return s;
  const left = (end: number | null, at: number, fallback: number) =>
    end != null ? Math.max(0, Math.ceil((end - at) / 1000)) : fallback;
  return {
    ...s,
    paused: true,
    elapsedBaseMs: (s.elapsedBaseMs || 0) + (s.startedAtMs != null ? Math.max(0, savedAtMs - s.startedAtMs) : 0),
    timedLeft: s.timedRunning ? left(s.timedEndAtMs, savedAtMs, s.timedLeft) : s.timedLeft,
    restLeft: s.phase === 'rest' ? left(s.restEndAtMs, now, s.restLeft) : s.restLeft,
    startedAtMs: null,
    timedEndAtMs: null,
    restEndAtMs: null,
  };
}

/** Registro de un paso cronometrado con los segundos hechos, aunque se haya cortado. */
export const blockEntry = (step: PlayerStep, setIdx: number, doneSec: number): LoggedEntry => ({
  exercise_id: step.exercise_id,
  name: step.name,
  reps: '',
  weight_kg: '',
  rir: '',
  block: step.block,
  duration_s: doneSec,
  round: setIdx,
  ...(step.block === 'cardio' ? { rounds: step.sets } : {}),
});

/**
 * Tramos de carrera vencidos en `now`, cada uno contado desde el fin del anterior y no desde que la app despertó.
 * `endAtMs` es el fin del tramo que toca; null si ya terminaron todos, y entonces `finishedAtMs` dice cuándo.
 */
export function catchUpLegs(steps: PlayerStep[], exIdx: number, endAtMs: number, now: number) {
  const entries: LoggedEntry[] = [];
  let at = exIdx,
    end = endAtMs;
  while (end <= now) {
    entries.push(blockEntry(steps[at]!, 0, steps[at]!.reps));
    const next = steps[at + 1];
    if (!next) return { entries, exIdx: at, endAtMs: null, finishedAtMs: end };
    at += 1;
    end += next.reps * 1000;
  }
  return { entries, exIdx: at, endAtMs: end, finishedAtMs: null };
}

/** Tramo de carrera que estaba en marcha en `state`, guardado en `savedAtMs`: al reabrir hay que preguntar si la persona siguió. */
export function awayLegOf(draft: Draft, state: PersistedPlayerState, savedAtMs: number): AwayLeg | null {
  const running =
    !state.paused &&
    state.phase === 'work' &&
    state.timedRunning &&
    state.timedEndAtMs != null &&
    playerSteps(draft.workout)[state.exIdx]?.block === 'intervalo';
  return running ? { endAtMs: state.timedEndAtMs!, savedAtMs } : (state.awayLeg ?? null);
}

/** La misma rutina, abierta en su resumen para guardar lo hecho. */
export function asSummary(row: ActiveRoutine, now = Date.now()): ActiveRoutine {
  if (row.state.phase === 'summary') return row;
  const s = freezeState(row.state, row.savedAtMs, now);
  const step = playerSteps(row.draft.workout)[s.exIdx];
  // Un tramo o intervalo cortado cuenta por lo que se hizo.
  const doneSec = s.phase === 'work' && step?.block ? Math.max(0, step.reps - s.timedLeft) : 0;
  return {
    ...row,
    savedAtMs: now,
    state: {
      ...s,
      phase: 'summary',
      paused: false,
      timedRunning: false,
      ...(doneSec > 0 ? { logged: [...s.logged, blockEntry(step!, s.setIdx, doneSec)], restLeft: 0 } : {}),
      summaryFrom: s.phase === 'rest' || doneSec > 0 ? 'rest' : 'work',
      awayLeg: awayLegOf(row.draft, row.state, row.savedAtMs),
      durationMin: String(Math.max(1, Math.round(s.elapsedBaseMs / 60_000))),
    },
  };
}

/** ¿Hizo al menos el 70 % de lo que pedía la sesión? Lo agregado no suma, ni a lo hecho ni a lo pedido. */
export function sessionDone(d: Pick<Draft, 'workout' | 'skipped_sets' | 'added'>, logged: LoggedEntry[]): boolean {
  const steps = playerSteps(d.workout);
  const key = (s: Pick<LoggedEntry, 'exercise_id' | 'block'>) => `${s.block ?? ''}|${s.exercise_id}`;
  const asked = new Map<string, number>();
  for (const s of steps) asked.set(key(s), (asked.get(key(s)) ?? 0) + s.sets);
  for (const [id, n] of Object.entries(d.added ?? {}))
    if (asked.has(`|${id}`)) asked.set(`|${id}`, Math.max(0, asked.get(`|${id}`)! - n));
  // Lo hecho de un ejercicio que se cambió a media superserie también vale.
  const done = [...new Set(logged.map(key))].reduce(
    (sum, k) => sum + Math.min(logged.filter((l) => key(l) === k).length, asked.get(k) ?? Infinity),
    0,
  );
  return done >= 0.7 * ([...asked.values()].reduce((a, b) => a + b, 0) + (d.skipped_sets ?? 0));
}

export const continueHref = (d: Draft): string =>
  `/entreno/guiado?continuar=1${d.date && d.date !== todayLocal() ? `&date=${d.date}` : ''}`;

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function nearestEffort(rpe: number): number {
  let best = EFFORTS[0].rpe;
  for (const e of EFFORTS) {
    if (Math.abs(e.rpe - rpe) < Math.abs(best - rpe)) best = e.rpe;
  }
  return best;
}
