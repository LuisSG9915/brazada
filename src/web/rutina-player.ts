import { isTimedExercise } from '../shared/progression';
import type { SuggestedGymExercise, SuggestedWorkout, TimedExercise } from '../shared/workout-templates';
import { EFFORTS } from './components/EffortPicker';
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
  timedLeft: number;
  timedEndAtMs: number | null;
  restLeft: number;
  restTotal: number;
  restEndAtMs: number | null;
  durationMin: string;
  rpe: number | null;
  notes: string;
};

export const PLAYER_STATE_PREFIX = 'brazada.player_state.';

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
    exercise_id: e.exercise_id, name: e.name, images: e.images, place: e.place, sets, reps: e.work_s, rir: 0, rest_s: e.rest_s,
    block, ...(e.notes ? { notes: e.notes } : {}),
  });
  if (w.interval_steps) return w.interval_steps.map((e) => step('intervalo', e, 1));
  return [
    ...(w.warmup_block?.exercises ?? []).map((e) => step('calentamiento', e, 1)),
    ...(w.gym_exercises ?? []),
    ...(w.cardio_block ? [{ ...step('cardio', w.cardio_block, w.cardio_block.rounds), progression_note: w.cardio_block.progression_note }] : []),
  ];
}

export const isTimedStep = (s: PlayerStep): boolean => Boolean(s.block) || isTimedExercise({ id: s.exercise_id, name: s.name });
/** El mismo ejercicio puede estar en el calentamiento y en las pesas: son pasos distintos. */
export const isSameStep = (a: Pick<LoggedEntry, 'exercise_id' | 'block'>, b: PlayerStep): boolean =>
  a.exercise_id === b.exercise_id && a.block === b.block;

/** «Serie 2 de 4», «Intervalo 3 de 8» o «Paso 1 de 5». */
export function stepLabel(steps: PlayerStep[], exIdx: number, setIdx: number): string {
  const s = steps[exIdx];
  if (s.block === 'intervalo') return `Tramo ${exIdx + 1} de ${steps.length}`;
  if (s.block === 'cardio') return `Intervalo ${setIdx + 1} de ${s.sets}`;
  if (s.block === 'calentamiento') return `Paso ${exIdx + 1} de ${steps.filter((x) => x.block === 'calentamiento').length}`;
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
  return new Intl.ListFormat('es', { type: 'conjunction' }).format([
    count(undefined, 'serie', 'series'), count('calentamiento', 'paso de calentamiento', 'pasos de calentamiento'), count('cardio', 'intervalo', 'intervalos'),
  ].filter((x): x is string => x !== null));
}

export function sessionKeyFor(d: Draft): string {
  const date = d.date ?? queryDate() ?? todayLocal();
  const id = d.workout.template_id || d.workout.title || 'rutina';
  const { warmup_block: warm, cardio_block: cardio } = d.workout;
  // Con bloques cambia el significado de exIdx: una sesión guardada sin ellos caería en otro ejercicio.
  const blocks = warm || cardio
    ? `.${(warm?.exercises ?? []).map((e) => e.exercise_id).join('+')}|${cardio ? `${cardio.exercise_id}x${cardio.rounds}x${cardio.work_s}` : ''}`
    : '';
  return `${PLAYER_STATE_PREFIX}${date}.${id}${blocks}`;
}

export function readPersistedState(key: string): PersistedPlayerState | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedPlayerState>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.logged)) return null;
    if (typeof parsed.exIdx !== 'number' || typeof parsed.setIdx !== 'number') return null;
    if (parsed.phase !== 'work' && parsed.phase !== 'rest' && parsed.phase !== 'summary') return null;
    return parsed as PersistedPlayerState;
  } catch {
    return null;
  }
}

export function writePersistedState(key: string, state: PersistedPlayerState): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(state));
  } catch {
    // sessionStorage no disponible o lleno
  }
}

export function clearPersistedState(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignorar
  }
}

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
