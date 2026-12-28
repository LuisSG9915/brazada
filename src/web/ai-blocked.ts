import { CONSENT_REQUIRED } from '../shared/consent';

/** Hoy abre la pantalla de permiso cuando falta; por eso manda ahí. */
export const AI_CONSENT_MESSAGE =
  'Para usar la IA necesitamos tu permiso sobre tus datos de salud. Abre Hoy para darlo y vuelve a intentarlo.';

export const AI_PAUSED_MESSAGE = 'La IA está en pausa por hoy y vuelve mañana. Mientras, puedes registrar a mano.';

/** Aviso cuando el servidor no llamó a la IA por falta de permiso o por el tope diario de la app; null si el error es otro. */
export function aiBlockedMessage(err: unknown): string | null {
  const body = (err as { body?: { error?: unknown } | null } | null)?.body;
  if (body?.error === 'ia_pausada') return AI_PAUSED_MESSAGE;
  return body?.error === CONSENT_REQUIRED ? AI_CONSENT_MESSAGE : null;
}
