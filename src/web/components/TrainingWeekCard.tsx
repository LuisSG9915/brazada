import { useEffect, useState } from 'preact/hooks';
import { formatHours } from '../../shared/sleep';
import type { MuscleSets, WeekDay, WeekDistance, WeekStreak, WeekSummary } from '../../shared/training-week';
import { loadTrainingWeek, loadWeekSummary } from '../db/training-week';
import { isGentleMode } from '../gentle-mode';
import { SYNC_STATUS_EVENT, getSyncStatus } from '../sync-status';
import { distanceLabel } from '../units';
import { todayLocal } from '../today';
import { dowLabel } from './WeekBars';

const DISTANCE: Record<WeekDistance, string> = { nado: 'Nado', carrera: 'Carrera', caminata: 'Caminata', bici: 'Bici' };

/** «2 de 4 días con entreno» o, con una meta semanal, «2 de 4 entrenos». */
export const weekGoalText = (s: Pick<WeekStreak, 'done' | 'target' | 'by'>): string =>
  `${s.done} de ${s.target} ${s.by === 'dias' ? 'días con entreno' : 'entrenos'}`;
export const weeksText = (n: number): string => (n === 1 ? 'semana cumplida' : 'semanas cumplidas');

const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/** Minutos de entreno de lunes a domingo. Descanso deja una raya; los días que faltan, nada. */
function DayBars({ days, today }: { days: WeekDay[]; today: string }) {
  const W = 280,
    H = 64,
    gap = 10,
    bw = (W - gap * 6) / 7;
  // Con una hora como mínimo de escala, diez minutos no llenan la gráfica.
  const max = Math.max(60, ...days.map((d) => d.minutes));
  const label = days.flatMap((d, i) => {
    if (d.date > today) return [];
    const what = d.minutes
      ? String(d.minutes)
      : d.sessions
        ? `${d.sessions} ${d.sessions === 1 ? 'sesión' : 'sesiones'} sin duración`
        : d.date === today
          ? 'aún sin entreno'
          : 'descanso';
    return [`${DAY_NAMES[i]} ${what}`];
  });
  return (
    <figure class="week-bars">
      <svg viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label={`Minutos por día: ${label.join(', ')}`}>
        {days.map((d, i) => {
          const x = i * (bw + gap);
          const state = d.sessions ? 'si' : d.date > today ? 'futuro' : d.date === today ? 'pendiente' : 'descanso';
          const h = state === 'si' ? Math.max(8, (d.minutes / max) * H) : state === 'descanso' ? 3 : 0;
          return (
            <g key={d.date} data-day={state}>
              <rect x={x} y={H - h} width={bw} height={h} rx={h < 8 ? 1.5 : 5} class={`day-bar ${state}`} />
              <text
                x={x + bw / 2}
                y={H + 14}
                text-anchor="middle"
                class={d.date === today ? 'day-name now' : 'day-name'}
              >
                {dowLabel(d.date)}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Series de la semana por músculo, todas en la misma escala. La raya marca lo habitual. */
function MuscleBars({ muscles, gentle }: { muscles: MuscleSets[]; gentle: boolean }) {
  const shown = muscles.filter((m) => m.sets > 0 || !gentle);
  const max = Math.max(1, ...shown.flatMap((m) => [m.sets, gentle ? 0 : m.usual]));
  const x = (v: number) => (v / max) * 100;
  return (
    <ul class="muscle-list">
      {shown.map((m) => (
        <li key={m.id}>
          <span>{m.name}</span>
          <span class="num">{m.sets}</span>
          {!gentle && m.usual > 0 && <span class="muted"> · habitual {m.usual}</span>}
          <svg class="muscle-bar" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true">
            <rect class="muscle-track" y="3" width="100" height="8" />
            <rect class="muscle-fill" y="3" width={x(m.sets)} height="8" />
            {!gentle && m.usual > 0 && (
              <rect class="muscle-usual" x={Math.min(98.5, x(m.usual))} width="1.5" height="14" />
            )}
          </svg>
        </li>
      ))}
    </ul>
  );
}

/** Entreno de la semana en Progreso, de lunes a hoy. `version` cambia cuando llegan datos nuevos. */
export function TrainingWeekCard({ version }: { version?: unknown }) {
  const [state, setState] = useState<{ streak: WeekStreak | null; sum: WeekSummary } | null>(null);
  const [synced, setSynced] = useState(getSyncStatus().lastOkAt);
  useEffect(() => {
    // La primera descarga puede terminar después de pintar.
    const on = () => setSynced(getSyncStatus().lastOkAt);
    window.addEventListener(SYNC_STATUS_EVENT, on);
    return () => window.removeEventListener(SYNC_STATUS_EVENT, on);
  }, []);
  useEffect(() => {
    let off = false;
    void (async () => {
      const today = todayLocal();
      const { streak, workouts } = await loadTrainingWeek(today);
      const sum = await loadWeekSummary(workouts, today);
      if (off) return;
      setState({ streak, sum });
      if (!sum.missing) return;
      const full = await loadWeekSummary(workouts, today, true);
      if (!off) setState({ streak, sum: full });
    })().catch(() => undefined);
    return () => {
      off = true;
    };
  }, [version, synced]);

  const gentle = isGentleMode();
  const { streak, sum } = state ?? {};
  const usual = gentle ? null : sum?.usual;
  const lifted = sum?.muscles.some((m) => m.sets > 0);
  return (
    <section class="card" aria-label="Esta semana">
      <h2>Esta semana</h2>
      {!gentle && streak && (
        <p>
          {streak.done >= streak.target ? (
            <strong class="week-state">Semana cumplida</strong>
          ) : (
            <strong class="week-state num">{weekGoalText(streak)}</strong>
          )}
          {streak.weeks > 0 && (
            <span class="muted">
              {' '}
              · Racha: <span class="num">{streak.weeks}</span> {weeksText(streak.weeks)}
            </span>
          )}
        </p>
      )}
      {sum &&
        (sum.now.sessions === 0 ? (
          <p>Aún no hay entrenos esta semana.</p>
        ) : (
          <>
            <DayBars days={sum.days} today={todayLocal()} />
            <dl class="week-totals">
              {[
                ['Sesiones', String(sum.now.sessions)],
                ['Tiempo', formatHours(sum.now.minutes / 60)],
                ...sum.distances.map(([k, m]) => [DISTANCE[k], distanceLabel(m, k === 'nado')]),
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd class="num">{v}</dd>
                </div>
              ))}
            </dl>
          </>
        ))}
      {usual && (
        <p class="muted">
          Lo habitual: <span class="num">{usual.sessions}</span> {usual.sessions === 1 ? 'sesión' : 'sesiones'} y{' '}
          <span class="num">{usual.minutes}</span> min por semana
        </p>
      )}
      {sum && sum.now.sessions > 0 && lifted && (
        <>
          <h3 class="sublabel">Series por músculo</h3>
          <MuscleBars muscles={sum.muscles} gentle={gentle} />
          <p class="muted">Cada serie cuenta en su músculo principal.</p>
        </>
      )}
      {sum && !lifted && sum.bare > 0 && <p class="muted">Tus pesas de esta semana no tienen series registradas.</p>}
      {sum?.now.sessions === 0 && (
        <a class="link" href="/entreno/sugerido">
          Ver qué toca hoy
        </a>
      )}
    </section>
  );
}
