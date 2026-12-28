import { dayEntryOf } from '../../shared/plan';
import { loadDayTraining } from '../training/day-plan';
import { visibleFood } from '../foods/visibility';
import { z } from 'zod';
import type { Env } from '../env';
import type { AiProvider } from '../ai/provider';
import { runAi } from '../ai/run';
import { scoped } from '../db/scoped';
import { addDays, isLocalDate } from '../../shared/dates';
import {
  NUTRIENT_KEYS,
  clampGrams,
  nutrientsFor,
  recipePer100,
  sumNutrients,
  zeroNutrients,
  type NutrientKey,
  type Nutrients,
} from '../../shared/nutrition';
import { type DayPlanEntry } from '../../shared/training-profile';
import { matchesAllergens, mayContainAllergens, parseAllergies } from '../../shared/clinical';
import { frequentFoods, ftsQuery, type FoodHit } from '../foods/routes';
import { loadTrainingProfile } from '../training/routes';
import { daySummary } from '../day/summary';
import { userToday } from './suggest';

export const closeDayInput = z.object({
  date: z.string().refine(isLocalDate).optional(),
  time_local: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  /** «¿Qué tengo hoy?»: ingredientes a mano, separados por comas. */
  have: z.string().max(300).optional(),
});
export type CloseDayInput = z.infer<typeof closeDayInput>;

/** Contrato de salida del modelo (spec §5.3). */
const modelOutput = z.object({
  options: z.array(
    z.object({
      name: z.string(),
      items: z.array(
        z.object({
          food_id: z.string().optional(),
          recipe_id: z.string().optional(),
          grams: z.number(),
        }),
      ),
      why: z.string(),
    }),
  ),
});
const modelJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['options'],
  properties: {
    options: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'items', 'why'],
        properties: {
          name: { type: 'string' },
          why: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['food_id', 'grams'],
              properties: { food_id: { type: 'string' }, grams: { type: 'number' } },
            },
          },
        },
      },
    },
  },
};

const SYSTEM = `Eres un asistente de nutrición para usuarios en México. Faltan macros para cerrar el día y propones qué comer.
Responde SOLO con JSON válido, sin texto adicional ni markdown:
{"options":[{"name":string,"items":[{"food_id":string,"grams":number}],"why":string}]}
Reglas:
- Propón hasta 3 opciones distintas, realistas para la hora indicada ("time_local") y comida casera mexicana.
- Usa SOLO ids de "usual_foods" o de "personal_recipes" (estos llevan prefijo "recipe:"). Nunca inventes ids.
- Si hay recetas en "personal_recipes" que encajen bien, inclúyelas como una de las opciones.
- Si "tomorrow_plan" indica natación o entreno mañana, prioriza incluir suficientes carbohidratos para llegar con energía.
- Cada opción debe cubrir al menos el 70 % de la proteína que falta sin pasarse mucho de las kcal que faltan.
- Porciones normales de plato (gramos de alimento tal como se come). "why" es una frase corta en español.`;

/** Una opción debe cerrar al menos esta fracción de la proteína faltante (spec §5.3). */
export const MIN_PROTEIN_CLOSE = 0.7;
const MIN_MISSING_PROTEIN_G = 8;
const NOTHING_TO_CLOSE_KCAL = 80;
const MAX_OPTIONS = 3;
const RECIPE_PREFIX = 'recipe:';

export type PersonalRecipe = {
  id: string;
  name: string;
  yield_g: number;
  per100: Nutrients;
};

type RecipeRow = { id: string; name: string; yield_g: number };
type RecipeItemRow = { recipe_id: string; grams: number } & Partial<Record<NutrientKey, number | null>>;

async function loadUserRecipes(db: D1Database, userId: string): Promise<PersonalRecipe[]> {
  const q = scoped(db, userId);
  const recipes = await q.all<RecipeRow>(
    // Los combos se registran enteros, no se pueden sugerir por gramos.
    'SELECT id, name, yield_g FROM recipes WHERE user_id = :uid AND deleted_at IS NULL AND COALESCE(is_combo, 0) = 0 ORDER BY updated_at DESC, id LIMIT 15',
  );
  if (recipes.length === 0) return [];
  const foodCols = NUTRIENT_KEYS.map((k) => `f.${k} AS ${k}`).join(', ');
  const itemRows = await q.all<RecipeItemRow>(
    `SELECT ri.recipe_id, ri.grams, ${foodCols}
       FROM recipe_items ri
       JOIN foods f ON f.id = ri.food_id
      WHERE ri.user_id = :uid AND ri.deleted_at IS NULL`,
  );
  const byRecipe = new Map<string, RecipeItemRow[]>();
  for (const r of itemRows) {
    const list = byRecipe.get(r.recipe_id) ?? [];
    list.push(r);
    byRecipe.set(r.recipe_id, list);
  }
  return recipes
    .map((r) => {
      const rows = byRecipe.get(r.id) ?? [];
      const per100 =
        r.yield_g > 0 && rows.length > 0
          ? recipePer100(
              rows.map((i) => ({ per100: i, grams: i.grams })),
              r.yield_g,
            )
          : zeroNutrients();
      return { id: r.id, name: r.name, yield_g: r.yield_g, per100 };
    })
    .filter((r) => r.per100.kcal > 0 || r.per100.protein_g > 0);
}

