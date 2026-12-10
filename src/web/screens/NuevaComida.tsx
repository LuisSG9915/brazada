import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { addDays } from '../../shared/dates';
import type { Nutrients } from '../../shared/nutrition';
import { ItemEditor, fromFood, itemNutrients, per100From, type EditItem } from '../components/ItemEditor';
import { FoodSearch, cacheFoods, type FoodLite } from '../components/FoodSearch';
import { SLOT_LABEL, slotForTime, type Slot } from '../slots';
import { todayLocal } from '../today';
import { compressMealPhoto } from '../image';

type Parsed = { name_es: string; food_id: string | null; grams: number; ai_grams: number; confidence: number; nutrients: Nutrients | null; flag?: string };
type ParseRes = { items: Parsed[]; hidden_additions: Parsed[]; question: string | null; ai_run_id?: string; photo_key?: string; error?: string };
type Template = { label: string; items: { food_id: string | null; recipe_id: string | null; grams: number }[]; times: number };
type Tab = 'texto' | 'foto' | 'repetir' | 'frecuentes' | 'buscar';
const METHODS = ['ninguno', 'asado', 'hervido', 'frito', 'guisado', 'crudo'] as const;

const fromParsed = (p: Parsed): EditItem => ({
  key: crypto.randomUUID(), name_es: p.name_es, food_id: p.food_id, grams: p.grams, base_grams: p.grams,
  ai_grams: p.ai_grams, ai_confidence: p.confidence, per100: per100From(p.nutrients, p.grams), flag: p.flag,
});

