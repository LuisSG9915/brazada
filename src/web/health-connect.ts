import { Capacitor } from '@capacitor/core';
import { Health, type HealthSample, type Workout } from '@capgo/capacitor-health';
import { apiFetch } from './api';
import { syncNow } from './db/sync';
import { localDb } from './db/local';
import { hcBgStatus, rearmHcBackground } from './health-bg';

const LS_KEY = 'hc_last_sync';
const DAY_MS = 86_400_000;
const WINDOW_DAYS = 7;
const BACKFILL_DAYS = 90; // primera sincronización: trae hasta 90 días de historial
const LS_BACKFILL = 'hc_backfilled';
const LS_RHR_BACKFILL = 'hc_backfilled_rhr'; // ídem para la FC en reposo estimada: quien ya tenía historial lo relee una vez
const LS_TYPES_BACKFILL = 'hc_backfilled_types'; // datos añadidos después: cada uno relee el historial una vez al concederse
const CHUNK_DAYS = 30;
const SPO2_LIMIT = 50_000; // por ventana de 30 días: el reloj puede medir cada minuto
const PARALLEL = 5;
const AUTO_SYNC_MIN_MS = 6 * 3_600_000;
const READ = [
  'sleep',
  'restingHeartRate',
  'heartRateVariability',
  'heartRate',
  'workouts',
  'weight',
  'steps',
  'calories',
] as const;
/** Datos que se sumaron cuando ya había gente sincronizando. */
const LATER_TYPES = ['calories', 'oxygenSaturation'] as const;
type ReadType = (typeof READ)[number] | 'oxygenSaturation';

/** La web se actualiza antes que el APK: SpO₂ solo se pide si la app instalada declara ese permiso. */
async function readTypes(): Promise<ReadType[]> {
  const st = await hcBgStatus().catch(() => null);
  return st?.oxygenDeclared ? [...READ, 'oxygenSaturation'] : [...READ];
}

/** Último resultado de una sincronización completa: lo ve la tarjeta de diagnóstico en Perfil. */
export type HcSyncResult = {
  /** Días que traían datos y se subieron al servidor (0 si falló antes de subir alguno). */
  days: number;
  /** Registros leídos de Health Connect (sueño, FC reposo, VFC, FC, entrenos y peso). */
  samples: number;
  /** Error de la última sincronización completa (null si salió bien). */
  error: string | null;
  /** Permisos de lectura no concedidos (p. ej. peso y pasos). */
  missingPermission: string[];
  /** Cuándo terminó (ISO). */
  at: string;
};

/** Clave del diagnóstico en Dexie `meta` y en localStorage. */
export const HC_DIAG_KEY = 'hc_diag';

/** Guarda el último resultado en Dexie y localStorage (el diagnóstico sobrevive al cierre de la pestaña). */
export async function saveHcDiag(d: HcSyncResult): Promise<void> {
  try {
    await localDb.meta.put({ key: HC_DIAG_KEY, value: d });
  } catch {
    /* sin base local */
  }
  try {
    localStorage.setItem(HC_DIAG_KEY, JSON.stringify(d));
  } catch {
    /* sin almacenamiento */
  }
}

/** Lee el último diagnóstico: primero Dexie, luego localStorage. null si nunca hubo sincronización. */
export async function loadHcDiag(): Promise<HcSyncResult | null> {
  try {
    const row = await localDb.meta.get(HC_DIAG_KEY);
    if (row?.value) return row.value as HcSyncResult;
  } catch {
    /* sin base local */
  }
  try {
    const raw = localStorage.getItem(HC_DIAG_KEY);
    return raw ? (JSON.parse(raw) as HcSyncResult) : null;
  } catch {
    return null;
  }
}

/** Permisos de lectura que el teléfono no ha concedido (falla abierta: lista vacía). */
async function missingReadPermissions(): Promise<string[]> {
  try {
    const types = await readTypes();
    const st = await Health.checkAuthorization({ read: types });
    return types.filter((t) => !st.readAuthorized.includes(t));
  } catch {
    return [];
  }
}

export const isHealthConnectHost = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export function lastSync(): number | null {
  try {
    const v = Number(localStorage.getItem(LS_KEY));
    return v > 0 ? v : null;
  } catch {
    return null;
  }
}

