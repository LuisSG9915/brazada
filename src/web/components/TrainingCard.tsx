type Props = {
  workouts: readonly { duration_min: number }[];
  plan: { text: string; rest: boolean; done: boolean } | null;
  /** Título de la sugerencia; null si no hay o si ya la ofrece Siguiente paso. */
  suggestion: string | null;
  href: string;
  onShowWorkouts: () => void;
};

/** Pilar de entreno: lo registrado, el plan del día o la sugerencia. Nunca marca un entreno como hecho. */
export function TrainingCard({ workouts, plan, suggestion, href, onShowWorkouts }: Props) {
  const minutes = Math.round(workouts.reduce((s, w) => s + (Number(w.duration_min) || 0), 0));
  return (
    <section class="card pillar pillar-train" aria-label="Pilar de entreno">
      <h2>Entreno</h2>
      {workouts.length > 0 && (
        <p>
          <strong class="num">{workouts.length}</strong> {workouts.length === 1 ? 'sesión' : 'sesiones'} ·{' '}
          <span class="num">{minutes}</span> min
        </p>
      )}
      {plan &&
        (plan.rest ? (
          <p class="plan-line">{plan.text}</p>
        ) : (
          <a class="plan-line" href={href}>
            {plan.text}
            {plan.done ? ' · ✓ hecho' : ''}
          </a>
        ))}
      {!plan && workouts.length === 0 && (
        <p class={suggestion ? undefined : 'muted'}>{suggestion ?? 'Aún sin registro.'}</p>
      )}
      {workouts.length > 0 ? (
        <button type="button" class="link pillar-more" onClick={onShowWorkouts}>
          Ver lo registrado
        </button>
      ) : (
        (!plan || plan.rest) && (
          <a class="link pillar-more" href={href}>
            Ver sugerencia
          </a>
        )
      )}
    </section>
  );
}
