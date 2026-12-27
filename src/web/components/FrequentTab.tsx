import type { FoodLite } from './FoodSearch';
import type { RecipeLite } from './ItemEditor';

/** Pestaña Frecuentes: combos guardados y alimentos más usados, en un toque. */
export function FrequentTab({
  recipes,
  frequent,
  onAddFood,
  onAddRecipe,
}: {
  recipes: RecipeLite[];
  frequent: FoodLite[];
  onAddFood: (f: FoodLite) => void;
  onAddRecipe: (r: RecipeLite) => void;
}) {
  return (
    <div key="frecuentes" class="card tab-panel">
      {recipes.some((r) => r.is_combo) && (
        <div class="chips" aria-label="Combos">
          {recipes
            .filter((r) => r.is_combo)
            .map((r) => (
              <button key={r.id} type="button" class="chip" onClick={() => void onAddRecipe(r)}>
                + {r.name}
              </button>
            ))}
        </div>
      )}
      <div class="chips">
        {frequent.length === 0 && <p class="muted">Tus alimentos más usados aparecerán aquí.</p>}
        {frequent.map((f) => (
          <button key={f.id} type="button" class="chip" onClick={() => onAddFood(f)}>
            {f.name_es}
          </button>
        ))}
      </div>
    </div>
  );
}
