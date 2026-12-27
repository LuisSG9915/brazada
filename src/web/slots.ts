export type Slot = 'desayuno' | 'colacion_am' | 'comida' | 'colacion_pm' | 'cena' | 'post_entreno';

export const SLOT_LABEL: Record<Slot, string> = {
  desayuno: 'Desayuno',
  colacion_am: 'Colación de la mañana',
  comida: 'Comida',
  colacion_pm: 'Colación de la tarde',
  cena: 'Cena',
  post_entreno: 'Después de entrenar',
};

/** Horario sugerido por la hora local; la madrugada (0–4 h) cuenta como cena. */
export function slotForTime(h: number, m = 0): Slot {
  const t = h + m / 60;
  if (t < 5) return 'cena';
  if (t < 11) return 'desayuno';
  if (t < 13) return 'colacion_am';
  if (t < 17) return 'comida';
  if (t < 20) return 'colacion_pm';
  return 'cena';
}
