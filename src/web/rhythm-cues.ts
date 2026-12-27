import { clipsFor } from './voz-clips';
import { playGo, playTick, playTone, speakEs, vibrate, type AudioProfile, type SoundMode } from './workout-audio';

/** Velocidad del muñeco que marca el ritmo; `off` deja la animación sin contar. */
export type Tempo = 'off' | 'slow' | 'normal' | 'fast';
export const TEMPO_RATE: Record<Tempo, number> = { off: 1, slow: 0.75, normal: 1, fast: 1.3 };
export const TEMPO_LABEL: Record<Tempo, string> = {
  off: 'Sin conteo',
  slow: 'Lento',
  normal: 'Normal',
  fast: 'Rápido',
};
const TEMPO_KEY = 'brazada.player_tempo';

export function loadTempo(): Tempo {
  try {
    const v = localStorage.getItem(TEMPO_KEY);
    return v && Object.hasOwn(TEMPO_RATE, v) ? (v as Tempo) : 'normal';
  } catch {
    return 'normal';
  }
}
export function saveTempo(t: Tempo): void {
  try {
    localStorage.setItem(TEMPO_KEY, t);
  } catch {
    /* sin almacenamiento */
  }
}

export const TWO_MORE = 'Dos más.';
export const CHANGE_SIDE = 'Cambia de lado.';
/** Con menos repeticiones, «dos más» llegaría casi al empezar. */
const MIN_FOR_TWO_MORE = 5;
export const isTwoMore = (rep: number, target: number) => target >= MIN_FOR_TWO_MORE && rep === target - 2;

/** Frases que dirá la cuenta, para descargarlas antes. */
export const rhythmPhrases = (target: number): string[] => [
  ...Array.from({ length: Math.max(0, target) }, (_, i) => String(i + 1)),
  TWO_MORE,
  CHANGE_SIDE,
];

/** La cuenta se dice con voz solo si están todos sus números: mezclar dos voces o voz y tonos confunde. */
export const canSayCount = (target: number) =>
  Array.from({ length: target }, (_, i) => clipsFor(String(i + 1))).every(Boolean);

/** Menos que esto y un número pisa al siguiente. */
const MIN_SPOKEN_S = 1.5;

/** Aviso de una repetición completa: voz o tono, nunca los dos, y una sola vibración. */
export function repCue(rep: number, target: number, repSeconds: number, mode: SoundMode, profile: AudioProfile): void {
  if (rep >= target) {
    playGo(mode, profile);
    return;
  }
  if (mode === 'mute') {
    vibrate(35);
    return;
  }
  if (mode === 'voice' && repSeconds >= MIN_SPOKEN_S && canSayCount(target)) {
    const two = isTwoMore(rep, target) && clipsFor(TWO_MORE) != null;
    vibrate(two ? [60, 50, 60] : 35);
    speakEs(two ? TWO_MORE : String(rep), mode, profile);
    return;
  }
  if (profile === 'pool') {
    playTick(mode, profile);
    return;
  }
  vibrate(35);
  playTone(isTwoMore(rep, target) ? 880 : 560, 70);
}

export function sideCue(mode: SoundMode, profile: AudioProfile): void {
  playGo(mode, profile);
  speakEs(CHANGE_SIDE, mode, profile);
}

/** «3, 2, 1» antes de la serie; el 0 es la salida. Tono y número, igual que al final del descanso: si la voz falla, queda el tono. */
export function countInCue(left: number, mode: SoundMode, profile: AudioProfile): void {
  if (left <= 0) {
    playGo(mode, profile);
    return;
  }
  playTick(mode, profile);
  speakEs(String(left), mode, profile);
}
