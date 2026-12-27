import type { TrainingProfile } from '../shared/training-profile';
import { cachedTrainingProfile } from './training-profile';

export type Place = 'casa' | 'gimnasio';
export const PLACES: [Place, string][] = [
  ['casa', 'Casa'],
  ['gimnasio', 'Gimnasio'],
];
const KEY = 'brazada.training_place';

/** Dónde entrena según su perfil; `null` si marcó casa y gimnasio, y entonces hay que preguntar. */
export function fixedPlace(tp: Pick<TrainingProfile, 'activities'> | null = cachedTrainingProfile()): Place | null {
  const home = tp?.activities.includes('casa');
  const gym = tp?.activities.includes('gimnasio');
  return home && gym ? null : home ? 'casa' : 'gimnasio';
}

/** Lo que contestó la última vez en este teléfono. */
export function lastPlace(): Place {
  try {
    return localStorage.getItem(KEY) === 'casa' ? 'casa' : 'gimnasio';
  } catch {
    return 'gimnasio';
  }
}
export function savePlace(p: Place): void {
  try {
    localStorage.setItem(KEY, p);
  } catch {
    /* sin almacenamiento */
  }
}
export const currentPlace = (): Place => fixedPlace() ?? lastPlace();
