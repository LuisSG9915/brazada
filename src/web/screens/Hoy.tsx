import { useEffect, useRef, useState } from 'preact/hooks';
import { DAY_CHANGED_EVENT } from '../components/QuickLog';
import { useLocation } from 'preact-iso';
import { apiJson } from '../api';
import { cachedTrainingProfile, fetchFreshTrainingProfile, fetchTrainingProfile } from '../training-profile';
import { planForDate, type TrainingProfile } from '../../shared/training-profile';
import { localDb, save, remove, getRejected, clearRejected, type RejectedEntry } from '../db/local';
import { syncNow } from '../db/sync';
import { MacroBar } from '../components/MacroBar';
import { DayRing, type RingSpec } from '../components/DayRing';
import { isDetailMode } from '../detail-mode';
import { getMascotName } from '../mascot-name';
import { Mascot, type MascotMood } from '../components/Mascot';
import { localStreak } from '../streak';
import { mascotFor, type MascotGear } from '../../shared/mascot';
import type { Progress } from '../../shared/progress';
import { updateWidget } from '../widget';
import { widgetPayload, type WidgetEnergyLevel } from '../../shared/widget';
import { ENERGY_EVENT } from '../components/EnergyCard';
import { StreakBadge } from '../components/StreakBadge';
import { addWater, WATER_EVENT, type WaterAdded } from '../water';
import { NextStepCard, pickNextStep } from '../components/NextStepCard';
import { MoodPicker } from '../components/MoodPicker';
import { EnergyCard } from '../components/EnergyCard';
import { MovementGoalCard } from '../components/MovementGoalCard';
import { isMovementProfile, movementDefaults, type MovementProfile } from '../../shared/movement-profile';
import { mondayOf } from '../../shared/tdee';
import { getMovementProfile } from '../db/preferences';
import {
  IconAlert,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconMoon,
  IconUser,
  IconWifiOff,
} from '../components/Icons';
import { addDays, formatShortDateEs } from '../../shared/dates';
import { sumNutrients, type Nutrients } from '../../shared/nutrition';
import type { WeeklyBuffer } from '../../shared/targets';
import { queryDate, todayLocal } from '../today';
import { formatHours } from '../../shared/sleep';
import { loadNightSummary, type NightSummary } from '../sleep-night';
import { SleepSummaryCard } from '../components/SleepSummaryCard';
import { dayRange, isWide, kcalLabel, mealError, rangeText, remainingLabel, toRange, type GramSource } from '../../shared/kcal-range';
import { SLOT_LABEL, type Slot } from '../slots';
import { ACTIVITY_LABEL, DEVICE_COLS, ZONE_LABELS, deviceMetricItems, parseZones, type DeviceMetrics } from '../../shared/workout-metrics';

type MealSummary = { id: string; slot: string; eaten_at: string; photo_key: string | null; kcal: number; protein_g: number; items: string[]; kcal_err?: number };
type WaterLog = { id: string; ml: number; logged_at: string };
type Day = {
  date: string; consumed: Nutrients; water_ml: number;
  sodium_incomplete?: boolean; // falta en respuestas guardadas por versiones anteriores
  steps?: number | null; active_min?: number; sessions_week?: number;
  water_logs?: WaterLog[];
  targets: { kcal: number; protein_g: number; carbs_g: number; fat_g: number; water_ml: number } | null;
  remaining: { kcal: number; protein_g: number; carbs_g: number; fat_g: number } | null;
  reason?: string; avg7: { kcal: number; protein_g: number };
  wellness: {
    hooper: number | null; sleep_h: number | null; sleep_quality?: number | null;
    mood?: number | null; mood_note?: string | null;
    stress?: number | null; fatigue?: number | null;
    resting_hr?: number | null; hrv_ms?: number | null;
  } | null;
  sleep_night?: NightSummary | null; // fases y puntuación desde la base local
  meals?: MealSummary[];
  workouts?: ({ id: string; kind: string; stroke?: string | null; duration_min: number; rpe: number | null; kcal_net: number | null; distance_m?: number | null } & DeviceMetrics)[];
  workout_suggestion?: { id: string; kind: 'swim' | 'gym' | 'rest' | 'walk' | 'coach' | 'sport'; title: string; summary: string; accepted: number | null } | null;
  planned_projection?: { active: boolean; label: string; exercise_kcal: number } | null;
  fueling_tip?: string | null;
  weekly_buffer?: WeeklyBuffer | null;
};

