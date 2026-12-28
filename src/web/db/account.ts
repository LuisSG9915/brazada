import { clearLocalData, localDb } from './local';

/**
 * Dueño de la base local. La sesión puede caducar sin que el teléfono se limpie: si después entra otra cuenta,
 * hay que borrar lo de la anterior antes de sincronizar, o los datos de las dos personas se mezclan.
 */
const OWNER_KEY = 'owner';
const TZ_KEY = /^brazada_device_tz:(.+)$/;

export async function localOwner(): Promise<string | null> {
  const v = (await localDb.meta.get(OWNER_KEY))?.value;
  return typeof v === 'string' && v ? v : null;
}

export const setLocalOwner = (userId: string) => localDb.meta.put({ key: OWNER_KEY, value: userId });

/** Teléfonos que se actualizan sin dueño guardado: la zona horaria se recuerda por cuenta y dice quién lo usaba. */
function legacyOwner(userId: string): string | null {
  try {
    const ids = Object.keys(localStorage).flatMap((k) => TZ_KEY.exec(k)?.[1] ?? []);
    return ids.includes(userId) ? userId : (ids[0] ?? null);
  } catch {
    return null;
  }
}

export type AccountClaim = {
  /** Cambios de la otra cuenta que aún no suben: con más de 0 no se tocó nada y hay que preguntar. */
  unsent: number;
  /** Se borraron los datos de otra cuenta. */
  cleared: boolean;
};

/** Deja la base local a nombre de `userId`. Si era de otra cuenta la limpia; con cambios sin enviar, solo si `discard`. */
export async function claimAccount(userId: string, discard = false): Promise<AccountClaim> {
  const owner = (await localOwner()) ?? legacyOwner(userId);
  const other = owner !== null && owner !== userId;
  if (other) {
    const unsent = (await localDb.outbox.count()) + (await localDb.pending_ai.count());
    if (unsent > 0 && !discard) return { unsent, cleared: false };
    await clearLocalData();
  }
  await setLocalOwner(userId);
  return { unsent: 0, cleared: other };
}
