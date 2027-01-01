import { leastTrained, type RecentLoad } from './rotation';
import { MIN_EXERCISES, fillGym, pickFill, shortNote, type HomeFill } from './fill-gym';
import { muscleOf } from './muscle-group';
import { AVOID_BACK, AVOID_JUMP, AVOID_KNEE, AVOID_SHOULDER } from './exercise-meta';
import type { DerivedConstraints, ReadinessSummary } from './readiness';
import { chooseAutoKind } from './readiness';
import { BASE_PACE_100_S, estimateSeriesDuration } from './swim';
import { swimZones } from './css';
import type { Goal } from './progression';
import type { Combine, SportActivity } from './training-profile';

export type SwimFocus = 'auto' | 'tecnica' | 'aerobico' | 'umbral' | 'velocidad' | 'recuperacion';
export type SwimStroke = 'crol' | 'dorso' | 'pecho' | 'mariposa' | 'combinado' | 'patada' | 'pull' | 'libre';
export type SwimBlockType = 'calentamiento' | 'tecnica' | 'principal' | 'afloje';
export type GymPlace = 'cualquiera' | 'casa' | 'ligas' | 'mancuernas' | 'kettlebell' | 'pelota' | 'gimnasio';

export type SuggestPrefs = {
  mode: 'auto' | 'swim' | 'gym' | 'casa' | 'walk' | 'sport' | 'rest';
  /** Deporte pedido; solo con mode 'sport'. */
  activity?: SportActivity;
  duration_min: number;
  allowedPlaces?: Set<string>;
  focus?: SwimFocus;
  equipment?: string[];
  place?: GymPlace;
  note?: string;
  exclude_template_id?: string;
  goal?: Goal;
  protectShoulders?: ShoulderCare;
  noSwimFallback?: boolean;
  /** Cardio al final de las pesas; 'ninguno' apaga el del plan. */
  combine?: Combine | 'ninguno';
};

export type CatalogExercise = {
  id: string;
  name: string;
  muscle_groups: string[];
  place: string | null;
  images: string[];
};

export type SuggestedSwimBlock = {
  block: SwimBlockType;
  reps: number;
  distance_m: number;
  stroke: SwimStroke;
  rest_s: number | null;
  send_off_s: number | null;
  equipment: string[];
  notes?: string;
};

export type SuggestedGymExercise = {
  exercise_id: string;
  name: string;
  images: string[];
  sets: number;
  reps: number;
  rir: number;
  rest_s: number;
  notes?: string;
  weight_kg?: number | null;
  /** Peso inicial estimado (kg). Va aparte de weight_kg para que nunca se lea como un dato de la persona. */
  est_weight_kg?: number;
  /** La estimación sale de su propio registro: no se sabe si anotó una mancuerna o la suma. */
  est_from_log?: boolean;
  /** Repeticiones pedidas antes de ajustarlas al peso más ligero que hay en casa. */
  reps_before_est?: number;
  progression_note?: string | null;
  /** El peso sale del inventario de casa: se muestra tal cual, sin llevarlo a otro escalón. */
  exact_weight?: true;
  /** Ya no se puede avanzar con los pesos que hay en casa. */
  capped?: true;
  place?: string | null;
  /** Ejercicio de la rutina al que sustituye, si se cambió a media sesión. */
  swapped_from?: string;
  /** Superserie: se alterna con el ejercicio que sigue. La elige la persona en el reproductor. */
  superset_next?: boolean;
};

export type PrehabEquipment = 'ligas' | 'poleas' | 'casa';

export type PrehabExercise = {
  exercise_id?: string;
  name: string;
  sets: number;
  reps: number;
  rest_s: number;
  equipment: PrehabEquipment;
  notes?: string;
};

export type PrehabBlock = {
  title: string;
  duration_min: number;
  exercises: PrehabExercise[];
};

export type TimedExercise = {
  exercise_id: string;
  name: string;
  images: string[];
  place: string | null;
  work_s: number;
  rest_s: number;
  notes?: string;
};

export type WarmupBlock = { duration_min: number; exercises: TimedExercise[] };

export type CardioBlock = TimedExercise & {
  duration_min: number;
  rounds: number;
  level: number;
  impact: boolean;
  /** Por qué no se sugiere la cuerda pedida. */
  substitution?: 'dolor_pierna' | 'dolor_espalda' | 'dolor' | 'salud' | 'fatiga' | 'sin_cuerda';
  progression_note?: string;
};

export type SportSuggestion = {
  kind: 'sport';
  activity: string;
  minutes: number;
  intensity: 'suave' | 'media' | 'fuerte';
  rpe: number;
  text: string;
};

export type SuggestedWorkout = {
  /** Por qué falta un músculo, si es por equipo de casa. */
  short_note?: string;
  kind: 'swim' | 'gym' | 'rest' | 'walk' | 'coach' | 'sport';
  template_id: string;
  title: string;
  focus: string;
  estimated_duration_min: number;
  target_rpe: number;
  total_distance_m?: number;
  rationale_es: string;
  swim_blocks?: SuggestedSwimBlock[];
  gym_exercises?: SuggestedGymExercise[];
  prehab_block?: PrehabBlock;
  /** Fuera de gym_exercises: una app anterior los ignora en vez de guardar segundos como repeticiones. */
  warmup_block?: WarmupBlock;
  cardio_block?: CardioBlock;
  /** Tramos cronometrados seguidos, sin descanso entre ellos (correr y caminar). */
  interval_steps?: TimedExercise[];
  combine?: Combine;
  rest_activities?: string[];
  walk?: { minutes: number; distance_km: number; pace: 'suave' | 'ligero' | 'rapido' };
  coach?: { activity: 'natacion' | 'gimnasio'; focus_es: string };
  sport?: SportSuggestion;
  tomorrow_note?: string;
  activity?: 'natacion' | 'gimnasio' | 'casa' | 'caminata' | 'carrera' | 'bici' | 'futbol';
};

export type SwimTemplate = {
  id: string;
  title: string;
  focus: Exclude<SwimFocus, 'auto'>;
  baseRpe: number;
  summary: string;
  usesButterfly?: boolean;
  usesPaddles?: boolean;
  usesBreaststrokeKick?: boolean;
  shoulderSafe?: boolean;
  blocks: SuggestedSwimBlock[];
};

