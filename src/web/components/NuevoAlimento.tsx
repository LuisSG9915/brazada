import { aiBlockedMessage } from '../ai-blocked';
import { useRef, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { kcalMismatch } from '../../shared/label-check';
import { cacheFoods, type FoodLite } from './FoodSearch';
import { Camara } from './Camara';
import type { BarcodeLookup, FoodDraft, LabelRead, PortionSource } from '../../shared/foods-api';

const FIELDS: [key: string, label: string, required: boolean][] = [
  ['kcal', 'Calorías', true],
  ['protein_g', 'Proteína (g)', true],
  ['carbs_g', 'Carbohidratos (g)', true],
  ['fat_g', 'Grasa (g)', true],
  ['fiber_g', 'Fibra (g)', false],
  ['sodium_mg', 'Sodio (mg)', false],
];

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Valores de etiqueta por porción → por 100 g. */
export function toPer100(values: Record<string, number>, portionG: number): Record<string, number> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, round1((v * 100) / portionG)]));
}

type Props = {
  initialName?: string;
  initialDraft?: FoodDraft;
  onSubmitValues?: (values: Record<string, unknown>) => Promise<FoodLite>;
  onCreated: (f: FoodLite) => void;
  onCancel: () => void;
};

const str = (n: number | undefined) => (n == null ? '' : String(n));

function aiError(err: unknown): string {
  const blocked = aiBlockedMessage(err);
  if (blocked) return blocked;
  const code = (err as { body?: { error?: string } }).body?.error;
  if (code === 'cuota_ia') return 'Llegaste al límite de IA de hoy.';
  if (code === 'no_entendido') return 'No pudimos leer la etiqueta. Captura los valores a mano.';
  return 'Esto necesita conexión. Inténtalo cuando tengas señal.';
}

function draftVals(d: FoodDraft): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k] of FIELDS) {
    const v = d[k as keyof FoodDraft];
    if (typeof v === 'number') out[k] = String(v);
  }
  return out;
}