export async function hcStatus(): Promise<{ available: boolean; authorized: boolean; missing?: boolean }> {
  const { available } = await Health.isAvailable();
  if (!available) return { available: false, authorized: false };
  const st = await Health.checkAuthorization({ read: [...READ] });
  return {
    available: true,
    authorized: st.readAuthorized.some((t) => t === 'sleep' || t === 'workouts'),
    // Quien conectó antes de la Ola 3 aún no ha dado permiso de peso y pasos.
    missing: (['weight', 'steps'] as const).some((t) => !st.readAuthorized.includes(t)),
  };
}

/** Pide permisos de lectura. true si quedó al menos sueño o entrenos. */
export async function hcConnect(): Promise<boolean> {
  const st = await Health.requestAuthorization({ read: await readTypes(), requestHistoryAccess: true });
  return st.readAuthorized.some((t) => t === 'sleep' || t === 'workouts');
}

/** Tipo de Health Connect → tipo del puente (ver mapWorkoutType en el worker). */
export function bridgeType(t: string): string {
  const l = t.toLowerCase();
  if (l === 'swimmingopenwater') return 'swim_open';
  if (l.startsWith('swim')) return 'swim_pool';
  if (l.includes('strength') || l === 'weightlifting') return 'strength';
  if (l.startsWith('running')) return 'run';
  if (l.startsWith('walking')) return 'walk';
  if (l.startsWith('cycling') || l.startsWith('biking')) return 'bike';
  if (l === 'soccer') return 'soccer';
  return l;
}

const dayIn = (instant: string, tz: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(instant),
  );
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export interface DayData {
  sleep: HealthSample[];
  restingHr: HealthSample[];
  hrv: HealthSample[];
  hr: HealthSample[];
  workouts: Workout[];
  weight?: HealthSample[];
  /** FC de la noche por día local de despertar, solo donde el reloj no dio FC en reposo. Aparte de `hr`, que es de los entrenos. */
  nightHr?: Record<string, HealthSample[]>;
  /** Total de pasos por día local (ya agregado, sin contar dos veces teléfono y reloj). */
  steps?: Record<string, number>;
  /** Kcal activas por día local, ya agregadas. */
  activeKcal?: Record<string, number>;
  spo2?: HealthSample[];
}

const SLEEP_MERGE_GAP_MS = 60 * 60_000;
const spanMs = (s: HealthSample) => +new Date(s.endDate) - +new Date(s.startDate);

const endMs = (s: HealthSample) => +new Date(s.endDate);
const sumMs = (xs: HealthSample[]) => xs.reduce((a, s) => a + spanMs(s), 0);

/** Tandas de sesiones separadas por 60 min o menos. Una sesión corta dentro de otra larga no acorta la tanda. */
function sleepRuns(sessions: HealthSample[]): HealthSample[][] {
  const sorted = [...sessions].sort((a, b) => +new Date(a.startDate) - +new Date(b.startDate) || endMs(b) - endMs(a));
  const runs: HealthSample[][] = [];
  let end = -Infinity;
  for (const s of sorted) {
    const run = runs[runs.length - 1];
    if (run && +new Date(s.startDate) - end <= SLEEP_MERGE_GAP_MS) {
      run.push(s);
      end = Math.max(end, endMs(s));
    } else {
      runs.push([s]);
      end = endMs(s);
    }
  }
  return runs;
}

/** Quita lo que se encima dentro de una misma fuente: lo repetido no se suma dos veces. */
function withoutOverlaps(run: HealthSample[]): HealthSample[] {
  const out: HealthSample[] = [];
  for (const s of run) {
    const prev = out[out.length - 1];
    if (!prev || +new Date(s.startDate) >= endMs(prev)) out.push(s);
    else if (endMs(s) > endMs(prev))
      out.push({
        ...s,
        startDate: prev.endDate,
        ...(s.stages ? { stages: s.stages.filter((x) => +new Date(x.startDate) >= endMs(prev)) } : {}),
      });
  }
  return out;
}

const hasStages = (xs: HealthSample[]) => xs.some((s) => (s.stages ?? []).length > 0);

