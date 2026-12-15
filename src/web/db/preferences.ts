import { cacheDetailMode } from '../detail-mode';
import { cacheMascotName } from '../mascot-name';
import { localDb, save } from './local';

export type MovementProfile = 'sedentario' | 'gym' | 'deporte';
const MP_KEY = 'brazada.movement_profile';
const isMovementProfile = (v: unknown): v is MovementProfile => v === 'sedentario' || v === 'gym' || v === 'deporte';

export function getMovementProfile(): MovementProfile | null {
  try {
    const v = localStorage.getItem(MP_KEY);
    return isMovementProfile(v) ? v : null;
  } catch { return null; }
}

export function cacheMovementProfile(mp: MovementProfile | null): void {
  try {
    if (mp) localStorage.setItem(MP_KEY, mp);
    else localStorage.removeItem(MP_KEY);
  } catch { /* sin almacenamiento */ }
}

/**
 * Mezcla preferencias en el perfil local y las encola. Sin perfil local no hace nada:
 * un perfil parcial borraría en el servidor los datos que aún no se han descargado.
 */
export async function patchProfile(patch: Record<string, unknown>): Promise<void> {
  try {
    const prev = await localDb.table('profile').get('profile');
    if (prev) await save('profile', { ...prev, ...patch });
  } catch { /* sin IndexedDB */ }
}

/** Refleja el perfil del servidor en la caché síncrona; sube lo que solo existía en este dispositivo. */
export async function hydratePreferences(profile: Record<string, unknown>): Promise<void> {
  const upload: Record<string, unknown> = {};
  let name: string | null = null, detail: string | null = null;
  try {
    name = localStorage.getItem('brazada.mascot_name');
    detail = localStorage.getItem('brazada.detail_mode');
  } catch { /* sin almacenamiento */ }
  if (typeof profile.mascot_name === 'string') cacheMascotName(profile.mascot_name);
  else if (name) upload.mascot_name = name;
  if (typeof profile.detail_mode === 'number') cacheDetailMode(profile.detail_mode === 1);
  else if (detail === '1') upload.detail_mode = 1;
  if (isMovementProfile(profile.movement_profile)) cacheMovementProfile(profile.movement_profile);
  if (Object.keys(upload).length) await patchProfile(upload);
}
