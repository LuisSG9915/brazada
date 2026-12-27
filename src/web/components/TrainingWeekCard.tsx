import { useEffect, useState } from 'preact/hooks';
import { formatHours } from '../../shared/sleep';
import type { WeekDistance, WeekStreak, WeekSummary } from '../../shared/training-week';
import { loadTrainingWeek, loadWeekSummary } from '../db/training-week';
import { isGentleMode } from '../gentle-mode';
import { SYNC_STATUS_EVENT, getSyncStatus } from '../sync-status';
import { distanceLabel } from '../units';
import { todayLocal } from '../today';

const DISTANCE: Record<WeekDistance, string> = { nado: 'Nado', carrera: 'Carrera', caminata: 'Caminata', bici: 'Bici' };

/** «2 de 4 días con entreno» o, con una meta semanal, «2 de 4 entrenos». */
export const weekGoalText = (s: Pick<WeekStreak, 'done' | 'target' | 'by'>): string =>
  `${s.done} de ${s.target} ${s.by === 'dias' ? 'días con entreno' : 'entrenos'}`;
export const weeksText = (n: number): string => (n === 1 ? 'semana cumplida' : 'semanas cumplidas');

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
      {sum &&
        (sum.now.sessions === 0 ? (
          <p>Aún no hay entrenos esta semana.</p>
        ) : (
          <dl class="week-stats">
            <dt>Sesiones</dt>
            <dd class="num">{sum.now.sessions}</dd>
            <dt>Tiempo</dt>
            <dd class="num">{formatHours(sum.now.minutes / 60)}</dd>
            {sum.distances.flatMap(([k, m]) => [
              <dt key={k}>{DISTANCE[k]}</dt>,
              <dd key={`${k}-m`} class="num">
                {distanceLabel(m, k === 'nado')}
              </dd>,
            ])}
          </dl>
        ))}
      {!gentle && streak && (
        <p>
          {streak.done >= streak.target ? (
            <strong>Semana cumplida</strong>
          ) : (
            <span class="num">{weekGoalText(streak)}</span>
          )}
          {streak.weeks > 0 && (
            <span class="muted">
              {' '}
              · Racha: <span class="num">{streak.weeks}</span> {weeksText(streak.weeks)}
            </span>
          )}
        </p>
      )}
      {usual && (
        <p class="muted">
          Lo habitual: <span class="num">{usual.sessions}</span> {usual.sessions === 1 ? 'sesión' : 'sesiones'} y{' '}
          <span class="num">{usual.minutes}</span> min por semana
        </p>
      )}
      {sum && sum.now.sessions > 0 && lifted && (
        <>
          <h3 class="sublabel">Series por músculo</h3>
          <dl class="week-stats">
            {sum.muscles
              .filter((m) => m.sets > 0 || !gentle)
              .flatMap((m) => [
                <dt key={m.id}>{m.name}</dt>,
                <dd key={`${m.id}-n`} class="num">
                  {m.sets}
                  {!gentle && m.usual > 0 && <span class="muted"> · habitual {m.usual}</span>}
                </dd>,
              ])}
          </dl>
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
