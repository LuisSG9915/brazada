import { z } from 'zod';

export type Activity = 'natacion' | 'gimnasio' | 'casa' | 'caminata' | 'carrera' | 'bici' | 'futbol';
export type DayActivity = Activity | 'descanso';

export const POOL_EQUIPMENT = ['aletas', 'paletas', 'pull_buoy', 'snorkel', 'tabla'] as const;
export const GYM_EQUIPMENT = ['barra', 'maquinas', 'poleas', 'mancuernas', 'kettlebell', 'ligas', 'pelota'] as const;
export const HOME_EQUIPMENT = ['ligas', 'mancuernas', 'kettlebell', 'pelota', 'tapete'] as const;

/** Cardio que se agrega al final de una sesión de pesas. */
export const COMBINE_OPTIONS = ['cuerda', 'sin_impacto'] as const;
export type Combine = (typeof COMBINE_OPTIONS)[number];
export const COMBINE_LABEL: Record<Combine, string> = { cuerda: 'Cuerda', sin_impacto: 'Cardio sin impacto' };
export const canCombine = (d: { activity: DayActivity; coach: boolean }): boolean =>
  (d.activity === 'gimnasio' || d.activity === 'casa') && !d.coach;

export type DayPlanEntry = { activity: DayActivity; minutes: number; coach: boolean; combine?: Combine };
/** Pone o quita la combinación; la clave se omite si no hay o si el día no la admite. */
export function withCombine(d: DayPlanEntry, combine: Combine | undefined = d.combine): DayPlanEntry {
  const { combine: _c, ...rest } = d;
  return combine && canCombine(rest) ? { ...rest, combine } : rest;
}

export type TrainingProfile = {
  activities: Activity[];
  equipment: { natacion: string[]; gimnasio: string[]; casa: string[] };
  week: DayPlanEntry[]; // 7 entradas, índice 0 = lunes
  onboarding_state: 'pending' | 'done' | 'skipped';
  updated_at: string;
};

export const SPORT_ACTIVITIES = ['carrera', 'bici', 'futbol'] as const;
export type SportActivity = (typeof SPORT_ACTIVITIES)[number];
const ACTIVITIES = ['natacion', 'gimnasio', 'casa', 'caminata', ...SPORT_ACTIVITIES] as const;
const unique = <T extends z.ZodType>(item: T) =>
  z.array(item).refine((a) => new Set(a).size === a.length, 'sin duplicados');

const dayEntry = z.object({
  activity: z.enum([...ACTIVITIES, 'descanso']),
  minutes: z.number().int().min(15).max(120).refine((m) => m % 15 === 0, 'múltiplo de 15'),
  coach: z.boolean(),
  combine: z.enum(COMBINE_OPTIONS).optional().catch(undefined),
}).refine((e) => !e.coach || e.activity === 'natacion' || e.activity === 'gimnasio',
  { message: 'entrenador solo en natación o gimnasio', path: ['coach'] })
  // Se quita en vez de rechazar: una app anterior puede cambiar la actividad del día y arrastrar el campo.
  .transform((d): DayPlanEntry => withCombine(d));

export const trainingProfileInput: z.ZodType<Omit<TrainingProfile, 'updated_at'>> = z.object({
  activities: unique(z.enum(ACTIVITIES)),
  equipment: z.object({
    natacion: unique(z.enum(POOL_EQUIPMENT)),
    gimnasio: unique(z.enum(GYM_EQUIPMENT)),
    casa: unique(z.enum(HOME_EQUIPMENT)),
  }),
  week: z.array(dayEntry).length(7),
  onboarding_state: z.enum(['pending', 'done', 'skipped']),
});

export function defaultTrainingProfile(): Omit<TrainingProfile, 'updated_at'> {
  return {
    activities: [],
    equipment: { natacion: [...POOL_EQUIPMENT], gimnasio: [...GYM_EQUIPMENT], casa: [] },
    week: Array.from({ length: 7 }, () => ({ activity: 'descanso' as const, minutes: 60, coach: false })),
    onboarding_state: 'pending',
  };
}

/** 'YYYY-MM-DD' → 0 lunes … 6 domingo. */
export function weekdayIndex(date: string): number {
  return (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7;
}

export function planForDate(p: TrainingProfile, date: string): DayPlanEntry {
  const e = p.week[weekdayIndex(date)];
  if (e.activity !== 'descanso' && !p.activities.includes(e.activity)) {
    return { activity: 'descanso', minutes: e.minutes, coach: false };
  }
  return e;
}

/** Lugares/equipo permitidos: 'casa' (peso corporal) más lo marcado; el gimnasio incluye casa. */
export function allowedPlaces(p: TrainingProfile, activity: 'gimnasio' | 'casa'): Set<string> {
  return new Set(['casa', ...(activity === 'gimnasio' ? p.equipment.gimnasio : p.equipment.casa)]);
}

export function removeEquipment(p: TrainingProfile, place: 'natacion' | 'gimnasio' | 'casa', item: string): TrainingProfile {
  return { ...p, equipment: { ...p.equipment, [place]: p.equipment[place].filter((i) => i !== item) } };
}
