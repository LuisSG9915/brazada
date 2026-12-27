import { useState } from 'preact/hooks';
import { apiFetch } from '../api';
import { clearLocalData } from '../db/local';
import { ReauthInline } from './ReauthInline';

/** Borra la cuenta y todo lo asociado en el servidor y en este dispositivo. */
export function DeleteAccountCard({ onDeleted = () => location.assign('/login') }: { onDeleted?: () => void } = {}) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needReauth, setNeedReauth] = useState(false);

  async function remove() {
    if (confirm.trim().toUpperCase() !== 'ELIMINAR' || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/account/delete', {
        method: 'POST',
        body: JSON.stringify({ confirm: 'ELIMINAR' }),
      });
      if (res.status === 403) {
        setNeedReauth(true);
        setBusy(false);
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      await clearLocalData();
      onDeleted();
    } catch {
      setError('No se pudo eliminar la cuenta. Revisa tu conexión e inténtalo de nuevo.');
      setBusy(false);
    }
  }

  return (
    <section class="card" aria-label="Eliminar cuenta">
      <h2>Eliminar cuenta y datos</h2>
      <p class="muted">
        Borra de forma permanente tu cuenta, tus comidas, entrenos, sueño, peso, fotos y demás datos de salud. No se
        puede deshacer.
      </p>
      {!open ? (
        <button type="button" class="btn" onClick={() => setOpen(true)}>
          Eliminar mi cuenta
        </button>
      ) : (
        <>
          <label for="del-confirm">Escribe ELIMINAR para confirmar</label>
          <input
            id="del-confirm"
            type="text"
            autoComplete="off"
            value={confirm}
            onInput={(e) => setConfirm((e.target as HTMLInputElement).value)}
          />
          {needReauth && (
            <ReauthInline
              reason="Por seguridad, confirma que eres tú antes de eliminar tu cuenta."
              onDone={() => {
                setNeedReauth(false);
                void remove();
              }}
            />
          )}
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
                setConfirm('');
                setError('');
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              class="btn danger"
              disabled={busy || confirm.trim().toUpperCase() !== 'ELIMINAR'}
              onClick={() => void remove()}
            >
              {busy ? 'Eliminando…' : 'Eliminar definitivamente'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
