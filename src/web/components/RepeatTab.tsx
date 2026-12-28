import type { Template } from '../meal-model';
import { isGentleMode } from '../gentle-mode';
import type { RecipeLite } from './ItemEditor';

/** Pestaña Repetir: "igual que ayer", combinaciones frecuentes y recetas guardadas. */
export function RepeatTab({
  showSameAsYesterday,
  onSameAsYesterday,
  templates,
  onUseTemplate,
  recipes,
  onAddRecipe,
  onDeleteRecipe,
}: {
  showSameAsYesterday: boolean;
  onSameAsYesterday: () => void;
  templates: Template[];
  onUseTemplate: (t: Template) => void;
  recipes: RecipeLite[];
  onAddRecipe: (r: RecipeLite) => void;
  onDeleteRecipe: (r: RecipeLite) => void;
}) {
  return (
    <div key="repetir" class="card tab-panel">
      {showSameAsYesterday && (
        <p>
          <button type="button" class="btn primary full" onClick={onSameAsYesterday}>
            Igual que ayer
          </button>
        </p>
      )}
      {templates.length === 0 && (
        <p class="muted">Aquí aparecerán las combinaciones que más repites en este horario.</p>
      )}
      {templates.length > 0 && (
        <ul class="hits">
          {templates.map((t) => (
            <li key={t.label}>
              <button type="button" class="hit" onClick={() => onUseTemplate(t)}>
                {t.label} <span class="muted">({t.times} veces)</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div class="section-head">
        <h2>Mis recetas</h2>
      </div>
      {recipes.length === 0 && <p class="muted">Guarda una comida como receta para repetirla en un toque.</p>}
      {recipes.length > 0 && (
        <ul class="hits">
          {recipes.map((r) => (
            <li key={r.id} class="recipe-row">
              <button type="button" class="hit" onClick={() => onAddRecipe(r)}>
                {r.name}
                {r.is_combo ? ' · combo' : ''}{' '}
                <span class="muted num">
                  ({Math.round(r.yield_g)} g
                  {isGentleMode() ? '' : ` · ${Math.round((r.per100.kcal * r.yield_g) / 100)} kcal`})
                </span>
              </button>
              <button
                type="button"
                class="link alert"
                aria-label={`Eliminar receta ${r.name}`}
                onClick={() => onDeleteRecipe(r)}
              >
                Eliminar
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
