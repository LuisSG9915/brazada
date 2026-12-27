import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { ReauthInline } from './ReauthInline';

/** Token personal para que un puente del teléfono mande sueño, FC y entrenos a `/api/ingest/health`. */
export function IngestTokenCard() {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needReauth, setNeedReauth] = useState(false);

  useEffect(() => {
    apiJson<{ configured: boolean }>('/api/integrations/ingest-token')
      .then((r) => setConfigured(r.configured))
      .catch(() => setError('Necesita conexión.'));
  }, []);

  async function generate(skipConfirm = false) {
    if (
      !skipConfirm &&
      configured &&
      !window.confirm('Generar un token nuevo deja de funcionar el anterior. ¿Continuar?')
    )
      return;
    setBusy(true);
    setError('');
    try {
      const r = await apiJson<{ token: string }>('/api/integrations/ingest-token', { method: 'POST', body: '{}' });
      setToken(r.token);
      setConfigured(true);
    } catch (e) {
      if ((e as { status?: number } | null)?.status === 403) setNeedReauth(true);
      else setError('No se pudo generar el token. Intenta de nuevo con conexión.');
    }
    setBusy(false);
  }

  async function revoke() {
    if (!window.confirm('¿Revocar el token? El puente dejará de enviar datos.')) return;
    setBusy(true);
    setError('');
    try {
      await apiJson('/api/integrations/ingest-token', { method: 'DELETE' });
      setToken('');
      setConfigured(false);
    } catch {
      setError('No se pudo revocar. Intenta de nuevo con conexión.');
    }
    setBusy(false);
  }

  return (
    <section class="card" aria-label="Ingesta automática">
      <h2>Ingesta automática</h2>
      <p class="muted">
        Token para que un puente del teléfono (Atajos, Tasker…) envíe pasos, peso, sueño, FC, VFC y entrenos del reloj a{' '}
        <code>POST /api/ingest/health</code>.
      </p>
      {token && (
        <>
          <p class="muted">Cópialo ahora: no se vuelve a mostrar.</p>
          <input
            class="mono"
            readOnly
            value={token}
            aria-label="Token de ingesta"
            onFocus={(e) => (e.target as HTMLInputElement).select()}
          />
        </>
      )}
      <div class="row">
        <button type="button" class="btn" disabled={busy || configured === null} onClick={() => void generate()}>
          {configured ? 'Generar token nuevo' : 'Generar token'}
        </button>
        {configured && (
          <button type="button" class="link alert" disabled={busy} onClick={() => void revoke()}>
            Revocar
          </button>
        )}
      </div>
      <details class="more">
        <summary>Mandar tus pasos desde un iPhone</summary>
        <p class="muted">
          Todavía no lo hemos probado en un iPhone real. Con la app Atajos de Apple. El token da permiso para escribir
          en tu cuenta: no compartas el atajo con él dentro.
        </p>
        <ol>
          <li>Genera el token aquí y cópialo.</li>
          <li>
            En Atajos crea uno nuevo con <strong>Buscar muestras de salud</strong>: tipo Pasos, fecha de inicio hoy. Si
            usas Apple Watch, filtra una sola fuente para no contar dos veces.
          </li>
          <li>
            Agrega <strong>Calcular estadísticas</strong> (Suma) y <strong>Redondear número</strong>.
          </li>
          <li>
            Agrega <strong>Formatear fecha</strong> con la fecha actual y el formato <code>yyyy-MM-dd</code>.
          </li>
          <li>
            Agrega <strong>Obtener contenido de URL</strong> con <code>{location.origin}/api/ingest/health</code>,
            método POST y el encabezado <code>Authorization</code> con el valor <code>Bearer</code>, un espacio y tu
            token.
          </li>
          <li>
            En el cuerpo elige JSON: <code>date</code> (texto) con la fecha, <code>source</code> (texto) con{' '}
            <code>atajos</code> y <code>steps</code> (número) con el resultado redondeado.
          </li>
          <li>En Automatización, prográmalo cada noche con «Ejecutar inmediatamente».</li>
        </ol>
      </details>
      {needReauth && (
        <ReauthInline
          reason="Por seguridad, confirma que eres tú antes de generar un token."
          onDone={() => {
            setNeedReauth(false);
            void generate(true);
          }}
        />
      )}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
