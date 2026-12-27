import { ageFromBirthDate } from '../shared/safety';
import { CONSENT_REQUIRED, CONSENT_VERSION } from '../shared/consent';

export { CONSENT_REQUIRED };

/** Edad mínima para tratar datos de salud en la app (el alta ya lo exige; esto cubre cuentas anteriores a esa regla). */
export const MIN_AGE = 18;

/**
 * El usuario aceptó el tratamiento de datos de salud (de cualquier versión; la versión vieja pide re-consentir en la app)
 * y no es menor de edad: con fecha de nacimiento de menor de 18 el consentimiento no cuenta, aunque esté guardado.
 */
export async function hasHealthConsent(
  db: D1Database,
  userId: string,
  today = new Date().toISOString().slice(0, 10),
): Promise<boolean> {
  const row = await db
    .prepare('SELECT health_consent_at, birth_date FROM profiles WHERE user_id = ?')
    .bind(userId)
    .first<{ health_consent_at: string | null; birth_date: string | null }>();
  if (!row?.health_consent_at) return false;
  const age = ageFromBirthDate(row.birth_date, today);
  return age == null || age >= MIN_AGE;
}

export { CONSENT_VERSION };
