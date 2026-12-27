import { useEffect, useState } from 'preact/hooks';
import { apiFetch } from '../api';

interface SessionItem {
  id: string;
  user_agent: string | null;
  created_at: string | null;
  last_seen_at: string | null;
  current: boolean;
}

/** Resume el user-agent en algo que una persona reconozca ("Chrome en Android"). */
export function deviceLabel(ua: string | null): string {
  if (!ua) return 'Dispositivo desconocido';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/i.test(ua)
          ? 'Mac'
          : /Linux/i.test(ua)
            ? 'Linux'
            : '';
  const br = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : /wv\)/.test(ua)
            ? 'App'
            : 'Navegador';
  return os ? `${br} en ${os}` : br;
}

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

/** Dónde está abierta tu cuenta: cierra las sesiones que no reconozcas. */
export function SessionsCard() {
  const [items, setItems] = useState<SessionItem[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const res = await apiFetch('/api/sessions');
      if (!res.ok) throw new Error(String(res.status));
      setItems(((await res.json()) as { sessions: SessionItem[] }).sessions);
      setError('');
    } catch {
      setError('No se pudieron cargar tus sesiones. Revisa tu conexión.');
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function act(path: string, method: 'DELETE' | 'POST') {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch(path, { method, ...(method === 'POST' ? { body: '{}' } : {}) });
      if (!res.ok) throw new Error(String(res.status));
      await load();
    } catch {
      setError('No se pudo cerrar la sesión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  const others = (items ?? []).filter((s) => !s.current);
  return (
    <section class="sessions-card" aria-label="Sesiones activas">
      <h3>Sesiones activas</h3>
      <p class="muted">Dispositivos donde tu cuenta está abierta. Si no reconoces alguno, ciérralo.</p>
      {items === null && !error && <p class="muted">Cargando…</p>}
      {items && (
        <ul class="sessions-list">
          {items.map((s) => (
            <li key={s.id}>
              <span>
                <strong>{deviceLabel(s.user_agent)}</strong>
                {s.current ? ' · esta sesión' : ''}
                <br />
                <span class="muted">Último uso: {fmt(s.last_seen_at ?? s.created_at)}</span>
              </span>
              {!s.current && (
                <button
                  type="button"
                  class="btn"
                  disabled={busy}
                  onClick={() => void act(`/api/sessions/${encodeURIComponent(s.id)}`, 'DELETE')}
                >
                  Cerrar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <button
          type="button"
          class="btn"
          disabled={busy}
          onClick={() => void act('/api/sessions/revoke-others', 'POST')}
        >
          Cerrar todas las demás
        </button>
      )}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
