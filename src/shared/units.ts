/** Sistema de unidades para mostrar y capturar. Lo guardado siempre es métrico (kg, cm, ml, m). */
export type UnitSystem = 'metric' | 'imperial';

export const KG_PER_LB = 0.45359237;
export const CM_PER_IN = 2.54;
export const ML_PER_FLOZ = 29.5735295625;

const round = (x: number, d: number) => {
  const f = 10 ** d;
  return Math.round(x * f) / f;
};

export const kgToLb = (kg: number) => kg / KG_PER_LB;
export const lbToKg = (lb: number) => lb * KG_PER_LB;
export const cmToIn = (cm: number) => cm / CM_PER_IN;
export const inToCm = (i: number) => i * CM_PER_IN;
export const M_PER_YD = 0.9144;
export const mToYd = (m: number) => m / M_PER_YD;
export const ydToM = (yd: number) => yd * M_PER_YD;
export const mlToFlOz = (ml: number) => ml / ML_PER_FLOZ;

export const weightUnit = (s: UnitSystem) => (s === 'imperial' ? 'lb' : 'kg');
export const lengthUnit = (s: UnitSystem) => (s === 'imperial' ? 'in' : 'cm');

/** kg → número en la unidad mostrada (1 decimal). */
export const weightOut = (kg: number, s: UnitSystem) => round(s === 'imperial' ? kgToLb(kg) : kg, 1);
/** Número escrito en la unidad mostrada → kg (2 decimales para que ida y vuelta no cambie lo mostrado). */
export const weightIn = (v: number, s: UnitSystem) => round(s === 'imperial' ? lbToKg(v) : v, 2);
export const lengthOut = (cm: number, s: UnitSystem) => round(s === 'imperial' ? cmToIn(cm) : cm, 1);
export const lengthIn = (v: number, s: UnitSystem) => round(s === 'imperial' ? inToCm(v) : v, 1);

/** Texto con unidad: "70 kg" / "154.3 lb". */
export const fmtWeight = (kg: number, s: UnitSystem) => `${weightOut(kg, s)} ${weightUnit(s)}`;
export const fmtLength = (cm: number, s: UnitSystem) => `${lengthOut(cm, s)} ${lengthUnit(s)}`;
/** Volumen: "250 ml" / "8.5 fl oz". */
export const fmtVolume = (ml: number, s: UnitSystem) =>
  s === 'imperial' ? `${round(mlToFlOz(ml), 1)} fl oz` : `${Math.round(ml)} ml`;

/** Estatura en cm → pies y pulgadas (pulgadas redondeadas; 12 pulgadas pasan a un pie). */
export function cmToFtIn(cm: number): { ft: number; in: number } {
  const total = Math.round(cmToIn(cm));
  return { ft: Math.floor(total / 12), in: total % 12 };
}
export const ftInToCm = (ft: number, inch: number) => round(inToCm(ft * 12 + inch), 1);
