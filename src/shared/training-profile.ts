import { EMPTY_GEAR, EXTRAS, resolveGear, type Extra, type HomeGear } from './home-gear';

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
  /** `casa_detalle` falta en perfiles que no han capturado su inventario. */
  equipment: { natacion: string[]; gimnasio: string[]; casa: string[]; casa_detalle?: HomeGear };
  week: DayPlanEntry[]; // 7 entradas, índice 0 = lunes
  onboarding_state: 'pending' | 'done' | 'skipped';
  updated_at: string;
};

export const SPORT_ACTIVITIES = ['carrera', 'bici', 'futbol'] as const;
export type SportActivity = (typeof SPORT_ACTIVITIES)[number];
export const ACTIVITIES = ['natacion', 'gimnasio', 'casa', 'caminata', ...SPORT_ACTIVITIES] as const;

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

export function removeEquipment(
  p: TrainingProfile,
  place: 'natacion' | 'gimnasio' | 'casa',
  item: string,
): TrainingProfile {
  if (place === 'casa') {
    const d = p.equipment.casa_detalle ?? EMPTY_GEAR;
    const withDetail = (casa_detalle: HomeGear, casa = p.equipment.casa): TrainingProfile => ({
      ...p,
      equipment: { ...p.equipment, casa, casa_detalle },
    });
    if (item === 'banco_inclinable') return withDetail({ ...d, bench: d.bench === 'inclinable' ? 'plano' : d.bench });
    if (item === 'banco_plano') return withDetail({ ...d, bench: 'no' });
    if ((EXTRAS as readonly string[]).includes(item)) {
      const isBall = (x: string) => x === 'pelota_grande' || x === 'balon';
      const balls = resolveGear(p).extras.filter((x) => isBall(x) && x !== item);
      const extras: Extra[] = [...d.extras.filter((x) => !isBall(x) && x !== item), ...balls];
      // Sin ninguna de las dos, «pelota» deja de estar marcada: si no, volvería a contar como ambas.
      return withDetail(
        { ...d, extras },
        balls.length ? p.equipment.casa : p.equipment.casa.filter((i) => i !== 'pelota'),
      );
    }
  }
  return { ...p, equipment: { ...p.equipment, [place]: p.equipment[place].filter((i) => i !== item) } };
}
