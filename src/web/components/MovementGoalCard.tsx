import type { DailyGoal } from '../../shared/movement-profile';

/** Miles con espacio ("7 200"): `es-MX` usa coma, el copy del producto usa espacio. */
export const fmtThousands = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** Meta de movimiento del día (pasos o minutos activos) o de la semana (entrenos). Sin jerga. */
export function MovementGoalCard({
  goal,
  steps,
  activeMin,
  sessionsWeek,
  by = 'entrenos',
}: {
  goal: DailyGoal;
  steps: number | null;
  activeMin: number;
  sessionsWeek: number;
  /** Qué cuenta `sessionsWeek`: entrenos o días distintos con entreno. */
  by?: 'dias' | 'entrenos';
}) {
  let text: string;
  let done: boolean;
  if (goal.kind === 'sessions_week') {
    text = `${fmtThousands(sessionsWeek)} de ${fmtThousands(goal.sessions)} ${by === 'dias' ? 'días con entreno' : 'entrenos'} esta semana`;
    done = sessionsWeek >= goal.sessions;
  } else if (steps != null) {
    text = `${fmtThousands(steps)} de ${fmtThousands(goal.steps)} pasos`;
    done = steps >= goal.steps;
  } else {
    text = `${fmtThousands(activeMin)} de ${fmtThousands(goal.active_min)} min activos`;
    done = activeMin >= goal.active_min;
  }
  return (
    <p class="card plan-line movement-goal" data-done={done ? '1' : '0'}>
      {text}
      {done ? ' · ✓' : ''}
    </p>
  );
}
