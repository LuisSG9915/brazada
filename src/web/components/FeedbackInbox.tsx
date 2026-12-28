import { useEffect, useState } from 'preact/hooks';
import { apiFetch, apiJson } from '../api';
import { getUserTz } from '../today';
import { FEEDBACK_LABEL, type FeedbackItem } from '../../shared/feedback';

const when = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', { timeZone: getUserTz(), dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

/** Mensajes que llegaron desde Ayuda, para quien revisa. */
export function FeedbackInbox() {
  const [items, setItems] = useState<FeedbackItem[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    apiJson<FeedbackItem[]>('/api/feedback')
      .then(setItems)
      .catch(() => setError('No se pudieron cargar los mensajes.'));
  }, []);

  const resolve = async (it: FeedbackItem) => {
    const resolved = !it.resolved_at;
    setBusy(it.id);
    setError('');
    try {
      const res = await apiFetch(`/api/feedback/${it.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ resolved }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const at = resolved ? new Date().toISOString() : null;
      setItems((l) => l && l.map((x) => (x.id === it.id ? { ...x, resolved_at: at } : x)));
    } catch {
      setError('No se pudo guardar el cambio. Inténtalo de nuevo.');
    }
    setBusy('');
  };

  const open = items?.filter((i) => !i.resolved_at).length ?? 0;
  return (
    <section class="card" aria-label="Mensajes">
      <h2>Mensajes</h2>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      {!items && !error && <p class="muted">Cargando…</p>}
      {items?.length === 0 && <p class="muted">Nadie ha escrito todavía.</p>}
      {items && items.length > 0 && (
        <>
          <p>{`${open} sin atender`}</p>
          <ul class="error-groups">
            {items.map((it) => (
              <li key={it.id}>
                <span class="muted">
                  {[FEEDBACK_LABEL[it.kind], it.route, when(it.created_at), it.resolved_at && 'Atendido']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <p class="feedback-text">{it.message}</p>
                {it.device && (
                  <details>
                    <summary>Ver teléfono</summary>
                    <p class="muted">{it.device}</p>
                  </details>
                )}
                <a class="btn" href={`mailto:${it.email}?subject=${encodeURIComponent('Tu mensaje en Tali Fitness')}`}>
                  Contestar a {it.email}
                </a>
                <button type="button" class="btn" disabled={busy === it.id} onClick={() => void resolve(it)}>
                  {it.resolved_at ? 'Reabrir' : 'Marcar atendido'}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
