const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const minutes = (t: string) => { const m = HHMM.exec(t); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** Horas dormidas entre "HH:MM" de dormir y de despertar (cruza la medianoche). null si falta o es inválido. */
export function sleepHours(bed: string, wake: string): number | null {
  const b = minutes(bed), w = minutes(wake);
  if (b == null || w == null || b === w) return null;
  const diff = (w - b + 24 * 60) % (24 * 60);
  return Math.round((diff / 60) * 100) / 100;
}

export function formatHours(h: number): string {
  const total = Math.round(h * 60);
  const hh = Math.floor(total / 60), mm = total % 60;
  if (!hh) return `${mm} min`;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

export const isHHMM = (t: string) => HHMM.test(t);
