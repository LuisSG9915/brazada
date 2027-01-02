import { useEffect, useState } from 'preact/hooks';
import { formatShortDateEs } from '../../shared/dates';
import { HABIT_PRESETS, lastDays, type Habit } from '../../shared/habits';
import { navigateBack, parentRouteFor } from '../back';
import { useActionToast } from '../components/ActionToast';
import { ConsentCard } from '../components/ConsentCard';
import { HabitControl, habitGoal } from '../components/HabitControl';
import { AddHabitSheet, EditHabitSheet, PresetChips } from '../components/HabitSheets';
import { IconBack } from '../components/Icons';
import { dowLabel } from '../components/WeekBars';
import { isMinorProfile, needsConsent } from '../consent-gate';
import {
  HABITS_EVENT,
  addHabit,
  habitViews,
  loadHabits,
  refreshSteps,
  setHabitStatus,
  type HabitInput,
  type HabitView,
} from '../db/habits';
import { syncNow } from '../db/sync';
import { DATA_PULLED_EVENT } from '../sync-status';
import { todayLocal } from '../today';

const MARK = { true: 'met', false: 'noted', null: 'none' } as const;
const SAID = { true: 'cumplido', false: 'anotado', null: 'sin registro' } as const;
const push = () => void syncNow().catch(() => undefined);

