import { weightIn, weightOut, type UnitSystem } from '../shared/units';

const KEY = 'brazada.units';

/** Preferencia de unidades de este dispositivo. Por defecto métrico. */
export function getUnits(): UnitSystem {
  try { return localStorage.getItem(KEY) === 'imperial' ? 'imperial' : 'metric'; } catch { return 'metric'; }
}

export function setUnits(s: UnitSystem): void {
  try { if (s === 'imperial') localStorage.setItem(KEY, 'imperial'); else localStorage.removeItem(KEY); } catch { /* sin almacenamiento */ }
}

/** Peso de pesas guardado en kg (texto) → texto para el campo, en la unidad elegida. Vacío o no numérico se deja igual. */
export function kgTextToInput(kg: string, s: UnitSystem = getUnits()): string {
  const n = Number(kg);
  return s === 'metric' || kg.trim() === '' || !Number.isFinite(n) ? kg : String(weightOut(n, s));
}

/** Texto del campo (unidad elegida) → kg como texto. Vacío o no numérico se deja igual. */
export function inputToKgText(v: string, s: UnitSystem = getUnits()): string {
  const n = Number(v);
  return s === 'metric' || v.trim() === '' || !Number.isFinite(n) ? v : String(weightIn(n, s));
}
