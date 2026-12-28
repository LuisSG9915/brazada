import { BREATH_WORDS, type BreathWord } from '../../shared/breath/voice';
import { clipBytesFor } from '../voz-clips';
import { getContext } from '../workout-audio';

/**
 * Voz de la sesión. Los clips quedan decodificados antes de empezar, así cada palabra suena justo al cambiar de
 * fase o no suena: tarde contradiría la pantalla. Nunca recurre a la voz del sistema.
 */
export type BreathVoice = {
  /** Trae los clips al teléfono sin tocar el audio. false si falta alguno. */
  download(): Promise<boolean>;
  /** Los deja listos para sonar. Llamar en el toque de arranque. */
  prepare(): Promise<boolean>;
  /** Milisegundos que dura lo que empezó a sonar; 0 si se calló. */
  say(word: BreathWord, maxMs?: number): number;
  stop(): void;
};

const WORDS: BreathWord[] = Object.values(BREATH_WORDS).map((w) => w.text);
/** Más bajo que en el entreno: acompaña, no manda. */
const GAIN = 0.7;

const all = async (jobs: Promise<unknown>[]): Promise<boolean> =>
  (await Promise.allSettled(jobs)).every((r) => r.status === 'fulfilled');

export function createBreathVoice(): BreathVoice {
  const ready = new Map<BreathWord, AudioBuffer>();
  let playing: AudioBufferSourceNode | null = null;

  const stop = () => {
    try {
      playing?.stop();
    } catch {
      /* ya terminó */
    }
    playing = null;
  };

  return {
    download: () => all(WORDS.map(clipBytesFor)),
    prepare() {
      const ctx = getContext();
      if (!ctx || typeof ctx.decodeAudioData !== 'function') return Promise.resolve(false);
      return all(
        WORDS.filter((w) => !ready.has(w)).map(async (w) => {
          ready.set(w, await ctx.decodeAudioData(await clipBytesFor(w)));
        }),
      );
    },
    say(word, maxMs = Infinity) {
      const ctx = getContext();
      const buffer = ready.get(word);
      if (!ctx || !buffer || ctx.state !== 'running' || buffer.duration * 1000 > maxMs) return 0;
      try {
        stop();
        const volume = ctx.createGain();
        volume.gain.value = GAIN;
        volume.connect(ctx.destination);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(volume);
        source.start();
        playing = source;
        return buffer.duration * 1000;
      } catch {
        return 0;
      }
    },
    stop,
  };
}
