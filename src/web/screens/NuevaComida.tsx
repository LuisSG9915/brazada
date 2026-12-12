import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { startRecording, voiceSupported, type Recording } from '../voice';
import { localDb, remove, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { addDays, isoForLocalDate } from '../../shared/dates';
import { NUTRIENT_KEYS, recipePer100, zeroNutrients, type Nutrients } from '../../shared/nutrition';
import { ItemEditor, fromFood, fromRecipe, itemNutrients, per100From, type EditItem, type RecipeLite } from '../components/ItemEditor';
import { FoodSearch, cacheFoods, type FoodLite } from '../components/FoodSearch';
import { IconBack, IconCamera, IconWifiOff } from '../components/Icons';
import { SLOT_LABEL, slotForTime, type Slot } from '../slots';
import { getUserTz, queryDate, todayLocal } from '../today';
import { compressMealPhoto } from '../image';
import { Camara } from '../components/Camara';

type Parsed = { name_es: string; food_id: string | null; grams: number; ai_grams: number; confidence: number; nutrients: Nutrients | null; flag?: string; calibrated?: boolean };
type ParseRes = { items: Parsed[]; hidden_additions: Parsed[]; question: string | null; ai_run_id?: string; photo_key?: string; error?: string };
type Template = { label: string; items: { food_id: string | null; recipe_id: string | null; grams: number }[]; times: number };
type MealDetail = {
  id: string; local_date: string; eaten_at: string; slot: Slot;
  input_mode: 'text' | 'voice' | 'photo' | 'favorite' | 'manual';
  raw_input: string | null; photo_key: string | null; cooking_method: string | null; ai_run_id: string | null;
  items: {
    id: string; food_id: string | null; recipe_id: string | null; name_es: string;
    grams: number; ai_grams: number | null; ai_confidence: number | null; nutrients: Nutrients;
  }[];
};
type Tab = 'texto' | 'foto' | 'repetir' | 'frecuentes' | 'buscar';
const METHODS = ['ninguno', 'asado', 'hervido', 'frito', 'guisado', 'crudo'] as const;

const fromParsed = (p: Parsed): EditItem => ({
  key: crypto.randomUUID(), name_es: p.name_es, food_id: p.food_id, recipe_id: null, grams: p.grams, base_grams: p.grams,
  ai_grams: p.ai_grams, ai_confidence: p.confidence, per100: per100From(p.nutrients, p.grams), flag: p.flag,
});

async function loadLocalRecipes(): Promise<RecipeLite[]> {
  const recipes = (await localDb.table('recipe').toArray()).filter((r) => !r.deleted_at);
  if (recipes.length === 0) return [];
  const recipeItems = (await localDb.table('recipe_item').toArray()).filter((ri) => !ri.deleted_at);
  const foodMap = new Map((await localDb.foods.toArray()).map((f) => [f.id, f as unknown as FoodLite]));
  return recipes.map((r) => {
    const rows = recipeItems.filter((ri) => ri.recipe_id === r.id);
    const resolved = rows.map((ri) => ({ ri, food: foodMap.get(String(ri.food_id)) }));
    const yieldG = Number(r.yield_g);
    const valid = resolved.every((x) => !!x.food);
    const per100 = yieldG > 0 && rows.length > 0 && valid
      ? recipePer100(resolved.map((x) => ({ per100: x.food!, grams: Number(x.ri.grams) })), yieldG)
      : zeroNutrients();
    return {
      id: String(r.id),
      name: String(r.name),
      yield_g: yieldG,
      per100,
      items: resolved.map((x) => ({
        id: String(x.ri.id),
        food_id: String(x.ri.food_id),
        name_es: x.food?.name_es ?? 'Alimento',
        grams: Number(x.ri.grams),
      })),
    };
  });
}

async function loadLocalMeal(editId: string): Promise<MealDetail | null> {
  const meal = await localDb.table('meal').get(editId);
  if (!meal || meal.deleted_at) return null;
  const rawItems = (await localDb.table('meal_item').toArray()).filter((i) => i.meal_id === editId && !i.deleted_at);
  const foodMap = new Map((await localDb.foods.toArray()).map((f) => [f.id, f]));
  const recMap = new Map((await localDb.table('recipe').toArray()).map((r) => [r.id, r]));
  return {
    id: String(meal.id),
    local_date: String(meal.local_date),
    eaten_at: String(meal.eaten_at),
    slot: meal.slot as Slot,
    input_mode: (meal.input_mode as MealDetail['input_mode']) ?? 'manual',
    raw_input: (meal.raw_input as string | null) ?? null,
    photo_key: (meal.photo_key as string | null) ?? null,
    cooking_method: (meal.cooking_method as string | null) ?? null,
    ai_run_id: (meal.ai_run_id as string | null) ?? null,
    items: rawItems.map((r) => {
      const f = r.food_id ? foodMap.get(String(r.food_id)) : undefined;
      const rec = r.recipe_id ? recMap.get(String(r.recipe_id)) : undefined;
      return {
        id: String(r.id),
        food_id: (r.food_id as string | null) ?? null,
        recipe_id: (r.recipe_id as string | null) ?? null,
        name_es: String(f?.name_es ?? rec?.name ?? 'Alimento'),
        grams: Number(r.grams),
        ai_grams: (r.ai_grams as number | null) ?? null,
        ai_confidence: (r.ai_confidence as number | null) ?? null,
        nutrients: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, Number(r[k] ?? 0)])) as Nutrients,
      };
    }),
  };
}

