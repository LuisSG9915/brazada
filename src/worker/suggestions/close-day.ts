import { z } from 'zod';
import type { Env } from '../env';
import type { AiProvider } from '../ai/provider';
import { runAi } from '../ai/run';
import { addDays, isLocalDate } from '../../shared/dates';
import { clampGrams, nutrientsFor, sumNutrients, type Nutrients } from '../../shared/nutrition';
import { frequentFoods } from '../foods/routes';
import { daySummary } from '../day/summary';
import { userToday } from './suggest';

export const closeDayInput = z.object({
  date: z.string().refine(isLocalDate).optional(),
  time_local: z.string().regex(/^\d{2}:\d{2}$/).optional(),
});
export type CloseDayInput = z.infer<typeof closeDayInput>;

/** Contrato de salida del modelo (spec §5.3). */
const modelOutput = z.object({
  options: z.array(z.object({
    name: z.string(),
    items: z.array(z.object({ food_id: z.string(), grams: z.number() })),
    why: z.string(),
  })),
});
const modelJsonSchema = {
  type: 'object', additionalProperties: false, required: ['options'],
  properties: {
    options: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['name', 'items', 'why'],
        properties: {
          name: { type: 'string' }, why: { type: 'string' },
          items: {
            type: 'array',
            items: { type: 'object', additionalProperties: false, required: ['food_id', 'grams'],
              properties: { food_id: { type: 'string' }, grams: { type: 'number' } } },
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
- Usa SOLO ids de "usual_foods". Nunca inventes ids.
- Cada opción debe cubrir al menos el 70 % de la proteína que falta sin pasarse mucho de las kcal que faltan.
- Porciones normales de plato (gramos de alimento tal como se come). "why" es una frase corta en español.`;

/** Una opción debe cerrar al menos esta fracción de la proteína faltante (spec §5.3). */
export const MIN_PROTEIN_CLOSE = 0.7;
const MIN_MISSING_PROTEIN_G = 8;
const NOTHING_TO_CLOSE_KCAL = 80;
const MAX_OPTIONS = 3;

export type CloseDayItem = { food_id: string; name_es: string; grams: number; nutrients: Nutrients };
export type CloseDayOption = { name: string; why: string; items: CloseDayItem[]; totals: Nutrients };
export type CloseDayResult =
  | { date: string; remaining: { kcal: number; protein_g: number; carbs_g: number }; options: CloseDayOption[]; reason?: 'nada_que_cerrar' | 'sin_opciones'; ai_run_id?: string }
  | { error: 'perfil_incompleto' | 'sin_alimentos' | 'cuota_ia' };

export async function closeDay(
  deps: { env: Env; userId: string; provider?: AiProvider },
  input: CloseDayInput,
): Promise<CloseDayResult> {
  const { env, userId } = deps;
  const date = input.date ?? await userToday(env.DB, userId);
  const summary = await daySummary(env.DB, userId, date);
  if (!summary.remaining) return { error: 'perfil_incompleto' };
  const rem = { kcal: summary.remaining.kcal, protein_g: summary.remaining.protein_g, carbs_g: summary.remaining.carbs_g };
  const missingProtein = Math.max(0, rem.protein_g);
  if (rem.kcal < NOTHING_TO_CLOSE_KCAL && missingProtein < MIN_MISSING_PROTEIN_G) return { date, remaining: rem, options: [], reason: 'nada_que_cerrar' };

  const usual = await frequentFoods(env.DB, userId, addDays(date, -90), 30);
  if (usual.length === 0) return { error: 'sin_alimentos' };
  const byId = new Map(usual.map((f) => [f.id, f]));

  const res = await runAi(
    { env, userId, kind: 'close_day', provider: deps.provider },
    {
      system: SYSTEM,
      user: JSON.stringify({
        remaining: rem, time_local: input.time_local ?? null,
        usual_foods: usual.map((f) => ({
          id: f.id, name: f.name_es, default_portion_g: f.default_portion_g,
          per100: { kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g },
        })),
      }),
      jsonSchema: { name: 'close_day', schema: modelJsonSchema },
    },
    modelOutput,
  );
  if (!res.ok) return res.error === 'cuota_ia' ? { error: 'cuota_ia' } : { date, remaining: rem, options: [], reason: 'sin_opciones', ai_run_id: res.runId };

  // Los macros siempre los calcula el servidor desde el catálogo; el modelo solo elige alimentos y gramos.
  const kcalCap = Math.max(rem.kcal, 0) * 1.2 + 100;
  const options: CloseDayOption[] = [];
  const seen = new Set<string>();
  for (const o of res.data.options) {
    const items: CloseDayItem[] = o.items.flatMap((i) => {
      const f = byId.get(i.food_id);
      if (!f) return [];
      const { grams } = clampGrams(Math.round(i.grams));
      return [{ food_id: f.id, name_es: f.name_es, grams, nutrients: nutrientsFor(f, grams) }];
    });
    if (items.length === 0) continue;
    const totals = sumNutrients(items.map((i) => i.nutrients));
    if (missingProtein >= MIN_MISSING_PROTEIN_G && totals.protein_g < MIN_PROTEIN_CLOSE * missingProtein) continue;
    if (totals.kcal > kcalCap) continue;
    const key = items.map((i) => `${i.food_id}:${i.grams}`).sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({ name: o.name.trim() || 'Opción', why: o.why.trim(), items, totals });
    if (options.length === MAX_OPTIONS) break;
  }
  return { date, remaining: rem, options, ...(options.length ? {} : { reason: 'sin_opciones' as const }), ai_run_id: res.runId };
}
