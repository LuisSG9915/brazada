import { syncNow } from './sync';

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`sin respuesta en ${ms} ms`);
    this.name = 'TimeoutError';
  }
}

/** Rechaza si la promesa no termina a tiempo. No la cancela: solo deja de esperarla. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/**
 * Espera la sincronización como mucho `ms` y nunca lanza. Solo para pantallas que después leen algo del servidor;
 * lo que ya quedó en Dexie se manda con `void syncNow().catch(...)`, sin hacer esperar a la persona.
 */
export async function syncWithin(ms = 8000): Promise<void> {
  await withTimeout(syncNow(), ms).catch(() => undefined);
}
