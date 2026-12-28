import { NUTRIENT_KEYS, clampGrams, nutrientsFor, sumNutrients, type Nutrients } from '../../shared/nutrition';
import { fold } from '../../shared/food-query';
import { FoodSearch, type FoodLite } from './FoodSearch';
import { portionCountLabel } from '../../shared/barcode';
import { parsePortions, type FoodPortion, type PortionSource } from '../../shared/foods-api';
import { useState } from 'preact/hooks';
import { isGentleMode } from '../gentle-mode';
import { AllergenNote, useAllergies } from './AllergenNote';
import { isWide, kcalLabel, mealError, toRange, type GramSource, type RangeItem } from '../../shared/kcal-range';

export type EditItem = {
  key: string;
  mealItemId?: string;
  name_es: string;
  food_id: string | null;
  recipe_id?: string | null;
  grams: number;
  base_grams: number;
  ai_grams: number | null;
  ai_confidence: number | null;
  cal_factor?: number | null;
  /** De dónde salieron los gramos; `base_source` es el origen al cargar y no cambia al editar. */
  grams_source?: GramSource | null;
  base_source?: GramSource | null;
  per100: Partial<Nutrients> | null;
  flag?: string;
  portion_g?: number | null;
  portion_label?: string | null;
  portion_source?: PortionSource | null;
  /** Medidas caseras adicionales (cucharada, taza...) además de la porción por defecto. */
  portions?: FoodPortion[];
  /** Alimento del catálogo que da las kcal, si no es el que la persona eligió. */
  food_name?: string | null;
  /** La persona eligió el alimento o tocó los gramos: una aclaración no los cambia sin motivo. */
  food_picked?: boolean;
  grams_touched?: boolean;
  /** Lo que la IA propuso primero; no cambia al editar ni al aclarar. */
  ai_name?: string | null;
  ai_food_id?: string | null;
};

export type RecipeLite = {
  id: string;
  name: string;
  yield_g: number;
  per100: Nutrients;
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
    key: crypto.randomUUID(),
    name_es: f.name_es,
    food_id: f.id,
    recipe_id: null,
    grams,
    base_grams: grams,
    ai_grams: null,
    ai_confidence: null,
    grams_source: 'persona',
    base_source: 'persona',
    per100: f,
    food_picked: true,
    grams_touched: true,
    portion_g: f.default_portion_g,
    portion_label: f.portion_label,
    portion_source: f.portion_source ?? null,
    portions: parsePortions(f.portions),
  };
}

export function fromRecipe(r: RecipeLite, grams = r.yield_g): EditItem {
  const g = clampGrams(grams).grams;
  return {
    key: crypto.randomUUID(),
    name_es: r.name,
    food_id: null,
    recipe_id: r.id,
    grams: g,
    base_grams: g,
    ai_grams: null,
    ai_confidence: null,
    grams_source: 'persona',
    base_source: 'persona',
    per100: r.per100,
    food_picked: true,
    grams_touched: true,
  };
}

const isEstimate = (s?: GramSource | null) => s === 'foto' || s === 'texto';
/** Alimento que Menos/Más pueden mover: estimado al cargar y sin fijar por la persona. */
const adjustable = (i: EditItem) => isEstimate(i.base_source) && i.grams_source !== 'persona';
const ADJUST = [
  { label: 'Menos', f: 0.75 },
  { label: 'Más', f: 1.25 },
] as const;

const rangeItem = (i: EditItem, n: Nutrients): RangeItem => ({
  kcal: n.kcal,
  grams: i.grams,
  ai_grams: i.ai_grams,
  ai_confidence: i.ai_confidence,
  cal_factor: i.cal_factor,
  grams_source: i.grams_source,
});

type Props = { items: EditItem[]; onChange: (items: EditItem[]) => void; disabled?: boolean };

