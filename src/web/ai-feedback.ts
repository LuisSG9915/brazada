const KEY = 'brazada.ai_feedback';
const MAX = 100;

/** Guarda en el dispositivo si la estimación de la IA fue correcta (últimas 100). */
export function recordAiFeedback(runId: string, ok: boolean): void {
  try {
    const map = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, boolean>;
    delete map[runId];
    map[runId] = ok;
    const keys = Object.keys(map);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) delete map[k];
    localStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    /* sin almacenamiento */
  }
}

export function getAiFeedback(runId: string): boolean | null {
  try {
    const v = (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, boolean>)[runId];
    return typeof v === 'boolean' ? v : null;
  } catch {
    return null;
  }
}
