import { useEffect, useState } from 'preact/hooks';
import { apiFetch } from '../api';

/**
 * Confirmar que eres tú con un código por correo, sin salir de la pantalla.
 * `/api/auth/verify` deja una sesión nueva (reciente), así que al terminar se puede repetir la acción.
 */
export function ReauthInline({ onDone, reason }: { onDone: () => void; reason: string }) {
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<'ask' | 'code'>('ask');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void apiFetch('/api/me')
      .then((r) => (r.ok ? (r.json() as Promise<{ email?: string }>) : null))
      .then((me) => {
        if (me?.email) setEmail(me.email);
      })
      .catch(() => undefined);
  }, []);

  async function ask() {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/auth/request', { method: 'POST', body: JSON.stringify({ email }) });
      if (res.status === 204) setStep('code');
      else if (res.status === 429) setError('Pediste demasiados códigos. Espera un poco e inténtalo otra vez.');
      else setError('No pudimos enviar el código. Inténtalo en unos minutos.');
    } catch {
      setError('Sin conexión. Revisa tu internet e inténtalo otra vez.');
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/auth/verify', {
        method: 'POST',
        body: JSON.stringify({ email, code: code.trim() }),
      });
      if (res.ok) onDone();
      else setError('Código incorrecto o vencido. Revisa el correo o pide uno nuevo.');
    } catch {
      setError('Sin conexión. Revisa tu internet e inténtalo otra vez.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="reauth" role="group" aria-label="Confirma que eres tú">
      <p>{reason}</p>
      {step === 'ask' ? (
        <button type="button" class="btn primary" disabled={busy || !email} onClick={() => void ask()}>
          {busy ? 'Enviando…' : 'Enviarme un código'}
        </button>
      ) : (
        <>
          <label for="reauth-code">Código que te llegó al correo</label>
          <input
            id="reauth-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onInput={(e) => setCode((e.target as HTMLInputElement).value)}
          />
          <button
            type="button"
            class="btn primary"
            disabled={busy || code.trim().length < 4}
            onClick={() => void verify()}
          >
            {busy ? 'Verificando…' : 'Confirmar'}
          </button>
        </>
      )}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
