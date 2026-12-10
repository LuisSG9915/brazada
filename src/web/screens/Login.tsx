import { useState } from 'preact/hooks';
import { apiFetch } from '../api';

export function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(e: Event) {
    e.preventDefault(); setBusy(true); setError('');
    const res = await apiFetch('/api/auth/request', { method: 'POST', body: JSON.stringify({ email }) });
    setBusy(false);
    if (res.status === 204) setStep('code');
    else if (res.status === 429) setError('Ya pediste 3 códigos. Espera 15 minutos e inténtalo otra vez.');
    else if (res.status === 400) setError('Ese correo no es válido. Revísalo.');
    else setError('No pudimos enviar el correo. Inténtalo en unos minutos.');
  }

  async function verify(e: Event) {
    e.preventDefault(); setBusy(true); setError('');
    const res = await apiFetch('/api/auth/verify', { method: 'POST', body: JSON.stringify({ email, code }) });
    setBusy(false);
    if (res.ok) onDone();
    else setError('Código incorrecto o vencido. Revisa el correo o pide uno nuevo.');
  }

  return (
    <main>
      <h1>Brazada</h1>
      <p>Comida, entrenos y descanso en un solo lugar.</p>
      {step === 'email' ? (
        <form onSubmit={send}>
          <label for="email">Correo</label>
          <input id="email" type="email" autocomplete="email" required value={email}
            onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
          <p><button class="btn primary" disabled={busy}>Enviar código</button></p>
        </form>
      ) : (
        <form onSubmit={verify}>
          <p>Te mandamos un código de 6 dígitos a {email}. Vence en 10 minutos.</p>
          <label for="code">Código</label>
          <input id="code" inputMode="numeric" autocomplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code}
            onInput={(e) => setCode((e.target as HTMLInputElement).value)} />
          <p><button class="btn primary" disabled={busy}>Entrar</button></p>
          <p><button type="button" class="btn" onClick={() => { setStep('email'); setCode(''); }}>Pedir otro código</button></p>
        </form>
      )}
      {error && <p class="error" role="alert">{error}</p>}
    </main>
  );
}