export function ItemEditor({ items, onChange, disabled }: Props) {
  const allergies = useAllergies();
  const [picking, setPicking] = useState<string | null>(null);
  // Texto en edición por ítem: permite vaciar y reescribir; se limita a 1–2000 al salir del campo.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const dropDraft = (key: string) => setDrafts(({ [key]: _, ...rest }) => rest);
  const update = (key: string, patch: Partial<EditItem>) =>
    onChange(items.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const total = totalOf(items);
  // Gramos fijados por la persona: el rango de ese alimento se cierra.
  const setGrams = (key: string, grams: number) => update(key, { grams, grams_source: 'persona', grams_touched: true });
  const withNutrients = items.flatMap((i) => {
    const n = itemNutrients(i);
    return n ? [{ i, n }] : [];
  });
  const gentle = isGentleMode();
  const range = toRange(total.kcal, mealError(withNutrients.map(({ i, n }) => rangeItem(i, n))));
  const adjustables = items.filter(adjustable);
  // El botón activo se deduce de los alimentos, no de un estado aparte.
  const active = adjustables.some((i) => i.grams_source === 'ajuste' && i.grams < i.base_grams)
    ? 'Menos'
    : adjustables.some((i) => i.grams_source === 'ajuste' && i.grams > i.base_grams)
      ? 'Más'
      : null;
  const adjust = (label: string, f: number) => {
    const keys = new Set(adjustables.map((i) => i.key));
    setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !keys.has(k))));
    // Tocar el activo restaura; si no, siempre se parte de base_grams.
    onChange(
      items.map((i) =>
        !keys.has(i.key)
          ? i
          : label === active
            ? { ...i, grams: i.base_grams, grams_source: i.base_source, grams_touched: false }
            : {
                ...i,
                grams: clampGrams(Math.round(i.base_grams * f)).grams,
                grams_source: 'ajuste',
                grams_touched: true,
              },
      ),
    );
  };

  return (
    <section class="card items-card" aria-label="Ingredientes">
      <fieldset class="items-fields" disabled={disabled}>
        <ul class="items">
          {items.map((i) => (
            <li key={i.key} class={i.flag === 'sin_coincidencia' ? 'item item-enter unmatched' : 'item item-enter'}>
              <div class="item-name">{i.name_es}</div>
              {i.flag === 'por_confirmar' && i.food_name && (
                <p class="alert">
                  No estamos seguros de que sea «{i.food_name}».{' '}
                  <button
                    type="button"
                    class="link"
                    onClick={() => update(i.key, { flag: undefined, food_picked: true })}
                  >
                    Sí es
                  </button>
                </p>
              )}
              {i.flag !== 'por_confirmar' && i.food_name && fold(i.food_name) !== fold(i.name_es) && (
                <p class="muted">Calculado con: {i.food_name}</p>
              )}
              {i.flag === 'sin_coincidencia' && (
                <p class="alert">No está en el catálogo. Elige el alimento más parecido.</p>
              )}
              <AllergenNote name={i.name_es} also={i.food_name} allergies={allergies} />
              {i.flag === 'gramos_fuera_de_rango' && (
                <p class="alert">Revisa los gramos: la estimación salió del rango normal.</p>
              )}
              <div class="item-row">
                <label class="sr" for={`g-${i.key}`}>
                  Gramos de {i.name_es}
                </label>
                <input
                  id={`g-${i.key}`}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="2000"
                  value={drafts[i.key] ?? String(i.grams)}
                  onInput={(e) => {
                    const raw = (e.target as HTMLInputElement).value;
                    setDrafts((d) => ({ ...d, [i.key]: raw }));
                    const n = Number(raw);
                    if (raw !== '' && n > 0) setGrams(i.key, clampGrams(n).grams);
                  }}
                  onBlur={() => {
                    const raw = drafts[i.key];
                    if (raw !== undefined) setGrams(i.key, clampGrams(Number(raw) || 1).grams);
                    dropDraft(i.key);
                  }}
                />
                <span class="muted">g</span>
                {i.portion_label && i.portion_g
                  ? [0.5, 1, 2, 3].map((n) => (
                      <button
                        type="button"
                        class="chip"
                        onClick={() => {
                          dropDraft(i.key);
                          setGrams(i.key, clampGrams(Math.round(i.portion_g! * n)).grams);
                        }}
                      >
                        {portionCountLabel(i.portion_label!, n)}
                      </button>
                    ))
                  : [0.5, 1, 1.5].map((f) => (
                      <button
                        type="button"
                        class="chip"
                        aria-label={`×${f} ${i.name_es}`}
                        onClick={() => {
                          dropDraft(i.key);
                          setGrams(i.key, clampGrams(Math.round(i.base_grams * f)).grams);
                        }}
                      >
                        ×{f}
                      </button>
                    ))}
                {(i.portions ?? [])
                  .filter((p) => p.label !== i.portion_label)
                  .map((p) => (
                    <button
                      type="button"
                      class="chip"
                      aria-label={`${p.label} de ${i.name_es}`}
                      onClick={() => {
                        dropDraft(i.key);
                        setGrams(i.key, clampGrams(Math.round(p.grams)).grams);
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                {i.portion_label && i.portion_g ? (
                  <span class="muted">
                    {i.portion_source === 'ia' ? '≈ ' : ''}
                    {i.portion_g} g c/u
                  </span>
                ) : null}
              </div>
              <div class="item-row">
                <span class="num muted">
                  {itemNutrients(i)
                    ? `${gentle ? '' : `${kcalLabel(toRange(itemNutrients(i)!.kcal, mealError([rangeItem(i, itemNutrients(i)!)])))} · `}${itemNutrients(i)!.protein_g} g prot.`
                    : 'Sin datos'}
                </span>
                <button type="button" class="link" onClick={() => setPicking(i.key)}>
                  {i.flag === 'sin_coincidencia' ? 'Elegir alimento' : 'Cambiar alimento'}
                </button>
                <button
                  type="button"
                  class="link alert"
                  aria-label={`Quitar ${i.name_es}`}
                  onClick={() => onChange(items.filter((x) => x.key !== i.key))}
                >
                  Quitar
                </button>
              </div>
              {picking === i.key && (
                <FoodSearch
                  initial={i.name_es}
                  onPick={(f) => {
                    // Las porciones son del alimento nuevo; los gramos ya escritos no cambian.
                    update(i.key, {
                      name_es: f.name_es,
                      food_id: f.id,
                      recipe_id: null,
                      per100: f,
                      flag: undefined,
                      food_name: undefined,
                      food_picked: true,
                      portion_g: f.default_portion_g,
                      portion_label: f.portion_label,
                      portion_source: f.portion_source ?? null,
                      portions: parsePortions(f.portions),
                    });
                    setPicking(null);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
        {adjustables.length > 0 && (
          <div class="chips" role="group" aria-labelledby="cuanto-fue">
            <span id="cuanto-fue" class="muted chips-label">
              ¿Cuánto fue?
            </span>
            {ADJUST.map((a) => (
              <button
                type="button"
                class={active === a.label ? 'chip on' : 'chip'}
                aria-pressed={active === a.label}
                onClick={() => adjust(a.label, a.f)}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
        <p class="total">
          {!gentle && (
            <>
              <span class="num">{kcalLabel(range)}</span> ·{' '}
            </>
          )}
          <span class="num">{total.protein_g} g</span> de proteína
        </p>
        {!gentle && isWide(range) && (
          <p class="muted">Es un rango porque la porción es estimada. Ajusta los gramos y se cierra.</p>
        )}
      </fieldset>
    </section>
  );
}
