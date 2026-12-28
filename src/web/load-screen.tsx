import type { ComponentType } from 'preact';
import { reportClientError } from './client-errors';

const KEY = 'brazada.reload_missing_screen';
const RETRY_MS = 60_000;

/** Anota la recarga y dice si toca hacerla. Sin almacenamiento no se recarga: no habría cómo evitar un bucle. */
function claimReload(): boolean {
  try {
    const now = Date.now();
    if (now - Number(sessionStorage.getItem(KEY) ?? 0) < RETRY_MS) return false;
    sessionStorage.setItem(KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

function failedScreen(offline: boolean, reload: () => void) {
  return () => (
    <main class="screen-enter">
      <h1>No pudimos abrir esta pantalla</h1>
      <p class="muted">
        {offline
          ? 'Parece que no hay conexión. Cuando vuelva, toca Recargar.'
          : 'Puede que haya una versión nueva. Recarga para intentarlo de nuevo.'}
      </p>
      <p>
        <button type="button" class="btn primary" onClick={reload}>
          Recargar
        </button>
      </p>
      <p>
        <a class="link" href="/">
          Volver a hoy
        </a>
      </p>
    </main>
  );
}

/**
 * Carga una pantalla de `lazy`. Al publicar, una app abierta con la versión anterior pide archivos que ya no existen y
 * `preact-iso` deja a la vista la pantalla anterior sin avisar. Aquí se recarga una vez para tomar la versión nueva; si
 * vuelve a fallar, se muestra un aviso. Solo pasa al cambiar de pantalla, cuando la anterior ya se dejó.
 */
export function loadScreen<P>(load: () => Promise<ComponentType<P>>, reload: () => void = () => location.reload()) {
  return async (): Promise<ComponentType<P>> => {
    try {
      return await load();
    } catch (err) {
      const offline = navigator.onLine === false;
      if (!offline && claimReload()) {
        reload();
        return new Promise(() => undefined);
      }
      if (!offline)
        reportClientError(
          err instanceof Error ? err.message : String(err),
          err instanceof Error ? err.stack : undefined,
        );
      return failedScreen(offline, reload);
    }
  };
}
