import { env } from 'cloudflare:test';
import { it, expect, beforeEach, vi } from 'vitest';
import { grantConsent, makeFakeAi, makeFakeIndex, resetDb } from './helpers';
import {
  FOOD_EMBEDDING_MODEL,
  embedFoodText,
  searchFoodsSemantic,
  upsertFoodEmbedding,
} from '../../src/worker/foods/semantic';
import { Hono } from 'hono';
import { foodRoutes, searchFoodsWithFallback } from '../../src/worker/foods/routes';
import { parseMeal } from '../../src/worker/meals/parse';
import type { AiProvider } from '../../src/worker/ai/provider';

const NOW = '2026-12-09T12:00:00Z';

async function seedUser(userId: string) {
  await env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)')
    .bind(userId, `${userId}@x.com`, NOW)
    .run();
  await grantConsent(userId).run();
}

beforeEach(resetDb);

it('embedFoodText usa @cf/baai/bge-m3 y degrada a null si falta AI o falla', async () => {
  const ai = makeFakeAi([0.25, -0.5, 0.75]);
  const vec = await embedFoodText(ai, 'Chilaquiles verdes con pollo');
  expect(vec).toEqual([0.25, -0.5, 0.75]);
  expect(ai.run).toHaveBeenCalledWith(FOOD_EMBEDDING_MODEL, { text: ['Chilaquiles verdes con pollo'] });

  expect(await embedFoodText(undefined, 'Taco')).toBeNull();
  expect(await embedFoodText(ai, '   ')).toBeNull();

  const brokenAi = {
    run: vi.fn(async () => {
      throw new Error('boom');
    }),
  } as unknown as Ai;
  expect(await embedFoodText(brokenAi, 'Tamal')).toBeNull();
});

it('searchFoodsSemantic y upsertFoodEmbedding son no-op seguros sin FOODS_INDEX', async () => {
  expect(await searchFoodsSemantic({ DB: env.DB, AI: makeFakeAi(), FOODS_INDEX: undefined }, 'guajolota', 5)).toEqual(
    [],
  );
  expect(await upsertFoodEmbedding({ AI: makeFakeAi(), FOODS_INDEX: undefined }, { id: 'f1', name_es: 'Tamal' })).toBe(
    false,
  );
});

it('searchFoodsSemantic preserva orden por score, filtra por umbral y respeta visibilidad por usuario', async () => {
  await seedUser('u1');
  await seedUser('u2');
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('priv_u2','u2','user','Receta secreta de u2',200,10,20,5,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('priv_u1','u1','user','Chilaquiles caseros',260,12,30,10,?)",
    ).bind(NOW),
  ]);

  const ai = makeFakeAi();
  const idx = makeFakeIndex([
    { id: 'priv_u2', score: 0.95 }, // privado de u2: u1 no debe verlo
    { id: 'usda_2707823', score: 0.88 }, // Tortilla de maíz
    { id: 'priv_u1', score: 0.79 }, // propio de u1
    { id: 'usda_171287', score: 0.4 }, // debajo de MIN_SEMANTIC_SCORE (0.55)
  ]);

  const hits = await searchFoodsSemantic({ DB: env.DB, AI: ai, FOODS_INDEX: idx }, 'totopos con salsa', 5, 'u1');
  expect(hits.map((h) => h.id)).toEqual(['usda_2707823', 'priv_u1']);
  expect(hits[1].owner).toBe('mio');
});

it('upsertFoodEmbedding genera vector y lo sube a FOODS_INDEX con metadatos', async () => {
  const ai = makeFakeAi([0.1, 0.2, 0.3]);
  const idx = makeFakeIndex([]);
  const ok = await upsertFoodEmbedding(
    { AI: ai, FOODS_INDEX: idx },
    { id: 'mx_1', name_es: 'Torta de tamal', aliases: 'guajolota', owner_user_id: 'u1' },
  );
  expect(ok).toBe(true);
  expect(ai.run).toHaveBeenCalledWith(FOOD_EMBEDDING_MODEL, { text: ['Torta de tamal | guajolota'] });
  expect(idx.upsert).toHaveBeenCalledWith([
    { id: 'mx_1', values: [0.1, 0.2, 0.3], metadata: { name_es: 'Torta de tamal', owner_user_id: 'u1' } },
  ]);
});

