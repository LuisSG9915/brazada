import type { TrainingProfile } from './training-profile';
import { KG_PER_LB, weightIn } from './units';

/*
 * Equipo de casa: qué hay, qué pide cada ejercicio y qué pesos se pueden usar.
 * Solo datos y funciones puras: no importa progresión ni peso inicial, que sí usan este módulo.
 */

export type Weights = {
  fixed: { kg: number; count: 1 | 2 }[];
  adjustable: { min_kg: number; max_kg: number; step_kg: number; count: 1 | 2 } | null;
};
export const BENCHES = ['no', 'plano', 'inclinable'] as const;
export const EXTRAS = ['anclaje', 'pelota_grande', 'balon', 'rueda', 'cajon', 'cuerda'] as const;
export type Extra = (typeof EXTRAS)[number];
export type HomeGear = {
  bench: (typeof BENCHES)[number];
  extras: Extra[];
  dumbbells: Weights;
  kettlebells: Weights;
};
export type Need = 'banco_plano' | 'banco_inclinable' | Extra | 'no_en_casa';
/** Lo que hay para una sesión en casa. `places` son las etiquetas de equipo del catálogo que se pueden usar. */
export type ResolvedGear = HomeGear & { places: Set<string> };

export const NEED_LABEL: Record<Need, string> = {
  banco_plano: 'banco',
  banco_inclinable: 'banco inclinable',
  anclaje: 'anclaje para ligas',
  pelota_grande: 'pelota grande',
  balon: 'balón medicinal',
  rueda: 'rueda abdominal',
  cajon: 'cajón o escalón firme',
  cuerda: 'cuerda',
  no_en_casa: 'equipo de gimnasio',
};
const PLACE_LABEL: Record<string, string> = {
  mancuernas: 'mancuernas',
  kettlebell: 'kettlebell',
  ligas: 'ligas',
  pelota: 'pelota',
  tapete: 'tapete',
  barra: 'barra y discos',
  maquinas: 'máquinas',
  poleas: 'poleas',
};

const BY_NEED: Record<Need, string[]> = {
  banco_plano: [
    'fx_Dumbbell_Bench_Press',
    'fx_One_Arm_Dumbbell_Bench_Press',
    'fx_Dumbbell_Bench_Press_with_Neutral_Grip',
    'fx_Close-Grip_Dumbbell_Press',
    'ex_aperturas',
    'ex_press_frances',
    'fx_Straight-Arm_Dumbbell_Pullover',
    'fx_Bent-Arm_Dumbbell_Pullover',
    'fx_Lying_Rear_Delt_Raise',
    'fx_Flutter_Kicks',
    'fx_Flat_Bench_Leg_Pull-In',
    'fx_Flat_Bench_Lying_Leg_Raise',
  ],
  banco_inclinable: [
    'ex_press_inclinado',
    'fx_Hammer_Grip_Incline_DB_Bench_Press',
    'fx_Incline_Dumbbell_Flyes',
    'fx_Incline_Dumbbell_Curl',
    'fx_Incline_Hammer_Curls',
    'fx_Alternate_Incline_Dumbbell_Curl',
    'fx_Dumbbell_Incline_Row',
    'fx_Reverse_Flyes',
    'fx_Reverse_Flyes_With_External_Rotation',
  ],
  cajon: [
    'ex_salto_cajon',
    'fx_Step-up_with_Knee_Raise',
    'fx_Dumbbell_Step_Ups',
    'fx_Dumbbell_Seated_One-Leg_Calf_Raise',
  ],
  rueda: ['ex_rueda'],
  cuerda: ['fx_Rope_Jumping'],
  anclaje: [
    'fx_Internal_Rotation_with_Band',
    'fx_Back_Flyes_-_With_Bands',
    'fx_Cross_Over_-_With_Bands',
    'fx_Band_Hip_Adductions',
    'ex_ligas_streamline',
  ],
  pelota_grande: [
    'fx_Exercise_Ball_Crunch',
    'fx_Ball_Leg_Curl',
    'fx_Exercise_Ball_Pull-In',
    'fx_Physioball_Hip_Bridge',
  ],
  balon: ['fx_Medicine_Ball_Chest_Pass', 'fx_Overhead_Slam', 'fx_Medicine_Ball_Full_Twist'],
  // Piden banco especial o a alguien que sujete.
  no_en_casa: [
    'fx_Decline_Dumbbell_Bench_Press',
    'fx_One_Arm_Dumbbell_Preacher_Curl',
    'fx_Natural_Glute_Ham_Raise',
    'fx_Hyperextensions_With_No_Hyperextension_Bench',
  ],
};
/** Lo que un ejercicio necesita además de su equipo principal. */
export const NEEDS: Record<string, Need> = Object.fromEntries(
  Object.entries(BY_NEED).flatMap(([need, ids]) => ids.map((id) => [id, need as Need])),
);
/** Mencionan un banco, pero una silla o mueble firme sirve igual. */
export const CHAIR_OK: ReadonlySet<string> = new Set([
  'ex_remo_mancuerna',
  'ex_sentadilla_bulgara',
  'ex_pajaros',
  'fx_Seated_Side_Lateral_Raise',
  'fx_Dumbbell_Squat_To_A_Bench',
  'fx_Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench',
  'fx_Palms-Down_Dumbbell_Wrist_Curl_Over_A_Bench',
  'fx_Bench_Dips',
  'fx_Incline_Push-Up',
  'fx_Incline_Push-Up_Close-Grip',
  'fx_Incline_Push-Up_Wide',
  'fx_Push-Ups_With_Feet_Elevated',
  'fx_Seated_Leg_Tucks',
]);

