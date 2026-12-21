import manifestJson from './voz-manifest.json';

const manifest: Record<string, string> = manifestJson;
const clip = (key: string): string | null => (Object.hasOwn(manifest, key) ? `/voz/${manifest[key]}` : null);

/** Cambia con cada frase o silencio: lo que siga cargando de antes ya no suena. */
let generation = 0;
let playing: AudioBufferSourceNode[] = [];

export function clipsFor(text: string): string[] | null {
  const whole = clip(text);
  if (whole) return [whole];
  const parts = /^(Descansa \d+ segundos\.) (Sigue .+)$/.exec(text);
  if (!parts) return null;
  const a = clip(parts[1]);
  const b = clip(parts[2]);
  return a && b ? [a, b] : null;
}

export function stopClips(): void {
  generation += 1;
  for (const source of playing) {
    try { source.stop(); } catch { /* ya terminó */ }
  }
  playing = [];
}

export function playClips(ctx: AudioContext, urls: string[], gain: number, onFail: () => void): void {
  const mine = generation;
  const load = async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`clip ${res.status}`);
    return ctx.decodeAudioData(await res.arrayBuffer());
  };
  void (async () => {
    try {
      if (ctx.state === 'suspended') await ctx.resume();
      const buffers = await Promise.all(urls.map(load));
      if (mine !== generation) return;
      const volume = ctx.createGain();
      volume.gain.value = gain;
      volume.connect(ctx.destination);
      let at = ctx.currentTime;
      for (const buffer of buffers) {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(volume);
        source.start(at);
        playing.push(source);
        at += buffer.duration;
      }
    } catch {
      if (mine === generation) onFail();
    }
  })();
}