it('la búsqueda amplia no llama a la IA sin permiso de salud ni con textos largos', async () => {
  await seedUser('u1');
  const ai = makeFakeAi();
  const e = { DB: env.DB, AI: ai, FOODS_INDEX: makeFakeIndex([]) };
  expect(await searchFoodsWithFallback(e, 'u1', 'memela '.repeat(20), 10)).toEqual([]);
  expect(ai.run).not.toHaveBeenCalled();
  await env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind('u9', 'u9@x.com', NOW).run();
  expect(await searchFoodsWithFallback(e, 'u9', 'memela oaxaqueña', 10)).toEqual([]);
  expect(ai.run).not.toHaveBeenCalled();
});

it('searchFoodsWithFallback cae a Vectorize cuando FTS5 no encuentra un coloquialismo mexicano', async () => {
  await seedUser('u1');
  const ai = makeFakeAi();
  const idx = makeFakeIndex([{ id: 'usda_2707823', score: 0.86 }]);

  const hits = await searchFoodsWithFallback({ DB: env.DB, AI: ai, FOODS_INDEX: idx }, 'u1', 'memela oaxaqueña', 10);
  expect(hits.map((h) => h.id)).toEqual(['usda_2707823']);
  expect(idx.query).toHaveBeenCalledTimes(1);
});

it('parseMeal usa fallback semántico para reducir sin_coincidencia en platillos mexicanos', async () => {
  await seedUser('u1');
  const ai = makeFakeAi();
  const idx = makeFakeIndex([{ id: 'usda_2707823', score: 0.84 }]);
  const provider: AiProvider = {
    name: 'fake',
    model: 'fake',
    async complete() {
      return {
        text: JSON.stringify({
          items: [{ name_es: 'tlayuda sencilla', match_id: null, grams: 90, confidence: 0.85, visible: true }],
          hidden_additions: [],
          question: null,
        }),
      };
    },
  };

  const res: any = await parseMeal(
    { env: { ...env, AI: ai, FOODS_INDEX: idx }, userId: 'u1', provider },
    { text: 'una tlayuda sencilla', slot: 'cena' },
  );
  expect(res.items).toHaveLength(1);
  expect(res.items[0].food_id).toBe('usda_2707823');
  // Un parecido por significado se ofrece, pero la persona lo confirma.
  expect(res.items[0].flag).toBe('por_confirmar');
  expect(res.items[0].nutrients).not.toBeNull();
});

it('searchFoodsSemantic con y sin usuario devuelve la misma forma, con portions', async () => {
  await seedUser('u1');
  const idx = makeFakeIndex([{ id: 'usda_2707129', score: 0.9 }]);
  const conUsuario = await searchFoodsSemantic({ DB: env.DB, AI: makeFakeAi(), FOODS_INDEX: idx }, 'pozole', 5, 'u1');
  const sinUsuario = await searchFoodsSemantic({ DB: env.DB, AI: makeFakeAi(), FOODS_INDEX: idx }, 'pozole', 5);
  expect(Object.keys(sinUsuario[0]).sort()).toEqual(Object.keys(conUsuario[0]).sort());
  expect(JSON.parse(sinUsuario[0].portions!)).toEqual([{ label: '1 plato grande', grams: 500 }]);
});

it('la búsqueda mientras se escribe no llama a la IA', async () => {
  await seedUser('u1');
  const ai = makeFakeAi();
  const idx = makeFakeIndex([{ id: 'usda_2707823', score: 0.86 }]);
  const app = new Hono<any>();
  app.use('*', async (c, next) => {
    c.set('userId', 'u1');
    await next();
  });
  app.route('/', foodRoutes);
  const bindings = { DB: env.DB, AI: ai, FOODS_INDEX: idx };
  expect(await (await app.request('/?q=memela&parcial=1', {}, bindings)).json()).toEqual([]);
  expect(ai.run).not.toHaveBeenCalled();
  expect(await (await app.request('/?q=memela', {}, bindings)).json()).toHaveLength(1);
});
