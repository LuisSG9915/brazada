import { addDays } from './dates';
import { weekdayIndex } from './training-profile';
import type { DerivedConstraints } from './readiness';
import type { SuggestedGymExercise, SuggestedWorkout, TimedExercise } from './workout-templates';

/**
 * Programas para principiantes: sesiones fijas que avanzan con lo que la persona hace, no con el calendario.
 * La sesión hecha se reconoce por el id del entreno (`programWorkoutId`): borrar el entreno la deja pendiente otra vez.
 */
export const PROGRAM_IDS = ['cero_a_5k', 'primera_dominada'] as const;
export type ProgramId = (typeof PROGRAM_IDS)[number];
/** Días del programa: dígitos 1 (lunes) a 7 (domingo), en orden y sin repetir. */
export const PROGRAM_DAYS_RE = /^(?=[1-7]{1,7}$)1?2?3?4?5?6?7?$/;
export const DEFAULT_PROGRAM_DAYS = '135';
export const SESSIONS_PER_WEEK = 3;

export type ProgramInfo = {
  id: ProgramId;
  name: string;
  /** Adónde llegas, en una línea. */ goal: string;
  needs: string;
  weeks: number;
  activity: 'carrera' | 'fuerza';
};

export const PROGRAMS: Record<ProgramId, ProgramInfo> = {
  cero_a_5k: {
    id: 'cero_a_5k',
    name: 'De cero a correr 30 minutos',
    weeks: 9,
    activity: 'carrera',
    goal: 'Correr 30 minutos seguidos: cerca de 5 km, según tu ritmo.',
    needs: 'Tenis cómodos y poder caminar 30 minutos sin molestias.',
  },
  primera_dominada: {
    id: 'primera_dominada',
    name: 'Tu primera dominada',
    weeks: 8,
    activity: 'fuerza',
    goal: 'Hacer tu primera dominada, ganando fuerza para colgarte, jalar y bajar con control.',
    needs: 'Una barra firme que aguante tu peso y algo para subirte a ella.',
  },
};
export const isProgramId = (v: unknown): v is ProgramId => (PROGRAM_IDS as readonly unknown[]).includes(v);
export const programTotal = (p: ProgramId): number => PROGRAMS[p].weeks * SESSIONS_PER_WEEK;

const MAX_DOSE_RPE = 9;

/** Id del entreno de una sesión; `suffix` permite repetirla. */
export const programWorkoutId = (planId: string, session: number, suffix: string) => `${planId}_s${session}_${suffix}`;

export type ProgramWorkoutRow = { id: string; rpe?: number | null; deleted_at?: string | null };
export type ProgramProgress = {
  total: number;
  /** Sesiones completadas. */
  done: number;
  /** Siguiente sesión (base 1); null al terminar. */
  next: number | null;
  /** La siguiente es una repetición: la última vez se sintió demasiado dura. */
  repeat: boolean;
};

/** Una sesión se completa si no se sintió casi al máximo (RPE 9 o 10); al segundo intento cuenta igual, para no atorarse. */
export function programProgress(planId: string, program: ProgramId, workouts: ProgramWorkoutRow[]): ProgramProgress {
  const prefix = `${planId}_s`;
  const tries = new Map<number, (number | null)[]>();
  for (const w of workouts) {
    if (w.deleted_at || !w.id.startsWith(prefix)) continue;
    const n = Number(/^(\d+)_/.exec(w.id.slice(prefix.length))?.[1]);
    if (n) tries.set(n, [...(tries.get(n) ?? []), w.rpe ?? null]);
  }
  const total = programTotal(program);
  const complete = (n: number) => {
    const t = tries.get(n) ?? [];
    return t.length >= 2 || t.some((rpe) => rpe == null || rpe < MAX_DOSE_RPE);
  };
  const all = Array.from({ length: total }, (_, i) => i + 1);
  const next = all.find((n) => !complete(n)) ?? null;
  return { total, done: all.filter(complete).length, next, repeat: next != null && tries.has(next) };
}

export const programWeek = (session: number): number => Math.ceil(session / SESSIONS_PER_WEEK);
export const isProgramDay = (days: string | null | undefined, date: string): boolean =>
  (days || DEFAULT_PROGRAM_DAYS).includes(String(weekdayIndex(date) + 1));

