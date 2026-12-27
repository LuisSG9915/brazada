import { addDays } from './dates';

export const HABIT_KINDS = ['check', 'min', 'max'] as const;
export const HABIT_SOURCES = ['manual', 'steps', 'sleep'] as const;
export type HabitKind = (typeof HABIT_KINDS)[number];
export type HabitSource = (typeof HABIT_SOURCES)[number];
export type Habit = {
  id: string;
  name: string;
  kind: HabitKind;
  target?: number | null;
  unit?: string | null;
  source: HabitSource;
  status: 'activo' | 'archivado';
  deleted_at?: string | null;
};
export type HabitLog = { id: string; habit_id: string; local_date: string; value: number; deleted_at?: string | null };

export const MAX_HABITS = 8;
export const HABIT_NAME_MAX = 60;
export const HABIT_UNIT_MAX = 20;
export const HABIT_VALUE_MAX = 200_000;

/** Id del registro de un día: dos teléfonos convergen en la misma fila. */
export const habitLogId = (habitId: string, date: string) => `${habitId}_${date}`;

export function habitValid(h: Pick<Habit, 'kind' | 'target' | 'source'>): boolean {
  if (h.source !== 'manual' && h.kind !== 'min') return false;
  if (h.kind === 'check') return h.target == null;
  return h.target != null && h.target <= HABIT_VALUE_MAX && (h.kind === 'min' ? h.target > 0 : h.target >= 0);
}

/** ¿Se cumplió ese día? null = sin registro: en un hábito de máximo, no anotar nada no cuenta como cumplirlo. */
export function habitMet(h: Pick<Habit, 'kind' | 'target'>, value: number | null | undefined): boolean | null {
  if (value == null) return null;
  if (h.kind === 'check') return value >= 1;
  return h.kind === 'min' ? value >= (h.target ?? Infinity) : value <= (h.target ?? -1);
}

/** Paso de los botones + y −: de 1 en 1 para copas o vasos, de 10 en 10 para minutos. */
export const habitStep = (target: number | null | undefined) =>
  (target ?? 0) >= 1000 ? 500 : (target ?? 0) >= 20 ? 10 : 1;

export const lastDays = (today: string, n: number): string[] =>
  Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));

export type HabitPreset = Pick<Habit, 'name' | 'kind' | 'source'> & { target?: number; unit?: string };
export const HABIT_PRESETS: HabitPreset[] = [
  { name: 'Caminar', kind: 'min', target: 7000, unit: 'pasos', source: 'steps' },
  { name: 'Dormir', kind: 'min', target: 7, unit: 'h', source: 'sleep' },
  { name: 'Alcohol', kind: 'max', target: 0, unit: 'copas', source: 'manual' },
  { name: 'Sin pantallas antes de dormir', kind: 'check', source: 'manual' },
  { name: 'Estirar', kind: 'min', target: 10, unit: 'min', source: 'manual' },
];
