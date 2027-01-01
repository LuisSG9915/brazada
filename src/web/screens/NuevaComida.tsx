import { aiBlockedMessage } from '../ai-blocked';
import { useEffect, useRef, useState } from 'preact/hooks';
import { takeMealPhoto } from '../photo-handoff';
import { recordAiFeedback } from '../ai-feedback';
import { setCelebration } from '../celebrate';
import { apiJson } from '../api';
import { voiceSupported } from '../voice';
import { useVoiceInput } from '../voice-input';
import {
  deletePendingAi,
  enqueuePendingAi,
  listPendingAi,
  localDb,
  PendingAiFullError,
  remove,
  save,
  updatePendingAi,
  type PendingAiEntry,
} from '../db/local';
import { processPendingAi, syncNow } from '../db/sync';
import { syncWithin } from '../db/sync-wait';
import { newId } from '../../shared/ids';
import { addDays, isoForLocalDate } from '../../shared/dates';
import { clampGrams, zeroNutrients } from '../../shared/nutrition';
import { comboFoodSignature, type ComboSuggestion } from '../../shared/combos';
import type { BarcodeLookup, FoodDraft } from '../../shared/foods-api';
import {
  ItemEditor,
  fromFood,
  fromRecipe,
  itemNutrients,
  per100From,
  type EditItem,
  type RecipeLite,
} from '../components/ItemEditor';
import { mergeRefined, correctionNeedsPhoto, type RefinedItem } from '../refine-merge';
import { FoodSearch, cacheFoods, type FoodLite } from '../components/FoodSearch';
import { useActionToast } from '../components/ActionToast';
import { IconBack, IconBarcode, IconCamera, IconMic, IconWifiOff } from '../components/Icons';
import { SLOT_LABEL, type Slot } from '../slots';
import { getUserTz, queryDate, todayLocal } from '../today';
import { compressMealPhoto } from '../image';
import { Camara } from '../components/Camara';
import { NuevoAlimento } from '../components/NuevoAlimento';
import { navigateBack, useBackHandler } from '../back';
import { uxFirstMeal, uxMealSaved } from '../ux';
import {
  METHODS,
  PHOTO_NOT_UNDERSTOOD,
  TEXT_NOT_UNDERSTOOD,
  askedItem,
  calibratedNote,
  fromParsed,
  initialSlot,
  loadLocalMeal,
  loadLocalRecipes,
  parsedItems,
  sourceOf,
  type MealDetail,
  type ParseRes,
  type Tab,
  type Template,
} from '../meal-model';
import { PendingAiCard } from '../components/PendingAiCard';
import { ComboSuggestionCard } from '../components/ComboSuggestionCard';
import { RepeatTab } from '../components/RepeatTab';
import { FrequentTab } from '../components/FrequentTab';
import { CookingMethodPicker } from '../components/CookingMethodPicker';

/**
 * Lee `?captura=foto|voz` y lo quita de la URL en el mismo paso, antes de que la cámara apile su
 * propia entrada de historial: así no se reabre al recargar ni al volver.
 */
function takeCaptureParam(): 'foto' | 'voz' | null {
  const url = new URL(location.href);
  const value = url.searchParams.get('captura');
  if (value == null) return null;
  url.searchParams.delete('captura');
  history.replaceState(history.state, '', `${url.pathname}${url.search}`);
  return value === 'foto' || value === 'voz' ? value : null;
}

/** Lo escrito y aún no guardado: volver atrás o cerrar la app no lo borra. Se quita al guardar y al cerrar sesión. */
const DRAFT_KEY = 'brazada.meal_draft';
function readDraft(): string {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as { text?: unknown; date?: unknown } | null;
    return d && typeof d.text === 'string' && d.date === (queryDate() ?? todayLocal()) ? d.text.slice(0, 500) : '';
  } catch {
    return '';
  }
}
function writeDraft(text: string): void {
  try {
    if (text.trim()) localStorage.setItem(DRAFT_KEY, JSON.stringify({ text, date: queryDate() ?? todayLocal() }));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* sin almacenamiento */
  }
}

