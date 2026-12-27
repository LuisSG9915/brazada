import type { z } from 'zod';
import { personalFoodSchema } from './schema';
import type { FoodDraft } from '../../shared/foods-api';

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
export type OffResult =
  | { kind: 'complete'; food: z.infer<typeof personalFoodSchema> & { portion_source: 'off' | null } }
  | { kind: 'partial'; draft: FoodDraft }
  | { kind: 'missing' };

const FIELDS = 'product_name,product_name_es,brands,nutriments,serving_quantity,serving_size';
const TIMEOUT_MS = 4000;

type OffProduct = {
  product_name?: string;
  product_name_es?: string;
  brands?: string;
  serving_quantity?: number | string;
  serving_size?: string;
  nutriments?: Record<string, number | string | undefined>;
};

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};
const cut = (v: string | undefined, max: number) => v?.slice(0, max).trim() || undefined;
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Consulta Open Food Facts por código. Nunca lanza: cualquier falla o demora es `missing`. */
export async function fetchOffProduct(code: string, fetcher: Fetcher = fetch): Promise<OffResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let p: OffProduct | undefined;
  try {
    const res = await fetcher(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}`, {
      headers: { 'User-Agent': 'Brazada/1.0' },
      signal: ctrl.signal,
    });
    if (!res.ok) return { kind: 'missing' };
    const body = await res.json<{ status?: number; product?: OffProduct }>();
    if (body.status !== 1 || !body.product) return { kind: 'missing' };
    p = body.product;
  } catch {
    return { kind: 'missing' };
  } finally {
    clearTimeout(timer);
  }

  const n = p.nutriments ?? {};
  const sodiumG = num(n.sodium_100g);
  const brand = cut(text(p.brands?.split(',')[0]), 60);
  const portionG = num(p.serving_quantity);
  const draft: FoodDraft = {
    name_es: cut(text(p.product_name_es) ?? text(p.product_name), 80),
    brand,
    barcode: code,
    kcal: num(n['energy-kcal_100g']),
    protein_g: num(n.proteins_100g),
    carbs_g: num(n.carbohydrates_100g),
    fat_g: num(n.fat_100g),
    fiber_g: num(n.fiber_100g),
    sodium_mg: sodiumG === undefined ? undefined : Math.round(sodiumG * 1000),
    ...(portionG
      ? {
          default_portion_g: portionG,
          portion_label: ((label) => (label && label.length <= 40 ? label : undefined))(text(p.serving_size)),
          portion_source: 'off' as const,
        }
      : {}),
  };
  for (const k of Object.keys(draft) as (keyof FoodDraft)[]) if (draft[k] === undefined) delete draft[k];

  const parsed = personalFoodSchema.safeParse({ ...draft, aliases: brand?.toLowerCase() ?? '' });
  if (!parsed.success) return { kind: 'partial', draft };
  return { kind: 'complete', food: { ...parsed.data, portion_source: portionG ? 'off' : null } };
}
