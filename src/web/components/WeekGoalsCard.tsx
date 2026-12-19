import { useEffect, useState } from 'preact/hooks';
import { WEEK_GOALS_EVENT, getGoals, saveGoals, weekKey } from '../week-notes';
import { isGentleMode } from '../gentle-mode';

/** Checklist de las metas que la persona eligió para esta semana. Sin metas, no se pinta. */
export function WeekGoalsCard({ today }: { today: string }) {
  const key = weekKey(today);
  const [goals, setGoals] = useState(() => getGoals(key));
  useEffect(() => {
    const on = () => setGoals(getGoals(key));
    window.addEventListener(WEEK_GOALS_EVENT, on);
    on();
    return () => window.removeEventListener(WEEK_GOALS_EVENT, on);
  }, [key]);
  if (goals.length === 0) return null;
  const done = goals.filter((g) => g.done).length;
  return (
    <section class="card week-goals" aria-label="Tus metas de la semana">
      <h2>Tus metas de la semana</h2>
      <ul class="week-goals-list">
        {goals.map((g) => (
          <li key={g.id}>
            <label>
              <input
                type="checkbox"
                checked={g.done}
                onChange={() => {
                  const next = goals.map((x) => (x.id === g.id ? { ...x, done: !x.done } : x));
                  setGoals(next);
                  saveGoals(key, next);
                }}
              />
              <span class={g.done ? 'done' : ''}>{g.text}</span>
            </label>
          </li>
        ))}
      </ul>
      {!isGentleMode() && <p class="muted">{done} de {goals.length} cumplidas</p>}
    </section>
  );
}
