import { useEffect, useRef, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { startRecording, voiceSupported, type Recording } from '../voice';
import { deletePendingAi, enqueuePendingAi, listPendingAi, localDb, PendingAiFullError, remove, save, updatePendingAi, type PendingAiEntry } from '../db/local';
import { processPendingAi, syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { addDays, isoForLocalDate } from '../../shared/dates';
import { clampGrams, NUTRIENT_KEYS, recipePer100, zeroNutrients, type Nutrients } from '../../shared/nutrition';
import { comboFoodSignature, type ComboSuggestion } from '../../shared/combos';
import { effectiveSource, type GramSource } from '../../shared/kcal-range';
import type { BarcodeLookup, FoodDraft, FoodPortion, PortionSource } from '../../shared/foods-api';
import { ItemEditor, fromFood, fromRecipe, itemNutrients, per100From, type EditItem, type RecipeLite } from '../components/ItemEditor';
import { mergeRefined, type RefinedItem } from '../refine-merge';
import { AI_NAME_MAX } from '../../shared/entities';
import { proteinAskPhrase } from '../../shared/protein';
import { FoodSearch, cacheFoods, type FoodLite } from '../components/FoodSearch';
import { IconBack, IconCamera, IconWifiOff } from '../components/Icons';
import { SLOT_LABEL, slotForTime, type Slot } from '../slots';
import { getUserTz, queryDate, todayLocal } from '../today';
import { compressMealPhoto } from '../image';
import { Camara } from '../components/Camara';
import { NuevoAlimento } from '../components/NuevoAlimento';
import { navigateBack, useBackHandler } from '../back';

type Parsed = { name_es: string; food_id: string | null; grams: number; ai_grams: number; confidence: number; nutrients: Nutrients | null; flag?: string; calibrated?: boolean; cal_factor?: number; grams_source?: GramSource;
  /** Ausentes en respuestas de IA guardadas en cola antes de esta versión. */
  portion_g?: number | null; portion_label?: string | null; portion_source?: PortionSource | null; portions?: FoodPortion[];
  food_name?: string; ref?: number | null };
type ParseRes = { items: Parsed[]; hidden_additions: Parsed[]; question: string | null; ai_run_id?: string; photo_key?: string; error?: string };
type Template = { label: string; items: { food_id: string | null; recipe_id: string | null; grams: number; grams_source?: GramSource | null; ai_confidence?: number | null; cal_factor?: number | null }[]; times: number };
type MealDetail = {
  id: string; local_date: string; eaten_at: string; slot: Slot;
  input_mode: 'text' | 'voice' | 'photo' | 'favorite' | 'manual';
  raw_input: string | null; photo_key: string | null; cooking_method: string | null; ai_run_id: string | null;
  items: {
    id: string; food_id: string | null; recipe_id: string | null; name_es: string;
    grams: number; ai_grams: number | null; ai_confidence: number | null; cal_factor?: number | null; grams_source?: GramSource | null; nutrients: Nutrients;
  }[];
};
type Tab = 'texto' | 'foto' | 'repetir' | 'frecuentes' | 'buscar';
const METHODS = ['ninguno', 'asado', 'hervido', 'frito', 'guisado', 'crudo'] as const;

// Sin grams_source (comida vieja, cola de fotos) se deduce del modo; ese origen es el de partida y el que se guarda.
const sourceOf = (i: { grams: number; ai_grams: number | null; ai_confidence: number | null; cal_factor?: number | null; grams_source?: GramSource | null }, mode: string): GramSource =>
  effectiveSource({ ...i, kcal: 0 }, mode);

const fromParsed = (p: Parsed, mode: string): EditItem => {
  const src = sourceOf({ grams: p.grams, ai_grams: p.ai_grams, ai_confidence: p.confidence, cal_factor: p.cal_factor, grams_source: p.grams_source }, mode);
  return {
    key: crypto.randomUUID(), name_es: p.name_es, food_id: p.food_id, recipe_id: null, grams: p.grams, base_grams: p.grams,
    ai_grams: p.ai_grams, ai_confidence: p.confidence, cal_factor: p.cal_factor ?? null, grams_source: src, base_source: src,
    per100: per100From(p.nutrients, p.grams), flag: p.flag,
    portion_g: p.portion_g ?? null, portion_label: p.portion_label ?? null, portion_source: p.portion_source ?? null, portions: p.portions ?? [],
    food_name: p.food_name, ai_name: p.name_es.slice(0, AI_NAME_MAX), ai_food_id: p.food_id,
  };
};

const PHOTO_NOT_UNDERSTOOD = 'No pudimos identificar la comida en la foto. Intenta con otra toma más clara, agrega una nota o usa Buscar.';
const TEXT_NOT_UNDERSTOOD = 'No pudimos interpretarlo. Escríbelo con cantidades, por ejemplo "2 tortillas y 1 taza de frijoles", o usa Buscar.';
const CALIBRATED_NOTE = 'Ajustamos algunas porciones según lo que has corregido antes. Revisa los gramos.';

const parsedItems = (r: ParseRes): Parsed[] => [...(r.items ?? []), ...(r.hidden_additions ?? [])];
const calibratedNote = (r: ParseRes) => (parsedItems(r).some((i) => i.calibrated) ? CALIBRATED_NOTE : '');
/** Alimento por el que pregunta Brazada (no la IA); undefined si ya no está o la persona lo cambió. */
const askedItem = (question: string | null, items: EditItem[]) =>
  items.find((i) => !i.food_picked && question === proteinAskPhrase(i.name_es));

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
      is_combo: (r.is_combo as number | null | undefined) ?? null,
      per100,
      items: resolved.map((x) => ({
        id: String(x.ri.id),
        food_id: String(x.ri.food_id),
        name_es: x.food?.name_es ?? 'Alimento',
        grams: Number(x.ri.grams),
        per100: x.food ?? undefined,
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
        cal_factor: (r.cal_factor as number | null) ?? null,
        grams_source: (r.grams_source as GramSource | null) ?? null,
        nutrients: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, Number(r[k] ?? 0)])) as Nutrients,
      };
    }),
  };
}

