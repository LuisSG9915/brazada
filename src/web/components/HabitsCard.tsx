import { useEffect, useState } from 'preact/hooks';
import { HABITS_EVENT, habitViews, loadHabits, type HabitView } from '../db/habits';
import { DATA_PULLED_EVENT } from '../sync-status';
import { HabitControl, habitGoal } from './HabitControl';

/** Hábitos del día en Hoy. Sin hábitos no se pinta. No lleva rachas: un día sin marcar no se señala. */
export function HabitsCard({ date, steps }: { date: string; steps?: number | null }) {
  const [views, setViews] = useState<HabitView[]>([]);
  useEffect(() => {
    let off = false;
    const read = () =>
      void loadHabits()
        .then((hs) => habitViews(hs, [date], { [date]: steps }))
        .then((v) => {
          if (!off) setViews(v);
        })
        .catch(() => undefined);
    read();
    window.addEventListener(HABITS_EVENT, read);
    window.addEventListener(DATA_PULLED_EVENT, read);
    return () => {
      off = true;
      window.removeEventListener(HABITS_EVENT, read);
      window.removeEventListener(DATA_PULLED_EVENT, read);
    };
  }, [date, steps]);
  if (!views.length) return null;
  return (
    <section class="card" aria-label="Tus hábitos">
      <div class="section-head">
        <h2>Tus hábitos</h2>
        <a class="link" href={`/habitos?desde=hoy&date=${date}`}>
          Ver semana
        </a>
      </div>
      <ul class="habit-today">
        {views.map(({ habit, days: [day] }) => (
          <li key={`${habit.id}:${date}`} class="habit-head">
            <div class="habit-title">
              <strong>{habit.name}</strong>
              <span class="muted">{habitGoal(habit)}</span>
            </div>
            <HabitControl habit={habit} day={day!} />
          </li>
        ))}
      </ul>
    </section>
  );
}
