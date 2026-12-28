/**
 * «Sugerido ahora»: función pura que elige un protocolo según la hora, el último entreno, el sueño de
 * anoche, el ánimo, el estrés y la energía. Son sugerencias de bienestar, no tratamiento: los motivos no
 * prometen efectos médicos. Nunca sugiere la activación (solo se elige a mano) y todo lo que devuelve
 * lo pueden usar menores.
 */
import type { CatalogPatternId } from './patterns';

export type BreathTrigger = 'manual' | 'post_workout' | 'sleep' | 'sos' | 'night';

export type RecommenderInput = {
  /** Hora local, 0–23. */
  hour: number;
  /** Minutos desde que terminó el último entreno de hoy; null si no hubo o sigue en curso (negativo). */
  minutesSinceWorkout: number | null;
  sleepH: number | null;
  /** Ánimo de hoy, 1–5. */
  mood: number | null;
  /** Estrés del check-in, 1–7 (menos es mejor). */
  stress: number | null;
  energyLevel: 'alta' | 'normal' | 'baja' | null;
};

export type Suggestion = { patternId: CatalogPatternId; minutes: number; trigger: BreathTrigger };
export type Recommendation = Suggestion & {
  reason: string;
  /** Ánimo bajo: junto a la sugerencia se muestra la línea de recursos de apoyo (no la reemplaza). */
  showSupport: boolean;
};

/** Botón SOS: suspiro fisiológico, 90 s = 10 ciclos exactos de 9 s. */
export const SOS: Suggestion = { patternId: 'suspiro', minutes: 1.5, trigger: 'sos' };

export const POST_WORKOUT_WINDOW_MIN = 90;
export const STRESS_HIGH = 6;
export const MOOD_LOW = 2;
export const SHORT_SLEEP_H = 6;

/** Noche: de 21:00 a 4:59, hora local. */
export const isNightHour = (hour: number): boolean => hour >= 21 || hour < 5;

const inRange = (v: number | null, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export function recommend(i: RecommenderInput): Recommendation {
  const stressed = inRange(i.stress, STRESS_HIGH, 7);
  const lowMood = inRange(i.mood, 1, MOOD_LOW);
  if (stressed || lowMood) {
    return {
      ...SOS,
      showSupport: lowMood,
      reason: stressed
        ? 'Se nota tensión hoy. Un suspiro fisiológico de 90 segundos puede ayudarte a soltar.'
        : 'Hoy no ha sido un día fácil. Noventa segundos de respiración lenta pueden acompañarte.',
    };
  }
  if (
    typeof i.minutesSinceWorkout === 'number' &&
    i.minutesSinceWorkout >= 0 &&
    i.minutesSinceWorkout <= POST_WORKOUT_WINDOW_MIN
  ) {
    return {
      patternId: 'bajar',
      minutes: 3,
      trigger: 'post_workout',
      showSupport: false,
      reason: 'Acabas de entrenar. Exhalar más largo que inhalar ayuda a bajar el ritmo.',
    };
  }
  const hour = Number.isFinite(i.hour) ? i.hour : 12;
  if (isNightHour(hour)) {
    return {
      patternId: '478',
      minutes: 3,
      trigger: 'night',
      showSupport: false,
      reason: 'Ya es de noche. Un ritmo largo para ir soltando antes de dormir.',
    };
  }
  if (inRange(i.sleepH, 0.1, SHORT_SLEEP_H - 0.001) && hour < 14) {
    return {
      patternId: 'coherente',
      minutes: 5,
      trigger: 'sleep',
      showSupport: false,
      reason: 'Dormiste poco anoche. Cinco minutos de respiración pausada para arrancar con calma.',
    };
  }
  if (i.energyLevel === 'baja') {
    return {
      patternId: 'suave',
      minutes: 3,
      trigger: 'manual',
      showSupport: false,
      reason: 'Tu energía va baja. Un ratito de respiración suave puede acompañarte.',
    };
  }
  return {
    patternId: 'coherente',
    minutes: 5,
    trigger: 'manual',
    showSupport: false,
    reason: 'Un rato de respiración pausada para equilibrarte.',
  };
}

/** Enlace a la pantalla de respiración con el protocolo ya elegido. `go=1` (solo SOS) empieza la cuenta de inmediato. */
export function breathHref(s: Suggestion, suffix = ''): string {
  const extra = suffix.replace(/^[?&]/, '');
  return `/respiracion?p=${s.patternId}&t=${s.trigger}&m=${s.minutes}${s.trigger === 'sos' ? '&go=1' : ''}${extra ? `&${extra}` : ''}`;
}
