import { useState } from 'preact/hooks';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { loginWithPasskey } from '../passkeys';
import { apiFetch } from '../api';
import { IconWave } from '../components/Icons';
import { useBackHandler } from '../back';

export function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useBackHandler(step === 'code' && !busy, () => {
    setStep('email');
    setCode('');
    setError('');
  });

  async function send(e: Event) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const res = await apiFetch('/api/auth/request', { method: 'POST', body: JSON.stringify({ email }) });
      if (res.status === 204) setStep('code');
      else if (res.status === 429) setError('Ya pediste 3 códigos. Espera 15 minutos e inténtalo otra vez.');
      else if (res.status === 403) setError('El registro de cuentas nuevas está cerrado por ahora. Si ya tienes cuenta, revisa que el correo sea el mismo.');
      else if (res.status === 400) setError('Ese correo no es válido. Revísalo.');
      else setError('No pudimos enviar el correo. Inténtalo en unos minutos.');
    } catch {
      setError('Sin conexión. Revisa tu internet e inténtalo otra vez.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: Event) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const res = await apiFetch('/api/auth/verify', { method: 'POST', body: JSON.stringify({ email, code }) });
      if (res.ok) onDone();
      else setError('Código incorrecto o vencido. Revisa el correo o pide uno nuevo.');
    } catch {
      setError('Sin conexión. Revisa tu internet e inténtalo otra vez.');
    } finally {
      setBusy(false);
    }
  }

  async function passkey() {
    setBusy(true); setError('');
    try {
      if (await loginWithPasskey()) onDone();
    } catch {
      setError('No pudimos entrar con la passkey. Usa tu correo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main class="login-shell screen-enter">
      <div class="login-brand">
        <span class="login-badge"><IconWave size={22} /></span>
        <div>
          <h1>Tali Fitness</h1>
          <p class="muted">Comida, entrenos y descanso en un solo lugar.</p>
        </div>
      </div>

      <section key={step} class="card login-card tab-panel">
        {step === 'email' ? (
          <form onSubmit={send}>
            <label for="email">Correo</label>
            <input id="email" type="email" autocomplete="email" autoCapitalize="none" autoCorrect="off" enterKeyHint="send" required value={email}
              onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
            <button class="btn primary full" disabled={busy}>{busy ? 'Enviando…' : 'Enviar código'}</button>
            {browserSupportsWebAuthn() && (
              <button type="button" class="btn full" disabled={busy} onClick={() => void passkey()}>Entrar con passkey</button>
            )}
          </form>
        ) : (
          <form onSubmit={verify}>
            <p class="muted">Te mandamos un código de 6 dígitos a {email}. Vence en 10 minutos.</p>
            <label for="code">Código</label>
            <input id="code" class="otp-input" inputMode="numeric" autocomplete="one-time-code" pattern="\d{6}" maxLength={6} enterKeyHint="done" required value={code}
              onInput={(e) => setCode((e.target as HTMLInputElement).value)} />
            <button class="btn primary full" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
            <button type="button" class="btn full" onClick={() => { setStep('email'); setCode(''); }}>Pedir otro código</button>
          </form>
        )}
      </section>
      {error && <p class="error" role="alert">{error}</p>}
    </main>
  );
}
