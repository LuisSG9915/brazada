/** Velocidad crítica de nado (CSS): protocolo 400 m + 200 m a máximo esfuerzo sostenible. */
export const CSS_PROTOCOL = 'css_400_200';

export const T400_RANGE = [200, 900] as const;
export const T200_RANGE = [90, 450] as const;

export type CssInput = { t400_s: number; t200_s: number };

/** Mensaje de error en español si los tiempos no son plausibles; null si son válidos. */
export function cssInputError({ t400_s, t200_s }: CssInput): string | null {
  if (!Number.isFinite(t400_s) || !Number.isFinite(t200_s)) return 'Escribe los dos tiempos.';
  if (t400_s < T400_RANGE[0] || t400_s > T400_RANGE[1]) return 'El tiempo de 400 m debe estar entre 3:20 y 15:00.';
  if (t200_s < T200_RANGE[0] || t200_s > T200_RANGE[1]) return 'El tiempo de 200 m debe estar entre 1:30 y 7:30.';
  if (t400_s <= 2 * t200_s) return 'Tu 400 m debe tardar más del doble que tu 200 m. Revisa los tiempos.';
  return null;
}

/** Ritmo CSS en segundos por 100 m: (t400 − t200) / 2. */
export function cssPace100({ t400_s, t200_s }: CssInput): number {
  return Math.round(((t400_s - t200_s) / 2) * 10) / 10;
}

export type SwimZones = { rapido: number; umbral: number; aerobico: number; tecnica: number };

/** Ritmos objetivo por 100 m a partir de la CSS en zonas porcentuales. */
export function swimZones(css: number): SwimZones {
  return {
    rapido: Math.round(css * 0.95),
    umbral: Math.round(css * 1.00),
    aerobico: Math.round(css * 1.07),
    tecnica: Math.round(css * 1.11),
  };
}

/** 95 → "1:35". */
export function fmtMmSs(totalSeconds: number): string {
  const s = Math.round(totalSeconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "6:40" o "400" (segundos) → segundos; null si no se entiende. */
export function parseMmSs(text: string): number | null {
  const t = text.trim();
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  return /^\d{2,3}$/.test(t) ? Number(t) : null;
}
