import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { navigateBack, useBackHandler } from '../back';
import { IconBack } from '../components/Icons';
import { NuevoAlimento } from '../components/NuevoAlimento';
import type { FoodLite } from '../components/FoodSearch';
import type { FoodDraft } from '../../shared/foods-api';

type ReviewItem = FoodLite & { source: string; created_by_email: string; label_photo_url: string | null };

const SOURCES: Record<string, string> = { off: 'Open Food Facts', ai: 'Foto de etiqueta', user: 'Captura manual' };

function toDraft(i: ReviewItem): FoodDraft {
  const d: Record<string, unknown> = {
    name_es: i.name_es,
    brand: i.brand,
    barcode: i.barcode,
    kcal: i.kcal,
    protein_g: i.protein_g,
    carbs_g: i.carbs_g,
    fat_g: i.fat_g,
    fiber_g: i.fiber_g,
    sodium_mg: i.sodium_mg,
    default_portion_g: i.default_portion_g,
    portion_label: i.portion_label,
    portion_source: i.portion_source,
  };
  return Object.fromEntries(Object.entries(d).filter(([, v]) => v != null)) as FoodDraft;
}

export function RevisarAlimentos() {
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useBackHandler(editing !== null, () => setEditing(null));

  useEffect(() => {
    apiJson<ReviewItem[]>('/api/foods/review')
      .then(setItems)
      .catch((err) => {
        if ((err as { status?: number }).status === 403) setForbidden(true);
        else setError('No se pudo cargar la lista. Revisa tu conexión.');
      });
  }, []);

  const remove = (id: string) => setItems((cur) => (cur ?? []).filter((x) => x.id !== id));

  async function act(id: string, action: 'aprobar' | 'ocultar') {
    setBusyId(id);
    setError('');
    try {
      await apiJson(`/api/foods/review/${id}`, { method: 'POST', body: JSON.stringify({ action }) });
      remove(id);
    } catch {
      setError('No se pudo guardar el cambio. Inténtalo de nuevo.');
    } finally {
      setBusyId(null);
    }
  }

  const sending = (id: string) => async (values: Record<string, unknown>) => {
    const food = await apiJson<FoodLite>(`/api/foods/review/${id}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'aprobar', values }),
    });
    return food;
  };

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/perfil"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack('/perfil');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Revisar alimentos</h1>
        </div>
      </header>
      {forbidden && <p class="muted">Solo los revisores pueden ver esta sección.</p>}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      {items && items.length === 0 && <p class="muted">No hay alimentos por revisar.</p>}
      {items?.map((i) => (
        <article class="card" key={i.id}>
          {editing === i.id ? (
            <NuevoAlimento
              initialDraft={toDraft(i)}
              onSubmitValues={sending(i.id)}
              onCreated={() => {
                setEditing(null);
                remove(i.id);
              }}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <>
              <h2>{i.name_es}</h2>
              {i.brand && <p class="muted">{i.brand}</p>}
              {i.barcode && <p class="muted">Código {i.barcode}</p>}
              <p>
                {i.kcal} kcal · {i.protein_g} g proteína · {i.carbs_g} g carbohidratos · {i.fat_g} g grasa (por 100 g)
              </p>
              {i.default_portion_g != null && (
                <p class="muted">
                  Porción: {i.portion_label ?? ''} {i.default_portion_g} g
                </p>
              )}
              <p class="muted">Origen: {SOURCES[i.source] ?? i.source}</p>
              <p class="muted">Subido por {i.created_by_email}</p>
              {i.label_photo_url && (
                <img src={i.label_photo_url} alt={`Etiqueta de ${i.name_es}`} class="review-label-photo" />
              )}
              <div class="grid2">
                <button
                  type="button"
                  class="btn primary"
                  disabled={busyId === i.id}
                  onClick={() => act(i.id, 'aprobar')}
                >
                  Aprobar
                </button>
                <button type="button" class="btn" disabled={busyId === i.id} onClick={() => setEditing(i.id)}>
                  Corregir
                </button>
              </div>
              <button type="button" class="link alert" disabled={busyId === i.id} onClick={() => act(i.id, 'ocultar')}>
                Ocultar
              </button>
            </>
          )}
        </article>
      ))}
    </main>
  );
}
