import { aiBlockedMessage } from '../ai-blocked';
import { PLACE_OPTIONS, filterExercises } from '../../shared/exercise-library';
import { isMobility } from '../../shared/exercise-meta';
import { eachHint, eachText, plannedWeight, startingWeight } from '../starting-weight-text';
import { isTimedExercise } from '../../shared/progression';
import { durationError, measuresError, validReps } from '../../shared/workout-limits';
import { CoachReader } from '../components/CoachReader';
import { fmtWeight, weightUnit } from '../../shared/units';
import { getUnits, inputToKgText, mToSwim, swimToM, swimUnit } from '../units';
import { setCelebration } from '../celebrate';
import { planForDate } from '../../shared/training-profile';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { apiJson } from '../api';
import { newId } from '../../shared/ids';
import { estimateSeriesDuration, estimateSwimDuration } from '../../shared/swim';
import { cardioActivity, isCardioExercise, type SuggestedWorkout } from '../../shared/workout-templates';
import { useActionToast } from '../components/ActionToast';
import { AvisoPeso, useLastSets, useUsualWeights } from '../components/AvisoPeso';
import { EffortPicker } from '../components/EffortPicker';
import { OwnExerciseForm } from '../components/OwnExercises';
import { ExerciseImages } from '../components/ExerciseImages';
import { IconBack, IconCamera, IconWifiOff } from '../components/Icons';
import { compressScreenshot } from '../image';
import { ACTIVITY_LABEL, deviceMetricItems, rpeFromTe, type DeviceMetrics } from '../../shared/workout-metrics';
import { addDays, formatShortDateEs } from '../../shared/dates';
import { localAutoBase } from '../local-context';
import { queryDate, todayLocal } from '../today';
import { cachedTrainingProfile } from '../training-profile';
import { allowedPlaces } from '../../shared/training-profile';
import { isDetailMode } from '../detail-mode';
import { navigateBack } from '../back';
import { nearestEffort, playerSteps, type TimedBlock } from '../rutina-player';

type Kind = 'rapida' | 'series' | 'gym' | 'casa' | 'otro';
type OtherActivity = 'caminata' | 'carrera' | 'bici' | 'futbol' | 'cardio' | 'otro';
/** Respuesta de /api/workouts/parse-screenshot. */
type ParsedWorkout = {
  activity: string | null;
  date: string | null;
  start_time: string | null;
  duration_min: number | null;
  distance_m: number | null;
  kcal_device: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  steps: number | null;
  avg_cadence_spm: number | null;
  ascent_m: number | null;
  descent_m: number | null;
  aerobic_te: number | null;
  anaerobic_te: number | null;
  vo2max: number | null;
  recovery_h: number | null;
  hr_zones: number[] | null;
  swolf: number | null;
  stroke: string | null;
  note: string | null;
  error?: 'no_entendido';
};
/** Datos del reloj que no tienen campo propio en el formulario. */
type Watch = Pick<
  DeviceMetrics,
  | 'max_hr'
  | 'steps'
  | 'avg_cadence_spm'
  | 'ascent_m'
  | 'descent_m'
  | 'aerobic_te'
  | 'anaerobic_te'
  | 'vo2max'
  | 'recovery_h'
> & { hr_zones?: number[] | null };
const OTHER_ACTIVITIES: OtherActivity[] = ['caminata', 'carrera', 'bici', 'futbol', 'cardio', 'otro'];
type SwimSet = {
  reps: string;
  laps: string;
  stroke: string;
  rest_s: number | null;
  block: string;
  send_off: string;
  equipment: string[];
  /** Metros por repetición si la serie vino en metros (sugerencia, entrenador, botones): si cambia la alberca, cambian los largos. */
  m?: number;
};
type Exercise = { id: string; name: string; muscle_groups: string[]; place?: string | null; images?: string[] };
/** Con `block`, la fila es cronometrada: usa `seconds`, o `minutes` si es cardio elegido a mano, y no lleva reps, peso ni RIR. */
type GymSet = {
  exercise_id: string;
  name: string;
  images: string[];
  reps: string;
  weight_kg: string;
  rir: string;
  block?: TimedBlock;
  seconds?: string;
  minutes?: string;
  rounds?: number;
  weight_hint?: string;
};

const EX_PAGE = 24;
const KINDS: Kind[] = ['rapida', 'series', 'gym', 'casa', 'otro'];
const EMPTY_FORM = {
  duration: '',
  moving: '',
  rounds: '',
  laps: '',
  meters: '',
  hr: '',
  swolf: '',
  kcal: '',
  stroke: 'crol',
  notes: '',
};

/** Una fila cuenta si tiene repeticiones, segundos o minutos. */
const counts = (g: GymSet) => Number(g.minutes ?? (g.block ? g.seconds : g.reps)) > 0;
/** Fila vacía de un ejercicio recién elegido. El cardio va en minutos. */
const rowFor = (x: Exercise): GymSet => ({
  exercise_id: x.id,
  name: x.name,
  images: x.images ?? [],
  reps: '',
  weight_kg: '',
  rir: '',
  ...(isCardioExercise(x) ? { block: 'cardio' as const, minutes: '' } : {}),
});
/** Lo que cabe en una serie de cardio guardada; lo que pase va en la siguiente. */
const CARDIO_ROW_S = 3600;
const MAX_CARDIO_MIN = 600;
const cardioRows = (minutes: string): number[] => {
  const total = Math.max(1, Math.round(Number(minutes))) * 60;
  return Array.from({ length: Math.ceil(total / CARDIO_ROW_S) }, (_, i) =>
    Math.min(CARDIO_ROW_S, total - i * CARDIO_ROW_S),
  );
};

/** Lo escrito y aún no guardado: volver atrás o que Android cierre la app no lo borra. Cada registro abierto tiene el suyo. */
const DRAFT_KEY = 'brazada.workout_form_draft';
const MAX_DRAFTS = 5;
type FormDraft = {
  id: string;
  day: string;
  src: string;
  units: string;
  pool: number;
  kind: Kind;
  activity: OtherActivity;
  f: typeof EMPTY_FORM;
  km: string;
  /** Se escribieron metros y no largos: al cambiar de alberca, mandan los metros. */
  byMeters: boolean;
  rpe: number | null;
  sets: SwimSet[];
  gym: GymSet[];
  date: string;
  watch: Watch | null;
  parsed: ParsedWorkout | null;
  /** Máquina de cardio de la que se abrió el registro. */
  machine?: string | null;
};
const validDraft = (d: FormDraft | null): d is FormDraft =>
  !!d &&
  typeof d.id === 'string' &&
  KINDS.includes(d.kind) &&
  Array.isArray(d.sets) &&
  Array.isArray(d.gym) &&
  !!d.f &&
  typeof d.f === 'object';
/** Del más reciente al más antiguo. */
function readFormDrafts(): FormDraft[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter(validDraft) : [];
  } catch {
    return [];
  }
}
function putFormDraft(id: string, d: FormDraft | null): void {
  const list = [...(d ? [d] : []), ...readFormDrafts().filter((x) => x.id !== id)].slice(0, MAX_DRAFTS);
  try {
    if (list.length) localStorage.setItem(DRAFT_KEY, JSON.stringify(list));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* sin almacenamiento */
  }
}

/** Nombre de la rutina de la que viene el registro. */
function draftTitle(src: string): string | null {
  if (!src.startsWith('draft:')) return null;
  try {
    return String((JSON.parse(src.slice(6)) as SuggestedWorkout).title ?? '').slice(0, 120) || null;
  } catch {
    return null;
  }
}