/** Se sostienen dos piezas iguales, aunque en cada repetición suba una sola. */
const TWO_HANDED: ReadonlySet<string> = new Set([
  'ex_press_inclinado',
  'fx_Dumbbell_Bench_Press',
  'fx_Dumbbell_Floor_Press',
  'fx_Decline_Dumbbell_Bench_Press',
  'fx_Dumbbell_Bench_Press_with_Neutral_Grip',
  'fx_Hammer_Grip_Incline_DB_Bench_Press',
  'fx_Dumbbell_Shoulder_Press',
  'fx_Arnold_Dumbbell_Press',
  'fx_Seated_Dumbbell_Press',
  'fx_Standing_Palms-In_Dumbbell_Press',
  'fx_Two-Arm_Kettlebell_Military_Press',
  'fx_Bent_Over_Two-Dumbbell_Row',
  'fx_Bent_Over_Two-Dumbbell_Row_With_Palms_In',
  'fx_Dumbbell_Incline_Row',
  'fx_Two-Arm_Kettlebell_Row',
  'fx_Dumbbell_Squat',
  'fx_Dumbbell_Squat_To_A_Bench',
  'ex_sentadilla_bulgara',
  'fx_Dumbbell_Lunges',
  'fx_Dumbbell_Rear_Lunge',
  'fx_Dumbbell_Step_Ups',
  'fx_Stiff-Legged_Dumbbell_Deadlift',
  'ex_curl_martillo',
  'fx_Dumbbell_Bicep_Curl',
  'fx_Alternate_Hammer_Curl',
  'fx_Dumbbell_Alternate_Bicep_Curl',
  'fx_Seated_Dumbbell_Curl',
  'fx_Cross_Body_Hammer_Curl',
  'fx_Alternate_Incline_Dumbbell_Curl',
  'fx_Incline_Dumbbell_Curl',
  'fx_Incline_Hammer_Curls',
  'fx_Zottman_Curl',
  'ex_press_frances',
  'fx_Tricep_Dumbbell_Kickback',
  'ex_elev_laterales',
  'ex_pajaros',
  'fx_Seated_Side_Lateral_Raise',
  'fx_Front_Dumbbell_Raise',
  'fx_Alternating_Deltoid_Raise',
  'fx_Dumbbell_Scaption',
  'fx_Reverse_Flyes',
  'fx_Reverse_Flyes_With_External_Rotation',
  'fx_Lying_Rear_Delt_Raise',
  'ex_aperturas',
  'fx_Incline_Dumbbell_Flyes',
  'fx_Dumbbell_Shrug',
  'fx_Standing_Dumbbell_Calf_Raise',
  'fx_Cuban_Press',
  'fx_Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench',
  'fx_Palms-Down_Dumbbell_Wrist_Curl_Over_A_Bench',
  'fx_Alternating_Renegade_Row',
  'fx_Kettlebell_Thruster',
]);
export const heldPieces = (id: string): 1 | 2 => (TWO_HANDED.has(id) ? 2 : 1);

/** Las libras se guardan en kilos con dos decimales: 20 lb pueden quedar en 9.07 o 9.08. */
export const sameKg = (a: number, b: number): boolean => Math.abs(a - b) <= 0.03;

const toLb = (kg: number) => Math.round((kg / KG_PER_LB) * 2) / 2;
/** ¿Se capturó en libras? 2.27 kg son 5 lb; 2.5 kg no es ningún escalón de libras. */
const isLbStep = (kg: number) =>
  Math.abs(kg * 4 - Math.round(kg * 4)) > 1e-6 && Math.abs(weightIn(toLb(kg), 'imperial') - kg) < 0.006;

