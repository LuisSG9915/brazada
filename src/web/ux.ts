import { firstMealBucket, secondsBucket, type UX_EVENTS, type UxEvent } from '../shared/ux-events';
import { addDays, localDate } from '../shared/dates';

/**
 * Conteos de uso, apagados mientras la persona no los acepte. Se manda solo «evento + rango»; lo necesario para calcular
 * el rango se queda en el teléfono. Nada aquí lanza: medir no puede romper lo que se mide.
 */
const ON_KEY = 'brazada.ux_on';
const STATE_KEY = 'brazada.ux';
type State = { steps?: string[]; done?: string; meal?: 1; back?: 1 };

export function isUxOn(): boolean {
  try {
    return localStorage.getItem(ON_KEY) === '1';
  } catch {
    return false;
  }
}

/** Apagar también borra lo guardado para calcular rangos. */
export function setUxOn(on: boolean): void {
  try {
    if (on) localStorage.setItem(ON_KEY, '1');
    else {
      localStorage.removeItem(ON_KEY);
      localStorage.removeItem(STATE_KEY);
    }
  } catch {
    /* sin almacenamiento */
  }
}

function read(): State {
  try {
    const s = JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}') as State | null;
    return s && typeof s === 'object' ? s : {};
  } catch {
    return {};
  }
}
/** Falso si no se pudo recordar: entonces no se cuenta, para no contar lo mismo cada vez. */
function write(s: State): boolean {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

function count<E extends UxEvent>(event: E, bucket: (typeof UX_EVENTS)[E][number]): void {
  try {
    void fetch('/api/ux', {
      method: 'POST',
      credentials: 'include',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event, bucket }),
    }).catch(() => undefined);
  } catch {
    /* nada que hacer */
  }
}

/** Paso terminado; volver atrás y avanzar otra vez no lo repite. */
export function uxStep(step: '1' | '2' | '3'): void {
  if (!isUxOn()) return;
  const s = read();
  if (s.steps?.includes(step)) return;
  if (write({ ...s, steps: [...(s.steps ?? []), step] })) count('bienvenida', step);
}

export function uxOnboardingDone(now = new Date()): void {
  if (!isUxOn()) return;
  const s = read();
  if (!s.done && write({ ...s, done: now.toISOString() })) count('bienvenida', 'fin');
}

/** Solo con bienvenida hecha en este teléfono: quien ya usaba la app o reinstaló no cuenta como primera comida. */
export function uxFirstMeal(now = new Date()): void {
  if (!isUxOn()) return;
  const s = read();
  if (!s.done || s.meal) return;
  if (write({ ...s, meal: 1 })) count('primera_comida', firstMealBucket(now.getTime() - Date.parse(s.done)));
}

const MODE: Record<string, 'comida_texto' | 'comida_voz' | 'comida_foto'> = {
  text: 'comida_texto',
  voice: 'comida_voz',
  photo: 'comida_foto',
};
export function uxMealSaved(mode: string, ms: number): void {
  if (!isUxOn()) return;
  count(MODE[mode] ?? 'comida_lista', secondsBucket(ms));
}

/** Al abrir o volver a la app. Sin red no se marca: se intenta la próxima vez. */
export function uxReturn(now = new Date()): void {
  if (!isUxOn() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  const s = read();
  if (!s.done || s.back) return;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const done = localDate(s.done, tz),
    today = localDate(now.toISOString(), tz);
  if (today < addDays(done, 7) || today > addDays(done, 13)) return;
  if (write({ ...s, back: 1 })) count('regreso', '7-13');
}
