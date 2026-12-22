import { useEffect, useState } from 'preact/hooks';
import { formatShortDateEs } from '../../shared/dates';
import { groupByMonth, sportOf, type HistorySport, type WorkoutRow } from '../../shared/exercise-library';
import { ACTIVITY_LABEL } from '../../shared/workout-metrics';
import { navigateBack } from '../back';
import { IconBack } from '../components/Icons';
import { WorkoutSets } from '../components/WorkoutSets';
import { loadWorkouts } from '../picked-session';
import { ChipGroup, distanceLabel } from './Ejercicio';

const KIND: Record<string, string> = { swim: 'Natación', gym: 'Ejercicios' };
const FILTERS: [HistorySport | '', string][] = [['', 'Todos'], ['alberca', 'Alberca'], ['pesas', 'Pesas'], ['cardio', 'Cardio']];
const MONTHS = 3;

export function monthLabel(month: string): string {
  const s = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-15T00:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function HistorialEntrenos() {
  const [rows, setRows] = useState<WorkoutRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sport, setSport] = useState<HistorySport | ''>('');
  const [shown, setShown] = useState(MONTHS);
  useEffect(() => { loadWorkouts().then(setRows).catch(() => setFailed(true)); }, []);
  const months = groupByMonth(rows ?? [], sport || null);

  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={() => navigateBack('/entreno/sugerido')} aria-label="Volver"><IconBack size={20} /></button>
        <div class="subbar-title"><h1>Historial</h1></div>
      </header>
      <ChipGroup label="Deporte" options={FILTERS} value={sport} onPick={(v) => { setSport(v); setShown(MONTHS); }} />
      {months.length > MONTHS && (
        <div>
          <label for="hist-mes">Ir a un mes</label>
          <select id="hist-mes" value="" onChange={(e) => {
            const i = months.findIndex((m) => m.month === (e.target as HTMLSelectElement).value);
            if (i < 0) return;
            setShown((n) => Math.max(n, i + 1));
            requestAnimationFrame(() => document.getElementById(`m-${months[i]!.month}`)?.scrollIntoView({ block: 'start' }));
          }}>
            <option value="">Elegir…</option>
            {months.map((m) => <option key={m.month} value={m.month}>{monthLabel(m.month)}</option>)}
          </select>
        </div>
      )}
      {failed && <p class="error" role="alert">No se pudo leer tu historial. Cierra la app y vuelve a abrirla.</p>}
      {rows && months.length === 0 && <p class="muted" role="status">Aún no hay entrenos aquí. <a class="link" href="/entreno/nuevo">Registrar entreno</a></p>}
      {months.slice(0, shown).map((m) => (
        <section key={m.month} aria-labelledby={`m-${m.month}`}>
          <div class="section-head">
            <h2 id={`m-${m.month}`}>{monthLabel(m.month)}</h2>
            <span class="muted num">{m.totals.sessions} {m.totals.sessions === 1 ? 'sesión' : 'sesiones'} · {m.totals.minutes.toLocaleString('es-MX')} min</span>
          </div>
          <ul class="workouts">
            {m.rows.map((w) => (
              <li key={w.id} class="workout-row">
                <strong>{(w.activity && ACTIVITY_LABEL[w.activity]) || KIND[w.kind] || 'Entreno'}</strong>
                <div class="muted num">
                  {[formatShortDateEs(w.local_date), w.distance_m ? distanceLabel(w.distance_m, sportOf(w) === 'alberca') : null, `${Math.round(w.duration_min)} min`].filter(Boolean).join(' · ')}
                </div>
                <WorkoutSets workoutId={w.id} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {months.length > shown && <button type="button" class="btn full" onClick={() => setShown(shown + MONTHS)}>Ver meses anteriores</button>}
    </main>
  );
}