export function NuevaComida({ onDone = () => {} }: { onDone?: () => void }) {
  const now = new Date();
  const [slot, setSlot] = useState<Slot>(slotForTime(now.getHours(), now.getMinutes()));
  const [tab, setTab] = useState<Tab>('texto');
  const [text, setText] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState('');
  const [compressing, setCompressing] = useState(false);
  const [method, setMethod] = useState<(typeof METHODS)[number]>('ninguno');
  const [items, setItems] = useState<EditItem[]>([]);
  const [mode, setMode] = useState<'text' | 'photo' | 'favorite' | 'manual'>('manual');
  const [aiRunId, setAiRunId] = useState<string | null>(null);
  const [photoKey, setPhotoKey] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [asRecipe, setAsRecipe] = useState(false);
  const [recipeName, setRecipeName] = useState('');
  const [frequent, setFrequent] = useState<FoodLite[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);

  useEffect(() => {
    apiJson<FoodLite[]>('/api/foods/frequent').then(async (f) => { setFrequent(f); await cacheFoods(f); })
      .catch(async () => setFrequent((await localDb.foods.limit(30).toArray()) as unknown as FoodLite[]));
  }, []);
  useEffect(() => { apiJson<Template[]>(`/api/meals/templates?slot=${slot}`).then(setTemplates).catch(() => setTemplates([])); }, [slot]);

  async function runParse(body: Record<string, unknown>, targetMode: 'text' | 'photo', notUnderstoodMsg: string) {
    setBusy(true); setNote('');
    try {
      const r = await apiJson<ParseRes>('/api/meals/parse', { method: 'POST', body: JSON.stringify(body) });
      if (r.error === 'no_entendido') setNote(notUnderstoodMsg);
      setItems([...r.items, ...r.hidden_additions].map(fromParsed));
      if (r.question) setNote(r.question);
      setMode(targetMode);
      setAiRunId(r.ai_run_id ?? null);
      setPhotoKey(r.photo_key ?? null);
    } catch (err) {
      const status = (err as { status?: number }).status;
      setNote(status === 429 ? 'Llegaste al límite de interpretaciones de hoy. Usa Frecuentes o Buscar.'
        : 'La interpretación necesita conexión. Usa Frecuentes o Buscar.');
    } finally { setBusy(false); }
  }

  async function interpret(e: Event) {
    e.preventDefault();
    await runParse(
      { text, slot, ...(method !== 'ninguno' ? { cooking_method: method } : {}) },
      'text',
      'No pudimos interpretarlo. Escríbelo con cantidades, por ejemplo "2 tortillas y 1 taza de frijoles", o usa Buscar.',
    );
  }

  async function onPickPhoto(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setCompressing(true); setNote(''); setPhotoKey(null);
    try {
      setPhotoDataUrl(await compressMealPhoto(file));
    } catch (err) {
      setPhotoDataUrl(null);
      setNote(err instanceof Error && err.message ? err.message : 'No pudimos preparar la imagen.');
    } finally {
      setCompressing(false);
    }
  }

  async function analyzePhoto(e: Event) {
    e.preventDefault();
    if (!photoDataUrl) return;
    await runParse(
      {
        image: photoDataUrl,
        ...(photoNote.trim() ? { text: photoNote.trim() } : {}),
        slot,
        ...(method !== 'ninguno' ? { cooking_method: method } : {}),
      },
      'photo',
      'No pudimos identificar la comida en la foto. Intenta con otra toma más clara, agrega una nota o usa Buscar.',
    );
  }

  async function sameAsYesterday() {
    const today = todayLocal();
    try {
      await apiJson('/api/meals/repeat', { method: 'POST', body: JSON.stringify({ from_date: addDays(today, -1), slot, to_date: today, eaten_at: new Date().toISOString() }) });
      await syncNow().catch(() => undefined);
      onDone();
    } catch (err) {
      setNote((err as { status?: number }).status === 404 ? `Ayer no registraste ${SLOT_LABEL[slot].toLowerCase()}.` : 'Repetir necesita conexión.');
    }
  }

  async function useTemplate(t: Template) {
    const cached = new Map((await localDb.foods.toArray()).map((f) => [f.id, f as unknown as FoodLite]));
    setItems(t.items.map((ti) => {
      const f = ti.food_id ? cached.get(ti.food_id) : undefined;
      return f ? fromFood(f, ti.grams)
        : { key: crypto.randomUUID(), name_es: 'Ingrediente de receta', food_id: null, grams: ti.grams, base_grams: ti.grams, ai_grams: null, ai_confidence: null, per100: null, flag: 'sin_coincidencia' };
    }));
    setMode('favorite');
  }

  const add = (f: FoodLite) => { setItems([...items, fromFood(f)]); if (mode !== 'text') setMode('manual'); };
  const blocked = items.length === 0 || items.some((i) => i.flag === 'sin_coincidencia' || !i.food_id);

  async function submit() {
    const eatenAt = new Date().toISOString();
    const mealId = newId();
    const local_date = todayLocal();
    await save('meal', {
      id: mealId, local_date, eaten_at: eatenAt, slot, input_mode: mode,
      raw_input: mode === 'text' ? text : (mode === 'photo' && photoNote.trim() ? photoNote.trim() : null),
      cooking_method: method !== 'ninguno' ? method : null,
      ...(mode === 'photo' && photoKey ? { photo_key: photoKey } : {}),
      ...(aiRunId ? { ai_run_id: aiRunId } : {}),
    });
    for (const i of items) {
      await save('meal_item', {
        id: newId(), meal_id: mealId, food_id: i.food_id, grams: i.grams,
        ai_grams: i.ai_grams, ai_confidence: i.ai_confidence, ...itemNutrients(i),
      });
    }
    if (asRecipe && recipeName.trim()) {
      const recipeId = newId();
      await save('recipe', { id: recipeId, name: recipeName.trim(), yield_g: items.reduce((s, i) => s + i.grams, 0) });
      for (const i of items) await save('recipe_item', { id: newId(), recipe_id: recipeId, food_id: i.food_id, grams: i.grams });
    }
    await syncNow().catch(() => undefined);
    onDone();
  }

  return (
    <main>
      <h1>Nueva comida</h1>
      <label for="slot">Horario</label>
      <select id="slot" value={slot} onChange={(e) => setSlot((e.target as HTMLSelectElement).value as Slot)}>
        {(Object.keys(SLOT_LABEL) as Slot[]).map((s) => <option value={s}>{SLOT_LABEL[s]}</option>)}
      </select>

      <div class="tabs" role="tablist">
        {([['texto', 'Escribir'], ['foto', 'Foto'], ['repetir', 'Repetir'], ['frecuentes', 'Frecuentes'], ['buscar', 'Buscar']] as [Tab, string][]).map(([t, l]) => (
          <button type="button" role="tab" aria-selected={tab === t} class={tab === t ? 'tab on' : 'tab'} onClick={() => setTab(t)}>{l}</button>
        ))}
      </div>

      {tab === 'texto' && (
        <form onSubmit={interpret}>
          <label for="meal-text">¿Qué comiste?</label>
          <textarea id="meal-text" rows={3} maxLength={500} value={text} placeholder="3 huevos revueltos con espinaca, 2 tortillas y café"
            onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
          <label for="method">Cómo se cocinó</label>
          <select id="method" value={method} onChange={(e) => setMethod((e.target as HTMLSelectElement).value as typeof method)}>
            {METHODS.map((m) => <option value={m}>{m === 'ninguno' ? 'No sé / varios' : m[0].toUpperCase() + m.slice(1)}</option>)}
          </select>
          <p><button class="btn primary" disabled={busy || !text.trim()}>{busy ? 'Interpretando…' : 'Interpretar'}</button></p>
        </form>
      )}
      {tab === 'foto' && (
        <form onSubmit={analyzePhoto}>
          <label for="meal-photo">Foto de tu comida</label>
          <input id="meal-photo" type="file" accept="image/*" onChange={onPickPhoto} />
          {photoDataUrl && (
            <div class="photo-preview">
              <img src={photoDataUrl} alt="Vista previa de la comida" />
              <button type="button" class="link alert" onClick={() => { setPhotoDataUrl(null); setPhotoKey(null); }}>Quitar foto</button>
            </div>
          )}
          <label for="photo-note">Nota opcional</label>
          <input id="photo-note" maxLength={500} value={photoNote} placeholder="Ej. sin aceite, 2 tortillas"
            onInput={(e) => setPhotoNote((e.target as HTMLInputElement).value)} />
          <label for="photo-method">Cómo se cocinó</label>
          <select id="photo-method" value={method} onChange={(e) => setMethod((e.target as HTMLSelectElement).value as typeof method)}>
            {METHODS.map((m) => <option value={m}>{m === 'ninguno' ? 'No sé / varios' : m[0].toUpperCase() + m.slice(1)}</option>)}
          </select>
          <p><button class="btn primary" disabled={busy || compressing || !photoDataUrl}>
            {compressing ? 'Preparando foto…' : busy ? 'Analizando…' : 'Analizar foto'}
          </button></p>
        </form>
      )}
      {tab === 'repetir' && (
        <div>
          <p><button type="button" class="btn primary" onClick={sameAsYesterday}>Igual que ayer</button></p>
          {templates.length === 0 && <p class="muted">Aquí aparecerán las combinaciones que más repites en este horario.</p>}
          <ul class="hits">{templates.map((t) => (
            <li><button type="button" class="hit" onClick={() => useTemplate(t)}>{t.label} <span class="muted">({t.times} veces)</span></button></li>
          ))}</ul>
        </div>
      )}
      {tab === 'frecuentes' && (
        <div class="chips">
          {frequent.length === 0 && <p class="muted">Tus alimentos más usados aparecerán aquí.</p>}
          {frequent.map((f) => <button type="button" class="chip" onClick={() => add(f)}>{f.name_es}</button>)}
        </div>
      )}
      {tab === 'buscar' && <FoodSearch onPick={add} />}

      {note && <p class="banner" role="status">{note}</p>}
      {items.length > 0 && <ItemEditor items={items} onChange={setItems} />}
      {items.length > 0 && (
        <div>
          <div class="choices"><label><input type="checkbox" checked={asRecipe} onChange={(e) => setAsRecipe((e.target as HTMLInputElement).checked)} />Guardar también como receta</label></div>
          {asRecipe && <><label for="recipe-name">Nombre de la receta</label>
            <input id="recipe-name" value={recipeName} onInput={(e) => setRecipeName((e.target as HTMLInputElement).value)} /></>}
          <p><button type="button" class="btn primary" disabled={blocked} onClick={submit}>Guardar comida</button></p>
        </div>
      )}
    </main>
  );
}