export const SWIM_TEMPLATES: SwimTemplate[] = [
  {
    id: 'swim_rec_01',
    title: 'Recuperación activa y soltura',
    focus: 'recuperacion',
    baseRpe: 3,
    shoulderSafe: true,
    summary: 'Nado continuo suave con patada ligera y afloje largo.',
    blocks: [
      {
        block: 'calentamiento',
        reps: 4,
        distance_m: 50,
        stroke: 'crol',
        rest_s: 20,
        send_off_s: null,
        equipment: [],
        notes: 'Muy suave, respiración cómoda',
      },
      {
        block: 'tecnica',
        reps: 6,
        distance_m: 50,
        stroke: 'patada',
        rest_s: 20,
        send_off_s: null,
        equipment: ['aletas'],
        notes: 'Patada lateral y de crol sin forzar hombros',
      },
      {
        block: 'principal',
        reps: 6,
        distance_m: 100,
        stroke: 'dorso',
        rest_s: 20,
        send_off_s: null,
        equipment: [],
        notes: 'Alternar 50 dorso / 50 crol relajado',
      },
      { block: 'afloje', reps: 2, distance_m: 100, stroke: 'libre', rest_s: 20, send_off_s: null, equipment: [] },
    ],
  },
  {
    id: 'swim_tec_01',
    title: 'Técnica de crol y deslizamiento',
    focus: 'tecnica',
    baseRpe: 4,
    summary: 'Drills de recobro, agarre y respiración bilateral.',
    blocks: [
      { block: 'calentamiento', reps: 4, distance_m: 50, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      {
        block: 'tecnica',
        reps: 8,
        distance_m: 50,
        stroke: 'crol',
        rest_s: 20,
        send_off_s: null,
        equipment: ['snorkel'],
        notes: '25 m punto muerto o roce de axila + 25 m crol largo',
      },
      {
        block: 'principal',
        reps: 6,
        distance_m: 100,
        stroke: 'crol',
        rest_s: 20,
        send_off_s: null,
        equipment: [],
        notes: 'Contar brazadas por largo, ritmo controlado',
      },
      { block: 'afloje', reps: 4, distance_m: 50, stroke: 'dorso', rest_s: 15, send_off_s: null, equipment: [] },
    ],
  },
  {
    id: 'swim_tec_hombro',
    title: 'Patada y dorso cuidando el hombro',
    focus: 'tecnica',
    baseRpe: 4,
    shoulderSafe: true,
    summary: 'Prioridad a patada, posición hidrodinámica y dorso suave.',
    blocks: [
      { block: 'calentamiento', reps: 4, distance_m: 50, stroke: 'dorso', rest_s: 20, send_off_s: null, equipment: [] },
      {
        block: 'tecnica',
        reps: 8,
        distance_m: 50,
        stroke: 'patada',
        rest_s: 20,
        send_off_s: null,
        equipment: ['aletas'],
        notes: 'Patada lateral con brazo extendido, sin tabla si molesta',
      },
      {
        block: 'principal',
        reps: 6,
        distance_m: 100,
        stroke: 'dorso',
        rest_s: 20,
        send_off_s: null,
        equipment: [],
        notes: 'Rotación limpia de cadera sin forzar rango',
      },
      { block: 'afloje', reps: 4, distance_m: 50, stroke: 'patada', rest_s: 15, send_off_s: null, equipment: [] },
    ],
  },
  {
    id: 'swim_aer_01',
    title: 'Aeróbico en series de 100 m',
    focus: 'aerobico',
    baseRpe: 5,
    summary: 'Volumen continuo en bloques de 100 m con descanso corto.',
    blocks: [
      { block: 'calentamiento', reps: 3, distance_m: 100, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      { block: 'tecnica', reps: 4, distance_m: 50, stroke: 'patada', rest_s: 15, send_off_s: null, equipment: [] },
      {
        block: 'principal',
        reps: 10,
        distance_m: 100,
        stroke: 'crol',
        rest_s: 15,
        send_off_s: null,
        equipment: [],
        notes: 'Ritmo aeróbico parejo de la 1 a la 10',
      },
      { block: 'afloje', reps: 2, distance_m: 100, stroke: 'dorso', rest_s: 15, send_off_s: null, equipment: [] },
    ],
  },
  {
    id: 'swim_aer_02',
    title: 'Fondo aeróbico en series de 200 m',
    focus: 'aerobico',
    baseRpe: 6,
    usesPaddles: true,
    summary: 'Resistencia continua con series largas de 200 m.',
    blocks: [
      { block: 'calentamiento', reps: 2, distance_m: 150, stroke: 'crol', rest_s: 20, send_off_s: null, equipment: [] },
      {
        block: 'tecnica',
        reps: 4,
        distance_m: 50,
        stroke: 'pull',
        rest_s: 15,
        send_off_s: null,
        equipment: ['pull_buoy'],
      },
      {
        block: 'principal',
        reps: 6,
        distance_m: 200,
        stroke: 'crol',
        rest_s: 20,
        send_off_s: null,
        equipment: ['paletas'],
        notes: 'Respiración estable cada 3 brazadas',
      },
      { block: 'afloje', reps: 2, distance_m: 100, stroke: 'libre', rest_s: 15, send_off_s: null, equipment: [] },
    ],
  },
  {
    id: 'swim_aer_piramide',
    title: 'Pirámide aeróbica progresiva',
    focus: 'aerobico',
    baseRpe: 6,
    summary: 'Escalera 100–200–200–100 m manteniendo técnica firme.',
    blocks: [
      { block: 'calentamiento', reps: 4, distance_m: 50, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      { block: 'principal', reps: 4, distance_m: 100, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      {
        block: 'principal',
        reps: 4,
        distance_m: 200,
        stroke: 'crol',
        rest_s: 20,
        send_off_s: null,
        equipment: ['pull_buoy'],
        notes: 'Descenso controlado en las últimas dos',
      },
      { block: 'afloje', reps: 4, distance_m: 50, stroke: 'dorso', rest_s: 15, send_off_s: null, equipment: [] },
    ],
  },
  {
    id: 'swim_umb_01',
    title: 'Umbral en series de 100 m',
    focus: 'umbral',
    baseRpe: 7,
    usesPaddles: true,
    summary: 'Bloque principal exigente con descanso corto para sostener ritmo.',
    blocks: [
      { block: 'calentamiento', reps: 4, distance_m: 100, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      {
        block: 'tecnica',
        reps: 4,
        distance_m: 50,
        stroke: 'crol',
        rest_s: 20,
        send_off_s: null,
        equipment: [],
        notes: 'Progresivas de 1 a 4',
      },
      {
        block: 'principal',
        reps: 10,
        distance_m: 100,
        stroke: 'crol',
        rest_s: 15,
        send_off_s: null,
        equipment: ['paletas'],
        notes: 'Ritmo fuerte pero sostenible en todas las reps',
      },
      { block: 'afloje', reps: 4, distance_m: 50, stroke: 'libre', rest_s: 15, send_off_s: null, equipment: [] },
    ],
  },
  {
    id: 'swim_umb_02',
    title: 'Series negativas de 150 m',
    focus: 'umbral',
    baseRpe: 7,
    summary: 'Cerrar cada 150 m más rápido que como empezó.',
    blocks: [
      { block: 'calentamiento', reps: 3, distance_m: 100, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      {
        block: 'tecnica',
        reps: 4,
        distance_m: 50,
        stroke: 'patada',
        rest_s: 15,
        send_off_s: null,
        equipment: ['aletas'],
      },
      {
        block: 'principal',
        reps: 6,
        distance_m: 150,
        stroke: 'crol',
        rest_s: 20,
        send_off_s: null,
        equipment: [],
        notes: 'Últimos 50 m de cada serie al 85–90 %',
      },
      { block: 'afloje', reps: 2, distance_m: 100, stroke: 'dorso', rest_s: 15, send_off_s: null, equipment: [] },
    ],
  },
  {
    id: 'swim_vel_01',
    title: 'Velocidad controlada en 50 m',
    focus: 'velocidad',
    baseRpe: 8,
    summary: 'Repeticiones cortas de alta calidad con recuperación amplia.',
    blocks: [
      { block: 'calentamiento', reps: 4, distance_m: 100, stroke: 'crol', rest_s: 20, send_off_s: null, equipment: [] },
      {
        block: 'tecnica',
        reps: 4,
        distance_m: 50,
        stroke: 'patada',
        rest_s: 20,
        send_off_s: null,
        equipment: ['aletas'],
      },
      {
        block: 'principal',
        reps: 8,
        distance_m: 50,
        stroke: 'crol',
        rest_s: 45,
        send_off_s: null,
        equipment: [],
        notes: 'Salida explosiva y frecuencia alta',
      },
      { block: 'afloje', reps: 4, distance_m: 100, stroke: 'libre', rest_s: 20, send_off_s: null, equipment: [] },
    ],
  },
  {
    id: 'swim_vel_02',
    title: 'Sprints cortos con aletas',
    focus: 'velocidad',
    baseRpe: 8,
    summary: 'Aceleraciones breves con recuperación completa entre series.',
    blocks: [
      { block: 'calentamiento', reps: 4, distance_m: 75, stroke: 'crol', rest_s: 20, send_off_s: null, equipment: [] },
      { block: 'tecnica', reps: 4, distance_m: 50, stroke: 'crol', rest_s: 20, send_off_s: null, equipment: [] },
      {
        block: 'principal',
        reps: 10,
        distance_m: 25,
        stroke: 'crol',
        rest_s: 35,
        send_off_s: null,
        equipment: ['aletas'],
        notes: 'Máxima velocidad manteniendo largo de brazada',
      },
      { block: 'afloje', reps: 4, distance_m: 100, stroke: 'dorso', rest_s: 15, send_off_s: null, equipment: [] },
    ],
  },
  {
    id: 'swim_mix_01',
    title: 'Combinado de 4 estilos',
    focus: 'aerobico',
    baseRpe: 6,
    usesButterfly: true,
    usesBreaststrokeKick: true,
    summary: 'Alternancia de estilos para variar estímulo y técnica.',
    blocks: [
      { block: 'calentamiento', reps: 4, distance_m: 50, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      {
        block: 'tecnica',
        reps: 4,
        distance_m: 50,
        stroke: 'mariposa',
        rest_s: 20,
        send_off_s: null,
        equipment: ['aletas'],
        notes: '25 m patada + 25 m estilo',
      },
      {
        block: 'principal',
        reps: 6,
        distance_m: 100,
        stroke: 'combinado',
        rest_s: 25,
        send_off_s: null,
        equipment: [],
      },
      { block: 'principal', reps: 4, distance_m: 100, stroke: 'pecho', rest_s: 20, send_off_s: null, equipment: [] },
      { block: 'afloje', reps: 2, distance_m: 100, stroke: 'dorso', rest_s: 15, send_off_s: null, equipment: [] },
    ],
  },
];

type GymSlot = {
  candidates: string[];
  sets: number;
  reps: number;
  rir: number;
  rest_s: number;
  notes?: string;
  optional?: boolean;
};

export type GymTemplate = {
  id: string;
  title: string;
  focus: string;
  baseRpe: number;
  summary: string;
  shoulderSafe?: boolean;
  recoverySafe?: boolean;
  slots: GymSlot[];
};

export const GYM_TEMPLATES: GymTemplate[] = [
  {
    id: 'gym_hombro_core',
    title: 'Preventivo de hombro y core',
    focus: 'preventivo',
    baseRpe: 4,
    shoulderSafe: true,
    recoverySafe: true,
    summary: 'Estabilidad escapular, manguito rotador y zona media sin sobrecarga.',
    slots: [
      {
        candidates: [
          'ex_rot_externa',
          'fx_External_Rotation',
          'fx_Internal_Rotation_with_Band',
          'fx_Medicine_Ball_Full_Twist',
        ],
        sets: 3,
        reps: 15,
        rir: 3,
        rest_s: 45,
        notes: 'Movimiento lento y controlado',
      },
      {
        candidates: ['fx_Band_Pull_Apart', 'ex_face_pull', 'ex_pajaros', 'fx_Reverse_Flyes', 'fx_Overhead_Slam'],
        sets: 3,
        reps: 15,
        rir: 3,
        rest_s: 45,
      },
      {
        candidates: ['ex_plancha', 'fx_Exercise_Ball_Pull-In'],
        sets: 3,
        reps: 40,
        rir: 3,
        rest_s: 45,
        notes: 'Segundos de retención o reps controladas',
      },
      {
        candidates: ['ex_pallof', 'ex_plancha_lateral', 'fx_Exercise_Ball_Crunch', 'fx_Kettlebell_Figure_8'],
        sets: 3,
        reps: 12,
        rir: 3,
        rest_s: 45,
      },
      { candidates: ['ex_bird_dog', 'fx_Dead_Bug', 'fx_Physioball_Hip_Bridge'], sets: 3, reps: 12, rir: 3, rest_s: 45 },
    ],
  },
  {
    id: 'gym_traccion_espalda',
    title: 'Tracción, espalda y postura',
    focus: 'traccion',
    baseRpe: 6,
    shoulderSafe: true,
    summary: 'Fuerza de jalón para la espalda y el equilibrio del hombro.',
    slots: [
      {
        candidates: [
          'ex_dominadas',
          'ex_jalon_pecho',
          'ex_ligas_streamline',
          'fx_Two-Arm_Kettlebell_Row',
          'fx_Bent_Over_Two-Dumbbell_Row',
          'fx_Overhead_Slam',
        ],
        sets: 4,
        reps: 10,
        rir: 2,
        rest_s: 75,
      },
      {
        candidates: [
          'ex_remo_mancuerna',
          'ex_remo_barra',
          'ex_remo_sentado',
          'fx_Back_Flyes_-_With_Bands',
          'fx_Alternating_Renegade_Row',
        ],
        sets: 4,
        reps: 10,
        rir: 2,
        rest_s: 75,
      },
      {
        candidates: ['ex_pullover', 'fx_Straight-Arm_Dumbbell_Pullover', 'fx_Band_Pull_Apart'],
        sets: 3,
        reps: 12,
        rir: 2,
        rest_s: 60,
      },
      {
        candidates: ['ex_face_pull', 'ex_pajaros', 'ex_rot_externa', 'fx_Reverse_Flyes_With_External_Rotation'],
        sets: 3,
        reps: 15,
        rir: 3,
        rest_s: 45,
      },
      { candidates: ['ex_plancha', 'ex_bird_dog', 'fx_Dead_Bug'], sets: 3, reps: 35, rir: 2, rest_s: 45 },
    ],
  },
  {
    id: 'gym_empuje_tren_sup',
    title: 'Empuje de tren superior',
    focus: 'empuje',
    baseRpe: 6,
    summary: 'Fuerza de pecho, hombro y tríceps.',
    slots: [
      {
        candidates: ['ex_press_banca', 'fx_Dumbbell_Bench_Press', 'ex_lagartijas', 'fx_Medicine_Ball_Chest_Pass'],
        sets: 4,
        reps: 10,
        rir: 2,
        rest_s: 75,
      },
      {
        candidates: ['ex_press_inclinado', 'fx_Dumbbell_Floor_Press', 'fx_Cross_Over_-_With_Bands'],
        sets: 3,
        reps: 12,
        rir: 2,
        rest_s: 60,
      },
      {
        candidates: [
          'ex_press_militar',
          'fx_Dumbbell_Shoulder_Press',
          'fx_Shoulder_Press_-_With_Bands',
          'fx_Two-Arm_Kettlebell_Military_Press',
        ],
        sets: 3,
        reps: 10,
        rir: 2,
        rest_s: 60,
      },
      {
        candidates: [
          'ex_ext_triceps',
          'ex_press_frances',
          'fx_Speed_Band_Overhead_Triceps',
          'fx_Tricep_Dumbbell_Kickback',
        ],
        sets: 3,
        reps: 12,
        rir: 2,
        rest_s: 45,
      },
      { candidates: ['ex_plancha', 'fx_Dead_Bug'], sets: 3, reps: 35, rir: 2, rest_s: 45 },
    ],
  },
  {
    id: 'gym_pierna_potencia',
    title: 'Pierna y potencia',
    focus: 'pierna',
    baseRpe: 7,
    summary: 'Fuerza de pierna, glúteo y pantorrilla.',
    slots: [
      {
        candidates: [
          'ex_sentadilla',
          'ex_sentadilla_goblet',
          'fx_Dumbbell_Squat',
          'fx_Squats_-_With_Bands',
          'fx_Bodyweight_Squat',
          'fx_Physioball_Hip_Bridge',
        ],
        sets: 4,
        reps: 10,
        rir: 2,
        rest_s: 90,
      },
      {
        candidates: [
          'ex_peso_muerto_rumano',
          'fx_Stiff-Legged_Dumbbell_Deadlift',
          'fx_Kettlebell_One-Legged_Deadlift',
          'fx_Band_Good_Morning',
          'fx_Ball_Leg_Curl',
        ],
        sets: 3,
        reps: 10,
        rir: 2,
        rest_s: 75,
      },
      {
        candidates: ['ex_hip_thrust', 'fx_Butt_Lift_Bridge', 'fx_Hip_Lift_with_Band', 'fx_Physioball_Hip_Bridge'],
        sets: 3,
        reps: 12,
        rir: 2,
        rest_s: 60,
      },
      {
        candidates: ['ex_zancadas', 'fx_Dumbbell_Lunges', 'fx_Monster_Walk', 'fx_Single_Leg_Glute_Bridge'],
        sets: 3,
        reps: 10,
        rir: 2,
        rest_s: 60,
        optional: true,
      },
      {
        candidates: ['ex_pantorrilla', 'fx_Standing_Dumbbell_Calf_Raise', 'fx_Calf_Raises_-_With_Bands', 'ex_plancha'],
        sets: 3,
        reps: 15,
        rir: 2,
        rest_s: 45,
      },
    ],
  },
  {
    id: 'gym_fullbody_nadador',
    title: 'Fuerza de cuerpo completo',
    focus: 'completo',
    baseRpe: 6,
    summary: 'Sesión balanceada de tracción, pierna, estabilidad y core.',
    slots: [
      {
        candidates: [
          'ex_jalon_pecho',
          'ex_remo_mancuerna',
          'ex_ligas_streamline',
          'fx_Two-Arm_Kettlebell_Row',
          'fx_Overhead_Slam',
        ],
        sets: 3,
        reps: 12,
        rir: 2,
        rest_s: 60,
      },
      {
        candidates: [
          'ex_hip_thrust',
          'ex_sentadilla_goblet',
          'fx_Dumbbell_Squat',
          'fx_Butt_Lift_Bridge',
          'fx_Hip_Lift_with_Band',
          'fx_Physioball_Hip_Bridge',
        ],
        sets: 3,
        reps: 12,
        rir: 2,
        rest_s: 60,
      },
      {
        candidates: [
          'ex_lagartijas',
          'fx_Dumbbell_Bench_Press',
          'ex_press_banca',
          'fx_Cross_Over_-_With_Bands',
          'fx_Medicine_Ball_Chest_Pass',
        ],
        sets: 3,
        reps: 10,
        rir: 2,
        rest_s: 60,
        optional: true,
      },
      {
        candidates: [
          'ex_rot_externa',
          'fx_Band_Pull_Apart',
          'ex_face_pull',
          'fx_Reverse_Flyes',
          'fx_Kettlebell_Figure_8',
        ],
        sets: 3,
        reps: 15,
        rir: 3,
        rest_s: 45,
      },
      { candidates: ['ex_plancha', 'fx_Dead_Bug', 'fx_Exercise_Ball_Crunch'], sets: 3, reps: 35, rir: 2, rest_s: 45 },
    ],
  },
  {
    id: 'gym_casa_fuerza_core',
    title: 'Fuerza y core en casa',
    focus: 'casa',
    baseRpe: 5,
    summary: 'Sesión sin equipo centrada en empuje, cadera y zona media.',
    slots: [
      { candidates: ['ex_lagartijas'], sets: 3, reps: 12, rir: 2, rest_s: 60, optional: true },
      {
        candidates: ['fx_Bodyweight_Squat', 'ex_zancadas', 'fx_Butt_Lift_Bridge'],
        sets: 3,
        reps: 15,
        rir: 2,
        rest_s: 60,
      },
      { candidates: ['fx_Single_Leg_Glute_Bridge', 'fx_Butt_Lift_Bridge'], sets: 3, reps: 12, rir: 2, rest_s: 45 },
      { candidates: ['ex_plancha', 'ex_plancha_lateral'], sets: 3, reps: 40, rir: 2, rest_s: 45 },
      { candidates: ['ex_bird_dog', 'fx_Dead_Bug', 'ex_superman'], sets: 3, reps: 12, rir: 3, rest_s: 45 },
    ],
  },
  {
    id: 'gym_ligas_seco',
    title: 'Trabajo en seco con ligas',
    focus: 'ligas',
    baseRpe: 5,
    shoulderSafe: true,
    summary: 'Jalón con liga, rotadores del hombro y estabilidad de cadera.',
    slots: [
      { candidates: ['ex_ligas_streamline'], sets: 4, reps: 15, rir: 2, rest_s: 45, notes: 'Mantener codos altos' },
      { candidates: ['ex_rot_externa', 'fx_Internal_Rotation_with_Band'], sets: 3, reps: 15, rir: 3, rest_s: 45 },
      { candidates: ['fx_Band_Pull_Apart', 'fx_Back_Flyes_-_With_Bands'], sets: 3, reps: 15, rir: 3, rest_s: 45 },
      { candidates: ['fx_Hip_Lift_with_Band', 'fx_Monster_Walk'], sets: 3, reps: 15, rir: 2, rest_s: 45 },
    ],
  },
  {
    id: 'gym_core_movilidad',
    title: 'Core y estabilidad lumbar',
    focus: 'core',
    baseRpe: 4,
    shoulderSafe: true,
    recoverySafe: true,
    summary: 'Estabilidad central y control postural de bajo impacto.',
    slots: [
      { candidates: ['ex_bird_dog', 'fx_Exercise_Ball_Pull-In'], sets: 3, reps: 12, rir: 3, rest_s: 45 },
      { candidates: ['fx_Dead_Bug', 'fx_Exercise_Ball_Crunch'], sets: 3, reps: 12, rir: 3, rest_s: 45 },
      { candidates: ['ex_plancha', 'fx_Medicine_Ball_Full_Twist'], sets: 3, reps: 35, rir: 3, rest_s: 45 },
      { candidates: ['ex_plancha_lateral', 'fx_Physioball_Hip_Bridge'], sets: 3, reps: 25, rir: 3, rest_s: 45 },
      { candidates: ['ex_pallof', 'ex_superman'], sets: 3, reps: 12, rir: 3, rest_s: 45, optional: true },
    ],
  },
];

const BLOCKED_SHOULDER_IDS = new Set([
  'ex_press_banca',
  'ex_press_inclinado',
  'ex_aperturas',
  'ex_lagartijas',
  'ex_fondos',
  'ex_press_militar',
  'ex_elev_laterales',
  'fx_Dumbbell_Bench_Press',
  'fx_Dumbbell_Floor_Press',
  'fx_Dumbbell_Shoulder_Press',
  'fx_Arnold_Dumbbell_Press',
  'fx_Front_Dumbbell_Raise',
  'fx_Shoulder_Press_-_With_Bands',
  'fx_Cross_Over_-_With_Bands',
  'fx_Two-Arm_Kettlebell_Military_Press',
  'fx_Kettlebell_Thruster',
  'fx_Medicine_Ball_Chest_Pass',
  'fx_Dips_-_Triceps_Version',
  'fx_Push-Up_Wide',
  'fx_Push-Ups_-_Close_Triceps_Position',
  'fx_Incline_Push-Up',
  'fx_Push-Ups_With_Feet_Elevated',
  'fx_Push_Up_to_Side_Plank',
  'fx_Plyo_Push-up',
  'fx_Handstand_Push-Ups',
  // Colgarse o jalar el peso del cuerpo con el brazo arriba.
  'ex_dominadas',
  'ex_dominada_negativa',
  'ex_dominada_escapular',
  'ex_colgarse',
  'ex_elev_piernas',
  'fx_Chin-Up',
  'fx_V-Bar_Pullup',
  'fx_Band_Assisted_Pull-Up',
  'fx_Hanging_Pike',
  'fx_Wind_Sprints',
  // Carga por encima de la cabeza, elevaciones del brazo y apoyo brusco en las manos.
  'fx_Overhead_Slam',
  'fx_Kettlebell_Turkish_Get-Up_Squat_style',
  'fx_Kettlebell_Windmill',
  'fx_Cuban_Press',
  'fx_Dumbbell_Scaption',
  'fx_Upright_Row_-_With_Bands',
  'fx_Lateral_Raise_-_With_Bands',
  'fx_Speed_Band_Overhead_Triceps',
  'fx_Standing_Dumbbell_Triceps_Extension',
  'ex_rueda',
  'ex_burpees',
  ...AVOID_SHOULDER,
]);

export const ALLOWED_SHOULDER_REHAB_IDS = new Set([
  'ex_rot_externa',
  'fx_Internal_Rotation_with_Band',
  'fx_Band_Pull_Apart',
  'ex_face_pull',
  'ex_pajaros',
  'fx_Reverse_Flyes',
  'fx_Reverse_Flyes_With_External_Rotation',
  'fx_External_Rotation',
  'fx_Back_Flyes_-_With_Bands',
]);

const BLOCKED_KNEE_IDS = new Set([
  'ex_sentadilla',
  'ex_sentadilla_goblet',
  'ex_sentadilla_bulgara',
  'ex_zancadas',
  'ex_prensa',
  'ex_ext_cuadriceps',
  'ex_salto_cajon',
  'ex_burpees',
  'fx_Bodyweight_Squat',
  'fx_Freehand_Jump_Squat',
  'fx_Dumbbell_Squat',
  'fx_Plie_Dumbbell_Squat',
  'fx_Dumbbell_Lunges',
  'fx_Dumbbell_Rear_Lunge',
  'fx_Dumbbell_Step_Ups',
  'fx_Squats_-_With_Bands',
  'fx_Smith_Machine_Squat',
  'fx_Star_Jump',
  'fx_Split_Jump',
  'fx_Knee_Tuck_Jump',
  'fx_Standing_Long_Jump',
  'fx_Lateral_Bound',
  'fx_Fast_Skipping',
  'fx_Double_Leg_Butt_Kick',
  'fx_Wind_Sprints',
  'fx_Step-up_with_Knee_Raise',
  'fx_Running_Treadmill',
  'fx_Trail_Running_Walking',
  'fx_Stairmaster',
  'fx_Kettlebell_Thruster',
  'fx_Kettlebell_Turkish_Get-Up_Squat_style',
  'fx_Mountain_Climbers',
  ...AVOID_KNEE,
]);

const BLOCKED_AXIAL_BACK_IDS = new Set([
  'ex_peso_muerto',
  'ex_sentadilla',
  'fx_Smith_Machine_Squat',
  'fx_Band_Good_Morning',
  'ex_peso_muerto_rumano',
  'fx_Stiff-Legged_Dumbbell_Deadlift',
  'fx_Kettlebell_One-Legged_Deadlift',
  'ex_hip_thrust',
  'fx_Barbell_Glute_Bridge',
  'ex_remo_barra',
  'fx_Bent_Over_Two-Dumbbell_Row',
  'fx_Two-Arm_Kettlebell_Row',
  'ex_kettlebell_swing',
  'ex_press_militar',
  'fx_Dumbbell_Shoulder_Press',
  'fx_Arnold_Dumbbell_Press',
  'fx_Two-Arm_Kettlebell_Military_Press',
  'fx_Kettlebell_Thruster',
  'fx_Kettlebell_Turkish_Get-Up_Squat_style',
  'fx_Kettlebell_Windmill',
  'fx_Kettlebell_Figure_8',
  'fx_Overhead_Slam',
  'fx_Medicine_Ball_Full_Twist',
  'fx_Russian_Twist',
  'fx_Sit-Up',
  'fx_Jackknife_Sit-Up',
  'fx_Frog_Sit-Ups',
  'fx_Elbow_to_Knee',
  'fx_Dumbbell_Side_Bend',
  'fx_Hanging_Pike',
  'ex_elev_piernas',
  'ex_rueda',
  'fx_Hyperextensions_With_No_Hyperextension_Bench',
  'fx_Rowing_Stationary',
  ...AVOID_BACK,
]);

/** Cargan directo el cuello: encogerlo, jalarlo o apoyar una barra encima. */
const NECK_LOAD_IDS = new Set([
  'fx_Dumbbell_Shrug',
  'fx_Barbell_Shrug',
  'fx_Upright_Row_-_With_Bands',
  'ex_sentadilla',
  'fx_Smith_Machine_Squat',
  'fx_Front_Barbell_Squat',
  'fx_Barbell_Lunge',
  'fx_Hack_Squat',
  'fx_Band_Good_Morning',
]);
/** Lo tensan con el peso arriba, el cuerpo de cabeza o la nuca en el aire. */
const NECK_STRAIN_IDS = new Set([
  'fx_Handstand_Push-Ups',
  'fx_Kettlebell_Turkish_Get-Up_Squat_style',
  'fx_Kettlebell_Thruster',
  'fx_Kettlebell_Windmill',
  'fx_Overhead_Slam',
  'fx_Elbow_to_Knee',
  'fx_Jackknife_Sit-Up',
  'fx_Russian_Twist',
  'fx_Alternate_Heel_Touchers',
  'fx_Dumbbell_One-Arm_Triceps_Extension',
  'fx_Hyperextensions_With_No_Hyperextension_Bench',
  'ex_superman',
  'fx_Flutter_Kicks',
  'fx_Scissor_Kick',
  'ex_elev_laterales',
  'fx_Lateral_Raise_-_With_Bands',
  'fx_Seated_Side_Lateral_Raise',
  'fx_One-Arm_Side_Laterals',
  'fx_Alternating_Deltoid_Raise',
  'fx_Cable_Seated_Lateral_Raise',
]);
/** Embarazo: nada acostado, boca abajo, de cabeza, con riesgo de caída ni con mucho peso libre desde el piso. */
const LYING_IDS = new Set([
  'ex_press_banca',
  'ex_aperturas',
  'ex_press_frances',
  'ex_hip_thrust',
  'ex_superman',
  'ex_curl_femoral',
  'ex_peso_muerto',
  'ex_kettlebell_swing',
  'fx_Bent-Arm_Dumbbell_Pullover',
  'fx_Straight-Arm_Dumbbell_Pullover',
  'fx_Dumbbell_Floor_Press',
  'fx_Dumbbell_Incline_Row',
  'fx_Lying_T-Bar_Row',
  'fx_Lying_Rear_Delt_Raise',
  'fx_Close-Grip_Dumbbell_Press',
  'fx_Close-Grip_Barbell_Bench_Press',
  'fx_Smith_Machine_Bench_Press',
  'fx_Barbell_Glute_Bridge',
  'fx_Butt_Lift_Bridge',
  'fx_Single_Leg_Glute_Bridge',
  'fx_Hip_Lift_with_Band',
  'fx_Physioball_Hip_Bridge',
  'fx_Ball_Leg_Curl',
  'fx_Flutter_Kicks',
  'fx_Natural_Glute_Ham_Raise',
  'fx_Hyperextensions_With_No_Hyperextension_Bench',
  'fx_Isometric_Wipers',
  'fx_Spider_Crawl',
  'fx_Alternating_Renegade_Row',
  'fx_Push_Up_to_Side_Plank',
  'fx_Handstand_Push-Ups',
  'fx_Kettlebell_Turkish_Get-Up_Squat_style',
  'fx_Kettlebell_Windmill',
  'fx_Overhead_Slam',
  'fx_Bicycling',
  'fx_90_90_Hamstring',
  'fx_Ankle_On_The_Knee',
  'fx_Hug_Knees_To_Chest',
  'fx_Knee_Across_The_Body',
  'fx_Leg-Up_Hamstring_Stretch',
  'fx_One_Knee_To_Chest',
  'fx_Pelvic_Tilt_Into_Bridge',
]);
const LYING_NAME = /press de pecho (con|a un brazo)|press declinado/;
/** Del abdomen, lo único que no es acostado, boca abajo o con mucha presión. */
const UPRIGHT_CORE_IDS = new Set(['ex_pallof', 'ex_bird_dog', 'ex_plancha_lateral', 'fx_Standing_Lateral_Stretch']);
/** De cabeza o sosteniendo mucho rato por encima de ella: sube la presión. */
const PRESSURE_IDS = new Set([
  'fx_Handstand_Push-Ups',
  'fx_Kettlebell_Turkish_Get-Up_Squat_style',
  'fx_Kettlebell_Windmill',
]);
/** Se apoyan en manos o antebrazos, o estiran los brazos con carga, aunque su músculo principal sea otro. */
const LEANS_ON_SHOULDER_IDS = new Set([
  'ex_bird_dog',
  'ex_superman',
  'fx_Exercise_Ball_Pull-In',
  'fx_Butt-Ups',
  'fx_Glute_Kickback',
  'fx_Hip_Circles_prone',
  'fx_Body_Tricep_Press',
  'fx_Flat_Bench_Leg_Pull-In',
  'fx_Leg_Pull-In',
  'fx_Seated_Leg_Tucks',
  'fx_Cocoons',
  'fx_Crunch_-_Hands_Overhead',
  'fx_Kettlebell_Figure_8',
  'fx_Cat_Stretch',
  'fx_Childs_Pose',
]);
const LEANS_ON_SHOULDER = /plancha|lagartija|fondos|colg|rueda|gateo|renegado|gusano|escaladores|sobre la cabeza/;
/** Muñeca: apoyarse en las manos, colgarse, agarre pesado o girarla con carga. */
const WRIST_IDS = new Set([
  'ex_bird_dog',
  'ex_burpees',
  'ex_curl_biceps',
  'ex_press_banca',
  'ex_press_militar',
  'ex_peso_muerto',
  'ex_remo_barra',
  'ex_kettlebell_swing',
  'fx_Barbell_Shoulder_Press',
  'fx_Barbell_Incline_Bench_Press_-_Medium_Grip',
  'fx_Close-Grip_Barbell_Bench_Press',
  'fx_Front_Barbell_Squat',
  'fx_Reverse_Barbell_Curl',
  'fx_Reverse_Grip_Bent-Over_Rows',
  'fx_Zottman_Curl',
  'fx_Kettlebell_Turkish_Get-Up_Squat_style',
  'fx_Kettlebell_Windmill',
  'fx_Kettlebell_Thruster',
  'fx_Kettlebell_Figure_8',
  'fx_Two-Arm_Kettlebell_Military_Press',
  'fx_Overhead_Slam',
  'fx_Isometric_Chest_Squeezes',
  'fx_Isometric_Wipers',
  'fx_Exercise_Ball_Pull-In',
  'fx_Body_Tricep_Press',
  'fx_Hip_Circles_prone',
  'fx_Glute_Kickback',
  'fx_Cat_Stretch',
  'fx_Hanging_Pike',
  'fx_Chin-Up',
  'fx_Wrist_Circles',
]);
const ON_HANDS_NAME = /lagartija|fondos|dominada|\bcolg|rueda|gateo|renegado|gusano|escaladores/;
/** Codo: además de lo que trabaja directo el brazo, jalar o empujar con el peso del cuerpo. */
const ELBOW_NAME =
  /\bcurl (de biceps|martillo|predicador|inclinado|concentrado|zottman|inverso|de muneca)|triceps|lagartijas? cerrada|fondos|dominada|\bcolg|jalon al pecho|remo invertido|parada de manos|renegado/;
const ELBOW_MUSCLES = new Set(['biceps', 'triceps', 'antebrazo']);
/** Cadera: abrirla o cerrarla con carga, zancadas y flexión profunda; el impacto y las sentadillas ya salen con los de rodilla. */
const HIP_IDS = new Set([
  'ex_hip_thrust',
  'ex_peso_muerto',
  'ex_peso_muerto_rumano',
  'ex_kettlebell_swing',
  'ex_elev_piernas',
  'fx_Barbell_Glute_Bridge',
  'fx_Single_Leg_Glute_Bridge',
  'fx_Stiff-Legged_Dumbbell_Deadlift',
  'fx_Stiff-Legged_Barbell_Deadlift',
  'fx_Trap_Bar_Deadlift',
  'fx_Kettlebell_One-Legged_Deadlift',
  'fx_Band_Good_Morning',
  'fx_Pull_Through',
  'fx_One-Legged_Cable_Kickback',
  'fx_Monster_Walk',
  'fx_Scissor_Kick',
  'fx_Flutter_Kicks',
  'fx_Flat_Bench_Lying_Leg_Raise',
  'fx_Hanging_Pike',
  'fx_Rowing_Stationary',
  'fx_Elliptical_Trainer',
]);
const NECK_STRAIN_NAME =
  /press (militar|de hombro|arnold|cubano)|sobre la cabeza|\bdominadas?\b|\bcolgad[ao]\b|\bcolgarse\b|\bcrunch\b(?! inverso)|abdominales|bicicleta abdominal|elevacion en y/;

/**
 * Cuidado del hombro la víspera de nadar. `ligero`: pecho y espalda sí, con pocas series, sin nada por encima de la cabeza;
 * `completo`: solo pierna, core y brazo.
 */
export type ShoulderCare = 'ligero' | 'completo';

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Cardio del catálogo: va en su propio bloque, nunca entre las pesas. */
export const isCardioExercise = (ex: Pick<CatalogExercise, 'muscle_groups'>): boolean =>
  ex.muscle_groups.map(fold).includes('cardio');

const CARDIO_ACTIVITY: Record<string, 'carrera' | 'caminata' | 'bici'> = {
  fx_Running_Treadmill: 'carrera',
  fx_Walking_Treadmill: 'caminata',
  fx_Trail_Running_Walking: 'caminata',
  fx_Bicycling: 'bici',
  fx_Bicycling_Stationary: 'bici',
};
/** Actividad con que se registra un ejercicio de cardio; las máquinas sin deporte propio (elíptica, remo…) son «cardio». */
export const cardioActivity = (id: string): 'carrera' | 'caminata' | 'bici' | 'cardio' =>
  CARDIO_ACTIVITY[id] ?? 'cardio';

const JUMP_IDS = new Set(['ex_burpees', 'fx_Fast_Skipping', 'fx_Lateral_Bound', 'fx_Mountain_Climbers', ...AVOID_JUMP]);
export const isJumpExercise = (ex: Pick<CatalogExercise, 'id' | 'name'>): boolean =>
  JUMP_IDS.has(ex.id) || /salto|sprint/.test(fold(ex.name));

export function isExerciseAllowed(
  ex: CatalogExercise,
  constraints: DerivedConstraints,
  place: GymPlace = 'cualquiera',
  allowCasaFallback = false,
  allowed?: Set<string>,
  protectShoulders?: ShoulderCare,
): boolean {
  if (allowed) {
    if (!allowed.has(ex.place ?? 'casa')) return false;
  } else if (place === 'gimnasio') {
    // Compatibilidad sin perfil: 'gimnasio' abarca los lugares que lo reemplazaron.
    const gymPlaces = ['gimnasio', 'barra', 'maquinas', 'poleas'];
    const matches = gymPlaces.includes(ex.place ?? '') || (allowCasaFallback && ex.place === 'casa');
    if (!matches) return false;
  } else if (place !== 'cualquiera') {
    const matchesPlace = ex.place === place || (allowCasaFallback && ex.place === 'casa');
    if (!matchesPlace) return false;
  }

  const codes = new Set(constraints.codes);
  const muscles = ex.muscle_groups.map(fold);

  if (codes.has('sin_empuje_hombro') || codes.has('evitar_pecho_hombro')) {
    if (!ALLOWED_SHOULDER_REHAB_IDS.has(ex.id)) {
      if (BLOCKED_SHOULDER_IDS.has(ex.id) || muscles.includes('pecho')) return false;
    }
  }

  if (codes.has('sin_impacto_pierna')) {
    if (BLOCKED_KNEE_IDS.has(ex.id)) return false;
    const nameF = fold(ex.name);
    if (nameF.includes('salto') || nameF.includes('sprint')) return false;
  }

  if (codes.has('sin_carga_axial')) {
    if (BLOCKED_AXIAL_BACK_IDS.has(ex.id)) return false;
  }

  if (codes.has('cuidar_cuello') || codes.has('cuello_sensible')) {
    if (NECK_LOAD_IDS.has(ex.id)) return false;
    if (codes.has('cuidar_cuello') && (NECK_STRAIN_IDS.has(ex.id) || NECK_STRAIN_NAME.test(fold(ex.name))))
      return false;
  }

  if (codes.has('cuidar_muneca')) {
    if (muscles[0] === 'antebrazo' || WRIST_IDS.has(ex.id) || ON_HANDS_NAME.test(fold(ex.name))) return false;
  }
  if (codes.has('cuidar_codo')) {
    if (ELBOW_MUSCLES.has(muscles[0] ?? '') || ELBOW_NAME.test(fold(ex.name))) return false;
  }
  if (codes.has('cuidar_cadera')) {
    if (HIP_IDS.has(ex.id) || muscles[0] === 'abductores' || muscles[0] === 'aductores') return false;
    if (/zancada|sentadilla/.test(fold(ex.name))) return false;
  }
  if (codes.has('bajo_impacto') && isJumpExercise(ex)) return false;
  if (codes.has('intensidad_moderada') && PRESSURE_IDS.has(ex.id)) return false;
  if (codes.has('sin_acostarse')) {
    if (muscles[0] === 'core' && !UPRIGHT_CORE_IDS.has(ex.id)) return false;
    if (LYING_IDS.has(ex.id) || LYING_NAME.test(fold(ex.name))) return false;
  }

  // Con el hombro muy mal, ni los preventivos.
  if (codes.has('dolor_fuerte') && codes.has('sin_empuje_hombro')) {
    if (muscles.some((m) => m === 'hombro' || m === 'pecho' || m === 'espalda')) return false;
    if (LEANS_ON_SHOULDER_IDS.has(ex.id) || LEANS_ON_SHOULDER.test(fold(ex.name))) return false;
  }

  if (protectShoulders === 'ligero' && !ALLOWED_SHOULDER_REHAB_IDS.has(ex.id)) {
    if (muscles[0] === 'hombro' || ex.id === 'fx_Overhead_Slam' || ex.id === 'fx_Kettlebell_Windmill') return false;
    if (ex.id === 'fx_Dumbbell_One-Arm_Triceps_Extension') return false;
    if (/sobre la cabeza|\bfondos\b/.test(fold(ex.name))) return false;
  }
  if (protectShoulders === 'completo') {
    if (BLOCKED_SHOULDER_IDS.has(ex.id)) return false;
    if (muscles.some((m) => m === 'pecho' || m === 'hombro' || m === 'espalda')) return false;
  }

  return true;
}

/** ¿Cansa el hombro para nadar? Pecho, espalda alta y hombro; no la espalda baja ni los ejercicios preventivos. */
export function loadsShoulder(ex: Pick<CatalogExercise, 'id' | 'muscle_groups'>): boolean {
  return (
    !ALLOWED_SHOULDER_REHAB_IDS.has(ex.id) && ['pecho', 'espalda', 'hombro'].includes(fold(ex.muscle_groups[0] ?? ''))
  );
}

/** Series de un ejercicio ajustadas a la duración y al estado del día. */
export function scaleGymSets(baseSets: number, durationMin: number, constraints: DerivedConstraints): number {
  let sets = baseSets;
  if (durationMin <= 30) sets = Math.max(2, sets - 1);
  else if (durationMin >= 60) sets = Math.min(5, sets + 1);
  if (constraints.volume_factor < 0.85) {
    sets = Math.max(2, Math.round(sets * constraints.volume_factor));
  }
  return sets;
}

/** Con cualquiera de estos se dejan al menos 3 repeticiones en reserva. */
export const GENTLE_CODES = [
  'acwr_alto',
  'solo_recuperacion',
  'cuidar_cuello',
  'dolor_general',
  'cansancio',
  'intensidad_moderada',
  'progresivo',
  'entreno_hoy',
] as const;

/** RIR mínimo permitido según el estado del día. */
export function minRirFor(constraints: DerivedConstraints): number {
  const codes = new Set(constraints.codes);
  return codes.has('descarga') || GENTLE_CODES.some((x) => codes.has(x)) ? 3 : 1;
}

/** Minutos estimados de una rutina de ejercicios según el total de series. */
export function estimateGymMinutes(exercises: { sets: number }[], durationMin: number): number {
  const totalSets = exercises.reduce((s, e) => s + e.sets, 0);
  const estMin = Math.max(15, Math.min(120, Math.round(totalSets * 2.2)));
  return durationMin <= 30 ? Math.min(35, estMin) : estMin;
}

export function roundToPoolMultiple(distanceM: number, poolLengthM: number): number {
  const pool = poolLengthM === 50 ? 50 : 25;
  const rounded = Math.round(distanceM / pool) * pool;
  return Math.max(pool, rounded);
}

function blockSendOffS(
  block: SwimBlockType,
  focus: Exclude<SwimFocus, 'auto'>,
  distanceM: number,
  stroke: SwimStroke,
  restS: number | null,
  cssPace100s?: number | null,
): number | null {
  if (cssPace100s == null || !Number.isFinite(cssPace100s) || cssPace100s <= 0) return null;
  const zones = swimZones(cssPace100s);
  let zonePace100: number;
  if (block !== 'principal') {
    zonePace100 = zones.tecnica;
  } else if (focus === 'velocidad') {
    zonePace100 = zones.rapido;
  } else if (focus === 'umbral') {
    zonePace100 = zones.umbral;
  } else if (focus === 'aerobico') {
    zonePace100 = zones.aerobico;
  } else {
    zonePace100 = zones.tecnica;
  }
  const strokeRatio = (BASE_PACE_100_S[stroke] ?? BASE_PACE_100_S.crol) / BASE_PACE_100_S.crol;
  const swimSec = (distanceM / 100) * zonePace100 * strokeRatio;
  const raw = swimSec + (restS ?? 15);
  return Math.max(15, Math.ceil(raw / 5) * 5);
}

/**
 * Bloque de 5 min de prehab escapular y manguito rotador usando únicamente equipo disponible
 * en el perfil del usuario (ligas, poleas o peso corporal en casa).
 */
export function buildShoulderPrehabBlock(opts?: { allowedPlaces?: Set<string>; place?: GymPlace }): PrehabBlock {
  let hasBands = false;
  let hasCable = false;
  if (opts?.allowedPlaces) {
    hasBands = opts.allowedPlaces.has('ligas');
    hasCable = opts.allowedPlaces.has('poleas') || opts.allowedPlaces.has('gimnasio');
  } else if (opts?.place) {
    hasBands = opts.place === 'cualquiera' || opts.place === 'ligas' || opts.place === 'gimnasio';
    hasCable = opts.place === 'cualquiera' || opts.place === 'gimnasio';
  }

  let exercises: PrehabExercise[];
  if (hasBands) {
    exercises = [
      {
        exercise_id: 'ex_rot_externa',
        name: 'Rotación externa con liga',
        sets: 2,
        reps: 15,
        rest_s: 30,
        equipment: 'ligas',
        notes: 'Codo pegado al torso, movimiento lento y controlado',
      },
      {
        exercise_id: 'fx_Band_Pull_Apart',
        name: 'Separación escapular con liga',
        sets: 2,
        reps: 15,
        rest_s: 30,
        equipment: 'ligas',
        notes: 'Junta escápulas sin encoger hombros',
      },
    ];
  } else if (hasCable) {
    exercises = [
      {
        exercise_id: 'ex_face_pull',
        name: 'Face pull en polea',
        sets: 2,
        reps: 15,
        rest_s: 30,
        equipment: 'poleas',
        notes: 'Termina con rotación externa suave y escápulas retraídas',
      },
      {
        name: 'Deslizamientos escapulares en pared (wall slides)',
        sets: 2,
        reps: 12,
        rest_s: 30,
        equipment: 'casa',
        notes: 'Antebrazos apoyados en pared, controla el rango sin dolor',
      },
    ];
  } else {
    exercises = [
      {
        name: 'Y-T-W escapular en el piso',
        sets: 2,
        reps: 10,
        rest_s: 30,
        equipment: 'casa',
        notes: 'Sin peso, eleva brazos controlando escápulas',
      },
      {
        name: 'Deslizamientos escapulares en pared (wall slides)',
        sets: 2,
        reps: 12,
        rest_s: 30,
        equipment: 'casa',
        notes: 'Espalda y antebrazos apoyados, movimiento suave',
      },
    ];
  }

  return {
    title: 'Prehab escapular y manguito rotador (5 min)',
    duration_min: 5,
    exercises,
  };
}

export function scaleSwimTemplate(
  tpl: SwimTemplate,
  opts: {
    poolLengthM: number;
    durationMin: number;
    constraints: DerivedConstraints;
    medianSwimM: number | null;
    equipment?: string[];
    cssPace100s?: number | null;
    allowedPlaces?: Set<string>;
    place?: GymPlace;
  },
): SuggestedWorkout {
  const pool = opts.poolLengthM === 50 ? 50 : 25;
  const codes = new Set(opts.constraints.codes);
  const hasEqFilter = Array.isArray(opts.equipment);
  const eqSet = new Set(opts.equipment ?? []);

  const durFactor = opts.durationMin / 45;
  const rawBaseDist = tpl.blocks.reduce((s, b) => s + b.reps * b.distance_m, 0);
  const targetRatio = opts.medianSwimM
    ? // Contra la distancia que ya toca por duración: la mediana incluye lo que la persona suele tardar.
      Math.max(0.65, Math.min(1.4, opts.medianSwimM / Math.max(400, rawBaseDist * durFactor)))
    : 1;
  const scale = durFactor * opts.constraints.volume_factor * targetRatio;

  const blocks: SuggestedSwimBlock[] = tpl.blocks.map((b) => {
    let stroke = b.stroke;
    if (codes.has('sin_mariposa') && stroke === 'mariposa') stroke = 'crol';
    if (codes.has('pull_limitado') && stroke === 'pull') stroke = 'patada';
    if (codes.has('sin_pecho_patada_fuerte') && stroke === 'pecho') stroke = 'dorso';

    let distance_m = roundToPoolMultiple(b.distance_m, pool);
    if (b.distance_m === 25 && pool === 50) distance_m = 50;

    let reps = b.reps;
    if (b.block === 'principal') {
      reps = Math.max(2, Math.round(b.reps * scale));
    } else if (opts.durationMin <= 30 || opts.constraints.volume_factor < 0.85) {
      reps = Math.max(2, Math.round(b.reps * Math.min(1, scale)));
    }
    if (b.distance_m === 25 && pool === 50 && reps > 2) {
      reps = Math.max(2, Math.round(reps / 2));
    }
    reps = Math.min(40, Math.max(1, reps));

    let equipment = b.equipment.filter((eq) => !(codes.has('sin_paletas') && eq === 'paletas'));
    if (hasEqFilter) {
      equipment = equipment.filter((eq) => eqSet.has(eq));
    }

    const send_off_s =
      blockSendOffS(b.block, tpl.focus, distance_m, stroke, b.rest_s, opts.cssPace100s) ?? b.send_off_s;

    return {
      block: b.block,
      reps,
      distance_m,
      stroke,
      rest_s: b.rest_s,
      send_off_s,
      equipment,
      ...(b.notes ? { notes: b.notes } : {}),
    };
  });

  const targetRpe = Math.max(2, Math.min(tpl.baseRpe, opts.constraints.rpe_max));
  const estimateBlocks = () =>
    estimateSeriesDuration(
      blocks.map((b) => ({
        reps: b.reps,
        distanceM: b.distance_m,
        stroke: b.stroke,
        restS: b.rest_s,
        sendOffS: b.send_off_s,
      })),
      targetRpe,
      opts.cssPace100s,
    );
  let est = estimateBlocks();
  // La sesión tiene que caber en el tiempo pedido: se quitan repeticiones del bloque principal más largo.
  while (est && est.durationMin > opts.durationMin * 1.15) {
    const longest = blocks
      .filter((b) => b.block === 'principal' && b.reps > 2)
      .sort((a, b) => b.reps * b.distance_m - a.reps * a.distance_m)[0];
    if (!longest) break;
    longest.reps--;
    est = estimateBlocks();
  }
  const totalDistance = blocks.reduce((s, b) => s + b.reps * b.distance_m, 0);

  const prehab = codes.has('prehab_hombro')
    ? buildShoulderPrehabBlock({ allowedPlaces: opts.allowedPlaces, place: opts.place })
    : undefined;

  return {
    kind: 'swim',
    template_id: tpl.id,
    title: tpl.title,
    focus: tpl.focus,
    estimated_duration_min: est?.durationMin ?? opts.durationMin,
    target_rpe: targetRpe,
    total_distance_m: totalDistance,
    rationale_es: '',
    swim_blocks: blocks,
    ...(prehab ? { prehab_block: prehab } : {}),
  };
}

export function filterSwimTemplates(constraints: DerivedConstraints, prefs: SuggestPrefs): SwimTemplate[] {
  const codes = new Set(constraints.codes);
  const requestedFocus = prefs.focus && prefs.focus !== 'auto' ? prefs.focus : null;

  let list = SWIM_TEMPLATES.filter((t) => {
    if (codes.has('solo_recuperacion') && t.focus !== 'recuperacion' && t.focus !== 'tecnica') return false;
    if (codes.has('sin_mariposa') && t.usesButterfly && requestedFocus !== 'tecnica') {
      // swim_mix_01 solo si no queda otro; si hay otras opciones, la filtramos
      return false;
    }
    if (
      codes.has('pull_limitado') &&
      t.id !== 'swim_tec_hombro' &&
      t.id !== 'swim_rec_01' &&
      t.focus !== 'aerobico' &&
      t.focus !== 'tecnica'
    ) {
      return false;
    }
    return true;
  });

  if (requestedFocus) {
    const byFocus = list.filter((t) => t.focus === requestedFocus);
    if (byFocus.length > 0) list = byFocus;
  }

  if (codes.has('pull_limitado')) {
    list = [...list].sort((a, b) => Number(Boolean(b.shoulderSafe)) - Number(Boolean(a.shoulderSafe)));
  }

  if (prefs.exclude_template_id && list.length > 1) {
    list = list.filter((t) => t.id !== prefs.exclude_template_id);
  }

  return list.length > 0 ? list : [SWIM_TEMPLATES[0]];
}

export function resolveGymTemplate(
  tpl: GymTemplate,
  opts: {
    durationMin: number;
    constraints: DerivedConstraints;
    place: GymPlace;
    allowedPlaces?: Set<string>;
    protectShoulders?: ShoulderCare;
    catalog: CatalogExercise[];
    /** Solo en casa: los huecos sin candidato se llenan con otro ejercicio del mismo músculo. */
    home?: HomeFill;
  },
): SuggestedWorkout | null {
  const byId = new Map(opts.catalog.map((e) => [e.id, e]));
  const fullById = new Map(opts.home?.catalog.map((e) => [e.id, e]));
  const fits = (e: CatalogExercise) =>
    isExerciseAllowed(e, opts.constraints, opts.place, true, opts.allowedPlaces, opts.protectShoulders);
  // Los avisos de hoy, sin mirar el equipo.
  const suits = (e: CatalogExercise) =>
    isExerciseAllowed(e, opts.constraints, 'cualquiera', true, undefined, opts.protectShoulders);
  let short_note: string | undefined;
  /** Huecos resueltos con un ejercicio de la propia plantilla. */
  let native = 0;
  const pickedIds = new Set<string>();

  const slotLoad = (slot: GymSlot): { sets: number; rir: number } => ({
    sets: scaleGymSets(slot.sets, opts.durationMin, opts.constraints),
    rir: Math.max(slot.rir, minRirFor(opts.constraints)),
  });

  const pickExercises = (allowCasaFallback: boolean): SuggestedGymExercise[] => {
    pickedIds.clear();
    native = 0;
    short_note = undefined;
    // Con equipo de casa, un candidato que viene después puede llenar su propio hueco: no se gasta antes.
    const reserved = new Set(opts.home ? tpl.slots.flatMap((s) => s.candidates) : []);
    const out: SuggestedGymExercise[] = [];
    for (const slot of tpl.slots) {
      let chosen: CatalogExercise | undefined;
      for (const cid of slot.candidates) {
        if (pickedIds.has(cid)) continue;
        const ex = byId.get(cid);
        if (
          ex &&
          isExerciseAllowed(
            ex,
            opts.constraints,
            opts.place,
            allowCasaFallback,
            opts.allowedPlaces,
            opts.protectShoulders,
          )
        ) {
          chosen = ex;
          break;
        }
      }
      let filled = false;
      if (chosen) native++;
      if (!chosen && opts.home) {
        const like = slot.candidates.map((id) => fullById.get(id)).find(Boolean);
        const muscle = like && muscleOf(like);
        if (muscle) {
          chosen =
            pickFill(muscle, new Set([...pickedIds, ...reserved]), opts.catalog, fits, like) ??
            pickFill(muscle, pickedIds, opts.catalog, fits, like);
          filled = chosen != null;
          if (!chosen) short_note ??= shortNote(muscle, opts.home, suits);
        }
      }
      if (!chosen) continue;
      pickedIds.add(chosen.id);

      const { sets, rir } = slotLoad(slot);

      out.push({
        exercise_id: chosen.id,
        name: chosen.name,
        images: chosen.images,
        sets,
        reps: slot.reps,
        rir,
        rest_s: slot.rest_s,
        place: chosen.place,
        // La nota habla del ejercicio original.
        ...(slot.notes && !filled ? { notes: slot.notes } : {}),
      });
    }
    if (opts.durationMin >= 90) {
      // Duración larga: un ejercicio más si algún hueco de la plantilla tiene candidato permitido.
      for (const slot of tpl.slots) {
        const extra = slot.candidates
          .map((cid) => byId.get(cid))
          .find(
            (ex) =>
              ex &&
              !pickedIds.has(ex.id) &&
              isExerciseAllowed(
                ex,
                opts.constraints,
                opts.place,
                allowCasaFallback,
                opts.allowedPlaces,
                opts.protectShoulders,
              ),
          );
        if (!extra) continue;
        pickedIds.add(extra.id);
        out.push({
          exercise_id: extra.id,
          name: extra.name,
          images: extra.images,
          ...slotLoad(slot),
          reps: slot.reps,
          rest_s: slot.rest_s,
          place: extra.place,
        });
        break;
      }
    }
    return out;
  };

  let exercises = pickExercises(false);
  if (exercises.length < 3 && opts.place !== 'cualquiera') {
    exercises = pickExercises(true);
  }
  // Si casi todo sería relleno, ya no es esta sesión.
  if (opts.home && native * 2 < tpl.slots.length) return null;
  if (opts.home && exercises.length < MIN_EXERCISES && tpl.slots[0]) {
    const { reps, rest_s } = tpl.slots[0];
    exercises = fillGym({
      exercises,
      wanted: [],
      catalog: opts.catalog,
      isAllowed: fits,
      dose: { ...slotLoad(tpl.slots[0]), reps, rest_s },
    });
  }
  if (exercises.length === 0) return null;

  const targetRpe = Math.max(2, Math.min(tpl.baseRpe, opts.constraints.rpe_max));
  const prehab = opts.constraints.codes.includes('prehab_hombro')
    ? buildShoulderPrehabBlock({ allowedPlaces: opts.allowedPlaces, place: opts.place })
    : undefined;

  return {
    kind: 'gym',
    template_id: tpl.id,
    title: tpl.title,
    focus: tpl.focus,
    estimated_duration_min: estimateGymMinutes(exercises, opts.durationMin),
    target_rpe: targetRpe,
    rationale_es: '',
    gym_exercises: exercises,
    ...(short_note ? { short_note } : {}),
    ...(prehab ? { prehab_block: prehab } : {}),
  };
}

const GOAL_TEMPLATE_ORDER: Record<Goal, string[]> = {
  perder: [
    'gym_fullbody_nadador',
    'gym_casa_fuerza_core',
    'gym_pierna_potencia',
    'gym_traccion_espalda',
    'gym_empuje_tren_sup',
    'gym_core_movilidad',
    'gym_hombro_core',
  ],
  mantener: [
    'gym_fullbody_nadador',
    'gym_casa_fuerza_core',
    'gym_pierna_potencia',
    'gym_traccion_espalda',
    'gym_empuje_tren_sup',
    'gym_hombro_core',
  ],
  recomposicion: [
    'gym_fullbody_nadador',
    'gym_traccion_espalda',
    'gym_pierna_potencia',
    'gym_empuje_tren_sup',
    'gym_casa_fuerza_core',
    'gym_hombro_core',
  ],
  ganar: [
    'gym_fullbody_nadador',
    'gym_traccion_espalda',
    'gym_pierna_potencia',
    'gym_empuje_tren_sup',
    'gym_casa_fuerza_core',
    'gym_hombro_core',
  ],
  rendimiento: [
    'gym_fullbody_nadador',
    'gym_traccion_espalda',
    'gym_pierna_potencia',
    'gym_hombro_core',
    'gym_core_movilidad',
  ],
};
const PROTECT_SHOULDERS_ORDER = ['gym_pierna_potencia', 'gym_core_movilidad', 'gym_casa_fuerza_core'];

export function filterGymTemplates(
  constraints: DerivedConstraints,
  prefs: SuggestPrefs,
  catalog: CatalogExercise[],
  home?: HomeFill,
): { template: GymTemplate; resolved: SuggestedWorkout }[] {
  const codes = new Set(constraints.codes);
  const place = prefs.place ?? 'cualquiera';
  const protectShoulders = prefs.protectShoulders;

  let candidates = GYM_TEMPLATES.filter((t) => {
    if (codes.has('solo_recuperacion') && !t.recoverySafe) return false;
    if ((codes.has('sin_empuje_hombro') || codes.has('evitar_pecho_hombro')) && t.id === 'gym_empuje_tren_sup') {
      return false;
    }
    if (protectShoulders && (t.id === 'gym_empuje_tren_sup' || t.id === 'gym_traccion_espalda')) {
      return false;
    }
    if (codes.has('sin_impacto_pierna') && t.id === 'gym_pierna_potencia') return false;
    // La rutina hecha para el otro lugar no va; las demás entran si alcanza el equipo.
    if (place === 'casa' && t.id === 'gym_ligas_seco') return false;
    if (place === 'ligas' && t.id === 'gym_casa_fuerza_core') return false;
    return true;
  });

  if (candidates.length === 0) candidates = [GYM_TEMPLATES[0], GYM_TEMPLATES[7]];

  if (place === 'ligas') {
    candidates = [...candidates].sort((a, b) => (a.id === 'gym_ligas_seco' ? -1 : b.id === 'gym_ligas_seco' ? 1 : 0));
  } else if (place === 'casa') {
    candidates = [...candidates].sort((a, b) =>
      a.id === 'gym_casa_fuerza_core' ? -1 : b.id === 'gym_casa_fuerza_core' ? 1 : 0,
    );
  } else if (protectShoulders === 'completo') {
    const rank = (id: string) => {
      const idx = PROTECT_SHOULDERS_ORDER.indexOf(id);
      return idx === -1 ? 99 : idx;
    };
    candidates = [...candidates].sort((a, b) => rank(a.id) - rank(b.id));
  } else if (codes.has('sin_empuje_hombro')) {
    candidates = [...candidates].sort((a, b) => Number(Boolean(b.shoulderSafe)) - Number(Boolean(a.shoulderSafe)));
  } else if (prefs.goal) {
    const order = GOAL_TEMPLATE_ORDER[prefs.goal];
    const rank = (id: string) => {
      const idx = order.indexOf(id);
      return idx === -1 ? 99 : idx;
    };
    candidates = [...candidates].sort((a, b) => rank(a.id) - rank(b.id));
  }

  let resolvedList = candidates
    .map((template) => ({
      template,
      resolved: resolveGymTemplate(template, {
        durationMin: prefs.duration_min,
        constraints,
        place,
        allowedPlaces: prefs.allowedPlaces,
        protectShoulders,
        catalog,
        home,
      }),
    }))
    .filter(
      (x): x is { template: GymTemplate; resolved: SuggestedWorkout } =>
        x.resolved !== null && x.resolved.gym_exercises!.length >= 3,
    );

  if (resolvedList.length === 0) {
    // Último recurso: preventivo o core sin filtro estricto de lugar
    const fallbackTemplates = protectShoulders
      ? [GYM_TEMPLATES[7], GYM_TEMPLATES[0]]
      : [GYM_TEMPLATES[0], GYM_TEMPLATES[7]];
    for (const template of fallbackTemplates) {
      const resolved = resolveGymTemplate(template, {
        durationMin: prefs.duration_min,
        constraints,
        place: 'cualquiera',
        allowedPlaces: prefs.allowedPlaces,
        protectShoulders,
        catalog,
        home,
      });
      if (resolved) resolvedList.push({ template, resolved });
    }
  }

  if (prefs.exclude_template_id && resolvedList.length > 1) {
    resolvedList = resolvedList.filter((x) => x.template.id !== prefs.exclude_template_id);
  }

  return resolvedList;
}

export function buildRationaleEs(
  readiness: ReadinessSummary,
  constraints: DerivedConstraints,
  kind: 'swim' | 'gym' | 'rest',
): string {
  const reasons: string[] = [];
  if (readiness.sleep_h != null && readiness.sleep_h < 6) reasons.push(`dormiste ${readiness.sleep_h} h`);
  if (readiness.hooper != null && readiness.hooper >= 20) reasons.push('tu check-in muestra cansancio');
  // El check-in rápido deduce el dolor muscular de la zona marcada: con la zona ya dicha, no se repite como cansancio.
  else if (constraints.codes.includes('cansancio') && !readiness.pain.some((p) => p.level >= 4))
    reasons.push('marcaste mucho cansancio o dolor muscular');
  if (constraints.codes.includes('entreno_fuerte_hoy')) reasons.push('hoy ya entrenaste fuerte');
  if (constraints.codes.includes('entreno_hoy')) reasons.push('hoy ya entrenaste');
  if (readiness.acwr != null && readiness.acwr > 1.5)
    reasons.push('esta semana entrenaste bastante más de lo habitual');
  const shoulder = readiness.pain.find((p) => p.region === 'hombro_der' || p.region === 'hombro_izq');
  if (shoulder && shoulder.level >= 2) {
    const side = shoulder.region === 'hombro_der' ? 'hombro derecho' : 'hombro izquierdo';
    reasons.push(`${side} en ${shoulder.level}/10`);
  }
  const knee = readiness.pain.find((p) => p.region === 'rodilla_der' || p.region === 'rodilla_izq');
  if (knee && knee.level >= 4) reasons.push(`rodilla en ${knee.level}/10`);
  for (const [part, name] of [
    ['tobillo', 'tobillo'],
    ['pantorrilla', 'pantorrilla'],
    ['cadera', 'cadera'],
    ['muneca', 'muñeca'],
    ['codo', 'codo'],
  ] as const) {
    const p = readiness.pain.find((x) => x.region.startsWith(part) && x.level >= 4);
    if (p) reasons.push(`${name} en ${p.level}/10`);
  }
  const back = readiness.pain.find((p) => p.region === 'espalda_baja');
  if (back && back.level >= 4) reasons.push(`espalda baja en ${back.level}/10`);
  const neck = readiness.pain.find((p) => p.region === 'cuello' && p.level >= 2);
  if (neck) reasons.push(`cuello en ${neck.level}/10`);
  const other = readiness.pain.find((p) => p.region === 'otro' && p.level >= 4);
  if (other) reasons.push(`otro dolor en ${other.level}/10`);
  if (readiness.gym_upper_push_yesterday) reasons.push('ayer trabajaste pecho/hombro');
  if (readiness.high_rpe_streak >= 3) reasons.push(`llevas ${readiness.high_rpe_streak} días seguidos intensos`);
  if (constraints.codes.includes('deuda_sueno')) reasons.push('has dormido poco varios días');
  if (constraints.codes.includes('recarga_carbs')) reasons.push('estos días comiste poco para lo que entrenas');
  if (constraints.codes.includes('monotonia_alta')) reasons.push('tus entrenos han sido muy parecidos entre sí');
  if (constraints.codes.includes('prehab_hombro')) reasons.push('esta semana trabajaste mucho el hombro');

  if (kind === 'rest') {
    const why = reasons.length ? reasons.join(', ') : 'acumulación de fatiga reciente';
    return `Hoy conviene priorizar descanso o movilidad suave (${why}).`;
  }
  if (reasons.length > 0) {
    const adjustments = constraints.labels_es.slice(0, 2).join('. ');
    const why = reasons.join(', ');
    return `${why[0].toUpperCase()}${why.slice(1)}. ${adjustments || 'Ajustamos la intensidad'}.`;
  }
  if (constraints.codes.includes('intensidad_moderada') || constraints.codes.includes('progresivo')) {
    return `${constraints.labels_es.slice(0, 2).join('. ')}.`;
  }
  if (readiness.sleep_h != null && readiness.hooper != null) {
    return `Dormiste ${readiness.sleep_h} h y tu check-in no muestra mucho cansancio: puedes trabajar con buen ritmo.`;
  }
  return 'Sesión equilibrada ajustada a tu duración e historial reciente.';
}

const JARGON =
  /\b(ACWR|EWMA|strain|RPE|RIR|TSS|Hooper|CSS|VFC|HRV|monoton[ií]a|sRPE)\b|carga\s+(aguda|cr[óo]nica)|\b(aguda|cr[óo]nica)\s*\(\d/i;

/** La IA puede ignorar la regla de hablar claro: si su explicación trae jerga, se usa la nuestra. */
export function plainRationale(text: string, fallback: string): string {
  return JARGON.test(text) ? fallback : text;
}

/**
 * El modelo solo recibe la fecha del último entreno y a veces afirma que fue ayer: si habla de un entreno de «ayer»
 * que no está en los registros, se usa el texto propio. `yesterday` son los `kind` de los entrenos de ayer.
 */
export function honestRationale(text: string, fallback: string, yesterday: readonly string[]): string {
  // Por frase corta: en «Ayer nadaste, hoy toca fuerza» la fuerza no es de ayer.
  const invented = text.split(/[.;:,!?]|\bhoy\b/i).some((s) => {
    if (!/\bayer\b/i.test(s) || /\b(descansaste|no (entrenaste|nadaste|hiciste|tuviste))\b/i.test(s)) return false;
    const gym = /gimnasio|pesas|fuerza/i.test(s);
    const swim = /\b(nadaste|nadar|nado|alberca|nataci)/i.test(s);
    if (gym && !yesterday.includes('gym')) return true;
    if (swim && !yesterday.includes('swim')) return true;
    const any = /entren|sesi[oó]n|trabajaste|hiciste|ejercit|corriste|caminaste/i.test(s);
    return !gym && !swim && any && yesterday.length === 0;
  });
  return invented ? fallback : plainRationale(text, fallback);
}

/** Preventivo y movilidad: para días de cuidado, no entran a la rotación. */
const GENTLE_TEMPLATES = new Set(['gym_hombro_core', 'gym_core_movilidad']);
/** Pensadas para entrenar sin gimnasio: ahí solo salen si no hay de dónde escoger. */
const NO_GYM_TEMPLATES = new Set(['gym_ligas_seco', 'gym_casa_fuerza_core']);

function pickGymOption(
  options: ReturnType<typeof filterGymTemplates>,
  { date, constraints, prefs, recent }: Parameters<typeof buildDeterministicSuggestion>[0],
) {
  // Con estos límites el orden ya pone primero la rutina de cuidado.
  const careful = constraints.codes.includes('solo_recuperacion') || constraints.codes.includes('sin_empuje_hombro');
  const strength = options.filter((o) => !GENTLE_TEMPLATES.has(o.template.id));
  if (!recent || careful || strength.length === 0) return options[0];
  const atGym = prefs.mode === 'gym' && prefs.place !== 'casa' && prefs.place !== 'ligas';
  const full = atGym ? strength.filter((o) => !NO_GYM_TEMPLATES.has(o.template.id)) : strength;
  const ids = (o: (typeof options)[number]) => (o.resolved.gym_exercises ?? []).map((e) => e.exercise_id);
  return leastTrained(full.length > 1 ? full : strength, ids, date, recent) ?? options[0];
}

/** Con el hombro muy mal no se nada, ni pidiéndolo. */
export const noShoulderToday = (c: DerivedConstraints): boolean =>
  c.codes.includes('dolor_fuerte') && c.codes.includes('sin_empuje_hombro');

function restActivities({ codes }: DerivedConstraints): string[] {
  const sleep = 'Hidratación constante y prioridad al sueño de esta noche';
  if (codes.includes('dolor_fuerte')) {
    return [
      codes.includes('sin_impacto_pierna')
        ? 'Reposo de la pierna y la cadera: evita cargar peso y caminar de más'
        : 'Si no lo empeora, camina suave 10–20 min',
      sleep,
      'Si el dolor no baja en unos días, o empeora, consulta a un profesional de la salud',
    ];
  }
  return [
    'Caminata suave de 20–30 min o movilidad articular de hombros y cadera',
    sleep,
    'Si entras al agua, haz solo 15–20 min de soltura suave sin reloj',
  ];
}

export function buildDeterministicSuggestion(opts: {
  date: string;
  readiness: ReadinessSummary;
  constraints: DerivedConstraints;
  prefs: SuggestPrefs;
  poolLengthM: number;
  catalog: CatalogExercise[];
  /** Solo en casa. Va aparte de `prefs`, que se guarda con la sugerencia. */
  home?: HomeFill;
  cssPace100s?: number | null;
  /** Lo entrenado hace poco, para alternar rutinas; sin esto sale siempre la primera. */
  recent?: RecentLoad;
}): SuggestedWorkout {
  const kind =
    opts.prefs.mode === 'auto' ? chooseAutoKind(opts.readiness, opts.constraints, opts.date) : opts.prefs.mode;

  if (kind === 'rest' || (kind === 'swim' && noShoulderToday(opts.constraints))) {
    return {
      kind: 'rest',
      template_id: 'rest_active_01',
      title: 'Descanso o recuperación activa',
      focus: 'recuperacion',
      estimated_duration_min: 20,
      target_rpe: 2,
      rationale_es: buildRationaleEs(opts.readiness, opts.constraints, 'rest'),
      rest_activities: restActivities(opts.constraints),
    };
  }

  if (kind === 'gym' || kind === 'casa') {
    const options = filterGymTemplates(opts.constraints, opts.prefs, opts.catalog, opts.home);
    const chosen = pickGymOption(options, opts)?.resolved;
    if (chosen) {
      return {
        ...chosen,
        rationale_es: buildRationaleEs(opts.readiness, opts.constraints, 'gym'),
      };
    }
    if (opts.prefs.noSwimFallback || opts.prefs.allowedPlaces || noShoulderToday(opts.constraints)) {
      return {
        kind: 'rest',
        template_id: 'rest_active_01',
        title: 'Descanso o movilidad suave',
        focus: 'recuperacion',
        estimated_duration_min: 20,
        target_rpe: 2,
        rationale_es:
          'No hay suficientes ejercicios compatibles con tu equipo y estado de hoy; conviene descansar o hacer movilidad suave.',
        rest_activities: opts.constraints.codes.includes('dolor_fuerte')
          ? restActivities(opts.constraints)
          : [
              'Caminata suave de 20–30 min o movilidad articular sin equipo',
              'Hidratación constante y prioridad al sueño de esta noche',
            ],
      };
    }
  }

  const swimCandidates = filterSwimTemplates(opts.constraints, opts.prefs);
  const scaled = scaleSwimTemplate(swimCandidates[0], {
    poolLengthM: opts.poolLengthM,
    durationMin: opts.prefs.duration_min,
    constraints: opts.constraints,
    medianSwimM: opts.readiness.median_swim_m,
    equipment: opts.prefs.equipment,
    cssPace100s: opts.cssPace100s,
    allowedPlaces: opts.prefs.allowedPlaces,
    place: opts.prefs.place,
  });
  return {
    ...scaled,
    rationale_es: buildRationaleEs(opts.readiness, opts.constraints, 'swim'),
  };
}

/** Motivo por el que un bloque de nado no conviene con los avisos del día. */
export function swimBlockIssue(
  b: Pick<SuggestedSwimBlock, 'equipment' | 'stroke'>,
  codes: ReadonlySet<string>,
): string | null {
  if (codes.has('sin_paletas') && b.equipment.includes('paletas')) return 'viola_sin_paletas';
  if (codes.has('sin_mariposa') && b.stroke === 'mariposa') return 'viola_sin_mariposa';
  if (codes.has('pull_limitado') && b.stroke === 'pull') return 'viola_pull_limitado';
  if (codes.has('sin_pecho_patada_fuerte') && b.stroke === 'pecho') return 'viola_sin_pecho';
  return null;
}

export function validateSuggestedWorkout(
  workout: SuggestedWorkout,
  ctx: {
    poolLengthM: number;
    constraints: DerivedConstraints;
    allowedExerciseIds: Set<string>;
    maxSwimVolumeM: number;
  },
): { ok: true } | { ok: false; reason: string } {
  const codes = new Set(ctx.constraints.codes);
  if (!Number.isFinite(workout.target_rpe) || workout.target_rpe < 1 || workout.target_rpe > ctx.constraints.rpe_max) {
    return { ok: false, reason: 'rpe_excede_limite' };
  }

  if (workout.kind === 'rest') {
    return { ok: true };
  }

  if (workout.kind === 'swim') {
    const blocks = workout.swim_blocks ?? [];
    if (blocks.length === 0) return { ok: false, reason: 'sin_bloques_natacion' };
    let total = 0;
    for (const b of blocks) {
      if (!Number.isInteger(b.reps) || b.reps < 1 || b.reps > 40) return { ok: false, reason: 'reps_invalidas' };
      if (!Number.isInteger(b.distance_m) || b.distance_m <= 0 || b.distance_m % ctx.poolLengthM !== 0) {
        return { ok: false, reason: 'distancia_no_multiplo_alberca' };
      }
      const issue = swimBlockIssue(b, codes);
      if (issue) return { ok: false, reason: issue };
      total += b.reps * b.distance_m;
    }
    if (total > ctx.maxSwimVolumeM) return { ok: false, reason: 'excede_volumen_maximo' };
    return { ok: true };
  }

  const exercises = workout.gym_exercises ?? [];
  if (exercises.length === 0) return { ok: false, reason: 'sin_ejercicios_gym' };
  const minRir = GENTLE_CODES.some((x) => codes.has(x)) ? 3 : 0;
  for (const ex of exercises) {
    if (!ctx.allowedExerciseIds.has(ex.exercise_id)) return { ok: false, reason: 'ejercicio_no_permitido' };
    if (!Number.isInteger(ex.sets) || ex.sets < 1 || ex.sets > 6) return { ok: false, reason: 'series_invalidas' };
    if (!Number.isInteger(ex.reps) || ex.reps < 1 || ex.reps > 60) return { ok: false, reason: 'reps_gym_invalidas' };
    if (!Number.isInteger(ex.rir) || ex.rir < minRir) return { ok: false, reason: 'rir_muy_bajo' };
  }
  return { ok: true };
}
