import { CONSENT_REQUIRED, CONSENT_VERSION } from '../shared/consent';

export { CONSENT_REQUIRED };

/** El usuario aceptó el tratamiento de datos de salud (de cualquier versión; la versión vieja pide re-consentir en la app). */
export async function hasHealthConsent(db: D1Database, userId: string): Promise<boolean> {
  const row = await db.prepare('SELECT health_consent_at FROM profiles WHERE user_id = ?')
    .bind(userId).first<{ health_consent_at: string | null }>();
  return !!row?.health_consent_at;
}

export { CONSENT_VERSION };