/**
 * Noches posibles. Si varias apps anotaron el mismo sueño (reloj y teléfono), se usa una sola: la que trae fases,
 * salvo que cubra menos de la mitad que la más larga. Misma regla en HcPayload.kt.
 */
function sleepCandidates(sessions: HealthSample[]): HealthSample[][] {
  return sleepRuns(sessions).flatMap((run) => {
    const bySource = new Map<string, HealthSample[]>();
    for (const s of run) {
      const k = s.sourceId ?? '';
      bySource.set(k, [...(bySource.get(k) ?? []), s]);
    }
    const sources = [...bySource.values()].map(withoutOverlaps);
    const top = Math.max(...sources.map(sumMs));
    const usable = sources.filter((x) => sumMs(x) * 2 >= top);
    const pool = usable.some(hasStages) ? usable.filter(hasStages) : usable;
    return sleepRuns(pool.reduce((best, x) => (sumMs(x) > sumMs(best) ? x : best)));
  });
}

/** Une las sesiones de una tanda; el hueco entre ellas cuenta como "awake". */
function joinRun(run: HealthSample[]): HealthSample {
  if (run.length === 1) return run[0]!;
  const withStages = hasStages(run);
  const stages: NonNullable<HealthSample['stages']> = [];
  run.forEach((s, i) => {
    const a = run[i - 1]?.endDate,
      b = s.startDate;
    if (a && withStages && +new Date(b) > +new Date(a))
      stages.push({
        stage: 'awake',
        startDate: a,
        endDate: b,
        durationMinutes: Math.trunc((+new Date(b) - +new Date(a)) / 60000),
      });
    stages.push(...(s.stages ?? []));
  });
  return { ...run[0]!, endDate: run[run.length - 1]!.endDate, ...(withStages ? { stages } : {}) };
}

const hourIn = (ms: number, tz: string) =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(ms)));

/** Menos de 3 h y a mitad del día: es siesta, no la noche. */
function isNap(run: HealthSample[], tz: string): boolean {
  if (sumMs(run) >= RHR_MIN_NIGHT_MS) return false;
  const h = hourIn((+new Date(run[0]!.startDate) + endMs(run[run.length - 1]!)) / 2, tz);
  return h >= 8 && h < 22;
}

/**
 * Noche de cada día local de despertar: la tanda con más sueño que termina ese día; ante empate, la primera. Se agrupa
 * antes de asignar el día, para no partir una noche con un despertar antes de medianoche.
 */
export function nightsByDay(tz: string, sessions: HealthSample[]): Map<string, HealthSample> {
  const best = new Map<string, HealthSample[]>();
  for (const run of sleepCandidates(sessions)) {
    if (isNap(run, tz)) continue;
    const day = dayIn(run[run.length - 1]!.endDate, tz);
    const cur = best.get(day);
    if (!cur || sumMs(run) > sumMs(cur)) best.set(day, run);
  }
  return new Map([...best].map(([day, run]) => [day, joinRun(run)]));
}

const RHR_MIN_NIGHT_MS = 3 * 3_600_000; // menos es siesta
const RHR_BUCKET_MS = 5 * 60_000;
const RHR_MIN_BUCKETS = 12;
const NIGHT_HR_LIMIT = 50_000;

/**
 * FC en reposo estimada para relojes que no la comparten (Samsung Health solo escribe FC suelta): percentil 20 de
 * los promedios de 5 min durante el sueño. Las cubetas evitan que una ráfaga pese de más; el percentil, que mande un
 * mínimo falso. null si la noche es corta o tiene pocas lecturas. Misma regla en HcPayload.kt.
 */
export function estimateRestingHr(night: HealthSample, samples: HealthSample[]): number | null {
  if (spanMs(night) < RHR_MIN_NIGHT_MS) return null;
  const t0 = +new Date(night.startDate),
    t1 = +new Date(night.endDate);
  const buckets = new Map<number, number[]>();
  for (const x of samples) {
    const t = +new Date(x.startDate);
    if (t < t0 || t >= t1 || x.value < 30 || x.value > 120) continue;
    const k = Math.floor((t - t0) / RHR_BUCKET_MS);
    const b = buckets.get(k);
    if (b) b.push(x.value);
    else buckets.set(k, [x.value]);
  }
  if (buckets.size < RHR_MIN_BUCKETS) return null;
  const means = [...buckets.values()].map(avg).sort((a, b) => a - b);
  return Math.round(means[Math.floor((means.length - 1) / 5)]!);
}

