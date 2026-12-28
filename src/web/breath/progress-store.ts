import { PATTERN_IDS, type PatternId } from '../../shared/breath/patterns';
import { NEXT_MINUTES, type AcceptedMinutes } from '../../shared/breath/progress';

/** Duraciones aceptadas y cuándo se preguntó por cada ritmo. Solo en este teléfono. */
export type BreathProgress = { minutes: AcceptedMinutes; asked: Partial<Record<PatternId, string>> };

const KEY = 'breath-progress';
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function loadProgress(): BreathProgress {
  const out: BreathProgress = { minutes: {}, asked: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<BreathProgress> | null;
    for (const id of PATTERN_IDS) {
      if (raw?.minutes?.[id] === NEXT_MINUTES) out.minutes[id] = NEXT_MINUTES;
      const asked = raw?.asked?.[id];
      if (isDate(asked)) out.asked[id] = asked;
    }
  } catch {
    /* dañado o sin permiso: como si no hubiera nada */
  }
  return out;
}

function save(next: BreathProgress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* sin almacenamiento */
  }
}

export function acceptFive(id: PatternId): AcceptedMinutes {
  const p = loadProgress();
  const minutes = { ...p.minutes, [id]: NEXT_MINUTES };
  save({ ...p, minutes });
  return minutes;
}

/** `date` null borra la marca. */
export function setAsked(id: PatternId, date: string | null): void {
  const { minutes, asked } = loadProgress();
  const { [id]: _previous, ...others } = asked;
  save({ minutes, asked: date === null ? others : { ...others, [id]: date } });
}

export function clearAccepted(): AcceptedMinutes {
  save({ ...loadProgress(), minutes: {} });
  return {};
}
