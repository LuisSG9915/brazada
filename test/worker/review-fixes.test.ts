import { env } from 'cloudflare:test';
import { it, expect, beforeEach, vi } from 'vitest';
import { resetDb } from './helpers';
import { backfillFoodEmbeddings } from '../../src/worker/foods/semantic';
import { selectAllowedExercisesForPrompt } from '../../src/worker/suggestions/suggest';
import type { CatalogExercise } from '../../src/shared/workout-templates';

beforeEach(async () => {
  await resetDb();
  await env.DB.prepare('DELETE FROM food_embeddings').run();
});

function fakeAi() {
  const run = vi.fn(async (_m: string, input: { text: string[] }) => ({ data: input.text.map(() => [0.1, 0.2, 0.3]) }));
  return { run } as unknown as Ai & { run: ReturnType<typeof vi.fn> };
}

function fakeIndex() {
  const upsert = vi.fn(async (v: unknown[]) => ({ count: v.length, ids: [] }));
  const query = vi.fn(async () => ({ count: 0, matches: [] }));
  return { upsert, query } as unknown as VectorizeIndex & { upsert: ReturnType<typeof vi.fn> };
}

it('backfillFoodEmbeddings indexa el catálogo base por lotes y no repite los ya indexados', async () => {
  const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM foods').first<{ n: number }>())!.n;
  expect(total).toBeGreaterThan(0);
  const ai = fakeAi();
  const index = fakeIndex();
  const e = { DB: env.DB, AI: ai, FOODS_INDEX: index };

  const first = await backfillFoodEmbeddings(e, 5);
  expect(first).toBe(Math.min(5, total));
  expect(index.upsert).toHaveBeenCalledTimes(1);
  const marked = (await env.DB.prepare('SELECT COUNT(*) AS n FROM food_embeddings').first<{ n: number }>())!.n;
  expect(marked).toBe(first);

  const second = await backfillFoodEmbeddings(e, 5);
  const ids1 = (index.upsert.mock.calls[0][0] as { id: string }[]).map((v) => v.id);
  const ids2 = (index.upsert.mock.calls[1]?.[0] as { id: string }[] | undefined)?.map((v) => v.id) ?? [];
  expect(ids2.some((id) => ids1.includes(id))).toBe(false);
  expect(second).toBeGreaterThanOrEqual(0);
});

it('backfillFoodEmbeddings es no-op sin FOODS_INDEX', async () => {
  expect(await backfillFoodEmbeddings({ DB: env.DB, AI: fakeAi(), FOODS_INDEX: undefined })).toBe(0);
});

it('selectAllowedExercisesForPrompt prioriza músculos con pocas series efectivas y relega los que pasan MRV', () => {
  const catalog: CatalogExercise[] = [
    { id: 'pecho_1', name: 'Press pecho', muscle_groups: ['pecho'], place: 'casa', images: [] },
    { id: 'pecho_2', name: 'Fondos pecho', muscle_groups: ['pecho'], place: 'casa', images: [] },
    { id: 'espalda_1', name: 'Remo', muscle_groups: ['espalda'], place: 'casa', images: [] },
    { id: 'pierna_1', name: 'Sentadilla', muscle_groups: ['pierna'], place: 'casa', images: [] },
  ];
  const selected = selectAllowedExercisesForPrompt(catalog, [], [], 2, { pecho: 22, espalda: 2, pierna: 12 });
  expect(selected.map((e) => e.id)).toEqual(['espalda_1', 'pierna_1']);
});