/** Noches (por día local de despertar) cuya FC en reposo hay que estimar: de 3 h o más y sin dato del reloj ese día. */
export function nightsToEstimate(
  tz: string,
  sleep: HealthSample[],
  restingHr: HealthSample[],
): [string, HealthSample][] {
  const measured = new Set(restingHr.map((x) => dayIn(x.startDate, tz)));
  return [...nightsByDay(tz, sleep)].filter(([day, n]) => !measured.has(day) && spanMs(n) >= RHR_MIN_NIGHT_MS);
}

/** Valores que el servidor acepta (`ingestInput`). Uno imposible se omite: no debe tumbar el día entero. */
const within = (v: number | null | undefined, lo: number, hi: number): v is number =>
  v != null && Number.isFinite(v) && v >= lo && v <= hi;
const MAX_NIGHT_MS = 16 * 3_600_000;
const MAX_STAGES = 400;
const HRV_AFTER_WAKE_MS = 2 * 3_600_000;

/** Arma el payload de ingest de un día local. null si no hay datos. */
export function buildPayload(date: string, tz: string, d: DayData) {
  const out: Record<string, unknown> = { date, source: 'health_connect' };

  // Sueño: la noche con más tiempo dormido entre las que terminan (despierta) ese día.
  const night = nightsByDay(tz, d.sleep).get(date);
  const sleep = night && spanMs(night) > 0 && spanMs(night) <= MAX_NIGHT_MS ? night : undefined;
  if (sleep) {
    const st = sleep.stages ?? [];
    const mins = (k: string) => Math.round(st.filter((x) => x.stage === k).reduce((a, x) => a + x.durationMinutes, 0));
    const deep = mins('deep'),
      rem = mins('rem'),
      light = mins('light'),
      awake = mins('awake');
    const segs = st.filter((x) => x.startDate && x.endDate && ['awake', 'rem', 'light', 'deep'].includes(x.stage));
    const t0 = +new Date(sleep.startDate),
      t1 = +new Date(sleep.endDate);
    // Despertar = fase "awake" dentro de la noche (no la del borde inicial ni final).
    const awakenings = segs.filter(
      (x) => x.stage === 'awake' && +new Date(x.startDate) > t0 && +new Date(x.endDate) < t1,
    ).length;
    out.sleep = {
      start: sleep.startDate,
      end: sleep.endDate,
      ...(deep > 0 ? { deep_min: deep } : {}),
      ...(rem > 0 ? { rem_min: rem } : {}),
      ...(light > 0 ? { light_min: light } : {}),
      ...(awake > 0 ? { awake_min: awake } : {}),
      ...(segs.length && segs.length <= MAX_STAGES
        ? { awakenings, stages: segs.map((x) => [x.stage, x.startDate, x.endDate]) }
        : {}),
    };
  }

  const rhr = d.restingHr
    .filter((s) => dayIn(s.startDate, tz) === date && within(s.value, 25, 140))
    .map((s) => s.value);
  const estimated = !rhr.length && sleep ? estimateRestingHr(sleep, d.nightHr?.[date] ?? []) : null;
  if (rhr.length) out.resting_hr = Math.round(avg(rhr));
  else if (estimated != null) out.resting_hr = estimated;

  // VFC: la medida durmiendo; la del día depende de lo que hacías y no se compara. Hay relojes que la escriben al despertar.
  const hrvIn = (from: number, to: number) =>
    d.hrv
      .filter((s) => +new Date(s.startDate) >= from && +new Date(s.startDate) <= to && within(s.value, 1, 300))
      .map((s) => s.value);
  const hrv = sleep
    ? ([hrvIn(+new Date(sleep.startDate), endMs(sleep)), hrvIn(endMs(sleep), endMs(sleep) + HRV_AFTER_WAKE_MS)].find(
        (x) => x.length,
      ) ?? [])
    : d.hrv.filter((s) => dayIn(s.startDate, tz) === date && within(s.value, 1, 300)).map((s) => s.value);
  if (hrv.length) out.hrv_ms = Math.round(avg(hrv) * 10) / 10;

  // SpO₂: media de lo medido mientras dormía; fuera de 70-100 es error del sensor.
  const oxygen = sleep
    ? (d.spo2 ?? [])
        .filter((s) => {
          const t = +new Date(s.startDate);
          return t >= +new Date(sleep.startDate) && t < +new Date(sleep.endDate) && s.value >= 70 && s.value <= 100;
        })
        .map((s) => s.value)
    : [];
  if (oxygen.length) out.spo2_pct = Math.round(avg(oxygen) * 10) / 10;

  const workouts = d.workouts
    .filter((w) => dayIn(w.startDate, tz) === date)
    .map((w) => {
      const t0 = +new Date(w.startDate),
        t1 = +new Date(w.endDate);
      const hr = d.hr
        .filter((s) => {
          const t = +new Date(s.startDate);
          return t >= t0 && t <= t1 && within(s.value, 30, 250);
        })
        .map((s) => s.value);
      return {
        external_id: (w.platformId || `${w.sourceId ?? 'hc'}:${w.startDate}`).slice(0, 100),
        type: (bridgeType(w.workoutType) || 'otro').slice(0, 30),
        start: w.startDate,
        duration_s: w.duration,
        ...(within(w.totalDistance, 0, 500_000) ? { distance_m: Math.round(w.totalDistance) } : {}),
        ...(hr.length ? { avg_hr: Math.round(avg(hr)), max_hr: Math.round(Math.max(...hr)) } : {}),
        ...(within(w.totalEnergyBurned, 0, 10_000) ? { kcal: Math.round(w.totalEnergyBurned) } : {}),
      };
    })
    .filter((w) => within(w.duration_s, 1, 86_400))
    .slice(0, 50);
  if (workouts.length) out.workouts = workouts;

  const weight = (d.weight ?? []).filter((s) => dayIn(s.startDate, tz) === date && within(s.value, 20, 400)).at(-1);
  if (weight) out.weight_kg = Math.round(weight.value * 100) / 100;
  if (d.steps?.[date] && within(d.steps[date], 0, 200_000)) out.steps = Math.round(d.steps[date]);

  const activeKcal = Math.round(d.activeKcal?.[date] ?? 0);
  if (within(activeKcal, 1, 15_000)) out.active_kcal = activeKcal;

  return out.sleep ||
    out.resting_hr != null ||
    out.hrv_ms != null ||
    workouts.length ||
    weight ||
    out.steps != null ||
    out.active_kcal != null
    ? out
    : null;
}

