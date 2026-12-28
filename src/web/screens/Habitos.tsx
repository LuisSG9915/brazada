import { useEffect, useState } from 'preact/hooks';
import { formatShortDateEs } from '../../shared/dates';
import {
  HABIT_NAME_MAX,
  HABIT_PRESETS,
  HABIT_UNIT_MAX,
  lastDays,
  type Habit,
  type HabitKind,
} from '../../shared/habits';
import { navigateBack } from '../back';
import { ConsentCard } from '../components/ConsentCard';
import { habitGoal } from '../components/HabitsCard';
import { IconBack } from '../components/Icons';
import { isMinorProfile, needsConsent } from '../consent-gate';
import {
  HABITS_EVENT,
  addHabit,
  deleteHabit,
  habitViews,
  loadHabits,
  refreshSteps,
  setHabitStatus,
  setHabitTarget,
  type HabitInput,
  type HabitView,
} from '../db/habits';
import { syncNow } from '../db/sync';
import { todayLocal } from '../today';

const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;
const num = (v: string) => (v.trim() === '' ? null : Number(v));
const DOT = { true: 'met', false: 'missed', null: '' } as const;
const SAID = { true: 'cumplido', false: 'no cumplido', null: 'sin registro' } as const;

function HabitItem({ view: { habit: h, days }, run }: { view: HabitView; run: (f: () => Promise<void>) => void }) {
  const [target, setTarget] = useState(String(h.target ?? ''));
  const [confirm, setConfirm] = useState(false);
  const done = days.filter((d) => d.met).length;
  return (
    <li class="habit-item">
      <h3>{h.name}</h3>
      <p class="muted">
        {habitGoal(h)} · {done} de {days.length} días
      </p>
      <ul class="habit-dots" aria-label="Últimos 7 días">
        {days.map((d) => (
          <li key={d.date} class={DOT[`${d.met}`]} aria-label={`${formatShortDateEs(d.date)}: ${SAID[`${d.met}`]}`}>
            {d.met ? '✓' : d.met === false ? '·' : ''}
          </li>
        ))}
      </ul>
      <details class="more">
        <summary>Cambiar</summary>
        {h.kind !== 'check' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => setHabitTarget(h, num(target)));
            }}
          >
            <label for={`t-${h.id}`}>
              {h.kind === 'max' ? 'Máximo' : 'Mínimo'} por día{h.unit ? ` (${h.unit})` : ''}
            </label>
            <input
              id={`t-${h.id}`}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={target}
              onInput={(e) => setTarget(val(e))}
            />
            <button class="btn full">Guardar cantidad</button>
          </form>
        )}
        <div class="goal-actions">
          <button type="button" class="btn" onClick={() => run(() => setHabitStatus(h, 'archivado'))}>
            Archivar
          </button>
          {confirm ? (
            <button type="button" class="link alert" onClick={() => run(() => deleteHabit(h))}>
              Sí, eliminar con sus registros
            </button>
          ) : (
            <button type="button" class="link alert" onClick={() => setConfirm(true)}>
              Eliminar
            </button>
          )}
        </div>
      </details>
    </li>
  );
}

