/** Fecha local YYYY-MM-DD de un instante en la zona `tz`. */
export function localDate(instantIso: string, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(instantIso),
  );
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function ageOn(birthDate: string, onDate: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [y, m, d] = onDate.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

export function isLocalDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Instante UTC ISO cuyo día en la zona `tz` coincide exactamente con `targetDate`. */
export function isoForLocalDate(targetDate: string, tz: string): string {
  const base = Date.parse(`${targetDate}T12:00:00.000Z`);
  for (const offsetH of [0, 12, -12]) {
    const iso = new Date(base + offsetH * 3600_000).toISOString();
    if (localDate(iso, tz) === targetDate) return iso;
  }
  return `${targetDate}T12:00:00.000Z`;
}

export function formatShortDateEs(date: string): string {
  return new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', day: 'numeric', month: 'short' })
    .format(new Date(`${date}T00:00:00Z`))
    .replace(/\.$/, '');
}

/** Los 7 días (lunes a domingo) de la semana que contiene `date`. */
export function weekOf(date: string): string[] {
  const dow = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7; // lunes = 0
  const monday = addDays(date, -dow);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}
