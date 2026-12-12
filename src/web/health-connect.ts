import { Capacitor } from '@capacitor/core';
import { Health, type HealthSample, type Workout } from '@capgo/capacitor-health';
import { apiFetch } from './api';

const LS_KEY = 'hc_last_sync';
const DAY_MS = 86_400_000;
const WINDOW_DAYS = 7;
const AUTO_SYNC_MIN_MS = 6 * 3_600_000;
const READ = ['sleep', 'restingHeartRate', 'heartRateVariability', 'heartRate', 'workouts'] as const;

export const isHealthConnectHost = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export function lastSync(): number | null {
  try { const v = Number(localStorage.getItem(LS_KEY)); return v > 0 ? v : null; } catch { return null; }
}

export async function hcStatus(): Promise<{ available: boolean; authorized: boolean }> {
  const { available } = await Health.isAvailable();
  if (!available) return { available: false, authorized: false };
  const st = await Health.checkAuthorization({ read: [...READ] });
  return { available: true, authorized: st.readAuthorized.some((t) => t === 'sleep' || t === 'workouts') };
}

/** Pide permisos de lectura. true si quedó al menos sueño o entrenos. */
export async function hcConnect(): Promise<boolean> {
  const st = await Health.requestAuthorization({ read: [...READ], requestHistoryAccess: true });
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
  return l;
}

const dayIn = (instant: string, tz: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export interface DayData {
  sleep: HealthSample[];
  restingHr: HealthSample[];
  hrv: HealthSample[];
  hr: HealthSample[];
  workouts: Workout[];
}

/** Arma el payload de ingest de un día local. null si no hay datos. */
export function buildPayload(date: string, tz: string, d: DayData) {
  const out: Record<string, unknown> = { date, source: 'health_connect' };

  // Sueño: sesión más larga que termina (despierta) ese día.
  const sleep = d.sleep
    .filter((s) => dayIn(s.endDate, tz) === date)
    .sort((a, b) => +new Date(b.endDate) - +new Date(b.startDate) - (+new Date(a.endDate) - +new Date(a.startDate)))[0];
  if (sleep) {
    const deep = (sleep.stages ?? []).filter((x) => x.stage === 'deep').reduce((a, x) => a + x.durationMinutes, 0);
    out.sleep = { start: sleep.startDate, end: sleep.endDate, ...(deep > 0 ? { deep_min: deep } : {}) };
  }

  const rhr = d.restingHr.filter((s) => dayIn(s.startDate, tz) === date).map((s) => s.value);
  if (rhr.length) out.resting_hr = Math.round(avg(rhr));

  const hrv = d.hrv.filter((s) => dayIn(s.startDate, tz) === date).map((s) => s.value);
  if (hrv.length) out.hrv_ms = Math.round(avg(hrv) * 10) / 10;

  const workouts = d.workouts
    .filter((w) => dayIn(w.startDate, tz) === date)
    .map((w) => {
      const t0 = +new Date(w.startDate), t1 = +new Date(w.endDate);
      const hr = d.hr.filter((s) => { const t = +new Date(s.startDate); return t >= t0 && t <= t1; }).map((s) => s.value);
      return {
        external_id: w.platformId || `${w.sourceId ?? 'hc'}:${w.startDate}`,
        type: bridgeType(w.workoutType),
        start: w.startDate,
        duration_s: w.duration,
        ...(w.totalDistance != null ? { distance_m: Math.round(w.totalDistance) } : {}),
        ...(hr.length ? { avg_hr: Math.round(avg(hr)), max_hr: Math.round(Math.max(...hr)) } : {}),
        ...(w.totalEnergyBurned != null ? { kcal: Math.round(w.totalEnergyBurned) } : {}),
      };
    })
    .filter((w) => w.duration_s > 0);
  if (workouts.length) out.workouts = workouts;

  return out.sleep || out.resting_hr != null || out.hrv_ms != null || workouts.length ? out : null;
}

async function readAll(dataType: 'sleep' | 'restingHeartRate' | 'heartRateVariability', startDate: string, endDate: string) {
  return (await Health.readSamples({ dataType, startDate, endDate, limit: 1000, ascending: true })).samples;
}

async function readWorkouts(startDate: string, endDate: string): Promise<Workout[]> {
  const all: Workout[] = [];
  let anchor: string | undefined;
  for (let i = 0; i < 10; i++) {
    const r = await Health.queryWorkouts({ startDate, endDate, limit: 100, ascending: true, ...(anchor ? { anchor } : {}) });
    all.push(...r.workouts);
    if (!r.anchor || !r.workouts.length) break;
    anchor = r.anchor;
  }
  return all;
}

/** Sincroniza los últimos días (máx. 7) con Brazada. Devuelve cuántos días traían datos. */
export async function hcSync(tz: string): Promise<number> {
  const now = Date.now();
  const last = lastSync();
  const since = Math.max(last ? last - 2 * DAY_MS : 0, now - WINDOW_DAYS * DAY_MS);
  const start = new Date(since - DAY_MS).toISOString(); // un día extra: el sueño empieza la noche anterior
  const end = new Date(now).toISOString();

  const [sleep, restingHr, hrv, workouts] = await Promise.all([
    readAll('sleep', start, end), readAll('restingHeartRate', start, end), readAll('heartRateVariability', start, end), readWorkouts(start, end),
  ]);
  // FC solo dentro de la ventana de cada entreno: el día entero son miles de muestras.
  const hr = (await Promise.all(workouts.map((w) =>
    Health.readSamples({ dataType: 'heartRate', startDate: w.startDate, endDate: w.endDate, limit: 5000, ascending: true }).then((r) => r.samples),
  ))).flat();

  const data: DayData = { sleep, restingHr, hrv, hr, workouts };
  let n = 0;
  for (let i = WINDOW_DAYS; i >= 0; i--) {
    const date = dayIn(new Date(now - i * DAY_MS).toISOString(), tz);
    const p = buildPayload(date, tz, data);
    if (!p) continue;
    const res = await apiFetch('/api/integrations/health-sync', { method: 'POST', body: JSON.stringify(p) });
    if (!res.ok) throw new Error(`health-sync ${res.status}`);
    n++;
  }
  try { localStorage.setItem(LS_KEY, String(now)); } catch { /* sin almacenamiento */ }
  return n;
}

/** Al abrir la app: sincroniza en silencio si hay permiso y pasaron ≥6 h. */
export async function autoSyncHealthConnect(tz: string): Promise<void> {
  if (!isHealthConnectHost()) return;
  const last = lastSync();
  if (last && Date.now() - last < AUTO_SYNC_MIN_MS) return;
  try {
    const s = await hcStatus();
    if (s.available && s.authorized) await hcSync(tz);
  } catch { /* silencioso */ }
}
