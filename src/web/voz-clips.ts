import { beginVoice, isVoiceActive } from './voice-activity';
import manifestJson from './voz-manifest.json';

const manifest: Record<string, string> = manifestJson;
const clip = (key: string): string | null => (Object.hasOwn(manifest, key) ? `/voz/${manifest[key]}` : null);

/** Cambia con cada frase o silencio: lo que siga cargando de antes ya no suena. */
let generation = 0;
let playing: AudioBufferSourceNode[] = [];
/** Cuándo termina lo último que se programó, en el reloj del audio. */
let busyUntil = 0;
/** Cómo dar por terminada cada voz pedida o sonando. */
let endings: (() => void)[] = [];
const track = (maxMs?: number) => {
  const end = beginVoice(maxMs);
  endings.push(end);
  return () => {
    end();
    endings = endings.filter((e) => e !== end);
  };
};

export function clipsFor(text: string): string[] | null {
  const whole = clip(text);
  if (whole) return [whole];
  const parts = /^(Descansa \d+ segundos\.) (Sigue .+)$/.exec(text);
  if (!parts) return null;
  const a = clip(parts[1]);
  const b = clip(parts[2]);
  return a && b ? [a, b] : null;
}

/** Los clips no van en la descarga inicial: se guardan la primera vez que se usan y quedan para usarse sin conexión. */
const VOZ_CACHE = 'brazada-voz-v1';
const loading = new Map<string, Promise<ArrayBuffer>>();

const openCache = async (): Promise<Cache | null> => {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(VOZ_CACHE);
  } catch {
    return null;
  }
};

async function loadClip(url: string): Promise<ArrayBuffer> {
  const cache = await openCache();
  const hit = await cache?.match(url).catch(() => undefined);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`clip ${res.status}`);
  // Un archivo que ya no existe responde index.html con 200: no se guarda.
  if (cache && res.headers.get('content-type')?.startsWith('audio/'))
    await cache.put(url, res.clone()).catch(() => undefined);
  return res.arrayBuffer();
}

/** Una sola descarga por clip aunque la precarga y la reproducción coincidan. */
function clipBytes(url: string): Promise<ArrayBuffer> {
  let p = loading.get(url);
  if (!p) {
    p = loadClip(url).finally(() => loading.delete(url));
    loading.set(url, p);
  }
  return p.then((b) => b.slice(0)); // decodeAudioData se queda con el búfer
}

/** El audio de una frase con clip propio, guardado para la próxima vez. */
export function clipBytesFor(text: string): Promise<ArrayBuffer> {
  const url = clip(text);
  return url ? clipBytes(url) : Promise.reject(new Error('sin clip'));
}

/** Descarga lo que dirá la rutina, para que la cuenta regresiva llegue a tiempo y siga sin señal. Nunca lanza. */
export async function prefetchClips(texts: string[]): Promise<void> {
  const urls = [...new Set(texts.flatMap((t) => clipsFor(t) ?? []))];
  for (let i = 0; i < urls.length; i += 6) await Promise.allSettled(urls.slice(i, i + 6).map(clipBytes));
  // Clips de versiones anteriores de la voz.
  const current = new Set(Object.values(manifest).map((f) => `/voz/${f}`));
  const cache = await openCache();
  const keys = (await cache?.keys().catch(() => [])) ?? [];
  await Promise.allSettled(keys.filter((k) => !current.has(new URL(k.url).pathname)).map((k) => cache!.delete(k)));
}

/** Con mala señal, un aviso tarde confunde: pasado este tiempo lo dice la voz del sistema. */
const LOAD_TIMEOUT_MS = 1500;
const inTime = <T>(p: Promise<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('clip lento')), LOAD_TIMEOUT_MS);
    p.then(resolve, reject).finally(() => clearTimeout(t));
  });

export function stopClips(): void {
  generation += 1;
  for (const source of playing) {
    try {
      source.stop();
    } catch {
      /* ya terminó */
    }
  }
  playing = [];
  busyUntil = 0;
  for (const end of endings) end();
  endings = [];
}

/** Los clips ya van casi al máximo: sin limitador, subir la ganancia en alberca los satura. */
function limiter(ctx: AudioContext): AudioNode {
  if (typeof ctx.createDynamicsCompressor !== 'function') return ctx.destination;
  const node = ctx.createDynamicsCompressor();
  node.threshold.value = -3;
  node.knee.value = 0;
  node.ratio.value = 20;
  node.attack.value = 0.002;
  node.release.value = 0.1;
  node.connect(ctx.destination);
  return node;
}

export function playClips(ctx: AudioContext, urls: string[], gain: number, onFail: () => void): void {
  const mine = generation;
  const end = track();
  const load = async (url: string) => ctx.decodeAudioData(await clipBytes(url));
  void (async () => {
    try {
      if (ctx.state === 'suspended') await ctx.resume();
      const buffers = await inTime(Promise.all(urls.map(load)));
      if (mine !== generation) return;
      const volume = ctx.createGain();
      volume.gain.value = gain;
      volume.connect(gain > 1 ? limiter(ctx) : ctx.destination);
      let at = ctx.currentTime;
      for (const buffer of buffers) {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(volume);
        source.start(at);
        playing.push(source);
        at += buffer.duration;
      }
      busyUntil = at;
      setTimeout(end, (at - ctx.currentTime) * 1000);
    } catch {
      // Primero la voz del sistema y luego `end`: entre una y otra no hay silencio.
      if (mine === generation) onFail();
      end();
    }
  })();
}

/** Tarde ya no nombra la fase, la contradice. */
const CUE_LATE_MS = 300;
/** Lo que puede esperar a que acabe un número o un «¡Vamos!». */
const CUE_WAIT_S = 0.5;

/**
 * Palabra de movimiento: no corta lo que se está diciendo y, si no llega a tiempo, se calla. Con `onlyIfIdle` se calla
 * también si hay otra voz pedida o sonando. Devuelve los segundos que sonará; 0 si se calló.
 */
export async function playCue(ctx: AudioContext, url: string, gain: number, onlyIfIdle = false): Promise<number> {
  const mine = generation;
  const asked = Date.now();
  if (onlyIfIdle && isVoiceActive()) return 0;
  try {
    if (ctx.state === 'suspended') await ctx.resume();
    const buffer = await ctx.decodeAudioData(await clipBytes(url));
    const wait = Math.max(0, busyUntil - ctx.currentTime);
    if (mine !== generation || Date.now() - asked > CUE_LATE_MS || wait > CUE_WAIT_S) return 0;
    if (onlyIfIdle && isVoiceActive()) return 0;
    const volume = ctx.createGain();
    volume.gain.value = gain;
    volume.connect(gain > 1 ? limiter(ctx) : ctx.destination);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(volume);
    source.start(ctx.currentTime + wait);
    playing.push(source);
    busyUntil = ctx.currentTime + wait + buffer.duration;
    setTimeout(track(), (wait + buffer.duration) * 1000);
    return buffer.duration;
  } catch {
    /* sin audio: la figura y el texto siguen marcando la fase */
    return 0;
  }
}
