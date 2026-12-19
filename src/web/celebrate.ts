export type CelebrationKind = 'meal' | 'workout' | 'water';

/** Texto de refuerzo tras guardar. En modo suave nunca lleva cifras, rachas ni calorías. */
export function celebrationText(kind: CelebrationKind, gentle: boolean): string {
  if (gentle) return 'Gracias por cuidarte hoy.';
  if (kind === 'meal') return 'Comida registrada. Cada registro te da una imagen más clara.';
  if (kind === 'workout') return 'Entreno guardado. Buen trabajo por moverte hoy.';
  return 'Agua registrada. Sigue así.';
}

// En memoria: sobrevive a la navegación interna (SPA) y no deja rastro en el almacenamiento.
let pending: CelebrationKind | null = null;

export function setCelebration(kind: CelebrationKind): void {
  pending = kind;
}

/** Lee y borra la celebración pendiente. */
export function takeCelebration(): CelebrationKind | null {
  const v = pending;
  pending = null;
  return v;
}
