import { useEffect, useRef, useState } from 'preact/hooks';
import { mToSwim, swimUnit } from '../units';
import { Jargon } from '../components/Jargon';
import { needsConsent } from '../consent-gate';
import { takeCheckinResult } from '../checkin-result';
import { takeCelebration, celebrationText } from '../celebrate';
import { GoalsCard } from '../components/GoalsCard';
import { HabitsCard } from '../components/HabitsCard';
import { InstallIosCard } from '../components/InstallIosCard';
import { WeekGoalsCard } from '../components/WeekGoalsCard';
import { SyncStatus } from '../components/SyncStatus';
import { DAY_CHANGED_EVENT } from '../components/QuickLog';
import { useLocation } from 'preact-iso';
import { apiJson } from '../api';
import { cachedTrainingProfile, fetchFreshTrainingProfile, fetchTrainingProfile } from '../training-profile';
import { dayEntryOf, trainingForDate, type DayTraining } from '../../shared/plan';
import { PROGRAMS } from '../../shared/programs';
import { localDayTraining } from '../db/programs';
import { type TrainingProfile } from '../../shared/training-profile';
import { localDb, save, remove, getRejected, clearRejected, type RejectedEntry } from '../db/local';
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
import { VitalsStrip } from '../components/VitalsStrip';
import { TrainingCard } from '../components/TrainingCard';
import { WorkoutSets } from '../components/WorkoutSets';
import { RestCard } from '../components/RestCard';
import { FindingCard } from '../components/FindingCard';
import { Vestidor } from '../components/Vestidor';
import { refreshTali, useTali } from '../tali';
import { useEnergy } from '../use-energy';
import { sceneProps } from '../../shared/scene';
import { localStreak } from '../streak';
import { updateWidget } from '../widget';
import { widgetPayload } from '../../shared/widget';
import { StreakBadge } from '../components/StreakBadge';
import { isGentleMode } from '../gentle-mode';
import { MoodSupportCard } from '../components/MoodSupportCard';
import { ReCribado } from '../components/ReCribado';
import { addWater, WATER_EVENT, type WaterAdded } from '../water';
import { NextStepCard, pickNextStep } from '../components/NextStepCard';
import { MoodPicker, MOOD_SAVED_EVENT } from '../components/MoodPicker';
import { MovementGoalCard } from '../components/MovementGoalCard';
import { isMovementProfile, movementDefaults, type MovementProfile } from '../../shared/movement-profile';
import { getMovementProfile } from '../db/preferences';
import {
  IconAlert,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconUser,
  IconWifiOff,
} from '../components/Icons';
import { addDays, formatShortDateEs } from '../../shared/dates';
import { getUserTz, queryDate, todayLocal } from '../today';
import { localDay, type Day } from '../day-local';
import { loadNightSummary } from '../sleep-night';
import { dayRange, isWide, kcalLabel, toRange } from '../../shared/kcal-range';
import { SLOT_LABEL, type Slot } from '../slots';
import { ACTIVITY_LABEL, ZONE_LABELS, deviceMetricItems, parseZones } from '../../shared/workout-metrics';

const KIND: Record<string, string> = { swim: 'Natación', gym: 'Ejercicios', other: 'Entreno' };
const PLAN_LABEL: Record<string, string> = { natacion: 'natación', gimnasio: 'gimnasio', casa: 'en casa', caminata: 'caminata', carrera: 'correr', bici: 'bici', futbol: 'fútbol' };
const PLAN_WORKOUT: Record<string, string> = { natacion: 'natacion', gimnasio: 'fuerza', casa: 'casa', caminata: 'caminata', carrera: 'carrera', bici: 'bici', futbol: 'futbol' };
/** A partir de esta hora y con al menos esta proteína por cubrir, Hoy ofrece cerrar el día. */
const CLOSE_DAY_FROM_HOUR = 17;
const SLOW_LOAD_MS = 2500;
const DAY_TIMEOUT_MS = 12_000;
const CLOSE_DAY_MIN_PROTEIN_G = 20;

/** Perfil de movimiento de la base local: respaldo cuando la caché síncrona está vacía. */
async function storedMovementProfile(): Promise<MovementProfile | null> {
  const row = await localDb.table('profile').get('profile').catch(() => null);
  return isMovementProfile(row?.movement_profile) ? row.movement_profile : null;
}

