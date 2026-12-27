import { useEffect, useState } from 'preact/hooks';
import { remove, save } from '../db/local';
import { syncNow } from '../db/sync';
import { isMinorProfile } from '../consent-gate';
import { activeMeds, medLogId, takenIds, MEDS_EVENT, type Med } from '../meds';
import { refreshMedReminders } from '../local-reminders';

/**
 * «Medicamentos de hoy»: un toque marca la toma. Solo aparece si hay medicamentos activos.
 * Sin rachas, porcentajes ni textos de «olvidaste»: la adherencia no se puntúa.
 */
export function MedsTodayCard({ date }: { date: string }) {
  const [meds, setMeds] = useState<Med[]>([]);
  const [taken, setTaken] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState(false);

  async function load() {
    const [m, t, minor] = await Promise.all([activeMeds(), takenIds(date), isMinorProfile()]);
    setMeds(m);
    setTaken(t);
    setHidden(minor);
  }
  useEffect(() => {
    void load();
  }, [date]);

  async function toggle(m: Med) {
    const id = medLogId(m.id, date);
    const next = new Set(taken);
    if (taken.has(m.id)) {
      next.delete(m.id);
      setTaken(next);
      await remove('medication_log', id);
    } else {
      next.add(m.id);
      setTaken(next);
      await save('medication_log', { id, medication_id: m.id, local_date: date, taken_at: new Date().toISOString() });
    }
    window.dispatchEvent(new Event(MEDS_EVENT));
    void refreshMedReminders();
    void syncNow().catch(() => undefined);
  }

  if (hidden || meds.length === 0) return null;
  return (
    <section class="card meds-today" aria-label="Medicamentos de hoy">
      <h2>Medicamentos de hoy</h2>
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
        <a href="/medicamentos">Gestionar</a>
      </p>
    </section>
  );
}
