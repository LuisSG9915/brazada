import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { navigateBack } from '../back';
import { FeedbackInbox } from '../components/FeedbackInbox';
import { IconBack } from '../components/Icons';
import { getUserTz } from '../today';
import { formatShortDateEs } from '../../shared/dates';
import type { StatusReport } from '../../shared/status';

const usd = (n: number) => (n > 0 && n < 0.01 ? '<0.01' : n.toFixed(2));
/** Hora local en que cambia el día UTC y la IA vuelve. */
const resetTime = (day: string) =>
  new Intl.DateTimeFormat('es-MX', { timeZone: getUserTz(), timeStyle: 'short' }).format(
    new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000),
  );
const when = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', { timeZone: getUserTz(), dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

const copyLate = (last: { at: string } | null) => !last || Date.now() - Date.parse(last.at) > 3 * 3_600_000;

/** Gasto de IA y errores recientes de toda la app, para quien revisa. */
export function Estado() {
  const [report, setReport] = useState<StatusReport | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiJson<StatusReport>('/api/status')
      .then(setReport)
      .catch((err) =>
        setError(
          (err as { status?: number }).status === 403
            ? 'Solo los revisores pueden ver esta sección.'
            : 'No se pudo cargar. Revisa tu conexión o los registros del servidor.',
        ),
      );
  }, []);
  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/perfil"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack('/perfil');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Estado de la app</h1>
        </div>
      </header>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      {!report && !error && <p class="muted">Cargando…</p>}
      {report && (
        <>
          <FeedbackInbox />
          <section class="card" aria-label="Gasto en IA">
            <h2>Gasto en IA</h2>
            {report.ai.paused && (
              <p class="banner banner-alert" role="alert">
                La IA está en pausa para todos: se alcanzó el tope de hoy. Vuelve a las {resetTime(report.ai.today.day)}
              </p>
            )}
            <p>
              <strong class="num">{`Hoy: ${usd(report.ai.today.cost_usd)} de ${usd(report.ai.budget_usd)} USD`}</strong>
            </p>
            <p class="muted">Es una estimación de la app, no la factura. Los días son UTC.</p>
            {report.ai.days.length > 0 && (
              <dl class="ux-counts">
                {report.ai.days.map((d) => (
                  <div key={d.day}>
                    <dt>{formatShortDateEs(d.day)}</dt>
                    <dd class="num">{`${usd(d.cost_usd)} USD · ${d.runs} ${d.runs === 1 ? 'uso' : 'usos'}`}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
          <section class="card" aria-label="Copia de fotos">
            <h2>Copia de fotos</h2>
            {copyLate(report.photos.last) && (
              <p class="banner banner-alert" role="alert">
                {report.photos.last
                  ? 'La copia lleva más de 3 horas sin correr. Revisa los errores de abajo.'
                  : 'Las fotos no tienen copia todavía.'}
              </p>
            )}
            {report.photos.last && (
              <p>
                {`Última: ${when(report.photos.last.at)} · ${report.photos.last.total} fotos${report.photos.last.pending ? ` · faltan ${report.photos.last.pending}` : ''}`}
              </p>
            )}
            {report.photos.cleanup_paused && (
              <p class="banner" role="status">
                La limpieza de fotos sin registro está en pausa.
              </p>
            )}
          </section>
          <section class="card" aria-label="Errores">
            <h2>Errores</h2>
            {report.errors.groups.length === 0 ? (
              <p class="muted">Sin errores en los últimos 30 días.</p>
            ) : (
              <>
                <p>{`En las últimas 24 horas: ${report.errors.last_24h}`}</p>
                <ul class="error-groups">
                  {report.errors.groups.map((g) => (
                    <li key={`${g.source}|${g.route}|${g.message}`}>
                      <strong>{g.message}</strong>
                      <span class="muted">
                        {`${g.source === 'servidor' ? 'Servidor' : 'App'} · ${g.route} · ${g.n} ${g.n === 1 ? 'vez' : 'veces'} · ${when(g.last_at)}`}
                      </span>
                      {g.stack && (
                        <details>
                          <summary>Ver detalle</summary>
                          <pre>{g.stack}</pre>
                        </details>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </>
      )}
    </main>
  );
}
