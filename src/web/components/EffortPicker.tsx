/** Esfuerzo percibido con la "prueba del habla"; se guarda como RPE 1–10. */
export const EFFORTS: { rpe: number; label: string; hint: string }[] = [
  { rpe: 3, label: 'Suave', hint: 'Podías platicar' },
  { rpe: 5, label: 'Moderado', hint: 'Frases cortas' },
  { rpe: 7, label: 'Duro', hint: 'Pocas palabras' },
  { rpe: 9, label: 'Muy duro', hint: 'Casi nada' },
  { rpe: 10, label: 'Máximo', hint: 'No podías hablar' },
];

export function EffortPicker({ value, onChange }: { value: number | null; onChange: (rpe: number) => void }) {
  return (
    <fieldset class="effort">
      <legend>¿Qué tan duro fue?</legend>
      <p class="muted">No hace falta reloj: piensa cuánto podías hablar en la parte principal.</p>
      <div class="effort-options" role="radiogroup">
        {EFFORTS.map((e) => (
          <label key={e.rpe} class={value === e.rpe ? 'on' : ''} data-level={e.rpe}>
            <input
              type="radio"
              name="effort"
              checked={value === e.rpe}
              onChange={() => onChange(e.rpe)}
              aria-label={`${e.label}: ${e.hint}`}
            />
            <strong>{e.label}</strong>
            <span>{e.hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
