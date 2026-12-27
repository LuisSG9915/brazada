import { isLocalDate, localDate } from '../shared/dates';

export const DEFAULT_TZ = 'America/Mexico_City';
const TZ_KEY = 'brazada_tz';

function isValidTz(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

let cachedTz: string | null = null;

export function getUserTz(): string {
  if (cachedTz) return cachedTz;
  try {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(TZ_KEY) : null;
    if (stored && isValidTz(stored)) {
      cachedTz = stored;
      return stored;
    }
  } catch {
    /* sin almacenamiento */
  }
  return DEFAULT_TZ;
}

export function setUserTz(tz: string | null | undefined): void {
  const next = tz && isValidTz(tz) ? tz : DEFAULT_TZ;
  cachedTz = next;
  try {
    if (typeof localStorage !== 'undefined') {
      if (tz && isValidTz(tz)) localStorage.setItem(TZ_KEY, next);
      else localStorage.removeItem(TZ_KEY);
    }
  } catch {
    /* sin almacenamiento */
  }
}

/** Hora local (0–23) en la zona dada; medianoche es 0. */
export function hourInTz(tz = getUserTz(), now = new Date()): number {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(now)
    .find((p) => p.type === 'hour')?.value;
  return Number(h) % 24;
}

export const todayLocal = (tz = getUserTz()) => localDate(new Date().toISOString(), tz);

export function queryDate(): string | null {
  if (typeof location === 'undefined') return null;
  const v = new URLSearchParams(location.search).get('date');
  return v && isLocalDate(v) ? v : null;
}