export type CloseDayItem = {
  food_id: string | null;
  recipe_id?: string | null;
  name_es: string;
  grams: number;
  nutrients: Nutrients;
};
export type CloseDayOption = { name: string; why: string; items: CloseDayItem[]; totals: Nutrients };
export type CloseDayResult =
  | {
      date: string;
      remaining: { kcal: number; protein_g: number; carbs_g: number };
      tomorrow_plan?: DayPlanEntry | null;
      options: CloseDayOption[];
      reason?: 'nada_que_cerrar' | 'sin_opciones';
      ai_run_id?: string;
    }
  | { error: 'perfil_incompleto' | 'sin_alimentos' | 'cuota_ia' };

/** Cómo se lee la actividad en "tu … de mañana". */
const PLAN_LABEL: Record<DayPlanEntry['activity'], string> = {
  natacion: 'natación',
  gimnasio: 'gimnasio',
  casa: 'rutina en casa',
  caminata: 'caminata',
  carrera: 'carrera',
  bici: 'bici',
  futbol: 'fútbol',
  descanso: 'descanso',
};

/** Construye opciones deterministas (recetas personales + alimentos frecuentes) cuando la IA no responde. */
export function buildFallbackCloseDayOptions(args: {
  remaining: { kcal: number; protein_g: number; carbs_g: number };
  usual: FoodHit[];
  recipes: PersonalRecipe[];
  tomorrowPlan: DayPlanEntry | null;
}): CloseDayOption[] {
  const { remaining, usual, recipes, tomorrowPlan } = args;
  const missingProtein = Math.max(0, remaining.protein_g);
  const kcalCap = Math.max(remaining.kcal, 0) * 1.2 + 100;
  const wantsCarbs = !!tomorrowPlan && tomorrowPlan.activity !== 'descanso';
  const carbFood = wantsCarbs
    ? ([...usual]
        .filter((f) => (f.carbs_g ?? 0) >= 15 && (f.kcal ?? 0) > 0)
        .sort((a, b) => (b.carbs_g ?? 0) - (a.carbs_g ?? 0))[0] ?? null)
    : null;

  const options: CloseDayOption[] = [];
  const seen = new Set<string>();

  const tryAdd = (name: string, why: string, items: CloseDayItem[]) => {
    if (options.length >= MAX_OPTIONS || items.length === 0) return;
    const totals = sumNutrients(items.map((i) => i.nutrients));
    if (missingProtein >= MIN_MISSING_PROTEIN_G && totals.protein_g < MIN_PROTEIN_CLOSE * missingProtein) return;
    if (totals.kcal > kcalCap) return;
    const key = items
      .map((i) => `${i.food_id ?? `recipe:${i.recipe_id}`}:${i.grams}`)
      .sort()
      .join('|');
    if (seen.has(key)) return;
    seen.add(key);
    options.push({ name, why, items, totals });
  };

  const withCarbSide = (primary: CloseDayItem): CloseDayItem[] => {
    if (!carbFood || (primary.food_id && primary.food_id === carbFood.id)) return [primary];
    const roomKcal = kcalCap - primary.nutrients.kcal;
    if (roomKcal < 60 || !carbFood.kcal || carbFood.kcal <= 0) return [primary];
    const targetKcal = Math.min(roomKcal * 0.85, Math.max(80, Math.max(remaining.carbs_g, 20) * 4));
    const rawG = Math.round((targetKcal * 100) / carbFood.kcal / 10) * 10;
    const { grams } = clampGrams(Math.max(30, Math.min(250, rawG || carbFood.default_portion_g || 80)));
    const side: CloseDayItem = {
      food_id: carbFood.id,
      recipe_id: null,
      name_es: carbFood.name_es,
      grams,
      nutrients: nutrientsFor(carbFood, grams),
    };
    if (primary.nutrients.kcal + side.nutrients.kcal > kcalCap) return [primary];
    return [primary, side];
  };

  // 1. Recetas personales relevantes
  const rankedRecipes = [...recipes]
    .filter((r) => r.per100.protein_g > 0 || (wantsCarbs && r.per100.carbs_g > 0))
    .sort((a, b) => {
      const scoreA = a.per100.protein_g * 2 + (wantsCarbs ? a.per100.carbs_g : 0);
      const scoreB = b.per100.protein_g * 2 + (wantsCarbs ? b.per100.carbs_g : 0);
      return scoreB - scoreA;
    });

  for (const r of rankedRecipes) {
    const rawG =
      missingProtein >= MIN_MISSING_PROTEIN_G && r.per100.protein_g > 0
        ? Math.round((((missingProtein * 0.9) / r.per100.protein_g) * 100) / 10) * 10
        : Math.min(r.yield_g, 250);
    const { grams } = clampGrams(Math.max(50, Math.min(600, rawG || 200)));
    const item: CloseDayItem = {
      food_id: null,
      recipe_id: r.id,
      name_es: r.name,
      grams,
      nutrients: nutrientsFor(r.per100, grams),
    };
    const items = withCarbSide(item);
    const why = wantsCarbs
      ? `Tu receta personal con carbohidratos pensando en tu ${PLAN_LABEL[tomorrowPlan!.activity]} de mañana.`
      : 'Tu receta personal para cerrar la proteína del día.';
    tryAdd(r.name, why, items);
  }

  // 2. Alimentos frecuentes ricos en proteína
  const rankedFoods = [...usual]
    .filter((f) => (f.protein_g ?? 0) >= 5 && (f.kcal ?? 0) > 0)
    .sort((a, b) => (b.protein_g ?? 0) / Math.max(b.kcal ?? 1, 1) - (a.protein_g ?? 0) / Math.max(a.kcal ?? 1, 1));

  for (const f of rankedFoods) {
    const p100 = f.protein_g ?? 0;
    const rawG =
      missingProtein >= MIN_MISSING_PROTEIN_G && p100 > 0
        ? Math.round((((missingProtein * 0.9) / p100) * 100) / 10) * 10
        : (f.default_portion_g ?? 120);
    const { grams } = clampGrams(Math.max(30, Math.min(400, rawG || 100)));
    const item: CloseDayItem = {
      food_id: f.id,
      recipe_id: null,
      name_es: f.name_es,
      grams,
      nutrients: nutrientsFor(f, grams),
    };
    const items = withCarbSide(item);
    const name = items.length > 1 ? `${f.name_es} con ${items[1].name_es}` : f.name_es;
    const why = wantsCarbs
      ? `Proteína y carbohidratos para tu ${PLAN_LABEL[tomorrowPlan!.activity]} de mañana.`
      : 'Cubre la proteína restante con un alimento habitual.';
    tryAdd(name, why, items);
  }

  return options;
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const haveTerms = (have?: string) =>
  [
    ...new Set(
      (have ?? '')
        .split(/[,;\n]| y /)
        .map((t) =>
          fold(t)
            .replace(/[^\p{L}\p{N} ]/gu, ' ')
            .replace(/\s+/g, ' ')
            .trim(),
        )
        .filter((t) => t.length >= 3),
    ),
  ].slice(0, 8);

export async function closeDay(
  deps: { env: Env; userId: string; provider?: AiProvider },
  input: CloseDayInput,
): Promise<CloseDayResult> {
  const { env, userId } = deps;
  const date = input.date ?? (await userToday(env.DB, userId));
  const summary = await daySummary(env.DB, userId, date);
  if (!summary.remaining) return { error: 'perfil_incompleto' };
  const rem = {
    kcal: summary.remaining.kcal,
    protein_g: summary.remaining.protein_g,
    carbs_g: summary.remaining.carbs_g,
  };
  const missingProtein = Math.max(0, rem.protein_g);
  if (rem.kcal < NOTHING_TO_CLOSE_KCAL && missingProtein < MIN_MISSING_PROTEIN_G) {
    return { date, remaining: rem, options: [], reason: 'nada_que_cerrar' };
  }

  const [frequent, userRecipes, tp, allergyRow] = await Promise.all([
    frequentFoods(env.DB, userId, addDays(date, -90), 30),
    loadUserRecipes(env.DB, userId),
    loadTrainingProfile(env.DB, userId),
    scoped(env.DB, userId).first<{ allergies: string | null }>('SELECT allergies FROM profiles WHERE user_id = :uid'),
  ]);
  let usual = frequent;
  let recipes = userRecipes;
  const have = haveTerms(input.have);
  if (have.length) {
    const match = (name: string) => have.some((t) => fold(name).includes(t));
    // Lo que tienes puede no estar entre tus habituales: se busca también en el catálogo.
    // FTS con remove_diacritics: "atun" encuentra "Atún" (LOWER/LIKE de SQLite no quita tildes).
    const ftsMatch = have.map((t) => `(${ftsQuery(t)})`).join(' OR ');
    const catalog = await scoped(env.DB, userId).all<(typeof usual)[number]>(
      `SELECT f.id, f.name_es, f.default_portion_g, ${NUTRIENT_KEYS.map((k) => `f.${k}`).join(', ')}
         FROM foods_fts JOIN foods f ON f.rowid = foods_fts.rowid
        WHERE foods_fts MATCH ? AND ${visibleFood('f')} ORDER BY bm25(foods_fts) LIMIT 20`,
      ftsMatch,
    );
    const mine = usual.filter((f) => match(f.name_es));
    usual = [...mine, ...catalog.filter((f) => !mine.some((u) => u.id === f.id))];
    recipes = recipes.filter((r) => match(r.name));
  }
  // Lo que lleva o puede llevar un alérgeno de la persona no se propone.
  const allergies = parseAllergies(allergyRow?.allergies);
  const safe = (name: string) =>
    !matchesAllergens(name, allergies).length && !mayContainAllergens(name, allergies).length;
  usual = usual.filter((x) => safe(x.name_es));
  recipes = recipes.filter((r) => safe(r.name));
  if (usual.length === 0 && recipes.length === 0) return { error: 'sin_alimentos' };

  const rawTomorrow = dayEntryOf(await loadDayTraining(env.DB, userId, addDays(date, 1), tp));
  const tomorrowPlan = rawTomorrow && rawTomorrow.activity !== 'descanso' ? rawTomorrow : null;

  const byFoodId = new Map(usual.map((f) => [f.id, f]));
  const byRecipeId = new Map(recipes.map((r) => [r.id, r]));

  const res = await runAi(
    { env, userId, kind: 'close_day', provider: deps.provider },
    {
      system: SYSTEM,
      user: JSON.stringify({
        remaining: rem,
        time_local: input.time_local ?? null,
        tomorrow_plan: tomorrowPlan,
        usual_foods: usual.map((f) => ({
          id: f.id,
          name: f.name_es,
          default_portion_g: f.default_portion_g,
          per100: { kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g },
        })),
        personal_recipes: recipes.map((r) => ({
          id: `${RECIPE_PREFIX}${r.id}`,
          name: r.name,
          yield_g: r.yield_g,
          per100: { kcal: r.per100.kcal, protein_g: r.per100.protein_g, carbs_g: r.per100.carbs_g },
        })),
      }),
      jsonSchema: { name: 'close_day', schema: modelJsonSchema },
    },
    modelOutput,
  );
  if (!res.ok) {
    if (res.error === 'cuota_ia') return { error: 'cuota_ia' };
    const fallback = buildFallbackCloseDayOptions({ remaining: rem, usual, recipes, tomorrowPlan });
    return {
      date,
      remaining: rem,
      tomorrow_plan: tomorrowPlan,
      options: fallback,
      ...(fallback.length ? {} : { reason: 'sin_opciones' as const }),
      ai_run_id: res.runId,
    };
  }

  // Los macros siempre los calcula el servidor desde el catálogo; el modelo solo elige alimentos/recetas y gramos.
  const kcalCap = Math.max(rem.kcal, 0) * 1.2 + 100;
  const options: CloseDayOption[] = [];
  const seen = new Set<string>();
  for (const o of res.data.options) {
    const items: CloseDayItem[] = o.items.flatMap((i): CloseDayItem[] => {
      const rawId = i.recipe_id ? `${RECIPE_PREFIX}${i.recipe_id}` : (i.food_id ?? '');
      if (rawId.startsWith(RECIPE_PREFIX)) {
        const rec = byRecipeId.get(rawId.slice(RECIPE_PREFIX.length));
        if (!rec) return [];
        const { grams } = clampGrams(Math.round(i.grams));
        return [
          { food_id: null, recipe_id: rec.id, name_es: rec.name, grams, nutrients: nutrientsFor(rec.per100, grams) },
        ];
      }
      const f = byFoodId.get(rawId);
      if (!f) return [];
      const { grams } = clampGrams(Math.round(i.grams));
      return [{ food_id: f.id, recipe_id: null, name_es: f.name_es, grams, nutrients: nutrientsFor(f, grams) }];
    });
    if (items.length === 0) continue;
    const totals = sumNutrients(items.map((i) => i.nutrients));
    if (missingProtein >= MIN_MISSING_PROTEIN_G && totals.protein_g < MIN_PROTEIN_CLOSE * missingProtein) continue;
    if (totals.kcal > kcalCap) continue;
    const key = items
      .map((i) => `${i.food_id ?? `recipe:${i.recipe_id}`}:${i.grams}`)
      .sort()
      .join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({ name: o.name.trim() || 'Opción', why: o.why.trim(), items, totals });
    if (options.length === MAX_OPTIONS) break;
  }
  return {
    date,
    remaining: rem,
    tomorrow_plan: tomorrowPlan,
    options,
    ...(options.length ? {} : { reason: 'sin_opciones' as const }),
    ai_run_id: res.runId,
  };
}
