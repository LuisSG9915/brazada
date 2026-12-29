import { isVoiceActive, subscribeVoice } from '../voice-activity';
import type { AudioEngineAdapter } from './types';

/**
 * Tras una voz aislada la música vuelve pronto. Si van seguidas espera más: una repetición típica dura 4 s y, si no,
 * subiría y bajaría en cada número.
 */
const DUCK = { factor: 0.3, downMs: 150, holdMs: 600, runHoldMs: 5000, runGapMs: 8000, upMs: 500 };

export type Ducking = {
  /** El volumen que eligió la persona. Con una voz sonando se aplica al terminar. */
  setBase(volume: number): void;
  /** Con qué volumen debe empezar una pista ahora. */
  volumeNow(): number;
  /** Suelta la música tal como está. */
  detach(): void;
};

/** Baja la música mientras habla cualquier voz. */
export function attachDucking(engine: AudioEngineAdapter, base: number): Ducking {
  let low = false;
  let lastEnd = -Infinity;
  let inRun = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const onVoice = (active: boolean) => {
    clearTimeout(timer);
    if (active) {
      inRun = Date.now() - lastEnd < DUCK.runGapMs;
      if (!low) void engine.setVolume(base * DUCK.factor, DUCK.downMs);
      low = true;
      return;
    }
    lastEnd = Date.now();
    timer = setTimeout(
      () => {
        low = false;
        void engine.setVolume(base, DUCK.upMs);
      },
      inRun ? DUCK.runHoldMs : DUCK.holdMs,
    );
  };

  const off = subscribeVoice(onVoice);
  if (isVoiceActive()) onVoice(true);

  return {
    setBase(volume) {
      base = volume;
      if (!low) void engine.setVolume(base);
    },
    volumeNow: () => (low ? base * DUCK.factor : base),
    detach() {
      off();
      clearTimeout(timer);
    },
  };
}
