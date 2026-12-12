export type SoundMode = 'voice' | 'beeps' | 'mute';
export const PLAYER_SOUND_KEY = 'brazada.player_sound';

let audioCtx: AudioContext | null = null;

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

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => undefined);
    return audioCtx;
  } catch {
    return null;
  }
}

export function playTone(freq: number, durationMs: number, delayMs = 0): void {
  const ctx = getContext();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delayMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, start + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationMs / 1000 + 0.02);
  } catch {
    // audio bloqueado o no soportado
  }
}

function vibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // vibración no disponible
  }
}

export function playTick(mode: SoundMode): void {
  if (mode === 'mute') return;
  playTone(720, 90);
  vibrate(50);
}

export function playGo(mode: SoundMode): void {
  if (mode === 'mute') return;
  playTone(880, 110, 0);
  playTone(1175, 180, 120);
  vibrate([100, 50, 100]);
}

export function playDone(mode: SoundMode): void {
  if (mode === 'mute') return;
  playTone(523, 120, 0);
  playTone(659, 120, 130);
  playTone(784, 240, 260);
  vibrate([120, 60, 120, 60, 200]);
}

export function speakEs(text: string, mode: SoundMode): void {
  if (mode !== 'voice') return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'es-MX';
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch {
    // síntesis de voz no disponible
  }
}

export function stopSpeech(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignorar
  }
}
