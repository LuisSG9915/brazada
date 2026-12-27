import { useState } from 'preact/hooks';
import type { PlanRow } from '../../shared/plan';
import { ACTIVITIES, defaultTrainingProfile, type Activity, type TrainingProfile } from '../../shared/training-profile';
import { save } from '../db/local';
import { getMovementProfile } from '../db/preferences';
import { fetchFreshTrainingProfile, saveTrainingProfile } from '../training-profile';

const SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
/** Días repartidos con descanso en medio mientras se pueda. Índice 0 = lunes. */
const SPREAD: Record<number, number[]> = {
  1: [0],
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 1, 3, 4],
  5: [0, 1, 2, 3, 4],
  6: [0, 1, 2, 3, 4, 5],
  7: [0, 1, 2, 3, 4, 5, 6],
};
const MINUTES = [15, 30, 45, 60, 75, 90, 105, 120];

/** ¿La semana del perfil tiene algún día con entreno? */
export const hasSessions = (p: TrainingProfile | null): boolean =>
  p != null && p.week.some((d) => d.activity !== 'descanso' && p.activities.includes(d.activity));

/** Un plan solo dice cuántos días; aquí se elige cuáles y qué, y queda en la semana del perfil. */
export function PlanDays({
  plan,
  profile,
  online,
  weekdays,
  labels,
  onSaved,
}: {
  plan: PlanRow;
  profile: TrainingProfile | null;
  online: boolean;
  weekdays: string[];
  labels: Record<string, string>;
  onSaved: (p: TrainingProfile) => void | Promise<void>;
}) {
  const moves = getMovementProfile();
  const usual = moves === 'gym' ? 'gimnasio' : moves === 'sedentario' ? 'caminata' : '';
  const [days, setDays] = useState<number[]>(SPREAD[plan.days_per_week] ?? SPREAD[3]!);
  const [activity, setActivity] = useState<string>(profile?.activities[0] ?? usual);
  const [minutes, setMinutes] = useState(activity === 'caminata' ? 30 : 60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: Event) {
    e.preventDefault();
    if (busy || !activity || days.length === 0) return;
    setBusy(true);
    setError('');
    try {
      // Se guarda el perfil entero: sin la versión del servidor se podría borrar lo cambiado en otro aparato.
      const fresh = await fetchFreshTrainingProfile();
      if (!fresh) throw new Error('sin_perfil');
      if (hasSessions(fresh)) {
        await onSaved(fresh);
        return;
      }
      const { updated_at: _u, ...rest } = fresh;
      const chosen = activity as Activity;
      const saved = await saveTrainingProfile({
        ...rest,
        activities: [...new Set([...rest.activities, chosen])],
        week: defaultTrainingProfile().week.map((d, i) =>
          days.includes(i) ? { activity: chosen, minutes, coach: false } : d,
        ),
        onboarding_state: 'done',
      });
      // Con otro número de días, el plan recortaría o esperaría de más.
      if (days.length !== plan.days_per_week) await save('plan', { ...plan, days_per_week: days.length });
      await onSaved(saved);
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form class="plan-setup" onSubmit={submit} aria-label="Elige tus días">
      <h3>¿Qué días vas a entrenar?</h3>
      <p class="muted">Así verás tu rutina de cada día, y el recordatorio de entreno sabrá cuándo avisarte.</p>
      <div class="chips">
        {SHORT.map((label, i) => (
          <label key={label} class={days.includes(i) ? 'chip on' : 'chip'}>
            <input
              type="checkbox"
              class="sr"
              aria-label={weekdays[i]}
              checked={days.includes(i)}
              onChange={() => setDays(days.includes(i) ? days.filter((d) => d !== i) : [...days, i])}
            />
            {label}
          </label>
        ))}
      </div>
      <div class="grid2">
        <div>
          <label for="plan-activity">¿Qué vas a hacer?</label>
          <select
            id="plan-activity"
            required
            value={activity}
            onChange={(e) => setActivity((e.target as HTMLSelectElement).value)}
          >
            <option value="">Elige</option>
            {ACTIVITIES.map((a) => (
              <option key={a} value={a}>
                {labels[a]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label for="plan-minutes">Minutos</label>
          <select
            id="plan-minutes"
            value={String(minutes)}
            onChange={(e) => setMinutes(Number((e.target as HTMLSelectElement).value))}
          >
            {MINUTES.map((m) => (
              <option key={m} value={String(m)}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </div>
      <button type="submit" class="btn primary full" disabled={busy || !online || !activity || days.length === 0}>
        Guardar mis días
      </button>
      <p class="muted field-hint" role="status">
        {!online
          ? 'Necesitas conexión para guardar tus días.'
          : error || 'Vale para todas las semanas. Para combinar actividades, cambia tu semana en Perfil.'}
      </p>
    </form>
  );
}