/** Correr/caminar por semana: [repeticiones, segundos corriendo, segundos caminando]. */
const RUN_WEEKS: [number, number, number][] = [
  [8, 60, 90],
  [6, 90, 120],
  [5, 150, 120],
  [4, 240, 120],
  [3, 360, 120],
  [2, 600, 120],
  [1, 1200, 0],
  [1, 1500, 0],
  [1, 1800, 0],
];
const WALK_S = 300;

const RUN: Omit<TimedExercise, 'work_s'> = {
  exercise_id: 'prog_correr',
  name: 'Corre suave',
  images: [],
  place: null,
  rest_s: 0,
  notes: 'A un ritmo que te deje hablar en frases completas.',
};
const WALK: Omit<TimedExercise, 'work_s'> = {
  exercise_id: 'prog_caminar',
  name: 'Camina',
  images: [],
  place: null,
  rest_s: 0,
};

function runIntervals(week: number): TimedExercise[] {
  const [reps, run, walk] = RUN_WEEKS[week - 1]!;
  const middle = Array.from({ length: reps }, (_, i) => [
    { ...RUN, work_s: run },
    ...(walk && i < reps - 1 ? [{ ...WALK, work_s: walk }] : []),
  ]).flat();
  return [{ ...WALK, work_s: WALK_S }, ...middle, { ...WALK, work_s: WALK_S }];
}

export const spanEs = (s: number): string => {
  const m = Math.floor(s / 60),
    r = s % 60;
  return [m ? `${m} min` : '', r ? `${r} s` : ''].filter(Boolean).join(' ');
};

type Lift = [id: string, name: string, sets: number, reps: number, rest: number, notes: string];
const hang = (sets: number, s: number): Lift => [
  'ex_colgarse',
  'Colgarse de la barra',
  sets,
  s,
  90,
  'Hombros activos, lejos de las orejas. Suelta antes de perder el agarre.',
];
const scap = (sets: number, reps: number): Lift => [
  'ex_dominada_escapular',
  'Dominada escapular',
  sets,
  reps,
  90,
  'Brazos rectos: solo bajan y suben los hombros.',
];
const row = (sets: number, reps: number): Lift => [
  'ex_remo_invertido',
  'Remo invertido',
  sets,
  reps,
  90,
  'Cuerpo recto. Más vertical es más fácil.',
];
const neg = (sets: number, reps: number, s: number): Lift => [
  'ex_dominada_negativa',
  'Dominada negativa',
  sets,
  reps,
  120,
  `Sube con ayuda de un banco y baja en ${s} segundos.`,
];
const chin = (sets: number): Lift => [
  'fx_Chin-Up',
  'Dominadas supinas',
  sets,
  1,
  150,
  'Intenta una completa, sin balanceo. Si no sale, súbete con el banco y baja lento.',
];

const PULL_WEEKS: Lift[][] = [
  [hang(3, 15), scap(3, 6), row(3, 8)],
  [hang(3, 20), scap(3, 8), row(3, 10)],
  [neg(3, 2, 3), scap(3, 8), row(3, 10), hang(2, 25)],
  [neg(3, 3, 3), scap(3, 10), row(3, 12), hang(2, 30)],
  [neg(4, 3, 4), row(4, 10), scap(3, 10)],
  [neg(4, 4, 5), row(4, 12), hang(2, 30)],
  [chin(2), neg(4, 3, 6), row(3, 12)],
  [chin(4), neg(3, 3, 6), row(3, 10)],
];

