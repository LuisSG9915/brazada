import { useEffect, useState } from 'preact/hooks';
import { syncNow } from '../db/sync';
import { isMinorProfile } from '../consent-gate';
import { formatShortDateEs } from '../../shared/dates';
import { todayLocal } from '../today';
import { MEDS_EVENT, activeMeds, setTaken as logTaken, takenIds, type Med } from '../meds';
import { DATA_PULLED_EVENT } from '../sync-status';
import { refreshMedReminders } from '../local-reminders';

/**
 * «Medicamentos de hoy»: un toque marca la toma. Solo aparece si hay medicamentos activos.
 * Sin rachas, porcentajes ni textos de «olvidaste»: la adherencia no se puntúa.
 */
export function MedsTodayCard({ date }: { date: string }) {
  const [meds, setMeds] = useState<Med[]>([]);
  const [taken, setTaken] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let off = false;
    const load = () =>
      void Promise.all([activeMeds(), takenIds(date), isMinorProfile()])
        .then(([m, t, minor]) => {
          if (off) return;
          setMeds(m);
          setTaken(t);
          setHidden(minor);
        })
        .catch(() => undefined);
    load();
    window.addEventListener(MEDS_EVENT, load);
    window.addEventListener(DATA_PULLED_EVENT, load);
    return () => {
      off = true;
      window.removeEventListener(MEDS_EVENT, load);
      window.removeEventListener(DATA_PULLED_EVENT, load);
    };
  }, [date]);

  async function toggle(m: Med) {
    const next = new Set(taken);
    const now = !next.delete(m.id);
    if (now) next.add(m.id);
    setTaken(next);
    await logTaken(m.id, date, now);
    void refreshMedReminders();
    void syncNow().catch(() => undefined);
  }

  if (hidden || meds.length === 0) return null;
  const title = date === todayLocal() ? 'Medicamentos de hoy' : `Medicamentos del ${formatShortDateEs(date)}`;
  return (
    <section class="card meds-today" aria-label={title}>
      <h2>{title}</h2>
      <ul class="meds-list">
        {meds.map((m) => (
          <li key={m.id}>
            <label>
              <input type="checkbox" checked={taken.has(m.id)} onChange={() => void toggle(m)} />
              <span>
                <strong>{m.name}</strong>
                {m.dose ? ` · ${m.dose}` : ''}
                {m.time_hhmm ? ` · ${m.time_hhmm}` : ''}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p class="muted">
        <a href={date === todayLocal() ? '/medicamentos?desde=hoy' : `/medicamentos?desde=hoy&date=${date}`}>
          Gestionar
        </a>
      </p>
    </section>
  );
}
