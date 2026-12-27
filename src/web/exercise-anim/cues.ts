import { animationOf } from './index';

/** Lo que dice la voz en cada fase. Pocas palabras y siempre las mismas: se graban una vez y se reconocen al instante. */
export const CUE_WORDS = [
  'Bajamos.',
  'Subimos.',
  'Empujamos.',
  'Jalamos.',
  'Regresamos.',
  'Abrimos.',
  'Cerramos.',
  'Estiramos.',
  'Doblamos.',
  'Giramos.',
  'Cadera atrás.',
  'Paso.',
] as const;
export type CueWord = (typeof CUE_WORDS)[number];
/** `at`: segundo del ciclo en que empieza la fase. `seconds`: lo que dura. */
export type MoveCue = { at: number; seconds: number; word: CueWord };

const [BAJA, SUBE, EMPUJA, JALA, REGRESA, ABRE, CIERRA, ESTIRA, DOBLA, GIRA, CADERA, PASO] = CUE_WORDS;

/** El texto de cada fase empieza con su verbo: de ahí sale la palabra. */
const BY_VERB: Record<string, CueWord> = {
  Baja: BAJA,
  Bájala: BAJA,
  Sube: SUBE,
  Súbelas: SUBE,
  Levántate: SUBE,
  Despega: SUBE,
  Empuja: EMPUJA,
  Jala: JALA,
  Regresa: REGRESA,
  Abre: ABRE,
  Cierra: CIERRA,
  Junta: CIERRA,
  Estira: ESTIRA,
  Dobla: DOBLA,
  Gira: GIRA,
};

/** Sin palabras: van demasiado rápido, cambian en cada paso o no tienen una fase clara. */
export const NO_CUES: ReadonlySet<string> = new Set([
  'ex_salto_cajon',
  'ex_burpees',
  'ex_kettlebell_swing',
  'fx_Freehand_Jump_Squat',
  'fx_Mountain_Climbers',
  'fx_Plyo_Push-up',
  'fx_Bottoms_Up',
  'fx_Russian_Twist',
  'fx_Flutter_Kicks',
  'fx_Scissor_Kick',
  'fx_Air_Bike',
  'fx_Inchworm',
  'fx_Spider_Crawl',
  'fx_Hip_Circles_prone',
  'fx_Star_Jump',
  'fx_Split_Jump',
  'fx_Knee_Tuck_Jump',
  'fx_Standing_Long_Jump',
  'fx_Lateral_Bound',
  'fx_Fast_Skipping',
  'fx_Double_Leg_Butt_Kick',
  'fx_Wind_Sprints',
  'fx_Monster_Walk',
  'fx_Kettlebell_Turkish_Get-Up_Squat_style',
  'fx_Kettlebell_Figure_8',
  'fx_Medicine_Ball_Chest_Pass',
  'fx_Overhead_Slam',
  'fx_Medicine_Ball_Full_Twist',
  'fx_Alternate_Heel_Touchers',
]);

