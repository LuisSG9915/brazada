import { SPORT_ACTIVITIES, type Activity, type DayActivity, type DayPlanEntry } from './training-profile';
import { nextWalkMinutes, type Goal } from './progression';
import { shouldHoldProgress, type ConstraintCode, type DerivedConstraints, type ReadinessSummary } from './readiness';
import type { SportSuggestion, SuggestedWorkout } from './workout-templates';

const SPEED_KMH = { suave: 4, ligero: 5, rapido: 6 } as const;
const PACE_RPE = { suave: 3, ligero: 4, rapido: 5 } as const;

export function buildWalkSuggestion(args: {
  goal: Goal;
  dayMinutes: number;
  lastWalks: { duration_min: number; rpe: number | null }[];
  constraints: DerivedConstraints;
}): SuggestedWorkout {
  const { constraints } = args;
  const codes = constraints.codes as string[];
  const holdProgress = shouldHoldProgress(constraints);
  const next = nextWalkMinutes({
    goal: args.goal,
    dayMinutes: args.dayMinutes,
    lastWalks: args.lastWalks,
    holdProgress,
  });
  const pace = codes.includes('sin_impacto_pierna') || codes.includes('dolor_fuerte') ? 'suave' : next.pace;
  const distance_km = Math.round(((next.minutes * SPEED_KMH[pace]) / 60) * 10) / 10;
  const base = 'Caminata continua a un ritmo que te deje platicar.';
  return {
    kind: 'walk',
    template_id: 'walk_auto',
    title: 'Caminata',
    focus: 'Caminata',
    estimated_duration_min: next.minutes,
    target_rpe: Math.min(PACE_RPE[pace], constraints.rpe_max),
    rationale_es: next.note ? `${base} ${next.note}.` : base,
    walk: { minutes: next.minutes, distance_km, pace },
    activity: 'caminata',
  };
}

const SPORT_NAME = { carrera: 'Correr', bici: 'Bici', futbol: 'Fútbol' } as const;

export function buildSport(
  activity: (typeof SPORT_ACTIVITIES)[number],
  minutes: number,
  rpeMax: number | null,
): SportSuggestion {
  const rpe = rpeMax == null ? 6 : Math.min(6, rpeMax);
  const intensity = rpe <= 4 ? 'suave' : rpe <= 6 ? 'media' : 'fuerte';
  const name = SPORT_NAME[activity];
  const text = intensity === 'media' ? `${name} ${minutes} min a ritmo medio` : `${name} ${minutes} min, ${intensity}`;
  return { kind: 'sport', activity, minutes, intensity, rpe, text };
}

export function isSportActivity(a: DayActivity): a is (typeof SPORT_ACTIVITIES)[number] {
  return (SPORT_ACTIVITIES as readonly string[]).includes(a);
}

/** En bici con dolor de pierna, con dolor de espalda, o si por salud conviene poder platicar. */
const RPE_SUAVE = 4;
const RPE_PROGRESIVO = 5;

/** Deporte del día ajustado al estado: sin impacto con dolor de pierna y con los minutos según `volume_factor`. */
export function buildSportWorkout(
  activity: (typeof SPORT_ACTIVITIES)[number],
  requestedMinutes: number,
  constraints: DerivedConstraints,
  walk: { goal: Goal; lastWalks: { duration_min: number; rpe: number | null }[] } = { goal: 'mantener', lastWalks: [] },
): SuggestedWorkout {
  const minutes = Math.max(15, Math.round((requestedMinutes * constraints.volume_factor) / 5) * 5);
  const has = (code: ConstraintCode) => constraints.codes.includes(code);
  const protectLeg = has('sin_impacto_pierna');
  // Correr con un dolor fuerte, o un deporte de choque y caídas en el embarazo.
  const strongPain = has('dolor_fuerte') && activity !== 'bici';
  if (
    (protectLeg && activity !== 'bici') ||
    strongPain ||
    ((has('sin_acostarse') || has('sin_carga_axial')) && activity === 'futbol')
  ) {
    return {
      ...buildWalkSuggestion({ ...walk, dayMinutes: minutes, constraints }),
      rationale_es: protectLeg
        ? 'Hoy mejor una caminata suave: cuida la pierna.'
        : strongPain
          ? 'Hoy mejor una caminata suave: marcaste un dolor fuerte. Si caminar lo empeora, descansa.'
          : has('sin_carga_axial')
            ? 'Hoy mejor una caminata suave: cuida la espalda.'
            : 'Mejor una caminata: por lo que marcaste en tu perfil, evita los choques y las caídas.',
    };
  }
  const sport = buildSport(
    activity,
    minutes,
    Math.min(
      constraints.rpe_max,
      protectLeg || has('sin_carga_axial') || has('intensidad_moderada')
        ? RPE_SUAVE
        : has('progresivo')
          ? RPE_PROGRESIVO
          : 9,
    ),
  );
  return {
    kind: 'sport',
    template_id: 'sport_auto',
    title: SPORT_NAME[activity],
    focus: sport.text,
    estimated_duration_min: sport.minutes,
    target_rpe: sport.rpe,
    rationale_es: sport.text,
    sport,
    activity,
  };
}

export function buildCoachFocus(args: {
  activity: 'natacion' | 'gimnasio';
  minutes: number;
  readiness: ReadinessSummary;
  constraints: DerivedConstraints;
}): SuggestedWorkout {
  const { constraints } = args;
  const codes = constraints.codes as string[];
  let focus_es: string;
  if (codes.includes('solo_recuperacion') || codes.includes('sugerir_descanso')) {
    focus_es = 'Hoy suave: pide una sesión ligera.';
  } else if (
    ['sin_paletas', 'sin_empuje_hombro', 'evitar_pecho_hombro', 'prehab_hombro'].some((c) => codes.includes(c))
  ) {
    focus_es = 'Hoy cuida el hombro: avísale a tu entrenador.';
  } else if (constraints.volume_factor < 1) {
    focus_es = 'Hoy a ritmo moderado.';
  } else {
    focus_es = 'Hoy puedes apretar.';
  }
  const cleaned = constraints.labels_es.map((l) => l.replace(/\.+$/, ''));
  const labels = cleaned.length ? ` ${cleaned.join('. ')}.` : '';
  return {
    kind: 'coach',
    template_id: 'coach_focus',
    title: 'Clase con entrenador',
    focus: focus_es,
    estimated_duration_min: args.minutes,
    target_rpe: Math.min(7, constraints.rpe_max),
    rationale_es: `${focus_es}${labels}`,
    coach: { activity: args.activity, focus_es },
    activity: args.activity,
  };
}

/** `upper`: la rutina de hoy trae algo de pecho o espalda. */
export function tomorrowNote(tomorrow: DayPlanEntry, todayActivity: DayActivity, upper = false): string | null {
  if (tomorrow.activity === 'natacion' && (todayActivity === 'gimnasio' || todayActivity === 'casa')) {
    return upper
      ? 'Mañana nadas: hoy pecho y espalda van con pocas series y sin llegar al límite.'
      : 'Mañana nadas: hoy mejor piernas y core.';
  }
  return null;
}

export function availableModes(activities: Activity[]): DayActivity[] {
  const order = ['natacion', 'gimnasio', 'casa', 'caminata', 'carrera', 'bici', 'futbol'] as const;
  return [...order.filter((a) => activities.includes(a)), 'descanso'];
}