function adjustableWeights(a: NonNullable<Weights['adjustable']>): number[] {
  const out: number[] = [];
  const lb = isLbStep(a.step_kg);
  const [from, step] = lb ? [toLb(a.min_kg), toLb(a.step_kg)] : [a.min_kg, a.step_kg];
  if (!(step > 0)) return out;
  for (let i = 0; i < 200; i++) {
    const kg = weightIn(from + i * step, lb ? 'imperial' : 'metric');
    if (kg > a.max_kg && !sameKg(kg, a.max_kg)) break;
    out.push(kg);
  }
  return out;
}

/**
 * Pesos que se pueden usar, del más ligero al más pesado. `undefined`: ese equipo no se mide en pesos o no los ha capturado, y
 * entonces no se supone nada. `[]`: los capturó y ninguno sirve para sostener `pieces` iguales.
 */
export function availableWeights(g: ResolvedGear, place: string, pieces: 1 | 2): number[] | undefined {
  const w = place === 'mancuernas' ? g.dumbbells : place === 'kettlebell' ? g.kettlebells : null;
  if (!w || (w.fixed.length === 0 && !w.adjustable)) return undefined;
  const all = [
    ...w.fixed.filter((f) => f.count >= pieces).map((f) => f.kg),
    ...(w.adjustable && w.adjustable.count >= pieces ? adjustableWeights(w.adjustable) : []),
  ].sort((a, b) => a - b);
  return all.filter((kg, i) => i === 0 || !sameKg(kg, all[i - 1]!));
}

/** Los pesos con que se puede hacer este ejercicio. */
export const weightsFor = (ex: { id: string; place?: string | null }, g: ResolvedGear): number[] | undefined =>
  availableWeights(g, ex.place ?? 'casa', heldPieces(ex.id));

const hasNeed = (need: Need, g: ResolvedGear): boolean =>
  need === 'no_en_casa'
    ? false
    : need === 'banco_plano'
      ? g.bench !== 'no'
      : need === 'banco_inclinable'
        ? g.bench === 'inclinable'
        : g.extras.includes(need);

/** Los del catálogo empiezan así; de los que creó la persona no se sabe qué equipo piden. */
const IN_CATALOG = /^(ex|fx)_/;

/** Lo que falta para hacerlo en casa, en palabras. Vacío: se puede. */
export function missingFor(ex: { id: string; place?: string | null }, g: ResolvedGear): string[] {
  if (!IN_CATALOG.test(ex.id)) return [];
  const place = ex.place ?? 'casa';
  const need = NEEDS[ex.id];
  const out: string[] = [];
  const hasPlace = place === 'casa' || g.places.has(place);
  // «Pelota» sola no dice cuál: la nombra su necesidad.
  if (!hasPlace && !(place === 'pelota' && need)) out.push(PLACE_LABEL[place] ?? 'equipo de gimnasio');
  if (need && !hasNeed(need, g)) out.push(NEED_LABEL[need]);
  if (hasPlace && weightsFor(ex, g)?.length === 0)
    out.push(place === 'kettlebell' ? 'un par de kettlebells del mismo peso' : 'un par de mancuernas del mismo peso');
  return out;
}

const NO_WEIGHTS: Weights = { fixed: [], adjustable: null };
export const EMPTY_GEAR: HomeGear = { bench: 'no', extras: [], dumbbells: NO_WEIGHTS, kettlebells: NO_WEIGHTS };
const BALLS: readonly Extra[] = ['pelota_grande', 'balon'];

/**
 * Lo que hay en casa según el perfil. Lo que no se sabe no se da por hecho, y lo desmarcado en `equipment.casa` manda sobre el
 * detalle guardado.
 */
export function resolveGear(tp: Pick<TrainingProfile, 'equipment'> | null): ResolvedGear {
  const casa = new Set(tp?.equipment.casa ?? []);
  const d = tp?.equipment.casa_detalle ?? EMPTY_GEAR;
  // «Pelota» marcada sin decir cuál: vale por las dos.
  const anyBall = casa.has('pelota') && !d.extras.some((x) => BALLS.includes(x));
  return {
    places: new Set(['casa', ...casa]),
    bench: d.bench,
    extras: EXTRAS.filter((x) =>
      BALLS.includes(x)
        ? casa.has('pelota') && (anyBall || d.extras.includes(x))
        : d.extras.includes(x) && (x !== 'anclaje' || casa.has('ligas')),
    ),
    dumbbells: casa.has('mancuernas') ? d.dumbbells : NO_WEIGHTS,
    kettlebells: casa.has('kettlebell') ? d.kettlebells : NO_WEIGHTS,
  };
}
