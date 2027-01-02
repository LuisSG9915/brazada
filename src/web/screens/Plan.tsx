import { useEffect, useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { todayLocal } from '../today';
import { addDays, formatShortDateEs } from '../../shared/dates';
import { FOCUS_LABEL, activePlan, planEnd, planWeek, planWeekStart, programOf, type PlanRow } from '../../shared/plan';
import { cachedTrainingProfile, fetchTrainingProfile, saveTrainingProfile } from '../training-profile';
import {
  COMBINE_LABEL,
  COMBINE_OPTIONS,
  canCombine,
  weekdayIndex,
  withCombine,
  type Combine,
  type TrainingProfile,
} from '../../shared/training-profile';
import { COMBINE_MIN_MINUTES } from '../../shared/combined-session';
import { PlanDays, hasSessions } from '../components/PlanDays';
import { ActiveProgram, ProgramPicker } from '../components/ProgramCard';
import { refreshLocalReminders } from '../local-reminders';
import { DATA_PULLED_EVENT } from '../sync-status';
import { IconBack } from '../components/Icons';
import { dowLabel } from '../components/WeekBars';

const ACTIVITY_LABEL: Record<string, string> = {
  natacion: 'Natación',
  gimnasio: 'Gimnasio',
  casa: 'Casa',
  caminata: 'Caminata',
  carrera: 'Carrera',
  bici: 'Bici',
  futbol: 'Fútbol',
};
const GOAL_LABEL: Record<string, string> = {
  perder: 'Perder peso',
  mantener: 'Mantener',
  recomposicion: 'Recomposición',
  ganar: 'Ganar músculo',
  rendimiento: 'Rendimiento',
};

const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/**
 * Planes multi-semana: crear un plan (nombre, objetivo, inicio, semanas, días/semana),
 * ver la semana actual con las sesiones del perfil de entrenamiento, el avance con los
 * entrenos registrados y archivar. Funciona sin red (Dexie + outbox).
 */
export function Plan({
  onStart = (href: string) => {
    location.assign(href);
  },
}: {
  onStart?: (href: string) => void;
}) {
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [profile, setProfile] = useState<TrainingProfile | null>(() => cachedTrainingProfile());
  /** Ya se preguntó al servidor: antes de eso no se sabe si falta elegir la semana. */
  const [profileReady, setProfileReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [startDate, setStartDate] = useState(todayLocal());
  const [weeks, setWeeks] = useState('4');
  const [daysPerWeek, setDaysPerWeek] = useState('3');

  async function reload() {
    void refreshLocalReminders();
    const rows = (await localDb.table('plan').toArray()) as PlanRow[];
    setPlans(rows.filter((p) => !p.deleted_at));
  }

  useEffect(() => {
    void reload().catch(() => undefined);
    void fetchTrainingProfile()
      .then((p) => {
        if (p) setProfile(p);
      })
      .catch(() => undefined)
      .finally(() => setProfileReady(true));
    // En un teléfono nuevo el plan llega después de pintar.
    const pulled = () => void reload().catch(() => undefined);
    window.addEventListener(DATA_PULLED_EVENT, pulled);
    return () => window.removeEventListener(DATA_PULLED_EVENT, pulled);
  }, []);

  const date = todayLocal();
  const plan = activePlan(plans, date);
  const program = programOf(plan);

  // Entrenos de la semana en curso para el avance (se recalcula al volver a la pantalla).
  const [weekDone, setWeekDone] = useState<{ local_date: string; activity: string | null }[]>([]);
  useEffect(() => {
    const from = plan && planWeekStart(plan, date);
    if (!from) return;
    void localDb
      .table('workout')
      .where('local_date')
      .between(from, addDays(from, 6), true, true)
      .toArray()
      .then((rows) =>
        setWeekDone(
          rows
            .filter((w) => !w.deleted_at)
            .map((w) => ({ local_date: String(w.local_date), activity: (w.activity as string | null) ?? null })),
        ),
      )
      .catch(() => undefined);
  }, [plan?.id, plan?.start_date, date, plans]);

  const view = plan && !program ? planWeek(profile, plan, date, weekDone) : null;

  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const [combineMsg, setCombineMsg] = useState('');
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    addEventListener('online', update);
    addEventListener('offline', update);
    return () => {
      removeEventListener('online', update);
      removeEventListener('offline', update);
    };
  }, []);
  const combinable = view?.days.some(
    (d) => !d.done && d.session && canCombine(d.session) && d.session.minutes >= COMBINE_MIN_MINUTES,
  );

  /** La combinación vive en la semana del perfil: vale para ese día de todas las semanas. */
  async function changeCombine(day: string, combine: Combine | undefined) {
    if (!profile || busy) return;
    const i = weekdayIndex(day);
    const { updated_at: _u, ...rest } = profile;
    setBusy(true);
    setCombineMsg('');
    try {
      setProfile(
        await saveTrainingProfile({
          ...rest,
          week: profile.week.map((d, j) => (j === i ? withCombine({ ...d, combine }) : d)),
        }),
      );
      setCombineMsg(`Guardado: se aplica cada ${WEEKDAYS[i]}.`);
    } catch {
      setCombineMsg('No se pudo guardar. Revisa tu conexión e intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function createPlan(e: Event) {
    e.preventDefault();
    const n = name.trim();
    const w = Number(weeks);
    const d = Number(daysPerWeek);
    if (
      busy ||
      !n ||
      n.length > 120 ||
      !startDate ||
      !Number.isInteger(w) ||
      w < 1 ||
      w > 12 ||
      !Number.isInteger(d) ||
      d < 1 ||
      d > 7
    )
      return;
    setBusy(true);
    try {
      await save('plan', {
        id: newId(),
        name: n,
        goal: goal || null,
        start_date: startDate,
        weeks: w,
        days_per_week: d,
        status: 'activo',
      });
      void syncNow().catch(() => undefined);
      setName('');
      setGoal('');
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function archive(p: PlanRow) {
    if (busy) return;
    setBusy(true);
    try {
      await save('plan', { ...p, status: 'archivado' });
      void syncNow().catch(() => undefined);
      await reload();
    } finally {
      setBusy(false);
    }
  }

  const backHref = '/';
  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href={backHref}
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            navigateBack(backHref);
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Plan de entrenamiento</h1>
        </div>
      </header>

      {plan && program && (
        <ActiveProgram
          key={plan.id}
          plan={plan}
          program={program}
          busy={busy}
          onArchive={() => void archive(plan)}
          onStart={onStart}
        />
      )}
      {plan && view && (
        <section class="card plan-active" aria-label={`Plan activo: ${plan.name}`}>
          <div class="section-head">
            <h2>{plan.name}</h2>
            <span class="count-pill">
              Semana {view.week ?? '–'} de {plan.weeks}
            </span>
          </div>
          <p class="muted">
            {plan.goal ? `${GOAL_LABEL[plan.goal] ?? plan.goal} · ` : ''}
            del {formatShortDateEs(plan.start_date)} al {formatShortDateEs(planEnd(plan))} · {plan.days_per_week}{' '}
            {plan.days_per_week === 1 ? 'día' : 'días'} por semana
          </p>
          {view.focus && <p class="plan-focus">{FOCUS_LABEL[view.focus]}</p>}
          {view.plannedCount > 0 && (
            <p>
              Avance: <strong class="num">{view.doneCount}</strong> de <strong class="num">{view.plannedCount}</strong>{' '}
              sesiones de esta semana
            </p>
          )}
          {profileReady && !hasSessions(profile) && (
            <PlanDays
              key={plan.id}
              plan={plan}
              profile={profile}
              online={online}
              weekdays={WEEKDAYS}
              labels={ACTIVITY_LABEL}
              onSaved={async (p) => {
                setProfile(p);
                void syncNow().catch(() => undefined);
                await reload();
              }}
            />
          )}
          <ul class="plan-days">
            {view.days.map((d) => (
              <li key={d.date} class={d.done ? 'plan-day done' : 'plan-day'}>
                <span class="plan-day-when">
                  <strong>{dowLabel(d.date)}</strong> {formatShortDateEs(d.date)}
                </span>
                {!d.session ? (
                  <span class="muted">{d.done ? 'Entreno registrado ✓' : 'Libre'}</span>
                ) : d.session.activity !== 'descanso' ? (
                  <span class="plan-day-what">
                    {ACTIVITY_LABEL[d.session.activity] ?? d.session.activity}
                    {d.session.combine ? ` + ${COMBINE_LABEL[d.session.combine].toLowerCase()}` : ''} ·{' '}
                    <span class="num">{d.session.minutes}</span> min
                    {d.done ? (
                      ' ✓'
                    ) : (
                      <>
                        {' '}
                        ·{' '}
                        <a class="link" href={`/entreno/sugerido?date=${d.date}&desde=plan`}>
                          Ver rutina →
                        </a>
                      </>
                    )}
                    {!d.done && canCombine(d.session) && d.session.minutes >= COMBINE_MIN_MINUTES && (
                      <select
                        class="plan-combine"
                        aria-label={`Combinar con: ${WEEKDAYS[weekdayIndex(d.date)]}`}
                        value={d.session.combine ?? ''}
                        disabled={busy || !online}
                        onChange={(e) =>
                          void changeCombine(
                            d.date,
                            ((e.target as HTMLSelectElement).value || undefined) as Combine | undefined,
                          )
                        }
                      >
                        <option value="">Solo pesas</option>
                        {COMBINE_OPTIONS.map((c) => (
                          <option key={c} value={c}>
                            Pesas + {COMBINE_LABEL[c].toLowerCase()}
                          </option>
                        ))}
                      </select>
                    )}
                  </span>
                ) : (
                  <span class="muted">Descanso</span>
                )}
              </li>
            ))}
          </ul>
          {combinable && (
            <p class="muted field-hint" role="status">
              {!online
                ? 'Necesitas conexión para cambiar la combinación.'
                : combineMsg || 'La combinación aplica a ese día de todas las semanas.'}
            </p>
          )}
          <button type="button" class="btn full" disabled={busy} onClick={() => void archive(plan)}>
            Archivar plan
          </button>
        </section>
      )}

      {!program && <ProgramPicker hasPlan={plan != null} onStarted={() => void reload()} />}

      <section class="card" aria-label="Crear plan">
        <h2>{plan ? 'Crear otro plan' : 'Crear un plan'}</h2>
        <form onSubmit={createPlan}>
          <label for="plan-name">Nombre</label>
          <input
            id="plan-name"
            type="text"
            maxLength={120}
            required
            value={name}
            placeholder="Ej. Primavera en forma"
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
          />
          <label for="plan-goal">Objetivo (opcional)</label>
          <select id="plan-goal" value={goal} onChange={(e) => setGoal((e.target as HTMLSelectElement).value)}>
            <option value="">Sin objetivo</option>
            {Object.entries(GOAL_LABEL).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
          <div class="grid2">
            <div>
              <label for="plan-start">Inicio</label>
              <input
                id="plan-start"
                type="date"
                required
                value={startDate}
                onInput={(e) => setStartDate((e.target as HTMLInputElement).value)}
              />
            </div>
            <div>
              <label for="plan-weeks">Semanas (1–12)</label>
              <input
                id="plan-weeks"
                type="number"
                inputMode="numeric"
                min={1}
                max={12}
                required
                value={weeks}
                onInput={(e) => setWeeks((e.target as HTMLInputElement).value)}
              />
            </div>
          </div>
          <label for="plan-days">Días por semana (1–7)</label>
          <input
            id="plan-days"
            type="number"
            inputMode="numeric"
            min={1}
            max={7}
            required
            value={daysPerWeek}
            onInput={(e) => setDaysPerWeek((e.target as HTMLInputElement).value)}
          />
          <button type="submit" class="btn primary full" disabled={busy}>
            Crear plan
          </button>
        </form>
        <p class="muted">
          Las sesiones salen de tu perfil de entrenamiento, hasta los días por semana que elijas; el avance cuenta los
          entrenos que registras. La semana del plan ajusta la rutina sugerida: base y descarga bajan la exigencia.
        </p>
      </section>
    </main>
  );
}