const KIND: Record<string, string> = { swim: 'Natación', gym: 'Ejercicios', other: 'Entreno' };
const PLAN_LABEL: Record<string, string> = { natacion: 'natación', gimnasio: 'gimnasio', casa: 'en casa', caminata: 'caminata', carrera: 'correr', bici: 'bici', futbol: 'fútbol' };
const PLAN_WORKOUT: Record<string, string> = { natacion: 'natacion', gimnasio: 'fuerza', casa: 'casa', caminata: 'caminata', carrera: 'carrera', bici: 'bici', futbol: 'futbol' };
/** A partir de esta hora y con al menos esta proteína por cubrir, Hoy ofrece cerrar el día. */
const CLOSE_DAY_FROM_HOUR = 17;
const CLOSE_DAY_MIN_PROTEIN_G = 20;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Sin red: suma lo guardado en el teléfono y reutiliza las últimas metas conocidas del día. */
async function localDay(date: string): Promise<{ day: Day; hasData: boolean }> {
  const rawMeals = (await localDb.table('meal').where('local_date').equals(date).toArray()).filter((m) => !m.deleted_at);
  const mealIds = rawMeals.map((m) => String(m.id));
  const rawItems = mealIds.length > 0
    ? (await localDb.table('meal_item').where('meal_id').anyOf(mealIds).toArray()).filter((i) => !i.deleted_at)
    : [];
  const foodIds = [...new Set(rawItems.map((i) => i.food_id).filter((id): id is string => typeof id === 'string' && id.length > 0))];
  const recIds = [...new Set(rawItems.map((i) => i.recipe_id).filter((id): id is string => typeof id === 'string' && id.length > 0))];
  const ingredientIds = recIds.length > 0
    ? (await localDb.table('recipe_item').where('recipe_id').anyOf(recIds).toArray()).filter((i) => !i.deleted_at).map((i) => String(i.food_id))
    : [];
  const eatenIds = [...new Set([...foodIds, ...ingredientIds])];
  const foodRows = new Map(
    (eatenIds.length > 0 ? await localDb.foods.where('id').anyOf(eatenIds).toArray() : []).map((f) => [f.id, f]),
  );
  const recMap = new Map(
    (recIds.length > 0 ? await localDb.table('recipe').where('id').anyOf(recIds).toArray() : []).map((r) => [r.id, String(r.name)]),
  );

  const meals: MealSummary[] = rawMeals
    .sort((a, b) => String(a.eaten_at).localeCompare(String(b.eaten_at)))
    .map((m) => {
      const its = rawItems.filter((i) => i.meal_id === m.id);
      return {
        id: String(m.id),
        slot: String(m.slot),
        eaten_at: String(m.eaten_at),
        photo_key: (m.photo_key as string | null) ?? null,
        kcal: Math.round(its.reduce((s, i) => s + Number(i.kcal ?? 0), 0)),
        protein_g: round1(its.reduce((s, i) => s + Number(i.protein_g ?? 0), 0)),
        items: its.map((i) => (foodRows.get(String(i.food_id))?.name_es as string | undefined) ?? recMap.get(String(i.recipe_id)) ?? 'Alimento'),
        // Mismo cálculo que el servidor, con lo guardado en el teléfono.
        kcal_err: mealError(its.map((i) => ({
          kcal: Number(i.kcal ?? 0), grams: Number(i.grams ?? 0), ai_grams: i.ai_grams ?? null, ai_confidence: i.ai_confidence ?? null,
          cal_factor: i.cal_factor ?? null, grams_source: (i.grams_source as GramSource | undefined) ?? null,
        })), m.input_mode as string | undefined),
      };
    });

  const waterRows = (await localDb.table('water_log').where('local_date').equals(date).toArray())
    .filter((w) => !w.deleted_at)
    .sort((a, b) => String(a.logged_at).localeCompare(String(b.logged_at)))
    .map((w) => ({ id: String(w.id), ml: Number(w.ml), logged_at: String(w.logged_at) }));

  const workouts = (await localDb.table('workout').where('local_date').equals(date).toArray())
    .filter((w) => !w.deleted_at)
    .map((w) => ({
      id: String(w.id),
      kind: String(w.kind),
      stroke: w.stroke == null ? null : String(w.stroke),
      duration_min: Number(w.duration_min),
      rpe: w.rpe == null ? null : Number(w.rpe),
      kcal_net: w.kcal_net == null ? null : Number(w.kcal_net),
      distance_m: w.distance_m == null ? null : Number(w.distance_m),
      ...Object.fromEntries(DEVICE_COLS.map((c) => [c, w[c] ?? null])) as DeviceMetrics,
    }));

  const sessionsWeek = await localDb.table('workout').where('local_date').between(mondayOf(date), date, true, true)
    .filter((w) => !w.deleted_at).count();

  const localWellness = await localDb.table('wellness').get(date);
  const cached = (await localDb.meta.get(`day:${date}`))?.value as Day | undefined;
  const cachedSugg = (await localDb.meta.get(`day_suggestion:${date}`))?.value as Day['workout_suggestion'] | undefined;
  const numOpt = (v: unknown) => (v == null ? null : Number(v));
  const wellness = localWellness && !localWellness.deleted_at
    ? {
        hooper: numOpt(localWellness.hooper),
        sleep_h: numOpt(localWellness.sleep_h),
        sleep_quality: numOpt(localWellness.sleep_quality),
        mood: numOpt(localWellness.mood),
        mood_note: typeof localWellness.mood_note === 'string' ? localWellness.mood_note : null,
        stress: numOpt(localWellness.stress),
        fatigue: numOpt(localWellness.fatigue),
        resting_hr: numOpt(localWellness.resting_hr),
        hrv_ms: numOpt(localWellness.hrv_ms),
      }
    : (cached?.wellness ?? null);

  const consumed = sumNutrients(rawItems as unknown as Nutrients[]);
  // Si el alimento no está guardado en el teléfono, vale lo que dijo la última respuesta del servidor.
  const sodiumIncomplete = eatenIds.some((id) => {
    const sodium = foodRows.get(id)?.sodium_mg;
    return sodium === undefined ? cached?.sodium_incomplete === true : sodium === null;
  });
  const targets = cached?.targets ?? null;
  const remaining = targets && {
    kcal: targets.kcal - consumed.kcal, protein_g: targets.protein_g - consumed.protein_g,
    carbs_g: targets.carbs_g - consumed.carbs_g, fat_g: targets.fat_g - consumed.fat_g,
  };
  const sleepNight = await loadNightSummary(date);
  const day: Day = {
    date, consumed, targets, remaining,
    sodium_incomplete: sodiumIncomplete,
    water_ml: waterRows.reduce((s, w) => s + w.ml, 0),
    water_logs: waterRows,
    meals,
    workouts,
    steps: cached?.steps ?? null,
    sessions_week: sessionsWeek,
    avg7: cached?.avg7 ?? { kcal: 0, protein_g: 0 },
    wellness,
    sleep_night: sleepNight,
    workout_suggestion: cachedSugg ?? cached?.workout_suggestion ?? null,
    planned_projection: cached?.planned_projection ?? null,
    fueling_tip: cached?.fueling_tip ?? null,
    weekly_buffer: cached?.weekly_buffer ?? null,
  };
  const hasData = !!cached || meals.length > 0 || workouts.length > 0 || waterRows.length > 0 || wellness != null || sleepNight != null;
  return { day, hasData };
}

