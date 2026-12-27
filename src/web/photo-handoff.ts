let pending: string | null = null;

/** Foto compartida desde otra app que «Nueva comida» debe abrir y analizar. Solo en memoria: se usa una vez. */
export function handOffMealPhoto(dataUrl: string): void {
  pending = dataUrl;
}

export function takeMealPhoto(): string | null {
  const photo = pending;
  pending = null;
  return photo;
}