async function readAll(
  dataType: 'sleep' | 'restingHeartRate' | 'heartRateVariability' | 'weight' | 'oxygenSaturation',
  startDate: string,
  endDate: string,
  limit = 1000,
) {
  // Ventanas de 30 días: con limit 1000 un rango largo podría truncar muestras.
  const out: HealthSample[] = [];
  for (let t = +new Date(startDate); t < +new Date(endDate); t += CHUNK_DAYS * DAY_MS) {
    const s = new Date(t).toISOString(),
      e = new Date(Math.min(t + CHUNK_DAYS * DAY_MS, +new Date(endDate))).toISOString();
    out.push(...(await Health.readSamples({ dataType, startDate: s, endDate: e, limit, ascending: true })).samples);
  }
  return out;
}

/** Ejecuta `fn` sobre `items` de a PARALLEL a la vez, conservando el orden. */
async function inBatches<T, R>(items: T[], fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += PARALLEL)
    out.push(...(await Promise.all(items.slice(i, i + PARALLEL).map(fn))));
  return out;
}

async function readWorkouts(startDate: string, endDate: string): Promise<Workout[]> {
  const all: Workout[] = [];
  let anchor: string | undefined;
  for (let i = 0; i < 50; i++) {
    const r = await Health.queryWorkouts({
      startDate,
      endDate,
      limit: 100,
      ascending: true,
      ...(anchor ? { anchor } : {}),
    });
    all.push(...r.workouts);
    if (!r.anchor || !r.workouts.length) break;
    anchor = r.anchor;
  }
  return all;
}

