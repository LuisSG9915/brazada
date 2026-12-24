import { LOAD, type LoadUnit } from '../shared/starting-weight';
import { weightOut, weightUnit, type UnitSystem } from '../shared/units';
import { getUnits } from './units';

const SUFFIX: Record<LoadUnit, string> = { cada_una: ' cada una', una: '', total_barra: ' total con barra', maquina: '' };
const LB_STEP = 5;
/** La barra de 20 kg es la de 45 lb. */
const EMPTY_BAR_LB = 45;

/** Peso inicial estimado, listo para la pantalla: `input` va en el campo y es el mismo número que se lee en los textos. */
export function startingWeight(ex: { exercise_id: string; est_weight_kg?: number; est_from_log?: boolean }, s: UnitSystem = getUnits()): { input: string; short: string; text: string } | null {
  if (!ex.est_weight_kg) return null;
  const load = ex.est_from_log ? undefined : LOAD[ex.exercise_id]?.load;
  let n = ex.est_weight_kg;
  if (s === 'imperial') {
    n = Math.floor(weightOut(n, s) / LB_STEP) * LB_STEP;
    if (load === 'total_barra') n = Math.max(EMPTY_BAR_LB, n);
  }
  if (n <= 0) return null;
  const short = `~${n} ${weightUnit(s)}`;
  return {
    input: String(n), short,
    text: `Empieza con ${short}${load ? SUFFIX[load] : ''} · estimado. Si te sobran más de 4 repeticiones, sube.`,
  };
}
