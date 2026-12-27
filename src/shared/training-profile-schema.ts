import { z } from 'zod';
import {
  ACTIVITIES,
  COMBINE_OPTIONS,
  GYM_EQUIPMENT,
  HOME_EQUIPMENT,
  POOL_EQUIPMENT,
  withCombine,
  type DayPlanEntry,
  type TrainingProfile,
} from './training-profile';

const unique = <T extends z.ZodType>(item: T) =>
  z.array(item).refine((a) => new Set(a).size === a.length, 'sin duplicados');

const dayEntry = z
  .object({
    activity: z.enum([...ACTIVITIES, 'descanso']),
    minutes: z
      .number()
      .int()
      .min(15)
      .max(120)
      .refine((m) => m % 15 === 0, 'múltiplo de 15'),
    coach: z.boolean(),
    combine: z.enum(COMBINE_OPTIONS).optional().catch(undefined),
  })
  .refine((e) => !e.coach || e.activity === 'natacion' || e.activity === 'gimnasio', {
    message: 'entrenador solo en natación o gimnasio',
    path: ['coach'],
  })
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
