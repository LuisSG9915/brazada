import type { Env } from '../env';
import { scoped } from '../db/scoped';
import { newId } from '../../shared/ids';
import type { BarcodeLookup, FoodDraft } from '../../shared/foods-api';
import { FOOD_COLS, type FoodHit } from './queries';
import { visibleFood } from './visibility';
import { fetchOffProduct, type Fetcher } from './off';
import type { personalFoodSchema } from './schema';
import type { z } from 'zod';

type FoodData = z.infer<typeof personalFoodSchema>;
const COLS = [
  'name_es',
  'aliases',
  'brand',
  'barcode',
  'kcal',
  'protein_g',
  'carbs_g',
  'fat_g',
  'fiber_g',
  'sodium_mg',
  'potassium_mg',
  'magnesium_mg',
  'calcium_mg',
  'iron_mg',
  'default_portion_g',
  'portion_label',
  'portion_source',
] as const;

/** Agrega la marca (minúsculas) a los alias si aún no está contenida, para que la búsqueda la encuentre. */
export function withBrandAlias(data: Pick<FoodData, 'aliases' | 'brand'>): string {
  const brand = data.brand?.trim().toLowerCase();
  const aliases = data.aliases ?? '';
  if (!brand || aliases.toLowerCase().includes(brand)) return aliases;
  return aliases ? `${aliases} ${brand}` : brand;
}

export const foodValues = (f: FoodData) =>
  COLS.map((k) => (k === 'aliases' ? withBrandAlias(f) : ((f as Record<string, unknown>)[k] ?? null)));
export const FOOD_COLS_LIST = COLS;

type SharedRow = { id: string; created_by: string | null; review_status: string | null };

const sharedByCode = (env: Env, userId: string, code: string) =>
  scoped(env.DB, userId).first<SharedRow>(
    'SELECT id, created_by, review_status FROM foods WHERE owner_user_id IS NULL AND barcode = ? AND :uid IS NOT NULL',
    code,
  );

/** Clasifica el compartido de un código para quien consulta. */
async function classifyShared(env: Env, userId: string, code: string): Promise<BarcodeLookup<FoodHit> | null> {
  const row = await sharedByCode(env, userId, code);
  if (!row) return null;
  const food = await scoped(env.DB, userId).first<FoodHit>(
    `SELECT ${FOOD_COLS} FROM foods f WHERE f.id = ? AND ${visibleFood('f')}`,
    row.id,
  );
  if (food) return { status: 'found', food };
  if (row.review_status === 'pendiente') {
    // Lo que viene de Open Food Facts es público: se ofrece como borrador por revisar en vez de pedir que se capture todo.
    // Lo que escribió otra persona no se muestra hasta aprobarlo.
    const off = await env.DB.prepare(
      `SELECT name_es, brand, barcode, kcal, protein_g, carbs_g, fat_g, fiber_g, sodium_mg, default_portion_g, portion_label
         FROM foods WHERE id = ? AND source = 'off'`,
    )
      .bind(row.id)
      .first<Record<string, string | number | null>>();
    if (!off) return { status: 'in_review' };
    return {
      status: 'draft',
      draft: Object.fromEntries(Object.entries(off).filter(([, v]) => v != null)) as FoodDraft,
    };
  }
  return { status: 'not_found', barcode: code };
}

/** Alta de un alimento; compartido (owner NULL, pendiente) o privado. Si el código ya está compartido, `existed`. */
export async function insertFood(
  env: Env,
  userId: string,
  data: FoodData,
  opts: { shared: boolean; source: 'user' | 'ai' | 'off' },
): Promise<{ id: string; existed: boolean }> {
  const id = newId();
  const cols = [
    'id',
    'owner_user_id',
    'source',
    'verified',
    'updated_at',
    'created_by',
    'review_status',
    'label_photo_key',
    ...COLS,
  ];
  const sql = `INSERT INTO foods (${cols.join(', ')})
    VALUES (?, ${opts.shared ? 'NULL' : ':uid'}, ?, 0, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ${opts.shared ? ':uid' : 'NULL'},
      ${opts.shared ? "'pendiente'" : 'NULL'}, ?, ${COLS.map(() => '?').join(', ')})
    ${opts.shared ? 'ON CONFLICT DO NOTHING' : ''}`;
  const r = await scoped(env.DB, userId).run(
    sql,
    id,
    opts.source,
    opts.shared && data.label_photo_key?.startsWith(`labels/${userId}/`) ? data.label_photo_key : null,
    ...foodValues(data),
  );
  return { id, existed: opts.shared && !r.meta.changes };
}

/** Orden: propio → compartido visible → Open Food Facts (se guarda como compartido pendiente). */
export async function resolveBarcode(
  ctx: { env: Env; userId: string; fetcher?: Fetcher },
  code: string,
): Promise<BarcodeLookup<FoodHit>> {
  const { env, userId } = ctx;
  const mine = await scoped(env.DB, userId).first<FoodHit>(
    `SELECT ${FOOD_COLS} FROM foods f WHERE f.owner_user_id = :uid AND f.barcode = ? LIMIT 1`,
    code,
  );
  if (mine) return { status: 'found', food: mine };

  const local = await classifyShared(env, userId, code);
  if (local) return local;

  const off = await fetchOffProduct(code, ctx.fetcher);
  if (off.kind === 'missing') return { status: 'not_found', barcode: code };
  if (off.kind === 'partial') return { status: 'draft', draft: off.draft };

  await insertFood(env, userId, off.food, { shared: true, source: 'off' });
  return (await classifyShared(env, userId, code)) ?? { status: 'not_found', barcode: code };
}
