import { useEffect, useRef, useState } from 'preact/hooks';
import { mToSwim, swimUnit } from '../units';
import { Jargon } from '../components/Jargon';
import { consentPostponed, needsConsent } from '../consent-gate';
import { takeCheckinResult } from '../checkin-result';
import { takeCelebration, celebrationText } from '../celebrate';
import { GoalsCard } from '../components/GoalsCard';
import { HabitsCard } from '../components/HabitsCard';
import { InstallIosCard } from '../components/InstallIosCard';
import { WeekGoalsCard } from '../components/WeekGoalsCard';
import { SyncStatus } from '../components/SyncStatus';
import { DAY_CHANGED_EVENT } from '../components/QuickLog';
import { DATA_PULLED_EVENT } from '../sync-status';
import { hasCheckinData } from '../../shared/pain';
import { PainFollowUp } from '../components/PainFollowUp';
import { useLocation } from 'preact-iso';
import { apiJson } from '../api';
import { cachedTrainingProfile, fetchFreshTrainingProfile, fetchTrainingProfile } from '../training-profile';
import { dayEntryOf, trainingForDate, type DayTraining } from '../../shared/plan';
import { PROGRAMS } from '../../shared/programs';
import { localDayTraining } from '../db/programs';
import { type TrainingProfile } from '../../shared/training-profile';
import { localDb, remove, restore, getRejected, clearRejected, type RejectedEntry } from '../db/local';
import { useActionToast } from '../components/ActionToast';
import { canRetry, describeRejected, rejectedReasons, requeueRejected, type RejectedLine } from '../db/rejected-detail';
import { weekReviewDue } from '../week-review-seen';
import { HcAlert } from '../components/HcAlert';
import { syncNow } from '../db/sync';
import { TimeoutError, syncWithin, withTimeout } from '../db/sync-wait';
import { isDetailMode } from '../detail-mode';
import type { MascotMood } from '../components/Mascot';
import { Diorama } from '../components/Diorama';
import { DayBand } from '../components/DayBand';
import { NutritionCard } from '../components/NutritionCard';
import { MedsTodayCard } from '../components/MedsTodayCard';
import { usePendingMeds } from '../use-pending-meds';
import { VitalsStrip } from '../components/VitalsStrip';
import { ContinuarRutina } from '../components/RutinaPendiente';
import { TrainingCard } from '../components/TrainingCard';
import { loadLocalContext } from '../local-context';
import { chooseAutoKind } from '../../shared/readiness';
import { workoutName } from '../../shared/exercise-library';
import { WorkoutSets } from '../components/WorkoutSets';
import { useWorkoutActions } from '../use-workout-actions';
import { MismoEntreno, useWatchQuestions } from '../components/MismoEntreno';
import { RestCard } from '../components/RestCard';
import { FindingCard } from '../components/FindingCard';
import { Vestidor } from '../components/Vestidor';
import { refreshTali, useTali } from '../tali';
import { useEnergy } from '../use-energy';
import { sceneProps } from '../../shared/scene';
import { localStreak } from '../streak';
import { updateWidget } from '../widget';
import { widgetPayload } from '../../shared/widget';
import { StreakBadge, WeekStreakBadge } from '../components/StreakBadge';
import { loadTrainingWeek, type TrainingWeek } from '../db/training-week';
import { rememberWeekPlans, weekHasActivity } from '../db/week-plan';
import { isGentleMode } from '../gentle-mode';
import { SleepSoundLine } from '../components/SleepSoundLine';
import { NightInviteCard } from '../components/NightInviteCard';
import { MoodSupportCard } from '../components/MoodSupportCard';
import { ReCribado } from '../components/ReCribado';
import { addWater, WATER_EVENT, type WaterAdded } from '../water';
import { NextStepCard, pickNextStep } from '../components/NextStepCard';
import { MoodPicker, MOOD_SAVED_EVENT } from '../components/MoodPicker';
import { MovementGoalCard } from '../components/MovementGoalCard';
import { isMovementProfile, movementDefaults, type MovementProfile } from '../../shared/movement-profile';
import { getMovementProfile } from '../db/preferences';
import { IconAlert, IconChevronLeft, IconChevronRight, IconUser, IconWifiOff } from '../components/Icons';
import { addDays, formatShortDateEs } from '../../shared/dates';
import { getUserTz, queryDate, todayLocal } from '../today';
import { localDay, type Day } from '../day-local';
import { loadNightSummary } from '../sleep-night';
import { dayRange, isWide, kcalLabel, toRange } from '../../shared/kcal-range';
import { SLOT_LABEL, type Slot } from '../slots';
import { ACTIVITY_LABEL, ZONE_LABELS, deviceMetricItems, parseZones } from '../../shared/workout-metrics';