async function readDaily(
  dataType: 'steps' | 'calories',
  tz: string,
  startDate: string,
  endDate: string,
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const r = await Health.queryAggregated({ dataType, startDate, endDate, bucket: 'day', aggregation: 'sum' });
  // Las cubetas pueden no arrancar a medianoche: se asignan al día de su punto medio.
  for (const s of r.samples) {
    const day = dayIn(new Date((+new Date(s.startDate) + +new Date(s.endDate)) / 2).toISOString(), tz);
    out[day] = (out[day] ?? 0) + s.value;
  }
  return out;
}

/**
 * Sincroniza con Tali Fitness: la primera vez trae hasta 90 días de historial; después, los últimos 7.
 * Devuelve un resultado estructurado (días, muestras, error, permisos faltantes) y lo guarda como
 * diagnóstico (`hc_diag`). Los errores de red o del servidor no se lanzan: quedan en `error` y la
 * marca de "última sincronización" no avanza, para que el siguiente reintento no deje huecos.
 */
export function hcSync(tz: string): Promise<HcSyncResult> {
  // El botón, la apertura de la app y la vuelta de la señal pueden coincidir: comparten la misma lectura.
  syncing ??= runHcSync(tz).finally(() => {
    syncing = null;
  });
  return syncing;
}
let syncing: Promise<HcSyncResult> | null = null;

