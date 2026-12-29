import { Capacitor } from '@capacitor/core';
import { beginVoice } from './voice-activity';
import { isTrackActive, onTrackActive } from './audio-engine/active';
import { hasNativeAudio, onNativeCommand, setNativeControls } from './audio-engine/native';
import { buzz } from './vibration';
import { clipsFor, playClips, playCue, stopClips } from './voz-clips';

export type SoundMode = 'voice' | 'beeps' | 'mute';
export type AudioProfile = 'standard' | 'pool';
export const PLAYER_SOUND_KEY = 'brazada.player_sound';
export const PLAYER_AUDIO_PROFILE_KEY = 'brazada.player_audio_profile';
export const PLAYER_MEDIA_KEYS_KEY = 'brazada.player_media_keys';

export type WorkoutMediaSessionOptions = {
  title: string;
  artist?: string;
  album?: string;
  playbackState?: MediaSessionPlaybackState;
  onPlay?: () => void;
  onPause?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
};

export type WorkoutMediaMetadataUpdate = {
  title?: string;
  artist?: string;
  album?: string;
  playbackState?: MediaSessionPlaybackState;
};

type ToneOptions = {
  type?: OscillatorType;
  gain?: number;
  attackSec?: number;
};

let audioCtx: AudioContext | null = null;
let speechTimer: ReturnType<typeof setTimeout> | null = null;
/** Da por terminada la frase de la voz del sistema. */
let endSynth: (() => void) | null = null;
let mediaSessionToken = 0;
let currentMediaMeta: { title: string; artist: string; album: string } | null = null;

export function resetAudioContext(): void {
  audioCtx = null;
}

export function loadSoundMode(): SoundMode {
  try {
    const v = localStorage.getItem(PLAYER_SOUND_KEY);
    if (v === 'voice' || v === 'beeps' || v === 'mute') return v;
  } catch {
    // almacenamiento no disponible
  }
  return 'voice';
}

export function saveSoundMode(mode: SoundMode): void {
  try {
    localStorage.setItem(PLAYER_SOUND_KEY, mode);
  } catch {
    // almacenamiento no disponible
  }
}

export function loadAudioProfile(): AudioProfile {
  try {
    const v = localStorage.getItem(PLAYER_AUDIO_PROFILE_KEY);
    if (v === 'pool' || v === 'standard') return v;
  } catch {
    // almacenamiento no disponible
  }
  return 'standard';
}

export function saveAudioProfile(profile: AudioProfile): void {
  try {
    localStorage.setItem(PLAYER_AUDIO_PROFILE_KEY, profile);
  } catch {
    // almacenamiento no disponible
  }
}

export function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
      .AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!audioCtx) audioCtx = new Ctor();
    return audioCtx;
  } catch {
    return null;
  }
}

export async function ensureResumed(ctx: AudioContext): Promise<boolean> {
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  return true;
}

function scheduleTone(ctx: AudioContext, freq: number, durationMs: number, delayMs: number, opts?: ToneOptions): void {
  try {
    const start = ctx.currentTime + delayMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const peakGain = opts?.gain ?? 0.18;
    const attackSec = opts?.attackSec ?? 0.015;
    osc.type = opts?.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(peakGain, start + attackSec);
    gain.gain.exponentialRampToValueAtTime(0.001, start + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationMs / 1000 + 0.02);
  } catch {
    // audio bloqueado o no soportado
  }
}

export function playTone(freq: number, durationMs: number, delayMs = 0, opts?: ToneOptions): void {
  const ctx = getContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ensureResumed(ctx).then((ok) => {
      if (ok) scheduleTone(ctx, freq, durationMs, delayMs, opts);
    });
    return;
  }
  scheduleTone(ctx, freq, durationMs, delayMs, opts);
}

/** Pulso dual de silbato (banda 2.4–3.6 kHz) diseñado para atravesar ruido de alberca/gimnasio y música Bluetooth. */
function playWhistlePulse(freqA: number, freqB: number, durationMs: number, delayMs = 0, peakGain = 0.28): void {
  playTone(freqA, durationMs, delayMs, { type: 'triangle', gain: peakGain, attackSec: 0.008 });
  playTone(freqB, durationMs, delayMs, { type: 'sine', gain: peakGain * 0.85, attackSec: 0.008 });
}

const VIBRATE_KEY = 'brazada.player_vibrate';
/** Respaldo si el teléfono no deja guardar la preferencia. */
let vibrateOn: boolean | null = null;