/** Sesión `session` (base 1) lista para el reproductor guiado. */
export function programSession(program: ProgramId, session: number): SuggestedWorkout {
  const week = programWeek(session),
    info = PROGRAMS[program];
  const base = {
    template_id: `prog:${program}:${session}`,
    title: `${info.name} · sesión ${session}`,
    focus: info.name,
  };
  if (program === 'cero_a_5k') {
    const intervals = runIntervals(week);
    const [reps, run, walk] = RUN_WEEKS[week - 1]!;
    return {
      ...base,
      kind: 'sport',
      activity: 'carrera',
      target_rpe: 5,
      interval_steps: intervals,
      estimated_duration_min: Math.round(intervals.reduce((a, s) => a + s.work_s, 0) / 60),
      rationale_es:
        reps === 1
          ? `Camina 5 min, corre ${spanEs(run)} seguidos y camina 5 min.`
          : `Camina 5 min. Luego ${reps} veces: corre ${spanEs(run)} y camina ${spanEs(walk)}. Termina con 5 min caminando.`,
    };
  }
  const gym_exercises: SuggestedGymExercise[] = PULL_WEEKS[week - 1]!.map(
    ([exercise_id, name, sets, reps, rest_s, notes]) => ({
      exercise_id,
      name,
      images: [],
      sets,
      reps,
      rir: 2,
      rest_s,
      notes,
      place: 'maquinas',
    }),
  );
  return {
    ...base,
    kind: 'gym',
    activity: 'gimnasio',
    target_rpe: 7,
    gym_exercises,
    estimated_duration_min: Math.round(gym_exercises.reduce((a, e) => a + e.sets * (40 + e.rest_s), 0) / 60),
    rationale_es:
      'Deja siempre un par de repeticiones guardadas: con buena técnica avanzas más que llegando al límite.',
  };
}

/** Lo que se hace en una sesión, paso por paso. */
export function programSteps(program: ProgramId, session: number): string[] {
  const week = programWeek(session);
  if (program === 'cero_a_5k') {
    const [reps, run, walk] = RUN_WEEKS[week - 1]!;
    const warm = `Camina ${spanEs(WALK_S)}`;
    const middle =
      reps === 1 ? `Corre ${spanEs(run)} seguidos` : `${reps} veces: corre ${spanEs(run)} y camina ${spanEs(walk)}`;
    return [warm, middle, warm];
  }
  // Colgarse cuenta segundos, no repeticiones.
  return PULL_WEEKS[week - 1]!.map(
    ([id, name, sets, reps]) => `${name}: ${sets} × ${id === 'ex_colgarse' ? spanEs(reps) : reps}`,
  );
}

/** Primer día de programa desde `from`, incluido; null sin días marcados. */
export function nextProgramDate(days: string, from: string): string | null {
  if (!days) return null;
  for (let i = 0; i < 7; i++) {
    const date = addDays(from, i);
    if (isProgramDay(days, date)) return date;
  }
  return null;
}

/** Motivo para no hacer hoy la sesión, según el check-in y la carga; null si se puede. */
export function programBlocked(
  program: ProgramId,
  c: Pick<DerivedConstraints, 'codes'>,
  painRegions: readonly string[] = [],
): string | null {
  const has = (...codes: string[]) => c.codes.some((x) => codes.includes(x));
  // Las regiones llevan lado: `rodilla_izq`.
  const hurts = (...parts: string[]) => painRegions.some((r) => parts.some((p) => r.startsWith(p)));
  if (has('solo_recuperacion', 'sugerir_descanso'))
    return 'Tu cuerpo pide descanso hoy. La sesión te espera para cuando te sientas mejor.';
  if (has('sin_acostarse'))
    return 'Por lo que marcaste en tu perfil, este programa no es para ahora. Pregunta a un profesional de la salud qué ejercicio te conviene.';
  if (program === 'primera_dominada' && has('cuidar_cuello')) {
    return 'Tu cuello necesita descanso: hoy no te cuelgues. Si el dolor sigue, consulta a un profesional de la salud.';
  }
  if (program === 'cero_a_5k' && (has('sin_impacto_pierna') || hurts('rodilla', 'tobillo', 'pantorrilla'))) {
    return 'Anotaste dolor de pierna: hoy no corras. Si no se quita en unos días, consulta a un profesional de la salud.';
  }
  if (program === 'primera_dominada') {
    for (const [code, part] of [
      ['cuidar_muneca', 'Tu muñeca'],
      ['cuidar_codo', 'Tu codo'],
    ] as const) {
      if (has(code))
        return `${part} necesita descanso: hoy no te cuelgues. Si el dolor sigue, consulta a un profesional de la salud.`;
    }
  }
  if (program === 'cero_a_5k' && has('sin_carga_axial')) {
    return 'Tu espalda necesita descanso: hoy no corras. Si el dolor sigue, consulta a un profesional de la salud.';
  }
  if (
    program === 'primera_dominada' &&
    (has('sin_empuje_hombro', 'evitar_pecho_hombro', 'pull_limitado') || hurts('hombro'))
  ) {
    return 'Tu hombro necesita descanso: hoy no te cuelgues. Si el dolor sigue, consulta a un profesional de la salud.';
  }
  return null;
}