export function NuevoAlimento({ initialName = '', initialDraft, onSubmitValues, onCreated, onCancel }: Props) {
  const [name, setName] = useState(initialDraft?.name_es ?? initialName);
  const [brand, setBrand] = useState(initialDraft?.brand ?? '');
  const [barcode, setBarcode] = useState(initialDraft?.barcode ?? '');
  const [portionG, setPortionG] = useState(str(initialDraft?.default_portion_g));
  const [portionLabel, setPortionLabel] = useState(initialDraft?.portion_label ?? '');
  const [portionSource, setPortionSource] = useState<PortionSource | null>(initialDraft?.portion_source ?? null);
  const [labelKey, setLabelKey] = useState<string | null>(null);
  const [camera, setCamera] = useState<'scan' | 'photo' | null>(null);
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  const [fromLabel, setFromLabel] = useState(false);
  const [basis, setBasis] = useState<'100' | 'porcion'>('100');
  const [vals, setVals] = useState<Record<string, string>>(initialDraft ? draftVals(initialDraft) : {});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Valores que ya se avisó que no cuadran: con los mismos, guardar otra vez los acepta. */
  const checked = useRef('');

  function applyDraft(d: FoodDraft) {
    setFromLabel(false);
    setLabelKey(null);
    if (d.name_es) setName(d.name_es);
    if (d.brand) setBrand(d.brand);
    if (d.barcode) setBarcode(d.barcode);
    setVals(draftVals(d));
    setBasis('100');
    if (d.default_portion_g != null) setPortionG(String(d.default_portion_g));
    if (d.portion_label) setPortionLabel(d.portion_label);
    setPortionSource(d.default_portion_g != null ? (d.portion_source ?? null) : null);
  }

  async function onScanned(code: string) {
    setFromLabel(false);
    setLabelKey(null);
    setCamera(null);
    setError('');
    setNotice('');
    setWorking(true);
    try {
      const r = await apiJson<BarcodeLookup<FoodLite>>(`/api/foods/barcode/${encodeURIComponent(code)}`);
      if (r.status === 'found') {
        await cacheFoods([r.food]);
        onCreated(r.food);
        return;
      }
      setBarcode(code);
      if (r.status === 'draft') {
        applyDraft({ ...r.draft, barcode: r.draft.barcode ?? code });
        setNotice('Revisa los valores antes de guardar');
      } else if (r.status === 'in_review')
        setNotice('Este producto está en revisión. Puedes capturar el tuyo mientras.');
    } catch {
      setBarcode(code);
      setError('Escanear necesita conexión la primera vez');
    } finally {
      setWorking(false);
    }
  }

  async function onLabelPhoto(image: string) {
    setCamera(null);
    setError('');
    setNotice('');
    setWorking(true);
    try {
      const r = await apiJson<LabelRead>('/api/foods/label', { method: 'POST', body: JSON.stringify({ image }) });
      applyDraft(r.draft);
      setLabelKey(r.label_photo_key);
      setFromLabel(true);
      setNotice('Revisa los valores antes de guardar');
    } catch (err) {
      setError(aiError(err));
    } finally {
      setWorking(false);
    }
  }

  async function estimate() {
    setError('');
    setWorking(true);
    try {
      const r = await apiJson<{ grams: number }>('/api/foods/portion-estimate', {
        method: 'POST',
        body: JSON.stringify({
          name_es: name.trim(),
          ...(brand.trim() ? { brand: brand.trim() } : {}),
          portion_label: portionLabel.trim(),
        }),
      });
      setPortionG(String(r.grams));
      setPortionSource('ia');
    } catch (err) {
      setError(aiError(err));
    } finally {
      setWorking(false);
    }
  }

  async function submit(e: Event) {
    e.preventDefault();
    setError('');
    if (FIELDS.some(([k, , req]) => req && (vals[k] ?? '').trim() === '')) {
      setError('Escribe al menos calorías, proteína, carbohidratos y grasa.');
      return;
    }
    const portion = Number(portionG) || null;
    if (basis === 'porcion' && !portion) {
      setError('Para capturar por porción escribe cuántos gramos tiene.');
      return;
    }
    const raw = Object.fromEntries(
      FIELDS.filter(([k]) => (vals[k] ?? '').trim() !== '').map(([k]) => [k, Number(vals[k])]),
    );
    const per100 = basis === 'porcion' ? toPer100(raw, portion!) : raw;
    const nutrients = per100 as { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
    const expected = kcalMismatch(nutrients);
    const check = JSON.stringify(nutrients);
    if (expected != null && checked.current !== check) {
      checked.current = check;
      setError(
        `Las calorías no cuadran con los macros: por 100 g darían unas ${expected} kcal y escribiste ${Math.round(nutrients.kcal)}. Revisa la etiqueta; si así lo dice, toca Guardar otra vez.`,
      );
      return;
    }
    setBusy(true);
    try {
      const body = {
        name_es: name.trim(),
        ...per100,
        default_portion_g: portion,
        portion_label: portionLabel.trim() || null,
        ...(brand.trim() ? { brand: brand.trim() } : {}),
        ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
        ...(portion && portionSource ? { portion_source: portionSource } : {}),
        ...(fromLabel ? { source: 'ai', ...(labelKey ? { label_photo_key: labelKey } : {}) } : {}),
      };
      const food = onSubmitValues
        ? await onSubmitValues(body)
        : await apiJson<FoodLite>('/api/foods', { method: 'POST', body: JSON.stringify(body) });
      await cacheFoods([food]);
      onCreated(food);
    } catch (err) {
      const status = (err as { status?: number }).status;
      setError(
        status === 400
          ? 'Revisa los valores: las calorías van de 0 a 900 por 100 g y proteína + carbohidratos + grasa no pueden pasar de 100 g.'
          : 'Crear alimentos necesita conexión. Inténtalo cuando tengas señal.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (camera === 'scan') return <Camara mode="scan" onCode={onScanned} onClose={() => setCamera(null)} />;
  if (camera === 'photo')
    return <Camara mode="photo" maxDim={1600} onPhoto={onLabelPhoto} onClose={() => setCamera(null)} />;

  return (
    <form class="new-food" onSubmit={submit}>
      <h2>Nuevo alimento</h2>
      <p class="muted">
        Copia los datos de la etiqueta.{' '}
        {barcode.trim() ? 'Se compartirá cuando se revise. Mientras, solo tú lo verás.' : 'Solo tú lo verás.'}
      </p>
      <div class="grid2">
        <button type="button" class="btn full" disabled={working} onClick={() => setCamera('scan')}>
          Escanear código
        </button>
        <button type="button" class="btn full" disabled={working} onClick={() => setCamera('photo')}>
          Foto de la etiqueta
        </button>
      </div>
      {notice && (
        <p class="muted" role="status">
          {notice}
        </p>
      )}
      <label for="nf-name">Nombre</label>
      <input
        id="nf-name"
        value={name}
        maxLength={80}
        required
        onInput={(e) => setName((e.target as HTMLInputElement).value)}
      />
      <div class="grid2">
        <div>
          <label for="nf-brand">Marca</label>
          <input
            id="nf-brand"
            value={brand}
            maxLength={80}
            onInput={(e) => setBrand((e.target as HTMLInputElement).value)}
          />
        </div>
        <div>
          <label for="nf-barcode">Código de barras</label>
          <input
            id="nf-barcode"
            value={barcode}
            inputMode="numeric"
            onInput={(e) => setBarcode((e.target as HTMLInputElement).value)}
          />
        </div>
      </div>
      <div class="grid2">
        <div>
          <label for="nf-pg">Porción (g)</label>
          <input
            id="nf-pg"
            type="number"
            inputMode="decimal"
            value={portionG}
            onInput={(e) => {
              setPortionG((e.target as HTMLInputElement).value);
              setPortionSource('usuario');
            }}
          />
          {portionSource === 'ia' && <span class="muted">≈ {portionG} g (aproximado)</span>}
        </div>
        <div>
          <label for="nf-pl">Nombre de la porción</label>
          <input
            id="nf-pl"
            value={portionLabel}
            placeholder="1 rebanada"
            onInput={(e) => setPortionLabel((e.target as HTMLInputElement).value)}
          />
        </div>
      </div>
      <button type="button" class="btn" disabled={working || !name.trim() || !portionLabel.trim()} onClick={estimate}>
        Calcular aproximado
      </button>
      <fieldset>
        <legend>Los valores son</legend>
        <div class="choices">
          <label>
            <input type="radio" name="nf-basis" checked={basis === '100'} onChange={() => setBasis('100')} />
            Por 100 g
          </label>
          <label>
            <input type="radio" name="nf-basis" checked={basis === 'porcion'} onChange={() => setBasis('porcion')} />
            Por porción
          </label>
        </div>
      </fieldset>
      <div class="grid2">
        {FIELDS.map(([k, label]) => (
          <div>
            <label for={`nf-${k}`}>{label}</label>
            <input
              id={`nf-${k}`}
              type="number"
              inputMode="decimal"
              step="any"
              value={vals[k] ?? ''}
              onInput={(e) => setVals({ ...vals, [k]: (e.target as HTMLInputElement).value })}
            />
          </div>
        ))}
      </div>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <div class="grid2">
        <button class="btn primary full" disabled={busy}>
          Guardar alimento
        </button>
        <button type="button" class="btn full" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