/** Hábitos propios: elegir, crear y ver los últimos 7 días. */
export function Habitos() {
  const today = todayLocal();
  const [views, setViews] = useState<HabitView[] | null>(null);
  const [archived, setArchived] = useState<Habit[]>([]);
  const [blocked, setBlocked] = useState<'' | 'menor' | 'permiso'>('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<HabitKind>('check');
  const [target, setTarget] = useState('');
  const [unit, setUnit] = useState('');
  const [error, setError] = useState('');
  const [errorAt, setErrorAt] = useState<'lista' | 'crear'>('lista');

  useEffect(() => {
    let off = false;
    const dates = lastDays(today, 7);
    const read = async () => {
      const [act, arch] = await Promise.all([loadHabits(), loadHabits('archivado')]);
      const v = await habitViews(act, dates);
      if (!off) {
        setViews(v);
        setArchived(arch);
      }
      return act;
    };
    const again = () => void read().catch(() => undefined);
    window.addEventListener(HABITS_EVENT, again);
    void read()
      .then((act) => (act.some((h) => h.source === 'steps') ? refreshSteps(dates[0]!, today) : undefined))
      .catch(() => {
        if (!off) setViews([]);
      });
    void Promise.all([isMinorProfile(), needsConsent()]).then(([m, c]) => {
      if (!off) setBlocked(m ? 'menor' : c ? 'permiso' : '');
    });
    return () => {
      off = true;
      window.removeEventListener(HABITS_EVENT, again);
    };
  }, [today]);

  /** `at`: dónde se muestra el error, junto al botón que se tocó. */
  const run = (f: () => Promise<void>, at: 'lista' | 'crear' = 'lista') => {
    setErrorAt(at);
    setError('');
    void f()
      .then(() => {
        void syncNow().catch(() => undefined);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'No se pudo guardar.'));
  };
  const add = (input: HabitInput, at: 'lista' | 'crear' = 'lista') =>
    run(async () => {
      await addHabit(input);
      setName('');
      setTarget('');
      setUnit('');
      if (input.source === 'steps') void refreshSteps(lastDays(today, 7)[0]!, today);
    }, at);
  const names = new Set((views ?? []).map((v) => v.habit.name));
  const presets = HABIT_PRESETS.filter((p) => !names.has(p.name));

  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={() => navigateBack('/descubre')} aria-label="Volver">
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>Hábitos</h1>
        </div>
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
      {!blocked && views && (
        <>
          {error && errorAt === 'lista' && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          {views.length > 0 && (
            <section class="card" aria-label="Últimos 7 días">
              <h2>Últimos 7 días</h2>
              <ul class="week-goals-list">
                {views.map((v) => (
                  <HabitItem key={v.habit.id} view={v} run={run} />
                ))}
              </ul>
              <p class="muted">Márcalos en Hoy. Para corregir otro día, usa las flechas de Hoy.</p>
            </section>
          )}
          {presets.length > 0 && (
            <section class="card" aria-label="Ideas">
              <h2>{views.length ? 'Agregar otro' : 'Empieza con uno'}</h2>
              <ul class="week-goals-list">
                {presets.map((p) => (
                  <li key={p.name} class="habit-row">
                    <div>
                      <strong>{p.name}</strong>
                      <p class="muted">{habitGoal({ ...p, id: '', status: 'activo' })}</p>
                    </div>
                    <button type="button" class="btn" aria-label={`Agregar ${p.name}`} onClick={() => add(p)}>
                      Agregar
                    </button>
                  </li>
                ))}
              </ul>
              <p class="muted">
                Los pasos llegan de tu teléfono o reloj; si no hay, los escribes tú. El sueño sale de tu check-in o tu
                reloj.
              </p>
            </section>
          )}
          <form
            class="card"
            aria-label="Crear hábito"
            onSubmit={(e) => {
              e.preventDefault();
              add({ name, kind, target: num(target), unit, source: 'manual' }, 'crear');
            }}
          >
            <h2>Crear el tuyo</h2>
            <label for="hab-name">Nombre</label>
            <input
              id="hab-name"
              maxLength={HABIT_NAME_MAX}
              value={name}
              placeholder="Leer, meditar, tiempo en redes…"
              onInput={(e) => setName(val(e))}
            />
            <label for="hab-kind">Cómo se mide</label>
            <select id="hab-kind" value={kind} onChange={(e) => setKind(val(e) as HabitKind)}>
              <option value="check">Sí o no</option>
              <option value="min">Al menos una cantidad al día</option>
              <option value="max">Como máximo una cantidad al día</option>
            </select>
            {kind !== 'check' && (
              <div class="grid2">
                <div>
                  <label for="hab-target">Cantidad</label>
                  <input
                    id="hab-target"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={target}
                    onInput={(e) => setTarget(val(e))}
                  />
                </div>
                <div>
                  <label for="hab-unit">Unidad</label>
                  <input
                    id="hab-unit"
                    maxLength={HABIT_UNIT_MAX}
                    value={unit}
                    placeholder="min, vasos…"
                    onInput={(e) => setUnit(val(e))}
                  />
                </div>
              </div>
            )}
            {error && errorAt === 'crear' && (
              <p class="error" role="alert">
                {error}
              </p>
            )}
            <button class="btn primary full">Crear hábito</button>
          </form>
          {archived.length > 0 && (
            <section class="card" aria-label="Archivados">
              <h2>Archivados</h2>
              <ul class="week-goals-list">
                {archived.map((h) => (
                  <li key={h.id} class="habit-row">
                    <span>{h.name}</span>
                    <button
                      type="button"
                      class="btn"
                      aria-label={`Reactivar ${h.name}`}
                      onClick={() => run(() => setHabitStatus(h, 'activo'))}
                    >
                      Reactivar
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p class="muted">Tus hábitos no se envían al Coach ni a la inteligencia artificial.</p>
        </>
      )}
    </main>
  );
}