export function NuevaComida({ onDone = () => {}, editId }: { onDone?: () => void; editId?: string }) {
  const [slot, setSlot] = useState<Slot>(initialSlot);
  const [capture] = useState(() => (editId ? null : takeCaptureParam()));
  /** Foto que llegó desde «Compartir»: se abre en su pestaña y se analiza al entrar. */
  const [sharedPhoto] = useState(() => (editId ? null : takeMealPhoto()));
  const [tab, setTab] = useState<Tab>(editId ? 'buscar' : capture === 'foto' || sharedPhoto ? 'foto' : 'texto');
  const [text, setText] = useState(() => (editId ? '' : readDraft()));
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(sharedPhoto);
  const [photoNote, setPhotoNote] = useState('');
  const [cameraMode, setCameraMode] = useState<'photo' | 'scan' | null>(capture === 'foto' ? 'photo' : null);
  const [creatingDraft, setCreatingDraft] = useState<FoodDraft | null>(null);
  const [barcodeInReview, setBarcodeInReview] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [method, setMethod] = useState<(typeof METHODS)[number]>('ninguno');
  const [items, setItems] = useState<EditItem[]>([]);
  const toast = useActionToast();
  const [mode, setMode] = useState<'text' | 'voice' | 'photo' | 'favorite' | 'manual'>('manual');
  const [viaVoice, setViaVoice] = useState(false);
  const [aiRunId, setAiRunId] = useState<string | null>(null);
  const [aiOk, setAiOk] = useState<boolean | null>(null);
  useEffect(() => {
    setAiOk(null);
  }, [aiRunId]);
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
  const [editMeta, setEditMeta] = useState<{ local_date: string; eaten_at: string; raw_input: string | null } | null>(
    null,
  );
  const [loadingEdit, setLoadingEdit] = useState(Boolean(editId));
  const [editError, setEditError] = useState('');

  /** Para contar cuánto toma registrar, si la persona lo aceptó. */
  const openedAt = useRef(Date.now());
  const mountedRef = useRef(true);
  const savingRef = useRef(false);
  // Dictado: graba, transcribe y entrega el texto en el campo; los errores van a la nota.
  const {
    recording,
    transcribing,
    toggleVoice: toggleVoiceRaw,
  } = useVoiceInput((t) => {
    setText((cur) => {
      const next = `${cur.trim() ? cur.trim() + ' ' : ''}${t}`.slice(0, 500);
      if (!editId) writeDraft(next);
      return next;
    });
    setViaVoice(true);
  }, setNote);
  /** Dictar empieza limpiando la nota anterior. */
  const toggleVoice = () => {
    setNote('');
    void toggleVoiceRaw();
  };

  async function refreshPendingAi() {
    try {
      const rows = await listPendingAi(undefined, 'meal');
      if (mountedRef.current) setPendingAi(rows);
    } catch {
      /* sin almacenamiento */
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // "Dictar comida": el foco queda en el botón de dictado; grabar siempre lo decide la persona.
  const textFormRef = useRef<HTMLFormElement | null>(null);
  useEffect(() => {
    if (capture === 'voz')
      textFormRef.current?.querySelector<HTMLElement>('.voice-btn:not([disabled]), textarea')?.focus();
  }, [capture]);

  useEffect(() => {
    if (!editId) void refreshPendingAi();
  }, [editId]);

  useEffect(() => {
    const on = () => {
      setIsOnline(true);
      if (!editId)
        void processPendingAi()
          .then(() => refreshPendingAi())
          .catch(() => undefined);
    };
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [editId]);

  useEffect(() => {
    apiJson<FoodLite[]>('/api/foods/frequent')
      .then(async (f) => {
        setFrequent(f);
        await cacheFoods(f);
      })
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
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    apiJson<Template[]>(`/api/meals/templates?slot=${slot}`)
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, [slot]);

  useEffect(() => {
    if (editId) {
      setComboSuggestions([]);
      return;
    }
    let active = true;
    apiJson<ComboSuggestion[]>(`/api/recipes/suggestions?slot=${slot}`)
      .then((list) => {
        if (active) setComboSuggestions(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (active) setComboSuggestions([]);
      });
    return () => {
      active = false;
    };
  }, [slot, editId]);

  useEffect(() => {
    if (!editId) return;
    let active = true;
    setLoadingEdit(true);
    setEditError('');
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
      setMethod(
        (METHODS.includes(detail.cooking_method as (typeof METHODS)[number])
          ? detail.cooking_method
          : 'ninguno') as (typeof METHODS)[number],
      );
      setMode(detail.input_mode || 'manual');
      setPhotoKey(detail.photo_key);
      setAiRunId(detail.ai_run_id);
      if ((detail.input_mode === 'text' || detail.input_mode === 'voice') && detail.raw_input)
        setText(detail.raw_input);
      if (detail.input_mode === 'photo' && detail.raw_input) setPhotoNote(detail.raw_input);
      setEditMeta({ local_date: detail.local_date, eaten_at: detail.eaten_at, raw_input: detail.raw_input });
      setOriginalItemIds(detail.items.map((i) => i.id));
      setItems(
        detail.items.map((it) => {
          const src = sourceOf({ ...it, cal_factor: it.cal_factor ?? null }, detail.input_mode);
          // Un ajuste guardado parte otra vez de la estimación: Menos/Más siguen activos y se pueden deshacer.
          const base =
            src === 'ajuste' && (it.ai_grams ?? 0) > 0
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
        }),
      );
      setLoadingEdit(false);
    })();
    return () => {
      active = false;
    };
  }, [editId]);

  useBackHandler(Boolean(creatingDraft), () => setCreatingDraft(null));

  /** Pide el análisis; si falla, avisa y devuelve null. Si mientras tanto cambió la foto o la lista, la respuesta se ignora. */
  async function requestParse(body: Record<string, unknown>): Promise<ParseRes | null> {
    const request = parseRequest.current;
    const stale = () => !mountedRef.current || request !== parseRequest.current;
    setBusy(true);
    setNote('');
    try {
      const r = await apiJson<ParseRes>('/api/meals/parse', { method: 'POST', body: JSON.stringify(body) });
      return stale() ? null : r;
    } catch (err) {
      if (stale()) return null;
      const status = (err as { status?: number }).status;
      setNote(
        aiBlockedMessage(err) ??
          (status === 429
            ? 'Llegaste al límite de interpretaciones de hoy. Usa Frecuentes o Buscar.'
            : 'La interpretación necesita conexión. Usa Frecuentes o Buscar.'),
      );
      return null;
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  /** Análisis nuevo: reemplaza la lista. */
  async function runParse(
    body: Record<string, unknown>,
    targetMode: 'text' | 'voice' | 'photo',
    notUnderstoodMsg: string,
  ) {
    setQuestion(null);
    setClarification('');
    setClarifying(false);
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
      writeDraft('');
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
    // Una aclaración solo de cantidades no necesita la foto: no se reenvía al modelo.
    const withPhoto =
      isPhoto &&
      correctionNeedsPhoto(
        answer,
        sent.map((i) => i.name_es),
      );
    const r = await requestParse({
      ...(withPhoto ? { image: photoDataUrl } : {}),
      text: combined,
      slot,
      refine: {
        previous_items: sent.map((i, ref) => ({
          ref,
          name_es: i.name_es.trim().slice(0, 80),
          grams: Math.min(5000, Math.max(0, Math.round(i.grams))),
        })),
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
    setItems((cur) =>
      mergeRefined(
        cur,
        sent.map((i) => i.key),
        next,
        answer,
      ),
    );
    if (isPhoto) setPhotoNote(combined);
    else setText(combined);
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
    setNote('');
    setPhotoKey(null);
    setAnalyzedPhoto(null);
    setPhotoDataUrl(dataUrl);
    setCameraMode(null);
    setTab('foto');
    // Con alimentos en la lista no se analiza solo: el resultado los reemplazaría.
    if (isOnline && items.length === 0) void parsePhoto(dataUrl);
  }

  /** Recibe la foto como argumento: recién tomada, el estado todavía no la tiene. */
  function parsePhoto(image: string) {
    return runParse(
      {
        image,
        ...(photoNote.trim() ? { text: photoNote.trim() } : {}),
        slot,
        ...(method !== 'ninguno' ? { cooking_method: method } : {}),
      },
      'photo',
      PHOTO_NOT_UNDERSTOOD,
    );
  }

  useEffect(() => {
    if (sharedPhoto) void parsePhoto(sharedPhoto);
  }, []);

  async function onBarcode(code: string) {
    setCameraMode(null);
    setNote('');
    setBarcodeInReview(null);
    try {
      const r = await apiJson<BarcodeLookup<FoodLite>>(`/api/foods/barcode/${encodeURIComponent(code)}`);
      if (r.status === 'found') {
        await cacheFoods([r.food]);
        add(r.food);
      } else if (r.status === 'draft') setCreatingDraft({ ...r.draft, barcode: code });
      else if (r.status === 'not_found') setCreatingDraft({ barcode: code });
      else setBarcodeInReview(code);
    } catch (err) {
      if ((err as { status?: number }).status != null) {
        setNote('No se pudo leer ese código.');
        return;
      }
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
    setCompressing(true);
    setNote('');
    setPhotoKey(null);
    setAnalyzedPhoto(null);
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
    await parsePhoto(photoDataUrl);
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
      uxFirstMeal();
      await syncWithin();
      onDone();
    } catch (err) {
      setNote(
        (err as { status?: number }).status === 404
          ? `Ayer no registraste ${SLOT_LABEL[slot].toLowerCase()}.`
          : 'Repetir necesita conexión.',
      );
    }
  }

  async function useTemplate(t: Template) {
    const cached = new Map((await localDb.foods.toArray()).map((f) => [f.id, f as unknown as FoodLite]));
    const sent = t.items.flatMap((i) => (i.food ? [i.food] : []));
    for (const f of sent) cached.set(f.id, f);
    await cacheFoods(sent).catch(() => undefined);
    const recMap = new Map(recipes.map((r) => [r.id, r]));
    parseRequest.current++;
    setItems(
      t.items.map((ti) => {
        if (ti.recipe_id) {
          const rec = recMap.get(ti.recipe_id);
          if (rec) return fromRecipe(rec, ti.grams);
        }
        // La plantilla trae el origen, la confianza y el factor: una comida estimada sigue estimada.
        const src = sourceOf(
          {
            grams: ti.grams,
            ai_grams: null,
            ai_confidence: ti.ai_confidence ?? null,
            cal_factor: ti.cal_factor,
            grams_source: ti.grams_source,
          },
          'favorite',
        );
        const carried = {
          ai_confidence: ti.ai_confidence ?? null,
          cal_factor: ti.cal_factor ?? null,
          grams_source: src,
          base_source: src,
        };
        const f = ti.food_id ? cached.get(ti.food_id) : undefined;
        return f
          ? { ...fromFood(f, ti.grams), ...carried }
          : {
              key: crypto.randomUUID(),
              name_es: 'Ingrediente de receta',
              food_id: null,
              recipe_id: null,
              grams: ti.grams,
              base_grams: ti.grams,
              ai_grams: null,
              per100: null,
              flag: 'sin_coincidencia',
              ...carried,
            };
      }),
    );
    setQuestion(null); // Era de la lista anterior.
    setMode('favorite');
  }

  async function addRecipe(r: RecipeLite) {
    if (r.is_combo && r.items?.length) {
      const cached = new Map((await localDb.foods.toArray()).map((f) => [f.id, f as unknown as FoodLite]));
      const loose = r.items.map((i) =>
        fromFood(cached.get(i.food_id) ?? ({ id: i.food_id, name_es: i.name_es, ...i.per100 } as FoodLite), i.grams),
      );
      setItems((cur) => [...cur, ...loose]);
    } else setItems([...items, fromRecipe(r)]);
    if (mode !== 'text' && mode !== 'voice' && mode !== 'photo') setMode('favorite');
  }

  async function deleteRecipe(r: RecipeLite) {
    await remove('recipe', r.id);
    setRecipes((cur) => cur.filter((x) => x.id !== r.id));
    void syncNow().catch(() => undefined);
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
      await syncWithin();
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

  const add = (f: FoodLite) => {
    const added = fromFood(f);
    setItems([...items, added]);
    // La lista de la comida puede quedar fuera de la vista: sin aviso se agrega dos veces sin querer.
    const times = items.filter((i) => i.food_id === added.food_id).length + 1;
    toast.show(`Agregado: ${added.name_es}${times > 1 ? ` (${times} en esta comida)` : ''}`);
    if (mode !== 'text' && mode !== 'voice' && mode !== 'photo') setMode('manual');
  };
  const hasRecipeItem = items.some((i) => !!i.recipe_id);
  const blocked =
    items.length === 0 || items.some((i) => i.flag === 'sin_coincidencia' || (!i.food_id && !i.recipe_id));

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
      const eatenAt = editMeta
        ? editMeta.eaten_at
        : isToday
          ? new Date().toISOString()
          : isoForLocalDate(targetDate, getUserTz());
      const mealId = editId ?? newId();
      const rawInput =
        mode === 'text' || mode === 'voice'
          ? text || editMeta?.raw_input || null
          : mode === 'photo' && photoNote.trim()
            ? photoNote.trim()
            : (editMeta?.raw_input ?? null);

      // Todo o nada: un fallo a la mitad no deja una comida incompleta que se duplique al reintentar.
      await localDb.transaction(
        'rw',
        [
          localDb.table('meal'),
          localDb.table('meal_item'),
          localDb.table('recipe'),
          localDb.table('recipe_item'),
          localDb.outbox,
        ],
        async () => {
          await save('meal', {
            id: mealId,
            local_date: targetDate,
            eaten_at: eatenAt,
            slot,
            input_mode: mode,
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
              id: i.mealItemId ?? newId(),
              meal_id: mealId,
              food_id: i.food_id ?? null,
              recipe_id: i.recipe_id ?? null,
              grams: i.grams,
              ai_grams: i.ai_grams,
              ai_confidence: i.ai_confidence,
              cal_factor: i.cal_factor ?? null,
              grams_source: i.grams_source ?? null,
              ai_name: i.ai_name ?? null,
              ai_food_id: i.ai_food_id ?? null,
              ...itemNutrients(i),
            });
          }

          if (!editId && !hasRecipeItem && asRecipe && recipeName.trim()) {
            const recipeId = newId();
            // El rendimiento es la suma de gramos: nadie tiene que pesar la olla.
            await save('recipe', {
              id: recipeId,
              name: recipeName.trim(),
              yield_g: items.reduce((s, i) => s + i.grams, 0),
              ...(asCombo ? { is_combo: 1 } : {}),
            });
            for (const i of items) {
              if (i.food_id)
                await save('recipe_item', { id: newId(), recipe_id: recipeId, food_id: i.food_id, grams: i.grams });
            }
          }
        },
      );

      if (!editId) {
        uxFirstMeal();
        // Una captura guardada antes sin señal no mide el registro de ahora.
        if (!activePendingId) uxMealSaved(mode, Date.now() - openedAt.current);
      }
      if (activePendingId) {
        await deletePendingAi(activePendingId);
        setActivePendingId(null);
        await refreshPendingAi();
      }

      void syncNow().catch(() => undefined);
      if (!editId) writeDraft('');
      setCelebration('meal');
      onDone();
    } catch {
      if (mountedRef.current) setNote('No se pudo guardar en el teléfono. Inténtalo de nuevo.');
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }

  const tabs: [Tab, string][] = [
    ['texto', 'Escribir'],
    ['foto', 'Foto'],
    ['repetir', 'Repetir'],
    ['frecuentes', 'Frecuentes'],
    ['buscar', 'Buscar'],
  ];
  const d = queryDate();
  const backHref = d ? `/?date=${d}` : '/';
  const savedComboSigs = new Set(
    recipes.map((r) => comboFoodSignature((r.items ?? []).map((i) => i.food_id))).filter(Boolean),
  );
  const topComboSuggestion = !editId
    ? (comboSuggestions.find(
        (s) =>
          !dismissedCombos.includes(s.key) && !savedComboSigs.has(comboFoodSignature(s.items.map((i) => i.food_id))),
      ) ?? null)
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
          <button type="button" class="back-btn" onClick={() => navigateBack(backHref)} aria-label="Volver">
            <IconBack size={20} />
          </button>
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
          <button type="button" class="back-btn" onClick={() => setCreatingDraft(null)} aria-label="Volver">
            <IconBack size={20} />
          </button>
          <div class="subbar-title">
            <h1>{editId ? 'Editar comida' : 'Nueva comida'}</h1>
          </div>
        </header>
        <NuevoAlimento
          initialDraft={creatingDraft}
          onCreated={(f) => {
            setCreatingDraft(null);
            add(f);
          }}
          onCancel={() => setCreatingDraft(null)}
        />
      </main>
    );
  }

  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={() => navigateBack(backHref)} aria-label="Volver">
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>{editId ? 'Editar comida' : 'Nueva comida'}</h1>
        </div>
      </header>

      {cameraMode === 'photo' && (
        <Camara mode="photo" maxDim={1024} onPhoto={onCameraPhoto} onClose={() => setCameraMode(null)} />
      )}
      {cameraMode === 'scan' && (
        <Camara mode="scan" onCode={(c) => void onBarcode(c)} onClose={() => setCameraMode(null)} />
      )}

      {!editId && (
        <PendingAiCard
          entries={pendingAi}
          onReview={reviewPendingAi}
          onRetry={(entry) => void retryPendingAi(entry)}
          onDiscard={(id) => void discardPendingAi(id)}
        />
      )}

      <section class="card">
        <label for="slot">Horario</label>
        <select id="slot" value={slot} onChange={(e) => setSlot((e.target as HTMLSelectElement).value as Slot)}>
          {(Object.keys(SLOT_LABEL) as Slot[]).map((s) => (
            <option value={s}>{SLOT_LABEL[s]}</option>
          ))}
        </select>
      </section>

      {topComboSuggestion && (
        <ComboSuggestionCard
          suggestion={topComboSuggestion}
          slot={slot}
          savingKey={savingComboKey}
          onSave={(s) => void saveComboSuggestion(s)}
          onDismiss={(key) => setDismissedCombos((cur) => [...cur, key])}
        />
      )}

      <div class="tabs tabs-auto" role="tablist">
        {tabs.map(([t, l]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            class={tab === t ? 'tab on' : 'tab'}
            onClick={() => setTab(t)}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === 'texto' && (
        <div key="texto" class="card tab-panel">
          <form ref={textFormRef} onSubmit={interpret}>
            {!isOnline && (
              <p class="banner offline">
                <IconWifiOff size={18} />
                <span>
                  Sin conexión. Puedes guardarlo para analizar en cuanto vuelva la señal, o usar Repetir, Frecuentes o
                  Buscar.
                </span>
              </p>
            )}
            <label for="meal-text">¿Qué comiste?</label>
            <textarea
              id="meal-text"
              rows={3}
              maxLength={500}
              value={text}
              placeholder="3 huevos revueltos con espinaca, 2 tortillas y café"
              onInput={(e) => {
                const v = (e.target as HTMLTextAreaElement).value;
                setText(v);
                if (!editId) writeDraft(v);
              }}
            />
            <div class="chips quick-entry" role="group" aria-label="Entrada rápida">
              {voiceSupported() && (
                <button
                  type="button"
                  class={recording ? 'btn voice-btn recording' : 'btn voice-btn'}
                  disabled={!isOnline || busy || transcribing}
                  aria-pressed={!!recording}
                  onClick={() => void toggleVoice()}
                >
                  <IconMic size={20} />
                  <span>{recording ? 'Detener' : transcribing ? 'Transcribiendo…' : 'Dictar'}</span>
                </button>
              )}
              <button
                type="button"
                class="btn"
                aria-label="Escanear código de barras"
                disabled={busy}
                onClick={() => setCameraMode('scan')}
              >
                <IconBarcode size={20} />
                <span>Escanear</span>
              </button>
            </div>
            <CookingMethodPicker id="method" method={method} onMethod={setMethod} />
            <button class="btn primary full" disabled={busy || !text.trim()}>
              {busy ? 'Interpretando…' : !isOnline ? 'Guardar para analizar después' : 'Interpretar'}
            </button>
          </form>
        </div>
      )}
      {tab === 'foto' && (
        <div key="foto" class="card tab-panel">
          <form onSubmit={analyzePhoto}>
            {!isOnline && (
              <p class="banner offline">
                <IconWifiOff size={18} />
                <span>
                  Sin conexión. Puedes guardarlo para analizar en cuanto vuelva la señal, o usar Repetir, Frecuentes o
                  Buscar.
                </span>
              </p>
            )}
            <div class="photo-drop">
              <div class="photo-drop-head">
                <IconCamera size={20} />
                <span>Foto de tu comida</span>
              </div>
              <button type="button" class="btn full" onClick={() => setCameraMode('photo')}>
                Tomar foto
              </button>
              <label for="meal-photo">Elegir de galería</label>
              <input
                id="meal-photo"
                aria-label="Foto de tu comida"
                type="file"
                accept="image/*"
                onChange={onPickPhoto}
              />
            </div>
            {photoDataUrl && (
              <div class="photo-preview">
                <img src={photoDataUrl} alt="Vista previa de la comida" />
                <button
                  type="button"
                  class="link alert"
                  onClick={() => {
                    parseRequest.current++;
                    setPhotoDataUrl(null);
                    setPhotoKey(null);
                    setAnalyzedPhoto(null);
                  }}
                >
                  Quitar foto
                </button>
              </div>
            )}
            <label for="photo-note">Nota opcional</label>
            <input
              id="photo-note"
              maxLength={500}
              value={photoNote}
              placeholder="Ej. es atún, sin aceite"
              onInput={(e) => setPhotoNote((e.target as HTMLInputElement).value)}
            />
            <CookingMethodPicker id="photo-method" method={method} onMethod={setMethod} />
            <button class="btn primary full" disabled={busy || compressing || !photoDataUrl}>
              {compressing
                ? 'Preparando foto…'
                : busy
                  ? 'Analizando…'
                  : !isOnline
                    ? 'Guardar para analizar después'
                    : analyzedPhoto === photoDataUrl && photoDataUrl
                      ? 'Volver a analizar'
                      : 'Analizar foto'}
            </button>
          </form>
        </div>
      )}
      {tab === 'repetir' && (
        <RepeatTab
          showSameAsYesterday={!editId}
          onSameAsYesterday={sameAsYesterday}
          templates={templates}
          onUseTemplate={useTemplate}
          recipes={recipes}
          onAddRecipe={(r) => void addRecipe(r)}
          onDeleteRecipe={(r) => void deleteRecipe(r)}
        />
      )}
      {tab === 'frecuentes' && (
        <FrequentTab recipes={recipes} frequent={frequent} onAddFood={add} onAddRecipe={(r) => void addRecipe(r)} />
      )}
      {tab === 'buscar' && (
        <div key="buscar" class="card tab-panel">
          <FoodSearch onPick={add} />
        </div>
      )}

      {barcodeInReview && (
        <section class="card" role="status">
          <p class="muted">Este producto está en revisión. Puedes capturar el tuyo mientras.</p>
          <button
            type="button"
            class="btn"
            onClick={() => {
              setCreatingDraft({ barcode: barcodeInReview });
              setBarcodeInReview(null);
            }}
          >
            Crear alimento
          </button>
        </section>
      )}
      {note && (
        <p class="banner" role="status">
          {note}
        </p>
      )}
      {canClarifyPhoto && !openQuestion && !clarifying && (
        <button type="button" class="link" onClick={() => setClarifying(true)}>
          ¿Algo no es correcto?
        </button>
      )}
      {(openQuestion || (canClarifyPhoto && clarifying)) && (
        <form class="card" onSubmit={answerQuestion} aria-label="Aclaración">
          {openQuestion && (
            <p class="banner" role="status">
              {openQuestion}
            </p>
          )}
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
            <button
              type="button"
              class="link"
              disabled={busy}
              onClick={() => {
                setQuestion(null);
                setClarification('');
              }}
            >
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
                    <input
                      type="checkbox"
                      checked={asCombo}
                      onChange={(e) => setAsCombo((e.target as HTMLInputElement).checked)}
                    />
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
                  {recipeError && (
                    <p class="error" role="alert">
                      {recipeError}
                    </p>
                  )}
                </>
              )}
            </>
          )}
          {aiRunId && !editId && (
            <div class="ai-check" role="group" aria-label="¿La estimación fue correcta?">
              <span>¿Esto fue correcto?</span>
              <button
                type="button"
                class={aiOk === true ? 'btn on' : 'btn'}
                aria-pressed={aiOk === true}
                onClick={() => {
                  setAiOk(true);
                  recordAiFeedback(aiRunId, true);
                }}
              >
                Sí
              </button>
              <button
                type="button"
                class={aiOk === false ? 'btn on' : 'btn'}
                aria-pressed={aiOk === false}
                onClick={() => {
                  setAiOk(false);
                  recordAiFeedback(aiRunId, false);
                }}
              >
                Lo corregí
              </button>
            </div>
          )}
          <button type="button" class="btn primary full" disabled={blocked || saving || busy} onClick={submit}>
            {saving ? 'Guardando…' : editId ? 'Guardar cambios' : 'Guardar comida'}
          </button>
        </section>
      )}
      {toast.node}
    </main>
  );
}
