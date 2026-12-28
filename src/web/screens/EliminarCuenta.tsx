import { useState } from 'preact/hooks';
import { apiFetch } from '../api';
import { clearLocalData } from '../db/local';
import { CONTACTO } from '../../shared/contact';

type Step = 'email' | 'code' | 'deleted' | 'none';

/** Borrar la cuenta sin sesión ni app instalada. Su URL pública va en Play Console (eliminación de cuentas). */
export function EliminarCuenta() {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = /^\d{6}$/.test(code.trim()) && confirm.trim().toUpperCase() === 'ELIMINAR';

  const post = async (path: string, body: object, onReply: (res: Response) => Promise<void> | void) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onReply(await apiFetch(path, { method: 'POST', body: JSON.stringify(body) }));
    } catch {
      setError('Sin conexión. Revisa tu internet e inténtalo otra vez.');
    } finally {
      setBusy(false);
    }
  };

  const ask = () =>
    post('/api/auth/request', { email }, (res) => {
      if (res.status === 204) setStep('code');
      else if (res.status === 429) setError('Pediste demasiados códigos. Espera un poco e inténtalo otra vez.');
      else if (res.status === 400) setError('Ese correo no es válido. Revísalo.');
      else setError('No pudimos enviar el correo. Inténtalo en unos minutos.');
    });

  const remove = () =>
    post('/api/auth/delete-account', { email, code: code.trim(), confirm: 'ELIMINAR' }, async (res) => {
      if (res.status === 401) return setError('Código incorrecto o vencido. Revisa el correo o pide uno nuevo.');
      if (!res.ok) return setError('No se pudo eliminar la cuenta. Pide otro código e inténtalo de nuevo.');
      const r = (await res.json()) as { deleted: boolean; current: boolean };
      // Si aquí hay otra cuenta abierta, sus datos no se tocan.
      if (r.current) await clearLocalData().catch(() => undefined);
      setStep(r.deleted ? 'deleted' : 'none');
    });

  const restart = () => {
    setStep('email');
    setCode('');
    setConfirm('');
    setError('');
  };

  return (
    <main class="screen-enter">
      <h1>Eliminar tu cuenta de Tali Fitness</h1>
      <p class="muted">No necesitas tener la app instalada, solo acceso al correo de tu cuenta.</p>

      <section class="card" aria-label="Eliminar cuenta">
        {step === 'email' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask();
            }}
          >
            <h2>1. Confirma tu correo</h2>
            <label for="del-email">Correo de tu cuenta</label>
            <input
              id="del-email"
              type="email"
              autocomplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              enterKeyHint="send"
              required
              value={email}
              onInput={(e) => setEmail(e.currentTarget.value)}
            />
            <button type="submit" class="btn primary full" disabled={busy}>
              {busy ? 'Enviando…' : 'Enviarme un código'}
            </button>
          </form>
        )}
        {step === 'code' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) void remove();
            }}
          >
            <h2>2. Confirma que quieres borrarla</h2>
            <p class="muted">
              Si {email} tiene cuenta, te mandamos un código que vence en 10 minutos. El borrado es inmediato y no se
              puede deshacer.
            </p>
            <label for="del-code">Código de 6 dígitos</label>
            <input
              id="del-code"
              class="otp-input"
              inputMode="numeric"
              autocomplete="one-time-code"
              maxLength={6}
              required
              value={code}
              onInput={(e) => setCode(e.currentTarget.value)}
            />
            <label for="del-word">Escribe ELIMINAR para confirmar</label>
            <input
              id="del-word"
              type="text"
              autocomplete="off"
              required
              value={confirm}
              onInput={(e) => setConfirm(e.currentTarget.value)}
            />
            <button type="submit" class="btn danger full" disabled={busy || !ready}>
              {busy ? 'Eliminando…' : 'Eliminar definitivamente'}
            </button>
            <button type="button" class="btn full" disabled={busy} onClick={restart}>
              Pedir otro código
            </button>
          </form>
        )}
        {step === 'deleted' && <p role="status">Listo. Tu cuenta y tus datos se eliminaron.</p>}
        {step === 'none' && (
          <>
            <p role="status">No hay ninguna cuenta con ese correo, así que no había nada que borrar.</p>
            <button type="button" class="btn full" onClick={restart}>
              Probar con otro correo
            </button>
          </>
        )}
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
      </section>

      <section class="card" aria-label="Qué se borra">
        <h2>Qué se borra</h2>
        <p>
          Tu correo y tu perfil, comidas, entrenos, sueño, peso, medidas, fotos, ciclo, medicamentos, hábitos, planes,
          sesiones de respiración, mensajes de ayuda y todo lo demás que registraste. Se borra de inmediato.
        </p>
      </section>

      <section class="card" aria-label="Qué se conserva">
        <h2>Qué se conserva</h2>
        <p>
          Los alimentos que compartiste con el catálogo, sin tu nombre ni tu correo y sin la foto de la etiqueta. Las
          copias de seguridad tardan hasta 30 días en purgarse. Para no recuperar tu cuenta por error al restaurar una
          copia, guardamos unos 60 días un identificador interno, sin tu nombre ni tu correo.
        </p>
        <p>Lo que hayas copiado a Health Connect se borra desde Health Connect.</p>
      </section>

      <p class="muted">
        ¿Quieres una copia antes? Expórtala en la app, en Perfil → Datos y seguridad. Si ya no tienes acceso a tu
        correo, escríbenos a <a href={`mailto:${CONTACTO}`}>{CONTACTO}</a>. Lee también la{' '}
        <a href="/privacidad">política de privacidad</a>.
      </p>
    </main>
  );
}
