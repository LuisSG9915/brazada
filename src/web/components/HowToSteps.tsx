import { howTo } from '../../shared/exercise-howto';

/** Pasos para hacer el ejercicio; no muestra nada si no hay instrucciones. */
export function HowToSteps({ id, name }: { id: string; name: string }) {
  const steps = howTo(id);
  if (!steps) return null;
  return <ol class="sugg-howto" aria-label={`Cómo hacer ${name}`}>{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>;
}
