/** Lo que puede esperar en el teléfono una comida analizada y todavía sin guardar. */
export const UNSAVED_MEAL_PHOTO_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * De las fotos sin registro vigente, las que ya se pueden borrar. La de una comida que nunca se guardó espera 30 días: una
 * captura hecha sin red se analiza al volver la señal, y la persona puede tardar días en revisarla. Las de comidas que la
 * persona borró, las de etiquetas y las de progreso no esperan.
 */
export async function pastGrace(
  db: D1Database,
  orphans: string[],
  uploadedMs: ReadonlyMap<string, number>,
  nowMs: number,
): Promise<string[]> {
  const waiting = orphans.filter(
    (k) =>
      !k.startsWith('labels/') &&
      !k.includes('/progress/') &&
      nowMs - (uploadedMs.get(k) ?? nowMs) < UNSAVED_MEAL_PHOTO_MS,
  );
  const keep = new Set(waiting);
  for (let i = 0; i < waiting.length; i += 80) {
    const chunk = waiting.slice(i, i + 80);
    const { results } = await db
      .prepare(
        `SELECT photo_key AS key FROM meals WHERE deleted_at IS NOT NULL AND photo_key IN (${chunk.map(() => '?').join(', ')})`,
      )
      .bind(...chunk)
      .all<{ key: string }>();
    for (const r of results) keep.delete(r.key);
  }
  return orphans.filter((k) => !keep.has(k));
}
