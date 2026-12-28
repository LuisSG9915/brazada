import { REST_FROM_PLAN } from '../../shared/plan';
import { localWeekEntries } from '../db/programs';
import { recentLoad } from '../../shared/recent-load';
import { easeUpperBody, hasUpperWork, shoulderCare } from '../../shared/shoulder-care';
import type { ShoulderCare } from '../../shared/workout-templates';
import { homeCatalog } from '../../shared/home-catalog';
import {
  NEEDS,
  NEED_LABEL,
  heldPieces,
  missingFor,
  resolveGear,
  sameKg,
  weightsFor,
  type Need,
  type ResolvedGear,
} from '../../shared/home-gear';
import { withPlanDose, type DayTraining, type PlanDose } from '../../shared/plan';
import { PROGRAMS } from '../../shared/programs';
import { localDayTraining } from '../db/programs';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { HowToSteps } from '../components/HowToSteps';
import { weightOut, weightUnit } from '../../shared/units';
import { plannedWeight, progressionText } from '../starting-weight-text';
import { getUnits, swimUnit } from '../units';
import { Jargon } from '../components/Jargon';
import { apiJson } from '../api';
import { navigateBack } from '../back';
import { isDetailMode } from '../detail-mode';
import { localDb } from '../db/local';
import { syncWithin } from '../db/sync-wait';
import { refreshExerciseCatalog } from '../exercise-catalog';
import { ContinuarRutina, useGuidedStart } from '../components/RutinaPendiente';
import { applyGymProgression } from '../../shared/gym-progression';
import { StartingWeight } from '../components/StartingWeight';
import {
  checkinWorsened,
  hasUnsafe,
  isRoutineLogged,
  isSuggestionDone,
  stateWorsened,
  unsafeItems,
  withoutPain,
  type UnsafeItems,
} from '../../shared/suggestion-state';
import { loadLocalContext, loadStartingContext, localAutoBase, localYesterdayMuscles } from '../local-context';
import { withStartingWeights } from '../../shared/starting-weight';
import { addDays } from '../../shared/dates';
import { hasCheckinData, painLabel } from '../../shared/pain';
import { PainFollowUp } from '../components/PainFollowUp';
import { DAY_CHANGED_EVENT } from '../components/QuickLog';
import { formatHours } from '../../shared/sleep';
import {
  chooseAutoKind,
  shouldHoldProgress,
  type DerivedConstraints,
  type ReadinessSummary,
} from '../../shared/readiness';
import {
  buildDeterministicSuggestion,
  type CardioBlock,
  type GymPlace,
  minRirFor,
  type SuggestPrefs,
  type SuggestedWorkout,
  type SwimFocus,
} from '../../shared/workout-templates';
import { ExerciseImages } from '../components/ExerciseImages';
import { IconAlert, IconBack, IconCheck, IconPlay, IconRefresh, IconSparkles, IconWifiOff } from '../components/Icons';
import { queryDate, todayLocal } from '../today';
import { cachedTrainingProfile, fetchTrainingProfile, removeEquipmentRemote } from '../training-profile';
import {
  availableModes,
  buildCoachFocus,
  buildSportWorkout,
  buildWalkSuggestion,
  isSportActivity,
  tomorrowNote,
} from '../../shared/day-builders';
import {
  COMBINE_LABEL,
  COMBINE_OPTIONS,
  allowedPlaces,
  type Activity,
  type Combine,
  type DayActivity,
  type DayPlanEntry,
} from '../../shared/training-profile';
import {
  COMBINE_MIN_MINUTES,
  applyCombination,
  combineBudget,
  combineSuffix,
  placesFor,
  resolveCombine,
  strengthCatalog,
  withoutUnsafeJumps,
  needsLowImpact,
} from '../../shared/combined-session';
import { EQUIP_LABEL } from '../components/TrainingProfileForm';
import { GOAL_RANGES, doseText, isTimedExercise, type Goal } from '../../shared/progression';

type SuggestionApiResponse = {
  /** Equipo de casa con que se guardó, para rehacerla sin conexión si cambia. */
  gear_key?: string;
  id?: string;
  for_date?: string;
  accepted?: number | null;
  source: 'ai' | 'deterministic';
  pool_length_m: number;
  has_checkin: boolean;
  readiness: ReadinessSummary;
  constraints: DerivedConstraints;
  plan_dose?: PlanDose | null;
  biofeedback_notes?: string[];
  workout: SuggestedWorkout;
  /** Minutos y lugar con los que se pidió la rutina. */
  duration_min?: number;
  place?: GymPlace;
  /** Combinación que pidió la persona; sin ella manda el plan del día. */
  combine_requested?: Combine | 'ninguno';
  requested?: { mode: SuggestPrefs['mode']; activity?: SuggestPrefs['activity']; focus?: SwimFocus };
  /** El estado cambió después de aceptarla; trae lo que hoy no conviene, si algo. */
  state_change?: UnsafeItems;
  /** Estado con que se armó una rutina aceptada sin red; el guardado se actualiza y este no. */
  based_on?: Pick<SuggestionApiResponse, 'readiness' | 'constraints'>;
  /** Se aceptó sin red: falta avisar al servidor. */
  accept_pending?: boolean;
  today_plan?: DayPlanEntry | null;
  training_configured?: boolean;
  training_activities?: Activity[] | null;
};

type GetSuggestionResponse = {
  today_plan?: DayPlanEntry | null;
  training_configured?: boolean;
  training_activities?: Activity[] | null;
  date: string;
  pool_length_m: number;
  has_checkin: boolean;
  readiness: ReadinessSummary;
  constraints: DerivedConstraints;
  plan_dose?: PlanDose | null;
  biofeedback_notes?: string[];
  suggestion: {
    id: string;
    for_date: string;
    accepted: number | null;
    source: 'ai' | 'deterministic';
    created_at: string;
    workout: SuggestedWorkout;
    duration_min?: number;
    place?: GymPlace;
    combine_requested?: Combine | 'ninguno';
    requested?: SuggestionApiResponse['requested'];
    state_change?: UnsafeItems;
  } | null;
};

const MODES: ['auto' | 'swim' | 'gym', string][] = [
  ['auto', 'Auto'],
  ['swim', 'Natación'],
  ['gym', 'Ejercicios'],
];
const DURATIONS: number[] = [30, 45, 60];
const PROFILE_DURATIONS = [15, 30, 45, 60, 75, 90, 105, 120];
const ACTIVITY_LABEL: Record<DayActivity, string> = {
  natacion: 'Natación',
  gimnasio: 'Gimnasio',
  casa: 'En casa',
  caminata: 'Caminata',
  carrera: 'Correr',
  bici: 'Bici',
  futbol: 'Fútbol',
  descanso: 'Descanso',
};
const ACTIVITY_MODE: Record<DayActivity, SuggestPrefs['mode']> = {
  natacion: 'swim',
  gimnasio: 'gym',
  casa: 'casa',
  caminata: 'walk',
  carrera: 'sport',
  bici: 'sport',
  futbol: 'sport',
  descanso: 'rest',
};
const MODE_ACTIVITY: Partial<Record<SuggestPrefs['mode'], Activity>> = {
  swim: 'natacion',
  gym: 'gimnasio',
  casa: 'casa',
  walk: 'caminata',
};
/** Modo a pedir para la actividad elegida; un deporte siempre viaja con su `activity`. */
const modePrefs = (a: DayActivity): Pick<SuggestPrefs, 'mode' | 'activity'> =>
  isSportActivity(a) ? { mode: 'sport', activity: a } : { mode: ACTIVITY_MODE[a] };
const PACE_LABEL: Record<'suave' | 'ligero' | 'rapido', string> = {
  suave: 'suave',
  ligero: 'ligero',
  rapido: 'rápido',
};
const FOCUSES: [SwimFocus, string][] = [
  ['auto', 'Auto'],
  ['tecnica', 'Técnica'],
  ['aerobico', 'Aeróbico'],
  ['umbral', 'Umbral'],
  ['velocidad', 'Velocidad'],
  ['recuperacion', 'Recuperación'],
];
const SWIM_EQUIPMENT: [string, string][] = [
  ['aletas', 'Aletas'],
  ['paletas', 'Paletas'],
  ['pull_buoy', 'Pull buoy'],
  ['snorkel', 'Snorkel'],
];
const GYM_PLACES: [GymPlace, string][] = [
  ['cualquiera', 'Cualquiera'],
  ['casa', 'Casa'],
  ['ligas', 'Ligas'],
  ['mancuernas', 'Mancuernas'],
  ['kettlebell', 'Kettlebell'],
  ['pelota', 'Pelota'],
  ['gimnasio', 'Gimnasio'],
];
const BLOCK_LABEL: Record<string, string> = {
  calentamiento: 'Calentamiento',
  tecnica: 'Técnica',
  principal: 'Principal',
  afloje: 'Afloje',
};

