import { NUTRIENT_KEYS, clampGrams, nutrientsFor, sumNutrients, type Nutrients } from '../../shared/nutrition';
import { FoodSearch, type FoodLite } from './FoodSearch';
import { portionCountLabel } from '../../shared/barcode';
import { parsePortions, type FoodPortion, type PortionSource } from '../../shared/foods-api';
import { useState } from 'preact/hooks';

export type EditItem = {
  key: string; mealItemId?: string; name_es: string; food_id: string | null; recipe_id?: string | null;
  grams: number; base_grams: number; ai_grams: number | null; ai_confidence: number | null; cal_factor?: number | null;
  per100: Partial<Nutrients> | null; flag?: string;
  portion_g?: number | null; portion_label?: string | null; portion_source?: PortionSource | null;
  /** Medidas caseras adicionales (cucharada, taza...) además de la porción por defecto. */
  portions?: FoodPortion[];
};

export type RecipeLite = {
  id: string; name: string; yield_g: number; per100: Nutrients;
  items?: { id?: string; food_id: string; name_es: string; grams: number; per100?: Partial<Nutrients> }[];
  /** Combo: al tocarlo se agregan sus alimentos sueltos, editables. */
  is_combo?: number | null;
};

export function per100From(nutrients: Nutrients | null, grams: number): Partial<Nutrients> | null {
  if (!nutrients || !grams) return null;
  return Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, (nutrients[k] * 100) / grams])) as Partial<Nutrients>;
}

export const itemNutrients = (i: EditItem): Nutrients | null => (i.per100 ? nutrientsFor(i.per100, i.grams) : null);
export const totalOf = (items: EditItem[]) => sumNutrients(items.map(itemNutrients).filter((n): n is Nutrients => !!n));

export function fromFood(f: FoodLite, grams = f.default_portion_g ?? 100): EditItem {
  return {
    key: crypto.randomUUID(), name_es: f.name_es, food_id: f.id, recipe_id: null,
    grams, base_grams: grams, ai_grams: null, ai_confidence: null, per100: f,
    portion_g: f.default_portion_g, portion_label: f.portion_label, portion_source: f.portion_source ?? null, portions: parsePortions(f.portions),
  };
}

export function fromRecipe(r: RecipeLite, grams = r.yield_g): EditItem {
  const g = clampGrams(grams).grams;
  return {
    key: crypto.randomUUID(), name_es: r.name, food_id: null, recipe_id: r.id,
    grams: g, base_grams: g, ai_grams: null, ai_confidence: null, per100: r.per100,
  };
}

type Props = { items: EditItem[]; onChange: (items: EditItem[]) => void };

export function ItemEditor({ items, onChange }: Props) {
  const [picking, setPicking] = useState<string | null>(null);
  // Texto en edición por ítem: permite vaciar y reescribir; se limita a 1–2000 al salir del campo.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const dropDraft = (key: string) => setDrafts(({ [key]: _, ...rest }) => rest);
  const update = (key: string, patch: Partial<EditItem>) => onChange(items.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const total = totalOf(items);

  return (
    <section class="card items-card" aria-label="Ingredientes">
      <ul class="items">
        {items.map((i) => (
          <li key={i.key} class={i.flag === 'sin_coincidencia' ? 'item item-enter unmatched' : 'item item-enter'}>
            <div class="item-name">{i.name_es}</div>
            {i.flag === 'sin_coincidencia' && <p class="alert">No está en el catálogo. Elige el alimento más parecido.</p>}
            {i.flag === 'gramos_fuera_de_rango' && <p class="alert">Revisa los gramos: la estimación salió del rango normal.</p>}
            <div class="item-row">
              <label class="sr" for={`g-${i.key}`}>Gramos de {i.name_es}</label>
              <input id={`g-${i.key}`} type="number" inputMode="numeric" min="1" max="2000" value={drafts[i.key] ?? String(i.grams)}
                onInput={(e) => {
                  const raw = (e.target as HTMLInputElement).value;
                  setDrafts((d) => ({ ...d, [i.key]: raw }));
                  const n = Number(raw);
                  if (raw !== '' && n > 0) update(i.key, { grams: clampGrams(n).grams });
                }}
                onBlur={() => {
                  const raw = drafts[i.key];
                  if (raw !== undefined) update(i.key, { grams: clampGrams(Number(raw) || 1).grams });
                  dropDraft(i.key);
                }} />
              <span class="muted">g</span>
              {i.portion_label && i.portion_g ? (
                [0.5, 1, 2, 3].map((n) => (
                  <button type="button" class="chip"
                    onClick={() => { dropDraft(i.key); update(i.key, { grams: clampGrams(Math.round(i.portion_g! * n)).grams }); }}>
                    {portionCountLabel(i.portion_label!, n)}
                  </button>
                ))
              ) : [0.5, 1, 1.5].map((f) => (
                <button type="button" class="chip" aria-label={`×${f} ${i.name_es}`}
                  onClick={() => { dropDraft(i.key); update(i.key, { grams: clampGrams(Math.round(i.base_grams * f)).grams }); }}>×{f}</button>
              ))}
              {(i.portions ?? []).filter((p) => p.label !== i.portion_label).map((p) => (
                <button type="button" class="chip" aria-label={`${p.label} de ${i.name_es}`}
                  onClick={() => { dropDraft(i.key); update(i.key, { grams: clampGrams(Math.round(p.grams)).grams }); }}>
                  {p.label}
                </button>
              ))}
              {i.portion_label && i.portion_g ? <span class="muted">{i.portion_source === 'ia' ? '≈ ' : ''}{i.portion_g} g c/u</span> : null}
            </div>
            <div class="item-row">
              <span class="num muted">{itemNutrients(i) ? `${Math.round(itemNutrients(i)!.kcal)} kcal · ${itemNutrients(i)!.protein_g} g prot.` : 'Sin datos'}</span>
              <button type="button" class="link" onClick={() => setPicking(i.key)}>
                {i.flag === 'sin_coincidencia' ? 'Elegir alimento' : 'Cambiar alimento'}
              </button>
              <button type="button" class="link alert" aria-label={`Quitar ${i.name_es}`}
                onClick={() => onChange(items.filter((x) => x.key !== i.key))}>Quitar</button>
            </div>
            {picking === i.key && (
              <FoodSearch initial={i.name_es} onPick={(f) => {
                // Las porciones son del alimento nuevo; los gramos ya escritos no cambian.
                update(i.key, {
                  name_es: f.name_es, food_id: f.id, recipe_id: null, per100: f, flag: undefined,
                  portion_g: f.default_portion_g, portion_label: f.portion_label,
                  portion_source: f.portion_source ?? null, portions: parsePortions(f.portions),
                });
                setPicking(null);
              }} />
            )}
          </li>
        ))}
      </ul>
      <p class="total"><span class="num">{Math.round(total.kcal)} kcal</span> · <span class="num">{total.protein_g} g</span> de proteína</p>
    </section>
  );
}
