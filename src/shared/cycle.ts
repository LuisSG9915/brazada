import { addDays } from './dates';

/**
 * Ciclo menstrual: inicios de periodo, promedio de ciclos (válidos de 21 a 45 días),
 * fase estimada y próximo periodo. Es una estimación orientativa de bienestar:
 * no es método anticonceptivo ni diagnóstico médico. Funciones puras.
 */

export type CycleLogRow = {
  id?: string;
  local_date: string;
  flow: number | null; // 0 (nada) … 4 (mucho)
  symptoms?: string | null; // JSON de claves
  notes?: string | null;
  updated_at?: string;
  deleted_at?: string | null;
};

export const CYCLEDisclaimer =
  'Estimación orientativa de bienestar. No es un método anticonceptivo ni un diagnóstico médico.';

export const FLOW_LABEL: Record<number, string> = {
  0: 'Sin sangrado',
  1: 'Poquito',
  2: 'Normal',
  3: 'Mucho',
  4: 'Mucho más',
};

export const CYCLE_SYMPTOMS = [
  { id: 'colicos', label: 'Cólicos' },
  { id: 'cabeza', label: 'Dolor de cabeza' },
  { id: 'sensibilidad', label: 'Sensibilidad' },
  { id: 'cansancio', label: 'Cansancio' },
  { id: 'antojos', label: 'Antojos' },
  { id: 'animobajo', label: 'Ánimo bajo' },
] as const;

export type CyclePhase = 'menstruacion' | 'folicular' | 'ovulacion' | 'lutea';

export const PHASE_LABEL: Record<CyclePhase, string> = {
  menstruacion: 'Menstruación',
  folicular: 'Fase folicular',
  ovulacion: 'Ventana fértil (estimada)',
  lutea: 'Fase lútea',
};

/** Ciclos válidos para el promedio: entre 21 y 45 días. */
export const CYCLE_MIN_DAYS = 21;
export const CYCLE_MAX_DAYS = 45;

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/**
 * Inicios de periodo: primer día de cada tanda de días con flujo > 0.
 * Un solo día intermedio sin flujo o sin registrar sigue siendo el mismo periodo;
 * un hueco de dos días o más abre uno nuevo. Un manchado leve de uno o dos días a menos de 21 días del inicio
 * anterior no es un periodo: contarlo partiría el ciclo y movería todas las estimaciones.
 */
export function periodStarts(logs: CycleLogRow[]): string[] {
  const live = logs
    .filter((l) => !l.deleted_at && l.flow != null && l.flow > 0)
    .sort((a, b) => a.local_date.localeCompare(b.local_date));
  const runs: { start: string; days: number; maxFlow: number }[] = [];
  let prev: string | null = null;
  for (const l of live) {
    if (prev === null || daysBetween(prev, l.local_date) > 2) runs.push({ start: l.local_date, days: 0, maxFlow: 0 });
    const run = runs[runs.length - 1]!;
    run.days++;
    run.maxFlow = Math.max(run.maxFlow, l.flow!);
    prev = l.local_date;
  }
  const starts: string[] = [];
  for (const r of runs) {
    const last = starts[starts.length - 1];
    const spotting = r.maxFlow <= 1 && r.days <= 2;
    if (last && spotting && daysBetween(last, r.start) < CYCLE_MIN_DAYS) continue;
    starts.push(r.start);
  }
  return starts;
}

/** Días sin periodo a partir de los cuales se recomienda hablarlo con un profesional (amenorrea secundaria: 3 meses). */
export const AMENORRHEA_DAYS = 90;

export const AMENORRHEA_NOTE =
  'Llevas más de 3 meses sin registrar un periodo. Puede tener muchas causas (embarazo, anticonceptivos, estrés, lactancia) ' +
  'y también puede ser una señal de que el cuerpo no recibe la energía que necesita para lo que entrenas. ' +
  'Conviene comentarlo con un médico o una médica; la app no puede diagnosticarlo.';

/**
 * Días desde el último inicio de periodo si pasan de `AMENORRHEA_DAYS`; null si no aplica.
 * Solo con al menos dos periodos registrados: así no se alarma a quien apenas empieza a usar el calendario.
 */
