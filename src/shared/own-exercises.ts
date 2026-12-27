/** Opciones al crear un ejercicio propio: el primer músculo decide en qué grupo aparece y qué cuenta como carga. */
export const OWN_MUSCLES = [
  'pecho',
  'espalda',
  'hombro',
  'bíceps',
  'tríceps',
  'cuádriceps',
  'femoral',
  'glúteo',
  'pantorrilla',
  'core',
] as const;
export const OWN_PLACES = ['casa', 'ligas', 'mancuernas', 'kettlebell', 'pelota', 'gimnasio'] as const;
export const EXERCISE_NAME_MAX = 80;
export type OwnExerciseInput = {
  name: string;
  muscle: (typeof OWN_MUSCLES)[number];
  place: (typeof OWN_PLACES)[number];
};
