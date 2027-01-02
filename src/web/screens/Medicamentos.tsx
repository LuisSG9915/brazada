import { useEffect, useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { localDb, remove, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { IconBack } from '../components/Icons';
import { ConsentCard } from '../components/ConsentCard';
import { isMinorProfile, needsConsent } from '../consent-gate';
import {
  allowExactReminders,
  getMedRemindersOn,
  isNativeReminders,
  medReminderProblem,
  refreshMedReminders,
  setMedRemindersOn,
} from '../local-reminders';
import type { Med } from '../meds';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Medicamentos y suplementos propios: lista, archivo y aviso opcional. No revisa interacciones ni sustituye indicación médica. */
export function Medicamentos() {
  const [meds, setMeds] = useState<Med[]>([]);
  const [minor, setMinor] = useState(false);
  const [noConsent, setNoConsent] = useState(false);
  const [name, setName] = useState('');
  const [dose, setDose] = useState('');
  const [kind, setKind] = useState<Med['kind']>('medicamento');
  const [time, setTime] = useState('');
  const [error, setError] = useState('');
  const [remOn, setRemOn] = useState(() => getMedRemindersOn());
  const [problem, setProblem] = useState<Awaited<ReturnType<typeof medReminderProblem>>>(null);
  const native = isNativeReminders();
  // Se revisa también al volver de los ajustes de Android.
  useEffect(() => {
    if (!native || !remOn) {
      setProblem(null);
      return;
    }
    const check = () => {
      if (document.visibilityState === 'visible') void medReminderProblem().then(setProblem);
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [native, remOn]);

  async function load() {
    try {
      const rows = (await localDb.table('medication').toArray()) as Med[];
      setMeds(rows.filter((m) => !m.deleted_at).sort((a, b) => a.name.localeCompare(b.name, 'es')));
    } catch {
      setMeds([]);
    }
  }
  useEffect(() => {
    void load();
    void isMinorProfile().then(setMinor);
    void needsConsent().then(setNoConsent);
  }, []);

  async function afterChange() {
    await load();
    void refreshMedReminders();
    void syncNow().catch(() => undefined);
  }

  async function add(e: Event) {
    e.preventDefault();
    const n = name.trim();
    if (!n) {
      setError('Escribe el nombre.');
      return;
    }
    if (time && !HHMM.test(time)) {
      setError('La hora no es válida.');
      return;
    }
    setError('');
    await save('medication', {
      id: newId(),
      name: n.slice(0, 80),
      dose: dose.trim().slice(0, 60) || null,
      kind,
      time_hhmm: time || null,
      status: 'activo',
    });
    setName('');
    setDose('');
    setTime('');
    await afterChange();
  }

  async function setStatus(m: Med, status: 'activo' | 'archivado') {
    await save('medication', { ...m, status });
    await afterChange();
  }

  const [confirmId, setConfirmId] = useState('');

  async function del(m: Med) {
    const logs = (await localDb.table('medication_log').where('medication_id').equals(m.id).toArray()) as {
      id: string;
      deleted_at?: string | null;
    }[];
    for (const l of logs) if (!l.deleted_at) await remove('medication_log', l.id);
    await remove('medication', m.id);
    await afterChange();
  }

  async function toggleReminders(on: boolean) {
    const ok = await setMedRemindersOn(on);
    if (!ok) {
      setError('No diste permiso para notificaciones. Actívalo en los ajustes de Android.');
      return;
    }
    setError('');
    setRemOn(on);
  }

  const active = meds.filter((m) => (m.status ?? 'activo') === 'activo');
  const archived = meds.filter((m) => m.status === 'archivado');
  const row = (m: Med, arch: boolean) => (
    <li key={m.id}>
      <span>
        <strong>{m.name}</strong>
        {m.dose ? ` · ${m.dose}` : ''}
        {m.time_hhmm ? ` · ${m.time_hhmm}` : ''}
        <span class="muted"> · {m.kind}</span>
      </span>
      <span class="item-row">
        <button type="button" class="btn" onClick={() => void setStatus(m, arch ? 'activo' : 'archivado')}>
          {arch ? 'Reactivar' : 'Archivar'}
        </button>
        {confirmId === m.id ? (
          <>
            <button type="button" class="link alert" onClick={() => void del(m)}>
              Sí, eliminar
            </button>
            <button type="button" class="link" onClick={() => setConfirmId('')}>
              Cancelar
            </button>
          </>
        ) : (
          <button type="button" class="link alert" aria-label={`Eliminar ${m.name}`} onClick={() => setConfirmId(m.id)}>
            Eliminar
          </button>
        )}
      </span>
      {confirmId === m.id && (
        <p class="muted" role="status">
          Al eliminarlo se borran también sus tomas. Para conservarlas, archívalo.
        </p>
      )}
    </li>
  );

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/perfil/salud"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            navigateBack('/perfil/salud');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Medicamentos y suplementos</h1>
        </div>
      </header>

      <p class="muted card">
        Para llevar tu registro. La app no revisa interacciones ni sustituye la indicación de tu médico o médica. Esta
        información no se envía al Coach.
      </p>

      {minor ? (
        <p class="banner banner-alert" role="note">
          Tali Fitness es para mayores de 18 años: no guarda datos de salud con la fecha de nacimiento de tu perfil.
        </p>
      ) : noConsent ? (
        <>
          <p class="banner" role="note">
            Para guardar esto necesitamos tu permiso sobre tus datos de salud. <a href="/consentimiento">Darlo ahora</a>
          </p>
          <ConsentCard />
        </>
      ) : (
        <>
          <form class="card" onSubmit={(e) => void add(e)} aria-label="Agregar">
            <h2>Agregar</h2>
            <label for="med-name">Nombre</label>
            <input
              id="med-name"
              type="text"
              maxLength={80}
              value={name}
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
            />
            <label for="med-dose">Dosis (opcional)</label>
            <input
              id="med-dose"
              type="text"
              maxLength={60}
              value={dose}
              placeholder="Ej. 1 tableta, 500 mg"
              onInput={(e) => setDose((e.target as HTMLInputElement).value)}
            />
            <div class="chips" role="group" aria-label="Tipo">
              {(['medicamento', 'suplemento'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  class={kind === k ? 'chip solid' : 'chip'}
                  aria-pressed={kind === k}
                  onClick={() => setKind(k)}
                >
                  {k === 'medicamento' ? 'Medicamento' : 'Suplemento'}
                </button>
              ))}
            </div>
            <label for="med-time">Hora (opcional)</label>
            <input
              id="med-time"
              type="time"
              value={time}
              onInput={(e) => setTime((e.target as HTMLInputElement).value)}
            />
            {error && (
              <p class="error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" class="btn primary full">
              Guardar
            </button>
          </form>

          <section class="card" aria-label="Activos">
            <h2>Activos</h2>
            {active.length === 0 ? (
              <p class="muted">Aún no agregas ninguno.</p>
            ) : (
              <ul class="meds-manage">{active.map((m) => row(m, false))}</ul>
            )}
          </section>

          {archived.length > 0 && (
            <section class="card" aria-label="Archivados">
              <details class="more">
                <summary>Archivados ({archived.length})</summary>
                <ul class="meds-manage">{archived.map((m) => row(m, true))}</ul>
              </details>
            </section>
          )}

          {native && (
            <section class="card" aria-label="Aviso de tomas">
              <label class="switch-row" for="med-rem">
                <input
                  id="med-rem"
                  type="checkbox"
                  role="switch"
                  checked={remOn}
                  onChange={(e) => void toggleReminders((e.target as HTMLInputElement).checked)}
                />
                <span>
                  <strong>Avisarme a la hora de cada toma</strong>
                  <br />
                  <span class="muted">El aviso no muestra el nombre, para que no se vea en la pantalla bloqueada.</span>
                </span>
              </label>
              {remOn && problem === 'notificaciones' && (
                <p class="error" role="alert">
                  Las notificaciones de Tali Fitness están apagadas en Android: estos avisos no van a llegar. Actívalas
                  en Ajustes, Aplicaciones, Tali Fitness, Notificaciones.
                </p>
              )}
              {remOn && problem === 'exactas' && (
                <p class="muted" role="note">
                  Android puede retrasar estos avisos varios minutos.{' '}
                  <button type="button" class="link" onClick={() => void allowExactReminders()}>
                    Permitir avisos a la hora exacta
                  </button>
                </p>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
