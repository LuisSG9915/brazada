/** Si una voz no avisa que terminó (pasa con la del sistema en Android), no cuenta para siempre. */
const MAX_VOICE_MS = 15_000;

let count = 0;
const listeners = new Set<(active: boolean) => void>();
const notify = () => {
  for (const fn of listeners) fn(count > 0);
};

/** Una voz empieza, desde que se pide y aunque siga cargando. Devuelve cómo terminarla; repetirlo no hace nada. */
export function beginVoice(maxMs = MAX_VOICE_MS): () => void {
  let open = true;
  const end = () => {
    if (!open) return;
    open = false;
    clearTimeout(timer);
    count -= 1;
    if (count === 0) notify();
  };
  const timer = setTimeout(end, maxMs);
  count += 1;
  if (count === 1) notify();
  return end;
}

export const isVoiceActive = (): boolean => count > 0;

/** Avisa solo cuando cambia: al empezar la primera voz y al terminar la última. */
export function subscribeVoice(fn: (active: boolean) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