function initialSlot(): Slot {
  if (typeof location !== 'undefined') {
    const s = new URLSearchParams(location.search).get('slot');
    if (s && Object.hasOwn(SLOT_LABEL, s)) return s as Slot;
  }
  const now = new Date();
  return slotForTime(now.getHours(), now.getMinutes());
}

export function NuevaComida({ onDone = () => {}, editId }: { onDone?: () => void; editId?: string }) {
  const [slot, setSlot] = useState<Slot>(initialSlot);
  const [tab, setTab] = useState<Tab>(editId ? 'buscar' : 'texto');
  const [text, setText] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [method, setMethod] = useState<(typeof METHODS)[number]>('ninguno');
  const [items, setItems] = useState<EditItem[]>([]);
  const [mode, setMode] = useState<'text' | 'voice' | 'photo' | 'favorite' | 'manual'>('manual');
  const [recording, setRecording] = useState<Recording | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [viaVoice, setViaVoice] = useState(false);
  const [aiRunId, setAiRunId] = useState<string | null>(null);
  const [photoKey, setPhotoKey] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [asRecipe, setAsRecipe] = useState(false);
  const [recipeName, setRecipeName] = useState('');
  const [frequent, setFrequent] = useState<FoodLite[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [recipes, setRecipes] = useState<RecipeLite[]>([]);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [originalItemIds, setOriginalItemIds] = useState<string[]>([]);
  const [editMeta, setEditMeta] = useState<{ local_date: string; eaten_at: string; raw_input: string | null } | null>(null);
  const [loadingEdit, setLoadingEdit] = useState(Boolean(editId));
  const [editError, setEditError] = useState('');

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => {
    apiJson<FoodLite[]>('/api/foods/frequent').then(async (f) => { setFrequent(f); await cacheFoods(f); })
      .catch(async () => setFrequent((await localDb.foods.limit(30).toArray()) as unknown as FoodLite[]));
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const local = await loadLocalRecipes();
      try {
        const remote = await apiJson<RecipeLite[]>('/api/recipes');
        if (!active) return;
        const remoteIds = new Set(remote.map((r) => r.id));
        setRecipes([...remote, ...local.filter((r) => !remoteIds.has(r.id))]);
      } catch {
        if (active) setRecipes(local);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => { apiJson<Template[]>(`/api/meals/templates?slot=${slot}`).then(setTemplates).catch(() => setTemplates([])); }, [slot]);

  useEffect(() => {
    if (!editId) return;
    let active = true;
    setLoadingEdit(true); setEditError('');
    (async () => {
      let detail: MealDetail | null = null;
      try {
        detail = await apiJson<MealDetail>(`/api/meals/${editId}`);
      } catch {
        detail = await loadLocalMeal(editId);
      }
      if (!active) return;
      if (!detail) {
        setEditError('No encontramos esa comida.');
        setLoadingEdit(false);
        return;
      }
      setSlot(detail.slot);
      setMethod((METHODS.includes(detail.cooking_method as (typeof METHODS)[number]) ? detail.cooking_method : 'ninguno') as (typeof METHODS)[number]);
      setMode(detail.input_mode || 'manual');
      setPhotoKey(detail.photo_key);
      setAiRunId(detail.ai_run_id);
      if ((detail.input_mode === 'text' || detail.input_mode === 'voice') && detail.raw_input) setText(detail.raw_input);
      if (detail.input_mode === 'photo' && detail.raw_input) setPhotoNote(detail.raw_input);
      setEditMeta({ local_date: detail.local_date, eaten_at: detail.eaten_at, raw_input: detail.raw_input });
      setOriginalItemIds(detail.items.map((i) => i.id));
      setItems(detail.items.map((it) => ({
        key: it.id,
        mealItemId: it.id,
        name_es: it.name_es,
        food_id: it.food_id,
        recipe_id: it.recipe_id,
        grams: it.grams,
        base_grams: it.grams,
        ai_grams: it.ai_grams,
        ai_confidence: it.ai_confidence,
        per100: per100From(it.nutrients, it.grams),
      })));
      setLoadingEdit(false);
    })();
    return () => { active = false; };
  }, [editId]);

  async function runParse(body: Record<string, unknown>, targetMode: 'text' | 'voice' | 'photo', notUnderstoodMsg: string) {
    setBusy(true); setNote('');
    try {
      const r = await apiJson<ParseRes>('/api/meals/parse', { method: 'POST', body: JSON.stringify(body) });
      if (r.error === 'no_entendido') setNote(notUnderstoodMsg);
      setItems([...r.items, ...r.hidden_additions].map(fromParsed));
      if (r.question) setNote(r.question);
      else if ([...r.items, ...r.hidden_additions].some((i) => i.calibrated)) setNote('Ajustamos algunas porciones según lo que has corregido antes. Revisa los gramos.');
      setMode(targetMode);
      setAiRunId(r.ai_run_id ?? null);
      setPhotoKey(r.photo_key ?? null);
    } catch (err) {
      const status = (err as { status?: number }).status;
      setNote(status === 429 ? 'Llegaste al límite de interpretaciones de hoy. Usa Frecuentes o Buscar.'
        : 'La interpretación necesita conexión. Usa Frecuentes o Buscar.');
    } finally { setBusy(false); }
  }

  async function toggleVoice() {
    setNote('');
    if (recording) {
      const rec = recording;
      setRecording(null); setTranscribing(true);
      try {
        const audio = await rec.stop();
        const r = await apiJson<{ text?: string; error?: string }>('/api/meals/transcribe', { method: 'POST', body: JSON.stringify({ audio }) });
        if (r.text) { setText((cur) => `${cur.trim() ? cur.trim() + ' ' : ''}${r.text}`.slice(0, 500)); setViaVoice(true); }
        else setNote('No te entendimos. Intenta hablar más cerca del micrófono o escríbelo.');
      } catch (err) {
        const status = (err as { status?: number }).status;
        setNote(status === 429 ? 'Llegaste al límite de usos de IA de hoy. Escríbelo o usa Frecuentes.' : 'Dictar necesita conexión. Escríbelo o usa Frecuentes.');
      } finally { setTranscribing(false); }
      return;
    }
    try {
      setRecording(await startRecording());
    } catch {
      setNote('No pudimos usar el micrófono. Revisa el permiso del navegador o escríbelo.');
    }
  }

  async function interpret(e: Event) {
    e.preventDefault();
    await runParse(
      { text, slot, ...(method !== 'ninguno' ? { cooking_method: method } : {}) },
      viaVoice ? 'voice' : 'text',
      'No pudimos interpretarlo. Escríbelo con cantidades, por ejemplo "2 tortillas y 1 taza de frijoles", o usa Buscar.',
    );
  }

  function onCameraPhoto(dataUrl: string) {
    setNote(''); setPhotoKey(null); setPhotoDataUrl(dataUrl); setCameraOpen(false);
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
    const targetDate = queryDate() ?? todayLocal();
    const isToday = targetDate === todayLocal();
    const eatenAt = isToday ? new Date().toISOString() : isoForLocalDate(targetDate, getUserTz());
    try {
      await apiJson('/api/meals/repeat', {
        method: 'POST',
        body: JSON.stringify({ from_date: addDays(targetDate, -1), slot, to_date: targetDate, eaten_at: eatenAt }),
      });
      await syncNow().catch(() => undefined);
      onDone();
    } catch (err) {
      setNote((err as { status?: number }).status === 404 ? `Ayer no registraste ${SLOT_LABEL[slot].toLowerCase()}.` : 'Repetir necesita conexión.');
    }
  }

  async function useTemplate(t: Template) {
    const cached = new Map((await localDb.foods.toArray()).map((f) => [f.id, f as unknown as FoodLite]));
    const recMap = new Map(recipes.map((r) => [r.id, r]));
    setItems(t.items.map((ti) => {
      if (ti.recipe_id) {
        const rec = recMap.get(ti.recipe_id);
        if (rec) return fromRecipe(rec, ti.grams);
      }
      const f = ti.food_id ? cached.get(ti.food_id) : undefined;
      return f ? fromFood(f, ti.grams)
        : { key: crypto.randomUUID(), name_es: 'Ingrediente de receta', food_id: null, recipe_id: null, grams: ti.grams, base_grams: ti.grams, ai_grams: null, ai_confidence: null, per100: null, flag: 'sin_coincidencia' };
    }));
    setMode('favorite');
  }

  function addRecipe(r: RecipeLite) {
    setItems([...items, fromRecipe(r)]);
    if (mode !== 'text' && mode !== 'voice' && mode !== 'photo') setMode('favorite');
  }

  async function deleteRecipe(r: RecipeLite) {
    await remove('recipe', r.id);
    setRecipes((cur) => cur.filter((x) => x.id !== r.id));
    await syncNow().catch(() => undefined);
  }

  const add = (f: FoodLite) => { setItems([...items, fromFood(f)]); if (mode !== 'text' && mode !== 'voice' && mode !== 'photo') setMode('manual'); };
  const hasRecipeItem = items.some((i) => !!i.recipe_id);
  const blocked = items.length === 0 || items.some((i) => i.flag === 'sin_coincidencia' || (!i.food_id && !i.recipe_id));

  async function submit() {
    const targetDate = editMeta ? editMeta.local_date : (queryDate() ?? todayLocal());
    const isToday = targetDate === todayLocal();
    const eatenAt = editMeta ? editMeta.eaten_at : (isToday ? new Date().toISOString() : isoForLocalDate(targetDate, getUserTz()));
    const mealId = editId ?? newId();
    const rawInput = (mode === 'text' || mode === 'voice')
      ? (text || editMeta?.raw_input || null)
      : (mode === 'photo' && photoNote.trim() ? photoNote.trim() : editMeta?.raw_input ?? null);

    await save('meal', {
      id: mealId, local_date: targetDate, eaten_at: eatenAt, slot, input_mode: mode,
      raw_input: rawInput,
      cooking_method: method !== 'ninguno' ? method : null,
      ...(photoKey ? { photo_key: photoKey } : {}),
      ...(aiRunId ? { ai_run_id: aiRunId } : {}),
    });

    if (editId) {
      const keptIds = new Set(items.map((i) => i.mealItemId).filter((x): x is string => Boolean(x)));
      for (const oldId of originalItemIds) {
        if (!keptIds.has(oldId)) await remove('meal_item', oldId);
      }
    }

    for (const i of items) {
      await save('meal_item', {
        id: i.mealItemId ?? newId(), meal_id: mealId, food_id: i.food_id ?? null, recipe_id: i.recipe_id ?? null,
        grams: i.grams, ai_grams: i.ai_grams, ai_confidence: i.ai_confidence, ...itemNutrients(i),
      });
    }

    if (!editId && !hasRecipeItem && asRecipe && recipeName.trim()) {
      const recipeId = newId();
      await save('recipe', { id: recipeId, name: recipeName.trim(), yield_g: items.reduce((s, i) => s + i.grams, 0) });
      for (const i of items) {
        if (i.food_id) await save('recipe_item', { id: newId(), recipe_id: recipeId, food_id: i.food_id, grams: i.grams });
      }
    }
    await syncNow().catch(() => undefined);
    onDone();
  }

  const tabs: [Tab, string][] = [['texto', 'Escribir'], ['foto', 'Foto'], ['repetir', 'Repetir'], ['frecuentes', 'Frecuentes'], ['buscar', 'Buscar']];
  const tabIndex = Math.max(0, tabs.findIndex(([t]) => t === tab));
  const d = queryDate();
  const backHref = d ? `/?date=${d}` : '/';

  if (loadingEdit) {
    return (
      <main aria-busy="true">
        <span class="sr">Cargando comida…</span>
        <div class="skeleton-stack" aria-hidden="true">
          <div class="sk-card sm" />
          <div class="sk-card" />
        </div>
      </main>
    );
  }
  if (editError) return <main class="screen-enter"><h1>Editar comida</h1><p class="error">{editError}</p><p><a href="/">Volver</a></p></main>;

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a class="back-btn" href={backHref} aria-label="Volver"><IconBack size={20} /></a>
        <div class="subbar-title">
          <h1>{editId ? 'Editar comida' : 'Nueva comida'}</h1>
        </div>
      </header>

      <section class="card">
        <label for="slot">Horario</label>
        <select id="slot" value={slot} onChange={(e) => setSlot((e.target as HTMLSelectElement).value as Slot)}>
          {(Object.keys(SLOT_LABEL) as Slot[]).map((s) => <option value={s}>{SLOT_LABEL[s]}</option>)}
        </select>
      </section>

      <div class="tabs" role="tablist" style={{ '--tab-count': tabs.length } as any}>
        <span class="tab-indicator" aria-hidden="true" style={{ transform: `translateX(${tabIndex * 100}%)` }} />
        {tabs.map(([t, l]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} class={tab === t ? 'tab on' : 'tab'} onClick={() => setTab(t)}>{l}</button>
        ))}
      </div>

      {tab === 'texto' && (
        <div key="texto" class="card tab-panel">
          <form onSubmit={interpret}>
            {!isOnline && <p class="banner offline"><IconWifiOff size={18} /><span>Sin conexión. La IA necesita red; usa Repetir, Frecuentes o Buscar.</span></p>}
            <label for="meal-text">¿Qué comiste?</label>
            <textarea id="meal-text" rows={3} maxLength={500} value={text} placeholder="3 huevos revueltos con espinaca, 2 tortillas y café"
              onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
            {voiceSupported() && (
              <button type="button" class={recording ? 'btn voice-btn recording' : 'btn voice-btn'} disabled={!isOnline || busy || transcribing}
                aria-pressed={!!recording} onClick={() => void toggleVoice()}>
                <span aria-hidden="true">{recording ? '⏹' : '🎙️'}</span>
                <span>{recording ? 'Detener' : transcribing ? 'Transcribiendo…' : 'Dictar'}</span>
              </button>
            )}
            <label for="method">Cómo se cocinó</label>
            <select id="method" value={method} onChange={(e) => setMethod((e.target as HTMLSelectElement).value as typeof method)}>
              {METHODS.map((m) => <option value={m}>{m === 'ninguno' ? 'No sé / varios' : m[0].toUpperCase() + m.slice(1)}</option>)}
            </select>
            <button class="btn primary full" disabled={!isOnline || busy || !text.trim()}>{busy ? 'Interpretando…' : 'Interpretar'}</button>
          </form>
        </div>
      )}
      {tab === 'foto' && (
        <div key="foto" class="card tab-panel">
          <form onSubmit={analyzePhoto}>
            {!isOnline && <p class="banner offline"><IconWifiOff size={18} /><span>Sin conexión. La IA necesita red; usa Repetir, Frecuentes o Buscar.</span></p>}
            <div class="photo-drop">
              <div class="photo-drop-head">
                <IconCamera size={20} />
                <span>Foto de tu comida</span>
              </div>
              <button type="button" class="btn full" onClick={() => setCameraOpen(true)}>Tomar foto</button>
              <label for="meal-photo">Elegir de galería</label>
              <input id="meal-photo" aria-label="Foto de tu comida" type="file" accept="image/*" onChange={onPickPhoto} />
              {cameraOpen && <Camara mode="photo" maxDim={1024} onPhoto={onCameraPhoto} onClose={() => setCameraOpen(false)} />}
            </div>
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
            <button class="btn primary full" disabled={!isOnline || busy || compressing || !photoDataUrl}>
              {compressing ? 'Preparando foto…' : busy ? 'Analizando…' : 'Analizar foto'}
            </button>
          </form>
        </div>
      )}
      {tab === 'repetir' && (
        <div key="repetir" class="card tab-panel">
          {!editId && <p><button type="button" class="btn primary full" onClick={sameAsYesterday}>Igual que ayer</button></p>}
          {templates.length === 0 && <p class="muted">Aquí aparecerán las combinaciones que más repites en este horario.</p>}
          {templates.length > 0 && (
            <ul class="hits">{templates.map((t) => (
              <li key={t.label}><button type="button" class="hit" onClick={() => useTemplate(t)}>{t.label} <span class="muted">({t.times} veces)</span></button></li>
            ))}</ul>
          )}
          <div class="section-head">
            <h2>Mis recetas</h2>
          </div>
          {recipes.length === 0 && <p class="muted">Guarda una comida como receta para repetirla en un toque.</p>}
          {recipes.length > 0 && (
            <ul class="hits">{recipes.map((r) => (
              <li key={r.id} class="recipe-row">
                <button type="button" class="hit" onClick={() => addRecipe(r)}>
                  {r.name} <span class="muted num">({Math.round(r.yield_g)} g · {Math.round((r.per100.kcal * r.yield_g) / 100)} kcal)</span>
                </button>
                <button type="button" class="link alert" aria-label={`Eliminar receta ${r.name}`} onClick={() => void deleteRecipe(r)}>Eliminar</button>
              </li>
            ))}</ul>
          )}
        </div>
      )}
      {tab === 'frecuentes' && (
        <div key="frecuentes" class="card tab-panel">
          <div class="chips">
            {frequent.length === 0 && <p class="muted">Tus alimentos más usados aparecerán aquí.</p>}
            {frequent.map((f) => <button key={f.id} type="button" class="chip" onClick={() => add(f)}>{f.name_es}</button>)}
          </div>
        </div>
      )}
      {tab === 'buscar' && (
        <div key="buscar" class="card tab-panel">
          <FoodSearch onPick={add} />
        </div>
      )}

      {note && <p class="banner" role="status">{note}</p>}
      {items.length > 0 && <ItemEditor items={items} onChange={setItems} />}
      {items.length > 0 && (
        <section class="card">
          {!editId && !hasRecipeItem && (
            <>
              <div class="choices"><label><input type="checkbox" checked={asRecipe} onChange={(e) => setAsRecipe((e.target as HTMLInputElement).checked)} />Guardar también como receta</label></div>
              {asRecipe && <><label for="recipe-name">Nombre de la receta</label>
                <input id="recipe-name" value={recipeName} onInput={(e) => setRecipeName((e.target as HTMLInputElement).value)} /></>}
            </>
          )}
          <button type="button" class="btn primary full" disabled={blocked} onClick={submit}>{editId ? 'Guardar cambios' : 'Guardar comida'}</button>
        </section>
      )}
    </main>
  );
}
