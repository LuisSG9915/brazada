import { weightIn, weightOut, mToYd, ydToM, type UnitSystem } from '../shared/units';

const KEY = 'brazada.units';

/** Preferencia de unidades de este dispositivo. Por defecto métrico. */
export function getUnits(): UnitSystem {
  try {
    return localStorage.getItem(KEY) === 'imperial' ? 'imperial' : 'metric';
  } catch {
    return 'metric';
  }
}

export function setUnits(s: UnitSystem): void {
  try {
    if (s === 'imperial') localStorage.setItem(KEY, 'imperial');
    else localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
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

/**
 * Natación: en imperial la alberca es de yardas. Lo guardado siempre son metros reales.
 * Números "nominales" (largos × alberca, bloques que propone el servidor) se muestran tal cual con la unidad yd;
 * al guardarlos se pasan a metros reales. Distancias guardadas (reloj, historial) se convierten al mostrarlas.
 */
export const swimUnit = (s: UnitSystem = getUnits()) => (s === 'imperial' ? 'yd' : 'm');
/** Distancia nominal de alberca (m o yd según preferencia) → metros reales para guardar. */
export const swimToM = (nominal: number, s: UnitSystem = getUnits()) =>
  s === 'imperial' ? Math.round(ydToM(nominal)) : nominal;
/** Metros reales guardados → distancia en la unidad de alberca (m o yd). */
export const mToSwim = (m: number, s: UnitSystem = getUnits()) =>
  s === 'imperial' ? Math.round(mToYd(m)) : Math.round(m);

/** Ritmo real por 100 m → por 100 de la unidad de alberca. */
export const paceToSwim = (s100m: number, s: UnitSystem = getUnits()) => (s === 'imperial' ? ydToM(s100m) : s100m);

/** «1,500 m» en la alberca, «5.2 km» fuera de ella. */
export const distanceLabel = (m: number, swim: boolean): string =>
  swim
    ? `${mToSwim(m).toLocaleString('es-MX')} ${swimUnit()}`
    : `${(m / 1000).toLocaleString('es-MX', { maximumFractionDigits: 1 })} km`;
