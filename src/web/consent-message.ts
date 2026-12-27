import { CONSENT_REQUIRED } from '../shared/consent';

/** Hoy abre la pantalla de permiso cuando falta; por eso manda ahí. */
export const AI_CONSENT_MESSAGE =
  'Para usar la IA necesitamos tu permiso sobre tus datos de salud. Abre Hoy para darlo y vuelve a intentarlo.';

/** Aviso cuando el servidor no llamó a la IA por falta de permiso; null si el error es otro. */
export function aiConsentMessage(err: unknown): string | null {
  const body = (err as { body?: { error?: unknown } | null } | null)?.body;
  return body?.error === CONSENT_REQUIRED ? AI_CONSENT_MESSAGE : null;
}
