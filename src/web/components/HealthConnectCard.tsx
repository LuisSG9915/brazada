import { useEffect, useState } from 'preact/hooks';
import { getUserTz, todayLocal } from '../today';
import { addDays } from '../../shared/dates';
import { localDb, getRejected } from '../db/local';
import { disableHcBackground, enableHcBackground, hcBgStatus, runHcBackgroundNow, type HcBgStatus } from '../health-bg';
import { disableHcWrite, enableHcWrite, getHcWrite, pushToHealthConnect } from '../health-write';
import { isGentleMode } from '../gentle-mode';
import {
  hcConnect,
  hcStatus,
  hcSync,
  isHealthConnectHost,
  lastSync,
  loadHcDiag,
  type HcSyncResult,
} from '../health-connect';

const PERMISSION_LABEL: Record<string, string> = {
  sleep: 'sueño',
  restingHeartRate: 'FC en reposo',
  heartRateVariability: 'VFC',
  heartRate: 'frecuencia cardíaca',
  workouts: 'entrenos',
  weight: 'peso',
  steps: 'pasos',
  calories: 'calorías activas',
  oxygenSaturation: 'oxígeno en sangre',
};

/** Días de los últimos 7 con datos del reloj (sueño, FC reposo o VFC) en la base local. */
async function daysWithDataLast7(): Promise<number> {
  const today = todayLocal();
  const rows = await localDb
    .table('wellness')
    .where('local_date')
    .between(addDays(today, -6), today, true, true)
    .toArray();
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
  const [bg, setBg] = useState<HcBgStatus | null>(null);
  const [bgMsg, setBgMsg] = useState('');
  const [writeOn, setWriteOn] = useState(() => getHcWrite().on);
  const [writeMsg, setWriteMsg] = useState('');

  async function toggleWrite(on: boolean) {
    setWriteMsg('');
    if (!on) {
      disableHcWrite();
      setWriteOn(false);
      return;
    }
    try {
      if (await enableHcWrite()) {
        setWriteOn(true);
        void pushToHealthConnect();
      } else
        setWriteMsg('No diste permiso para escribir en Health Connect. Puedes darlo en los ajustes de Health Connect.');
    } catch {
      setWriteMsg('No se pudo activar. Inténtalo de nuevo.');
    }
  }

  async function refreshLocal() {
    const [d, p, r] = await Promise.all([
      daysWithDataLast7().catch(() => null),
      localDb.outbox.count().catch(() => 0),
      getRejected().catch(() => [] as unknown[]),
    ]);
    setDays7(d);
    setPending(p);
    setRejectedCount(r.length);
  }

  useEffect(() => {
    hcStatus()
      .then((s) => {
        setState(!s.available ? 'unavailable' : s.authorized ? 'on' : 'off');
        setMissing(Boolean(s.missing));
      })
      .catch(() => setState('unavailable'));
    void loadHcDiag()
      .then(setDiag)
      .catch(() => undefined);
    void refreshLocal();
    void hcBgStatus().then(setBg);
  }, []);

  async function bgToggle(on: boolean) {
    setBusy(true);
    setBgMsg('');
    if (on) {
      const r = await enableHcBackground(getUserTz());
      setBgMsg(
        r.ok
          ? 'Listo: se sincronizará solo, aproximadamente cada 6 horas.'
          : r.reason === 'no_disponible'
            ? 'Tu versión de Health Connect no permite leer en segundo plano.'
            : 'No diste el permiso. Puedes activarlo en los ajustes de Health Connect.',
      );
    } else {
      await disableHcBackground();
      setBgMsg('Sincronización en segundo plano desactivada.');
    }
    setBg(await hcBgStatus());
    setBusy(false);
  }

  async function bgRunNow() {
    setBusy(true);
    setBgMsg('');
    setBgMsg(
      (await runHcBackgroundNow())
        ? 'Sincronizando en segundo plano. Revisa el resultado en unos segundos.'
        : 'No se pudo iniciar.',
    );
    setTimeout(() => {
      void hcBgStatus().then(setBg);
    }, 8000);
    setBusy(false);
  }

  async function run(connect: boolean) {
    setBusy(true);
    setMsg('');
    try {
      if (connect && !(await hcConnect())) {
        setMsg('No diste permiso. Puedes activarlo en Health Connect.');
        setBusy(false);
        return;
      }
      const r = await hcSync(getUserTz());
      setDiag(r);
      setLast(lastSync());
      // El botón de permisos solo se oculta si de verdad ya hay permiso.
      if (connect)
        await hcStatus()
          .then((s) => setMissing(Boolean(s.missing)))
          .catch(() => undefined);
      if (r.error) {
        setMsg('No se pudo completar la sincronización. Puedes reintentar.');
      } else {
        setState('on');
        // Android deja de mostrar el diálogo tras varias negativas: entonces solo se activa en sus ajustes.
        setMsg(
          connect && r.missingPermission.length
            ? 'Aún faltan permisos. Actívalos en los ajustes de Health Connect.'
            : r.days
              ? `Listo: ${r.days} ${r.days === 1 ? 'día' : 'días'} con datos.`
              : 'Sin datos nuevos en Health Connect.',
        );
      }
      await refreshLocal();
    } catch {
      setMsg('No se pudo sincronizar. Revisa tu conexión e intenta de nuevo.');
    }
    setBusy(false);
  }

  const hasError = Boolean(diag?.error);
  const denied = diag?.missingPermission ?? [];
  return (
    <section id="health-connect" tabIndex={-1} class="card" aria-label="Health Connect">
      <h2>Health Connect</h2>
      {state === 'loading' && <p class="muted">Revisando…</p>}
      {state === 'unavailable' && (
        <p class="muted">Health Connect no está disponible en este teléfono. Instálalo desde Play Store.</p>
      )}
      {state !== 'loading' && state !== 'unavailable' && (
        <>
          <p class="muted">
            Trae sueño, oxígeno en sangre, FC en reposo, VFC, calorías activas y entrenos que tu reloj ya copió a Health
            Connect. Se sincroniza al abrir la app.
          </p>
          {last && <p class="muted">Última sincronización: {new Date(last).toLocaleString('es-MX')}</p>}
          {days7 != null && (
            <p class="muted" aria-label="Días con datos del reloj en los últimos 7 días">
              Últimos 7 días: <span class="num">{days7}</span> de 7 con datos del reloj.
            </p>
          )}
          {hasError && (
            <p class="error" role="status">
              Último error: {diag?.error}
            </p>
          )}
          {denied.length > 0 && (
            <p class="muted">Sin permiso para leer: {denied.map((t) => PERMISSION_LABEL[t] ?? t).join(', ')}.</p>
          )}
          {pending > 0 && (
            <p class="muted">
              <span class="num">{pending}</span> {pending === 1 ? 'registro espera' : 'registros esperan'}{' '}
              sincronización con el servidor.
            </p>
          )}
          {rejected > 0 && (
            <p class="error" role="status">
              <span class="num">{rejected}</span> {rejected === 1 ? 'registro fue' : 'registros fueron'} rechazados por
              el servidor; revisa en Hoy.
            </p>
          )}
          <div class="row">
            <button type="button" class="btn" disabled={busy} onClick={() => void run(state === 'off')}>
              {busy
                ? 'Sincronizando…'
                : state === 'off'
                  ? 'Conectar Health Connect'
                  : hasError
                    ? 'Reintentar'
                    : 'Sincronizar ahora'}
            </button>
          </div>
        </>
      )}
      {state === 'on' && (
        <div aria-label="Escribir en Health Connect">
          <label class="switch-row" for="hc-write">
            <input
              id="hc-write"
              type="checkbox"
              role="switch"
              checked={writeOn}
              onChange={(e) => void toggleWrite((e.target as HTMLInputElement).checked)}
            />
            <span>
              <strong>Compartir agua y comidas con Health Connect</strong>
              <br />
              <span class="muted">
                Desde que lo actives, el agua y las comidas (calorías y proteína) que registres aquí se copian a Health
                Connect para que otras apps los vean. Es automático, solo de Tali Fitness hacia Health Connect: no trae
                el agua ni las comidas que registres en otras apps. Si luego borras o corriges algo aquí, no se corrige
                allá.{isGentleMode() ? ' Con el modo suave activo solo se comparte el agua.' : ''}
              </span>
            </span>
          </label>
          {writeMsg && (
            <p class="error" role="alert">
              {writeMsg}
            </p>
          )}
        </div>
      )}
      {state === 'on' && bg?.available && (
        <div aria-label="Sincronización en segundo plano">
          <h3>En segundo plano</h3>
          {!bg.featureAvailable && <p class="muted">Tu versión de Health Connect no permite leer en segundo plano.</p>}
          {bg.featureAvailable && !bg.enabled && (
            <>
              <p class="muted">
                Lee sueño, oxígeno en sangre, FC en reposo, VFC, pasos y calorías activas cada ~6 horas aunque no abras
                la app, para tener Hoy y el Coach al día. Puedes apagarlo cuando quieras.
              </p>
              <button type="button" class="btn" disabled={busy} onClick={() => void bgToggle(true)}>
                Activar en segundo plano
              </button>
            </>
          )}
          {bg.featureAvailable && bg.enabled && !bg.granted && (
            <>
              <p class="error" role="status">
                Falta el permiso para leer en segundo plano.
              </p>
              <button type="button" class="btn" disabled={busy} onClick={() => void bgToggle(true)}>
                Volver a permitir
              </button>
            </>
          )}
          {bg.featureAvailable && bg.enabled && bg.granted && (
            <>
              <p class="status-ok" role="status">
                Activo{bg.needsReauth ? ': abre la app para renovar tu sesión.' : '.'}
              </p>
              {bg.lastRunAt > 0 && (
                <p class="muted">
                  Última vez: {new Date(bg.lastRunAt).toLocaleString('es-MX')} (
                  {bg.lastResult === 'ok'
                    ? `${bg.lastDays} ${bg.lastDays === 1 ? 'día' : 'días'}`
                    : bgResultLabel(bg.lastResult)}
                  ).
                </p>
              )}
              <div class="row">
                <button type="button" class="btn" disabled={busy} onClick={() => void bgRunNow()}>
                  Sincronizar ahora en segundo plano
                </button>
                <button type="button" class="link alert" disabled={busy} onClick={() => void bgToggle(false)}>
                  Desactivar
                </button>
              </div>
            </>
          )}
          {bgMsg && (
            <p class="muted" role="status">
              {bgMsg}
            </p>
          )}
        </div>
      )}
      {msg && (
        <p class="muted" role="status">
          {msg}
        </p>
      )}
      {state === 'on' && (missing || denied.length > 0) && (
        <button type="button" class="btn full" disabled={busy} onClick={() => void run(true)}>
          Permitir datos faltantes
        </button>
      )}
    </section>
  );
}

export { isHealthConnectHost };

/** Texto legible del último resultado del trabajo en segundo plano. */
export function bgResultLabel(r: string | null): string {
  switch (r) {
    case 'sin_datos':
      return 'sin datos nuevos del reloj';
    case 'rechazado':
      return 'el servidor rechazó los datos';
    case 'sin_permiso':
      return 'falta permiso de Health Connect';
    case 'sin_sesion':
      return 'abre la app para volver a iniciar sesión';
    case 'sin_health_connect':
      return 'Health Connect no está disponible';
    case 'error':
      return 'error al leer o enviar';
    case 'http_429':
      return 'límite del servidor, se reintenta';
    case null:
      return '—';
    default:
      return r.startsWith('http_') ? `el servidor respondió ${r.slice(5)}` : r;
  }
}
