import { apiJson } from './api';
import type { HomeGear } from '../shared/home-gear';
import type { TrainingProfile } from '../shared/training-profile';

export const TP_CACHE_KEY = 'brazada.training_profile';

type Input = Omit<TrainingProfile, 'updated_at'>;

const looksLikeProfile = (p: unknown): p is TrainingProfile =>
  !!p &&
  typeof p === 'object' &&
  Array.isArray((p as TrainingProfile).week) &&
  Array.isArray((p as TrainingProfile).activities);

function remember(p: TrainingProfile): TrainingProfile {
  try {
    localStorage.setItem(TP_CACHE_KEY, JSON.stringify(p));
  } catch {
    /* almacenamiento no disponible */
  }
  return p;
}

export function cachedTrainingProfile(): TrainingProfile | null {
  try {
    const raw = localStorage.getItem(TP_CACHE_KEY);
    const p = raw ? JSON.parse(raw) : null;
    return looksLikeProfile(p) ? p : null;
  } catch {
    return null;
  }
}

/** Con red guarda la copia; sin red devuelve la última guardada. */
export async function fetchTrainingProfile(): Promise<TrainingProfile | null> {
  try {
    const p = await apiJson<TrainingProfile>('/api/training-profile');
    return looksLikeProfile(p) ? remember(p) : cachedTrainingProfile();
  } catch {
    return cachedTrainingProfile();
  }
}

/** Solo con respuesta fresca de la red; null si falla (no usa la copia guardada). */
export async function fetchFreshTrainingProfile(): Promise<TrainingProfile | null> {
  try {
    const p = await apiJson<TrainingProfile>('/api/training-profile');
    return looksLikeProfile(p) ? remember(p) : null;
  } catch {
    return null;
  }
}

/** No manda el inventario de casa: la copia de esta pantalla puede ser vieja y el servidor conserva el suyo. */
export async function saveTrainingProfile(p: Input): Promise<TrainingProfile> {
  const { casa_detalle: _d, ...equipment } = p.equipment;
  // Tampoco cambia lo marcado en casa si aquí no se tocó.
  const before = cachedTrainingProfile()?.equipment?.casa;
  const keep_home =
    before != null && before.length === equipment.casa.length && before.every((x) => equipment.casa.includes(x));
  const saved = await apiJson<TrainingProfile>('/api/training-profile', {
    method: 'PUT',
    body: JSON.stringify({ ...p, equipment, ...(keep_home ? { keep_home } : {}) }),
  });
  return looksLikeProfile(saved) ? remember(saved) : saved;
}

export async function saveHomeGear(i: { casa: string[]; casa_detalle: HomeGear }): Promise<TrainingProfile> {
  const saved = await apiJson<TrainingProfile>('/api/training-profile/home-gear', {
    method: 'PUT',
    body: JSON.stringify(i),
  });
  return looksLikeProfile(saved) ? remember(saved) : saved;
}

export async function removeEquipmentRemote(
  place: 'natacion' | 'gimnasio' | 'casa',
  item: string,
): Promise<TrainingProfile> {
  const saved = await apiJson<TrainingProfile>('/api/training-profile/remove-equipment', {
    method: 'POST',
    body: JSON.stringify({ place, item }),
  });
  return looksLikeProfile(saved) ? remember(saved) : saved;
}
