import { localDb } from './db/local';
import { CONSENT_VERSION } from '../shared/consent';

/** Hay perfil local ya creado pero sin consentimiento vigente (usuario previo, versión vieja o permiso retirado). */
export async function needsConsent(): Promise<boolean> {
  try {
    const p = (await localDb.table('profile').get('profile')) as { health_consent_at?: string | null; health_consent_version?: string | null } | undefined;
    if (!p) return false; // sin perfil: lo resuelve la bienvenida
    return !p.health_consent_at || p.health_consent_version !== CONSENT_VERSION;
  } catch {
    return false;
  }
}