const isEmptyDraft = (d: FormDraft): boolean => {
  const { stroke: _s, ...typed } = d.f;
  return !d.sets.length && !d.gym.length && !d.km && !d.watch && Object.values(typed).every((v) => !v.trim());
};

const STROKES = ['crol', 'dorso', 'pecho', 'mariposa', 'combinado', 'patada', 'pull', 'libre'];
const BLOCKS = ['calentamiento', 'tecnica', 'principal', 'afloje'];
const EQUIPMENT = ['aletas', 'paletas', 'pull_buoy', 'snorkel'];
const RESTS = [10, 15, 20, 30, 60];
/** Series comunes en metros: [reps, metros por repetición]. */
const PRESETS: [number, number][] = [
  [8, 25],
  [4, 50],
  [8, 50],
  [6, 100],
  [10, 100],
  [4, 200],
];

export const seriesMeters = (reps: number, laps: number, pool: number) => (reps || 0) * (laps || 0) * pool;
export const totalDistance = (sets: { reps: number; distance_m: number }[]) =>
  sets.reduce((s, x) => s + (x.reps || 0) * (x.distance_m || 0), 0);

const n = (v: string) => (v.trim() === '' ? null : Number(v));
const round1 = (v: number) => Math.round(v * 10) / 10;
const emptySet = (reps = '', laps = ''): SwimSet => ({
  reps,
  laps,
  stroke: 'crol',
  rest_s: null,
  block: 'principal',
  send_off: '',
  equipment: [],
});
const restLabel = (s: number) => (s >= 60 ? `${s / 60} min` : `${s} s`);

/** "2:10" o "130" → segundos. */
function seconds(v: string): number | null {
  if (!v.trim()) return null;
  const [m, s] = v.split(':');
  return s === undefined ? Number(m) : Number(m) * 60 + Number(s);
}

