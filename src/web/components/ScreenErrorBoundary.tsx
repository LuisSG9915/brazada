import { Component, type ComponentChildren } from 'preact';
import { reportClientError } from '../client-errors';

type Props = { children: ComponentChildren };
type State = { hasError: boolean };

/** Respaldo visual para errores de render o carga de pantalla que `preact-iso` no muestra. */
export class ScreenErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  override componentDidCatch(err: unknown): void {
    reportClientError(err instanceof Error ? err.message : String(err), err instanceof Error ? err.stack : undefined);
  }

  override render() {
    if (this.state.hasError) {
      return (
        // `_top` recarga de verdad: con navegación interna cambiaría la URL y seguiría este respaldo.
        <main class="screen-enter">
          <h1>Algo salió mal</h1>
          <p class="muted">No pudimos mostrar esta pantalla. Puedes recargar para intentarlo de nuevo.</p>
          <p>
            <button type="button" class="btn primary" onClick={() => location.reload()}>
              Recargar
            </button>
          </p>
          <p>
            <a class="link" href="/" target="_top">
              Volver a hoy
            </a>
          </p>
          <p>
            <a class="link" href={`/ayuda?desde=${encodeURIComponent(location.pathname)}`} target="_top">
              Contarnos qué pasó
            </a>
          </p>
        </main>
      );
    }
    return this.props.children;
  }
}
