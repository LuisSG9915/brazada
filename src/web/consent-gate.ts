import { localDb } from './db/local';
import { CONSENT_VERSION } from '../shared/consent';
import { ageFromBirthDate } from '../shared/safety';
import { todayLocal } from './today';

/** Perfil local de una persona menor de 18: el servidor no trata sus datos de salud. */
export async function isMinorProfile(): Promise<boolean> {
  try {
    const p = (await localDb.table('profile').get('profile')) as { birth_date?: string | null } | undefined;
    const age = ageFromBirthDate(p?.birth_date ?? null, todayLocal());
    return age != null && age < 18;
  } catch {
    return false;
  }
}

/**
 * Comprobación estricta (fail-closed) para prácticas restringidas a adultos (p. ej. activación).
 * Devuelve `true` solo cuando `birth_date` válido indica edad >= 18; `false` si es menor y `null`
 * si falta la fecha o falla la lectura local.
 */
export async function isConfirmedAdultProfile(): Promise<boolean | null> {
  try {
    const p = (await localDb.table('profile').get('profile')) as { birth_date?: string | null } | undefined;
    const age = ageFromBirthDate(p?.birth_date ?? null, todayLocal());
    if (age == null) return null;
    return age >= 18;
  } catch {
    return null;
  }
}

const LATER_KEY = 'brazada.consent_later';

/** La persona eligió seguir sin dar el permiso: Hoy deja de mandarla a la pantalla y muestra un aviso. */
export function consentPostponed(): boolean {
  try {
    return localStorage.getItem(LATER_KEY) === CONSENT_VERSION;
  } catch {
    return false;
  }
}
export function postponeConsent(): void {
  try {
    localStorage.setItem(LATER_KEY, CONSENT_VERSION);
  } catch {
    /* sin almacenamiento */
  }
}

/** Hay perfil local ya creado pero sin consentimiento vigente (usuario previo, versión vieja o permiso retirado). */
export async function needsConsent(): Promise<boolean> {
  try {
    const p = (await localDb.table('profile').get('profile')) as
      { health_consent_at?: string | null; health_consent_version?: string | null } | undefined;
    if (!p) return false; // sin perfil: lo resuelve la bienvenida
    if (await isMinorProfile()) return false; // menores: no hay permiso posible, no se redirige en bucle
    return !p.health_consent_at || p.health_consent_version !== CONSENT_VERSION;
  } catch {
    return false;
  }
}
