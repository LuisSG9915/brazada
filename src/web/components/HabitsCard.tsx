import { useEffect, useRef, useState } from 'preact/hooks';
import { habitMet, habitStep, type Habit } from '../../shared/habits';
import { HABITS_EVENT, habitViews, loadHabits, logHabit, type HabitView } from '../db/habits';
import { syncNow } from '../db/sync';

const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('es-MX');

export function habitGoal(h: Habit): string {
  if (h.kind === 'check') return 'Sí o no';
  const unit = h.unit ? ` ${h.unit}` : '';
  if (h.kind === 'max')
    return h.target === 0 ? `Nada${h.unit ? ` (0 ${h.unit})` : ''}` : `Máximo ${fmt(h.target!)}${unit}`;
  return `Al menos ${fmt(h.target!)}${unit}`;
}

function HabitRow({
  view: {
    habit: h,
    days: [day],
  },
  date,
}: {
  view: HabitView;
  date: string;
}) {
  const { auto } = day!;
  // Toques seguidos: se suma sobre lo último tocado, no sobre lo que ya terminó de guardarse.
  const [draft, setDraft] = useState<{ v: number | null } | null>(null);
  const latest = useRef(day!.value);
  const value = draft ? draft.v : day!.value;
  if (!draft) latest.current = value;
  const met = habitMet(h, value);
  const set = (v: number | null) => {
    latest.current = v;
    setDraft({ v });
    void logHabit(h, date, v)
      .then(() => {
        void syncNow().catch(() => undefined);
      })
      .catch(() => setDraft(null));
  };
  if (h.kind === 'check') {
    return (
      <li>
        <label>
          <input
            type="checkbox"
            checked={met === true}
            onChange={(e) => set((e.target as HTMLInputElement).checked ? 1 : null)}
          />
          <span class={met ? 'done' : ''}>{h.name}</span>
        </label>
      </li>
    );
  }
  const step = habitStep(h.target);
  return (
    <li class="habit-row">
      <div>
        <strong>{h.name}</strong>
        <p class="muted">
          {met && h.kind === 'min' ? '✓ ' : ''}
          {habitGoal(h)}
          {auto ? ` · llevas ${fmt(value!)}` : ''}
        </p>
      </div>
      {!auto && (
        <div class="habit-count">
          <button
            type="button"
            class="btn"
            aria-label={`Restar ${step} a ${h.name}`}
            disabled={!value}
            onClick={() => set(Math.max(0, (latest.current ?? 0) - step))}
          >
            −
          </button>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            aria-label={`${h.name}${h.unit ? `, ${h.unit}` : ''}`}
            placeholder="—"
            value={value ?? ''}
            onChange={(e) => {
              const t = (e.target as HTMLInputElement).value.trim(),
                v = Number(t);
              if (t === '') set(null);
              else if (Number.isFinite(v) && v >= 0) set(v);
            }}
          />
          <button
            type="button"
            class="btn"
            aria-label={`Sumar ${step} a ${h.name}`}
            onClick={() => set((latest.current ?? 0) + step)}
          >
            +
          </button>
        </div>
      )}
      {h.kind === 'max' && value == null && (
        <button type="button" class="link" onClick={() => set(0)}>
          Nada hoy
        </button>
      )}
    </li>
  );
}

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
    return () => {
      off = true;
      window.removeEventListener(HABITS_EVENT, read);
    };
  }, [date, steps]);
  if (!views.length) return null;
  return (
    <section class="card week-goals" aria-label="Tus hábitos">
      <h2>Tus hábitos</h2>
      <ul class="week-goals-list">
        {views.map((v) => (
          <HabitRow key={`${v.habit.id}:${date}`} view={v} date={date} />
        ))}
      </ul>
      <a class="link" href="/habitos">
        Ver y cambiar hábitos
      </a>
    </section>
  );
}
