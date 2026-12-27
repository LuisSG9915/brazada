import { isMobility } from '../shared/exercise-meta';
import { apiFetch } from './api';
import { localDb } from './db/local';

/** Cambia cuando el catálogo crece: así cada teléfono lo vuelve a pedir sin esperar la semana. */
const KEY = 'exercise_catalog_at_2';
const MAX_AGE_MS = 7 * 86_400_000;

/** Con ids sin nombre (un ejercicio creado en otro teléfono) no se espera la semana, pero tampoco se pide en cada pantalla. */
const MISSING_RETRY_MS = 60_000;

/** Guarda el catálogo completo en el teléfono, como mucho una vez por semana: sin él no se puede armar una rutina de pesas sin conexión. */
export async function refreshExerciseCatalog(missing = false): Promise<void> {
  try {
    const last = Number((await localDb.meta.get(KEY))?.value ?? 0);
    if (Date.now() - last < (missing ? MISSING_RETRY_MS : MAX_AGE_MS)) return;
    const res = await apiFetch('/api/exercises?archived=1');
    if (!res?.ok) return;
    const list = (await res.json()) as { id: string }[];
    if (!Array.isArray(list) || !list.length) return;
    await localDb.exercises.bulkPut(list.map((x) => ({ ...x })));
    // Un servidor sin la migración 0054 aún no trae estiramientos: no se da por descargado.
    if (list.some((x) => isMobility(x.id))) await localDb.meta.put({ key: KEY, value: Date.now() });
  } catch {
    /* sin red: se intenta en la próxima visita */
  }
}
