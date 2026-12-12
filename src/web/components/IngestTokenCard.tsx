import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';

/** Token personal para que un puente del teléfono mande sueño, FC y entrenos a `/api/ingest/health`. */
export function IngestTokenCard() {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiJson<{ configured: boolean }>('/api/integrations/ingest-token')
      .then((r) => setConfigured(r.configured))
      .catch(() => setError('Necesita conexión.'));
  }, []);

  async function generate() {
    if (configured && !window.confirm('Generar un token nuevo deja de funcionar el anterior. ¿Continuar?')) return;
    setBusy(true); setError('');
    try {
      const r = await apiJson<{ token: string }>('/api/integrations/ingest-token', { method: 'POST', body: '{}' });
      setToken(r.token); setConfigured(true);
    } catch { setError('No se pudo generar el token. Intenta de nuevo con conexión.'); }
    setBusy(false);
  }

  async function revoke() {
    if (!window.confirm('¿Revocar el token? El puente dejará de enviar datos.')) return;
    setBusy(true); setError('');
    try {
      await apiJson('/api/integrations/ingest-token', { method: 'DELETE' });
      setToken(''); setConfigured(false);
    } catch { setError('No se pudo revocar. Intenta de nuevo con conexión.'); }
    setBusy(false);
  }

  return (
    <section class="card" aria-label="Ingesta automática">
      <h2>Ingesta automática</h2>
      <p class="muted">Token para que un puente del teléfono (Atajos, Tasker…) envíe sueño, FC, VFC y entrenos del reloj a <code>POST /api/ingest/health</code>.</p>
      {token && (
        <>
          <p class="muted">Cópialo ahora: no se vuelve a mostrar.</p>
          <input class="mono" readOnly value={token} aria-label="Token de ingesta" onFocus={(e) => (e.target as HTMLInputElement).select()} />
        </>
      )}
      <div class="row">
        <button type="button" class="btn" disabled={busy || configured === null} onClick={() => void generate()}>
          {configured ? 'Generar token nuevo' : 'Generar token'}
        </button>
        {configured && <button type="button" class="link alert" disabled={busy} onClick={() => void revoke()}>Revocar</button>}
      </div>
      {error && <p class="error" role="alert">{error}</p>}
    </section>
  );
}
