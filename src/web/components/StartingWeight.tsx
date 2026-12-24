import { startingWeight } from '../starting-weight-text';

/** Línea con el peso inicial estimado; nada si el ejercicio no lo lleva. */
export function StartingWeight({ ex }: { ex: Parameters<typeof startingWeight>[0] }) {
  const est = startingWeight(ex);
  return est && <p class="muted sugg-progression">{est.text}</p>;
}