export function slotFromSearch(search: string): Slot | null {
  const raw = new URLSearchParams(search).get('slot')?.trim().toLowerCase();
  return raw && Object.hasOwn(SLOT_LABEL, raw) ? (raw as Slot) : null;
}

function initialSlot(): Slot {
  if (typeof location !== 'undefined') {
    const fromUrl = slotFromSearch(location.search);
    if (fromUrl) return fromUrl;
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
  const [cameraMode, setCameraMode] = useState<'photo' | 'scan' | null>(null);
  const [creatingDraft, setCreatingDraft] = useState<FoodDraft | null>(null);
  const [barcodeInReview, setBarcodeInReview] = useState<string | null>(null);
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
  const [question, setQuestion] = useState<string | null>(null);
  const [clarification, setClarification] = useState('');
  const [clarifying, setClarifying] = useState(false);
  /** Foto de la que salieron los alimentos: con otra en pantalla no se puede aclarar. */
  const [analyzedPhoto, setAnalyzedPhoto] = useState<string | null>(null);
  /** Cambia al abrir otra foto o lista: una respuesta pedida antes ya no aplica. */
  const parseRequest = useRef(0);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [asRecipe, setAsRecipe] = useState(false);
  const [asCombo, setAsCombo] = useState(false);
  const [recipeName, setRecipeName] = useState('');
  const [recipeError, setRecipeError] = useState('');
  const [pendingAi, setPendingAi] = useState<PendingAiEntry[]>([]);
  const [activePendingId, setActivePendingId] = useState<string | null>(null);
  const [frequent, setFrequent] = useState<FoodLite[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [recipes, setRecipes] = useState<RecipeLite[]>([]);
  const [comboSuggestions, setComboSuggestions] = useState<ComboSuggestion[]>([]);
  const [dismissedCombos, setDismissedCombos] = useState<string[]>([]);
  const [savingComboKey, setSavingComboKey] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [originalItemIds, setOriginalItemIds] = useState<string[]>([]);
  const [editMeta, setEditMeta] = useState<{ local_date: string; eaten_at: string; raw_input: string | null } | null>(null);
  const [loadingEdit, setLoadingEdit] = useState(Boolean(editId));
  const [editError, setEditError] = useState('');

  const recordingRef = useRef<Recording | null>(null);
  const mountedRef = useRef(true);
  const savingRef = useRef(false);

  async function refreshPendingAi() {
    try {
      const rows = await listPendingAi(undefined, 'meal');
      if (mountedRef.current) setPendingAi(rows);
    } catch { /* sin almacenamiento */ }
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      recordingRef.current?.cancel();
      recordingRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!editId) void refreshPendingAi();
  }, [editId]);

  useEffect(() => {
    const on = () => {
      setIsOnline(true);
      if (!editId) void processPendingAi().then(() => refreshPendingAi()).catch(() => undefined);
    };
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [editId]);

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
    if (editId) { setComboSuggestions([]); return; }
    let active = true;
    apiJson<ComboSuggestion[]>(`/api/recipes/suggestions?slot=${slot}`)
      .then((list) => { if (active) setComboSuggestions(Array.isArray(list) ? list : []); })
      .catch(() => { if (active) setComboSuggestions([]); });
    return () => { active = false; };
  }, [slot, editId]);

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
      setItems(detail.items.map((it) => {
        const src = sourceOf({ ...it, cal_factor: it.cal_factor ?? null }, detail.input_mode);
        // Un ajuste guardado parte otra vez de la estimación: Menos/Más siguen activos y se pueden deshacer.
        const base = src === 'ajuste' && (it.ai_grams ?? 0) > 0
          ? {
            base_grams: clampGrams(Math.round(it.ai_grams! * (it.cal_factor ?? 1))).grams,
            base_source: detail.input_mode === 'photo' ? ('foto' as const) : ('texto' as const),
          }
          : { base_grams: it.grams, base_source: src };
        return {
          key: it.id,
          mealItemId: it.id,
          name_es: it.name_es,
          food_id: it.food_id,
          recipe_id: it.recipe_id,
          grams: it.grams,
          ...base,
          ai_grams: it.ai_grams,
          ai_confidence: it.ai_confidence,
          cal_factor: it.cal_factor ?? null,
          grams_source: src,
          per100: per100From(it.nutrients, it.grams),
        };
      }));
      setLoadingEdit(false);
    })();
    return () => { active = false; };
  }, [editId]);

  useBackHandler(Boolean(creatingDraft), () => setCreatingDraft(null));

  /** Pide el análisis; si falla, avisa y devuelve null. Si mientras tanto cambió la foto o la lista, la respuesta se ignora. */
  async function requestParse(body: Record<string, unknown>): Promise<ParseRes | null> {
    const request = parseRequest.current;
    const stale = () => !mountedRef.current || request !== parseRequest.current;
    setBusy(true); setNote('');
    try {
      const r = await apiJson<ParseRes>('/api/meals/parse', { method: 'POST', body: JSON.stringify(body) });
      return stale() ? null : r;
    } catch (err) {
      if (stale()) return null;
      const status = (err as { status?: number }).status;
      setNote(status === 429 ? 'Llegaste al límite de interpretaciones de hoy. Usa Frecuentes o Buscar.'
        : 'La interpretación necesita conexión. Usa Frecuentes o Buscar.');
      return null;
    } finally { if (mountedRef.current) setBusy(false); }
  }

  /** Análisis nuevo: reemplaza la lista. */
  async function runParse(body: Record<string, unknown>, targetMode: 'text' | 'voice' | 'photo', notUnderstoodMsg: string) {
    setQuestion(null); setClarification(''); setClarifying(false);
    const r = await requestParse(body);
    if (!r) return;
    setNote(r.error === 'no_entendido' ? notUnderstoodMsg : calibratedNote(r));
    setItems(parsedItems(r).map((p) => fromParsed(p, targetMode)));
    setQuestion(r.question);
    setMode(targetMode);
    setAiRunId(r.ai_run_id ?? null);
    setPhotoKey(r.photo_key ?? null);
    setAnalyzedPhoto(targetMode === 'photo' ? String(body.image) : null);
  }

  async function finishRecording(rec: Recording) {
    if (recordingRef.current !== rec) return;
    recordingRef.current = null;
    setRecording(null);
    setTranscribing(true);
    try {
      const audio = await rec.stop();
      const r = await apiJson<{ text?: string; error?: string }>('/api/meals/transcribe', { method: 'POST', body: JSON.stringify({ audio }) });
      if (!mountedRef.current) return;
      if (r.text) { setText((cur) => `${cur.trim() ? cur.trim() + ' ' : ''}${r.text}`.slice(0, 500)); setViaVoice(true); }
      else setNote('No te entendimos. Intenta hablar más cerca del micrófono o escríbelo.');
    } catch (err) {
      if (!mountedRef.current) return;
      const status = (err as { status?: number }).status;
      setNote(status === 429 ? 'Llegaste al límite de usos de IA de hoy. Escríbelo o usa Frecuentes.' : 'Dictar necesita conexión. Escríbelo o usa Frecuentes.');
    } finally { if (mountedRef.current) setTranscribing(false); }
  }

  async function toggleVoice() {
    setNote('');
    if (recordingRef.current) {
      await finishRecording(recordingRef.current);
      return;
    }
    try {
      let autoStopped = false;
      let started: Recording | null = null;
      const rec = await startRecording(() => {
        if (started) void finishRecording(started);
        else autoStopped = true;
      });
      started = rec;
      if (!mountedRef.current) {
        rec.cancel();
        return;
      }
      recordingRef.current = rec;
      setRecording(rec);
      if (autoStopped) void finishRecording(rec);
    } catch {
      if (mountedRef.current) setNote('No pudimos usar el micrófono. Revisa el permiso del navegador o escríbelo.');
    }
  }

  async function interpret(e: Event) {
    e.preventDefault();
    if (!text.trim()) return;
    if (!isOnline) {
      const targetDate = queryDate() ?? todayLocal();
      try {
        await enqueuePendingAi({
          id: newId(),
          kind: 'meal',
          local_date: targetDate,
          slot,
          text: text.trim(),
          ...(method !== 'ninguno' ? { cooking_method: method } : {}),
        });
      } catch (err) {
        setNote(err instanceof PendingAiFullError ? err.message : 'No se pudo guardar para después.');
        return;
      }
      setText('');
      setNote('Guardado para analizar en cuanto vuelva la señal.');
      await refreshPendingAi();
      return;
    }
    await runParse(
      { text, slot, ...(method !== 'ninguno' ? { cooking_method: method } : {}) },
      viaVoice ? 'voice' : 'text',
      TEXT_NOT_UNDERSTOOD,
    );
  }

  /** Aclara el análisis anterior: se une con la lista y solo cambia algo si la respuesta trae alimentos. */
  async function answerQuestion(e: Event) {
    e.preventDefault();
    const answer = clarification.trim();
    if (!answer || busy) return;
    const isPhoto = mode === 'photo';
    const base = (isPhoto ? photoNote : text).trim();
    const combined = [base, answer].filter(Boolean).join('. ').slice(0, 500);
    const sent = items.filter((i) => i.name_es.trim()).slice(0, 30);
    const r = await requestParse({
      ...(isPhoto ? { image: photoDataUrl } : {}),
      text: combined,
      slot,
      refine: {
        previous_items: sent.map((i, ref) => ({ ref, name_es: i.name_es.trim().slice(0, 80), grams: Math.min(5000, Math.max(0, Math.round(i.grams))) })),
        correction: answer,
        ...(isPhoto ? { has_photo: Boolean(photoKey) } : {}),
      },
      ...(method !== 'ninguno' ? { cooking_method: method } : {}),
    });
    if (!r) return;
    // Normalmente la foto ya se guardó con el primer análisis y esta respuesta no trae otra.
    setPhotoKey((cur) => cur ?? r.photo_key ?? null);
    const parsed = parsedItems(r);
    if (parsed.length === 0) {
      setNote(isPhoto ? PHOTO_NOT_UNDERSTOOD : TEXT_NOT_UNDERSTOOD);
      return;
    }
    const next: RefinedItem[] = parsed.map((p) => ({ item: fromParsed(p, mode), ref: p.ref }));
    setItems((cur) => mergeRefined(cur, sent.map((i) => i.key), next, answer));
    if (isPhoto) setPhotoNote(combined); else setText(combined);
    setNote(calibratedNote(r));
    setQuestion(r.question);
    setClarification('');
    setClarifying(false);
    if (r.ai_run_id) setAiRunId(r.ai_run_id);
  }

  function changeItems(next: EditItem[]) {
    // Si el alimento por el que preguntamos ya no está o se cambió, la pregunta sobra.
    if (askedItem(question, items) && !askedItem(question, next)) setQuestion(null);
    setItems(next);
  }

  function onCameraPhoto(dataUrl: string) {
    parseRequest.current++;
    setNote(''); setPhotoKey(null); setAnalyzedPhoto(null); setPhotoDataUrl(dataUrl); setCameraMode(null); setTab('foto');
  }

  async function onBarcode(code: string) {
    setCameraMode(null);
    setNote('');
    setBarcodeInReview(null);
    try {
      const r = await apiJson<BarcodeLookup<FoodLite>>(`/api/foods/barcode/${encodeURIComponent(code)}`);
      if (r.status === 'found') { await cacheFoods([r.food]); add(r.food); }
      else if (r.status === 'draft') setCreatingDraft({ ...r.draft, barcode: code });
      else if (r.status === 'not_found') setCreatingDraft({ barcode: code });
      else setBarcodeInReview(code);
    } catch (err) {
      if ((err as { status?: number }).status != null) { setNote('No se pudo leer ese código.'); return; }
      const local = await localDb.foods.where('barcode').equals(code).first();
      if (local) add(local as unknown as FoodLite);
      else setNote('Escanear necesita conexión la primera vez.');
    }
  }

  async function onPickPhoto(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    parseRequest.current++;
    setCompressing(true); setNote(''); setPhotoKey(null); setAnalyzedPhoto(null);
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
    if (!isOnline) {
      const targetDate = queryDate() ?? todayLocal();
      const mime = photoDataUrl.match(/^data:([^;]+);/)?.[1] ?? 'image/webp';
      try {
        await enqueuePendingAi({
          id: newId(),
          kind: 'meal',
          local_date: targetDate,
          slot,
          ...(photoNote.trim() ? { text: photoNote.trim() } : {}),
          photo_data_url: photoDataUrl,
          photo_mime: mime,
          ...(method !== 'ninguno' ? { cooking_method: method } : {}),
        });
      } catch (err) {
        setNote(err instanceof PendingAiFullError ? err.message : 'No se pudo guardar para después.');
        return;
      }
      setPhotoDataUrl(null);
      setPhotoNote('');
      setPhotoKey(null);
      setNote('Guardado para analizar en cuanto vuelva la señal.');
      await refreshPendingAi();
      return;
    }
    await runParse(
      {
        image: photoDataUrl,
        ...(photoNote.trim() ? { text: photoNote.trim() } : {}),
        slot,
        ...(method !== 'ninguno' ? { cooking_method: method } : {}),
      },
      'photo',
      PHOTO_NOT_UNDERSTOOD,
    );
  }

  function reviewPendingAi(entry: PendingAiEntry) {
    const r = entry.result as ParseRes | undefined;
    if (!r) return;
    parseRequest.current++;
    setActivePendingId(entry.id);
    if (Object.hasOwn(SLOT_LABEL, entry.slot)) setSlot(entry.slot as Slot);
    if (entry.photo_data_url) {
      setPhotoDataUrl(entry.photo_data_url);
      setPhotoNote(entry.text ?? '');
      setMode('photo');
    } else {
      setText(entry.text ?? '');
      setMode('text');
    }
    if (entry.cooking_method && METHODS.includes(entry.cooking_method as (typeof METHODS)[number])) {
      setMethod(entry.cooking_method as (typeof METHODS)[number]);
    }
    const queuedMode = entry.photo_data_url ? 'photo' : 'text';
    setItems(parsedItems(r).map((p) => fromParsed(p, queuedMode)));
    setAnalyzedPhoto(entry.photo_data_url ?? null);
    setClarifying(false);
    setAiRunId(r.ai_run_id ?? null);
    setPhotoKey(r.photo_key ?? null);
    setQuestion(r.question ?? null);
    setClarification('');
    setNote(r.question ? '' : 'Revisa los alimentos detectados y guarda tu comida.');
  }

  async function retryPendingAi(entry: PendingAiEntry) {
    await updatePendingAi(entry.id, { status: 'pending', error: undefined });
    await refreshPendingAi();
    if (isOnline) {
      await processPendingAi().catch(() => undefined);
      await refreshPendingAi();
    }
  }

  async function discardPendingAi(id: string) {
    await deletePendingAi(id);
    if (activePendingId === id) setActivePendingId(null);
    await refreshPendingAi();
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
    parseRequest.current++;
    setItems(t.items.map((ti) => {
      if (ti.recipe_id) {
        const rec = recMap.get(ti.recipe_id);
        if (rec) return fromRecipe(rec, ti.grams);
      }
      // La plantilla trae el origen, la confianza y el factor: una comida estimada sigue estimada.
      const src = sourceOf({ grams: ti.grams, ai_grams: null, ai_confidence: ti.ai_confidence ?? null, cal_factor: ti.cal_factor, grams_source: ti.grams_source }, 'favorite');
      const carried = { ai_confidence: ti.ai_confidence ?? null, cal_factor: ti.cal_factor ?? null, grams_source: src, base_source: src };
      const f = ti.food_id ? cached.get(ti.food_id) : undefined;
      return f ? { ...fromFood(f, ti.grams), ...carried }
        : { key: crypto.randomUUID(), name_es: 'Ingrediente de receta', food_id: null, recipe_id: null, grams: ti.grams, base_grams: ti.grams, ai_grams: null, per100: null, flag: 'sin_coincidencia', ...carried };
    }));
    setQuestion(null); // Era de la lista anterior.
    setMode('favorite');
  }

  async function addRecipe(r: RecipeLite) {
    if (r.is_combo && r.items?.length) {
      const cached = new Map((await localDb.foods.toArray()).map((f) => [f.id, f as unknown as FoodLite]));
      const loose = r.items.map((i) => fromFood(cached.get(i.food_id)
        ?? ({ id: i.food_id, name_es: i.name_es, ...i.per100 } as FoodLite), i.grams));
      setItems((cur) => [...cur, ...loose]);
    } else setItems([...items, fromRecipe(r)]);
    if (mode !== 'text' && mode !== 'voice' && mode !== 'photo') setMode('favorite');
  }

  async function deleteRecipe(r: RecipeLite) {
    await remove('recipe', r.id);
    setRecipes((cur) => cur.filter((x) => x.id !== r.id));
    await syncNow().catch(() => undefined);
  }

  async function saveComboSuggestion(s: ComboSuggestion) {
    if (savingComboKey) return;
    setSavingComboKey(s.key);
    try {
      const recipeId = newId();
      const yieldG = Math.max(1, Math.round(s.items.reduce((acc, i) => acc + i.grams, 0)));
      await save('recipe', { id: recipeId, name: s.suggested_name, yield_g: yieldG, is_combo: 1 });
      for (const item of s.items) {
        await save('recipe_item', { id: newId(), recipe_id: recipeId, food_id: item.food_id, grams: item.grams });
      }
      await syncNow().catch(() => undefined);
      const local = await loadLocalRecipes().catch(() => []);
      if (!mountedRef.current) return;
      const created = local.find((r) => r.id === recipeId);
      if (created) {
        setRecipes((cur) => [created, ...cur.filter((r) => r.id !== created.id)]);
      } else {
        setRecipes((cur) => [
          {
            id: recipeId,
            name: s.suggested_name,
            yield_g: yieldG,
            is_combo: 1,
            per100: zeroNutrients(),
            items: s.items.map((i) => ({ id: newId(), food_id: i.food_id, name_es: i.name_es, grams: i.grams })),
          },
          ...cur,
        ]);
      }
      setComboSuggestions((cur) => cur.filter((c) => c.key !== s.key));
      setNote(`Combo "${s.suggested_name}" guardado. Ya puedes usarlo en Frecuentes o Repetir.`);
    } finally {
      if (mountedRef.current) setSavingComboKey(null);
    }
  }

  const add = (f: FoodLite) => { setItems([...items, fromFood(f)]); if (mode !== 'text' && mode !== 'voice' && mode !== 'photo') setMode('manual'); };
  const hasRecipeItem = items.some((i) => !!i.recipe_id);
  const blocked = items.length === 0 || items.some((i) => i.flag === 'sin_coincidencia' || (!i.food_id && !i.recipe_id));

  const photoIsAnalyzed = Boolean(photoDataUrl) && analyzedPhoto === photoDataUrl;
  const canClarifyPhoto = mode === 'photo' && !editId && photoIsAnalyzed;
  const openQuestion = mode === 'photo' && !photoIsAnalyzed ? null : question;

  async function submit() {
    if (savingRef.current || busy) return;
    if (!editId && !hasRecipeItem && asRecipe && !recipeName.trim()) {
      setRecipeError('Escribe un nombre para la receta.');
      return;
    }
    setRecipeError('');
    savingRef.current = true;
    setSaving(true);
    try {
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
          grams: i.grams, ai_grams: i.ai_grams, ai_confidence: i.ai_confidence, cal_factor: i.cal_factor ?? null, grams_source: i.grams_source ?? null,
          ai_name: i.ai_name ?? null, ai_food_id: i.ai_food_id ?? null, ...itemNutrients(i),
        });
      }

      if (!editId && !hasRecipeItem && asRecipe && recipeName.trim()) {
        const recipeId = newId();
        // El rendimiento es la suma de gramos: nadie tiene que pesar la olla.
        await save('recipe', {
          id: recipeId, name: recipeName.trim(), yield_g: items.reduce((s, i) => s + i.grams, 0),
          ...(asCombo ? { is_combo: 1 } : {}),
        });
        for (const i of items) {
          if (i.food_id) await save('recipe_item', { id: newId(), recipe_id: recipeId, food_id: i.food_id, grams: i.grams });
        }
      }

      if (activePendingId) {
        await deletePendingAi(activePendingId);
        setActivePendingId(null);
        await refreshPendingAi();
      }

      await syncNow().catch(() => undefined);
      onDone();
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }

  const tabs: [Tab, string][] = [['texto', 'Escribir'], ['foto', 'Foto'], ['repetir', 'Repetir'], ['frecuentes', 'Frecuentes'], ['buscar', 'Buscar']];
  const tabIndex = Math.max(0, tabs.findIndex(([t]) => t === tab));
  const d = queryDate();
  const backHref = d ? `/?date=${d}` : '/';
  const methodLabel = method === 'ninguno' ? null : method[0].toUpperCase() + method.slice(1);
  const savedComboSigs = new Set(
    recipes.map((r) => comboFoodSignature((r.items ?? []).map((i) => i.food_id))).filter(Boolean),
  );
  const topComboSuggestion = !editId
    ? comboSuggestions.find(
        (s) => !dismissedCombos.includes(s.key) && !savedComboSigs.has(comboFoodSignature(s.items.map((i) => i.food_id))),
      ) ?? null
    : null;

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
  if (editError) {
    return (
      <main class="screen-enter">
        <header class="subbar">
          <button type="button" class="back-btn" onClick={() => navigateBack(backHref)} aria-label="Volver"><IconBack size={20} /></button>
          <div class="subbar-title">
            <h1>Editar comida</h1>
          </div>
        </header>
        <p class="error">{editError}</p>
      </main>
    );
  }
  if (creatingDraft) {
    return (
      <main class="screen-enter">
        <header class="subbar">
          <button type="button" class="back-btn" onClick={() => setCreatingDraft(null)} aria-label="Volver"><IconBack size={20} /></button>
          <div class="subbar-title">
            <h1>{editId ? 'Editar comida' : 'Nueva comida'}</h1>
          </div>
        </header>
        <NuevoAlimento
          initialDraft={creatingDraft}
          onCreated={(f) => { setCreatingDraft(null); add(f); }}
          onCancel={() => setCreatingDraft(null)}
        />
      </main>
    );
  }

  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={() => navigateBack(backHref)} aria-label="Volver"><IconBack size={20} /></button>
        <div class="subbar-title">
          <h1>{editId ? 'Editar comida' : 'Nueva comida'}</h1>
        </div>
      </header>

      {cameraMode === 'photo' && <Camara mode="photo" maxDim={1024} onPhoto={onCameraPhoto} onClose={() => setCameraMode(null)} />}
      {cameraMode === 'scan' && <Camara mode="scan" onCode={(c) => void onBarcode(c)} onClose={() => setCameraMode(null)} />}

      {!editId && pendingAi.length > 0 && (
        <section class="card" aria-label="Pendientes de análisis">
          <div class="section-head">
            <h2>Pendientes de análisis</h2>
          </div>
          <ul class="hits">
            {pendingAi.map((entry) => (
              <li key={entry.id} class="recipe-row">
                <div>
                  <strong>{entry.text || 'Foto de comida'}</strong>{' '}
                  <span class="muted">· {SLOT_LABEL[entry.slot as Slot] ?? entry.slot}</span>
                  <div class="muted">
                    {entry.status === 'pending' && 'Pendiente de conexión'}
                    {entry.status === 'processing' && 'Analizando…'}
                    {entry.status === 'ready' && 'Lista para confirmar'}
                    {entry.status === 'error' && (entry.error || 'No se pudo analizar')}
                  </div>
                </div>
                <div class="chips">
                  {entry.status === 'ready' && (
                    <button type="button" class="btn primary" onClick={() => reviewPendingAi(entry)}>Revisar y guardar</button>
                  )}
                  {entry.status === 'error' && (
                    <button type="button" class="btn" onClick={() => void retryPendingAi(entry)}>Reintentar</button>
                  )}
                  <button type="button" class="link alert" onClick={() => void discardPendingAi(entry.id)}>Descartar</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section class="card">
        <label for="slot">Horario</label>
        <select id="slot" value={slot} onChange={(e) => setSlot((e.target as HTMLSelectElement).value as Slot)}>
          {(Object.keys(SLOT_LABEL) as Slot[]).map((s) => <option value={s}>{SLOT_LABEL[s]}</option>)}
        </select>
      </section>

      {topComboSuggestion && (
        <section class="card" aria-label="Combo sugerido">
          <div class="recipe-row">
            <div>
              <strong>{topComboSuggestion.suggested_name}</strong>{' '}
              <span class="muted">· {topComboSuggestion.count} veces en {SLOT_LABEL[slot].toLowerCase()}</span>
            </div>
            <div class="chips">
              <button
                type="button"
                class="btn"
                disabled={savingComboKey !== null}
                onClick={() => void saveComboSuggestion(topComboSuggestion)}
              >
                {savingComboKey === topComboSuggestion.key ? 'Guardando…' : 'Guardar como combo'}
              </button>
              <button
                type="button"
                class="link"
                onClick={() => setDismissedCombos((cur) => [...cur, topComboSuggestion.key])}
              >
                Ahora no
              </button>
            </div>
          </div>
        </section>
      )}

      <div class="tabs" role="tablist" style={{ '--tab-count': tabs.length } as any}>
        <span class="tab-indicator" aria-hidden="true" style={{ transform: `translateX(${tabIndex * 100}%)` }} />
        {tabs.map(([t, l]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} class={tab === t ? 'tab on' : 'tab'} onClick={() => setTab(t)}>{l}</button>
        ))}
      </div>

      {tab === 'texto' && (
        <div key="texto" class="card tab-panel">
          <form onSubmit={interpret}>
            {!isOnline && <p class="banner offline"><IconWifiOff size={18} /><span>Sin conexión. Puedes guardarlo para analizar en cuanto vuelva la señal, o usar Repetir, Frecuentes o Buscar.</span></p>}
            <label for="meal-text">¿Qué comiste?</label>
            <textarea id="meal-text" rows={3} maxLength={500} value={text} placeholder="3 huevos revueltos con espinaca, 2 tortillas y café"
              onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
            <div class="chips" role="group" aria-label="Entrada rápida">
              {voiceSupported() && (
                <button type="button" class={recording ? 'btn voice-btn recording' : 'btn voice-btn'} disabled={!isOnline || busy || transcribing}
                  aria-pressed={!!recording} onClick={() => void toggleVoice()}>
                  <span aria-hidden="true">{recording ? '⏹' : '🎙️'}</span>
                  <span>{recording ? 'Detener' : transcribing ? 'Transcribiendo…' : 'Dictar'}</span>
                </button>
              )}
              <button type="button" class="btn" disabled={busy || compressing} onClick={() => setCameraMode('photo')}>
                <span aria-hidden="true">📷</span> <span>Foto</span>
              </button>
              <button type="button" class="btn" disabled={busy} onClick={() => setCameraMode('scan')}>
                <span aria-hidden="true">🏷️</span> <span>Código de barras</span>
              </button>
            </div>
            <details class="more" open={method !== 'ninguno'}>
              <summary>{methodLabel ? `Cómo se cocinó: ${methodLabel}` : 'Cómo se cocinó (opcional)'}</summary>
              <label for="method">Cómo se cocinó</label>
              <select id="method" value={method} onChange={(e) => setMethod((e.target as HTMLSelectElement).value as typeof method)}>
                {METHODS.map((m) => <option value={m}>{m === 'ninguno' ? 'No sé / varios' : m[0].toUpperCase() + m.slice(1)}</option>)}
              </select>
            </details>
            <button class="btn primary full" disabled={busy || !text.trim()}>
              {busy ? 'Interpretando…' : !isOnline ? 'Guardar para analizar después' : 'Interpretar'}
            </button>
          </form>
        </div>
      )}
      {tab === 'foto' && (
        <div key="foto" class="card tab-panel">
          <form onSubmit={analyzePhoto}>
            {!isOnline && <p class="banner offline"><IconWifiOff size={18} /><span>Sin conexión. Puedes guardarlo para analizar en cuanto vuelva la señal, o usar Repetir, Frecuentes o Buscar.</span></p>}
            <div class="photo-drop">
              <div class="photo-drop-head">
                <IconCamera size={20} />
                <span>Foto de tu comida</span>
              </div>
              <button type="button" class="btn full" onClick={() => setCameraMode('photo')}>Tomar foto</button>
              <label for="meal-photo">Elegir de galería</label>
              <input id="meal-photo" aria-label="Foto de tu comida" type="file" accept="image/*" onChange={onPickPhoto} />
            </div>
            {photoDataUrl && (
              <div class="photo-preview">
                <img src={photoDataUrl} alt="Vista previa de la comida" />
                <button type="button" class="link alert" onClick={() => { parseRequest.current++; setPhotoDataUrl(null); setPhotoKey(null); setAnalyzedPhoto(null); }}>Quitar foto</button>
              </div>
            )}
            <label for="photo-note">Nota opcional</label>
            <input id="photo-note" maxLength={500} value={photoNote} placeholder="Ej. es atún, sin aceite"
              onInput={(e) => setPhotoNote((e.target as HTMLInputElement).value)} />
            <details class="more" open={method !== 'ninguno'}>
              <summary>{methodLabel ? `Cómo se cocinó: ${methodLabel}` : 'Cómo se cocinó (opcional)'}</summary>
              <label for="photo-method">Cómo se cocinó</label>
              <select id="photo-method" value={method} onChange={(e) => setMethod((e.target as HTMLSelectElement).value as typeof method)}>
                {METHODS.map((m) => <option value={m}>{m === 'ninguno' ? 'No sé / varios' : m[0].toUpperCase() + m.slice(1)}</option>)}
              </select>
            </details>
            <button class="btn primary full" disabled={busy || compressing || !photoDataUrl}>
              {compressing ? 'Preparando foto…' : busy ? 'Analizando…' : !isOnline ? 'Guardar para analizar después' : 'Analizar foto'}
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
                <button type="button" class="hit" onClick={() => void addRecipe(r)}>
                  {r.name}{r.is_combo ? ' · combo' : ''} <span class="muted num">({Math.round(r.yield_g)} g · {Math.round((r.per100.kcal * r.yield_g) / 100)} kcal)</span>
                </button>
                <button type="button" class="link alert" aria-label={`Eliminar receta ${r.name}`} onClick={() => void deleteRecipe(r)}>Eliminar</button>
              </li>
            ))}</ul>
          )}
        </div>
      )}
      {tab === 'frecuentes' && (
        <div key="frecuentes" class="card tab-panel">
          {recipes.some((r) => r.is_combo) && (
            <div class="chips" aria-label="Combos">
              {recipes.filter((r) => r.is_combo).map((r) => <button key={r.id} type="button" class="chip" onClick={() => void addRecipe(r)}>+ {r.name}</button>)}
            </div>
          )}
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

      {barcodeInReview && (
        <section class="card" role="status">
          <p class="muted">Este producto está en revisión. Puedes capturar el tuyo mientras.</p>
          <button type="button" class="btn" onClick={() => { setCreatingDraft({ barcode: barcodeInReview }); setBarcodeInReview(null); }}>Crear alimento</button>
        </section>
      )}
      {note && <p class="banner" role="status">{note}</p>}
      {canClarifyPhoto && !openQuestion && !clarifying && (
        <button type="button" class="link" onClick={() => setClarifying(true)}>¿Algo no es correcto?</button>
      )}
      {(openQuestion || (canClarifyPhoto && clarifying)) && (
        <form class="card" onSubmit={answerQuestion} aria-label="Aclaración">
          {openQuestion && <p class="banner" role="status">{openQuestion}</p>}
          <label for="clarify-input">Responder aclaración</label>
          <div class="search-row">
            <input
              id="clarify-input"
              maxLength={200}
              value={clarification}
              placeholder="Ej. es atún"
              onInput={(e) => setClarification((e.target as HTMLInputElement).value)}
            />
            <button class="btn primary" disabled={!isOnline || busy || !clarification.trim()}>
              {busy ? 'Enviando…' : 'Enviar'}
            </button>
          </div>
          {openQuestion && (
            <button type="button" class="link" disabled={busy} onClick={() => { setQuestion(null); setClarification(''); }}>
              {askedItem(openQuestion, items) ? 'Está bien' : 'Omitir'}
            </button>
          )}
        </form>
      )}
      {items.length > 0 && <ItemEditor items={items} onChange={changeItems} disabled={busy} />}
      {items.length > 0 && (
        <section class="card">
          {!editId && !hasRecipeItem && (
            <>
              <div class="choices">
                <label>
                  <input
                    type="checkbox"
                    checked={asRecipe}
                    onChange={(e) => {
                      const checked = (e.target as HTMLInputElement).checked;
                      setAsRecipe(checked);
                      if (!checked) setRecipeError('');
                    }}
                  />
                  Guardar también como receta
                </label>
                {asRecipe && (
                  <label>
                    <input type="checkbox" checked={asCombo} onChange={(e) => setAsCombo((e.target as HTMLInputElement).checked)} />
                    Es un combo (al usarlo, sus alimentos se agregan sueltos)
                  </label>
                )}
              </div>
              {asRecipe && (
                <>
                  <label for="recipe-name">Nombre de la receta</label>
                  <input
                    id="recipe-name"
                    value={recipeName}
                    onInput={(e) => {
                      setRecipeName((e.target as HTMLInputElement).value);
                      if (recipeError) setRecipeError('');
                    }}
                  />
                  {recipeError && <p class="error" role="alert">{recipeError}</p>}
                </>
              )}
            </>
          )}
          <button type="button" class="btn primary full" disabled={blocked || saving || busy} onClick={submit}>
            {saving ? 'Guardando…' : editId ? 'Guardar cambios' : 'Guardar comida'}
          </button>
        </section>
      )}
    </main>
  );
}
