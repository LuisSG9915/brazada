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
/** Un entreno anterior: tres series iguales. Tiene más de 7 días para que no decida qué rutina toca. */
export const PARITY_LOG = { date: '2026-11-27', exercise_id: 'fx_Dumbbell_Squat', reps: 25, weight_kg: 8, rir: 2 };
export const summary = (w: { template_id: string; gym_exercises?: any[] }) => [
  w.template_id,
  ...(w.gym_exercises ?? []).map((e) => [e.exercise_id, e.sets, e.reps, e.weight_kg ?? null, e.est_weight_kg ?? null]),
];
// Repeticiones, peso anotado y peso estimado.
export const PARITY_RESULT: ReturnType<typeof summary> = [
  'gym_empuje_tren_sup',
  ['ex_lagartijas', 3, 8, null, null],
  ['fx_Dumbbell_Floor_Press', 3, 8, null, 5],
  ['fx_Dumbbell_Shoulder_Press', 3, 8, null, 5],
  ['fx_Standing_Dumbbell_Triceps_Extension', 3, 10, null, 5],
  ['ex_plancha', 3, 35, null, null],
];
/** Pecho y espalda hace dos días: toca pierna, y la sentadilla sigue desde su registro anterior. */
export const PARITY_RECENT = ['ex_lagartijas', 'ex_remo_mancuerna'].flatMap((exercise_id, i) =>
  [1, 2, 3].map((n) => ({
    id: `r${i}${n}`,
    workout_id: 'w2',
    ord: i * 3 + n,
    exercise_id,
    reps: 10,
    weight_kg: i ? 8 : null,
    rir: 2,
  })),
);
export const PARITY_RECENT_DATE = '2026-12-05';
export const PARITY_RECENT_RESULT: ReturnType<typeof summary> = [
  'gym_pierna_potencia',
  ['fx_Dumbbell_Squat', 3, 26, 8, null],
  ['fx_Stiff-Legged_Dumbbell_Deadlift', 3, 8, null, 8],
  ['fx_Butt_Lift_Bridge', 3, 8, null, null],
  ['ex_zancadas', 3, 8, null, null],
  ['fx_Standing_Dumbbell_Calf_Raise', 3, 10, null, 8],
];
/** Mañana (martes) se nada: cuidado ligero del hombro. */
export const PARITY_SWIM = {
  activities: ['casa' as const, 'natacion' as const],
  week: PARITY_PROFILE.week.map((d, i) => (i === 1 ? { ...d, activity: 'natacion' as const } : d)),
};
export const PARITY_SWIM_RESULT: ReturnType<typeof summary> = [
  'gym_casa_fuerza_core',
  ['ex_lagartijas', 2, 8, null, null],
  ['fx_Bodyweight_Squat', 3, 8, null, null],
  ['fx_Single_Leg_Glute_Bridge', 3, 8, null, null],
  ['ex_plancha', 3, 40, null, null],
  ['ex_bird_dog', 3, 12, null, null],
];
