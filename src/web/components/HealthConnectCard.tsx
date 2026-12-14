import { useEffect, useState } from 'preact/hooks';
import { getUserTz } from '../today';
import { hcConnect, hcStatus, hcSync, isHealthConnectHost, lastSync } from '../health-connect';

/** Health Connect (solo en la app Android): lee sueño, FC, VFC y entrenos del reloj y los manda a Brazada. */
export function HealthConnectCard() {
  const [state, setState] = useState<'loading' | 'unavailable' | 'off' | 'on'>('loading');
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const [msg, setMsg] = useState('');
  const [last, setLast] = useState<number | null>(lastSync());

  useEffect(() => {
    hcStatus().then((s) => { setState(!s.available ? 'unavailable' : s.authorized ? 'on' : 'off'); setMissing(Boolean(s.missing)); })
      .catch(() => setState('unavailable'));
  }, []);

  async function run(connect: boolean) {
    setBusy(true); setMsg('');
    try {
      if (connect && !(await hcConnect())) { setMsg('No diste permiso. Puedes activarlo en Health Connect.'); setBusy(false); return; }
      const n = await hcSync(getUserTz());
      setState('on'); setLast(lastSync());
      // El botón de peso y pasos solo se oculta si de verdad ya hay permiso.
      if (connect) await hcStatus().then((s) => setMissing(Boolean(s.missing))).catch(() => undefined);
      setMsg(n ? `Listo: ${n} ${n === 1 ? 'día' : 'días'} con datos.` : 'Sin datos nuevos en Health Connect.');
    } catch { setMsg('No se pudo sincronizar. Revisa tu conexión e intenta de nuevo.'); }
    setBusy(false);
  }

  return (
    <section class="card" aria-label="Health Connect">
      <h2>Health Connect</h2>
      {state === 'loading' && <p class="muted">Revisando…</p>}
      {state === 'unavailable' && <p class="muted">Health Connect no está disponible en este teléfono. Instálalo desde Play Store.</p>}
      {state !== 'loading' && state !== 'unavailable' && (
        <>
          <p class="muted">Trae sueño, FC en reposo, VFC y entrenos que tu reloj ya copió a Health Connect. Se sincroniza al abrir la app.</p>
          {last && <p class="muted">Última sincronización: {new Date(last).toLocaleString('es-MX')}</p>}
          <div class="row">
            <button type="button" class="btn" disabled={busy} onClick={() => void run(state === 'off')}>
              {busy ? 'Sincronizando…' : state === 'off' ? 'Conectar Health Connect' : 'Sincronizar ahora'}
            </button>
          </div>
        </>
      )}
      {msg && <p class="muted" role="status">{msg}</p>}
      {state === 'on' && missing && (
        <button type="button" class="btn full" disabled={busy} onClick={() => void run(true)}>Permitir peso y pasos</button>
      )}
    </section>
  );
}

export { isHealthConnectHost };
