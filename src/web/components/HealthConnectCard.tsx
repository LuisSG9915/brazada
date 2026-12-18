import { useEffect, useState } from 'preact/hooks';
import { getUserTz, todayLocal } from '../today';
import { addDays } from '../../shared/dates';
import { localDb, getRejected } from '../db/local';
import { hcConnect, hcStatus, hcSync, isHealthConnectHost, lastSync, loadHcDiag, type HcSyncResult } from '../health-connect';

const PERMISSION_LABEL: Record<string, string> = {
  sleep: 'sueño', restingHeartRate: 'FC en reposo', heartRateVariability: 'VFC', heartRate: 'frecuencia cardíaca',
  workouts: 'entrenos', weight: 'peso', steps: 'pasos',
};

/** Días de los últimos 7 con datos del reloj (sueño, FC reposo o VFC) en la base local. */
async function daysWithDataLast7(): Promise<number> {
  const today = todayLocal();
  const rows = await localDb.table('wellness').where('local_date').between(addDays(today, -6), today, true, true).toArray();
  return rows.filter((r) => !r.deleted_at && (r.sleep_h != null || r.resting_hr != null || r.hrv_ms != null)).length;
}

/** Health Connect (solo en la app Android): lee sueño, FC, VFC y entrenos del reloj y los manda a Tali Fitness. */
export function HealthConnectCard() {
  const [state, setState] = useState<'loading' | 'unavailable' | 'off' | 'on'>('loading');
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const [msg, setMsg] = useState('');
  const [last, setLast] = useState<number | null>(lastSync());
  const [diag, setDiag] = useState<HcSyncResult | null>(null);
  const [days7, setDays7] = useState<number | null>(null);
  const [pending, setPending] = useState(0);
  const [rejected, setRejectedCount] = useState(0);

  async function refreshLocal() {
    const [d, p, r] = await Promise.all([
      daysWithDataLast7().catch(() => null),
      localDb.outbox.count().catch(() => 0),
      getRejected().catch(() => [] as unknown[]),
    ]);
    setDays7(d); setPending(p); setRejectedCount(r.length);
  }

  useEffect(() => {
    hcStatus().then((s) => { setState(!s.available ? 'unavailable' : s.authorized ? 'on' : 'off'); setMissing(Boolean(s.missing)); })
      .catch(() => setState('unavailable'));
    void loadHcDiag().then(setDiag).catch(() => undefined);
    void refreshLocal();
  }, []);

  async function run(connect: boolean) {
    setBusy(true); setMsg('');
    try {
      if (connect && !(await hcConnect())) { setMsg('No diste permiso. Puedes activarlo en Health Connect.'); setBusy(false); return; }
      const r = await hcSync(getUserTz());
      setDiag(r); setLast(lastSync());
      // El botón de permisos solo se oculta si de verdad ya hay permiso.
      if (connect) await hcStatus().then((s) => setMissing(Boolean(s.missing))).catch(() => undefined);
      if (r.error) {
        setMsg('No se pudo completar la sincronización. Puedes reintentar.');
      } else {
        setState('on');
        // Android deja de mostrar el diálogo tras varias negativas: entonces solo se activa en sus ajustes.
        setMsg(connect && r.missingPermission.length
          ? 'Aún faltan permisos. Actívalos en los ajustes de Health Connect.'
          : r.days ? `Listo: ${r.days} ${r.days === 1 ? 'día' : 'días'} con datos.` : 'Sin datos nuevos en Health Connect.');
      }
      await refreshLocal();
    } catch { setMsg('No se pudo sincronizar. Revisa tu conexión e intenta de nuevo.'); }
    setBusy(false);
  }

  const hasError = Boolean(diag?.error);
  const denied = diag?.missingPermission ?? [];
  return (
    <section class="card" aria-label="Health Connect">
      <h2>Health Connect</h2>
      {state === 'loading' && <p class="muted">Revisando…</p>}
      {state === 'unavailable' && <p class="muted">Health Connect no está disponible en este teléfono. Instálalo desde Play Store.</p>}
      {state !== 'loading' && state !== 'unavailable' && (
        <>
          <p class="muted">Trae sueño, FC en reposo, VFC y entrenos que tu reloj ya copió a Health Connect. Se sincroniza al abrir la app.</p>
          {last && <p class="muted">Última sincronización: {new Date(last).toLocaleString('es-MX')}</p>}
          {days7 != null && (
            <p class="muted" aria-label="Días con datos del reloj en los últimos 7 días">
              Últimos 7 días: <span class="num">{days7}</span> de 7 con datos del reloj.
            </p>
          )}
          {hasError && (
            <p class="error" role="status">Último error: {diag?.error}</p>
          )}
          {denied.length > 0 && (
            <p class="muted">Sin permiso para leer: {denied.map((t) => PERMISSION_LABEL[t] ?? t).join(', ')}.</p>
          )}
          {pending > 0 && (
            <p class="muted"><span class="num">{pending}</span> {pending === 1 ? 'registro espera' : 'registros esperan'} sincronización con el servidor.</p>
          )}
          {rejected > 0 && (
            <p class="error" role="status"><span class="num">{rejected}</span> {rejected === 1 ? 'registro fue' : 'registros fueron'} rechazados por el servidor; revisa en Hoy.</p>
          )}
          <div class="row">
            <button type="button" class="btn" disabled={busy} onClick={() => void run(state === 'off')}>
              {busy ? 'Sincronizando…' : state === 'off' ? 'Conectar Health Connect' : hasError ? 'Reintentar' : 'Sincronizar ahora'}
            </button>
          </div>
        </>
      )}
      {msg && <p class="muted" role="status">{msg}</p>}
      {state === 'on' && (missing || denied.length > 0) && (
        <button type="button" class="btn full" disabled={busy} onClick={() => void run(true)}>Permitir datos faltantes</button>
      )}
    </section>
  );
}

export { isHealthConnectHost };
