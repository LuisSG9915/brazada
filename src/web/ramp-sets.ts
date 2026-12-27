import { LOAD } from '../shared/starting-weight';
import { weightOut, type UnitSystem } from '../shared/units';
import type { LoggedEntry, PlayerStep } from './rutina-player';
import { EMPTY_BAR, equipOf, jumpOf } from './set-effort';

export type RampSet = { weight: string; reps: number };

/** Compuestos, por la zona que preparan. Los aislados van con menos carga y no lo necesitan. */
const ZONE: Record<string, string> = {
  pecho: 'empuje',
  hombro: 'empuje',
  jalon: 'jalon',
  rodilla: 'rodilla',
  cadera: 'cadera',
};
const zoneOf = (id: string) => ZONE[LOAD[id]?.family ?? ''];

/** Por debajo de `min` no hacen falta; por debajo de `two` basta una. */
const LIMITS: Record<UnitSystem, Record<'mano' | 'otro', { min: number; two: number }>> = {
  metric: { mano: { min: 10, two: 16 }, otro: { min: 20, two: 40 } },
  imperial: { mano: { min: 20, two: 35 }, otro: { min: 45, two: 90 } },
};
/** Más cerca que esto del peso de trabajo ya no es aproximación, es otra serie. */
const MAX_PART = 0.85;

/**
 * Series de aproximación antes de la primera serie pesada de cada zona, en la unidad de la pantalla.
 * Son una guía: no se registran ni cuentan como volumen.
 */
export function rampSets(
  step: PlayerStep,
  weight: string,
  logged: Pick<LoggedEntry, 'exercise_id' | 'block'>[],
  units: UnitSystem,
  /** Pesos que hay en casa, en kilos. */
  avail?: readonly number[],
): RampSet[] {
  const zone = zoneOf(step.exercise_id);
  const work = Number(weight);
  if (step.block || !zone || !Number.isFinite(work)) return [];
  if (logged.some((l) => !l.block && zoneOf(l.exercise_id) === zone)) return [];
  const equip = equipOf(step);
  const { min, two } = LIMITS[units][equip === 'mancuernas' || equip === 'kettlebell' ? 'mano' : 'otro'];
  if (work < min) return [];
  const jump = jumpOf(step, units);
  const floor = equip === 'barra' ? EMPTY_BAR[units] : jump;
  const plan: [number, number][] =
    work < two
      ? [[0.6, 8]]
      : [
          [0.5, 8],
          [0.75, 4],
        ];
  const owned = avail?.length ? avail.map((kg) => weightOut(kg, units)) : null;
  const out: RampSet[] = [];
  for (const [part, reps] of plan) {
    const w = owned
      ? (owned.findLast((v) => v <= work * part) ?? owned[0]!)
      : Math.max(floor, Math.floor((work * part) / jump) * jump);
    if (w > work * MAX_PART || w <= Number(out[out.length - 1]?.weight ?? 0)) continue;
    out.push({ weight: String(w), reps });
  }
  return out;
}
