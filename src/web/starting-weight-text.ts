import { heldPieces } from '../shared/home-gear';
import { isLb } from '../shared/progression';
import { LOAD, type LoadUnit } from '../shared/starting-weight';
import { weightIn, weightOut, weightUnit, type UnitSystem } from '../shared/units';
import { getUnits } from './units';

const SUFFIX: Record<LoadUnit, string> = {
  cada_una: ' cada una',
  una: '',
  total_barra: ' total con barra',
  maquina: '',
};
const LB_STEP = 5;
/** La barra de 20 kg es la de 45 lb. */
const EMPTY_BAR_LB = 45;

/** Peso inicial estimado, listo para la pantalla: `input` va en el campo y es el mismo número que se lee en los textos. */
export function startingWeight(
  ex: { exercise_id: string; est_weight_kg?: number; est_from_log?: boolean; exact_weight?: true },
  s: UnitSystem = getUnits(),
): { input: string; short: string; text: string } | null {
  if (!ex.est_weight_kg) return null;
  const load = ex.est_from_log ? undefined : LOAD[ex.exercise_id]?.load;
  let n = ex.est_weight_kg;
  if (s === 'imperial' && ex.exact_weight) n = weightOut(n, s);
  else if (s === 'imperial') {
    n = Math.floor(weightOut(n, s) / LB_STEP) * LB_STEP;
    if (load === 'total_barra') n = Math.max(EMPTY_BAR_LB, n);
  }
  if (n <= 0) return null;
  const short = `~${n} ${weightUnit(s)}`;
  return {
    input: String(n),
    short,
    text: `Empieza con ${short}${load ? SUFFIX[load] : ''} · estimado. Si te sobran más de 4 repeticiones, sube.`,
  };
}

type Planned = { exercise_id: string; place?: string | null; weight_kg: number; exact_weight?: true };

/** El número en libras que la persona anotó, si este peso salió de un registro en libras; si no, null. */
function typedLb(kg: number): number | null {
  if (!isLb(kg)) return null;
  const lb = weightOut(kg, 'imperial');
  const same = (v: number) => v > 0 && Math.abs(weightIn(v, 'imperial') - kg) < 0.006;
  return [Math.round(lb), Math.round(lb / 2.5) * 2.5].find(same) ?? null;
}

/**
 * Peso recetado, como va en el campo. La receta se calcula en kilos: en libras se lleva al múltiplo de 5 más cercano,
 * que es el que existe en discos y mancuernas. Lo que la persona anotó en libras se queda exacto.
 */
export function plannedWeight(ex: Planned, s: UnitSystem = getUnits()): string {
  const kg = Number(ex.weight_kg);
  if (s === 'metric') return String(ex.weight_kg);
  if (ex.exact_weight) return String(weightOut(kg, s));
  const typed = typedLb(kg);
  if (typed != null) return String(typed);
  const bar = (LOAD[ex.exercise_id]?.equip ?? ex.place) === 'barra' && kg >= 20;
  return String(Math.max(bar ? EMPTY_BAR_LB : LB_STEP, Math.round(weightOut(kg, s) / LB_STEP) * LB_STEP));
}

/** Nota de progresión en la unidad de la persona, con el mismo peso que se lee en el campo. */
export function progressionText(
  ex: {
    exercise_id: string;
    place?: string | null;
    weight_kg?: number | null;
    progression_note?: string | null;
    exact_weight?: true;
  },
  s: UnitSystem = getUnits(),
): string {
  const note = ex.progression_note ?? '';
  if (s === 'metric') return note;
  const kilos = [...new Set([...note.matchAll(/(\d+(?:\.\d+)?) kg/g)].map((m) => Number(m[1])))];
  const text = new Map(kilos.map((kg) => [kg, plannedWeight({ ...ex, weight_kg: kg }, s)]));
  // Dos pesos en kilos pueden caer en el mismo disco de libras: el de antes se dice exacto, para no leer «20 lb → 20 lb».
  if (kilos.length === 2 && text.get(kilos[0]!) === text.get(kilos[1]!))
    text.set(kilos[0]!, String(weightOut(kilos[0]!, s)));
  return note.replace(/(\d+(?:\.\d+)?) kg/g, (_, n: string) => `${text.get(Number(n))} ${weightUnit(s)}`);
}

/** « cada una» si se sostienen dos iguales: el número es el de una, no la suma. */
export const eachText = (id: string): string => (heldPieces(id) === 2 ? ' cada una' : '');
export const LIGHTER_HINT = 'Si son distintas, anota la más ligera.';
export const eachHint = (id: string): string =>
  `Es el peso de cada ${/Kettlebell|Renegade/.test(id) ? 'kettlebell' : 'mancuerna'}. ${LIGHTER_HINT}`;
