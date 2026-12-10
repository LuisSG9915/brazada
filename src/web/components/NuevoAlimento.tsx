import { useState } from 'preact/hooks';
import { apiJson } from '../api';
import { cacheFoods, type FoodLite } from './FoodSearch';

const FIELDS: [key: string, label: string, required: boolean][] = [
  ['kcal', 'Calorías', true], ['protein_g', 'Proteína (g)', true], ['carbs_g', 'Carbohidratos (g)', true],
  ['fat_g', 'Grasa (g)', true], ['fiber_g', 'Fibra (g)', false], ['sodium_mg', 'Sodio (mg)', false],
];

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Valores de etiqueta por porción → por 100 g. */
export function toPer100(values: Record<string, number>, portionG: number): Record<string, number> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, round1((v * 100) / portionG)]));
}

type Props = { initialName?: string; onCreated: (f: FoodLite) => void; onCancel: () => void };

export function NuevoAlimento({ initialName = '', onCreated, onCancel }: Props) {
  const [name, setName] = useState(initialName);
  const [portionG, setPortionG] = useState('');
  const [portionLabel, setPortionLabel] = useState('');
  const [basis, setBasis] = useState<'100' | 'porcion'>('100');
  const [vals, setVals] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: Event) {
    e.preventDefault(); setError('');
    if (FIELDS.some(([k, , req]) => req && (vals[k] ?? '').trim() === '')) {
      setError('Escribe al menos calorías, proteína, carbohidratos y grasa.'); return;
    }
    const portion = Number(portionG) || null;
    if (basis === 'porcion' && !portion) { setError('Para capturar por porción escribe cuántos gramos tiene.'); return; }
    const raw = Object.fromEntries(FIELDS.filter(([k]) => (vals[k] ?? '').trim() !== '').map(([k]) => [k, Number(vals[k])]));
    const per100 = basis === 'porcion' ? toPer100(raw, portion!) : raw;
    setBusy(true);
    try {
      const food = await apiJson<FoodLite>('/api/foods', {
        method: 'POST',
        body: JSON.stringify({ name_es: name.trim(), ...per100, default_portion_g: portion, portion_label: portionLabel.trim() || null }),
      });
      await cacheFoods([food]);
      onCreated(food);
    } catch (err) {
      const status = (err as { status?: number }).status;
      setError(status === 400
        ? 'Revisa los valores: las calorías van de 0 a 900 por 100 g y proteína + carbohidratos + grasa no pueden pasar de 100 g.'
        : 'Crear alimentos necesita conexión. Inténtalo cuando tengas señal.');
    } finally { setBusy(false); }
  }

  return (
    <form class="new-food" onSubmit={submit}>
      <h2>Nuevo alimento</h2>
      <p class="muted">Copia los datos de la etiqueta. Solo tú lo verás.</p>
      <label for="nf-name">Nombre</label>
      <input id="nf-name" value={name} maxLength={80} required onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      <div class="grid2">
        <div><label for="nf-pg">Porción (g)</label>
          <input id="nf-pg" type="number" inputMode="decimal" value={portionG} onInput={(e) => setPortionG((e.target as HTMLInputElement).value)} /></div>
        <div><label for="nf-pl">Nombre de la porción</label>
          <input id="nf-pl" value={portionLabel} placeholder="1 rebanada" onInput={(e) => setPortionLabel((e.target as HTMLInputElement).value)} /></div>
      </div>
      <fieldset>
        <legend>Los valores son</legend>
        <div class="choices">
          <label><input type="radio" name="nf-basis" checked={basis === '100'} onChange={() => setBasis('100')} />Por 100 g</label>
          <label><input type="radio" name="nf-basis" checked={basis === 'porcion'} onChange={() => setBasis('porcion')} />Por porción</label>
        </div>
      </fieldset>
      <div class="grid2">
        {FIELDS.map(([k, label]) => (
          <div><label for={`nf-${k}`}>{label}</label>
            <input id={`nf-${k}`} type="number" inputMode="decimal" step="any" value={vals[k] ?? ''}
              onInput={(e) => setVals({ ...vals, [k]: (e.target as HTMLInputElement).value })} /></div>
        ))}
      </div>
      {error && <p class="error" role="alert">{error}</p>}
      <p class="item-row">
        <button class="btn primary" disabled={busy}>Guardar alimento</button>
        <button type="button" class="btn" onClick={onCancel}>Cancelar</button>
      </p>
    </form>
  );
}
