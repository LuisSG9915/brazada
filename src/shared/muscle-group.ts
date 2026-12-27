import type { CatalogExercise } from './workout-templates';

const foldMuscle = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export type MuscleGroup = 'pecho' | 'espalda' | 'hombro' | 'brazo' | 'pierna' | 'gluteo' | 'core';
export const MUSCLE_GROUPS: [MuscleGroup, string][] = [
  ['pecho', 'Pecho'],
  ['espalda', 'Espalda'],
  ['hombro', 'Hombro'],
  ['brazo', 'Brazo'],
  ['pierna', 'Pierna'],
  ['gluteo', 'Glúteo'],
  ['core', 'Core'],
];
export const GROUP_OF: Record<string, MuscleGroup> = {
  pecho: 'pecho',
  espalda: 'espalda',
  trapecio: 'espalda',
  'espalda baja': 'espalda',
  cuello: 'espalda',
  hombro: 'hombro',
  biceps: 'brazo',
  triceps: 'brazo',
  antebrazo: 'brazo',
  cuadriceps: 'pierna',
  femoral: 'pierna',
  pantorrilla: 'pierna',
  aductores: 'pierna',
  abductores: 'gluteo',
  gluteo: 'gluteo',
  core: 'core',
};

/** Grupo del músculo principal (el primero de la lista). */
export const muscleOf = (ex: Pick<CatalogExercise, 'muscle_groups'>): MuscleGroup | null =>
  GROUP_OF[foldMuscle(ex.muscle_groups[0] ?? '')] ?? null;