const KIND: Record<string, string> = { swim: 'Natación', gym: 'Ejercicios', other: 'Entreno' };
const PLAN_LABEL: Record<string, string> = {
  natacion: 'natación',
  gimnasio: 'gimnasio',
  casa: 'en casa',
  caminata: 'caminata',
  carrera: 'correr',
  bici: 'bici',
  futbol: 'fútbol',
};
const PLAN_WORKOUT: Record<string, string> = {
  natacion: 'natacion',
  gimnasio: 'fuerza',
  casa: 'casa',
  caminata: 'caminata',
  carrera: 'carrera',
  bici: 'bici',
  futbol: 'futbol',
};
/** A partir de esta hora y con al menos esta proteína por cubrir, Hoy ofrece cerrar el día. */
const CLOSE_DAY_FROM_HOUR = 17;
const CLOSE_DAY_IF_TRAINING_HOUR = 20;
const SLOW_LOAD_MS = 2500;
const DAY_TIMEOUT_MS = 12_000;
const CLOSE_DAY_MIN_PROTEIN_G = 20;

/** Perfil de movimiento de la base local: respaldo cuando la caché síncrona está vacía. */
async function storedMovementProfile(): Promise<MovementProfile | null> {
  const row = await localDb
    .table('profile')
    .get('profile')
    .catch(() => null);
  return isMovementProfile(row?.movement_profile) ? row.movement_profile : null;
}