const SUBSTITUTION_LABEL: Record<NonNullable<CardioBlock['substitution']>, string> = {
  dolor_pierna: 'Cambiamos la cuerda por algo sin impacto porque marcaste dolor en la pierna.',
  dolor_espalda: 'Cambiamos la cuerda por algo sin impacto para cuidar tu espalda.',
  dolor: 'Cambiamos la cuerda por algo sin impacto porque marcaste dolor.',
  salud: 'Cambiamos la cuerda por algo sin impacto por lo que marcaste en tu perfil.',
  fatiga: 'Cambiamos la cuerda por algo suave y sin impacto porque tu cuerpo viene cansado.',
  sin_cuerda: 'Cambiamos la cuerda por otro cardio porque no la tienes en tu equipo de casa.',
};

function cacheKey(date: string) {
  return `suggestion:workout:${date}`;
}

function summarizeForHoy(id: string | undefined, w: SuggestedWorkout, accepted: number | null) {
  let summary = 'Recuperación activa';
  if (w.kind === 'swim') {
    const dist = w.total_distance_m ? `${w.total_distance_m.toLocaleString('es-MX')} ${swimUnit()}` : '';
    summary = [dist, `~${w.estimated_duration_min} min`].filter(Boolean).join(' · ');
  } else if (w.kind === 'gym') {
    summary = `${w.gym_exercises?.length ?? 0} ejercicios · ~${w.estimated_duration_min} min${combineSuffix(w)}`;
  } else if (w.kind === 'walk' && w.walk) {
    summary = `${w.walk.minutes} min · ≈${w.walk.distance_km} km`;
  } else if (w.kind === 'sport' && w.sport) {
    summary = w.sport.text;
  } else if (w.kind === 'coach' && w.coach) {
    summary = `${w.coach.focus_es} · ~${w.estimated_duration_min} min`;
  }
  return { id: id ?? 'local', kind: w.kind, title: w.title, summary, accepted };
}

/** Cambia cuando cambia el equipo de casa. */
const gearKey = (tp: ReturnType<typeof cachedTrainingProfile>): string =>
  JSON.stringify([tp?.equipment?.casa ?? [], tp?.equipment?.casa_detalle ?? null]);

/** Junta límites: manda siempre el más prudente. */
const strictest = (a: DerivedConstraints, b: DerivedConstraints): DerivedConstraints => ({
  ...a,
  codes: [...new Set([...a.codes, ...b.codes])],
  labels_es: [...new Set([...a.labels_es, ...b.labels_es])],
  volume_factor: Math.min(a.volume_factor, b.volume_factor),
  rpe_max: Math.min(a.rpe_max, b.rpe_max),
  biofeedback_notes: [...new Set([...(a.biofeedback_notes ?? []), ...(b.biofeedback_notes ?? [])])],
  ...(a.health_notes || b.health_notes
    ? { health_notes: [...new Set([...(a.health_notes ?? []), ...(b.health_notes ?? [])])] }
    : {}),
});

/** Sin conexión: pone al día la rutina guardada con el dolor o la fatiga que se anotaron después. */
async function refreshCached(date: string, cached: SuggestionApiResponse): Promise<SuggestionApiResponse> {
  const local = await loadLocalContext(date, await localYesterdayMuscles(date));
  const { wellness, rawWorkouts, catalog, readiness, cardioSessions, plan_dose, beginner } = local;
  const minutes = cached.duration_min ?? cached.today_plan?.minutes ?? 45;
  // Cambió el plan o su semana: la rutina guardada ya no corresponde, salvo que se haya aceptado.
  if (cached.accepted !== 1 && (cached.plan_dose?.key ?? '') !== (plan_dose?.key ?? '')) {
    return buildLocalFallback(date, { mode: 'auto', duration_min: minutes });
  }
  const done = isSuggestionDone(
    cached.workout,
    rawWorkouts.filter((w) => w.local_date === date),
  );
  // Lo entrenado hoy no cuenta contra la rutina si es justo la que se sugirió.
  const constraints = done ? local.constraints_before_today : local.constraints;
  /** La misma petición, armada otra vez con lo de hoy. */
  const rebuild = async (floor: DerivedConstraints | undefined = cached.constraints) => ({
    ...(await buildLocalFallback(
      date,
      {
        mode: 'auto',
        ...cached.requested,
        duration_min: minutes,
        ...(cached.place ? { place: cached.place } : {}),
        ...(cached.combine_requested ? { combine: cached.combine_requested } : {}),
      },
      floor,
    )),
    duration_min: cached.duration_min,
    place: cached.place,
    combine_requested: cached.combine_requested,
    requested: cached.requested,
  });
  const tp = cachedTrainingProfile();
  // Igual que el servidor: si ya no toca lo mismo y no pidió otra cosa ni ha entrenado, se rehace.
  if (
    cached.accepted !== 1 &&
    cached.today_plan &&
    (cached.requested?.mode ?? 'auto') === 'auto' &&
    date >= todayLocal()
  ) {
    const entry = (await localWeekEntries([date]))?.[0];
    const trained = rawWorkouts.some((w) => w.local_date === date);
    if (entry && !trained && entry.activity !== cached.today_plan.activity)
      return buildLocalFallback(date, { mode: 'auto', duration_min: entry.minutes }, cached.constraints);
  }
  const home = cached.workout.activity === 'casa';
  const gearChanged = home && cached.gear_key != null && cached.gear_key !== gearKey(tp);
  if (gearChanged && cached.accepted !== 1 && !done) return rebuild();
  // Solo se compara lo que la persona anota: el teléfono no ve la descarga, la deuda de sueño ni el reloj.
  const worse = !done && checkinWorsened(cached, { readiness, constraints });
  // Dijo que ya le duele menos: los límites guardados eran por ese dolor y no deben seguir mandando.
  const eased =
    !done &&
    cached.accepted !== 1 &&
    wellness?.pain_regions != null &&
    cached.readiness.pain.some((p) => p.level > (readiness.pain.find((x) => x.region === p.region)?.level ?? 0));
  if (eased) return rebuild(withoutPain(cached.constraints, cached.readiness.pain));
  if ((!wellness || wellness.deleted_at) && !worse) return cached;
  if (worse && cached.accepted !== 1) return rebuild();
  const planned = withPlanDose(constraints, plan_dose);
  const starting = await loadStartingContext(date, { constraints: planned, readiness, beginner });
  const gear = home ? resolveGear(tp) : undefined;
  const kept = [
    ...(cached.workout.gym_exercises ?? []),
    ...(cached.workout.warmup_block?.exercises ?? []),
    ...(cached.workout.cardio_block ? [cached.workout.cardio_block] : []),
  ].map((e) => e.exercise_id);
  const goal = toGoal((await localDb.table('profile').get('profile'))?.goal);
  const workout = withoutUnsafeJumps(cached.workout, {
    durationMin: minutes,
    readiness,
    constraints,
    catalog: gear ? homeCatalog(catalog, { gear, starting, goal, minRir: minRirFor(planned) }, kept) : catalog,
    allowedPlaces: gear
      ? gear.places
      : tp?.activities.length
        ? allowedPlaces(tp, 'gimnasio')
        : placesFor(cached.place ?? 'cualquiera'),
    sessions: cardioSessions,
    holdProgress: shouldHoldProgress(constraints),
    protectShoulders: shoulderCare({
      swimsTomorrow: (await localWeekEntries([addDays(date, 1)]))?.[0]?.activity === 'natacion',
      upperSets: recentLoad(starting.sessions, catalog, date).upperSets,
      codes: constraints.codes,
    }),
    beginner,
  });
  // El servidor ve más (descarga, deuda de sueño, reloj): se conserva lo que ya había frenado.
  starting.reduce.hold ||= shouldHoldProgress(cached.constraints);
  starting.reduce.deload ||= cached.constraints.codes.includes('descarga');
  // Teléfono aún sin peso ni registros: se queda la estimación que mandó el servidor.
  const known = starting.bodyKg != null || starting.lifts.length > 0;
  const weighted = known ? withStartingWeights(workout, { ...starting, ...(gear ? { gear } : {}) }) : workout;
  if (worse) {
    const limits = strictest(constraints, cached.constraints);
    return {
      ...cached,
      workout: weighted,
      readiness,
      constraints: limits,
      biofeedback_notes: limits.biofeedback_notes,
      state_change: unsafeItems(weighted, readiness, limits, catalog),
    };
  }
  return workout === cached.workout
    ? { ...cached, workout: weighted }
    : { ...cached, workout: weighted, readiness, constraints, biofeedback_notes: constraints.biofeedback_notes ?? [] };
}

