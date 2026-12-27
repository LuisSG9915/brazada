import { METHODS } from '../meal-model';

/** Método de cocción opcional (plegable), compartido por las pestañas Texto y Foto. */
export function CookingMethodPicker({
  id,
  method,
  onMethod,
}: {
  id: string;
  method: (typeof METHODS)[number];
  onMethod: (m: (typeof METHODS)[number]) => void;
}) {
  const methodLabel = method === 'ninguno' ? null : method[0].toUpperCase() + method.slice(1);
  return (
    <details class="more" open={method !== 'ninguno'}>
      <summary>{methodLabel ? `Cómo se cocinó: ${methodLabel}` : 'Cómo se cocinó (opcional)'}</summary>
      <label for={id}>Cómo se cocinó</label>
      <select id={id} value={method} onChange={(e) => onMethod((e.target as HTMLSelectElement).value as typeof method)}>
        {METHODS.map((m) => (
          <option value={m}>{m === 'ninguno' ? 'No sé / varios' : m[0].toUpperCase() + m.slice(1)}</option>
        ))}
      </select>
    </details>
  );
}