const each = (words: (CueWord | null)[], ...ids: string[]) => ids.map((id) => [id, words] as const);
/** Palabras elegidas a mano, una por cada fase con movimiento; `null`: esa fase va en silencio. */
const BY_HAND: Record<string, (CueWord | null)[]> = Object.fromEntries([
  // El cuerpo sube, aunque el texto diga «empuja».
  ...each(
    [BAJA, SUBE],
    'ex_fondos',
    'ex_lagartijas',
    'fx_Push-Up_Wide',
    'fx_Push-Ups_-_Close_Triceps_Position',
    'fx_Incline_Push-Up',
    'fx_Incline_Push-Up_Close-Grip',
    'fx_Incline_Push-Up_Wide',
    'fx_Push-Ups_With_Feet_Elevated',
    'fx_Handstand_Push-Ups',
    'fx_Bench_Dips',
    'fx_Body_Tricep_Press',
    'fx_Hack_Squat',
    'fx_Straight-Arm_Dumbbell_Pullover',
    'fx_Bent-Arm_Dumbbell_Pullover',
    'fx_Dumbbell_Side_Bend',
    'fx_Kettlebell_Windmill',
    'fx_Kettlebell_One-Legged_Deadlift',
    'fx_Cable_Crunch',
    'fx_Natural_Glute_Ham_Raise',
  ),
  ...each([BAJA, SUBE, null, BAJA, SUBE, null], 'fx_Pushups_Close_and_Wide_Hand_Positions'),
  ...each(
    [PASO, BAJA, SUBE, PASO, BAJA, SUBE],
    'ex_zancadas',
    'fx_Dumbbell_Lunges',
    'fx_Dumbbell_Rear_Lunge',
    'fx_Barbell_Lunge',
  ),
  ...each(
    [CADERA, SUBE],
    'ex_peso_muerto_rumano',
    'fx_Stiff-Legged_Dumbbell_Deadlift',
    'fx_Stiff-Legged_Barbell_Deadlift',
    'fx_Band_Good_Morning',
    'fx_Pull_Through',
  ),
  ...each([SUBE, null, BAJA, null], 'ex_peso_muerto', 'fx_Trap_Bar_Deadlift', 'fx_Step-up_with_Knee_Raise'),
  ...each([BAJA, null, SUBE, null], 'ex_dominada_negativa'),
  ...each([BAJA, SUBE, null, null], 'fx_Kettlebell_Thruster'),
  ...each(
    [SUBE, BAJA],
    'fx_Reverse_Crunch',
    'fx_Leg_Lift',
    'fx_Elbow_to_Knee',
    'fx_Bent-Knee_Hip_Raise',
    'fx_Machine_Bicep_Curl',
    'fx_Glute_Kickback',
    'ex_dominada_escapular',
    'fx_Standing_Cable_Lift',
  ),
  ...each(
    [SUBE, BAJA, SUBE, BAJA],
    'fx_Cross-Body_Crunch',
    'fx_Alternate_Hammer_Curl',
    'fx_Alternate_Incline_Dumbbell_Curl',
    'fx_Alternating_Deltoid_Raise',
    'fx_Cross_Body_Hammer_Curl',
    'fx_Dumbbell_Alternate_Bicep_Curl',
  ),
  ...each([SUBE, BAJA], 'ex_dominadas', 'fx_V-Bar_Pullup'),
  ...each([JALA, BAJA, JALA, BAJA], 'fx_Alternating_Renegade_Row'),
  ...each([JALA, SUBE], 'ex_pullover', 'fx_Straight-Arm_Pulldown', 'fx_One_Arm_Lat_Pulldown'),
  ...each([ESTIRA, REGRESA], 'ex_rueda'),
  ...each([ESTIRA, REGRESA, ESTIRA, REGRESA], 'ex_bird_dog', 'fx_Dead_Bug'),
  ...each([DOBLA, BAJA], 'ex_curl_femoral', 'fx_Standing_Leg_Curl'),
  ...each([DOBLA, REGRESA], 'fx_Seated_Leg_Curl', 'fx_Exercise_Ball_Pull-In', 'fx_Cocoons', 'fx_Ab_Crunch_Machine'),
  ...each([DOBLA, ESTIRA], 'fx_Ball_Leg_Curl', 'fx_Flat_Bench_Leg_Pull-In', 'fx_Leg_Pull-In', 'fx_Seated_Leg_Tucks'),
  ...each([BAJA, ESTIRA], 'ex_press_frances'),
  ...each([CIERRA, REGRESA], 'fx_Band_Hip_Adductions', 'fx_Cable_Hip_Adduction'),
  ...each([EMPUJA, REGRESA], 'fx_One-Legged_Cable_Kickback'),
  ...each([EMPUJA, null], 'fx_Isometric_Chest_Squeezes'),
]);

type Moving = { at: number; seconds: number; text: string; word: CueWord | null | undefined };
/** Fases en que algo se mueve; las pausas entre ellas no se nombran. */
function phasesOf(id: string): Moving[] {
  const move = NO_CUES.has(id) ? undefined : animationOf(id);
  if (!move) return [];
  let at = 0;
  const moving = move.timeline.flatMap(([seconds, from, to, text]) => {
    const start = at;
    at += seconds;
    return from === to ? [] : [{ at: start, seconds, text }];
  });
  const hand = Object.hasOwn(BY_HAND, id) ? BY_HAND[id]! : null;
  return moving.map((p, i) => ({
    ...p,
    word: hand ? hand[i] : BY_VERB[p.text.split(/[\s.,:]/)[0]!],
  }));
}

/** Palabras del movimiento, en orden dentro del ciclo de la animación. Vacío: este ejercicio solo se cuenta. */
export const cuesOf = (id: string): MoveCue[] =>
  phasesOf(id).flatMap(({ at, seconds, word }) => (word ? [{ at, seconds, word }] : []));

/** Fases cuyo texto no dice qué palabra usar: hay que elegirla a mano arriba. */
export const unresolvedPhases = (id: string): string[] =>
  phasesOf(id)
    .filter((p) => p.word === undefined)
    .map((p) => p.text);