const toGoal = (goal: unknown): Goal => (String(goal) in GOAL_RANGES ? (goal as Goal) : 'mantener');

export async function buildLocalFallback(
  date: string,
  prefs: SuggestPrefs,
  floor?: DerivedConstraints,
): Promise<SuggestionApiResponse> {
  const profile = await localDb.table('profile').get('profile');
  const poolLen = profile?.pool_length_m === 50 ? 50 : 25;
  const goal = toGoal(profile?.goal);
  const {
    wellness,
    rawWorkouts,
    catalog,
    readiness,
    cardioSessions,
    plan_dose,
    beginner,
    constraints: seen,
  } = await loadLocalContext(date, await localYesterdayMuscles(date));
  const constraints = floor ? strictest(seen, floor) : seen;
  /** Límites para dosificar: los de salud más la semana del plan. */
  const dose = withPlanDose(constraints, plan_dose);
  const starting = await loadStartingContext(date, { constraints: dose, readiness, beginner });

  const recent = recentLoad(starting.sessions, catalog, date);
  const byId = new Map(catalog.map((e) => [e.id, e]));

  // Igual que en el servidor: el cardio va en su bloque y las pesas se arman para el tiempo que queda.
  // En casa, además, solo lo que se puede hacer con lo que hay.
  const catalogsFor = (gear: ResolvedGear | undefined) => {
    const usable = gear ? homeCatalog(catalog, { gear, starting, goal, minRir: minRirFor(dose) }) : catalog;
    const gym = strengthCatalog(usable, readiness, constraints, beginner);
    return { usable, gym, gear, home: gear && { catalog, gear } };
  };
  const strengthMinutes = (total: number, combine: Combine | undefined) =>
    combine ? combineBudget(total, combine).strengthMin : total;
  const combined = (
    w: SuggestedWorkout,
    { usable, gym: gymCatalog, gear }: ReturnType<typeof catalogsFor>,
    durationMin: number,
    combine: Combine | undefined,
    allowed: Set<string> | undefined,
    protectShoulders: ShoulderCare | undefined,
    onlyLogged = false,
  ) => {
    // La misma progresión del servidor, con lo registrado en el teléfono.
    const gym =
      w.kind !== 'gym'
        ? w
        : applyGymProgression(w, {
            date,
            goal,
            durationMin: strengthMinutes(durationMin, combine),
            constraints: dose,
            sessions: starting.sessions,
            catalog: new Map(gymCatalog.map((e) => [e.id, e])),
            holdProgress: shouldHoldProgress(dose),
            allowedPlaces: allowed,
            protectShoulders,
            ...(gear ? { gear } : {}),
            onlyLogged,
          });
    const eased = easeUpperBody(gym, protectShoulders, byId, strengthMinutes(durationMin, combine));
    const out = applyCombination(eased, {
      combine,
      durationMin,
      readiness,
      constraints,
      catalog: usable,
      allowedPlaces: allowed,
      sessions: cardioSessions,
      holdProgress: shouldHoldProgress(dose),
    });
    return withStartingWeights(
      { ...out, target_rpe: Math.min(out.target_rpe, dose.rpe_max) },
      { ...starting, ...(gear ? { gear } : {}) },
    );
  };

  const lastWalks = rawWorkouts
    .filter((w) => String(w.local_date) < date && w.activity === 'caminata')
    .sort((a, b) => String(a.local_date).localeCompare(String(b.local_date)))
    .map((w) => ({ duration_min: Number(w.duration_min ?? 30), rpe: w.rpe == null ? null : Number(w.rpe) }));

  const tp = cachedTrainingProfile();
  const hasTp = Boolean(tp && tp.activities.length > 0);
  if (hasTp && tp) {
    const [plan, tomorrow] = (await localWeekEntries([date, addDays(date, 1)]))! as [DayPlanEntry, DayPlanEntry];
    let effectiveMode = prefs.mode;
    if (effectiveMode !== 'auto' && effectiveMode !== 'rest') {
      const reqAct = effectiveMode === 'sport' ? prefs.activity : MODE_ACTIVITY[effectiveMode];
      if (!reqAct || !tp.activities.includes(reqAct)) effectiveMode = 'auto';
    }
    const durationMin = prefs.duration_min || plan.minutes || 45;
    const sportActivity =
      effectiveMode === 'sport' ? prefs.activity : isSportActivity(plan.activity) ? plan.activity : undefined;
    let targetKind: SuggestPrefs['mode'];
    let restFromPlan = false;
    if (effectiveMode === 'auto') {
      const auto = chooseAutoKind(readiness, constraints, date);
      targetKind = auto === 'rest' ? 'rest' : ACTIVITY_MODE[plan.activity];
      restFromPlan = auto !== 'rest' && targetKind === 'rest';
    } else {
      targetKind = effectiveMode;
    }

    const coachActivity =
      plan.coach &&
      ((targetKind === 'swim' && plan.activity === 'natacion') ||
        (targetKind === 'gym' && plan.activity === 'gimnasio'))
        ? plan.activity
        : null;
    const protectShoulders = shoulderCare({
      swimsTomorrow:
        tomorrow.activity === 'natacion' && (targetKind === 'gym' || targetKind === 'casa') && !coachActivity,
      upperSets: recent.upperSets,
      codes: constraints.codes,
    });

    let workout: SuggestedWorkout;
    if (coachActivity) {
      workout = buildCoachFocus({ activity: coachActivity, minutes: durationMin, readiness, constraints });
    } else if (targetKind === 'sport' && sportActivity) {
      workout = buildSportWorkout(sportActivity, durationMin, dose, { goal, lastWalks });
    } else if (targetKind === 'walk') {
      workout = buildWalkSuggestion({ goal, dayMinutes: durationMin, lastWalks, constraints: dose });
    } else {
      const cats = catalogsFor(targetKind === 'casa' ? resolveGear(tp) : undefined);
      const allowed = cats.gear?.places ?? (targetKind === 'gym' ? allowedPlaces(tp, 'gimnasio') : undefined);
      const isGym = targetKind === 'gym' || targetKind === 'casa';
      const combine = resolveCombine({ requested: prefs.combine, plan, targetKind, coach: false });
      workout = buildDeterministicSuggestion({
        date,
        readiness,
        constraints: dose,
        prefs: {
          ...prefs,
          mode: targetKind,
          duration_min: isGym ? strengthMinutes(durationMin, combine) : durationMin,
          equipment: tp.equipment.natacion,
          ...(allowed ? { allowedPlaces: allowed } : {}),
          goal,
          protectShoulders,
          noSwimFallback: true,
        },
        poolLengthM: poolLen,
        catalog: cats.gym,
        home: cats.home,
        recent,
      });
      if (workout.kind === 'gym') {
        workout = {
          ...combined(workout, cats, durationMin, combine, allowed, protectShoulders),
          activity: targetKind === 'casa' ? 'casa' : 'gimnasio',
        };
      } else if (workout.kind === 'swim') {
        workout = { ...workout, activity: 'natacion' };
      } else if (restFromPlan && workout.kind === 'rest') {
        workout = { ...workout, rationale_es: REST_FROM_PLAN };
      }
    }

    if (workout.kind !== 'coach' && workout.kind !== 'rest') {
      const tNote = tomorrowNote(tomorrow, workout.activity ?? 'descanso', hasUpperWork(workout, byId));
      if (tNote) workout = { ...workout, tomorrow_note: tNote };
    }

    return {
      for_date: date,
      accepted: null,
      source: 'deterministic',
      pool_length_m: poolLen,
      has_checkin: !wellness?.deleted_at && hasCheckinData(wellness),
      readiness,
      constraints,
      biofeedback_notes: constraints.biofeedback_notes,
      plan_dose,
      workout,
      today_plan: plan,
      training_configured: true,
      training_activities: tp.activities,
    };
  }

  // Como en el servidor: sin perfil, «casa» es solo lo que hay en casa.
  const cats = catalogsFor(prefs.mode === 'casa' ? resolveGear(null) : undefined);
  const homeOnly = cats.gear?.places;
  const autoBase = localAutoBase(profile, rawWorkouts);
  const autoKind = prefs.mode === 'auto' ? chooseAutoKind(readiness, constraints, date, autoBase) : prefs.mode;
  const combine = resolveCombine({ requested: prefs.combine, plan: null, targetKind: autoKind, coach: false });
  const base =
    prefs.mode === 'sport' && prefs.activity
      ? buildSportWorkout(prefs.activity, prefs.duration_min, dose, { goal, lastWalks })
      : autoKind === 'walk'
        ? buildWalkSuggestion({ goal, dayMinutes: prefs.duration_min, lastWalks, constraints: dose })
        : buildDeterministicSuggestion({
            date,
            readiness,
            constraints: dose,
            prefs: {
              ...prefs,
              mode: autoKind,
              duration_min: strengthMinutes(prefs.duration_min, combine),
              ...(autoBase !== 'swim' ? { goal, noSwimFallback: true } : {}),
              ...(homeOnly ? { allowedPlaces: homeOnly } : {}),
            },
            poolLengthM: poolLen,
            catalog: cats.gym,
            home: cats.home,
            recent,
          });
  const workout = combined(
    base,
    cats,
    prefs.duration_min,
    combine,
    homeOnly ?? placesFor(prefs.place ?? 'cualquiera'),
    undefined,
    true,
  );

  return {
    for_date: date,
    accepted: null,
    source: 'deterministic',
    pool_length_m: poolLen,
    has_checkin: !wellness?.deleted_at && hasCheckinData(wellness),
    readiness,
    constraints,
    biofeedback_notes: constraints.biofeedback_notes,
    plan_dose,
    workout,
  };
}

