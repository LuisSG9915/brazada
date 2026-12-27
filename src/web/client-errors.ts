/**
 * Reporta errores técnicos no atrapados: mensaje, pila y pantalla. Sin datos de la persona (el servidor además
 * limpia correos y números largos) y sin guardar quién fue. Máximo 5 por carga de página y sin repetir.
 */
const MAX_PER_PAGE = 5;
const sent = new Set<string>();

function report(message: string, stack?: string): void {
  if (sent.size >= MAX_PER_PAGE || sent.has(message)) return;
  sent.add(message);
  try {
    void fetch('/api/client-errors', {
      method: 'POST',
      credentials: 'include',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: message.slice(0, 2000), route: location.pathname, stack: stack?.slice(0, 4000) }),
    }).catch(() => undefined);
  } catch {
    /* nada que hacer */
  }
}

/** Reporta un error técnico capturado (p. ej. por el ErrorBoundary). */
export function reportClientError(message: string, stack?: string): void {
  report(message, stack);
}

export function installClientErrorReporting(): void {
  window.addEventListener('error', (e) =>
    report(e.message || 'error', e.error instanceof Error ? e.error.stack : undefined),
  );
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    report(r instanceof Error ? r.message : String(r), r instanceof Error ? r.stack : undefined);
  });
}
