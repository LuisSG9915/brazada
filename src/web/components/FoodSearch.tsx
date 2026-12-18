import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { localDb } from '../db/local';
import type { BarcodeLookup, FoodDraft, PortionSource, ReviewStatus } from '../../shared/foods-api';
import { Camara } from './Camara';
import { NuevoAlimento } from './NuevoAlimento';
import { useBackHandler } from '../back';
import { foodTokens, fold } from '../../shared/food-query';
import { allergyLabel, matchesAllergens, parseAllergies } from '../../shared/clinical';

export type FoodLite = {
  id: string; name_es: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number;
  default_portion_g: number | null; portion_label: string | null;
  brand?: string | null; barcode?: string | null; review_status?: ReviewStatus | null; portion_source?: PortionSource | null;
  /** 0 = estimado (platillos calculados con recetas); 1 = dato de catálogo verificado. */
  verified?: number | null; owner?: 'global' | 'mio';
  /** JSON de medidas adicionales; ausente en alimentos guardados antes de esta versión. */
  portions?: string | null;
  [k: string]: unknown;
};

/** Guarda alimentos vistos para poder buscarlos sin conexión. */
export async function cacheFoods(foods: FoodLite[]) {
  if (foods.length) await localDb.foods.bulkPut(foods.map((f) => ({ ...f })));
}

async function searchLocal(q: string): Promise<FoodLite[]> {
  const groups = foodTokens(q).map((g) => g.map(fold));
  if (!groups.length) return [];
  // Cada palabra útil (o su singular) debe aparecer en el nombre; los alias no se guardan en el teléfono.
  return (await localDb.foods.toArray())
    .filter((f) => { const n = fold(String(f.name_es)); return groups.every((g) => g.some((t) => n.includes(t))); })
    .slice(0, 20) as unknown as FoodLite[];
}

export function FoodSearch({ initial = '', onPick }: { initial?: string; onPick: (f: FoodLite) => void }) {
  const [q, setQ] = useState(initial);
  const [hits, setHits] = useState<FoodLite[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [creating, setCreating] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [draft, setDraft] = useState<FoodDraft | null>(null);
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [inReview, setInReview] = useState<string | null>(null);
  const [allergies, setAllergies] = useState<string[]>([]);

  useBackHandler(creating, () => { setCreating(false); setDraft(null); });

  useEffect(() => {
    void localDb.table('profile').get('profile').then((row) => {
      if (row) setAllergies(parseAllergies(row.allergies));
    }).catch(() => undefined);
  }, []);

  async function onCode(code: string) {
    setScanning(false); setScanMsg(null); setInReview(null);
    try {
      const r = await apiJson<BarcodeLookup<FoodLite>>(`/api/foods/barcode/${encodeURIComponent(code)}`);
      if (r.status === 'found') { await cacheFoods([r.food]); onPick(r.food); }
      else if (r.status === 'draft') { setDraft({ ...r.draft, barcode: code }); setCreating(true); }
      else if (r.status === 'not_found') { setDraft({ barcode: code }); setCreating(true); }
      else setInReview(code);
    } catch (err) {
      if ((err as { status?: number }).status != null) { setScanMsg('No se pudo leer ese código'); return; }
      const local = await localDb.foods.where('barcode').equals(code).first();
      if (local) onPick(local as unknown as FoodLite);
      else setScanMsg('Escanear necesita conexión la primera vez');
    }
  }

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

  if (scanning) return <Camara mode="scan" onCode={(c) => void onCode(c)} onClose={() => setScanning(false)} />;
  if (creating) return <NuevoAlimento initialName={q.trim()} initialDraft={draft ?? undefined} onCreated={(f) => { setCreating(false); setDraft(null); onPick(f); }} onCancel={() => { setCreating(false); setDraft(null); }} />;

  return (
    <form class="search" onSubmit={run} role="search">
      <label for="food-q">Buscar alimento</label>
      <div class="search-row">
        <input id="food-q" value={q} enterKeyHint="search" onInput={(e) => setQ((e.target as HTMLInputElement).value)} placeholder="tortilla, pechuga, avena…" />
        <button class="btn">Buscar</button>
        <button type="button" class="btn" onClick={() => setScanning(true)}>Escanear</button>
      </div>
      {scanMsg && <p class="muted" role="status">{scanMsg}</p>}
      {inReview && (
        <div role="status">
          <p class="muted">Este producto está en revisión. Puedes capturar el tuyo mientras.</p>
          <button type="button" class="btn" onClick={() => { setDraft({ barcode: inReview }); setInReview(null); setCreating(true); }}>Crear alimento</button>
        </div>
      )}
      {offline && <p class="muted">Sin conexión: solo alimentos que ya usaste en este teléfono.</p>}
      {hits && hits.length === 0 && <p class="muted">Nada con ese nombre. Prueba con una palabra más corta o créalo.</p>}
      {hits && hits.length > 0 && (
        <ul class="hits">
          {hits.map((f) => {
            const found = matchesAllergens(f.name_es, allergies);
            return (
              <li key={f.id}><button type="button" class="hit" onClick={() => onPick(f)}>
                {f.brand ? `${f.name_es} · ${f.brand}` : f.name_es}{f.review_status === 'pendiente' && <> <span class="muted">en revisión</span></>}{f.verified === 0 && f.owner !== 'mio' && <> <span class="muted">estimado</span></>}{found.length > 0 && <> <span class="alert">contiene {found.map(allergyLabel).join(', ')}</span></>} <span class="muted num">{Math.round(f.kcal)} kcal/100 g{f.portion_label ? ` · ${f.portion_label}` : ''}</span>
              </button></li>
            );
          })}
        </ul>
      )}
      {hits && hits.length > 0 && <p class="muted"><small>Catálogo base: USDA FoodData Central y recetas estándar de Tali Fitness</small></p>}
      {hits && q.trim() && (
        <p><button type="button" class="btn full" onClick={() => setCreating(true)}>Crear alimento «{q.trim()}»</button></p>
      )}
    </form>
  );
}