export function Hoy() {
  const { route, query } = useLocation();
  const [today, setToday] = useState(() => todayLocal());
  const [date, setDate] = useState(() => queryDate() ?? today);
  const dateRef = useRef(date);
  dateRef.current = date;
  const [navDir, setNavDir] = useState<-1 | 0 | 1>(0);
  const [day, setDayData] = useState<Day | null>(null);
  /** De qué fecha son los datos en pantalla: al cambiar de día no se muestran los del anterior con el título nuevo. */
  const [dayFor, setDayFor] = useState<string | null>(null);
  const setDay = (d: Day | ((cur: Day | null) => Day | null), forDate?: string) => {
    setDayData(d);
    if (forDate) setDayFor(forDate);
  };
  const [tp, setTp] = useState<TrainingProfile | null>(() => cachedTrainingProfile());
  const [storedMp, setStoredMp] = useState<MovementProfile | null>(null);
  /** Por qué se muestra lo guardado: sin señal, o el servidor falló o no contestó a tiempo. */
  const [stale, setStale] = useState<null | 'red' | 'servidor'>(null);
  const [rejected, setRejected] = useState<RejectedEntry[]>([]);
  const [rejectedLines, setRejectedLines] = useState<RejectedLine[]>([]);
  // Qué significó el check-in que acaba de hacer (se muestra una sola vez).
  const [checkinMsg, setCheckinMsg] = useState<string | null>(() => takeCheckinResult());
  const [celebration, setCelebration] = useState(() => takeCelebration());
  const toast = useActionToast();
  const own = useWorkoutActions(toast.show);
  const sameAs = useWatchQuestions(day, date);
  const [dressing, setDressing] = useState(false);
  /** La primera carga terminó (con o sin red): lo secundario se pide después. */
  const [settled, setSettled] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [noConsent, setNoConsent] = useState(false);
  const loadSeq = useRef(0);
  const loadingRef = useRef(false);

  async function load(targetDate = date) {
    const seq = ++loadSeq.current;
    loadingRef.current = true;
    // Stale-while-revalidate: pinta inmediatamente lo guardado en Dexie si existe.
    const [initial, mpBefore] = await Promise.all([localDay(targetDate).catch(() => null), storedMovementProfile()]);
    if (loadSeq.current !== seq) return;
    setStoredMp(mpBefore);
    if (initial?.hasData) setDay(initial.day, targetDate);
    // Un día vacío espera un poco al servidor; si no contesta, se muestra igual en vez de dejar la pantalla cargando.
    const slow =
      initial && !initial.hasData
        ? setTimeout(() => {
            if (loadSeq.current === seq) setDay(initial.day, targetDate);
          }, SLOW_LOAD_MS)
        : undefined;

    try {
      await syncWithin();
      if (loadSeq.current !== seq) return;
      // La sincronización pudo traer otro perfil: se relee junto con el día.
      const [d, mpAfter] = await Promise.all([
        withTimeout(apiJson<Day>(`/api/day/${targetDate}`), DAY_TIMEOUT_MS),
        storedMovementProfile(),
      ]);
      if (loadSeq.current !== seq) return;
      setStoredMp(mpAfter);
      if (!d?.consumed) throw new Error('day_invalido');
      await localDb.meta.put({ key: `day:${targetDate}`, value: d });
      // Las fases y la puntuación viven solo en la base local (el resumen del servidor no las trae).
      const sleepNight = await loadNightSummary(targetDate).catch(() => null);
      if (loadSeq.current !== seq) return;
      // Con envíos pendientes el servidor aún no tiene lo recién guardado: manda lo del teléfono, con las metas nuevas.
      const pending = await localDb.outbox.count();
      const own = pending > 0 ? await localDay(targetDate).catch(() => null) : null;
      if (loadSeq.current !== seq) return;
      setDay(own?.day ?? { ...d, sleep_night: sleepNight }, targetDate);
      setStale(null);
    } catch (err) {
      if (loadSeq.current !== seq) return;
      const fallback = await localDay(targetDate).catch(() => initial);
      if (loadSeq.current !== seq) return;
      if (fallback) setDay(fallback.day, targetDate);
      const status = (err as { status?: unknown } | null)?.status;
      setStale(
        typeof status === 'number' ||
          err instanceof TimeoutError ||
          (err instanceof Error && err.message === 'day_invalido')
          ? 'servidor'
          : 'red',
      );
    } finally {
      clearTimeout(slow);
      if (loadSeq.current === seq) loadingRef.current = false;
    }
    const rej = await getRejected();
    const lines = await describeRejected(rej);
    if (loadSeq.current !== seq) return;
    setRejected(rej);
    setRejectedLines(lines);
    setSettled(true);
  }
  useEffect(() => {
    void load(date);
    return () => {
      loadSeq.current += 1;
    };
  }, [date]);
  const [streak, setStreak] = useState(0);
  // Se recalcula cuando cambia lo que se muestra del día (una comida nueva puede sumar un día).
  const mealCount = day?.meals?.length ?? 0;
  useEffect(() => {
    void localStreak(todayLocal())
      .then(setStreak)
      .catch(() => setStreak(0));
  }, [mealCount]);
  const [trainingWeek, setTrainingWeek] = useState<TrainingWeek | null>(null);
  useEffect(() => {
    void loadTrainingWeek(todayLocal())
      .then(setTrainingWeek)
      .catch(() => undefined);
  }, [day, tp]);
  useEffect(() => {
    void rememberWeekPlans(todayLocal());
  }, [tp]);
  const [weekActive, setWeekActive] = useState(false);
  useEffect(() => {
    void weekHasActivity(todayLocal())
      .then(setWeekActive)
      .catch(() => undefined);
  }, [day]);
  const tali = useTali();
  useEffect(() => {
    if (settled) void refreshTali();
  }, [settled]);
  const energy = useEnergy(date, day);
  const medsPending = usePendingMeds(date);
  useEffect(() => {
    let off = false;
    void fetchFreshTrainingProfile()
      .then((p) => {
        if (off) return;
        if (p?.onboarding_state === 'pending') route?.('/bienvenida', true);
        else if (p) {
          setTp(p);
          void needsConsent().then((need) => {
            if (off || !need) return;
            if (consentPostponed()) setNoConsent(true);
            else route?.('/consentimiento', true);
          });
        } else
          void fetchTrainingProfile()
            .then((c) => {
              if (!off && c) setTp(c);
            })
            .catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, []);
  useEffect(() => {
    const onWater = (e: Event) => {
      const w = (e as CustomEvent<WaterAdded>).detail;
      if (w.local_date !== date) return;
      setDay(
        (d) =>
          d && {
            ...d,
            water_ml: d.water_ml + w.ml,
            water_logs: [...(d.water_logs ?? []), { id: w.id, ml: w.ml, logged_at: w.logged_at }],
          },
      );
    };
    window.addEventListener(WATER_EVENT, onWater);
    const onDay = (e: Event) => {
      if ((e as CustomEvent<string>).detail === date) void load(date);
    };
    window.addEventListener(DAY_CHANGED_EVENT, onDay);
    // Lo que baja de otro teléfono o del reloj. Si la carga está en curso, ella misma lo leerá.
    const onPulled = () => {
      if (!loadingRef.current) void load(date);
    };
    window.addEventListener(DATA_PULLED_EVENT, onPulled);
    // Los brotes del diorama aparecen al guardar el ánimo, sin recargar el día.
    const onMood = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== date) return;
      void localDb
        .table('wellness')
        .get(date)
        .then((row) => {
          if (!row) return;
          setDay((d) =>
            d && d.date === date
              ? { ...d, wellness: { hooper: null, sleep_h: null, ...d.wellness, mood: row.mood ?? null } }
              : d,
          );
        })
        .catch(() => undefined);
    };
    window.addEventListener(MOOD_SAVED_EVENT, onMood);
    return () => {
      window.removeEventListener(MOOD_SAVED_EVENT, onMood);
      window.removeEventListener(WATER_EVENT, onWater);
      window.removeEventListener(DAY_CHANGED_EVENT, onDay);
      window.removeEventListener(DATA_PULLED_EVENT, onPulled);
    };
  }, [date]);

  /** La fecha vive en la URL: la barra de abajo la lee de ahí para saber en qué día registrar. */
  function goDate(next: string) {
    setDate(next);
    dateRef.current = next;
    const url = next === todayLocal() ? '/' : `/?date=${next}`;
    if (route) route(url, true);
    else history.replaceState(history.state, '', url);
  }

  function stepDate(delta: -1 | 1) {
    setNavDir(delta);
    goDate(addDays(dateRef.current, delta));
  }

  // Tocar la pestaña Hoy o abrir un enlace con otra fecha cambia la URL sin volver a montar la pantalla.
  const urlDate = query?.date;
  const firstUrl = useRef(true);
  useEffect(() => {
    if (firstUrl.current) {
      firstUrl.current = false;
      return;
    }
    const next = queryDate() ?? todayLocal();
    if (next !== dateRef.current) {
      setNavDir(0);
      setDate(next);
    }
  }, [urlDate]);

  // Pasó la medianoche con la app abierta: quien veía hoy pasa al día nuevo; quien consulta otro día se queda ahí.
  useEffect(() => {
    const check = () => {
      const now = todayLocal();
      if (now === today) return;
      setToday(now);
      if (dateRef.current === today) goDate(now);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, 60_000);
    check();
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [today]);

  async function retryRejected() {
    setRetrying(true);
    try {
      await requeueRejected();
      await load(date);
    } finally {
      setRetrying(false);
    }
  }

  async function addGlass() {
    try {
      await addWater(date);
    } catch {
      toast.show('No se pudo guardar el agua. Inténtalo de nuevo.');
      return;
    }
    void syncNow().catch(() => undefined);
  }

  async function undoWater(id: string) {
    await remove('water_log', id);
    // load() ya sincroniza antes de pedir el día.
    await load(date);
  }

  /** Quita sin preguntar y ofrece deshacer: el servidor solo marca la fila, sus alimentos o series siguen ahí. */
  async function removeMeal(id: string, label: string) {
    await remove('meal', id);
    toast.show(
      `Se quitó: ${label}`,
      () =>
        void (async () => {
          if (await restore('meal', id).catch(() => false))
            window.dispatchEvent(new CustomEvent(DAY_CHANGED_EVENT, { detail: date }));
          else toast.show('No se pudo deshacer. Vuelve a registrarlo.');
        })(),
    );
    // load() ya sincroniza antes de pedir el día.
    await load(date);
  }

  const suffix = date !== today ? `?date=${date}` : '';
  const heading = date === today ? 'Hoy' : date === addDays(today, -1) ? 'Ayer' : formatShortDateEs(date);

  const [training, setTraining] = useState<{ date: string; value: DayTraining | null } | null>(null);
  useEffect(() => {
    let off = false;
    void localDayTraining(date)
      .then((t) => {
        if (!off) setTraining({ date, value: t });
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [date, day, tp]);
  /** El estado de hoy pide descanso. Se mira el check-in y no la sugerencia guardada, que pudo hacerse antes. */
  const [restDate, setRestDate] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    if (date === todayLocal()) {
      void loadLocalContext(date)
        .then((c) => {
          if (!off) setRestDate(chooseAutoKind(c.readiness, c.constraints, date) === 'rest' ? date : null);
        })
        .catch(() => undefined);
    }
    return () => {
      off = true;
    };
  }, [date, day]);
  // Mientras se lee el plan guardado se muestra la semana del perfil.
  const todayTraining = training?.date === date ? training.value : trainingForDate(null, tp, date, []);
  const plan = dayEntryOf(todayTraining);
  const program = todayTraining?.kind === 'program' ? todayTraining : null;
  // Sin perfil guardado ni entrenamiento cargado no se infiere nada: ni tarjeta ni cambio de mascota.
  const mp = getMovementProfile() ?? storedMp;
  const goal = mp || tp ? movementDefaults(mp, tp?.activities ?? []).goal : null;
  // La empatía va primero: con menos de 6 h de sueño no se celebra ni se empuja.
  const mood: MascotMood =
    day?.wellness?.sleep_h != null && day.wellness.sleep_h < 6
      ? 'sleepy'
      : day?.workouts?.some((w) => w.kind === 'gym')
        ? 'strong'
        : day?.remaining && day.remaining.protein_g <= 0
          ? 'happy'
          : day?.targets && day.targets.water_ml > 0 && day.water_ml >= day.targets.water_ml
            ? 'hydrated'
            : plan?.activity === 'descanso'
              ? 'rest'
              : goal?.kind === 'steps'
                ? 'happy'
                : 'swim';
  const mascotLevel = tali.state?.level ?? 1;
  const gearKey = tali.worn.join(',');
  useEffect(() => {
    // El widget solo recibe hoy, no un día pasado ni el anterior a medio cargar.
    if (!day || day.date !== date || date !== todayLocal() || !tali.loaded) return;
    void updateWidget(
      widgetPayload({
        date,
        tz: getUserTz(),
        kcalRemaining: day.remaining?.kcal ?? null,
        proteinRemainingG: day.remaining?.protein_g ?? null,
        waterMl: day.water_ml,
        waterTargetMl: day.targets?.water_ml ?? null,
        streak,
        mascotLevel,
        energyScore: energy?.score ?? null,
        energyLevel: energy?.level ?? null,
        kcalTarget: day.targets?.kcal ?? null,
        proteinTargetG: day.targets?.protein_g ?? null,
        mood,
        gear: tali.worn,
        gentle: isGentleMode(),
      }),
    );
  }, [day, streak, mascotLevel, energy, date, mood, tali.loaded, gearKey]);

  if (!day) {
    return (
      <main aria-busy="true">
        <span class="sr">Cargando el día…</span>
        <div class="skeleton-stack" aria-hidden="true">
          <div class="sk-card sm" />
          <div class="sk-card" />
          <div class="sk-card" />
        </div>
      </main>
    );
  }
  const t = day.targets;
  const planDone = program
    ? program.done
    : !!plan && plan.activity !== 'descanso' && !!day.workouts?.some((w) => w.activity === PLAN_WORKOUT[plan.activity]);
  const planWhat = program
    ? `${PROGRAMS[program.program].name}${program.done ? '' : ` · sesión ${program.progress.next}`}`
    : plan
      ? plan.activity === 'descanso'
        ? 'descanso'
        : `${PLAN_LABEL[plan.activity]}${plan.coach ? ' · con entrenador' : ''} · ${plan.minutes} min`
      : '';
  const planText = planWhat && `${heading}: ${planWhat}`;
  // Para no insistir con lo ya hecho vale también pesas en casa por gimnasio, o un entreno viejo sin actividad.
  const planCovered =
    planDone ||
    (!program &&
      !!day.workouts?.some((w) =>
        plan?.activity === 'gimnasio' || plan?.activity === 'casa'
          ? w.kind === 'gym'
          : plan?.activity === 'natacion' && w.kind === 'swim',
      ));
  const pending = date === today && !!plan && plan.activity !== 'descanso' && !planCovered;
  const restAdvised = pending && !program && restDate === date;
  const planned = pending && !restAdvised ? { text: planWhat, href: program ? '/plan' : '/entreno/sugerido' } : null;
  const detail = isDetailMode();
  // Respaldo para días sin los campos nuevos (sin red o caché viejo): minutos activos desde los entrenos del día.
  /** Lo que pide su semana, contado igual que en Progreso. */
  const ownWeek = date === today && goal?.kind === 'sessions_week' ? trainingWeek?.streak : null;
  const activeMin =
    day.active_min ?? Math.round((day.workouts ?? []).reduce((s, w) => s + (Number(w.duration_min) || 0), 0));
  const hasMeals = !!day.meals?.length;
  // Rango solo si todas las comidas traen su error y es ancho; si no, los textos de siempre.
  const dayKcalRange = dayRange(day.meals ?? []);
  const kcalRange = dayKcalRange && isWide(dayKcalRange) ? dayKcalRange : null;
  const proteinLeft =
    !isGentleMode() && day.remaining && day.remaining.protein_g >= CLOSE_DAY_MIN_PROTEIN_G
      ? Math.round(day.remaining.protein_g)
      : null;
  const nextStep = pickNextStep({
    pending: date === today ? { proteinG: proteinLeft, meds: medsPending } : null,
    hasTargets: !!t || day.reason !== 'perfil_incompleto',
    hasWellness: hasCheckinData(day.wellness),
    mealCount: day.meals?.length ?? 0,
    workoutCount: day.workouts?.length ?? 0,
    hasPlan: !!plan && !restAdvised,
    planned,
    suggestion: restAdvised
      ? { title: 'Hoy conviene descansar', summary: 'por cómo amaneciste' }
      : (day.workout_suggestion ?? null),
    suffix,
    // Mucha gente entrena por la tarde: con el entreno pendiente, cerrar el día espera un poco más.
    closeProteinG:
      !isGentleMode() &&
      date === today &&
      new Date().getHours() >= (planned ? CLOSE_DAY_IF_TRAINING_HOUR : CLOSE_DAY_FROM_HOUR)
        ? proteinLeft
        : null,
  });
  // Tali invita a lo mismo que pide la tarjeta de siguiente paso.
  const mascotMsg =
    mood === 'sleepy'
      ? 'Dormiste poco. Hoy con calma, está bien.'
      : mood === 'strong'
        ? '¡Buen entreno de fuerza!'
        : mood === 'hydrated'
          ? '¡Agua al día!'
          : mood === 'happy' && day.remaining && day.remaining.protein_g <= 0
            ? '¡Meta de proteína lista! Gran día.'
            : mood === 'rest'
              ? 'Hoy toca descansar. También es parte de entrenar.'
              : !hasMeals && nextStep.kind === 'perfil'
                ? 'Completa tu perfil y calculo tus metas.'
                : !hasMeals && nextStep.kind === 'checkin'
                  ? 'Empecemos por cómo amaneciste.'
                  : !hasMeals
                    ? '¡Buen día! Empecemos con tu primera comida.'
                    : `${(day.meals?.length ?? 0) === 1 ? 'Llevas 1 comida registrada' : `Llevas ${day.meals?.length ?? 0} comidas registradas`}${isGentleMode() ? '. Gracias por cuidarte.' : `, con ${Math.round(day.consumed.protein_g)} g de proteína.`}`;
  const items = sceneProps(day);
  const registered = [items.food && 'comida', items.workout && 'entreno', items.recovery && 'cómo te sientes']
    .filter(Boolean)
    .join(', ');
  const stageClass =
    navDir === -1 ? 'day-stage dir-prev' : navDir === 1 ? 'day-stage dir-next' : 'day-stage screen-enter';

  return (
    <main>
      <header class="top">
        <div class="date-nav">
          <button type="button" class="icon-btn" aria-label="Día anterior" onClick={() => stepDate(-1)}>
            <IconChevronLeft size={20} />
          </button>
          <h1>{heading}</h1>
          <button
            type="button"
            class="icon-btn"
            aria-label="Día siguiente"
            disabled={date >= today}
            onClick={() => stepDate(1)}
          >
            <IconChevronRight size={20} />
          </button>
        </div>
        <a class="profile-pill" href="/perfil">
          <IconUser size={16} />
          <span>Perfil</span>
        </a>
      </header>

      {dayFor !== date ? (
        <div class="skeleton-stack" aria-busy="true">
          <span class="sr">Cargando el día…</span>
          <div class="sk-card sm" aria-hidden="true" />
          <div class="sk-card" aria-hidden="true" />
          <div class="sk-card" aria-hidden="true" />
        </div>
      ) : (
        <div key={date} class={stageClass}>
          <SyncStatus />
          {celebration && (
            <p class="banner celebrate" role="status">
              <span>{celebrationText(celebration, isGentleMode())}</span>
              <button type="button" class="btn" onClick={() => setCelebration(null)}>
                Ok
              </button>
            </p>
          )}
          {stale && (
            <p class="banner offline">
              {stale === 'red' ? <IconWifiOff size={18} /> : <IconAlert size={18} />}
              <span>
                {stale === 'red'
                  ? 'Sin conexión. Mostrando lo guardado en el teléfono; se sincroniza al volver la señal.'
                  : 'No pudimos actualizar tu día. Mostrando lo guardado en el teléfono; lo que registres no se pierde.'}
              </span>
            </p>
          )}
          {rejected.length > 0 && (
            <div class="banner banner-alert" role="alert">
              <div class="banner-lead">
                <span class="banner-icon">
                  <IconAlert size={18} />
                </span>
                <p>
                  {rejected.length === 1
                    ? '1 registro no se pudo guardar'
                    : `${rejected.length} registros no se pudieron guardar`}{' '}
                  en tu cuenta: {rejectedReasons(rejected)}.
                  {rejectedLines.some((l) => l.href) ? ' Toca el registro para corregirlo.' : ''}
                </p>
              </div>
              <ul class="rejected-list">
                {rejectedLines.map((l) => (
                  <li key={`${l.text}${l.href ?? ''}`}>{l.href ? <a href={l.href}>{l.text}</a> : l.text}</li>
                ))}
              </ul>
              {rejected.some(canRetry) && (
                <button type="button" class="btn primary" disabled={retrying} onClick={() => void retryRejected()}>
                  {retrying ? 'Enviando…' : 'Volver a enviar'}
                </button>
              )}
              <button
                type="button"
                class="btn"
                onClick={async () => {
                  await clearRejected();
                  setRejected([]);
                }}
              >
                Entendido
              </button>
            </div>
          )}
          {noConsent && (
            <p class="banner" role="note">
              <span>
                Sin tu permiso, el sueño, el ánimo, el ciclo, el peso y las funciones con IA están en pausa.{' '}
                <a href="/consentimiento">Dar permiso</a>
              </span>
            </p>
          )}
          <HcAlert />
          <div class="scene">
            <Diorama
              isToday={date === today}
              items={items}
              mood={mood}
              waterMl={day.water_ml}
              onMascot={() => setDressing(true)}
            />
            <DayBand
              energy={energy}
              proteinG={day.consumed.protein_g}
              proteinTargetG={t?.protein_g ?? null}
              kcal={day.consumed.kcal}
              kcalTarget={t?.kcal ?? null}
              kcalRange={kcalRange}
            />
            <p class="sr">{registered ? `Ya registraste: ${registered}.` : 'Aún no hay registros este día.'}</p>
          </div>
          <div class="tali-says">
            <p class="mascot-bubble">{mascotMsg}</p>
            <StreakBadge streak={streak} />
            <WeekStreakBadge weeks={trainingWeek?.streak?.weeks ?? 0} />
          </div>

          {checkinMsg && (
            <p class="banner" role="status">
              <span>{checkinMsg}</span>
              <button type="button" class="btn" onClick={() => setCheckinMsg(null)}>
                Entendido
              </button>
            </p>
          )}
          {date === today && <ContinuarRutina />}
          {date === today && <SleepSoundLine />}
          <NightInviteCard date={date} />
          <NextStepCard step={nextStep} fuelingTip={day.fueling_tip} date={date} />
          <VitalsStrip date={date} night={day.sleep_night} wellness={day.wellness} />
          {date === today && <PainFollowUp date={date} />}
          {/* El check-in ya pregunta el ánimo: mientras sea el siguiente paso, no se pregunta dos veces. */}
          {nextStep.kind !== 'checkin' && (
            <MoodPicker date={date} compact={date === today && day.wellness?.mood == null} />
          )}
          <MoodSupportCard />
          <ReCribado onlyWhenDue />

          {date === today && (day.avg7.kcal > 0 || weekActive) && weekReviewDue(today) && (
            <a class="card week-link" href="/revision">
              <strong>Tu resumen semanal está listo</strong>
              <span class="muted">Mira tu semana y elige tus metas →</span>
            </a>
          )}
          {date === today && <GoalsCard compact version={day} />}
          {date === today && <WeekGoalsCard today={today} version={day} />}
          <HabitsCard date={date} steps={day.steps} />

          <NutritionCard
            day={day}
            kcalRange={kcalRange}
            detail={detail}
            date={date !== today ? date : null}
            onAddWater={() => void addGlass()}
            onUndoWater={(id) => void undoWater(id)}
          />
          {!!day.meals?.length && (
            <section aria-label="Comidas">
              <div class="section-head">
                <h2>Comidas</h2>
                <span class="count-pill">{day.meals.length}</span>
              </div>
              <ul class="meals">
                {day.meals.map((m) => {
                  const slotLabel = SLOT_LABEL[m.slot as Slot] ?? m.slot;
                  return (
                    <li key={m.id} class="meal-row">
                      {m.photo_key && (
                        <img
                          class="meal-thumb"
                          src={`/api/meals/photo/${m.photo_key}`}
                          alt={slotLabel}
                          loading="lazy"
                        />
                      )}
                      <div class="meal-body">
                        <div class="meal-head">
                          <strong>{slotLabel}</strong>
                          <span class="muted">·</span>
                          {!isGentleMode() && (
                            <>
                              <span class="num">
                                {m.kcal_err != null ? kcalLabel(toRange(m.kcal, m.kcal_err)) : `${m.kcal} kcal`}
                              </span>
                              <span class="muted">·</span>
                            </>
                          )}
                          <span class="num">{m.protein_g} g prot</span>
                        </div>
                        {m.items.length > 0 && <div class="muted meal-items-line">{m.items.join(', ')}</div>}
                        <div class="meal-actions">
                          <a class="link" href={`/comida/editar/${m.id}${suffix}`}>
                            Editar
                          </a>
                          <button
                            type="button"
                            class="link alert"
                            aria-label={`Eliminar comida ${slotLabel}`}
                            onClick={() => void removeMeal(m.id, slotLabel)}
                          >
                            Quitar
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {!!day.workouts?.length && (
            <section id="entrenos" aria-label="Entrenos">
              <div class="section-head">
                <h2>Entrenos</h2>
                <span class="count-pill">{day.workouts.length}</span>
              </div>
              <ul class="workouts">
                {day.workouts.map((w) => {
                  const label =
                    workoutName(w) ?? ((w.activity && ACTIVITY_LABEL[w.activity]) || KIND[w.kind] || 'Entreno');
                  const metrics = deviceMetricItems(w);
                  const zones = parseZones(w.hr_zones);
                  const zoneTotal = zones ? zones.reduce((s, z) => s + z, 0) : 0;
                  const dist = w.distance_m
                    ? w.kind === 'swim'
                      ? `${mToSwim(w.distance_m)} ${swimUnit()}`
                      : w.distance_m < 1000
                        ? `${Math.round(w.distance_m)} m`
                        : `${(w.distance_m / 1000).toFixed(2)} km`
                    : null;
                  return (
                    <li key={w.id} class="workout-row">
                      <div class="workout-main">
                        <span>
                          {label}
                          {w.stroke ? ` (${w.stroke})` : ''}:
                          {dist ? (
                            <>
                              {' '}
                              <span class="num">{dist}</span> ·
                            </>
                          ) : null}{' '}
                          <span class="num">{Math.round(w.duration_min)} min</span>
                          {detail && w.rpe ? (
                            <>
                              {' '}
                              · <Jargon term="RPE" /> <span class="num">{w.rpe}</span>
                            </>
                          ) : null}
                          {w.kcal_net && !isGentleMode() ? (
                            <>
                              {' '}
                              · <span class="num">{Math.round(w.kcal_net)} kcal</span>
                            </>
                          ) : null}
                        </span>
                        <a
                          class="link"
                          href={`/entreno/editar/${w.id}${suffix}`}
                          aria-label={`Corregir entreno ${label}`}
                        >
                          Corregir
                        </a>
                        <button
                          type="button"
                          class="link alert"
                          aria-label={`Eliminar entreno ${label}`}
                          onClick={() =>
                            void own
                              .drop(
                                w.id,
                                label,
                                () => load(date),
                                () => window.dispatchEvent(new CustomEvent(DAY_CHANGED_EVENT, { detail: date })),
                              )
                              .catch(() => toast.show('No se pudo quitar. Intenta de nuevo.'))
                          }
                        >
                          Quitar
                        </button>
                      </div>
                      {sameAs.has(w.id) && (
                        <MismoEntreno
                          id={w.id}
                          label={label}
                          watches={sameAs.get(w.id)!}
                          show={toast.show}
                          onChange={() => {
                            window.dispatchEvent(new CustomEvent(DAY_CHANGED_EVENT, { detail: date }));
                          }}
                        />
                      )}
                      <WorkoutSets workoutId={w.id} actions={own.actions} />
                      {detail && (metrics.length > 0 || zones) && (
                        <details class="more workout-device">
                          <summary>Datos del reloj</summary>
                          <dl class="metric-grid">
                            {metrics.map(([k, v]) => (
                              <div key={k}>
                                <dt>{k}</dt>
                                <dd class="num">{v}</dd>
                              </div>
                            ))}
                          </dl>
                          {zones && zoneTotal > 0 && (
                            <div class="hr-zones" aria-label="Zonas de frecuencia cardiaca">
                              <div class="hr-zones-bar" aria-hidden="true">
                                {zones
                                  .map((z, i) =>
                                    z > 0 ? <span key={i} class={`z${i + 1}`} style={{ flexGrow: z }} /> : null,
                                  )
                                  .reverse()}
                              </div>
                              <ul>
                                {zones
                                  .map((z, i) => ({ z, i }))
                                  .reverse()
                                  .map(({ z, i }) => (
                                    <li key={i}>
                                      <span class={`zone-dot z${i + 1}`} aria-hidden="true" />
                                      {ZONE_LABELS[i]}{' '}
                                      <span class="num">{z < 1 && z > 0 ? '<1' : Math.round(z)} min</span>
                                    </li>
                                  ))}
                              </ul>
                            </div>
                          )}
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <MedsTodayCard date={date} />
          <div class={day.sleep_night ? 'pillars stacked' : 'pillars'}>
            <TrainingCard
              workouts={day.workouts ?? []}
              plan={plan ? { text: planText, rest: plan.activity === 'descanso', done: planDone } : null}
              suggestion={nextStep.kind === 'entreno' ? null : (day.workout_suggestion?.title ?? null)}
              href={program ? '/plan' : `/entreno/sugerido${suffix}`}
              onShowWorkouts={() => document.getElementById('entrenos')?.scrollIntoView({ block: 'start' })}
            />
            <RestCard
              wellness={day.wellness}
              night={day.sleep_night}
              energy={energy}
              detail={detail}
              suffix={suffix}
              askCheckin={!items.recovery && nextStep.kind !== 'checkin'}
            />
          </div>

          {/* Instalar se propone cuando la app ya sirvió de algo: con un registro hecho. */}
          {date === today && streak > 0 && <InstallIosCard dismissible />}
          <details class="more-today">
            <summary>Más de hoy</summary>
            {settled && date === today && <FindingCard today={today} />}
            {goal && (goal.kind === 'steps' || day.sessions_week != null) && (
              <MovementGoalCard
                goal={ownWeek ? { kind: 'sessions_week', sessions: ownWeek.target } : goal}
                steps={day.steps ?? null}
                activeMin={activeMin}
                sessionsWeek={ownWeek ? ownWeek.done : (day.sessions_week ?? 0)}
                by={ownWeek?.by}
              />
            )}
          </details>
          <a class="card week-link night-invite" href="/buenas-noches">
            <strong>Ritual de buenas noches</strong>
            <span class="muted">Respiración guiada y luz ámbar →</span>
          </a>
          <a class="card week-link" href="/coach">
            <strong>Preguntar a Tali</strong>
            <span class="muted">Coach IA con tus datos reales →</span>
          </a>
        </div>
      )}
      <Vestidor open={dressing} onClose={() => setDressing(false)} />
      {own.dialog}
      {toast.node}
    </main>
  );
}