async function runHcSync(tz: string): Promise<HcSyncResult> {
  const now = Date.now();
  const last = lastSync();
  const missingPermission = await missingReadPermissions();
  // Un permiso recién concedido: su historial nunca se leyó, así que se vuelve a pedir completo.
  const before = (await loadHcDiag())?.missingPermission ?? [];
  if (before.some((t) => !missingPermission.includes(t))) {
    try {
      localStorage.removeItem(LS_BACKFILL);
    } catch {
      /* sin almacenamiento */
    }
  }
  /** Sin permiso, esa lectura queda vacía y el resto se sincroniza; cualquier otro fallo es un error. */
  const optional = <T>(type: ReadType, read: Promise<T[]>): Promise<T[]> =>
    read.catch((e) => {
      if (missingPermission.includes(type)) return [];
      throw e;
    });
  const baseBackfilled = (() => {
    try {
      return localStorage.getItem(LS_BACKFILL) === '1' && localStorage.getItem(LS_RHR_BACKFILL) === '1';
    } catch {
      return false;
    }
  })();
  const typesDone = (() => {
    try {
      const v = JSON.parse(localStorage.getItem(LS_TYPES_BACKFILL) ?? '[]');
      return Array.isArray(v) ? (v as string[]) : [];
    } catch {
      return [];
    }
  })();
  const available = await readTypes();
  const laterTypes = LATER_TYPES.filter((t) => available.includes(t) && !missingPermission.includes(t));
  const backfilled = baseBackfilled && laterTypes.every((t) => typesDone.includes(t));
  const windowDays = backfilled ? WINDOW_DAYS : BACKFILL_DAYS;
  const since = Math.max(backfilled && last ? last - 2 * DAY_MS : 0, now - windowDays * DAY_MS);
  const start = new Date(since - DAY_MS).toISOString(); // un día extra: el sueño empieza la noche anterior
  const end = new Date(now).toISOString();

  let days = 0;
  let samples = 0;
  let error: string | null = null;
  let nightHrFailed = false;
  const laterRead: string[] = [];
  try {
    const [sleep, restingHr, hrv, workouts] = await Promise.all([
      optional('sleep', readAll('sleep', start, end)),
      optional('restingHeartRate', readAll('restingHeartRate', start, end)),
      optional('heartRateVariability', readAll('heartRateVariability', start, end)),
      optional('workouts', readWorkouts(start, end)),
    ]);
    // FC solo dentro de la ventana de cada entreno: el día entero son miles de muestras.
    const hr = (
      await inBatches(workouts, (w) =>
        optional(
          'heartRate',
          Health.readSamples({
            dataType: 'heartRate',
            startDate: w.startDate,
            endDate: w.endDate,
            limit: 5000,
            ascending: true,
          }).then((r) => r.samples),
        ),
      )
    ).flat();

    // FC de cada noche sin FC en reposo del reloj, para estimarla. Es un extra: si falla, el resto se sincroniza igual.
    const nightHr: Record<string, HealthSample[]> = {};
    if (!missingPermission.includes('heartRate')) {
      await inBatches(nightsToEstimate(tz, sleep, restingHr), async ([day, n]) => {
        try {
          const r = await Health.readSamples({
            dataType: 'heartRate',
            startDate: n.startDate,
            endDate: n.endDate,
            limit: NIGHT_HR_LIMIT,
            ascending: true,
          });
          // Al tope vendría solo el inicio de la noche: mejor no estimar.
          if (r.samples.length < NIGHT_HR_LIMIT) nightHr[day] = r.samples;
        } catch {
          nightHrFailed = true;
        }
      });
    }

    // Sin permiso de peso o pasos, el resto se sincroniza igual.
    const weight = await readAll('weight', start, end).catch(() => []);
    // Cubetas de 24 h desde una medianoche local aproximada (hoy a esta hora, menos el tiempo transcurrido).
    const [h, m] = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .format(new Date(now))
      .split(':')
      .map(Number);
    const midnight = now - (h * 60 + m) * 60_000;
    const steps = await readDaily('steps', tz, new Date(midnight - windowDays * DAY_MS).toISOString(), end).catch(
      () => ({}),
    );
    // Extras: si uno falla, el resto se sincroniza igual y su historial queda pendiente.
    const extra = async <T>(type: (typeof LATER_TYPES)[number], read: () => Promise<T>, empty: T): Promise<T> => {
      if (!laterTypes.includes(type)) return empty;
      try {
        const r = await read();
        laterRead.push(type);
        return r;
      } catch {
        return empty;
      }
    };
    const activeKcal = await extra(
      'calories',
      () => readDaily('calories', tz, new Date(midnight - windowDays * DAY_MS).toISOString(), end),
      {},
    );
    const spo2 = await extra('oxygenSaturation', () => readAll('oxygenSaturation', start, end, SPO2_LIMIT), []);
    const data: DayData = { sleep, restingHr, hrv, hr, nightHr, workouts, weight, steps, activeKcal, spo2 };
    samples = sleep.length + restingHr.length + hrv.length + hr.length + workouts.length + weight.length + spo2.length;
    const payloads: object[] = [];
    for (let i = windowDays; i >= 0; i--) {
      const p = buildPayload(dayIn(new Date(now - i * DAY_MS).toISOString(), tz), tz, data);
      if (p) payloads.push(p);
    }
    await inBatches(payloads, async (p) => {
      const res = await apiFetch('/api/integrations/health-sync', { method: 'POST', body: JSON.stringify(p) });
      // Un día que el servidor no acepta nunca lo aceptará: se omite para no detener los demás.
      if (res.status === 400) return;
      if (!res.ok) throw new Error(`health-sync ${res.status}`);
      days++;
    });
  } catch (e) {
    error = e instanceof Error && e.message ? e.message : String(e);
  }

  // La marca del último sync solo avanza si todo se subió: si no, la siguiente ventana dejaría huecos.
  if (!error) {
    try {
      localStorage.setItem(LS_KEY, String(now));
      localStorage.setItem(LS_BACKFILL, '1');
      if (!nightHrFailed) localStorage.setItem(LS_RHR_BACKFILL, '1');
      localStorage.setItem(LS_TYPES_BACKFILL, JSON.stringify([...new Set([...typesDone, ...laterRead])]));
    } catch {
      /* sin almacenamiento */
    }
    await syncNow().catch(() => undefined);
  }
  const result: HcSyncResult = { days, samples, error, missingPermission, at: new Date().toISOString() };
  await saveHcDiag(result);
  return result;
}

/**
 * Sync rápido tras una sesión guiada: solo entrenos (y su FC) desde `sinceMs`, para que el servidor
 * fusione la sesión con la del reloj. No mueve la marca del último sync completo. Devuelve cuántos días envió.
 */
