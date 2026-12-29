/** ¿Hay una pista cargada, aunque esté en pausa? Aparte y sin dependencias: lo consulta `workout-audio`, que el motor también usa. */
let active = false;
const listeners = new Set<() => void>();

export const isTrackActive = (): boolean => active;
export function setTrackActive(on: boolean): void {
  if (on === active) return;
  active = on;
  for (const fn of listeners) fn();
}
export function onTrackActive(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