/** «Vibrar» es aparte del sonido: en silencio también avisa. Encendido mientras no se apague. */
export function loadVibrate(): boolean {
  try {
    return localStorage.getItem(VIBRATE_KEY) !== '0';
  } catch {
    return vibrateOn ?? true;
  }
}
export function saveVibrate(on: boolean): void {
  vibrateOn = on;
  try {
    localStorage.setItem(VIBRATE_KEY, on ? '1' : '0');
  } catch {
    // almacenamiento no disponible
  }
  // Apagarlo corta lo que esté vibrando.
  if (!on) vibrate(0);
}

/** Empieza el descanso: dos toques. */
export const REST_START = [90, 70, 90];
/** Termina el descanso: se nota aunque el teléfono esté en el piso o en la bolsa. */
export const REST_END = [250, 120, 250, 120, 400];

export function vibrate(pattern: number | number[]): void {
  if (pattern !== 0 && !loadVibrate()) return;
  buzz(pattern);
}

export function playTick(mode: SoundMode, profile: AudioProfile = loadAudioProfile()): void {
  const pool = profile === 'pool';
  vibrate(pool ? 70 : 50);
  if (mode === 'mute') return;
  if (pool) playWhistlePulse(2400, 2720, 95, 0, 0.28);
  else playTone(720, 90);
}

export function playGo(mode: SoundMode, profile: AudioProfile = loadAudioProfile()): void {
  const pool = profile === 'pool';
  vibrate(pool ? [120, 40, 180] : [100, 50, 100]);
  if (mode === 'mute') return;
  if (pool) {
    playWhistlePulse(2800, 3150, 120, 0, 0.32);
    playWhistlePulse(3150, 3520, 210, 145, 0.34);
    return;
  }
  playTone(880, 110, 0);
  playTone(1175, 180, 120);
}

export function playDone(mode: SoundMode, profile: AudioProfile = loadAudioProfile()): void {
  const pool = profile === 'pool';
  vibrate(pool ? [140, 60, 140, 60, 260] : [120, 60, 120, 60, 200]);
  if (mode === 'mute') return;
  if (pool) {
    playWhistlePulse(2640, 2960, 110, 0, 0.3);
    playWhistlePulse(2800, 3150, 110, 140, 0.32);
    playWhistlePulse(3150, 3520, 260, 280, 0.34);
    return;
  }
  playTone(523, 120, 0);
  playTone(659, 120, 130);
  playTone(784, 240, 260);
}

/** Usa el clip pregenerado; si falta o falla, la voz del sistema dice la frase completa. */
export function speakEs(text: string, mode: SoundMode, profile: AudioProfile = loadAudioProfile()): void {
  if (mode !== 'voice') return;
  stopClips();
  const urls = clipsFor(text);
  const ctx = urls ? getContext() : null;
  if (urls && ctx && typeof ctx.createBufferSource === 'function' && typeof ctx.decodeAudioData === 'function') {
    stopSynth();
    playClips(ctx, urls, profile === 'pool' ? 1.6 : 1, () => speakSynth(text, profile));
    return;
  }
  speakSynth(text, profile);
}

/** Palabra de movimiento («Bajamos.»): solo con su audio grabado; la voz del sistema tarda en arrancar y sonaría fuera de fase. */
export function speakCue(word: string, profile: AudioProfile = loadAudioProfile()): void {
  const url = clipsFor(word)?.[0];
  const ctx = url ? getContext() : null;
  if (!url || !ctx || typeof ctx.createBufferSource !== 'function' || typeof ctx.decodeAudioData !== 'function') return;
  void playCue(ctx, url, profile === 'pool' ? 1.6 : 1);
}

function speakSynth(text: string, profile: AudioProfile): void {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  )
    return;
  try {
    if (speechTimer !== null) {
      clearTimeout(speechTimer);
      speechTimer = null;
    }
    const synth = window.speechSynthesis;
    const end = beginVoice();
    endSynth?.();
    endSynth = end;
    const run = () => {
      speechTimer = null;
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'es-MX';
        u.rate = profile === 'pool' ? 0.98 : 1.05;
        if (profile === 'pool') {
          u.volume = 1;
          u.pitch = 1.05;
        }
        u.onend = end;
        u.onerror = end;
        synth.speak(u);
      } catch {
        end();
        // síntesis de voz no disponible
      }
    };
    if (synth.speaking || synth.pending) {
      synth.cancel();
      speechTimer = setTimeout(run, 60);
    } else {
      run();
    }
  } catch {
    // síntesis de voz no disponible
  }
}

