import { useState } from 'preact/hooks';
import { apiJson } from '../api';
import { localDb } from '../db/local';
import { NuevoAlimento } from './NuevoAlimento';

export type FoodLite = {
  id: string; name_es: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number;
  default_portion_g: number | null; portion_label: string | null; [k: string]: unknown;
};

/** Guarda alimentos vistos para poder buscarlos sin conexión. */
export async function cacheFoods(foods: FoodLite[]) {
  if (foods.length) await localDb.foods.bulkPut(foods.map((f) => ({ ...f })));
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

async function searchLocal(q: string): Promise<FoodLite[]> {
  const needle = fold(q);
  return (await localDb.foods.toArray()).filter((f) => fold(String(f.name_es)).includes(needle)).slice(0, 20) as unknown as FoodLite[];
}

export function FoodSearch({ initial = '', onPick }: { initial?: string; onPick: (f: FoodLite) => void }) {
  const [q, setQ] = useState(initial);
  const [hits, setHits] = useState<FoodLite[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [creating, setCreating] = useState(false);

  async function run(e?: Event) {
    e?.preventDefault();
    if (!q.trim()) return;
    try {
      const found = await apiJson<FoodLite[]>(`/api/foods?q=${encodeURIComponent(q)}`);
      await cacheFoods(found);
      setHits(found); setOffline(false);
    } catch {
      setHits(await searchLocal(q)); setOffline(true);
    }
  }

  if (creating) return <NuevoAlimento initialName={q.trim()} onCreated={(f) => { setCreating(false); onPick(f); }} onCancel={() => setCreating(false)} />;

  return (
    <form class="search" onSubmit={run} role="search">
      <label for="food-q">Buscar alimento</label>
      <div class="item-row">
        <input id="food-q" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} placeholder="tortilla, pechuga, avena…" />
        <button class="btn">Buscar</button>
      </div>
      {offline && <p class="muted">Sin conexión: solo alimentos que ya usaste en este teléfono.</p>}
      {hits && hits.length === 0 && <p class="muted">Nada con ese nombre. Prueba con una palabra más corta o créalo.</p>}
      {hits && (
        <ul class="hits">
          {hits.map((f) => (
            <li><button type="button" class="hit" onClick={() => onPick(f)}>
              {f.name_es} <span class="muted num">{Math.round(f.kcal)} kcal/100 g{f.portion_label ? ` · ${f.portion_label}` : ''}</span>
            </button></li>
          ))}
        </ul>
      )}
      {hits && q.trim() && (
        <p><button type="button" class="btn" onClick={() => setCreating(true)}>Crear alimento «{q.trim()}»</button></p>
      )}
    </form>
  );
}
