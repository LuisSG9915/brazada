import { howTo } from '../../shared/exercise-howto';

/** Pasos para hacer el ejercicio; no muestra nada si no hay instrucciones. Con `collapsible` empiezan cerrados. */
export function HowToSteps({ id, name, collapsible = false }: { id: string; name: string; collapsible?: boolean }) {
  const steps = howTo(id);
  if (!steps) return null;
  const list = (
    <ol class="sugg-howto" aria-label={`Cómo hacer ${name}`}>
      {steps.map((s, i) => (
        <li key={i}>{s}</li>
      ))}
    </ol>
  );
  return collapsible ? (
    <details class="more" key={id}>
      <summary>Cómo se hace</summary>
      {list}
    </details>
  ) : (
    list
  );
}
