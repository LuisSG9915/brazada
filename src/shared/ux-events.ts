/** Lista cerrada de lo que se puede contar. Nada de aquí describe a una persona ni lo que comió. */
const SEGUNDOS = ['0-15', '16-30', '31-60', '61-120', '121-300', '300+'] as const;

export const UX_EVENTS = {
  /** Paso terminado de la bienvenida; `fin` es haberla guardado. */
  bienvenida: ['1', '2', '3', 'fin'],
  /** De terminar la bienvenida a guardar la primera comida. */
  primera_comida: ['1h', '24h', '3d', '7d', 'despues'],
  /** Segundos entre abrir la pantalla y guardar, según cómo se capturó. */
  comida_texto: SEGUNDOS,
  comida_voz: SEGUNDOS,
  comida_foto: SEGUNDOS,
  comida_lista: SEGUNDOS,
  /** Volvió a abrir la app entre 7 y 13 días después de la bienvenida. */
  regreso: ['7-13'],
} as const;

export type UxEvent = keyof typeof UX_EVENTS;

export function isUxPair(event: unknown, bucket: unknown): event is UxEvent {
  return (
    typeof event === 'string' &&
    Object.hasOwn(UX_EVENTS, event) &&
    (UX_EVENTS[event as UxEvent] as readonly unknown[]).includes(bucket)
  );
}

export function secondsBucket(ms: number): (typeof SEGUNDOS)[number] {
  const s = Math.max(0, Math.round(ms / 1000));
  return s <= 15 ? '0-15' : s <= 30 ? '16-30' : s <= 60 ? '31-60' : s <= 120 ? '61-120' : s <= 300 ? '121-300' : '300+';
}

export function firstMealBucket(ms: number): (typeof UX_EVENTS)['primera_comida'][number] {
  const h = ms / 3_600_000;
  return h <= 1 ? '1h' : h <= 24 ? '24h' : h <= 72 ? '3d' : h <= 168 ? '7d' : 'despues';
}

/** `n` null: hubo menos de `UX_MIN` y no se dice cuántos. */
export type UxReport = { since: string; rows: { event: UxEvent; bucket: string; n: number | null }[] };
/** Con menos casos que esto, un número podría señalar a alguien. */
export const UX_MIN = 5;
