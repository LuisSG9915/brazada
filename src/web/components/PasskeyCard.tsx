import { useEffect, useState } from 'preact/hooks';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { apiFetch, apiJson } from '../api';
import { registerPasskey } from '../passkeys';

type Key = { id: string; name: string; created_at: string; last_used_at: string | null };

const deviceName = () =>
  /Android/i.test(navigator.userAgent)
    ? 'Android'
    : /iPhone|iPad/i.test(navigator.userAgent)
      ? 'iPhone'
      : /Mac/i.test(navigator.userAgent)
        ? 'Mac'
        : 'Este equipo';

export function PasskeyCard() {
  const [keys, setKeys] = useState<Key[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const supported = browserSupportsWebAuthn();

  const load = async () => {
    try {
      const list = await apiJson<Key[]>('/api/passkeys');
      if (Array.isArray(list)) setKeys(list);
    } catch {
      /* sin señal: se muestra vacío */
    }
  };
  useEffect(() => {
    if (supported) void load();
  }, []);
  if (!supported) return null;

  async function add() {
    if (busy) return;
    setBusy(true);
    setMsg('');
    try {
      if (await registerPasskey(deviceName())) {
        setMsg('Passkey creada.');
        await load();
      }
    } catch (err) {
      setMsg(
        (err as { status?: number })?.status === 403
          ? 'Por seguridad, cierra sesión y vuelve a entrar con tu código; luego podrás crear la passkey.'
          : 'No se pudo crear la passkey. Revisa tu señal e intenta de nuevo.',
      );
    }
    setBusy(false);
  }

  async function drop(k: Key) {
    if (busy || !window.confirm(`¿Eliminar la passkey "${k.name}"?`)) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await apiFetch(`/api/passkeys/${encodeURIComponent(k.id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(String(res.status));
      await load();
    } catch {
      setMsg('No se pudo eliminar.');
    }
    setBusy(false);
  }

  return (
    <section class="card" aria-label="Passkeys">
      <h2>Passkeys</h2>
      <p class="muted">Entra con tu huella, cara o PIN, sin esperar el código por correo.</p>
      {keys.length > 0 && (
        <ul>
          {keys.map((k) => (
            <li key={k.id}>
              {k.name} <span class="muted">· {k.created_at.slice(0, 10)}</span>
              <button type="button" class="link alert" disabled={busy} onClick={() => void drop(k)}>
                Eliminar
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" class="btn full" disabled={busy} onClick={() => void add()}>
        Crear passkey
      </button>
      {msg && (
        <p class="muted" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}
