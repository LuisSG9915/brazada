import { WEIGHT_STEP } from '../shared/progression';
import { LOAD } from '../shared/starting-weight';
import { weightOut, type UnitSystem } from '../shared/units';
import type { PlayerStep } from './rutina-player';

/** Cómo estuvo la serie, en palabras. Se guarda como repeticiones en reserva (RIR). */
export type SetEffort = 'facil' | 'bien' | 'pesada';
export const SET_EFFORTS: [SetEffort, string][] = [
  ['facil', 'Fácil'],
  ['bien', 'Bien'],
  ['pesada', 'Pesada'],
];

export const rirOf = (e: SetEffort, target: number): number =>
  e === 'facil' ? target + 2 : e === 'bien' ? target : Math.max(0, target - 1);
export const effortOf = (rir: string, target: number): SetEffort | null =>
  rir.trim() === '' ? null : (SET_EFFORTS.find(([e]) => rirOf(e, target) === Number(rir))?.[0] ?? null);

const LB_STEP = 5;
/** Equipo sin salto definido (casa, ligas). */
const PLAIN_STEP = 2;
export const EMPTY_BAR: Record<UnitSystem, number> = { metric: 20, imperial: 45 };
export const equipOf = (s: PlayerStep) => LOAD[s.exercise_id]?.equip ?? s.place ?? '';
export const jumpOf = (s: PlayerStep, units: UnitSystem): number =>
  units === 'imperial' ? LB_STEP : (WEIGHT_STEP[equipOf(s)] ?? PLAIN_STEP);

/** Un salto mayor es otra dosis, no un ajuste de la serie que sigue. */
const MAX_AUTO_JUMP = 0.25;

/**
 * Sube o baja un escalón, en la unidad de la pantalla. Nunca a cero ni por debajo de la barra vacía.
 * `avail`: los pesos que hay en casa, en kilos; recorre esos y se detiene en los extremos.
 */
export function stepWeight(
  weight: string,
  dir: 1 | -1,
  step: PlayerStep,
  units: UnitSystem,
  avail?: readonly number[],
): string {
  const now = Number(weight);
  if (!weight.trim() || !Number.isFinite(now) || now <= 0) return weight;
  if (avail?.length) {
    const shown = avail.map((kg) => weightOut(kg, units));
    const to = dir === 1 ? shown.find((v) => v > now + 0.05) : shown.findLast((v) => v < now - 0.05);
    return to == null ? weight : String(to);
  }
  const jump = jumpOf(step, units);
  const next = Math.round((now + dir * jump) * 100) / 100;
  // Con una barra ligera (menos que la olímpica) no hay ese piso: ya venía por debajo.
  const floor = equipOf(step) === 'barra' && now >= EMPTY_BAR[units] ? EMPTY_BAR[units] : 0;
  return next <= 0 || next < floor ? weight : String(next);
}

/** Peso para la serie que sigue del mismo ejercicio. En semana de descarga no sube aunque se sienta fácil. */
export function nextSetWeight(
  weight: string,
  effort: SetEffort,
  step: PlayerStep,
  units: UnitSystem,
  avail?: readonly number[],
): string {
  if (effort === 'bien') return weight;
  if (effort === 'facil' && step.progression_note?.startsWith('Semana de descarga')) return weight;
  const next = stepWeight(weight, effort === 'facil' ? 1 : -1, step, units, avail);
  const tooFar = Math.abs(Number(next) / Number(weight) - 1) > MAX_AUTO_JUMP;
  return avail?.length && tooFar ? weight : next;
}
