import { useEffect } from 'preact/hooks';
import type { SoundMode } from './workout-audio';

/** Piezas compartidas del modo piscina (reproductor y cronómetro del test CSS). */

export const POOL_SOUND_LABEL: Record<SoundMode, string> = { voice: 'Voz', beeps: 'Pitidos', mute: 'Silencio' };
export const POOL_SOUND_ORDER: SoundMode[] = ['voice', 'beeps', 'mute'];

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const olympicSec = (nowMs: number) => String(Math.floor(nowMs / 1000) % 60).padStart(2, '0');

/** Mantiene la pantalla encendida mientras el modo piscina está activo. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let sentinel: { release(): Promise<void> } | null = null;
    let mounted = true;
    const acquire = async () => {
      try {
        const lock = await (
          navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }
        ).wakeLock?.request('screen');
        if (mounted) sentinel = lock ?? null;
        else await lock?.release();
      } catch {
        /* sin wake lock */
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release().catch(() => undefined);
    };
  }, [active]);
}