const NOT_TODAY = <span class="readiness-pill warn">Hoy no conviene</span>;

const hasGuided = (w: SuggestedWorkout) =>
  (w.kind === 'gym' && Boolean(w.gym_exercises?.length)) || (w.kind === 'swim' && Boolean(w.swim_blocks?.length));

export function SugerenciaEntreno({
  onUseDraft = (href: string) => {
    if (typeof location !== 'undefined') location.assign(href);
  },
  tabs,
}: {
  /** Pestañas por deporte; sin ellas la pantalla se muestra sola (al abrirla desde el plan). */
  tabs?: ComponentChildren;
  onUseDraft?: (href: string) => void;
}) {
  const detail = isDetailMode();
  const today = todayLocal();
  const date = queryDate() ?? today;
  const suffix = date !== today ? `?date=${date}` : '';
  /** Es una pestaña: solo lleva «Volver» cuando se abre desde un día del plan. */
  const fromPlan = new URLSearchParams(location.search).get('desde') === 'plan';

  const [mode, setMode] = useState<'auto' | 'swim' | 'gym'>('auto');
  const [duration, setDuration] = useState<number>(45);
  const [activity, setActivity] = useState<DayActivity>('natacion');
  const [userPickedMode, setUserPickedMode] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [regenMsg, setRegenMsg] = useState('');
  const [profileActs, setProfileActs] = useState<Activity[] | null>(() => cachedTrainingProfile()?.activities ?? null);
  const [focus, setFocus] = useState<SwimFocus>('auto');
  const [equipment, setEquipment] = useState<string[]>(['aletas', 'pull_buoy', 'snorkel']);
  const [place, setPlace] = useState<GymPlace>('cualquiera');
  const [note, setNote] = useState('');
  /** null = la persona no lo ha tocado. */
  const [combinePick, setCombinePick] = useState<Combine | 'ninguno' | null>(null);
  const [showAdjust, setShowAdjust] = useState(false);

  const [data, setData] = useState<SuggestionApiResponse | null>(null);
  /** La rutina en pantalla, si ya está registrada en su día. */
  const [loggedWorkout, setLoggedWorkout] = useState<SuggestedWorkout | null>(null);
  const [program, setProgram] = useState<Extract<DayTraining, { kind: 'program' }> | null>(null);
  useEffect(() => {
    void localDayTraining(date)
      .then((t) => setProgram(t?.kind === 'program' ? t : null))
      .catch(() => undefined);
  }, [date]);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  async function saveCache(res: SuggestionApiResponse) {
    await localDb.meta.put({ key: cacheKey(date), value: { ...res, gear_key: gearKey(cachedTrainingProfile()) } });
    await localDb.meta.put({
      key: `day_suggestion:${date}`,
      value: summarizeForHoy(res.id, res.workout, res.accepted ?? null),
    });
  }

  /** `false`: no llegó y conviene reintentar. Una respuesta 4xx no mejora reintentando. */
  const tellAccepted = async (id: string): Promise<boolean> => {
    try {
      await apiJson(`/api/suggestions/${id}`, { method: 'PATCH', body: JSON.stringify({ accepted: 1 }) });
      return true;
    } catch (err) {
      const status = (err as { status?: number }).status ?? 0;
      return status >= 400 && status < 500 && status !== 401 && status !== 429;
    }
  };
  const cachedRow = async () =>
    (await localDb.meta.get(cacheKey(date)).catch(() => undefined))?.value as SuggestionApiResponse | undefined;
  async function clearPendingAccept(id: string) {
    const row = await cachedRow();
    if (row?.id !== id || !row.accept_pending) return;
    const { accept_pending: _p, ...rest } = row;
    await localDb.meta.put({ key: cacheKey(date), value: rest });
  }

  /** Guarda en el teléfono que se aceptó: sin eso, al abrir sin red se reharía. */
  async function persistAccepted(d: SuggestionApiResponse) {
    const { id } = d;
    const told = id && !offline ? tellAccepted(id) : Promise.resolve(false);
    await saveCache({ ...d, accepted: 1, ...(id ? { accept_pending: true } : {}) });
    void told.then((ok) => (ok ? clearPendingAccept(id!) : undefined)).catch(() => undefined);
  }

  /** Lo aceptado va antes de pedir la rutina: si el servidor no lo sabe, podría rehacerla. */
  async function sendPendingAccept() {
    const row = await cachedRow();
    if (!row?.accept_pending || !row.id) return;
    if (!(await tellAccepted(row.id))) throw new Error('aceptada_pendiente');
    await clearPendingAccept(row.id);
  }

  // Se manda solo lo que la persona eligió; si no eligió nada, decide el plan del día.
  const combineValue = combinePick ?? data?.combine_requested ?? data?.workout.combine;
  const lowImpactOnly = data ? needsLowImpact(data.readiness, data.constraints) != null : false;

  /** Una rutina de pesas hecha fuera del plan manda sobre la actividad del día: los botones deben rehacer esa, no la del plan. */
  function keepShownGym(w: SuggestedWorkout, plan: DayPlanEntry | null | undefined) {
    if (w.kind !== 'gym' || (w.activity !== 'gimnasio' && w.activity !== 'casa') || w.activity === plan?.activity)
      return;
    setActivity(w.activity);
    setUserPickedMode(true);
  }

  async function requestSuggestion(overrides: Partial<SuggestPrefs> = {}, cfg: boolean = configured) {
    const picked = overrides.mode
      ? { mode: overrides.mode, activity: overrides.activity }
      : cfg
        ? userPickedMode
          ? modePrefs(activity)
          : { mode: 'auto' as const }
        : { mode };
    const prefs: SuggestPrefs = {
      ...picked,
      duration_min: overrides.duration_min ?? duration,
      focus: overrides.focus ?? focus,
      ...(cfg
        ? {}
        : {
            equipment: overrides.equipment ?? equipment,
            place: overrides.place ?? place,
          }),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...((overrides.combine ?? combineValue) ? { combine: overrides.combine ?? combineValue } : {}),
      ...(overrides.exclude_template_id ? { exclude_template_id: overrides.exclude_template_id } : {}),
    };
    const asked = {
      duration_min: prefs.duration_min,
      place: prefs.place,
      ...(prefs.combine ? { combine_requested: prefs.combine } : {}),
      requested: { mode: prefs.mode, ...(prefs.activity ? { activity: prefs.activity } : {}), focus: prefs.focus },
    };
    setBusy(true);
    setStatusMsg('');
    try {
      const res = {
        ...(await apiJson<SuggestionApiResponse>('/api/suggestions/workout', {
          method: 'POST',
          body: JSON.stringify({ date, ...prefs }),
        })),
        ...asked,
      };
      setData(res);
      setOffline(false);
      if (res.training_configured) setConfigured(true);
      if (res.training_activities) setProfileActs(res.training_activities);
      await saveCache(res);
    } catch {
      // Lo que el servidor ya había frenado se conserva; y se guarda, para no volver a la anterior al reabrir.
      const localRes = { ...(await buildLocalFallback(date, prefs, data?.constraints)), ...asked };
      await saveCache(localRes).catch(() => undefined);
      setData(localRes);
      if (localRes.training_configured) setConfigured(true);
      if (localRes.training_activities) setProfileActs(localRes.training_activities);
      setOffline(true);
    } finally {
      setBusy(false);
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await syncWithin();
        await sendPendingAccept();
        const cur = await apiJson<GetSuggestionResponse>(`/api/suggestions/workout?date=${date}`);
        void refreshExerciseCatalog();
        if (!active) return;
        if (cur.training_configured) {
          setConfigured(true);
          if (cur.training_activities) {
            setProfileActs(cur.training_activities);
          } else if (!cachedTrainingProfile()) {
            void fetchTrainingProfile().then((tp) => {
              if (active && tp) setProfileActs(tp.activities);
            });
          }
          const plan = cur.today_plan;
          if (plan) {
            setActivity(plan.activity);
            if (plan.minutes > 0) setDuration(plan.minutes);
          }
        }
        if (cur.suggestion) {
          const row = await cachedRow();
          // Se aceptó una rutina armada sin red: el servidor no la conoce y no debe cambiarla por otra.
          const mine = row?.accepted === 1 && !row.id && cur.suggestion.accepted !== 1 ? row : null;
          const based_on = mine
            ? (mine.based_on ?? { readiness: mine.readiness, constraints: mine.constraints })
            : undefined;
          let mineChange: UnsafeItems | undefined;
          if (mine && stateWorsened(based_on, cur)) {
            const { catalog, rawWorkouts } = await loadLocalContext(date);
            if (
              !isSuggestionDone(
                mine.workout,
                rawWorkouts.filter((w) => w.local_date === date),
              )
            )
              mineChange = unsafeItems(mine.workout, cur.readiness, cur.constraints, catalog);
          }
          const assembled: SuggestionApiResponse = {
            id: mine ? undefined : cur.suggestion.id,
            for_date: cur.suggestion.for_date,
            accepted: mine ? 1 : cur.suggestion.accepted,
            source: mine ? mine.source : cur.suggestion.source,
            pool_length_m: cur.pool_length_m,
            has_checkin: cur.has_checkin,
            readiness: cur.readiness,
            constraints: cur.constraints,
            plan_dose: cur.plan_dose ?? null,
            biofeedback_notes: cur.biofeedback_notes ?? cur.constraints.biofeedback_notes ?? [],
            workout: mine ? mine.workout : cur.suggestion.workout,
            duration_min: cur.suggestion.duration_min,
            place: cur.suggestion.place,
            ...(cur.suggestion.combine_requested ? { combine_requested: cur.suggestion.combine_requested } : {}),
            ...(cur.suggestion.requested ? { requested: cur.suggestion.requested } : {}),
            ...(based_on ? { based_on } : {}),
            ...(mineChange ? { state_change: mineChange } : {}),
            ...(!mine && cur.suggestion.state_change ? { state_change: cur.suggestion.state_change } : {}),
            today_plan: cur.today_plan ?? null,
            training_configured: Boolean(cur.training_configured),
            training_activities: cur.training_activities ?? null,
          };
          setData(assembled);
          if (assembled.duration_min) setDuration(assembled.duration_min);
          if (cur.training_configured) keepShownGym(assembled.workout, cur.today_plan);
          setOffline(false);
          await saveCache(assembled);
          setLoading(false);
        } else {
          const plan = cur.training_configured ? cur.today_plan : null;
          await requestSuggestion(
            {
              mode: 'auto',
              ...(plan && plan.minutes > 0 ? { duration_min: plan.minutes } : {}),
            },
            Boolean(cur.training_configured),
          );
        }
      } catch {
        if (!active) return;
        const saved = (await localDb.meta.get(cacheKey(date)))?.value as SuggestionApiResponse | undefined;
        const cached = saved && (await refreshCached(date, saved).catch(() => saved));
        if (!active) return;
        if (cached) {
          setData(cached);
          const minutes = cached.duration_min ?? (cached.training_configured ? cached.today_plan?.minutes : undefined);
          if (minutes) setDuration(minutes);
          if (cached.training_configured) {
            setConfigured(true);
            if (cached.today_plan) setActivity(cached.today_plan.activity);
            keepShownGym(cached.workout, cached.today_plan);
          }
          setOffline(true);
          setLoading(false);
        } else {
          const localRes = await buildLocalFallback(date, {
            mode: 'auto',
            // Con semana configurada mandan los minutos de ese día.
            duration_min: cachedTrainingProfile()?.activities.length ? 0 : 45,
          });
          if (!active) return;
          setData(localRes);
          if (localRes.training_configured) setConfigured(true);
          if (localRes.training_activities) setProfileActs(localRes.training_activities);
          if (localRes.today_plan) {
            setActivity(localRes.today_plan.activity);
            if (localRes.today_plan.minutes > 0) setDuration(localRes.today_plan.minutes);
          }
          setOffline(true);
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [date, version]);

  // Al contestar cómo sigue el dolor se vuelve a pedir la rutina.
  useEffect(() => {
    const onDay = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== date) return;
      setLoading(true);
      setVersion((v) => v + 1);
    };
    window.addEventListener(DAY_CHANGED_EVENT, onDay);
    return () => window.removeEventListener(DAY_CHANGED_EVENT, onDay);
  }, [date]);

  async function acceptAndUse(target: 'nuevo' | 'guiado' = 'nuevo') {
    if (!data) return;
    await persistAccepted(data);
    await localDb.meta.put({
      key: 'workout_draft',
      value: { date, suggestionId: data.id ?? null, workout: data.workout },
    });
    const nextHref =
      target === 'guiado'
        ? date !== today
          ? `/entreno/guiado?date=${date}`
          : '/entreno/guiado'
        : date !== today
          ? `/entreno/nuevo?draft=1&date=${date}`
          : '/entreno/nuevo?draft=1';
    onUseDraft(nextHref);
  }

  const shownWorkout = data?.workout;
  useEffect(() => {
    if (!shownWorkout) return;
    let active = true;
    void localDb
      .table('workout')
      .toArray()
      .then((rows) => {
        const ofDay = rows.filter((w) => w.local_date === date && !w.deleted_at);
        if (active) setLoggedWorkout(isRoutineLogged(shownWorkout, ofDay) ? shownWorkout : null);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [shownWorkout, date]);
  const alreadyDone = shownWorkout != null && loggedWorkout === shownWorkout;

  const guidedStart = useGuidedStart();
  function startGuided() {
    if (data) void guidedStart.start(data.workout, () => void acceptAndUse('guiado'));
  }

  function markAccepted() {
    if (data) void persistAccepted(data);
  }

  function registerHref(w: SuggestedWorkout): string {
    const q = new URLSearchParams();
    if (w.kind === 'sport') {
      q.set('tab', 'otro');
      if (w.sport?.activity) q.set('act', w.sport.activity);
      q.set('dur', String(w.sport?.minutes ?? w.estimated_duration_min));
    } else if (w.kind === 'walk') {
      q.set('tab', 'caminata');
      q.set('dur', String(w.walk?.minutes ?? w.estimated_duration_min));
    } else if (w.kind === 'coach' && w.coach?.activity === 'gimnasio') {
      q.set('tab', 'gym');
    }
    if (date !== today) q.set('date', date);
    const qs = q.toString();
    return qs ? `/entreno/nuevo?${qs}` : '/entreno/nuevo';
  }

  function registerAndGo() {
    markAccepted();
    onUseDraft(data ? registerHref(data.workout) : date !== today ? `/entreno/nuevo?date=${date}` : '/entreno/nuevo');
  }

  async function rejectSuggestion() {
    if (data?.id && !offline) {
      void apiJson(`/api/suggestions/${data.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ accepted: 0 }),
      }).catch(() => undefined);
    }
    setShowAdjust(true);
    setStatusMsg('Ajusta tipo, tiempo o enfoque abajo y actualiza la sugerencia.');
  }

  async function removeAndRegenerate(placeName: 'natacion' | 'gimnasio' | 'casa', item: string, label: string) {
    setBusy(true);
    setRegenMsg(`Quitando ${label} y armando otra sugerencia…`);
    try {
      await removeEquipmentRemote(placeName, item);
    } catch {
      setRegenMsg('');
      setBusy(false);
      setStatusMsg('No se pudo actualizar tu equipo. Revisa tu conexión e intenta de nuevo.');
      return;
    }
    try {
      await requestSuggestion();
    } finally {
      setRegenMsg('');
    }
  }

  /** En casa nombra lo que de verdad falta: sin banco no hay que quitar las mancuernas. */
  function noHaveFor(ex: { exercise_id: string; place?: string | null }) {
    const where = data?.workout.activity;
    if (!configured || (where !== 'gimnasio' && where !== 'casa')) return null;
    const need = where === 'casa' ? NEEDS[ex.exercise_id] : undefined;
    const item = need && need !== 'no_en_casa' ? need : ex.place;
    return item && item !== 'casa' ? noHaveButton(where, item) : null;
  }
  /** Cambió el equipo después de aceptarla. */
  const homeGear = data?.workout.activity === 'casa' ? resolveGear(cachedTrainingProfile()) : null;
  function missingNote(ex: {
    exercise_id: string;
    place?: string | null;
    weight_kg?: number | null;
    exact_weight?: true;
  }) {
    const item = { id: ex.exercise_id, place: ex.place };
    const missing = homeGear && configured ? missingFor(item, homeGear) : [];
    // El peso salió del inventario y esa pesa ya no está.
    const kg = ex.exact_weight ? ex.weight_kg : null;
    const owned = homeGear && weightsFor(item, homeGear);
    if (configured && !missing.length && kg != null && owned && !owned.some((w) => sameKg(w, kg))) {
      const two = heldPieces(ex.exercise_id) === 2;
      const noun = ex.place === 'kettlebell' ? 'kettlebell' : 'mancuerna';
      missing.push(`${two ? `par de ${noun}s` : noun} de ${weightOut(kg, getUnits())} ${weightUnit(getUnits())}`);
    }
    return missing.length ? <span class="readiness-pill warn">Te falta: {missing.join(', ')}</span> : null;
  }
  function noHaveButton(placeName: 'natacion' | 'gimnasio' | 'casa', item: string) {
    const label = (
      (placeName === 'casa' ? NEED_LABEL[item as Need] : undefined) ??
      EQUIP_LABEL[item] ??
      item.replace('_', ' ')
    ).toLowerCase();
    return (
      <button
        type="button"
        class="link"
        disabled={busy}
        onClick={() => void removeAndRegenerate(placeName, item, label)}
      >
        No tengo {label}
      </button>
    );
  }

  const change = data?.state_change;
  const coachPlan = Boolean(data?.today_plan?.coach) && activity === data?.today_plan?.activity;
  const activeActs =
    profileActs ?? (data?.today_plan && data.today_plan.activity !== 'descanso' ? [data.today_plan.activity] : []);
  const showPoolSub =
    data?.workout.kind === 'swim' || (data?.workout.kind === 'coach' && data.workout.coach?.activity === 'natacion');
  const showProfileFocus = configured && activity === 'natacion' && !coachPlan;
  const seenSwimItems = new Set<string>();
  const noPaddles = data?.constraints.codes.includes('sin_paletas') ?? false;
  const showSwimOpts = !configured && (mode === 'swim' || (mode === 'auto' && data?.workout.kind === 'swim'));
  const cardio = data?.workout.cardio_block;
  const showCombine = configured
    ? (activity === 'gimnasio' || activity === 'casa') && !coachPlan
    : mode === 'gym' || (mode === 'auto' && data?.workout.kind === 'gym');
  const showGymOpts = !configured && (mode === 'gym' || (mode === 'auto' && data?.workout.kind === 'gym'));
  const biofeedbackNotes = data?.biofeedback_notes ?? data?.constraints?.biofeedback_notes ?? [];

  return (
    <main class="screen-enter">
      <header class="subbar">
        {fromPlan && (
          <a
            class="back-btn"
            href="/plan"
            aria-label="Volver"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              navigateBack('/plan');
            }}
          >
            <IconBack size={20} />
          </a>
        )}
        <div class="subbar-title">
          <h1>{tabs ? 'Ejercicio' : 'Rutina'}</h1>
          {showPoolSub && (
            <p class="subbar-sub">
              Alberca de {data?.pool_length_m ?? 25} {swimUnit()} · <a href="/perfil/cuerpo">Cambiar</a>
            </p>
          )}
        </div>
        {tabs && (
          <div class="subbar-links">
            <a class="link" href="/progreso/musculatura">
              Musculatura
            </a>
            <a class="link" href="/entreno/historial">
              Historial
            </a>
          </div>
        )}
      </header>
      {tabs}
      {guidedStart.dialog}
      <ContinuarRutina />
      {program && (
        <a class="card week-link" href="/plan">
          <strong>
            {program.done ? '✓ ' : ''}
            {PROGRAMS[program.program].name}
          </strong>
          <span class="muted">
            {program.done ? 'Sesión de hoy hecha →' : `Hoy toca la sesión ${program.progress.next} →`}
          </span>
        </a>
      )}

      {offline && (
        <p class="banner offline">
          <IconWifiOff size={18} />
          <span>Sin conexión: usando cálculo local con los datos guardados en el teléfono.</span>
        </p>
      )}

      {loading && !data ? (
        <div class="skeleton-stack" aria-busy="true">
          <span class="sr">Preparando sugerencia…</span>
          <div class="sk-card sm" />
          <div class="sk-card" />
        </div>
      ) : (
        data && (
          <>
            {date === today && <PainFollowUp date={date} />}
            <section class="card" aria-label="Tu estado de hoy">
              <div class="section-head">
                <h2>Tu estado hoy</h2>
                {!data.has_checkin && (
                  <a class="link" href={`/checkin${suffix}`}>
                    Hacer check-in
                  </a>
                )}
              </div>
              <div class="readiness-pills">
                <span class="readiness-pill">
                  Sueño:{' '}
                  <strong class="num">
                    {data.readiness.sleep_h != null ? formatHours(data.readiness.sleep_h) : '—'}
                  </strong>
                </span>
                {detail && (
                  <span class="readiness-pill">
                    Hooper:{' '}
                    <strong class="num">{data.readiness.hooper != null ? `${data.readiness.hooper}/28` : '—'}</strong>
                  </span>
                )}
                {detail && data.readiness.acwr != null && (
                  <span class="readiness-pill">
                    ACWR: <strong class="num">{data.readiness.acwr}</strong>
                  </span>
                )}
                {data.readiness.pain.map((p) => (
                  <span key={p.region} class="readiness-pill warn">
                    {painLabel(p.region, true)}: <strong class="num">{p.level}/10</strong>
                  </span>
                ))}
              </div>
              {!data.has_checkin && (
                <p class="muted field-hint">
                  Sin check-in de hoy usamos tu historial reciente. Haz el check-in para afinar la carga.
                </p>
              )}
              {data.constraints.labels_es.length > 0 && (
                <div class="constraint-list" aria-label="Restricciones activas">
                  {data.constraints.labels_es.map((lbl) => (
                    <span key={lbl} class="constraint-pill">
                      <IconAlert size={14} />
                      <span>{lbl}</span>
                    </span>
                  ))}
                </div>
              )}
              {data.constraints.health_notes?.map((n) => (
                <p key={n} class="muted field-hint">
                  {n}
                </p>
              ))}
            </section>

            <section class="card sugg-main" aria-label="Sesión sugerida">
              <div class="sugg-header">
                <div class="sugg-title-row">
                  <IconSparkles size={18} class="sugg-ico" />
                  <h2>{data.workout.title}</h2>
                </div>
                <div class="sugg-meta">
                  {data.workout.total_distance_m != null && (
                    <span class="count-pill num">
                      {data.workout.total_distance_m.toLocaleString('es-MX')} {swimUnit()}
                    </span>
                  )}
                  <span class="count-pill num">~{data.workout.estimated_duration_min} min</span>
                  {detail && (
                    <span class="count-pill num">
                      <Jargon term="RPE" /> {data.workout.target_rpe}
                    </span>
                  )}
                  {data.source === 'deterministic' && <span class="muted">Plan seguro</span>}
                </div>
              </div>

              {data.plan_dose && data.workout.kind !== 'rest' && data.workout.kind !== 'coach' && (
                <p class="plan-focus">{data.plan_dose.label}</p>
              )}
              <p class="sugg-rationale">{data.workout.rationale_es}</p>

              {alreadyDone && (
                <div class="banner" role="status">
                  <span>{date === today ? 'Ya la hiciste hoy.' : 'Ya la hiciste ese día.'}</span>
                </div>
              )}

              {change && (
                <div class="banner" role="status">
                  <span>
                    Tu estado cambió después de elegir esta rutina.{' '}
                    {hasUnsafe(change) ? 'Lo marcado hoy no conviene.' : 'Hoy conviene algo más suave.'}
                  </span>
                  <button
                    type="button"
                    class="btn"
                    disabled={busy}
                    onClick={() =>
                      void requestSuggestion({
                        ...(data.requested ?? { mode: 'auto' }),
                        duration_min: data.duration_min ?? duration,
                        ...(data.place ? { place: data.place } : {}),
                        ...(data.combine_requested ? { combine: data.combine_requested } : {}),
                      })
                    }
                  >
                    Actualizar rutina
                  </button>
                </div>
              )}

              {biofeedbackNotes.length > 0 && (
                <div class="constraint-list" aria-label="Ajustes por biofeedback">
                  {biofeedbackNotes.map((bn) => (
                    <span key={bn} class="readiness-pill warn">
                      <span>{bn}</span>
                    </span>
                  ))}
                </div>
              )}

              {data.workout.kind === 'walk' && data.workout.walk && (
                <p class="sugg-walk">
                  <strong class="num">
                    {data.workout.walk.minutes} min · ≈{data.workout.walk.distance_km} km · paso{' '}
                    {PACE_LABEL[data.workout.walk.pace]}
                  </strong>
                </p>
              )}

              {data.workout.kind === 'sport' && data.workout.sport && (
                <p class="sugg-walk">
                  <strong class="num">{data.workout.sport.text}</strong>
                </p>
              )}

              {data.workout.kind === 'coach' && data.workout.coach && (
                <div class="sugg-coach">
                  <p class="sugg-coach-focus">
                    <strong>{data.workout.coach.focus_es}</strong>
                  </p>
                  <a
                    class="btn primary full"
                    href={registerHref(data.workout)}
                    onClick={(e) => {
                      e.preventDefault();
                      registerAndGo();
                    }}
                  >
                    Registrar entreno
                  </a>
                </div>
              )}

              {(data.workout.kind === 'walk' || data.workout.kind === 'sport') && (
                <button type="button" class="btn primary full" disabled={busy} onClick={registerAndGo}>
                  <IconCheck size={17} />
                  <span>{data.workout.kind === 'sport' ? 'Registrar entreno' : 'Registrar caminata'}</span>
                </button>
              )}

              {data.workout.tomorrow_note && <p class="muted sugg-tomorrow">{data.workout.tomorrow_note}</p>}

              {data.workout.kind === 'swim' && data.workout.swim_blocks && (
                <ol class="sugg-block-list">
                  {data.workout.swim_blocks.map((b, i) => (
                    <li key={`${b.block}-${i}`} class="sugg-block">
                      <div class="sugg-block-top">
                        <span class="block-badge">{BLOCK_LABEL[b.block] ?? b.block}</span>
                        <strong class="num">
                          {b.reps}×{b.distance_m} {swimUnit()}
                        </strong>
                        <span>{b.stroke}</span>
                        {change?.swim_blocks.includes(i) && NOT_TODAY}
                      </div>
                      <div class="sugg-block-sub muted">
                        {b.rest_s != null && (
                          <span>
                            Descanso <span class="num">{b.rest_s} s</span>
                          </span>
                        )}
                        {b.send_off_s != null && (
                          <span>
                            {' '}
                            · Salida <span class="num">{b.send_off_s} s</span>
                          </span>
                        )}
                        {b.equipment.length > 0 && (
                          <span> · Equipo: {b.equipment.map((eq) => eq.replace('_', ' ')).join(', ')}</span>
                        )}
                      </div>
                      {configured &&
                        b.equipment
                          .filter((eq) => !seenSwimItems.has(eq))
                          .map((eq) => {
                            seenSwimItems.add(eq);
                            return <span key={eq}>{noHaveButton('natacion', eq)}</span>;
                          })}
                      {b.notes && <p class="sugg-note">{b.notes}</p>}
                    </li>
                  ))}
                </ol>
              )}

              {data.workout.warmup_block && (
                <>
                  <h3 class="sugg-part">
                    Calentamiento · <span class="num">{data.workout.warmup_block.duration_min} min</span>
                  </h3>
                  <ol class="sugg-ex-list" aria-label="Calentamiento">
                    {data.workout.warmup_block.exercises.map((ex) => (
                      <li key={ex.exercise_id} class="sugg-ex-card">
                        <div class="sugg-ex-head">
                          <strong>{ex.name}</strong>
                          <span class="num">{ex.work_s} s</span>
                        </div>
                        {change?.exercise_ids.includes(ex.exercise_id) && NOT_TODAY}
                        <ExerciseImages id={ex.exercise_id} name={ex.name} images={ex.images} />
                        <HowToSteps id={ex.exercise_id} name={ex.name} />
                        {ex.notes && <p class="sugg-note">{ex.notes}</p>}
                      </li>
                    ))}
                  </ol>
                </>
              )}

              {data.workout.kind === 'gym' && (data.workout.warmup_block || data.workout.cardio_block) && (
                <h3 class="sugg-part">Pesas</h3>
              )}
              {data.workout.short_note && <p class="sugg-note">{data.workout.short_note}.</p>}
              {data.workout.kind === 'gym' && data.workout.gym_exercises && (
                <ol class="sugg-ex-list">
                  {data.workout.gym_exercises.map((ex, i) => (
                    <li key={`${ex.exercise_id}-${i}`} class="sugg-ex-card">
                      <div class="sugg-ex-head">
                        <strong>{ex.name}</strong>
                        <span class="num">
                          {doseText(ex)}
                          {ex.weight_kg != null
                            ? ` · ${plannedWeight({ ...ex, weight_kg: ex.weight_kg })} ${weightUnit(getUnits())}`
                            : ''}
                          {ex.rir > 0 && !isTimedExercise({ id: ex.exercise_id, name: ex.name })
                            ? ` · que te sobren ${ex.rir}`
                            : ''}{' '}
                          · {ex.rest_s} s desc.
                        </span>
                      </div>
                      {change?.exercise_ids.includes(ex.exercise_id) && NOT_TODAY}
                      {ex.progression_note && <p class="muted sugg-progression">{progressionText(ex)}</p>}
                      <StartingWeight ex={ex} />
                      {missingNote(ex)}
                      {noHaveFor(ex)}
                      <ExerciseImages id={ex.exercise_id} name={ex.name} images={ex.images} />
                      <HowToSteps id={ex.exercise_id} name={ex.name} collapsible />
                      {ex.notes && <p class="sugg-note">{ex.notes}</p>}
                    </li>
                  ))}
                </ol>
              )}

              {cardio && (
                <>
                  <h3 class="sugg-part">
                    {cardio.impact ? 'Cuerda' : 'Cardio'} · <span class="num">{cardio.duration_min} min</span>
                  </h3>
                  <div class="sugg-ex-card sugg-cardio">
                    <div class="sugg-ex-head">
                      <strong>{cardio.name}</strong>
                      <span class="num">{`${cardio.rounds} × ${cardio.work_s} s / ${cardio.rest_s} s de descanso`}</span>
                    </div>
                    {change?.exercise_ids.includes(cardio.exercise_id) && NOT_TODAY}
                    {cardio.substitution && <p class="sugg-note">{SUBSTITUTION_LABEL[cardio.substitution]}</p>}
                    {cardio.progression_note && <p class="muted sugg-progression">{cardio.progression_note}</p>}
                    {missingNote(cardio)}
                    {noHaveFor(cardio)}
                    <ExerciseImages id={cardio.exercise_id} name={cardio.name} images={cardio.images} />
                    <HowToSteps id={cardio.exercise_id} name={cardio.name} collapsible />
                    {cardio.notes && <p class="sugg-note">{cardio.notes}</p>}
                  </div>
                </>
              )}

              {data.workout.kind === 'rest' && data.workout.rest_activities && (
                <div class="sugg-rest">
                  <ul>
                    {data.workout.rest_activities.map((act) => (
                      <li key={act}>{act}</li>
                    ))}
                  </ul>
                  <div class="item-row">
                    {(!configured || activeActs.includes('natacion')) && (
                      <button
                        type="button"
                        class="btn"
                        disabled={busy}
                        onClick={() => {
                          setMode('swim');
                          setActivity('natacion');
                          setUserPickedMode(true);
                          setFocus('recuperacion');
                          void requestSuggestion({ mode: 'swim', focus: 'recuperacion' });
                        }}
                      >
                        Igual quiero nadar suave
                      </button>
                    )}
                    {(!configured || activeActs.includes('gimnasio') || activeActs.includes('casa')) && (
                      <button
                        type="button"
                        class="btn"
                        disabled={busy}
                        onClick={() => {
                          const m = configured && !activeActs.includes('gimnasio') ? 'casa' : 'gym';
                          setMode('gym');
                          setActivity(m === 'casa' ? 'casa' : 'gimnasio');
                          setUserPickedMode(true);
                          void requestSuggestion({ mode: m });
                        }}
                      >
                        Igual quiero movilidad/ejercicios
                      </button>
                    )}
                    {configured &&
                      activeActs.includes('caminata') &&
                      !activeActs.includes('natacion') &&
                      !activeActs.includes('gimnasio') &&
                      !activeActs.includes('casa') && (
                        <button
                          type="button"
                          class="btn"
                          disabled={busy}
                          onClick={() => {
                            setActivity('caminata');
                            setUserPickedMode(true);
                            void requestSuggestion({ mode: 'walk' });
                          }}
                        >
                          Igual quiero caminar suave
                        </button>
                      )}
                  </div>
                </div>
              )}

              {data.workout.kind !== 'rest' && (
                <div class="sugg-actions">
                  {!alreadyDone && hasGuided(data.workout) && (
                    <button type="button" class="btn primary full" disabled={busy} onClick={startGuided}>
                      <IconPlay size={17} />
                      <span>{data.workout.kind === 'swim' ? 'Modo alberca' : 'Empezar rutina'}</span>
                    </button>
                  )}
                  {!alreadyDone &&
                    data.workout.kind !== 'coach' &&
                    data.workout.kind !== 'walk' &&
                    data.workout.kind !== 'sport' && (
                      <button
                        type="button"
                        class={hasGuided(data.workout) ? 'btn full' : 'btn primary full'}
                        disabled={busy}
                        onClick={() => void acceptAndUse()}
                      >
                        <IconCheck size={17} />
                        <span>Usar este entreno</span>
                      </button>
                    )}
                  {!alreadyDone && data.workout.kind === 'gym' && data.workout.warmup_block && !cardio && (
                    <button
                      type="button"
                      class="btn full"
                      disabled={busy}
                      onClick={() => {
                        const c = lowImpactOnly ? 'sin_impacto' : 'cuerda';
                        setCombinePick(c);
                        if (!configured) setMode('gym');
                        void requestSuggestion({
                          mode: configured && data.workout.activity === 'casa' ? 'casa' : 'gym',
                          combine: c,
                        });
                      }}
                    >
                      {lowImpactOnly ? 'Agregar cardio sin impacto' : 'Agregar cuerda'}
                    </button>
                  )}
                  <div class="item-row">
                    {(data.workout.kind === 'swim' || data.workout.kind === 'gym') && (
                      <button
                        type="button"
                        class="btn"
                        disabled={busy}
                        onClick={() => void requestSuggestion({ exclude_template_id: data.workout.template_id })}
                      >
                        <IconRefresh size={16} />
                        <span>{busy ? 'Buscando…' : 'Otra opción'}</span>
                      </button>
                    )}
                    {!alreadyDone && (
                      <button type="button" class="link" onClick={() => void rejectSuggestion()}>
                        No me convence
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            {regenMsg && (
              <p class="muted field-hint" role="status">
                {regenMsg}
              </p>
            )}
            {statusMsg && (
              <p class="muted field-hint" role="status">
                {statusMsg}
              </p>
            )}

            <section class="card" aria-label="Ajustar sugerencia">
              <details open={showAdjust} onToggle={(e) => setShowAdjust((e.target as HTMLDetailsElement).open)}>
                <summary>{configured ? 'Ajustar tipo o duración' : 'Ajustar tipo, duración o equipo'}</summary>
                <div class="sugg-controls">
                  <p class="sublabel">Tipo de entreno</p>
                  <div class="chips" role="radiogroup" aria-label="Tipo de entreno">
                    {configured
                      ? availableModes(activeActs).map((a) => (
                          <label key={a} class={activity === a ? 'chip on' : 'chip'}>
                            <input
                              type="radio"
                              class="sr"
                              name="sugg-mode"
                              checked={activity === a}
                              onChange={() => {
                                setActivity(a);
                                setUserPickedMode(true);
                              }}
                            />
                            {ACTIVITY_LABEL[a]}
                          </label>
                        ))
                      : MODES.map(([m, label]) => (
                          <label key={m} class={mode === m ? 'chip on' : 'chip'}>
                            <input
                              type="radio"
                              class="sr"
                              name="sugg-mode"
                              checked={mode === m}
                              onChange={() => setMode(m)}
                            />
                            {label}
                          </label>
                        ))}
                  </div>

                  <p class="sublabel">Duración</p>
                  <div class="chips" role="radiogroup" aria-label="Duración">
                    {(configured ? PROFILE_DURATIONS : DURATIONS).map((d) => (
                      <label key={d} class={duration === d ? 'chip on' : 'chip'}>
                        <input
                          type="radio"
                          class="sr"
                          name="sugg-dur"
                          checked={duration === d}
                          onChange={() => setDuration(d)}
                        />
                        {d} min
                      </label>
                    ))}
                  </div>

                  {showCombine && (
                    <>
                      <p class="sublabel">Combinar con</p>
                      <div class="chips" role="radiogroup" aria-label="Combinar con">
                        {(['ninguno', ...COMBINE_OPTIONS] as const).map((c) => {
                          const on = (combineValue ?? 'ninguno') === c;
                          return (
                            <label key={c} class={on ? 'chip on' : 'chip'}>
                              <input
                                type="radio"
                                class="sr"
                                name="sugg-combine"
                                checked={on}
                                disabled={duration < COMBINE_MIN_MINUTES}
                                onChange={() => setCombinePick(c)}
                              />
                              {c === 'ninguno' ? 'Nada' : COMBINE_LABEL[c]}
                            </label>
                          );
                        })}
                      </div>
                      {duration < COMBINE_MIN_MINUTES && <p class="muted field-hint">Desde 30 min.</p>}
                    </>
                  )}

                  {(showSwimOpts || showProfileFocus) && (
                    <>
                      <p class="sublabel">Enfoque en alberca</p>
                      <div class="chips" role="radiogroup" aria-label="Enfoque">
                        {FOCUSES.map(([fVal, label]) => (
                          <label key={fVal} class={focus === fVal ? 'chip on' : 'chip'}>
                            <input
                              type="radio"
                              class="sr"
                              name="sugg-focus"
                              checked={focus === fVal}
                              onChange={() => setFocus(fVal)}
                            />
                            {label}
                          </label>
                        ))}
                      </div>

                      {!configured && <p class="sublabel">Equipo disponible</p>}
                      {!configured && (
                        <div class="choices">
                          {SWIM_EQUIPMENT.map(([eq, label]) => {
                            const blocked = eq === 'paletas' && noPaddles;
                            return (
                              <label key={eq} class={blocked ? 'muted' : ''}>
                                <input
                                  type="checkbox"
                                  disabled={blocked}
                                  checked={!blocked && equipment.includes(eq)}
                                  onChange={(e) => {
                                    const on = (e.target as HTMLInputElement).checked;
                                    setEquipment(on ? [...equipment, eq] : equipment.filter((x) => x !== eq));
                                  }}
                                />
                                {label}
                                {blocked ? ' (bloqueadas)' : ''}
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}

                  {showGymOpts && (
                    <>
                      <p class="sublabel">Lugar / equipo</p>
                      <div class="chips" role="radiogroup" aria-label="Lugar o equipo">
                        {GYM_PLACES.map(([pVal, label]) => (
                          <label key={pVal} class={place === pVal ? 'chip on' : 'chip'}>
                            <input
                              type="radio"
                              class="sr"
                              name="sugg-place"
                              checked={place === pVal}
                              onChange={() => setPlace(pVal)}
                            />
                            {label}
                          </label>
                        ))}
                      </div>
                    </>
                  )}

                  <label for="sugg-note">Nota rápida (opcional)</label>
                  <input
                    id="sugg-note"
                    type="text"
                    maxLength={200}
                    value={note}
                    placeholder="Ej. enfocarme en patada, tengo prisa…"
                    onInput={(e) => setNote((e.target as HTMLInputElement).value)}
                  />

                  <button
                    type="button"
                    class="btn primary full"
                    disabled={busy}
                    onClick={() => {
                      if (configured) setUserPickedMode(true);
                      void requestSuggestion(configured ? modePrefs(activity) : {});
                    }}
                  >
                    {busy ? 'Generando…' : 'Actualizar sugerencia'}
                  </button>
                </div>
              </details>
            </section>
          </>
        )
      )}
    </main>
  );
}