function formatMMSS(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

async function searchLocalExercises(q: string, place: string): Promise<Exercise[]> {
  const rows = (await localDb.exercises.toArray()) as unknown as (Exercise & {
    place: string | null;
    archived?: boolean;
  })[];
  return filterExercises(
    rows.filter((x) => !x.archived),
    { q, place },
  );
}

function isCoachDay(date: string): boolean {
  const tp = cachedTrainingProfile();
  if (!tp) return false;
  const plan = planForDate(tp, date);
  return plan.activity === 'natacion' && plan.coach;
}

/** Sin nada pedido en la URL, abre en lo que toca hoy o, en descanso, en la primera actividad de la persona. */
function usualKind(date: string): { kind: Kind; activity?: OtherActivity } {
  const tp = cachedTrainingProfile();
  if (!tp?.week?.length) return { kind: 'rapida' };
  const today = planForDate(tp, date).activity;
  const act = today !== 'descanso' ? today : tp.activities[0];
  if (act === 'gimnasio') return { kind: 'gym' };
  if (act === 'casa') return { kind: 'casa' };
  if (act && (OTHER_ACTIVITIES as string[]).includes(act)) return { kind: 'otro', activity: act as OtherActivity };
  return { kind: 'rapida' };
}

export function NuevoEntreno({ onDone }: { onDone?: () => void }) {
  const [round, setRound] = useState(0);
  return (
    <EntrenoForm
      key={round}
      onDone={onDone}
      onRestart={(id) => {
        putFormDraft(id, null);
        setRound(round + 1);
      }}
    />
  );
}

function EntrenoForm({ onDone = () => {}, onRestart }: { onDone?: () => void; onRestart: (draftId: string) => void }) {
  const initParams = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  const isDraftInit = initParams?.get('draft') === '1';
  const initTab = !isDraftInit ? initParams?.get('tab') : null;
  const initDur = !isDraftInit ? initParams?.get('dur') : null;
  const [usual] = useState(
    () =>
      (isDraftInit ? { kind: 'rapida' as Kind } : usualKind(queryDate() ?? todayLocal())) as ReturnType<
        typeof usualKind
      >,
  );
  const [kind, setKind] = useState<Kind>(
    initTab === 'gym'
      ? 'gym'
      : initTab === 'casa'
        ? 'casa'
        : initTab === 'caminata' || initTab === 'otro'
          ? 'otro'
          : initTab
            ? 'rapida'
            : usual.kind,
  );
  const [pool, setPool] = useState(25);
  const [f, setF] = useState({
    ...EMPTY_FORM,
    duration: initDur && Number(initDur) > 0 ? initDur : '',
  });
  const [byMeters, setByMeters] = useState(false);
  const [rpe, setRpe] = useState<number | null>(null);
  const [sets, setSets] = useState<SwimSet[]>([]);
  const [gym, setGym] = useState<GymSet[]>([]);
  const [exQ, setExQ] = useState('');
  const [exLimit, setExLimit] = useState(EX_PAGE);
  const [creating, setCreating] = useState(false);
  const [place, setPlace] = useState('');
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [exOffline, setExOffline] = useState(false);
  const [fromDraft, setFromDraft] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Dos toques seguidos llegan antes de que el botón se vea apagado. */
  const saving = useRef(false);
  const saved = useRef(false);
  const leaveOut = useRef(false);
  /** Lo que puso la sugerencia: mientras siga igual, no lo escribió la persona. */
  const prefilled = useRef<{ gym?: GymSet[]; duration?: string }>({});
  const [recovered, setRecovered] = useState(false);
  /** Solo se guarda borrador de lo que la persona tocó, no de lo que venía prellenado. */
  const touched = useRef(false);
  const touch = () => {
    touched.current = true;
  };
  const [day] = useState(() => queryDate() ?? todayLocal());
  const src = useRef('');
  const draftId = useRef(newId());
  const initAct =
    initTab === 'otro' && (OTHER_ACTIVITIES as string[]).includes(initParams?.get('act') ?? '')
      ? (initParams!.get('act') as OtherActivity)
      : (!initTab && usual.activity) || 'caminata';
  const [activity, setActivity] = useState<OtherActivity>(initAct);
  const [km, setKm] = useState('');
  const [machine, setMachine] = useState<string | null>(null);
  const [date, setDate] = useState(() => queryDate() ?? todayLocal());
  const [watch, setWatch] = useState<Watch | null>(null);
  const [shot, setShot] = useState<{
    url: string | null;
    busy: '' | 'preparando' | 'leyendo';
    error: string;
    parsed: ParsedWorkout | null;
  }>({ url: null, busy: '', error: '', parsed: null });
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  // De inmediato tras pintar: con useEffect, volver atrás enseguida perdería lo último escrito.
  useLayoutEffect(() => {
    if (!touched.current || saved.current) return;
    const d: FormDraft = {
      id: draftId.current,
      day,
      src: src.current,
      units: getUnits(),
      pool,
      kind,
      activity,
      f,
      km,
      byMeters,
      rpe,
      sets,
      gym,
      date,
      watch,
      parsed: shot.parsed,
      machine,
    };
    putFormDraft(d.id, isEmptyDraft(d) ? null : d);
  }, [pool, kind, activity, f, km, byMeters, rpe, sets, gym, date, watch, shot.parsed, machine]);

  function restore(d: FormDraft, poolLen: number) {
    const m = Number(d.f.meters),
      laps = Number(d.f.laps);
    const swimF =
      d.pool === poolLen
        ? {}
        : d.byMeters && m > 0
          ? { laps: String(Math.round(m / poolLen)), rounds: String(round1(m / (poolLen * 2))) }
          : laps > 0
            ? { meters: String(Math.round(laps * poolLen)) }
            : {};
    setKind(d.kind);
    setActivity(d.activity);
    setF({ ...EMPTY_FORM, ...d.f, ...swimF });
    setKm(d.km ?? '');
    setByMeters(Boolean(d.byMeters));
    setRpe(d.rpe ?? null);
    setGym(d.gym);
    setDate(d.date ?? day);
    setWatch(d.watch ?? null);
    setMachine(d.machine ?? null);
    setSets(
      d.pool === poolLen
        ? d.sets
        : d.sets.map((x) => (x.m ? { ...x, laps: String(Math.max(1, Math.round(x.m / poolLen))) } : x)),
    );
    if (d.parsed) setShot({ url: null, busy: '', error: '', parsed: d.parsed });
    draftId.current = d.id;
    touch();
    setRecovered(true);
  }

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    void (async () => {
      const p = await localDb.table('profile').get('profile');
      const poolLen = p?.pool_length_m === 50 ? 50 : 25;
      if (p?.pool_length_m) setPool(poolLen);

      const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
      const pickedId = params?.get('ejercicio');
      const suggested =
        params?.get('draft') === '1'
          ? ((await localDb.meta.get('workout_draft'))?.value as { workout?: SuggestedWorkout } | undefined)?.workout
          : undefined;
      const picked = pickedId
        ? ((await localDb.exercises.get(pickedId)) as unknown as Exercise | undefined)
        : undefined;
      // El cardio se registra en minutos, no en series: también si el enlace viene de una versión anterior.
      const cardio = picked && isCardioExercise(picked) ? picked : undefined;
      src.current = cardio
        ? `cardio:${cardio.id}`
        : suggested
          ? `draft:${JSON.stringify(suggested)}`
          : ['tab', 'act', 'dur'].map((k) => params?.get(k) ?? '').join('|');
      const tabParam = params?.get('tab');
      const actParam = params?.get('act');
      const matches = (d: FormDraft) =>
        cardio
          ? d.src === src.current && d.kind === 'otro'
          : suggested
            ? d.src === src.current
            : pickedId
              ? d.kind === 'gym' || d.kind === 'casa'
              : d.src === src.current ||
                src.current === '||' ||
                (!params?.get('dur') && tabParam === d.kind && (!actParam || actParam === d.activity));
      const pending = touched.current
        ? undefined
        : readFormDrafts().find((d) => d.day === day && d.units === getUnits() && matches(d));
      if (pending) {
        restore(pending, poolLen);
        // El origen se conserva: volver desde la misma sugerencia debe reconocerlo.
        src.current = pending.src;
        setFromDraft(Boolean(suggested));
        const extra = cardio ? undefined : picked;
        if (extra && !pending.gym.some((g) => g.exercise_id === extra.id)) {
          setGym([...pending.gym, rowFor(extra)]);
        }
        return;
      }
      if (params?.get('draft') !== '1') {
        const tab = params?.get('tab');
        if (tab === 'gym') setKind('gym');
        else if (tab === 'casa') setKind('casa');
        else if (tab === 'caminata') {
          setKind('otro');
          setActivity('caminata');
        } else if (tab === 'otro') {
          const act = params?.get('act');
          setKind('otro');
          if (act && (OTHER_ACTIVITIES as string[]).includes(act)) setActivity(act as OtherActivity);
        }
        // Desde la ficha de un ejercicio: entra ya con su primera serie.
        const ex = picked;
        if (cardio) {
          setKind('otro');
          setActivity(cardioActivity(cardio.id));
          setMachine(cardio.name);
        } else if (ex) setGym([rowFor(ex)]);
        if (!tab && !pickedId && !cachedTrainingProfile()?.activities.length) {
          const since = addDays(day, -28);
          const recent = (await localDb.table('workout').toArray()).filter(
            (w) => !w.deleted_at && String(w.local_date) >= since && String(w.local_date) <= day,
          );
          const usually = localAutoBase(p, recent);
          if (usually !== 'swim' && !touched.current)
            setKind((cur) => (cur !== 'rapida' ? cur : usually === 'gym' ? 'gym' : 'otro'));
        }
        const dur = params?.get('dur');
        if (dur && Number(dur) > 0) setF((cur) => ({ ...cur, duration: dur }));
        return;
      }
      const w = suggested;
      if (!w) return;

      setRpe(nearestEffort(w.target_rpe));
      if (w.kind === 'swim' && w.swim_blocks?.length) {
        const mainBlock = w.swim_blocks.find((b) => b.block === 'principal') ?? w.swim_blocks[0];
        setKind('series');
        setSets(
          w.swim_blocks.map((b) => ({
            reps: String(b.reps),
            laps: String(Math.max(1, Math.round(b.distance_m / poolLen))),
            m: b.distance_m,
            stroke: b.stroke,
            rest_s: b.rest_s,
            block: b.block,
            send_off: b.send_off_s ? formatMMSS(b.send_off_s) : '',
            equipment: [...b.equipment],
          })),
        );
        setF((cur) => ({ ...cur, stroke: mainBlock?.stroke ?? 'crol' }));
        setFromDraft(true);
      } else if (w.kind === 'gym' && w.gym_exercises?.length) {
        setKind(w.activity === 'casa' ? 'casa' : 'gym');
        const expanded: GymSet[] = [];
        for (const ex of playerSteps(w)) {
          for (let i = 0; i < ex.sets; i++) {
            expanded.push({
              exercise_id: ex.exercise_id,
              name: ex.name,
              images: ex.images ?? [],
              reps: String(ex.reps),
              weight_kg: ex.weight_kg != null ? plannedWeight({ ...ex, weight_kg: ex.weight_kg }) : '',
              rir: '',
              // Solo como ayuda: aquí se guardan todas las series juntas y una estimación no debe entrar sin escribirla.
              weight_hint: ex.weight_kg == null ? startingWeight(ex)?.short : undefined,
              ...(ex.block
                ? {
                    reps: '',
                    block: ex.block,
                    seconds: String(ex.reps),
                    ...(ex.block === 'cardio' ? { rounds: ex.sets } : {}),
                  }
                : {}),
            });
          }
        }
        prefilled.current = { gym: expanded, duration: String(w.estimated_duration_min) };
        setGym(expanded);
        setF((cur) => ({ ...cur, duration: String(w.estimated_duration_min) }));
        setFromDraft(true);
      }
    })();
  }, []);
  const usualKg = useUsualWeights(gym.map((g) => g.exercise_id));
  const lastTime = useLastSets(
    gym.filter((g) => !g.block).map((g) => g.exercise_id),
    date,
  );
  const toast = useActionToast();
  const rowsRef = useRef<HTMLDivElement>(null);
  const picked = useRef(false);
  /** Lo elegido queda listo para escribir: la lista de ejercicios es larga y la fila nueva quedaría fuera de la vista. */
  const addRow = (x: Exercise) => {
    picked.current = true;
    setGym((cur) => [...cur, rowFor(x)]);
  };
  useLayoutEffect(() => {
    if (!picked.current) return;
    picked.current = false;
    const row = rowsRef.current?.querySelector('fieldset:last-of-type');
    row?.querySelector('input')?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: 'center' });
  }, [gym]);
  const lastText = (g: GymSet): string | null => {
    const l = lastTime.get(g.exercise_id);
    if (!l) return null;
    const secs = isTimedExercise({ id: g.exercise_id, name: g.name });
    return `La vez pasada (${formatShortDateEs(l.date)}): ${l.reps} ${secs ? 's' : l.reps === 1 ? 'rep' : 'reps'}${l.weight_kg ? ` con ${fmtWeight(l.weight_kg, getUnits())}` : ''}`;
  };
  const removeRow = (i: number) => {
    const g = gym[i]!;
    setGym(gym.filter((_, j) => j !== i));
    toast.show('Serie quitada.', () => setGym((cur) => [...cur.slice(0, i), g, ...cur.slice(i)]));
  };
  const cachedTp = cachedTrainingProfile();
  const homeAllowed = cachedTp?.activities.includes('casa') ? allowedPlaces(cachedTp, 'casa') : null;
  const placeOptions: [string, string][] =
    kind === 'casa'
      ? [
          ['', homeAllowed ? 'Mi equipo' : 'Todos'],
          ...PLACE_OPTIONS.filter(([v]) => v !== '' && v !== 'gimnasio' && (!homeAllowed || homeAllowed.has(v))),
        ]
      : PLACE_OPTIONS;
  const effectivePlace = placeOptions.some(([v]) => v === place) ? place : '';

  const exCacheRef = useRef<Map<string, Exercise[]>>(new Map());

  useEffect(() => {
    if (kind !== 'gym' && kind !== 'casa') return;
    let active = true;
    const filterForHome = (list: Exercise[]) =>
      kind === 'casa' && !effectivePlace && homeAllowed ? list.filter((x) => homeAllowed.has(x.place ?? 'casa')) : list;
    const normQ = exQ.trim().replace(/\s+/g, ' ').toLowerCase();
    const cacheKey = `${effectivePlace}|${normQ}`;
    const cached = exCacheRef.current.get(cacheKey);
    if (cached) {
      setExercises(filterForHome(cached));
      setExOffline(false);
      return;
    }
    const timer = setTimeout(() => {
      apiJson<Exercise[]>(
        `/api/exercises?q=${encodeURIComponent(normQ)}${effectivePlace ? `&place=${effectivePlace}` : ''}`,
      )
        .then(async (list) => {
          exCacheRef.current.set(cacheKey, list);
          if (list.length) await localDb.exercises.bulkPut(list.map((x) => ({ ...x })));
          if (active) {
            setExercises(filterForHome(list));
            setExOffline(false);
          }
        })
        .catch(async () => {
          const local = await searchLocalExercises(normQ, effectivePlace);
          if (active) {
            setExercises(filterForHome(local));
            setExOffline(true);
          }
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [kind, exQ, effectivePlace]);

  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  const setRounds = (v: string) => {
    setByMeters(false);
    if (v.trim() === '') {
      setF({ ...f, rounds: '', laps: '', meters: '' });
      return;
    }
    const r = Number(v);
    setF({ ...f, rounds: v, laps: String(round1(r * 2)), meters: String(Math.round(r * 2 * pool)) });
  };
  const setLaps = (v: string) => {
    setByMeters(false);
    if (v.trim() === '') {
      setF({ ...f, rounds: '', laps: '', meters: '' });
      return;
    }
    const l = Number(v);
    setF({ ...f, laps: v, rounds: String(round1(l / 2)), meters: String(Math.round(l * pool)) });
  };
  const setMeters = (v: string) => {
    setByMeters(true);
    if (v.trim() === '') {
      setF({ ...f, rounds: '', laps: '', meters: '' });
      return;
    }
    const m = Number(v);
    setF({ ...f, meters: v, laps: String(Math.round(m / pool)), rounds: String(round1(m / (pool * 2))) });
  };
  const setsDistance = sets.reduce((s, x) => s + seriesMeters(Number(x.reps), Number(x.laps), pool), 0);
  const est =
    kind === 'rapida'
      ? estimateSwimDuration({ distanceM: Number(f.meters), stroke: f.stroke, rpe })
      : kind === 'series'
        ? estimateSeriesDuration(
            sets.map((s) => ({
              reps: Number(s.reps),
              distanceM: Number(s.laps) * pool,
              stroke: s.stroke,
              restS: s.rest_s,
              sendOffS: seconds(s.send_off),
            })),
            rpe,
          )
        : null;
  const updSet = (i: number, patch: Partial<SwimSet>) =>
    setSets(sets.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const updGym = (i: number, patch: Partial<GymSet>) => setGym(gym.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const isGym = kind === 'gym' || kind === 'casa';
  const emptyRows = gym.filter((g) => !counts(g)).length;
  const emptyCardio = gym.some((g) => g.minutes != null && !counts(g));
  const presets = PRESETS.filter(([, m]) => m % pool === 0);

  async function submit(e: Event) {
    e.preventDefault();
    if (saving.current) return;
    setError('');
    const hasTypedDur = f.duration.trim() !== '';
    const typedDur = n(f.duration);
    if (hasTypedDur && (!typedDur || typedDur <= 0)) {
      setError('Escribe cuántos minutos duró el entreno.');
      return;
    }
    const typedMov = kind === 'rapida' || kind === 'series' ? n(f.moving) : null;
    const done = isGym ? gym.filter(counts) : [];
    // Solo cardio, aunque se eligiera entre los ejercicios: es un entreno de cardio y no una sesión de pesas.
    const solo = done.length > 0 && gym.every((g) => g.minutes != null);
    const soloMin = solo ? done.reduce((a, g) => a + Number(g.minutes), 0) : 0;
    if (
      solo &&
      hasTypedDur &&
      f.duration !== prefilled.current.duration &&
      Math.round(typedDur!) !== Math.round(soloMin)
    ) {
      setError(`Pusiste ${typedDur} min de duración y ${soloMin} min de cardio. Deja el mismo número en los dos.`);
      return;
    }
    const duration = solo
      ? soloMin
      : hasTypedDur
        ? typedDur!
        : typedMov && typedMov > 0
          ? typedMov
          : (est?.durationMin ?? null);
    if (!duration || duration <= 0) {
      setError(
        kind === 'rapida'
          ? 'Escribe los minutos o las vueltas/largos que nadaste.'
          : kind === 'series'
            ? 'Escribe los minutos o agrega al menos una serie.'
            : 'Escribe cuántos minutos duró el entreno.',
      );
      return;
    }
    if (rpe == null) {
      setError('Elige qué tan duro fue.');
      return;
    }
    const outOfRange =
      durationError(duration) ||
      measuresError({
        hr: n(f.hr),
        swolf: kind === 'rapida' || kind === 'series' ? n(f.swolf) : null,
        kcal: n(f.kcal),
        meters: kind === 'rapida' ? n(f.meters) : kind === 'otro' ? (n(km) ?? 0) * 1000 : null,
      });
    if (outOfRange) {
      setError(outOfRange);
      return;
    }
    // El servidor rechazaría estas series: mejor decirlo aquí, con la pantalla abierta.
    if (isGym && gym.some((g) => !g.block && counts(g) && !validReps(Number(g.reps)))) {
      setError('Las repeticiones van de 1 a 1000, sin decimales.');
      return;
    }
    if (isGym && gym.some((g) => !g.block && counts(g) && (n(inputToKgText(g.weight_kg)) ?? 0) > 1000)) {
      setError(`El peso máximo es ${fmtWeight(1000, getUnits())}.`);
      return;
    }
    if (done.some((g) => g.minutes != null && Number(g.minutes) > MAX_CARDIO_MIN)) {
      setError(`El cardio va de 1 a ${MAX_CARDIO_MIN} minutos.`);
      return;
    }
    // Las series escritas en «Ejercicios» no se guardan desde otra pestaña: se dice una vez antes de dejarlas fuera.
    if (!isGym && gym !== prefilled.current.gym && gym.some(counts) && !leaveOut.current) {
      leaveOut.current = true;
      setError(
        'Tienes series de ejercicios escritas que aquí no se guardan. Guárdalas primero desde «Ejercicios», o toca Guardar otra vez para dejarlas fuera.',
      );
      return;
    }
    const id = newId();
    const machines = [...new Map(done.map((g) => [g.exercise_id, g.name]))];
    const soloActivity = !solo ? null : machines.length === 1 ? cardioActivity(machines[0]![0]) : 'cardio';
    const title = solo
      ? soloActivity === 'cardio'
        ? machines
            .map(([, name]) => name)
            .join(' y ')
            .slice(0, 120)
        : null
      : kind === 'otro' && activity === 'cardio' && machine
        ? machine.slice(0, 120)
        : draftTitle(src.current);
    const swim = kind === 'rapida' || kind === 'series';
    const kmNum = n(km);
    const metersN = n(f.meters);
    const distance =
      kind === 'series'
        ? setsDistance
          ? swimToM(setsDistance)
          : null
        : kind === 'otro'
          ? kmNum
            ? Math.round(kmNum * 1000)
            : null
          : metersN == null
            ? null
            : swimToM(metersN);
    saving.current = true;
    setBusy(true);
    try {
      // Una sola transacción: si algo falla no queda un entreno a medias ni se duplica al reintentar.
      await localDb.transaction(
        'rw',
        [localDb.table('workout'), localDb.table('swim_set'), localDb.table('gym_set'), localDb.outbox, localDb.meta],
        async () => {
          await save('workout', {
            id,
            local_date: date,
            started_at: null,
            kind: swim ? 'swim' : isGym && !solo ? 'gym' : 'other',
            activity:
              soloActivity ?? (swim ? 'natacion' : kind === 'casa' ? 'casa' : kind === 'gym' ? 'fuerza' : activity),
            stroke: swim ? f.stroke : null,
            duration_min: duration,
            moving_min: swim ? typedMov : null,
            distance_m: isGym ? null : distance,
            avg_hr: n(f.hr),
            swolf: swim ? n(f.swolf) : null,
            kcal_device: n(f.kcal),
            rpe,
            title,
            notes: f.notes.trim() && f.notes !== title ? f.notes : null,
            source: watch ? 'screenshot' : 'manual',
            ...(watch ? { ...watch, hr_zones: watch.hr_zones ? JSON.stringify(watch.hr_zones) : null } : {}),
          });
          if (kind === 'series') {
            let ord = 0;
            for (const s of sets) {
              if (!(Number(s.reps) > 0) || !(Number(s.laps) > 0)) continue;
              await save('swim_set', {
                id: newId(),
                workout_id: id,
                ord: ++ord,
                block: s.block,
                reps: Number(s.reps),
                distance_m: swimToM(Number(s.laps) * pool),
                stroke: s.stroke,
                rest_s: s.rest_s,
                send_off_s: seconds(s.send_off),
                equipment: s.equipment.length ? JSON.stringify(s.equipment) : null,
              });
            }
          }
          if (isGym && !solo) {
            let ord = 0;
            for (const g of gym.filter(counts)) {
              if (g.block) {
                const rows =
                  g.minutes != null ? cardioRows(g.minutes) : [Math.min(3600, Math.round(Number(g.seconds) || 0))];
                for (const s of rows) {
                  if (!(s > 0)) continue;
                  await save('gym_set', {
                    id: newId(),
                    workout_id: id,
                    ord: ++ord,
                    exercise_id: g.exercise_id,
                    reps: null,
                    weight_kg: null,
                    rir: null,
                    block: g.block,
                    duration_s: s,
                    ...(g.rounds ? { rounds: g.rounds } : {}),
                  });
                }
                continue;
              }
              await save('gym_set', {
                id: newId(),
                workout_id: id,
                ord: ++ord,
                exercise_id: g.exercise_id,
                reps: n(g.reps),
                weight_kg: n(inputToKgText(g.weight_kg)),
                rir: n(g.rir),
              });
            }
          }
          if (fromDraft) await localDb.meta.delete('workout_draft');
        },
      );
    } catch {
      setError('No se pudo guardar el entreno. Intenta de nuevo.');
      saving.current = false;
      setBusy(false);
      return;
    }
    saved.current = true;
    putFormDraft(draftId.current, null);
    void syncNow().catch(() => undefined);
    setCelebration('workout');
    onDone();
  }

  async function analyzeShot(url: string) {
    setShot((s) => ({ ...s, busy: 'leyendo', error: '', parsed: null }));
    try {
      const r = await apiJson<ParsedWorkout>('/api/workouts/parse-screenshot', {
        method: 'POST',
        body: JSON.stringify({ image: url }),
      });
      if (r.error === 'no_entendido') {
        setShot((s) => ({
          ...s,
          busy: '',
          error: r.note || 'No pudimos leer el entreno en esa captura. Prueba con otra o llénalo a mano.',
        }));
        return;
      }
      applyParsed(r);
      setShot((s) => ({ ...s, busy: '', parsed: r }));
    } catch (err) {
      const status = (err as { status?: number }).status;
      setShot((s) => ({
        ...s,
        busy: '',
        error:
          aiBlockedMessage(err) ??
          (status === 429
            ? 'Llegaste al límite de lecturas con IA de hoy. Llena el entreno a mano.'
            : 'La lectura de la captura necesita conexión. Puedes llenarlo a mano.'),
      }));
    }
  }

  function applyParsed(r: ParsedWorkout) {
    touch();
    if (r.distance_m) setByMeters(true);
    const str = (v: number | null | undefined) => (v == null ? '' : String(v));
    const dur = r.duration_min != null ? String(Math.round(r.duration_min)) : '';
    if (r.activity === 'natacion') {
      setKind('rapida');
      const m = r.distance_m;
      setF((cur) => ({
        ...cur,
        duration: dur || cur.duration,
        hr: str(r.avg_hr) || cur.hr,
        kcal: str(r.kcal_device) || cur.kcal,
        swolf: str(r.swolf) || cur.swolf,
        stroke: r.stroke ?? cur.stroke,
        ...(m
          ? (() => {
              const sm = mToSwim(m);
              return {
                meters: String(sm),
                laps: String(Math.round(sm / pool)),
                rounds: String(round1(sm / (pool * 2))),
              };
            })()
          : {}),
      }));
    } else {
      setKind(r.activity === 'fuerza' ? 'gym' : 'otro');
      // El lector no conoce las máquinas y responde «otro»: se queda la que la persona abrió.
      const vague = !r.activity || r.activity === 'otro';
      if (r.activity && r.activity !== 'fuerza' && !(vague && machine)) setActivity(r.activity as OtherActivity);
      if (r.distance_m) setKm(String(Math.round(r.distance_m) / 1000));
      setF((cur) => ({
        ...cur,
        duration: dur || cur.duration,
        hr: str(r.avg_hr) || cur.hr,
        kcal: str(r.kcal_device) || cur.kcal,
      }));
    }
    setWatch({
      max_hr: r.max_hr,
      steps: r.steps,
      avg_cadence_spm: r.avg_cadence_spm,
      ascent_m: r.ascent_m,
      descent_m: r.descent_m,
      aerobic_te: r.aerobic_te,
      anaerobic_te: r.anaerobic_te,
      vo2max: r.vo2max,
      recovery_h: r.recovery_h,
      hr_zones: r.hr_zones,
    });
    const suggested = rpeFromTe(r.aerobic_te, r.anaerobic_te);
    if (suggested != null && rpe == null) setRpe(nearestEffort(suggested));
  }

  async function onPickShot(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    setShot({ url: null, busy: 'preparando', error: '', parsed: null });
    let url: string;
    try {
      url = await compressScreenshot(file);
    } catch (err) {
      setShot({
        url: null,
        busy: '',
        error: err instanceof Error && err.message ? err.message : 'No pudimos preparar la imagen.',
        parsed: null,
      });
      return;
    }
    setShot({ url, busy: '', error: '', parsed: null });
    if (isOnline) await analyzeShot(url);
  }

  function clearShot() {
    setShot({ url: null, busy: '', error: '', parsed: null });
    setWatch(null);
  }

  const tabs: [Kind, string][] = [
    ['rapida', 'Natación'],
    ['series', 'Series'],
    ['gym', 'Ejercicios'],
    ['casa', 'En casa'],
    ['otro', 'Otro'],
  ];
  const d = queryDate();
  const backHref = d ? `/?date=${d}` : '/';
  const detail = isDetailMode();
  const shotActive = Boolean(shot.url || shot.busy || shot.error || shot.parsed);

  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={() => navigateBack(backHref)} aria-label="Volver">
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>Nuevo entreno</h1>
          {(kind === 'rapida' || kind === 'series') && (
            <p class="subbar-sub">
              Alberca de {pool} {swimUnit()} · <a href="/perfil/cuerpo">Cambiar</a>
            </p>
          )}
        </div>
      </header>

      <details class="more" open={shotActive}>
        <summary>Subir captura del reloj (opcional)</summary>
        <div class="photo-drop">
          <div class="photo-drop-head">
            <IconCamera size={20} />
            <label for="workout-shot">Subir captura del reloj (Huawei Health, opcional)</label>
          </div>
          <input
            id="workout-shot"
            type="file"
            accept="image/*"
            onChange={onPickShot}
            disabled={!isOnline || shot.busy !== ''}
          />
        </div>
        {!isOnline && (
          <p class="banner offline">
            <IconWifiOff size={18} />
            <span>Sin conexión: la lectura de captura necesita red; puedes llenarlo a mano.</span>
          </p>
        )}
        {shot.url && (
          <div class="photo-preview sleep-preview">
            <img src={shot.url} alt="Captura del resumen del entreno" />
            <div class="item-row">
              <button type="button" class="link alert" onClick={clearShot}>
                Quitar captura
              </button>
              {shot.error && isOnline && !shot.busy && (
                <button type="button" class="link" onClick={() => void analyzeShot(shot.url!)}>
                  Reintentar
                </button>
              )}
            </div>
          </div>
        )}
        {!shot.url && shot.parsed && (
          <button type="button" class="link alert" onClick={clearShot}>
            Quitar captura
          </button>
        )}
        {shot.busy && (
          <p class="muted field-hint" role="status">
            {shot.busy === 'preparando' ? 'Preparando captura…' : 'Leyendo el entreno…'}
          </p>
        )}
        {shot.error && (
          <p class="error" role="alert">
            {shot.error}
          </p>
        )}
        {shot.parsed && (
          <div class="estimate-pill sleep-extracted" role="status">
            <p>
              <strong>Detectado:</strong> {ACTIVITY_LABEL[shot.parsed.activity ?? 'otro']}
              {shot.parsed.start_time ? (
                <>
                  {' '}
                  · inicio <span class="num">{shot.parsed.start_time}</span>
                </>
              ) : null}
            </p>
            {watch && (
              <p class="sleep-stages">
                {deviceMetricItems({ ...watch, hr_zones: null })
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(' · ')}
              </p>
            )}
            {shot.parsed.date && shot.parsed.date !== date && (
              <p>
                La captura es del <span class="num">{formatShortDateEs(shot.parsed.date)}</span>.{' '}
                <button type="button" class="link" onClick={() => setDate(shot.parsed!.date!)}>
                  Guardarlo en ese día
                </button>
              </p>
            )}
            {shot.parsed.note && <p class="muted">{shot.parsed.note}</p>}
            <p class="muted">Revisa los datos abajo y elige qué tan duro fue antes de guardar.</p>
          </div>
        )}
      </details>

      <div class="tabs tabs-auto" role="tablist">
        {tabs.map(([k, l]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            class={kind === k ? 'tab on' : 'tab'}
            onClick={() => {
              setKind(k);
              if (k === 'casa' && place === 'gimnasio') setPlace('');
            }}
          >
            {l}
          </button>
        ))}
      </div>

      {recovered && (
        <p class="estimate-pill" role="status">
          Recuperamos lo que habías escrito.{' '}
          <button type="button" class="link" onClick={() => onRestart(draftId.current)}>
            Empezar de cero
          </button>
        </p>
      )}
      {fromDraft && !recovered && (
        <p class="estimate-pill" role="status">
          Cargado desde tu sugerencia. Ajusta lo que hiciste antes de guardar.
        </p>
      )}

      {kind === 'series' && isCoachDay(date) && (
        <CoachReader
          onSets={(read) => {
            touch();
            setSets(
              read.map((b) => ({
                reps: String(b.reps),
                laps: String(Math.max(1, Math.round(b.distance_m / pool))),
                m: b.distance_m,
                stroke: b.stroke,
                rest_s: b.rest_s,
                block: b.block,
                send_off: b.send_off_s ? formatMMSS(b.send_off_s) : '',
                equipment: [],
              })),
            );
          }}
        />
      )}

      <form onSubmit={submit} onInput={touch} onChange={touch} onClick={touch}>
        <section class="card">
          {kind === 'otro' && (
            <>
              <div class="chips" role="radiogroup" aria-label="Actividad">
                {OTHER_ACTIVITIES.map((a) => (
                  <label key={a} class={activity === a ? 'chip on' : 'chip'}>
                    <input
                      type="radio"
                      class="sr"
                      name="activity"
                      checked={activity === a}
                      aria-label={ACTIVITY_LABEL[a]}
                      onChange={() => setActivity(a)}
                    />
                    {ACTIVITY_LABEL[a]}
                  </label>
                ))}
              </div>
              {machine && activity === 'cardio' && (
                <p>
                  <strong>{machine}</strong>
                </p>
              )}
              <label for="km">Distancia (km)</label>
              <input
                id="km"
                type="number"
                inputMode="decimal"
                step="any"
                value={km}
                onInput={(e) => setKm((e.target as HTMLInputElement).value)}
              />
            </>
          )}

          {kind === 'rapida' && (
            <>
              <div class="grid3">
                <div>
                  <label for="rounds">Vueltas</label>
                  <input
                    id="rounds"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    value={f.rounds}
                    onInput={(e) => setRounds((e.target as HTMLInputElement).value)}
                  />
                </div>
                <div>
                  <label for="laps">Largos</label>
                  <input
                    id="laps"
                    type="number"
                    inputMode="numeric"
                    value={f.laps}
                    onInput={(e) => setLaps((e.target as HTMLInputElement).value)}
                  />
                </div>
                <div>
                  <label for="meters">{getUnits() === 'imperial' ? 'Yardas' : 'Metros'}</label>
                  <input
                    id="meters"
                    type="number"
                    inputMode="numeric"
                    value={f.meters}
                    onInput={(e) => setMeters((e.target as HTMLInputElement).value)}
                  />
                </div>
              </div>
              <p class="muted field-hint">
                1 vuelta = ida y vuelta ({pool * 2} {swimUnit()}) · 1 largo = {pool} {swimUnit()}
              </p>
            </>
          )}

          {(kind === 'rapida' || kind === 'series') && (
            <>
              <label for="stroke">Estilo principal</label>
              <select id="stroke" value={f.stroke} onChange={set('stroke')}>
                {STROKES.map((s) => (
                  <option value={s}>{s}</option>
                ))}
              </select>
            </>
          )}

          <div class="grid2">
            <div>
              <label for="dur">Duración (min)</label>
              <input
                id="dur"
                type="number"
                inputMode="numeric"
                placeholder={est ? `~${est.durationMin}` : ''}
                value={f.duration}
                onInput={set('duration')}
              />
            </div>
            {(kind === 'rapida' || kind === 'series') && (
              <div>
                <label for="mov">Tiempo nadando (min)</label>
                <input id="mov" type="number" inputMode="numeric" value={f.moving} onInput={set('moving')} />
              </div>
            )}
          </div>

          {(kind === 'rapida' || kind === 'series') &&
            f.duration.trim() === '' &&
            (est ? (
              <p class="estimate-pill" role="status">
                Tiempo estimado: <span class="num">~{est.durationMin} min</span>{' '}
                <span class="muted">(si sabes el real, escríbelo arriba)</span>
              </p>
            ) : (
              <p class="muted field-hint">Si no sabes el tiempo, déjalo vacío y lo estimamos con la distancia.</p>
            ))}

          {kind === 'otro' && (
            <details class="more" open={Boolean(f.hr || f.kcal)}>
              <summary>Datos del reloj (opcional)</summary>
              <div class="grid2">
                <div>
                  <label for="hr-o">FC media</label>
                  <input id="hr-o" type="number" inputMode="numeric" value={f.hr} onInput={set('hr')} />
                </div>
                <div>
                  <label for="kcal-o">Kcal del reloj</label>
                  <input id="kcal-o" type="number" inputMode="numeric" value={f.kcal} onInput={set('kcal')} />
                </div>
              </div>
            </details>
          )}

          {kind === 'rapida' && (
            <details class="more" open={Boolean(f.hr || f.kcal || f.swolf)}>
              <summary>Datos del reloj (opcional)</summary>
              <div class="grid2">
                <div>
                  <label for="swolf">SWOLF</label>
                  <input id="swolf" type="number" inputMode="numeric" value={f.swolf} onInput={set('swolf')} />
                </div>
                <div>
                  <label for="hr">FC media</label>
                  <input id="hr" type="number" inputMode="numeric" value={f.hr} onInput={set('hr')} />
                </div>
                <div>
                  <label for="kcal">Kcal del reloj</label>
                  <input id="kcal" type="number" inputMode="numeric" value={f.kcal} onInput={set('kcal')} />
                </div>
              </div>
            </details>
          )}
        </section>

        {kind === 'series' && (
          <section key="series" class="card tab-panel" aria-label="Series">
            <p class="muted">Toca una serie común o agrega la tuya en largos.</p>
            <div class="chips">
              {presets.map(([r, m]) => (
                <button
                  key={`${r}x${m}`}
                  type="button"
                  class="chip"
                  aria-label={`Agregar ${r}×${m}`}
                  onClick={() => setSets([...sets, { ...emptySet(String(r), String(m / pool)), m }])}
                >
                  {r}×{m}
                </button>
              ))}
            </div>
            {sets.map((s, i) => {
              const k = i + 1;
              return (
                <fieldset key={i} class="set">
                  <legend>
                    Serie {k}{' '}
                    <span class="muted num">
                      = {seriesMeters(Number(s.reps), Number(s.laps), pool)} {swimUnit()}
                    </span>
                  </legend>
                  <div class="grid2">
                    <div>
                      <label for={`r${i}`}>Repeticiones</label>
                      <input
                        id={`r${i}`}
                        aria-label={`Repeticiones, serie ${k}`}
                        type="number"
                        inputMode="numeric"
                        value={s.reps}
                        onInput={(e) => updSet(i, { reps: (e.target as HTMLInputElement).value })}
                      />
                    </div>
                    <div>
                      <label for={`l${i}`}>Largos cada una</label>
                      <input
                        id={`l${i}`}
                        aria-label={`Largos por repetición, serie ${k}`}
                        type="number"
                        inputMode="numeric"
                        value={s.laps}
                        onInput={(e) => updSet(i, { laps: (e.target as HTMLInputElement).value, m: undefined })}
                      />
                    </div>
                  </div>
                  <select
                    aria-label={`Estilo, serie ${k}`}
                    value={s.stroke}
                    onChange={(e) => updSet(i, { stroke: (e.target as HTMLSelectElement).value })}
                  >
                    {STROKES.map((x) => (
                      <option value={x}>{x}</option>
                    ))}
                  </select>
                  <p class="sublabel">Descanso entre repeticiones</p>
                  <div class="chips" role="radiogroup">
                    {RESTS.map((r) => (
                      <label key={r} class={s.rest_s === r ? 'chip on' : 'chip'}>
                        <input
                          type="radio"
                          class="sr"
                          name={`rest${i}`}
                          checked={s.rest_s === r}
                          aria-label={`Descanso ${restLabel(r)}, serie ${k}`}
                          onChange={() => updSet(i, { rest_s: r })}
                        />
                        {restLabel(r)}
                      </label>
                    ))}
                  </div>
                  <details class="more">
                    <summary>Más detalles</summary>
                    <label for={`so${i}`}>Salida (cada cuánto sales; se ve en el reloj de ritmo de la alberca)</label>
                    <input
                      id={`so${i}`}
                      aria-label={`Salida, serie ${k}`}
                      placeholder="2:10"
                      value={s.send_off}
                      onInput={(e) => updSet(i, { send_off: (e.target as HTMLInputElement).value })}
                    />
                    <label for={`b${i}`}>Bloque</label>
                    <select
                      id={`b${i}`}
                      value={s.block}
                      onChange={(e) => updSet(i, { block: (e.target as HTMLSelectElement).value })}
                    >
                      {BLOCKS.map((b) => (
                        <option value={b}>{b}</option>
                      ))}
                    </select>
                    <div class="choices">
                      {EQUIPMENT.map((eq) => (
                        <label key={eq}>
                          <input
                            type="checkbox"
                            checked={s.equipment.includes(eq)}
                            onChange={(e) =>
                              updSet(i, {
                                equipment: (e.target as HTMLInputElement).checked
                                  ? [...s.equipment, eq]
                                  : s.equipment.filter((x) => x !== eq),
                              })
                            }
                          />
                          {eq.replace('_', ' ')}
                        </label>
                      ))}
                    </div>
                  </details>
                  <button type="button" class="link alert" onClick={() => setSets(sets.filter((_, j) => j !== i))}>
                    Quitar serie
                  </button>
                </fieldset>
              );
            })}
            <p>
              <button type="button" class="btn full" onClick={() => setSets([...sets, emptySet()])}>
                Agregar serie
              </button>
            </p>
            <p class="total">
              Total:{' '}
              <span class="num">
                {setsDistance} {swimUnit()}
              </span>
              {f.duration.trim() === '' && est ? <span class="muted"> · ~{est.durationMin} min</span> : null}
            </p>
          </section>
        )}

        {isGym && (
          <section key="gym" class="card tab-panel" aria-label="Ejercicios">
            <div class="chips" role="radiogroup" aria-label="Dónde">
              {placeOptions.map(([v, l]) => (
                <label key={v} class={effectivePlace === v ? 'chip on' : 'chip'}>
                  <input
                    type="radio"
                    class="sr"
                    name="place"
                    checked={effectivePlace === v}
                    aria-label={l}
                    onChange={() => setPlace(v)}
                  />
                  {l}
                </label>
              ))}
            </div>
            <div ref={rowsRef}>
              {gym.map((g, i) => (
                <fieldset key={`${g.exercise_id}-${i}`} class="set">
                  <legend>
                    {g.name}
                    {g.block ? ` · ${g.block === 'cardio' ? 'cardio' : 'calentamiento'}` : ''}
                  </legend>
                  {(i === 0 || gym[i - 1].exercise_id !== g.exercise_id) && (
                    <ExerciseImages id={g.exercise_id} name={g.name} images={g.images} />
                  )}
                  {g.minutes != null ? (
                    <input
                      aria-label={`Minutos ${g.name} ${i + 1}`}
                      placeholder="minutos"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={g.minutes}
                      onInput={(e) => updGym(i, { minutes: (e.target as HTMLInputElement).value })}
                    />
                  ) : g.block ? (
                    <input
                      aria-label={`Segundos ${g.name} ${i + 1}`}
                      placeholder="segundos"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={3600}
                      value={g.seconds ?? ''}
                      onInput={(e) => updGym(i, { seconds: (e.target as HTMLInputElement).value })}
                    />
                  ) : isMobility(g.exercise_id) ? (
                    <input
                      aria-label={`Segundos ${g.name} ${i + 1}`}
                      placeholder="segundos"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={3600}
                      value={g.reps}
                      onInput={(e) => updGym(i, { reps: (e.target as HTMLInputElement).value })}
                    />
                  ) : (
                    <div class={detail ? 'grid3' : 'grid2'}>
                      <input
                        aria-label={`${isTimedExercise({ id: g.exercise_id, name: g.name }) ? 'Segundos' : 'Reps'} ${g.name} ${i + 1}`}
                        placeholder={isTimedExercise({ id: g.exercise_id, name: g.name }) ? 'segundos' : 'reps'}
                        type="number"
                        inputMode="numeric"
                        value={g.reps}
                        onInput={(e) => updGym(i, { reps: (e.target as HTMLInputElement).value })}
                      />
                      <input
                        aria-label={`${getUnits() === 'imperial' ? 'Lb' : 'Kg'}${eachText(g.exercise_id) && `${eachText(g.exercise_id)},`} ${g.name} ${i + 1}`}
                        placeholder={g.weight_hint ?? `${weightUnit(getUnits())}${eachText(g.exercise_id)}`}
                        type="number"
                        inputMode="decimal"
                        step="any"
                        value={g.weight_kg}
                        onInput={(e) => updGym(i, { weight_kg: (e.target as HTMLInputElement).value })}
                      />
                      <input
                        hidden={!detail}
                        aria-label={`RIR ${g.name} ${i + 1}`}
                        placeholder="RIR"
                        type="number"
                        inputMode="numeric"
                        value={g.rir}
                        onInput={(e) => updGym(i, { rir: (e.target as HTMLInputElement).value })}
                      />
                    </div>
                  )}
                  {!g.block && (i === 0 || gym[i - 1].exercise_id !== g.exercise_id) && eachText(g.exercise_id) && (
                    <p class="muted field-hint">{eachHint(g.exercise_id)}</p>
                  )}
                  {!g.block && (i === 0 || gym[i - 1].exercise_id !== g.exercise_id) && lastText(g) && (
                    <p class="muted field-hint num">{lastText(g)}</p>
                  )}
                  {!g.block && !isMobility(g.exercise_id) && (
                    <AvisoPeso kg={n(inputToKgText(g.weight_kg))} usual={usualKg.get(g.exercise_id)} />
                  )}
                  <div class="item-row" style={{ justifyContent: 'space-between' }}>
                    {g.minutes == null ? (
                      <button
                        type="button"
                        class="link"
                        aria-label={`Otra serie de ${g.name}`}
                        onClick={() => setGym([...gym.slice(0, i + 1), { ...g, rir: '' }, ...gym.slice(i + 1)])}
                      >
                        Otra serie
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      class="link alert"
                      aria-label={`Quitar serie ${i + 1} de ${g.name}`}
                      onClick={() => removeRow(i)}
                    >
                      Quitar
                    </button>
                  </div>
                </fieldset>
              ))}
            </div>
            <label for="exq">Buscar ejercicio</label>
            <input
              id="exq"
              value={exQ}
              enterKeyHint="search"
              onInput={(e) => {
                setExQ((e.target as HTMLInputElement).value);
                setExLimit(EX_PAGE);
              }}
              placeholder="cuerda, lagartijas, remo…"
            />
            {exOffline && (
              <p class="banner offline">
                <IconWifiOff size={18} />
                <span>Sin conexión: mostrando ejercicios guardados en el teléfono.</span>
              </p>
            )}
            <ul class="ex-list">
              {exercises.slice(0, exLimit).map((x) => (
                <li key={x.id}>
                  <button type="button" class="ex-pick" onClick={() => addRow(x)}>
                    {x.images?.[0] ? (
                      <img src={x.images[0]} alt="" loading="lazy" width={96} height={64} />
                    ) : (
                      <span class="ex-noimg" aria-hidden="true" />
                    )}
                    <span>
                      {x.name}
                      <br />
                      <small class="muted">{x.muscle_groups.slice(0, 3).join(', ')}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {exercises.length > exLimit && (
              <button type="button" class="btn full" onClick={() => setExLimit(exLimit + EX_PAGE)}>
                Ver más ({exercises.length - exLimit})
              </button>
            )}
            <details class="more" open={creating} onToggle={(e) => setCreating((e.target as HTMLDetailsElement).open)}>
              <summary>¿No está? Crea tu ejercicio</summary>
              {creating && (
                <OwnExerciseForm
                  name={exQ.trim()}
                  onSaved={(x) => {
                    exCacheRef.current.clear();
                    addRow(x);
                    setCreating(false);
                  }}
                />
              )}
            </details>
          </section>
        )}

        <section class="card">
          <EffortPicker value={rpe} onChange={setRpe} />
        </section>

        <section class="card">
          <label for="notes">Notas</label>
          <textarea
            id="notes"
            rows={2}
            value={f.notes}
            onInput={set('notes')}
            placeholder="hombro derecho tenso, buena técnica…"
          />
        </section>

        {isGym && emptyRows > 0 && (
          <p class="muted" role="status">
            {emptyCardio
              ? 'Lo que dejaste vacío no se guardará.'
              : emptyRows === 1
                ? '1 serie sin repeticiones no se guardará.'
                : `${emptyRows} series sin repeticiones no se guardarán.`}
          </p>
        )}
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        <button class="btn primary full" disabled={busy}>
          Guardar entreno
        </button>
      </form>
      {toast.node}
    </main>
  );
}