export function Hoy() {
  const { route } = useLocation();
  const today = todayLocal();
  const [date, setDate] = useState(() => queryDate() ?? today);
  const [navDir, setNavDir] = useState<-1 | 0 | 1>(0);
  const [day, setDay] = useState<Day | null>(null);
  const [tp, setTp] = useState<TrainingProfile | null>(() => cachedTrainingProfile());
  const [storedMp, setStoredMp] = useState<MovementProfile | null>(null);
  /** Por qué se muestra lo guardado: sin señal, o el servidor falló o no contestó a tiempo. */
  const [stale, setStale] = useState<null | 'red' | 'servidor'>(null);
  const [rejected, setRejected] = useState<RejectedEntry[]>([]);
  const [rejectedLines, setRejectedLines] = useState<RejectedLine[]>([]);
  // Qué significó el check-in que acaba de hacer (se muestra una sola vez).
  const [checkinMsg, setCheckinMsg] = useState<string | null>(() => takeCheckinResult());
  const [celebration, setCelebration] = useState(() => takeCelebration());
  const [confirmDelete, setConfirmDelete] = useState<{ kind: 'meal' | 'workout'; id: string } | null>(null);
  const [dressing, setDressing] = useState(false);
  /** La primera carga terminó (con o sin red): lo secundario se pide después. */
  const [settled, setSettled] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const loadSeq = useRef(0);

  async function load(targetDate = date) {
    const seq = ++loadSeq.current;
    // Stale-while-revalidate: pinta inmediatamente lo guardado en Dexie si existe.
    const [initial, mpBefore] = await Promise.all([localDay(targetDate).catch(() => null), storedMovementProfile()]);
    if (loadSeq.current !== seq) return;
    setStoredMp(mpBefore);
    if (initial?.hasData) setDay(initial.day);
    // Un día vacío espera un poco al servidor; si no contesta, se muestra igual en vez de dejar la pantalla cargando.
    const slow = initial && !initial.hasData
      ? setTimeout(() => { if (loadSeq.current === seq) setDay(initial.day); }, SLOW_LOAD_MS) : undefined;

    try {
      await syncWithin();
      if (loadSeq.current !== seq) return;
      // La sincronización pudo traer otro perfil: se relee junto con el día.
      const [d, mpAfter] = await Promise.all([withTimeout(apiJson<Day>(`/api/day/${targetDate}`), DAY_TIMEOUT_MS), storedMovementProfile()]);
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
      setDay(own?.day ?? { ...d, sleep_night: sleepNight });
      setStale(null);
    } catch (err) {
      if (loadSeq.current !== seq) return;
      const fallback = await localDay(targetDate).catch(() => initial);
      if (loadSeq.current !== seq) return;
      if (fallback) setDay(fallback.day);
      const status = (err as { status?: unknown } | null)?.status;
      setStale(typeof status === 'number' || err instanceof TimeoutError || (err instanceof Error && err.message === 'day_invalido') ? 'servidor' : 'red');
    } finally {
      clearTimeout(slow);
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
    return () => { loadSeq.current += 1; };
  }, [date]);
  const [streak, setStreak] = useState(0);
  // Se recalcula cuando cambia lo que se muestra del día (una comida nueva puede sumar un día).
  const mealCount = day?.meals?.length ?? 0;
  useEffect(() => { void localStreak(todayLocal()).then(setStreak).catch(() => setStreak(0)); }, [mealCount]);
  const tali = useTali();
  useEffect(() => { if (settled) void refreshTali(); }, [settled]);
  const energy = useEnergy(date, day);
  useEffect(() => {
    let off = false;
    void fetchFreshTrainingProfile().then((p) => {
      if (off) return;
      if (p?.onboarding_state === 'pending') route?.('/bienvenida', true);
      else if (p) {
        setTp(p);
        void needsConsent().then((need) => { if (!off && need) route?.('/consentimiento', true); });
      }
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
    // Los brotes del diorama aparecen al guardar el ánimo, sin recargar el día.
    const onMood = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== date) return;
      void localDb.table('wellness').get(date).then((row) => {
        if (!row) return;
        setDay((d) => d && d.date === date ? { ...d, wellness: { hooper: null, sleep_h: null, ...d.wellness, mood: row.mood ?? null } } : d);
      }).catch(() => undefined);
    };
    window.addEventListener(MOOD_SAVED_EVENT, onMood);
    return () => {
      window.removeEventListener(MOOD_SAVED_EVENT, onMood);
      window.removeEventListener(WATER_EVENT, onWater);
      window.removeEventListener(DAY_CHANGED_EVENT, onDay);
    };
  }, [date]);

  function stepDate(delta: -1 | 1) {
    setConfirmDelete(null);
    setNavDir(delta);
    setDate((d) => addDays(d, delta));
  }

  async function retryRejected() {
    setRetrying(true);
    try { await requeueRejected(); await load(date); } finally { setRetrying(false); }
  }

  async function addGlass() {
    await addWater(date);
    void syncNow().catch(() => undefined);
  }

  async function undoWater(id: string) {
    await remove('water_log', id);
    // load() ya sincroniza antes de pedir el día.
    await load(date);
  }

  async function deleteMeal(id: string) {
    await remove('meal', id);
    // load() ya sincroniza antes de pedir el día.
    await load(date);
  }

  async function deleteWorkout(id: string) {
    await remove('workout', id);
    // load() ya sincroniza antes de pedir el día.
    await load(date);
  }

  const suffix = date !== today ? `?date=${date}` : '';
  const heading = date === today ? 'Hoy' : date === addDays(today, -1) ? 'Ayer' : formatShortDateEs(date);

  const [training, setTraining] = useState<{ date: string; value: DayTraining | null } | null>(null);
  useEffect(() => {
    let off = false;
    void localDayTraining(date).then((t) => { if (!off) setTraining({ date, value: t }); }).catch(() => undefined);
    return () => { off = true; };
  }, [date, day, tp]);
  // Mientras se lee el plan guardado se muestra la semana del perfil.
  const todayTraining = training?.date === date ? training.value : trainingForDate(null, tp, date, []);
  const plan = dayEntryOf(todayTraining);
  const program = todayTraining?.kind === 'program' ? todayTraining : null;
  // Sin perfil guardado ni entrenamiento cargado no se infiere nada: ni tarjeta ni cambio de mascota.
  const mp = getMovementProfile() ?? storedMp;
  const goal = mp || tp ? movementDefaults(mp, tp?.activities ?? []).goal : null;
  // La empatía va primero: con menos de 6 h de sueño no se celebra ni se empuja.
  const mood: MascotMood = day?.wellness?.sleep_h != null && day.wellness.sleep_h < 6 ? 'sleepy'
    : day?.workouts?.some((w) => w.kind === 'gym') ? 'strong'
    : day?.remaining && day.remaining.protein_g <= 0 ? 'happy'
    : day?.targets && day.targets.water_ml > 0 && day.water_ml >= day.targets.water_ml ? 'hydrated'
    : plan?.activity === 'descanso' ? 'rest' : goal?.kind === 'steps' ? 'happy' : 'swim';
  const mascotLevel = tali.state?.level ?? 1;
  const gearKey = tali.worn.join(',');
  useEffect(() => {
    // El widget solo recibe hoy, no un día pasado ni el anterior a medio cargar.
    if (!day || day.date !== date || date !== todayLocal() || !tali.loaded) return;
    void updateWidget(widgetPayload({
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
    }));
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
  const planDone = program ? program.done : !!plan && plan.activity !== 'descanso'
    && !!day.workouts?.some((w) => w.activity === PLAN_WORKOUT[plan.activity]);
  const planText = program
    ? `${heading}: ${PROGRAMS[program.program].name}${program.done ? '' : ` · sesión ${program.progress.next}`}`
    : plan
    ? plan.activity === 'descanso'
      ? `${heading}: descanso`
      : `${heading}: ${PLAN_LABEL[plan.activity]}${plan.coach ? ' · con entrenador' : ''} · ${plan.minutes} min`
    : '';
  const detail = isDetailMode();
  // Respaldo para días sin los campos nuevos (sin red o caché viejo): minutos activos desde los entrenos del día.
  const activeMin = day.active_min ?? Math.round((day.workouts ?? []).reduce((s, w) => s + (Number(w.duration_min) || 0), 0));
  const hasMeals = !!day.meals?.length;
  const mascotMsg = mood === 'sleepy' ? 'Dormiste poco. Hoy con calma, está bien.'
    : mood === 'strong' ? '¡Buen entreno de fuerza!'
    : mood === 'hydrated' ? '¡Agua al día!'
    : mood === 'happy' && day.remaining && day.remaining.protein_g <= 0 ? '¡Meta de proteína lista! Gran día.'
    : mood === 'rest' ? 'Hoy toca descansar. Tú puedes.'
    : !hasMeals ? '¡Buen día! Empecemos con tu primera comida.'
    : `${(day.meals?.length ?? 0) === 1 ? 'Llevas 1 comida registrada' : `Llevas ${day.meals?.length ?? 0} comidas registradas`}${isGentleMode() ? '. Gracias por cuidarte.' : `, con ${Math.round(day.consumed.protein_g)} g de proteína.`}`;
  // Rango solo si todas las comidas traen su error y es ancho; si no, los textos de siempre.
  const dayKcalRange = dayRange(day.meals ?? []);
  const kcalRange = dayKcalRange && isWide(dayKcalRange) ? dayKcalRange : null;
  const nextStep = pickNextStep({
    hasTargets: !!t || day.reason !== 'perfil_incompleto', hasWellness: !!day.wellness, mealCount: day.meals?.length ?? 0,
    workoutCount: day.workouts?.length ?? 0, hasPlan: !!plan, suggestion: day.workout_suggestion ?? null, suffix,
    closeProteinG: !isGentleMode() && date === today && new Date().getHours() >= CLOSE_DAY_FROM_HOUR && day.remaining && day.remaining.protein_g >= CLOSE_DAY_MIN_PROTEIN_G
      ? Math.round(day.remaining.protein_g) : null,
  });
  const items = sceneProps(day);
  const registered = [items.food && 'comida', items.workout && 'entreno', items.recovery && 'cómo te sientes'].filter(Boolean).join(', ');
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
        <SyncStatus />
        {celebration && (
          <p class="banner celebrate" role="status">
            <span>{celebrationText(celebration, isGentleMode())}</span>
            <button type="button" class="btn" onClick={() => setCelebration(null)}>Ok</button>
          </p>
        )}
        {stale && (
          <p class="banner offline">
            {stale === 'red' ? <IconWifiOff size={18} /> : <IconAlert size={18} />}
            <span>{stale === 'red'
              ? 'Sin conexión. Mostrando lo guardado en el teléfono; se sincroniza al volver la señal.'
              : 'No pudimos actualizar tu día. Mostrando lo guardado en el teléfono; lo que registres no se pierde.'}</span>
          </p>
        )}
        {rejected.length > 0 && (
          <div class="banner banner-alert" role="alert">
            <div class="banner-lead">
              <span class="banner-icon"><IconAlert size={18} /></span>
              <p>{rejected.length === 1 ? '1 registro no se pudo guardar' : `${rejected.length} registros no se pudieron guardar`} en tu cuenta: {rejectedReasons(rejected)}.
                {rejectedLines.some((l) => l.href) ? ' Toca el registro para corregirlo.' : ''}</p>
            </div>
            <ul class="rejected-list">{rejectedLines.map((l) => <li key={`${l.text}${l.href ?? ''}`}>{l.href ? <a href={l.href}>{l.text}</a> : l.text}</li>)}</ul>
            {rejected.some(canRetry) && (
              <button type="button" class="btn primary" disabled={retrying} onClick={() => void retryRejected()}>{retrying ? 'Enviando…' : 'Volver a enviar'}</button>
            )}
            <button type="button" class="btn" onClick={async () => { await clearRejected(); setRejected([]); }}>Entendido</button>
          </div>
        )}
        <HcAlert />
        <div class="scene">
          <Diorama isToday={date === today} items={items} mood={mood} onMascot={() => setDressing(true)} />
          <DayBand energy={energy} proteinG={day.consumed.protein_g} proteinTargetG={t?.protein_g ?? null}
            kcal={day.consumed.kcal} kcalTarget={t?.kcal ?? null} kcalRange={kcalRange} />
          <p class="sr">{registered ? `Ya registraste: ${registered}.` : 'Aún no hay registros este día.'}</p>
        </div>
        <div class="tali-says">
          <p class="mascot-bubble">{mascotMsg}</p>
          <StreakBadge streak={streak} />
        </div>

        {checkinMsg && (
          <p class="banner" role="status">
            <span>{checkinMsg}</span>
            <button type="button" class="btn" onClick={() => setCheckinMsg(null)}>Entendido</button>
          </p>
        )}
        <VitalsStrip date={date} night={day.sleep_night} wellness={day.wellness} />
        <MoodPicker date={date} compact={date === today && day.wellness?.mood == null} />
        <MoodSupportCard />
        <ReCribado onlyWhenDue />

        <NextStepCard step={nextStep} fuelingTip={day.fueling_tip} date={date} />
        {date === today && day.avg7.kcal > 0 && weekReviewDue(today) && (
          <a class="card week-link" href="/revision"><strong>Tu resumen semanal está listo</strong><span class="muted">Mira tu semana y elige tus metas →</span></a>
        )}
        {date === today && <GoalsCard compact version={day} />}
        {date === today && <WeekGoalsCard today={today} version={day} />}
        <HabitsCard date={date} steps={day.steps} />
        {date === today && <InstallIosCard dismissible />}

        <NutritionCard day={day} kcalRange={kcalRange} detail={detail} date={date !== today ? date : null}
          onAddWater={() => void addGlass()} onUndoWater={(id) => void undoWater(id)} />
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
                        {!isGentleMode() && <><span class="num">{m.kcal_err != null ? kcalLabel(toRange(m.kcal, m.kcal_err)) : `${m.kcal} kcal`}</span>
                        <span class="muted">·</span></>}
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
          <section id="entrenos" aria-label="Entrenos">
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
                  ? (w.kind === 'swim' ? `${mToSwim(w.distance_m)} ${swimUnit()}` : w.distance_m < 1000 ? `${Math.round(w.distance_m)} m` : `${(w.distance_m / 1000).toFixed(2)} km`)
                  : null;
                return (
                  <li key={w.id} class="workout-row">
                    <div class="workout-main">
                      <span>{label}{w.stroke ? ` (${w.stroke})` : ''}:
                        {dist ? <> <span class="num">{dist}</span> ·</> : null}
                        {' '}<span class="num">{Math.round(w.duration_min)} min</span>
                        {detail && w.rpe ? <> · <Jargon term="RPE" /> <span class="num">{w.rpe}</span></> : null}
                        {w.kcal_net && !isGentleMode() ? <> · <span class="num">{Math.round(w.kcal_net)} kcal</span></> : null}</span>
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
                    <WorkoutSets workoutId={w.id} />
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

        <MedsTodayCard date={date} />
        <div class={day.sleep_night ? 'pillars stacked' : 'pillars'}>
          <TrainingCard
            workouts={day.workouts ?? []}
            plan={plan ? { text: planText, rest: plan.activity === 'descanso', done: planDone } : null}
            suggestion={nextStep.kind === 'entreno' ? null : day.workout_suggestion?.title ?? null}
            href={program ? '/plan' : `/entreno/sugerido${suffix}`}
            onShowWorkouts={() => document.getElementById('entrenos')?.scrollIntoView({ block: 'start' })}
          />
          <RestCard wellness={day.wellness} night={day.sleep_night} energy={energy} detail={detail} suffix={suffix}
            askCheckin={!items.recovery && nextStep.kind !== 'checkin'} />
        </div>

        <details class="more-today">
          <summary>Más de hoy</summary>
          {settled && date === today && <FindingCard today={today} />}
          {goal && (goal.kind === 'steps' || day.sessions_week != null) && (
            <MovementGoalCard goal={goal} steps={day.steps ?? null} activeMin={activeMin} sessionsWeek={day.sessions_week ?? 0} />
          )}
        </details>
        <a class="card week-link" href="/coach"><strong>Preguntar a Tali</strong><span class="muted">Coach IA con tus datos reales →</span></a>
      </div>
      <Vestidor open={dressing} onClose={() => setDressing(false)} />
    </main>
  );
}
