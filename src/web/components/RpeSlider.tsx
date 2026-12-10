const RPE_TEXT = ['', 'Muy fácil', 'Fácil', 'Suave', 'Cómodo', 'Moderado', 'Algo duro', 'Duro', 'Muy duro', 'Casi al máximo', 'Máximo'];

export function RpeSlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div class="rpe">
      <label for="rpe">Esfuerzo (RPE)</label>
      <input id="rpe" type="range" min="1" max="10" step="1" value={value}
        onInput={(e) => onChange(Number((e.target as HTMLInputElement).value))} aria-valuetext={`${value}: ${RPE_TEXT[value]}`} />
      <p><span class="num rpe-value">{value}</span> {RPE_TEXT[value]}</p>
    </div>
  );
}
