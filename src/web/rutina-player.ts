import type { SuggestedWorkout } from '../shared/workout-templates';
import { EFFORTS } from './components/EffortPicker';
import { queryDate, todayLocal } from './today';
import type { SoundMode } from './workout-audio';

/** Modelo del reproductor de rutina guiada: tipos, persistencia de sesión y utilidades. */

export type Phase = 'work' | 'rest' | 'summary';
export type LoggedEntry = {
  exercise_id: string;
  name: string;
  reps: string;
  weight_kg: string;
  rir: string;
};

export type Draft = {
  date?: string;
  suggestionId?: string | null;
  workout: SuggestedWorkout;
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
  rirInput: string;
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

export const SOUND_LABEL: Record<SoundMode, string> = {
  voice: 'Voz',
  beeps: 'Pitidos',
  mute: 'Silencio',
};
export const SOUND_ORDER: SoundMode[] = ['voice', 'beeps', 'mute'];

export const n = (v: string) => (v.trim() === '' ? null : Number(v));

export function sessionKeyFor(d: Draft): string {
  const date = d.date ?? queryDate() ?? todayLocal();
  const id = d.workout.template_id || d.workout.title || 'rutina';
  return `brazada.player_state.${date}.${id}`;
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