export function amenorrheaDays(logs: CycleLogRow[], date: string): number | null {
  const starts = periodStarts(logs);
  if (starts.length < 2) return null;
  const since = daysBetween(starts[starts.length - 1]!, date);
  return since > AMENORRHEA_DAYS ? since : null;
}

export type CycleSummary = {
  /** Todos los inicios de periodo detectados. */
  starts: string[];
  /** Promedio de ciclos válidos (21–45 días); null con menos de dos inicios. */
  avgLength: number | null;
  min: number | null;
  max: number | null;
  /** Los ciclos varían tanto que no se estima la ventana fértil ni una sola fecha. */
  irregular: boolean;
  /** Próximo periodo estimado desde el último inicio; null sin promedio. */
  nextPeriod: string | null;
  /** Días pasados desde la fecha estimada sin un inicio nuevo (0 si aún no llega); null sin estimación. */
  daysLate: number | null;
  /** Día del ciclo (1-based) respecto al último inicio; null si no hay inicio o la fecha es anterior. */
  dayOfCycle: number | null;
  /** Fase estimada; null sin promedio de ciclos (hace falta al menos un ciclo completo). */
  phase: CyclePhase | null;
};

/** Diferencia entre el ciclo más largo y el más corto a partir de la cual se consideran irregulares. */
export const IRREGULAR_SPREAD_DAYS = 9;
/** La ovulación suele ocurrir unos 14 días antes del siguiente periodo; lo que varía es lo que la precede. */
const LUTEAL_DAYS = 14;

/**
 * Fase estimada a partir del último inicio y del promedio: menstruación días 1–5 y ventana fértil contada hacia atrás
 * desde el próximo periodo. La ventana es ancha (6 días antes y 2 después de la ovulación, más la mitad de lo que
 * varían los ciclos) porque la fecha exacta no se puede saber con el calendario.
 */
export function cyclePhase(
  date: string,
  lastStart: string | null,
  avgLength: number | null,
  spread = 0,
): CyclePhase | null {
  if (!lastStart || avgLength == null) return null;
  const d = daysBetween(lastStart, date);
  // Pasada la fecha estimada del próximo periodo ya no hay base para estimar la fase.
  if (d < 0 || d >= avgLength) return null;
  if (d <= 4) return 'menstruacion';
  if (spread >= IRREGULAR_SPREAD_DAYS) return null;
  const ovulation = avgLength - LUTEAL_DAYS;
  const extra = Math.ceil(spread / 2);
  if (d < ovulation - 6 - extra) return 'folicular';
  return d <= ovulation + 2 + extra ? 'ovulacion' : 'lutea';
}

/** Resumen del ciclo a partir de los registros vigentes hasta `date`. */
export function cycleSummary(logs: CycleLogRow[], date: string): CycleSummary {
  const starts = periodStarts(logs.filter((l) => l.local_date <= date));
  const lengths: number[] = [];
  for (let i = 1; i < starts.length; i++) {
    const len = daysBetween(starts[i - 1], starts[i]);
    if (len >= CYCLE_MIN_DAYS && len <= CYCLE_MAX_DAYS) lengths.push(len);
  }
  const avgLength = lengths.length ? Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length) : null;
  const lastStart = starts.length ? starts[starts.length - 1] : null;
  const d = lastStart ? daysBetween(lastStart, date) : null;
  const spread = lengths.length ? Math.max(...lengths) - Math.min(...lengths) : 0;
  const nextPeriod = lastStart && avgLength ? addDays(lastStart, avgLength) : null;
  return {
    starts,
    avgLength,
    min: lengths.length ? Math.min(...lengths) : null,
    max: lengths.length ? Math.max(...lengths) : null,
    irregular: spread >= IRREGULAR_SPREAD_DAYS,
    nextPeriod,
    daysLate: nextPeriod ? Math.max(0, daysBetween(nextPeriod, date)) : null,
    dayOfCycle: d != null && d >= 0 ? d + 1 : null,
    phase: cyclePhase(date, lastStart, avgLength, spread),
  };
}
