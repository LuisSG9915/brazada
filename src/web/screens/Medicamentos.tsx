import { useEffect, useRef, useState } from 'preact/hooks';
import { formatShortDateEs, isLocalDate } from '../../shared/dates';
import { navigateBack, parentRouteFor } from '../back';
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
import { compareMeds, setTaken, takenIds, type Med } from '../meds';
import { Sheet } from '../components/Sheet';
import { DATA_PULLED_EVENT } from '../sync-status';
import { todayLocal } from '../today';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function MedSheet({ med, onClose, onDone }: { med?: Med; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(med?.name ?? '');
  const [dose, setDose] = useState(med?.dose ?? '');
  const [kind, setKind] = useState<Med['kind']>(med?.kind ?? 'medicamento');
  const [time, setTime] = useState(med?.time_hhmm ?? '');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  // Un solo id por hoja: dos envíos seguidos no crean dos.
  const [id] = useState(() => med?.id ?? newId());
  const confirmRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    confirmRow.current?.scrollIntoView?.({ block: 'nearest' });
  }, [confirming]);
  const archived = med?.status === 'archivado';

  async function write(action: () => Promise<unknown>) {
    try {
      await action();
    } catch {
      setError('No se pudo guardar en este teléfono. Inténtalo de nuevo.');
      return;
    }
    onDone();
  }

  function submit(e: Event) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setError('Escribe el nombre.');
    if (time && !HHMM.test(time)) return setError('La hora no es válida.');
    setError('');
    void write(() =>
      save('medication', {
        status: 'activo',
        ...med,
        id,
        name: n.slice(0, 80),
        dose: dose.trim().slice(0, 60) || null,
        kind,
        time_hhmm: time || null,
      }),
    );
  }

  async function del(m: Med) {
    const logs = (await localDb.table('medication_log').where('medication_id').equals(m.id).toArray()) as {
      id: string;
      deleted_at?: string | null;
    }[];
    for (const l of logs) if (!l.deleted_at) await remove('medication_log', l.id);
    await remove('medication', m.id);
  }

  return (
    <Sheet title={med ? med.name : 'Agregar'} onClose={onClose}>
      <form noValidate onSubmit={submit}>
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
        <input id="med-time" type="time" value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} />
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" class="btn primary full">
          Guardar
        </button>
      </form>
      {med && (
        <>
          <button
            type="button"
            class="btn full"
            onClick={() => void write(() => save('medication', { ...med, status: archived ? 'activo' : 'archivado' }))}
          >
            {archived ? 'Reactivar' : 'Archivar'}
          </button>
          {confirming ? (
            <>
              <p class="muted" role="status">
                Al eliminarlo se borran también sus tomas. Para conservarlas, archívalo.
              </p>
              <div class="item-row" ref={confirmRow}>
                <button type="button" class="link alert tap" onClick={() => void write(() => del(med))}>
                  Sí, eliminar
                </button>
                <button type="button" class="link tap" onClick={() => setConfirming(false)}>
                  Cancelar
                </button>
              </div>
            </>
          ) : (
            <button type="button" class="link alert tap" onClick={() => setConfirming(true)}>
              Eliminar
            </button>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Medicamentos y suplementos propios: lista, archivo y aviso opcional. No revisa interacciones ni sustituye indicación médica. */
export function Medicamentos() {
  const [meds, setMeds] = useState<Med[] | null>(null);
  const [minor, setMinor] = useState(false);
  const [noConsent, setNoConsent] = useState(false);
  /** Las tomas valen para el día en que se leyeron. */
  const [taken, setTakenDay] = useState<{ date: string; ids: Set<string> }>({ date: '', ids: new Set() });
  /** null: hoja cerrada; 'nuevo' o el id del que se edita. */
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [remError, setRemError] = useState('');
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

  // Al llegar desde un día pasado de Hoy se marca ese día.
  const asked = new URLSearchParams(location.search).get('date');
  const past = asked && isLocalDate(asked) && asked < todayLocal() ? asked : null;
  const day = () => past ?? todayLocal();

  async function load() {
    try {
      const rows = (await localDb.table('medication').toArray()) as Med[];
      const date = day();
      setTakenDay({ date, ids: await takenIds(date) });
      setMeds(rows.filter((m) => !m.deleted_at).sort(compareMeds));
    } catch {
      setMeds([]);
    }
  }
  useEffect(() => {
    void load();
    void isMinorProfile().then(setMinor);
    void needsConsent().then(setNoConsent);
    const reload = () => void load();
    const onVisible = () => {
      if (document.visibilityState !== 'hidden') void load();
    };
    window.addEventListener(DATA_PULLED_EVENT, reload);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(DATA_PULLED_EVENT, reload);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  async function afterChange() {
    await load();
    void refreshMedReminders();
    void syncNow().catch(() => undefined);
  }

  async function toggle(m: Med) {
    // Cambió el día con la pantalla abierta: primero se muestra el de hoy.
    if (taken.date !== day()) return load();
    const now = !taken.ids.has(m.id);
    setError('');
    try {
      await setTaken(m.id, taken.date, now);
    } catch {
      setError('No se pudo guardar en este teléfono. Inténtalo de nuevo.');
    }
    await afterChange();
  }

  async function toggleReminders(on: boolean) {
    const ok = await setMedRemindersOn(on);
    if (!ok) {
      setRemError('No diste permiso para notificaciones. Actívalo en los ajustes de Android.');
      return;
    }
    setRemError('');
    setRemOn(on);
  }

  const active = (meds ?? []).filter((m) => (m.status ?? 'activo') === 'activo');
  const archived = (meds ?? []).filter((m) => m.status === 'archivado');
  const row = (m: Med, arch: boolean) => {
    // Dos tomas del mismo medicamento se distinguen por dosis y hora.
    const spoken = [m.name, m.dose, m.time_hhmm].filter(Boolean).join(', ');
    const text = (
      <span class="med-text">
        <strong>{m.name}</strong>
        <span class="muted">{[m.dose, m.time_hhmm, m.kind].filter(Boolean).join(' · ')}</span>
      </span>
    );
    return (
      <li key={m.id}>
        {arch ? (
          <div class="med-check">{text}</div>
        ) : (
          <label class="med-check">
            <input
              type="checkbox"
              aria-label={`Tomado ${past ? `el ${formatShortDateEs(past)}` : 'hoy'}: ${spoken}`}
              checked={taken.ids.has(m.id)}
              onChange={() => void toggle(m)}
            />
            {text}
          </label>
        )}
        <button type="button" class="link tap" aria-label={`Editar ${spoken}`} onClick={() => setEditing(m.id)}>
          Editar
        </button>
      </li>
    );
  };

  const back = parentRouteFor('/medicamentos', location.search);

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href={back}
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            navigateBack(back);
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Medicamentos y suplementos</h1>
        </div>
      </header>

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
          <section class="card" aria-label="Activos">
            <h2>Activos</h2>
            {active.length === 0 ? (
              meds && <p class="muted meds-empty">Aún no agregas ninguno.</p>
            ) : (
              <>
                <p class="muted">
                  {past ? `Marca lo que tomaste el ${formatShortDateEs(past)}.` : 'Marca lo que ya tomaste hoy.'}
                </p>
                <ul class="meds-manage">{active.map((m) => row(m, false))}</ul>
              </>
            )}
            {error && (
              <p class="error" role="alert">
                {error}
              </p>
            )}
            <button type="button" class="btn primary full" onClick={() => setEditing('nuevo')}>
              Agregar
            </button>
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
              {remError && (
                <p class="error" role="alert">
                  {remError}
                </p>
              )}
              {remOn && problem === 'notificaciones' && (
                <p class="error" role="alert">
                  Las notificaciones de Tali Fitness están apagadas en Android: estos avisos no van a llegar. Actívalas
                  en Ajustes, Aplicaciones, Tali Fitness, Notificaciones.
                </p>
              )}
              {remOn && problem === 'exactas' && (
                <p class="muted" role="note">
                  Android puede retrasar estos avisos varios minutos.{' '}
                  <button type="button" class="link tap" onClick={() => void allowExactReminders()}>
                    Permitir avisos a la hora exacta
                  </button>
                </p>
              )}
            </section>
          )}
        </>
      )}
      <p class="muted card">
        Para llevar tu registro. La app no revisa interacciones ni sustituye la indicación de tu médico o médica. Esta
        información no se envía al Coach.
      </p>
      {editing && (
        <MedSheet
          med={meds?.find((m) => m.id === editing)}
          onClose={() => setEditing(null)}
          onDone={() => void afterChange().then(() => setEditing(null))}
        />
      )}
    </main>
  );
}