/** Hábitos propios: la semana, anotar cualquiera de sus días, agregar y editar. */
export function Habitos() {
  const today = todayLocal();
  const dates = lastDays(today, 7);
  const [date, setDate] = useState(() => {
    const asked = new URLSearchParams(location.search).get('date');
    return asked && dates.includes(asked) ? asked : today;
  });
  const [views, setViews] = useState<HabitView[] | null>(null);
  const [archived, setArchived] = useState<Habit[]>([]);
  const [blocked, setBlocked] = useState<'' | 'menor' | 'permiso'>('');
  const [sheet, setSheet] = useState<'' | 'add' | Habit>('');
  const [added, setAdded] = useState('');
  const [error, setError] = useState('');
  const [archivedError, setArchivedError] = useState('');
  const toast = useActionToast();

  useEffect(() => {
    let off = false;
    const week = lastDays(today, 7);
    const read = async () => {
      const [act, arch] = await Promise.all([loadHabits(), loadHabits('archivado')]);
      const v = await habitViews(act, week);
      if (!off) {
        setViews(v);
        setArchived(arch);
      }
      return act;
    };
    const again = () => void read().catch(() => undefined);
    window.addEventListener(HABITS_EVENT, again);
    window.addEventListener(DATA_PULLED_EVENT, again);
    void read()
      .then((act) => (act.some((h) => h.source === 'steps') ? refreshSteps(week[0]!, today) : undefined))
      .catch(() => {
        if (!off) setViews([]);
      });
    void Promise.all([isMinorProfile(), needsConsent()]).then(([m, c]) => {
      if (!off) setBlocked(m ? 'menor' : c ? 'permiso' : '');
    });
    return () => {
      off = true;
      window.removeEventListener(HABITS_EVENT, again);
      window.removeEventListener(DATA_PULLED_EVENT, again);
    };
  }, [today]);

  // El recién agregado suele quedar abajo: se lleva a la vista.
  useEffect(() => {
    if (added) document.getElementById(`habit-${added}`)?.scrollIntoView?.({ block: 'center' });
  }, [added, views]);

  const add = async (input: HabitInput) => {
    const id = await addHabit(input);
    setSheet('');
    setAdded(id);
    setError('');
    toast.show(`Agregado: ${input.name.trim()}`);
    push();
    if (input.source === 'steps') void refreshSteps(dates[0]!, today);
  };
  const addOrTell = (input: HabitInput) => void add(input).catch((e: unknown) => setError((e as Error).message));
  const shown = dates.includes(date) ? date : today;
  const names = new Set((views ?? []).map((v) => v.habit.name));
  const presets = HABIT_PRESETS.filter((p) => !names.has(p.name));
  const open = !blocked && views;

  return (
    <main class="screen-enter">
      <header class="subbar">
        <button
          type="button"
          class="back-btn"
          onClick={() => navigateBack(parentRouteFor('/habitos', location.search))}
          aria-label="Volver"
        >
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>Hábitos</h1>
        </div>
        {open && views.length > 0 && (
          <button type="button" class="btn primary" onClick={() => setSheet('add')}>
            + Agregar
          </button>
        )}
      </header>
      {blocked === 'menor' && (
        <p class="banner banner-alert" role="note">
          Tali Fitness es para mayores de 18 años: no guarda datos de salud con la fecha de nacimiento de tu perfil.
        </p>
      )}
      {blocked === 'permiso' && (
        <>
          <p class="banner" role="note">
            Para guardar esto necesitamos tu permiso sobre tus datos de salud. <a href="/consentimiento">Darlo ahora</a>
          </p>
          <ConsentCard />
        </>
      )}
      {open && (
        <>
          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          {views.length === 0 ? (
            <section class="card habit-empty" aria-label="Ideas">
              <h2>Empieza con uno</h2>
              <p class="muted">Toca una idea o crea el tuyo.</p>
              <PresetChips presets={presets} onPick={addOrTell} />
              <button type="button" class="btn primary full" onClick={() => setSheet('add')}>
                Crear el tuyo
              </button>
            </section>
          ) : (
            <>
              <div class="habit-week" role="group" aria-label="Día">
                {dates.map((d) => (
                  <button
                    key={d}
                    type="button"
                    class={d === shown ? 'on' : ''}
                    aria-pressed={d === shown}
                    aria-label={formatShortDateEs(d)}
                    onClick={() => setDate(d)}
                  >
                    <span>{dowLabel(d)}</span>
                    <strong class="num">{Number(d.slice(8))}</strong>
                  </button>
                ))}
              </div>
              {shown !== today && (
                <p class="habit-viewing">
                  Estás viendo el {formatShortDateEs(shown)}
                  <button type="button" class="link" onClick={() => setDate(today)}>
                    Ir a hoy
                  </button>
                </p>
              )}
              <ul class="habit-list">
                {views.map(({ habit: h, days }) => (
                  <li key={h.id} id={`habit-${h.id}`} class="card habit-card">
                    <div class="habit-head">
                      <button
                        type="button"
                        class="habit-title"
                        aria-label={`Editar ${h.name}`}
                        onClick={() => setSheet(h)}
                      >
                        <strong>{h.name}</strong>
                        <span class="muted">{habitGoal(h)}</span>
                      </button>
                      {days
                        .filter((d) => d.date === shown)
                        .map((d) => (
                          <HabitControl key={`${h.id}:${d.date}`} habit={h} day={d} />
                        ))}
                    </div>
                    <ul class="habit-marks" aria-label={`Últimos 7 días de ${h.name}`}>
                      {days.map((d) => (
                        <li
                          key={d.date}
                          class={`${MARK[`${d.met}`]}${d.date === shown ? ' selected' : ''}`}
                          aria-label={`${formatShortDateEs(d.date)}: ${SAID[`${d.met}`]}`}
                        />
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
              <p class="habit-legend muted" aria-hidden="true">
                <span class="met">cumplido</span>
                <span class="noted">anotado</span>
                <span class="none">sin registro</span>
              </p>
            </>
          )}
          {archived.length > 0 && (
            <section class="card" aria-label="Archivados">
              <h2>Archivados</h2>
              {archivedError && (
                <p class="error" role="alert">
                  {archivedError}
                </p>
              )}
              <ul class="week-goals-list">
                {archived.map((h) => (
                  <li key={h.id} class="habit-head">
                    <span class="habit-title">{h.name}</span>
                    <button
                      type="button"
                      class="btn"
                      aria-label={`Reactivar ${h.name}`}
                      onClick={() => {
                        setArchivedError('');
                        void setHabitStatus(h, 'activo')
                          .then(push)
                          .catch((e: unknown) => setArchivedError((e as Error).message));
                      }}
                    >
                      Reactivar
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p class="muted">Tus hábitos no se envían al Coach ni a la inteligencia artificial.</p>
          {sheet === 'add' && <AddHabitSheet presets={presets} onAdd={add} onClose={() => setSheet('')} />}
          {typeof sheet === 'object' && (
            <EditHabitSheet key={sheet.id} habit={sheet} onSaved={push} onClose={() => setSheet('')} />
          )}
        </>
      )}
      {toast.node}
    </main>
  );
}
