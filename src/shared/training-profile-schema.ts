import { z } from 'zod';
import { BENCHES, EXTRAS, sameKg, type HomeGear } from './home-gear';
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

const kg = z.number().min(0.5).max(100);
const count = z.union([z.literal(1), z.literal(2)]);
const weights = z.object({
  fixed: z
    .array(z.object({ kg, count }))
    .max(30)
    .refine((a) => a.every((x, i) => !a.slice(0, i).some((y) => sameKg(x.kg, y.kg))), 'sin pesos repetidos'),
  adjustable: z
    .object({ min_kg: kg, max_kg: kg, step_kg: z.number().min(0.25).max(50), count })
    .refine((a) => a.min_kg < a.max_kg, 'el mínimo debe ser menor que el máximo')
    .nullable(),
});
const homeGear: z.ZodType<HomeGear> = z.object({
  bench: z.enum(BENCHES),
  extras: unique(z.enum(EXTRAS)),
  dumbbells: weights,
  kettlebells: weights,
});
const casa = unique(z.enum(HOME_EQUIPMENT));
export const homeGearInput = z.object({ casa, casa_detalle: homeGear });

export const trainingProfileInput: z.ZodType<Omit<TrainingProfile, 'updated_at'>> = z.object({
  activities: unique(z.enum(ACTIVITIES)),
  equipment: z.object({
    natacion: unique(z.enum(POOL_EQUIPMENT)),
    gimnasio: unique(z.enum(GYM_EQUIPMENT)),
    casa,
    casa_detalle: homeGear.optional(),
  }),
  week: z.array(dayEntry).length(7),
  onboarding_state: z.enum(['pending', 'done', 'skipped']),
});
