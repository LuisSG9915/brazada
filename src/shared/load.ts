/** Carga de sesión (Foster): RPE × minutos. */
export const srpe = (rpe: number, durationMin: number): number => rpe * durationMin;

export type HooperItems = {
  sleep_quality?: number | null;
  fatigue?: number | null;
  stress?: number | null;
  soreness?: number | null;
};

/** Índice de Hooper (4–28); null si falta algún ítem. Cada ítem debe estar en 1–7. */
export function hooper(w: HooperItems): number | null {
  const items = [w.sleep_quality, w.fatigue, w.stress, w.soreness];
  if (items.some((v) => v == null)) return null;
  for (const v of items as number[]) {
    if (!Number.isInteger(v) || v < 1 || v > 7) throw new RangeError(`ítem Hooper fuera de 1–7: ${v}`);
  }
  return (items as number[]).reduce((a, b) => a + b, 0);
}