export function stopSpeech(): void {
  stopClips();
  stopSynth();
}

function stopSynth(): void {
  endSynth?.();
  endSynth = null;
  if (speechTimer !== null) {
    clearTimeout(speechTimer);
    speechTimer = null;
  }
  if (typeof window === 'undefined' || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignorar
  }
}

/* ---------------- Media Session API (pantalla bloqueada y audífonos Bluetooth) ---------------- */

/**
 * Chrome solo entrega los botones de audífonos y de la pantalla bloqueada si hay un elemento de
 * medios sonando (WebAudio no cuenta) y de ≥5 s. Un WAV silencioso en bucle mantiene la sesión.
 * Es opcional porque en Android toma el foco de audio y pausa la música de otras apps.
 */
let keepAliveAudio: HTMLAudioElement | null = null;
let silentWavUri: string | null = null;

/**
 * En la app de Android la página no aparece entre los controles multimedia del sistema: los pone el reproductor nativo.
 * Un APK sin él no puede ofrecerlos, porque los botones le llegarían a otra app.
 */
export const canUseMediaKeys = (): boolean => !Capacitor.isNativePlatform() || hasNativeAudio();

export function loadMediaKeys(): boolean {
  if (!canUseMediaKeys()) return false;
  try {
    return localStorage.getItem(PLAYER_MEDIA_KEYS_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveMediaKeys(on: boolean): void {
  try {
    localStorage.setItem(PLAYER_MEDIA_KEYS_KEY, on ? '1' : '0');
  } catch {
    // almacenamiento no disponible
  }
}

/** WAV PCM 8 bits mono 8 kHz de 6 s en silencio (muestra 128 = cero). */
function silentWav(): string {
  if (silentWavUri) return silentWavUri;
  const rate = 8000;
  const samples = rate * 6;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const str = (off: number, t: string) => {
    for (let i = 0; i < t.length; i++) bytes[off + i] = t.charCodeAt(i);
  };
  str(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  str(36, 'data');
  view.setUint32(40, samples, true);
  bytes.fill(128, 44);
  // blob: y no data:, que la CSP (media-src) bloquea. No se revoca: se reutiliza mientras viva la página.
  silentWavUri = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  return silentWavUri;
}

/** Arranca el audio silencioso que ancla la Media Session (llamar idealmente desde un toque). */
export function startMediaKeepAlive(): void {
  if (hasNativeAudio()) return showNativeControls();
  // Con una pista cargada, ella sostiene los botones; otro audio le quitaría el foco en Android.
  if (isTrackActive()) return;
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
  try {
    if (!keepAliveAudio) {
      keepAliveAudio = new Audio(silentWav());
      keepAliveAudio.loop = true;
      keepAliveAudio.preload = 'auto';
    }
    const p = keepAliveAudio.play() as Promise<void> | undefined;
    p?.catch?.(() => {
      // bloqueado por autoplay: se reintenta en el siguiente toque
    });
  } catch {
    // reproducción no soportada
  }
}

export function stopMediaKeepAlive(): void {
  if (hasNativeAudio()) return showNativeControls();
  if (!keepAliveAudio) return;
  try {
    keepAliveAudio.pause();
    keepAliveAudio.removeAttribute('src');
    keepAliveAudio.load();
  } catch {
    // ignorar
  }
  keepAliveAudio = null;
}

function getMediaSession(): MediaSession | null {
  if (typeof navigator === 'undefined') return null;
  const ms = (navigator as unknown as { mediaSession?: MediaSession }).mediaSession;
  return ms && typeof ms === 'object' ? ms : null;
}

function applyMediaMetadata(ms: MediaSession, meta: { title: string; artist: string; album: string }): void {
  try {
    const init: MediaMetadataInit = {
      title: meta.title,
      artist: meta.artist,
      album: meta.album,
    };
    if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata(init);
    } else {
      ms.metadata = init as unknown as MediaMetadata;
    }
  } catch {
    // MediaMetadata no soportado
  }
}

function setMediaPlaybackState(ms: MediaSession, state: MediaSessionPlaybackState): void {
  try {
    ms.playbackState = state;
  } catch {
    // playbackState no soportado
  }
}

function safeSetActionHandler(
  ms: MediaSession,
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null,
): void {
  if (typeof ms.setActionHandler !== 'function') return;
  try {
    ms.setActionHandler(action, handler);
  } catch {
    // acción no soportada por este navegador
  }
}

/** Rutina o alberca abierta en la app de Android: qué muestran los controles y cómo soltarlos. */
let nativeSession: { playing: boolean; close: () => void } | null = null;

/** Con música, o con «Controlar con audífonos», los botones son de la rutina; si no, se dejan a las demás apps. */
function showNativeControls(): void {
  const meta = currentMediaMeta;
  setNativeControls(
    nativeSession && meta && (isTrackActive() || loadMediaKeys())
      ? { title: meta.title, subtitle: meta.artist, playing: nativeSession.playing }
      : null,
  );
}

function openNativeSession(opts: WorkoutMediaSessionOptions): void {
  nativeSession?.close();
  const actions = { play: opts.onPlay, pause: opts.onPause, next: opts.onNext, previous: opts.onPrev };
  const offCommand = onNativeCommand((c) => actions[c]?.());
  const offTrack = onTrackActive(showNativeControls);
  nativeSession = {
    playing: (opts.playbackState ?? 'playing') === 'playing',
    close: () => {
      offCommand();
      offTrack();
    },
  };
}

export function setupWorkoutMediaSession(opts: WorkoutMediaSessionOptions): () => void {
  if (hasNativeAudio()) {
    const mine = ++mediaSessionToken;
    currentMediaMeta = {
      title: opts.title,
      artist: opts.artist ?? 'Tali Fitness',
      album: opts.album ?? 'Entreno guiado',
    };
    openNativeSession(opts);
    showNativeControls();
    return () => {
      if (mediaSessionToken === mine) clearWorkoutMediaSession();
    };
  }
  const ms = getMediaSession();
  if (!ms) return () => {};

  const token = ++mediaSessionToken;
  if (loadMediaKeys()) startMediaKeepAlive();
  currentMediaMeta = {
    title: opts.title,
    artist: opts.artist ?? 'Tali Fitness',
    album: opts.album ?? 'Entreno guiado',
  };
  applyMediaMetadata(ms, currentMediaMeta);
  setMediaPlaybackState(ms, opts.playbackState ?? 'playing');

  safeSetActionHandler(ms, 'play', opts.onPlay ? () => opts.onPlay?.() : null);
  safeSetActionHandler(ms, 'pause', opts.onPause ? () => opts.onPause?.() : null);
  safeSetActionHandler(ms, 'nexttrack', opts.onNext ? () => opts.onNext?.() : null);
  safeSetActionHandler(ms, 'previoustrack', opts.onPrev ? () => opts.onPrev?.() : null);

  return () => {
    if (mediaSessionToken === token) {
      clearWorkoutMediaSession();
    }
  };
}

export function updateWorkoutMediaSession(update: WorkoutMediaMetadataUpdate): void {
  if (nativeSession && currentMediaMeta) {
    const { title, artist, album } = currentMediaMeta;
    currentMediaMeta = {
      title: update.title ?? title,
      artist: update.artist ?? artist,
      album: update.album ?? album,
    };
    if (update.playbackState !== undefined) nativeSession.playing = update.playbackState === 'playing';
    return showNativeControls();
  }
  const ms = getMediaSession();
  if (!ms) return;

  if (update.title !== undefined || update.artist !== undefined || update.album !== undefined) {
    currentMediaMeta = {
      title: update.title ?? currentMediaMeta?.title ?? 'Entreno guiado',
      artist: update.artist ?? currentMediaMeta?.artist ?? 'Tali Fitness',
      album: update.album ?? currentMediaMeta?.album ?? 'Entreno guiado',
    };
    applyMediaMetadata(ms, currentMediaMeta);
  }
  if (update.playbackState !== undefined) {
    setMediaPlaybackState(ms, update.playbackState);
  }
}

export function clearWorkoutMediaSession(): void {
  const ms = getMediaSession();
  currentMediaMeta = null;
  nativeSession?.close();
  nativeSession = null;
  stopMediaKeepAlive();
  if (!ms) return;

  try {
    ms.metadata = null;
  } catch {
    // ignorar
  }
  setMediaPlaybackState(ms, 'none');
  safeSetActionHandler(ms, 'play', null);
  safeSetActionHandler(ms, 'pause', null);
  safeSetActionHandler(ms, 'nexttrack', null);
  safeSetActionHandler(ms, 'previoustrack', null);
}
