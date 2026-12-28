import { addDays } from './dates';

/** Zonas de dolor que se pueden anotar, en el orden en que se muestran. */
export const PAIN_REGIONS = [
  'hombro_izq',
  'hombro_der',
  'codo_izq',
  'codo_der',
  'muneca_izq',
  'muneca_der',
  'cuello',
  'espalda_baja',
  'cadera_izq',
  'cadera_der',
  'rodilla_izq',
  'rodilla_der',
  'tobillo_izq',
  'tobillo_der',
  'pantorrilla_izq',
  'pantorrilla_der',
  'otro',
] as const;
export type PainRegion = (typeof PAIN_REGIONS)[number];

const PART: Record<string, string> = {
  hombro: 'Hombro',
  codo: 'Codo',
  muneca: 'Muñeca',
  cuello: 'Cuello',
  espalda: 'Espalda baja',
  cadera: 'Cadera',
  rodilla: 'Rodilla',
  tobillo: 'Tobillo',
  pantorrilla: 'Pantorrilla',
  otro: 'Otro',
};
const FEMALE = new Set(['muneca', 'cadera', 'rodilla', 'pantorrilla']);

/** «Rodilla izquierda», o «Rodilla izq.» si es corto. Una zona desconocida se muestra tal cual. */
export function painLabel(region: string, short = false): string {
  const [part = '', side] = region.split('_');
  const name = PART[part];
  if (!name) return region;
  if (side !== 'izq' && side !== 'der') return name;
  if (short) return `${name} ${side}.`;
  return `${name} ${side === 'izq' ? 'izquierd' : 'derech'}${FEMALE.has(part) ? 'a' : 'o'}`;
}

export type PainEntry = { region: string; level: number };

export function parsePainRegions(raw: string | null | undefined): PainEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: PainEntry[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item.region === 'string' &&
        typeof item.level === 'number' &&
        Number.isFinite(item.level) &&
        item.level > 0
      ) {
        out.push({ region: item.region, level: item.level });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Días que se recuerda un dolor sin que la persona vuelva a contestar. */
const CARRY_DAYS = 14;
/** Una molestia menor no se arrastra: cambia poco la rutina y preguntar a diario cansa. */
const CARRY_LEVEL = 4;

/** Fila de bienestar; `unknown` porque el teléfono las guarda sin tipo. */
export type PainRow = { local_date?: unknown; pain_regions?: unknown; deleted_at?: unknown };

/** Respuesta explícita de «no me duele nada»; sin respuesta es null. */
export const NO_PAIN = '[]';
/** ¿La persona contestó sobre dolor? Datos del reloj, ánimo o la escala de dolor muscular no cuentan. */
const answered = (w: PainRow) => !w.deleted_at && w.pain_regions != null;

const CHECKIN_FIELDS = [
  'sleep_h',
  'sleep_quality',
  'fatigue',
  'stress',
  'soreness',
  'hooper',
  'mood',
  'resting_hr',
  'hrv_ms',
  'spo2_pct',
] as const;
/** ¿Hay check-in o datos del reloj? Contestar solo cómo sigue un dolor no cuenta: aún falta preguntar lo demás. */
export const hasCheckinData = (w: object | null | undefined): boolean =>
  w != null && CHECKIN_FIELDS.some((k) => (w as Record<string, unknown>)[k] != null);

/** Dolor de un día anterior que sigue sin respuesta hoy. Manda la última vez que contestó. */
export function carriedPain(rows: readonly PainRow[], date: string): { date: string; regions: PainEntry[] } | null {
  const from = addDays(date, -CARRY_DAYS);
  let last: PainRow | null = null;
  for (const w of rows) {
    const d = String(w.local_date);
    if (d < from || d > date || !answered(w)) continue;
    if (!last || d > String(last.local_date)) last = w;
  }
  if (!last || last.local_date === date) return null;
  const regions = parsePainRegions(last.pain_regions as string | null).filter((p) => p.level >= CARRY_LEVEL);
  return regions.length ? { date: String(last.local_date), regions } : null;
}

/** Bienestar de hoy con el dolor que sigue pendiente de respuesta. */
export function withCarriedPain<T extends object>(
  today: T | null,
  rows: readonly PainRow[],
  date: string,
): T | (T & { pain_regions: string }) | { pain_regions: string } | null {
  const carried = carriedPain(rows, date);
  return carried ? { ...today, pain_regions: JSON.stringify(carried.regions) } : today;
}

export type PainAnswer = 'nada' | 'mejor' | 'igual' | 'peor';
/** Niveles de hoy según cómo dice que sigue. */
export function followUpPain(regions: readonly PainEntry[], answer: PainAnswer): PainEntry[] {
  if (answer === 'nada') return [];
  return regions.map(({ region, level }) => ({
    region,
    level: answer === 'mejor' ? (level >= 7 ? 5 : 3) : answer === 'peor' ? Math.max(level, 7) : level,
  }));
}
