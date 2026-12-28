import { useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { localDb, save, requeueConsentRejected } from '../db/local';
import { syncNow } from '../db/sync';
import { syncWithin } from '../db/sync-wait';
import { CONSENT_VERSION } from '../../shared/consent';
import { postponeConsent } from '../consent-gate';
import { Mascot } from '../components/Mascot';
import { getMascotName } from '../mascot-name';

/** Pide (de nuevo) el consentimiento de datos de salud: usuarios anteriores a la versión 0036, texto actualizado o consentimiento retirado. */
export function Consentimiento() {
  const { route } = useLocation();
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function accept() {
    if (!ok || busy) return;
    setBusy(true);
    setError('');
    try {
      const prev = ((await localDb.table('profile').get('profile')) ?? {}) as Record<string, unknown>;
      await save('profile', {
        ...prev,
        health_consent_at: new Date().toISOString(),
        health_consent_version: CONSENT_VERSION,
      });
      await syncWithin();
      // El servidor rechazó lo de salud mientras faltaba el consentimiento: se vuelve a mandar.
      if (await requeueConsentRejected()) void syncNow().catch(() => undefined);
      route('/', true);
    } catch {
      setError('No se pudo guardar. Inténtalo de nuevo.');
      setBusy(false);
    }
  }

  return (
    <main class="screen-enter">
      <section class="onb-step">
        <Mascot mood="rest" size={96} name={getMascotName()} />
        <h1>Tu permiso sobre tus datos de salud</h1>
        <div class="card">
          <p>
            Para usar el sueño, el ánimo, el ciclo, el peso, Health Connect, el Coach y la lectura con IA de fotos, voz
            y capturas necesitamos tu permiso expreso para tratar tus datos de salud.
          </p>
          <p>
            Mientras no lo des, esas funciones quedan en pausa y <strong>tus datos no se pierden</strong>: se guardan en
            tu teléfono y se sincronizan cuando aceptes. Puedes retirar el permiso cuando quieras en Perfil.
          </p>
          <p>
            <a href="/privacidad" target="_blank" rel="noopener">
              Leer la política de privacidad
            </a>
          </p>
        </div>
        <label class="check-row" for="consent-ok">
          <input
            id="consent-ok"
            type="checkbox"
            checked={ok}
            onChange={(e) => {
              setOk((e.target as HTMLInputElement).checked);
              setError('');
            }}
          />
          <span>
            Acepto que Tali Fitness trate mis datos de salud (comidas, peso, sueño, ánimo, ciclo y los de Health
            Connect) para darme metas y sugerencias.
          </span>
        </label>
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        <button type="button" class="btn primary full" disabled={!ok || busy} onClick={() => void accept()}>
          {busy ? 'Guardando…' : 'Aceptar y continuar'}
        </button>
        <button
          type="button"
          class="btn full"
          disabled={busy}
          onClick={() => {
            postponeConsent();
            route('/', true);
          }}
        >
          Ahora no
        </button>
        <p class="muted">
          Puedes seguir usando la app sin esas funciones. En <a href="/perfil/datos">Tus datos</a> puedes exportarlos o
          eliminar tu cuenta.
        </p>
      </section>
    </main>
  );
}
