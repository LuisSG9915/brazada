import { useEffect, useRef, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { localDb } from '../db/local';
import type { BarcodeLookup, FoodDraft, PortionSource, ReviewStatus } from '../../shared/foods-api';
import { Camara } from './Camara';
import { NuevoAlimento } from './NuevoAlimento';
import { useBackHandler } from '../back';
import { isGentleMode } from '../gentle-mode';
import { foodTokens, fold } from '../../shared/food-query';
import { allergyLabel, matchesAllergens, mayContainAllergens, parseAllergies } from '../../shared/clinical';

export type FoodLite = {
  id: string;
  name_es: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  default_portion_g: number | null;
  portion_label: string | null;
  brand?: string | null;
  barcode?: string | null;
  review_status?: ReviewStatus | null;
  portion_source?: PortionSource | null;
  /** 0 = estimado (platillos calculados con recetas); 1 = dato de catálogo verificado. */
  verified?: number | null;
  owner?: 'global' | 'mio';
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
    .filter((f) => {
      const n = fold(String(f.name_es));
      return groups.every((g) => g.some((t) => n.includes(t)));
    })
    .slice(0, 20) as unknown as FoodLite[];
}

const LIVE_DELAY_MS = 300;

export function FoodSearch({ initial = '', onPick }: { initial?: string; onPick: (f: FoodLite) => void }) {
  const [q, setQ] = useState(initial);
  const [hits, setHits] = useState<FoodLite[] | null>(null);
  const [offline, setOffline] = useState(false);
  /** Los resultados son de lo que se va escribiendo; «Buscar» hace la búsqueda amplia. */
  const [live, setLive] = useState(false);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [creating, setCreating] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [draft, setDraft] = useState<FoodDraft | null>(null);
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [inReview, setInReview] = useState<string | null>(null);
  const [allergies, setAllergies] = useState<string[]>([]);

  useBackHandler(creating, () => {
    setCreating(false);
    setDraft(null);
  });

  useEffect(() => {
    void localDb
      .table('profile')
      .get('profile')
      .then((row) => {
        if (row) setAllergies(parseAllergies(row.allergies));
      })
      .catch(() => undefined);
  }, []);

  async function onCode(code: string) {
    setScanning(false);
    setScanMsg(null);
    setInReview(null);
    try {
      const r = await apiJson<BarcodeLookup<FoodLite>>(`/api/foods/barcode/${encodeURIComponent(code)}`);
      if (r.status === 'found') {
        await cacheFoods([r.food]);
        onPick(r.food);
      } else if (r.status === 'draft') {
        setDraft({ ...r.draft, barcode: code });
        setCreating(true);
      } else if (r.status === 'not_found') {
        setDraft({ barcode: code });
        setCreating(true);
      } else setInReview(code);
    } catch (err) {
      if ((err as { status?: number }).status != null) {
        setScanMsg('No se pudo leer ese código');
        return;
      }
      const local = await localDb.foods.where('barcode').equals(code).first();
      if (local) onPick(local as unknown as FoodLite);
      else setScanMsg('Escanear necesita conexión la primera vez');
    }
  }

  /** Lo pendiente o en camino deja de contar: solo se muestra la última búsqueda. */
  function cancel(): number {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    return ++seq.current;
  }
  useEffect(
    () => () => {
      cancel();
    },
    [],
  );

  async function search(text: string, partial: boolean) {
    const mine = cancel();
    setFailed(false);
    try {
      const found = await apiJson<FoodLite[]>(`/api/foods?q=${encodeURIComponent(text)}${partial ? '&parcial=1' : ''}`);
      if (seq.current !== mine) return;
      setHits(found);
      setOffline(false);
      setLive(partial);
      await cacheFoods(found);
    } catch (err) {
      if (seq.current !== mine) return;
      if ((err as { status?: number } | null)?.status != null) {
        if (!partial) setFailed(true);
        return;
      }
      const local = await searchLocal(text);
      if (seq.current !== mine) return;
      setHits(local);
      setOffline(true);
      setLive(partial);
    }
  }

  function onType(text: string) {
    setQ(text);
    cancel();
    const clean = text.trim();
    if (!clean) {
      setHits(null);
      setOffline(false);
      setFailed(false);
      return;
    }
    if (clean.length < 2 || !foodTokens(clean).length) return;
    timer.current = setTimeout(() => void search(clean, true), LIVE_DELAY_MS);
  }

  function run(e?: Event) {
    e?.preventDefault();
    if (q.trim()) void search(q.trim(), false);
  }

  if (scanning) return <Camara mode="scan" onCode={(c) => void onCode(c)} onClose={() => setScanning(false)} />;
  if (creating)
    return (
      <NuevoAlimento
        initialName={q.trim()}
        initialDraft={draft ?? undefined}
        onCreated={(f) => {
          setCreating(false);
          setDraft(null);
          onPick(f);
        }}
        onCancel={() => {
          setCreating(false);
          setDraft(null);
        }}
      />
    );

  return (
    <form class="search" onSubmit={run} role="search">
      <label for="food-q">Buscar alimento</label>
      <input
        id="food-q"
        type="search"
        autocomplete="off"
        value={q}
        enterKeyHint="search"
        onInput={(e) => onType((e.target as HTMLInputElement).value)}
        placeholder="tortilla, pechuga, avena…"
      />
      <div class="search-actions">
        <button class="btn">Buscar</button>
        <button type="button" class="btn" onClick={() => setScanning(true)}>
          Escanear
        </button>
      </div>
      {scanMsg && (
        <p class="muted" role="status">
          {scanMsg}
        </p>
      )}
      {inReview && (
        <div role="status">
          <p class="muted">Este producto está en revisión. Puedes capturar el tuyo mientras.</p>
          <button
            type="button"
            class="btn"
            onClick={() => {
              setDraft({ barcode: inReview });
              setInReview(null);
              setCreating(true);
            }}
          >
            Crear alimento
          </button>
        </div>
      )}
      {offline && <p class="muted">Sin conexión: solo alimentos que ya usaste en este teléfono.</p>}
      {failed && (
        <p class="error" role="alert">
          No pudimos buscar. Inténtalo de nuevo en un momento.
        </p>
      )}
      <p class="sr" role="status">
        {hits && hits.length > 0 ? `${hits.length} ${hits.length === 1 ? 'resultado' : 'resultados'}` : ''}
      </p>
      {hits &&
        hits.length === 0 &&
        (live && !offline ? (
          <p class="muted">Nada con ese nombre todavía. Toca Buscar para ver alimentos parecidos.</p>
        ) : (
          <p class="muted">Nada con ese nombre. Prueba con una palabra más corta o créalo.</p>
        ))}
      {hits && hits.length > 0 && (
        <ul class="hits">
          {hits.map((f) => {
            const found = matchesAllergens(f.name_es, allergies);
            const maybe = mayContainAllergens(f.name_es, allergies);
            return (
              <li key={f.id}>
                <button type="button" class="hit" onClick={() => onPick(f)}>
                  {f.brand ? `${f.name_es} · ${f.brand}` : f.name_es}
                  {f.review_status === 'pendiente' && (
                    <>
                      {' '}
                      <span class="muted">en revisión</span>
                    </>
                  )}
                  {f.verified === 0 && f.owner !== 'mio' && (
                    <>
                      {' '}
                      <span class="muted">estimado</span>
                    </>
                  )}
                  {found.length > 0 && (
                    <>
                      {' '}
                      <span class="alert">contiene {found.map(allergyLabel).join(', ')}</span>
                    </>
                  )}
                  {maybe.length > 0 && (
                    <>
                      {' '}
                      <span class="alert">puede contener {maybe.map(allergyLabel).join(', ')}</span>
                    </>
                  )}{' '}
                  <span class="muted num">
                    {[isGentleMode() ? null : `${Math.round(f.kcal)} kcal/100 g`, f.portion_label]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {hits && hits.length > 0 && (
        <p class="muted">
          <small>Catálogo base: USDA FoodData Central y recetas estándar de Tali Fitness</small>
        </p>
      )}
      {hits && q.trim() && (
        <p>
          <button type="button" class="btn full" onClick={() => setCreating(true)}>
            Crear alimento «{q.trim()}»
          </button>
        </p>
      )}
    </form>
  );
}
