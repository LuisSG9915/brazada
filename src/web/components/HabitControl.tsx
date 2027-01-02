import { useEffect, useRef, useState } from 'preact/hooks';
import { habitMet, habitStep, type Habit } from '../../shared/habits';
import { logHabit, type HabitDay } from '../db/habits';
import { syncNow } from '../db/sync';

export const fmtHabit = (n: number) => (Math.round(n * 10) / 10).toLocaleString('es-MX');

export function habitGoal(h: Habit): string {
  if (h.kind === 'check') return 'Sí o no';
  const unit = h.unit ? ` ${h.unit}` : '';
  if (h.kind === 'max')
    return h.target === 0 ? `Nada${h.unit ? ` (0 ${h.unit})` : ''}` : `Máximo ${fmtHabit(h.target!)}${unit}`;
  return `Al menos ${fmtHabit(h.target!)}${unit}`;
}

/** Anotar un hábito en un día; lo comparten Hoy y Hábitos. Con `key` por hábito y día: el borrador no pasa a otro. */
export function HabitControl({ habit: h, day }: { habit: Habit; day: HabitDay }) {
  // Toques seguidos: se suma sobre lo último tocado, no sobre lo que ya terminó de guardarse.
  const [draft, setDraft] = useState<{ v: number | null } | null>(null);
  const [typing, setTyping] = useState(false);
  // Lo tecleado y aún sin confirmar: una relectura (sincronización, pasos) no lo pisa.
  const [text, setText] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (typing) input.current?.focus();
  }, [typing]);
  const pending = useRef(0);
  const latest = useRef(day.value);
  const value = draft ? draft.v : day.value;
  if (!draft) latest.current = value;

  // Lo guardado alcanzó al borrador, o llegó otra cosa sin nada pendiente (sincronización): manda lo guardado.
  useEffect(() => {
    setDraft((d) => (d && (pending.current === 0 || d.v === day.value) ? null : d));
  }, [day.value]);

  const set = (v: number | null) => {
    latest.current = v;
    setDraft({ v });
    pending.current += 1;
    void logHabit(h, day.date, v)
      .then(() => {
        void syncNow().catch(() => undefined);
      })
      .catch(() => setDraft(null))
      .finally(() => {
        pending.current -= 1;
      });
  };

  if (day.auto) {
    return (
      <div class="habit-auto">
        <strong class="num">
          {fmtHabit(value!)} {h.unit}
        </strong>
        <span class="muted">{h.source === 'sleep' ? 'de tu sueño' : 'automático'}</span>
      </div>
    );
  }
  if (h.kind === 'check') {
    return (
      <input
        type="checkbox"
        class="habit-check"
        aria-label={h.name}
        checked={habitMet(h, value) === true}
        onChange={(e) => set((e.target as HTMLInputElement).checked ? 1 : null)}
      />
    );
  }

  const step = habitStep(h.target);
  // Cantidades grandes o que suelen llegar solas: se escriben, no se suman a toques.
  const typed = h.source !== 'manual' || step >= 500;
  const field = (
    <input
      ref={input}
      type="number"
      inputMode="decimal"
      min={0}
      step="any"
      class="habit-value"
      aria-label={`${h.name}${h.unit ? `, ${h.unit}` : ''}`}
      placeholder="—"
      value={text ?? value ?? ''}
      onInput={(e) => setText((e.target as HTMLInputElement).value)}
      onChange={(e) => {
        setText(null);
        const t = (e.target as HTMLInputElement).value.trim(),
          v = Number(t);
        if (t === '') set(null);
        else if (Number.isFinite(v) && v >= 0) set(v);
      }}
    />
  );

  if (typed) {
    return value != null || typing ? (
      <div class="habit-count">{field}</div>
    ) : (
      <button type="button" class="btn" aria-label={`Anotar ${h.name}`} onClick={() => setTyping(true)}>
        Anotar
      </button>
    );
  }

  const add = (
    <button
      type="button"
      class="btn habit-step"
      aria-label={`Sumar ${step} a ${h.name}`}
      onClick={() => set((latest.current ?? 0) + step)}
    >
      +
    </button>
  );
  if (h.kind === 'max' && !value) {
    return (
      <div class="habit-count">
        <button
          type="button"
          class={value === 0 ? 'chip on' : 'chip'}
          aria-label={`Nada de ${h.name}`}
          aria-pressed={value === 0}
          onClick={() => set(latest.current === 0 ? null : 0)}
        >
          Nada
        </button>
        {add}
      </div>
    );
  }
  return (
    <div class="habit-count">
      <button
        type="button"
        class="btn habit-step"
        aria-label={`Restar ${step} a ${h.name}`}
        disabled={!value}
        // Bajar a cero quita el registro: el cero a propósito es «Nada».
        onClick={() => set(Math.max(0, (latest.current ?? 0) - step) || null)}
      >
        −
      </button>
      {field}
      {add}
    </div>
  );
}
