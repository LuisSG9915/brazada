import { useEffect, useState } from 'preact/hooks';
import { isMinorProfile, postponeConsent } from '../consent-gate';
import { apiFetch } from '../api';
import { syncWithin } from '../db/sync-wait';
import { disableHcBackground } from '../health-bg';

/** Retira el consentimiento de datos de salud: el servidor deja de aceptarlos y se apaga Health Connect en segundo plano. */
export function ConsentCard({ onWithdrawn = () => location.assign('/') }: { onWithdrawn?: () => void } = {}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [minor, setMinor] = useState(false);
  useEffect(() => {
    void isMinorProfile().then(setMinor);
  }, []);

  async function withdraw() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/account/consent/withdraw', { method: 'POST', body: '{}' });
      if (!res.ok) throw new Error(String(res.status));
      await disableHcBackground().catch(() => undefined);
      postponeConsent();
      await syncWithin(); // trae el perfil sin consentimiento
      onWithdrawn();
    } catch {
      setError('No se pudo retirar el permiso. Revisa tu conexión e inténtalo de nuevo.');
      setBusy(false);
    }
  }

  return (
    <section class="card" aria-label="Consentimiento de datos de salud">
      <h2>Permiso sobre tus datos de salud</h2>
      {minor && (
        <p class="banner banner-alert" role="note">
          Tali Fitness es para mayores de 18 años. Con tu fecha de nacimiento, el servidor no guarda tus datos de salud
          (sueño, ánimo, ciclo, peso) ni activa el Coach. Si la fecha es un error, corrígela en tu perfil.
        </p>
      )}
      <p class="muted">
        Puedes retirarlo cuando quieras. Dejaremos de recibir sueño, ánimo, ciclo y peso, y el Coach y la lectura con IA
        de fotos, voz, textos y capturas quedarán en pausa. Tus datos actuales se conservan; si quieres borrarlos, usa
        «Eliminar cuenta y datos».
      </p>
      <p class="muted">
        Las fotos de progreso tienen su propio permiso: <a href="/medidas">bórralas en Medidas</a>.
      </p>
      {!open ? (
        <button type="button" class="btn" onClick={() => setOpen(true)}>
          Retirar mi permiso
        </button>
      ) : (
        <>
          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          <div class="item-row">
            <button
              type="button"
              class="btn"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setError('');
              }}
            >
              Cancelar
            </button>
            <button type="button" class="btn danger" disabled={busy} onClick={() => void withdraw()}>
              {busy ? 'Retirando…' : 'Retirar permiso'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