/** Perfil de movimiento de la base local: respaldo cuando la caché síncrona está vacía. */
async function storedMovementProfile(): Promise<MovementProfile | null> {
  const row = await localDb.table('profile').get('profile').catch(() => null);
  return isMovementProfile(row?.movement_profile) ? row.movement_profile : null;
}

function gap(rem: number, unit: string, what: string) {
  const r = Math.round(rem);
  return r > 0 ? `Faltan ${r} ${unit}${what}` : `Meta de ${what.replace(/^ de /, '') || unit} cumplida (+${-r} ${unit})`;
}

export function Hoy() {
  const { route } = useLocation();
  const today = todayLocal();
  const [date, setDate] = useState(() => queryDate() ?? today);
  const [navDir, setNavDir] = useState<-1 | 0 | 1>(0);
  const [day, setDay] = useState<Day | null>(null);
  const [tp, setTp] = useState<TrainingProfile | null>(() => cachedTrainingProfile());
  const [storedMp, setStoredMp] = useState<MovementProfile | null>(null);
  const [offline, setOffline] = useState(false);
  const [rejected, setRejected] = useState<RejectedEntry[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<{ kind: 'meal' | 'workout'; id: string } | null>(null);
  const loadSeq = useRef(0);

  async function load(targetDate = date) {
    const seq = ++loadSeq.current;
    // Stale-while-revalidate: pinta inmediatamente lo guardado en Dexie si existe.
    const [initial, mpBefore] = await Promise.all([localDay(targetDate).catch(() => null), storedMovementProfile()]);
    if (loadSeq.current !== seq) return;
    setStoredMp(mpBefore);
    if (initial?.hasData) setDay(initial.day);

    try {
      await syncNow().catch(() => undefined);
      if (loadSeq.current !== seq) return;
      // La sincronización pudo traer otro perfil: se relee junto con el día.
      const [d, mpAfter] = await Promise.all([apiJson<Day>(`/api/day/${targetDate}`), storedMovementProfile()]);
      if (loadSeq.current !== seq) return;
      setStoredMp(mpAfter);
      if (!d?.consumed) throw new Error('day_invalido');
      await localDb.meta.put({ key: `day:${targetDate}`, value: d });
      // Las fases y la puntuación viven solo en la base local (el resumen del servidor no las trae).
      const sleepNight = await loadNightSummary(targetDate).catch(() => null);
      if (loadSeq.current !== seq) return;
      setDay({ ...d, sleep_night: sleepNight });
      setOffline(false);
    } catch {
      if (loadSeq.current !== seq) return;
      const fallback = await localDay(targetDate).catch(() => initial);
      if (loadSeq.current !== seq) return;
      if (fallback) setDay(fallback.day);
      setOffline(true);
    }
    const rej = await getRejected();
    if (loadSeq.current === seq) setRejected(rej);
  }
  useEffect(() => {
    void load(date);
    return () => { loadSeq.current += 1; };
  }, [date]);
  const [streak, setStreak] = useState(0);
  // Se recalcula cuando cambia lo que se muestra del día (una comida nueva puede sumar un día).
  const mealCount = day?.meals?.length ?? 0;
  useEffect(() => { void localStreak(todayLocal()).then(setStreak).catch(() => setStreak(0)); }, [mealCount]);
  // Accesorios y nivel de la mascota desde el progreso cacheado: se ven también sin red.
  const [mascot, setMascot] = useState<{ gear: readonly MascotGear[]; level: number }>({ gear: [], level: 1 });
  useEffect(() => {
    void (async () => {
      const cached = (await localDb.meta.get('progress:last'))?.value as Progress | undefined;
      if (cached?.totals) {
        const m = mascotFor(cached.totals);
        setMascot({ gear: m.gear, level: m.level });
      }
    })().catch(() => undefined);
  }, []);
  // El widget nativo espeja el estado del día: energía desde la tarjeta, resto del día y racha.
  const [energyWidget, setEnergyWidget] = useState<{ score: number | null; level: WidgetEnergyLevel | null } | null>(null);
  useEffect(() => {
    const onEnergy = (e: Event) => {
      const d = (e as CustomEvent<{ date: string; score: number | null; level: WidgetEnergyLevel | null }>).detail;
      if (d?.date === date) setEnergyWidget({ score: d.score, level: d.level });
    };
    window.addEventListener(ENERGY_EVENT, onEnergy);
    return () => window.removeEventListener(ENERGY_EVENT, onEnergy);
  }, [date]);
  useEffect(() => {
    if (!day) return;
    void updateWidget(widgetPayload({
      date,
      kcalRemaining: day.remaining?.kcal ?? null,
      proteinRemainingG: day.remaining?.protein_g ?? null,
      waterMl: day.water_ml,
      waterTargetMl: day.targets?.water_ml ?? null,
      streak,
      mascotLevel: mascot.level,
      energyScore: energyWidget?.score ?? null,
      energyLevel: energyWidget?.level ?? null,
    }));
  }, [day, streak, mascot.level, energyWidget, date]);
  useEffect(() => {
    let off = false;
    void fetchFreshTrainingProfile().then((p) => {
      if (off) return;
      if (p?.onboarding_state === 'pending') route?.('/bienvenida', true);
      else if (p) setTp(p);
      else void fetchTrainingProfile().then((c) => { if (!off && c) setTp(c); }).catch(() => undefined);
    }).catch(() => undefined);
    return () => { off = true; };
  }, []);
  useEffect(() => {
    const onWater = (e: Event) => {
      const w = (e as CustomEvent<WaterAdded>).detail;
      if (w.local_date !== date) return;
      setDay((d) => d && {
        ...d,
        water_ml: d.water_ml + w.ml,
        water_logs: [...(d.water_logs ?? []), { id: w.id, ml: w.ml, logged_at: w.logged_at }],
      });
    };
    window.addEventListener(WATER_EVENT, onWater);
    const onDay = (e: Event) => { if ((e as CustomEvent<string>).detail === date) void load(date); };
    window.addEventListener(DAY_CHANGED_EVENT, onDay);
    return () => {
      window.removeEventListener(WATER_EVENT, onWater);
      window.removeEventListener(DAY_CHANGED_EVENT, onDay);
    };
  }, [date]);

  function stepDate(delta: -1 | 1) {
    setConfirmDelete(null);
    setNavDir(delta);
    setDate((d) => addDays(d, delta));
  }

  async function addGlass() {
    await addWater(date);
    void syncNow().catch(() => undefined);
  }

  async function undoWater(id: string) {
    await remove('water_log', id);
    await syncNow().catch(() => undefined);
    await load(date);
  }

  async function deleteMeal(id: string) {
    await remove('meal', id);
    await syncNow().catch(() => undefined);
    await load(date);
  }

  async function deleteWorkout(id: string) {
    await remove('workout', id);
    await syncNow().catch(() => undefined);
    await load(date);
  }

  const suffix = date !== today ? `?date=${date}` : '';
  const heading = date === today ? 'Hoy' : date === addDays(today, -1) ? 'Ayer' : formatShortDateEs(date);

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
  const plan = tp && tp.activities.length > 0 ? planForDate(tp, date) : null;
  const planDone = !!plan && plan.activity !== 'descanso'
    && !!day.workouts?.some((w) => w.activity === PLAN_WORKOUT[plan.activity]);
  const planText = plan
    ? plan.activity === 'descanso'
      ? `${heading}: descanso`
      : `${heading}: ${PLAN_LABEL[plan.activity]}${plan.coach ? ' · con entrenador' : ''} · ${plan.minutes} min`
    : '';
  const lastWater = day.water_logs && day.water_logs.length > 0 ? day.water_logs[day.water_logs.length - 1] : null;
  const detail = isDetailMode();
  // Sin perfil guardado ni entrenamiento cargado no se infiere nada: ni tarjeta ni cambio de mascota.
  const mp = getMovementProfile() ?? storedMp;
  const goal = mp || tp ? movementDefaults(mp, tp?.activities ?? []).goal : null;
  // Respaldo para días sin los campos nuevos (sin red o caché viejo): minutos activos desde los entrenos del día.
  const activeMin = day.active_min ?? Math.round((day.workouts ?? []).reduce((s, w) => s + (Number(w.duration_min) || 0), 0));
  const hasMeals = !!day.meals?.length;
  // La empatía va primero: con menos de 6 h de sueño no se celebra ni se empuja.
  const mood: MascotMood = day.wellness?.sleep_h != null && day.wellness.sleep_h < 6 ? 'sleepy'
    : day.workouts?.some((w) => w.kind === 'gym') ? 'strong'
    : day.remaining && day.remaining.protein_g <= 0 ? 'happy'
    : day.targets && day.water_ml >= day.targets.water_ml ? 'hydrated'
    : plan?.activity === 'descanso' ? 'rest' : goal?.kind === 'steps' ? 'happy' : 'swim';
  const mascotMsg = mood === 'sleepy' ? 'Dormiste poco. Hoy con calma, está bien.'
    : mood === 'strong' ? '¡Buen entreno de fuerza!'
    : mood === 'hydrated' ? '¡Agua al día!'
    : mood === 'happy' && day.remaining && day.remaining.protein_g <= 0 ? '¡Meta de proteína lista! Gran día.'
    : mood === 'rest' ? 'Hoy toca descansar. Tú puedes.'
    : !hasMeals ? '¡Buen día! Empecemos con tu primera comida.'
    : '¡Vas bien! Sigue así.';
  const rings: RingSpec[] = [
    { key: 'kcal', label: 'Calorías', unit: 'kcal', consumed: day.consumed.kcal, target: t?.kcal ?? null, color: 'var(--lane)' },
    { key: 'prot', label: 'Proteína', unit: 'g', consumed: day.consumed.protein_g, target: t?.protein_g ?? null, color: 'var(--float-deep)' },
    { key: 'water', label: 'Agua', unit: 'ml', consumed: day.water_ml, target: t?.water_ml ?? null, color: '#3b9fd1' },
  ];
  // Rango solo si todas las comidas traen su error y es ancho; si no, los textos de siempre.
  const dayKcalRange = dayRange(day.meals ?? []);
  const kcalRange = dayKcalRange && isWide(dayKcalRange) ? dayKcalRange : null;
  const kcalGapNote = kcalRange && t ? remainingLabel(t.kcal, kcalRange) : null;
  const centerKcal = t ? Math.max(0, Math.round(t.kcal - day.consumed.kcal)) : Math.round(day.consumed.kcal);
  const centerValue = kcalRange ? `≈${Math.max(0, Math.round(centerKcal / 50) * 50)}` : String(centerKcal);
  const centerLabel = t ? 'kcal restantes' : 'kcal';
  const nextStep = pickNextStep({
    hasTargets: !!t, hasWellness: !!day.wellness, mealCount: day.meals?.length ?? 0,
    workoutCount: day.workouts?.length ?? 0, hasPlan: !!plan, suggestion: day.workout_suggestion ?? null, suffix,
    closeProteinG: date === today && new Date().getHours() >= CLOSE_DAY_FROM_HOUR && day.remaining && day.remaining.protein_g >= CLOSE_DAY_MIN_PROTEIN_G
      ? Math.round(day.remaining.protein_g) : null,
  });
  const stageClass = navDir === -1 ? 'day-stage dir-prev' : navDir === 1 ? 'day-stage dir-next' : 'day-stage screen-enter';

  return (
    <main>
      <header class="top">
        <div class="date-nav">
          <button type="button" class="icon-btn" aria-label="Día anterior" onClick={() => stepDate(-1)}>
            <IconChevronLeft size={20} />
          </button>
          <h1>{heading}</h1>
          <button type="button" class="icon-btn" aria-label="Día siguiente" disabled={date >= today} onClick={() => stepDate(1)}>
            <IconChevronRight size={20} />
          </button>
        </div>
        <a class="profile-pill" href="/perfil">
          <IconUser size={16} />
          <span>Perfil</span>
        </a>
      </header>

      <div key={date} class={stageClass}>
        {offline && (
          <p class="banner offline">
            <IconWifiOff size={18} />
            <span>Sin conexión. Mostrando lo guardado en el teléfono; se sincroniza al volver la señal.</span>
          </p>
        )}
        {rejected.length > 0 && (
          <div class="banner banner-alert" role="alert">
            <div class="banner-lead">
              <span class="banner-icon"><IconAlert size={18} /></span>
              <p>{rejected.length === 1 ? '1 registro no se pudo guardar' : `${rejected.length} registros no se pudieron guardar`} en el servidor
                ({[...new Set(rejected.map((r) => r.reason))].join(', ')}). Revisa los datos y vuelve a capturarlos.</p>
            </div>
            <button type="button" class="btn" onClick={async () => { await clearRejected(); setRejected([]); }}>Entendido</button>
          </div>
        )}
        <section class="card hero-card day-hero" aria-label="Metas principales">
          <div class="hero-top">
            <Mascot mood={mood} name={getMascotName()} gear={mascot.gear} />
            <p class="mascot-bubble">{mascotMsg}</p>
          </div>
          <StreakBadge streak={streak} />
          <DayRing rings={rings} centerValue={centerValue} centerLabel={centerLabel} />
          {day.planned_projection?.active && (
            <p class="muted planned-note">
              {day.planned_projection.label} (+<span class="num">{day.planned_projection.exercise_kcal}</span> kcal)
            </p>
          )}
          {day.weekly_buffer?.meaningful && day.weekly_buffer.message && (
            <p class="muted planned-note" aria-label="Colchón semanal">
              {day.weekly_buffer.message}
            </p>
          )}
          <ul class="ring-legend">
            <li>
              <span class="dot" style={{ background: rings[0].color }} aria-hidden="true" />
              <div>
                <span class="legend-label">Calorías</span>
                <span class="num legend-num">{kcalRange ? rangeText(kcalRange) : Math.round(day.consumed.kcal)}{t ? <span class="muted"> / {Math.round(t.kcal)}</span> : null} kcal</span>
                {day.remaining && (
                  <p class={day.remaining.kcal <= 0 && !kcalGapNote ? 'gap-note done' : 'gap-note'}>
                    {day.remaining.kcal <= 0 && !kcalGapNote && <IconCheck size={14} />}
                    <span>{kcalGapNote ?? gap(day.remaining.kcal, 'kcal', '')}</span>
                  </p>
                )}
              </div>
            </li>
            <li>
              <span class="dot" style={{ background: rings[1].color }} aria-hidden="true" />
              <div>
                <span class="legend-label">Proteína</span>
                <span class="num legend-num">{Math.round(day.consumed.protein_g)}{t ? <span class="muted"> / {Math.round(t.protein_g)}</span> : null} g</span>
                {day.remaining && (
                  <p class={day.remaining.protein_g <= 0 ? 'gap-note done' : 'gap-note'}>
                    {day.remaining.protein_g <= 0 && <IconCheck size={14} />}
                    <span>{gap(day.remaining.protein_g, 'g', ' de proteína')}</span>
                  </p>
                )}
              </div>
            </li>
            <li>
              <span class="dot" style={{ background: rings[2].color }} aria-hidden="true" />
              <div>
                <span class="legend-label">Agua</span>
                <span class="num legend-num">{Math.round(day.water_ml)}{t ? <span class="muted"> / {Math.round(t.water_ml)}</span> : null} ml</span>
                <div class="meal-actions">
                  <button type="button" class="link" aria-label="Agregar 250 ml de agua" onClick={() => void addGlass()}>
                    +250 ml
                  </button>
                  {lastWater && (
                    <button type="button" class="link" aria-label="Quitar último vaso de agua" onClick={() => void undoWater(lastWater.id)}>
                      Quitar último vaso (−{lastWater.ml} ml)
                    </button>
                  )}
                </div>
              </div>
            </li>
          </ul>
          <details class="more more-macros">
            <summary>Carbohidratos y grasa</summary>
            <MacroBar small label="Carbohidratos" unit="g" consumed={day.consumed.carbs_g} target={t?.carbs_g ?? null} />
            <MacroBar small label="Grasa" unit="g" consumed={day.consumed.fat_g} target={t?.fat_g ?? null} />
          </details>
          {detail && (
            <details class="more more-micros">
              <summary>Micronutrientes</summary>
              <dl class="metric-grid" aria-label="Micronutrientes">
                <div><dt>Fibra</dt><dd class="num">{round1(day.consumed.fiber_g)} g</dd></div>
                <div><dt>Sodio</dt><dd class="num">{`${day.sodium_incomplete ? 'al menos ' : ''}${Math.round(day.consumed.sodium_mg)} mg`}</dd></div>
                <div><dt>Potasio</dt><dd class="num">{Math.round(day.consumed.potassium_mg)} mg</dd></div>
                <div><dt>Magnesio</dt><dd class="num">{Math.round(day.consumed.magnesium_mg)} mg</dd></div>
                <div><dt>Calcio</dt><dd class="num">{Math.round(day.consumed.calcium_mg)} mg</dd></div>
                <div><dt>Hierro</dt><dd class="num">{round1(day.consumed.iron_mg)} mg</dd></div>
              </dl>
            </details>
          )}
        </section>

        <MoodPicker date={date} />
        <EnergyCard date={date} />
        <a class="card week-link" href="/coach"><strong>Preguntar a Braza</strong><span class="muted">Coach IA con tus datos reales →</span></a>

        {goal && (goal.kind === 'steps' || day.sessions_week != null) && (
          <MovementGoalCard goal={goal} steps={day.steps ?? null} activeMin={activeMin} sessionsWeek={day.sessions_week ?? 0} />
        )}

        <NextStepCard step={nextStep} fuelingTip={day.fueling_tip} date={date} />

        {plan && (
          plan.activity === 'descanso'
            ? <p class="card plan-line">{planText}</p>
            : <a class="card plan-line" href={`/entreno/sugerido${suffix}`}>{planText}{planDone ? ' · ✓ hecho' : ''}</a>
        )}

        {day.wellness?.sleep_h != null && day.sleep_night && (
          <SleepSummaryCard href={`/sueno${suffix}`} sleepH={day.wellness.sleep_h} segments={day.sleep_night.segments} score={day.sleep_night.score} />
        )}
        {day.wellness?.sleep_h != null && !day.sleep_night && (
          <a class="card sleep-card" href={`/sueno${suffix}`}>
            <span class="sleep-icon"><IconMoon size={18} /></span>
            <p class="sleep-line">Anoche dormiste <span class="num">{formatHours(day.wellness.sleep_h)}</span>
              {detail && day.wellness.sleep_quality ? <span class="muted"> · calidad {day.wellness.sleep_quality} de 7 (1 = muy bien)</span> : null}</p>
          </a>
        )}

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
                      <img class="meal-thumb" src={`/api/meals/photo/${m.photo_key}`} alt={slotLabel} loading="lazy" />
                    )}
                    <div class="meal-body">
                      <div class="meal-head">
                        <strong>{slotLabel}</strong>
                        <span class="muted">·</span>
                        <span class="num">{m.kcal_err != null ? kcalLabel(toRange(m.kcal, m.kcal_err)) : `${m.kcal} kcal`}</span>
                        <span class="muted">·</span>
                        <span class="num">{m.protein_g} g prot</span>
                      </div>
                      {m.items.length > 0 && <div class="muted meal-items-line">{m.items.join(', ')}</div>}
                      <div class="meal-actions">
                        <a class="link" href={`/comida/editar/${m.id}${suffix}`}>Editar</a>
                        {confirmDelete?.kind === 'meal' && confirmDelete.id === m.id ? (
                          <>
                            <span class="muted">¿Quitar?</span>
                            <button type="button" class="link alert" aria-label={`Confirmar eliminar comida ${slotLabel}`} onClick={() => { setConfirmDelete(null); void deleteMeal(m.id); }}>Sí</button>
                            <button type="button" class="link" onClick={() => setConfirmDelete(null)}>No</button>
                          </>
                        ) : (
                          <button type="button" class="link alert" aria-label={`Eliminar comida ${slotLabel}`} onClick={() => setConfirmDelete({ kind: 'meal', id: m.id })}>Quitar</button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {!!day.workouts?.length && (
          <section aria-label="Entrenos">
            <div class="section-head">
              <h2>Entrenos</h2>
              <span class="count-pill">{day.workouts.length}</span>
            </div>
            <ul class="workouts">
              {day.workouts.map((w) => {
                const label = (w.activity && ACTIVITY_LABEL[w.activity]) || KIND[w.kind] || 'Entreno';
                const metrics = deviceMetricItems(w);
                const zones = parseZones(w.hr_zones);
                const zoneTotal = zones ? zones.reduce((s, z) => s + z, 0) : 0;
                const dist = w.distance_m
                  ? (w.kind === 'swim' || w.distance_m < 1000 ? `${Math.round(w.distance_m)} m` : `${(w.distance_m / 1000).toFixed(2)} km`)
                  : null;
                return (
                  <li key={w.id} class="workout-row">
                    <div class="workout-main">
                      <span>{label}{w.stroke ? ` (${w.stroke})` : ''}:
                        {dist ? <> <span class="num">{dist}</span> ·</> : null}
                        {' '}<span class="num">{Math.round(w.duration_min)} min</span>
                        {detail && w.rpe ? <> · RPE <span class="num">{w.rpe}</span></> : null}
                        {w.kcal_net ? <> · <span class="num">{Math.round(w.kcal_net)} kcal</span></> : null}</span>
                      {confirmDelete?.kind === 'workout' && confirmDelete.id === w.id ? (
                        <span class="meal-actions">
                          <span class="muted">¿Quitar?</span>
                          <button type="button" class="link alert" aria-label={`Confirmar eliminar entreno ${label}`} onClick={() => { setConfirmDelete(null); void deleteWorkout(w.id); }}>Sí</button>
                          <button type="button" class="link" onClick={() => setConfirmDelete(null)}>No</button>
                        </span>
                      ) : (
                        <button type="button" class="link alert" aria-label={`Eliminar entreno ${label}`} onClick={() => setConfirmDelete({ kind: 'workout', id: w.id })}>Quitar</button>
                      )}
                    </div>
                    {detail && (metrics.length > 0 || zones) && (
                      <details class="more workout-device">
                        <summary>Datos del reloj</summary>
                        <dl class="metric-grid">
                          {metrics.map(([k, v]) => <div key={k}><dt>{k}</dt><dd class="num">{v}</dd></div>)}
                        </dl>
                        {zones && zoneTotal > 0 && (
                          <div class="hr-zones" aria-label="Zonas de frecuencia cardiaca">
                            <div class="hr-zones-bar" aria-hidden="true">
                              {zones.map((z, i) => z > 0 ? <span key={i} class={`z${i + 1}`} style={{ flexGrow: z }} /> : null).reverse()}
                            </div>
                            <ul>
                              {zones.map((z, i) => ({ z, i })).reverse().map(({ z, i }) => (
                                <li key={i}><span class={`zone-dot z${i + 1}`} aria-hidden="true" />{ZONE_LABELS[i]} <span class="num">{z < 1 && z > 0 ? '<1' : Math.round(z)} min</span></li>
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

        <div class="avg-card">
          <span class="muted">Promedio de 7 días</span>
          <span><span class="num">{day.avg7.kcal}</span> kcal · <span class="num">{day.avg7.protein_g} g</span> proteína</span>
        </div>
      </div>

    </main>
  );
}
