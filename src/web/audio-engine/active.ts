/** ¿Hay una pista cargada, aunque esté en pausa? Aparte y sin dependencias: lo consulta `workout-audio`, que el motor también usa. */
let active = false;

export const isTrackActive = (): boolean => active;
export function setTrackActive(on: boolean): void {
  active = on;
}
