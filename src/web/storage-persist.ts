/**
 * Pide al navegador que no borre los datos locales (comidas y entrenos sin sincronizar viven en IndexedDB) cuando falte espacio.
 * Silencioso: si el navegador no lo concede, la app sigue igual.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
