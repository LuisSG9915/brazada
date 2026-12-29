import { MOTIVATION, MOTIVATION_GAP_MS, pickPhrase, type Moment } from '../shared/motivation';
import { isVoiceActive, subscribeVoice } from './voice-activity';
import { clipsFor, playCue, prefetchClips } from './voz-clips';
import { getContext } from './workout-audio';

const KEY = 'brazada.player_motivation';
export const MOTIVATION_PHRASES: string[] = Object.values(MOTIVATION).flat();

/** Están grabadas todas: nunca las dice la voz del sistema. */
export const motivationReady = (): boolean => MOTIVATION_PHRASES.every((p) => clipsFor(p) != null);

export function loadMotivation(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
export function saveMotivation(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* sin almacenamiento */
  }
}

/** Corre `fn` cuando lleve `delayMs` sin voces. Si en `withinMs` no hubo silencio, desiste. Devuelve cómo cancelarlo. */
export function whenQuiet(fn: () => void, delayMs: number, withinMs: number): () => void {
  const deadline = Date.now() + withinMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onVoice = (active: boolean) => {
    clearTimeout(timer);
    if (active) return;
    if (Date.now() > deadline) {
      off();
      return;
    }
    timer = setTimeout(() => {
      off();
      fn();
    }, delayMs);
  };
  const off = subscribeVoice(onVoice);
  onVoice(isVoiceActive());
  return () => {
    off();
    clearTimeout(timer);
  };
}

const RESUME_WAIT_MS = 500;
/** Más tarde que esto, la frase de esfuerzo pisaría el número siguiente. */
const EFFORT_LATE_MS = 400;
/** El descanso pregunta cuatro veces por segundo: si el clip no llega, se espera antes de volver a pedirlo. */
const RETRY_MS = 5000;

export type Motivator = {
  /** Dice una frase si cabe. false si se calló. */
  say(moment: Moment): Promise<boolean>;
  newSet(): void;
  newRest(): void;
};

/** Voz motivadora: la de menor prioridad. Cualquier otra voz la calla o la corta. */
export function createMotivator(allowed: () => boolean, now = Date.now, random = Math.random): Motivator {
  const last: Partial<Record<Moment, string>> = {};
  const used = { esfuerzo: false, descanso: false };
  let lastAt = -Infinity;
  let retryAt = -Infinity;
  let busy = false;

  const fits = (moment: Moment) =>
    allowed() &&
    !isVoiceActive() &&
    (moment === 'arranque' || moment === 'cierre' || (!used[moment] && now() - lastAt >= MOTIVATION_GAP_MS));

  const attempt = async (moment: Moment): Promise<boolean> => {
    const phrase = pickPhrase(moment, last[moment] ?? null, random());
    const url = clipsFor(phrase)?.[0];
    const ctx = getContext();
    if (!url || !ctx) return false;
    const asked = now();
    // Sin un toque previo, `resume()` puede quedar pendiente para siempre.
    if (ctx.state !== 'running')
      await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, RESUME_WAIT_MS))]);
    if ((ctx.state as AudioContextState) !== 'running') return false;
    // Si otra voz habló mientras bajaba el clip, el momento ya pasó.
    let interrupted = false;
    const off = subscribeVoice(() => (interrupted = true));
    await prefetchClips([phrase]);
    off();
    if (interrupted) return false;
    if (moment === 'esfuerzo' && now() - asked > EFFORT_LATE_MS) return false;
    if (!fits(moment)) return false;
    if ((await playCue(ctx, url, 1, true)) === 0) {
      retryAt = now() + RETRY_MS;
      return false;
    }
    last[moment] = phrase;
    if (moment === 'esfuerzo' || moment === 'descanso') {
      used[moment] = true;
      lastAt = now();
    }
    return true;
  };

  return {
    async say(moment) {
      if (busy || now() < retryAt || !fits(moment)) return false;
      busy = true;
      try {
        return await attempt(moment);
      } finally {
        busy = false;
      }
    },
    newSet() {
      used.esfuerzo = false;
    },
    newRest() {
      used.descanso = false;
    },
  };
}
