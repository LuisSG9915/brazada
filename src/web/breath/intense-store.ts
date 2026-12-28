import type { IntenseId } from '../../shared/breath/intense';

/** Cuándo empezó la última práctica de respiración rápida. Solo en este teléfono. */
const KEY = 'breath-intense-last';
/** Respaldo si el teléfono no deja guardar. */
let memory: number | null = null;

function write(at: number): void {
  memory = at;
  try {
    localStorage.setItem(KEY, String(at));
  } catch {
    /* sin almacenamiento: queda en memoria */
  }
}

export function noteIntenseStart(id: IntenseId, now = Date.now()): void {
  if (id !== 'apnea') write(now);
}

/** null: no hay ninguna. Un dato ilegible o futuro cuenta como «ahora», para que la espera sea completa y termine. */
export function lastFastAt(now = Date.now()): number | null {
  let stored: number | null;
  try {
    const raw = localStorage.getItem(KEY);
    stored = raw === null ? null : /^\d+$/.test(raw) ? Number(raw) : NaN;
  } catch {
    stored = memory ?? NaN;
  }
  const at = stored === null ? memory : Number.isNaN(stored) ? (memory ?? NaN) : Math.max(stored, memory ?? 0);
  if (at === null) return null;
  if (at <= now) return at;
  write(now);
  return now;
}

/** Solo para pruebas: como volver a abrir la app. */
export function resetIntenseMemory(): void {
  memory = null;
}