export async function hcQuickSync(tz: string, sinceMs: number): Promise<number> {
  const now = Date.now();
  const start = new Date(Math.min(sinceMs, now) - 3_600_000).toISOString(); // margen: el reloj pudo empezar antes
  const end = new Date(now).toISOString();
  const workouts = await readWorkouts(start, end);
  if (!workouts.length) return 0;
  const hr = (
    await inBatches(workouts, (w) =>
      Health.readSamples({
        dataType: 'heartRate',
        startDate: w.startDate,
        endDate: w.endDate,
        limit: 5000,
        ascending: true,
      }).then((r) => r.samples),
    )
  ).flat();
  const data: DayData = { sleep: [], restingHr: [], hrv: [], hr, workouts, weight: [], steps: {} };
  // El orden con la outbox no importa: el servidor fusiona tanto al ingerir como al sincronizar el guiado.
  const days = [...new Set(workouts.map((w) => dayIn(w.startDate, tz)))];
  const payloads = days
    .map((day) => buildPayload(day, tz, data))
    .filter((p): p is Record<string, unknown> => p != null);
  await inBatches(payloads, async (p) => {
    const res = await apiFetch('/api/integrations/health-sync', { method: 'POST', body: JSON.stringify(p) });
    if (!res.ok) throw new Error(`health-sync ${res.status}`);
  });
  if (payloads.length) await syncNow().catch(() => undefined);
  return payloads.length;
}

/** Reintentos del sync rápido (el reloj tarda en volcar a Health Connect). */
export const QUICK_SYNC_DELAYS_MS = [5_000, 3 * 60_000];

/**
 * Tras guardar una sesión guiada con hora real: en Android con permiso, intenta traer el entreno del reloj
 * ahora y de nuevo en unos minutos. Silencioso y best-effort (si la app se cierra, lo cubre el sync normal).
 */
export function scheduleWatchMerge(tz: string, sessionStartMs: number): void {
  if (!isHealthConnectHost()) return;
  for (const delay of QUICK_SYNC_DELAYS_MS) {
    setTimeout(() => {
      hcStatus()
        .then((st) => (st.available && st.authorized ? hcQuickSync(tz, sessionStartMs) : 0))
        .catch(() => undefined);
    }, delay);
  }
}

/** Zona vigente para los reintentos: puede cambiar con la app abierta (viaje). */
let watchTz = '';
let watchCleanup: (() => void) | null = null;

/**
 * Reintentos del sync de Health Connect al volver la señal o el primer plano (mismo
 * throttle de 6 h de `autoSyncHealthConnect`): reduce los huecos cuando la app queda
 * abierta o se reanuda sin reiniciar la sesión. Idempotente.
 */
export function startHealthConnectWatch(tz: string): void {
  watchTz = tz; // antes de salir: los vigías ya registrados deben usar la zona nueva
  if (watchCleanup || typeof window === 'undefined' || !isHealthConnectHost()) return;
  const onOnline = () => {
    retryAt = 0; // volvió la señal: la causa más común del fallo ya no está
    void autoSyncHealthConnect(watchTz);
  };
  const onVis = () => {
    if (document.visibilityState === 'visible') void autoSyncHealthConnect(watchTz);
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVis);
  watchCleanup = () => {
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVis);
    watchCleanup = null;
  };
}

/** Quita los reintentos registrados por `startHealthConnectWatch` (pruebas). */
export function stopHealthConnectWatch(): void {
  autoFailures = 0;
  retryAt = 0;
  watchCleanup?.();
}

/** Al abrir la app: sincroniza en silencio si hay permiso y pasaron ≥6 h; deja vigías para los reintentos. */
export async function autoSyncHealthConnect(tz: string): Promise<void> {
  if (!isHealthConnectHost()) return;
  startHealthConnectWatch(tz);
  void rearmHcBackground(tz);
  const last = lastSync();
  if (last && Date.now() - last < AUTO_SYNC_MIN_MS) return;
  if (Date.now() < retryAt) return;
  try {
    const s = await hcStatus();
    if (!s.available || !s.authorized) return;
    const r = await hcSync(tz);
    if (!r.error) {
      autoFailures = 0;
      return;
    }
  } catch {
    /* silencioso */
  }
  // Leer 90 días gasta batería: tras fallar se espera cada vez más antes de repetirlo solo.
  retryAt = Date.now() + Math.min(AUTO_SYNC_MIN_MS, RETRY_MS * 2 ** autoFailures++);
}

const RETRY_MS = 60_000;
let autoFailures = 0;
let retryAt = 0;
