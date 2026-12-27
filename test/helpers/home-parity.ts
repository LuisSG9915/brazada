import { EMPTY_GEAR } from '../../src/shared/home-gear';
import { defaultTrainingProfile, type TrainingProfile } from '../../src/shared/training-profile';

/** Mismo caso para el servidor (`test/worker`) y el teléfono (`test/web`): los dos deben dar `PARITY_RESULT`. */
export const PARITY_DATE = '2026-12-07';
const base = defaultTrainingProfile();
export const PARITY_PROFILE: TrainingProfile = {
  activities: ['casa'],
  equipment: {
    natacion: [],
    gimnasio: [],
    casa: ['mancuernas'],
    casa_detalle: {
      ...EMPTY_GEAR,
      dumbbells: {
        fixed: [
          { kg: 5, count: 2 },
          { kg: 8, count: 2 },
          { kg: 15, count: 1 },
        ],
        adjustable: null,
      },
    },
  },
  week: base.week.map((d) => ({ ...d, activity: 'casa' as const, minutes: 45 })),
  onboarding_state: 'done',
  updated_at: '2026-12-01T00:00:00.000Z',
};
export const PARITY_BODY_KG = 80;
/** Un entreno anterior: tres series iguales. */
export const PARITY_LOG = { date: '2026-12-04', exercise_id: 'fx_Dumbbell_Squat', reps: 25, weight_kg: 8, rir: 2 };
export const summary = (w: { template_id: string; gym_exercises?: any[] }) => [
  w.template_id,
  ...(w.gym_exercises ?? []).map((e) => [e.exercise_id, e.sets, e.reps, e.weight_kg ?? null, e.est_weight_kg ?? null]),
];
// Repeticiones, peso anotado y peso estimado. El remo es de una mano, pero 15 kg pasa de la estimación.
export const PARITY_RESULT: ReturnType<typeof summary> = [
  'gym_fullbody_nadador',
  ['ex_remo_mancuerna', 3, 8, null, 8],
  ['fx_Dumbbell_Squat', 3, 26, 8, null],
  ['ex_lagartijas', 3, 8, null, null],
  ['fx_External_Rotation', 3, 15, null, null],
  ['ex_plancha', 3, 35, null, null],
];
