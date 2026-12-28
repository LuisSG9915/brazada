import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach, vi } from 'vitest';
import { grantConsent, makeFakeAi, makeFakeIndex, resetDb } from './helpers';
import { modelOutput, parseMeal } from '../../src/worker/meals/parse';
import type { AiProvider } from '../../src/worker/ai/provider';
import { localDate } from '../../src/shared/dates';
import { newId } from '../../src/shared/ids';

const NOW = '2026-12-09T12:00:00Z';

async function login(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, `${userId}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
    grantConsent(userId),
  ]);
  return { cookie: `sid=s_${userId}` };
}

const fake = (...texts: string[]): AiProvider & { calls: number } => {
  const p = {
    name: 'fake',
    model: 'fake',
    calls: 0,
    async complete() {
      const t = texts[Math.min(p.calls, texts.length - 1)];
      p.calls++;
      return { text: t };
    },
  };
  return p;
};
const out = (items: any[], extra: any = {}) =>
  JSON.stringify({ items, hidden_additions: [], question: null, ...extra });
const item = (o: any) => ({ name_es: 'x', match_id: null, grams: 100, confidence: 0.9, visible: true, ...o });
const input = { text: 'algo', slot: 'comida' as const };

beforeEach(resetDb);

it('el pedido de análisis lleva cacheTtl de 24 h para el AI Gateway', async () => {
  await login('u1');
  let captured: { cacheTtl?: number } | undefined;
  const p: AiProvider = {
    name: 'fake',
    model: 'fake',
    async complete(req) {
      captured = req;
      return { text: out([]) };
    },
  };
  await parseMeal({ env, userId: 'u1', provider: p }, { ...input, text: '2 tortillas' });
  expect(captured?.cacheTtl).toBe(86_400);
});

it('"2 tortillas y 2 huevos" → 2 ítems con food_id y nutrientes calculados', async () => {
  await login('u1');
  const p = fake(
    out([
      item({ name_es: 'Tortilla de maíz', match_id: 'usda_2707823', grams: 60 }),
      item({ name_es: 'Huevo entero', match_id: 'usda_171287', grams: 100 }),
    ]),
  );
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, { ...input, text: '2 tortillas y 2 huevos' });
  expect(r.items).toHaveLength(2);
  expect(r.items[0].food_id).toBe('usda_2707823');
  expect(r.items[0].nutrients!.kcal).toBeCloseTo(218 * 0.6, 0);
  expect(r.items[1].nutrients!.kcal).toBe(143);
  expect(r.error).toBeUndefined();
});

it('match_id inventado se ignora y se resuelve por FTS', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'tortilla de maiz', match_id: 'inventado_123', grams: 30 })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0].food_id).toBe('usda_2707823');
});

it('grams 5000 → 2000 con flag', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'Huevo', match_id: 'usda_171287', grams: 5000 })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0]).toMatchObject({ grams: 2000, ai_grams: 5000, flag: 'gramos_fuera_de_rango' });
});

it('nombre sin coincidencia → food_id null, flag sin_coincidencia', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'zzqxw', grams: 80 })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0]).toMatchObject({ food_id: null, nutrients: null, flag: 'sin_coincidencia', grams: 80 });
});

it('un taco (por match_id) devuelve su porción y sus medidas', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'Taco', match_id: 'usda_2708530', grams: 200 })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0]).toMatchObject({ food_id: 'usda_2708530', portion_label: '1 taco', portion_g: 100, grams: 200 });
  expect(Array.isArray(r.items[0].portions)).toBe(true);
  expect(r.items[0]).toHaveProperty('portion_source');
});

it('count y unit: los gramos salen de contar la porción, no de la IA', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'Taco', match_id: 'usda_2708530', grams: 180, count: 3, unit: 'taco' })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0]).toMatchObject({ ai_grams: 300, grams: 300 });
});

it('los gramos contados no se calibran: el factor corrige estimaciones de la IA, no cuentas', async () => {
  await login('u1');
  await env.DB.prepare('INSERT INTO portion_calibration (user_id, food_id, factor, samples) VALUES (?,?,?,?)')
    .bind('u1', 'usda_2708530', 1.67, 5)
    .run();
  const p = fake(out([item({ name_es: 'Taco', match_id: 'usda_2708530', grams: 180, count: 3, unit: 'taco' })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0]).toMatchObject({ ai_grams: 300, grams: 300 });
  expect(r.items[0].calibrated).toBeUndefined();
  expect(r.items[0].cal_factor ?? null).toBeNull();
});

it('el peso que dijo la persona gana: regla en el prompt, y con count y unit nulos se respetan los gramos', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'Taco', match_id: 'usda_2708530', grams: 180, count: null, unit: null })]));
  const complete = vi.spyOn(p, 'complete');
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, { ...input, text: '3 tacos de 60 g' });
  expect(JSON.stringify(complete.mock.calls[0])).toContain(
    JSON.stringify(
      '- Si la persona dio el peso o el tamaño (200 g, grande, chico), "count" y "unit" son null y "grams" respeta lo que dijo.',
    ).slice(1, -1),
  );
  expect(r.items[0]).toMatchObject({ ai_grams: 180, grams: 180 });
});

it('count de otra unidad (taza vs taco) usa los gramos de la IA', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'Taco', match_id: 'usda_2708530', grams: 180, count: 2, unit: 'taza' })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0]).toMatchObject({ ai_grams: 180, grams: 180 });
});

it('count malformado no rompe el análisis y usa los gramos de la IA', async () => {
  await login('u1');
  for (const count of ['tres', -1, 0, 99]) {
    const p = fake(out([item({ name_es: 'Taco', match_id: 'usda_2708530', grams: 180, count, unit: 'taco' })]));
    const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
    expect(r.items[0]).toMatchObject({ ai_grams: 180, grams: 180 });
  }
});

it('una respuesta sin count ni unit funciona como antes', () => {
  expect(modelOutput.safeParse({ items: [item({})], hidden_additions: [], question: null }).success).toBe(true);
  expect(
    modelOutput.safeParse({ items: [item({ count: null, unit: null })], hidden_additions: [], question: null }).success,
  ).toBe(true);
});

it('un platillo con medidas extra (por búsqueda de texto) las devuelve parseadas', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'pozole', grams: 400 })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0].food_id).toBe('usda_2707129');
  expect(r.items[0].portion_label).toBe('1 plato');
  expect(r.items[0].portions).toContainEqual({ label: '1 plato grande', grams: 500 });
});

it('sin coincidencia: porción nula y portions []', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'zzqxw', grams: 80 })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0]).toMatchObject({ portion_g: null, portion_label: null, portion_source: null, portions: [] });
});

it('hidden_additions se resuelven igual', async () => {
  await login('u1');
  const p = fake(
    out([item({ name_es: 'Huevo', match_id: 'usda_171287' })], {
      hidden_additions: [{ name_es: 'zzqxw aceite', grams: 10, reason: 'frito' }],
    }),
  );
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, { ...input, cooking_method: 'frito' });
  expect(r.hidden_additions[0]).toMatchObject({ food_id: null, flag: 'sin_coincidencia', confidence: 0.5 });
});

it('modelo devuelve basura dos veces → {items:[], error:"no_entendido"}', async () => {
  await login('u1');
  const p = fake('basura', '{"nope":1}');
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r).toEqual({ items: [], hidden_additions: [], question: null, error: 'no_entendido' });
});

it('ruta: cuerpo inválido → 400', async () => {
  const h = await login('u1');
  const res = await SELF.fetch('https://x/api/meals/parse', {
    method: 'POST',
    headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify({ text: '', slot: 'comida' }),
  });
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'datos_invalidos' });
});

it('cuota → 429', async () => {
  const h = await login('u1');
  const today = localDate(new Date().toISOString(), 'America/Mexico_City');
  await env.DB.batch(
    Array.from({ length: 60 }, () =>
      env.DB.prepare(
        "INSERT INTO ai_runs (id,user_id,kind,provider,model,status,local_date,created_at) VALUES (?,'u1','k','p','m','ok',?,'2026-12-09T00:00:00Z')",
      ).bind(newId(), today),
    ),
  );
  const res = await SELF.fetch('https://x/api/meals/parse', {
    method: 'POST',
    headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'dos huevos', slot: 'comida' }),
  });
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ error: 'cuota_ia' });
});

it('foto + plate_diameter_cm envía images al proveedor, incluye referencia y devuelve ai_run_id', async () => {
  await login('u1');
  await env.DB.prepare("UPDATE profiles SET plate_diameter_cm = ? WHERE user_id = 'u1'").bind(26).run();
  let capturedReq: any;
  const p: AiProvider = {
    name: 'fake',
    model: 'fake',
    async complete(req) {
      capturedReq = req;
      return {
        text: out([
          item({ name_es: 'Tortilla de maíz', match_id: 'usda_2707823', grams: 60 }),
          item({ name_es: 'Huevo entero', match_id: 'usda_171287', grams: 100 }),
        ]),
      };
    },
  };
  const dataUrl = `data:image/webp;base64,${btoa('RIFF\x04\x00\x00\x00WEBPVP8 ')}`;
  const r: any = await parseMeal(
    { env, userId: 'u1', provider: p },
    { image: dataUrl, text: 'sin aceite', slot: 'comida', cooking_method: 'asado' },
  );
  expect(capturedReq.images).toEqual([dataUrl]);
  expect(JSON.parse(capturedReq.user)).toMatchObject({
    modo: 'photo',
    texto: 'sin aceite',
    momento: 'comida',
    metodo_coccion: 'asado',
    referencia: { diametro_plato_cm: 26 },
  });
  expect(r.items).toHaveLength(2);
  expect(r.ai_run_id).toBeTypeOf('string');
  expect(r.photo_key).toMatch(/^u1\/[A-Za-z0-9_-]+\.webp$/);
  const obj = await env.PHOTOS.get(r.photo_key);
  expect(obj).not.toBeNull();
  expect(obj!.httpMetadata?.contentType).toBe('image/webp');
});

it('ruta: GET /api/meals/photo/:uid/:file sirve solo al dueño y 404 a otro usuario', async () => {
  const h1 = await login('u1');
  const h2 = await login('u2');
  const p = fake(out([item({ name_es: 'Huevo entero', match_id: 'usda_171287', grams: 100 })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, { image: IMG, slot: 'comida' });

  const own = await SELF.fetch(`https://x/api/meals/photo/${r.photo_key}`, { headers: h1 });
  expect(own.status).toBe(200);
  expect(own.headers.get('content-type')).toBe('image/webp');
  expect((await own.arrayBuffer()).byteLength).toBe(16);

  const other = await SELF.fetch(`https://x/api/meals/photo/${r.photo_key}`, { headers: h2 });
  expect(other.status).toBe(404);
});

it('ruta: imagen inválida → 400 y foto válida sin texto pasa validación', async () => {
  const h = await login('u1');
  const bad = await SELF.fetch('https://x/api/meals/parse', {
    method: 'POST',
    headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify({ image: 'https://evil.example/a.jpg', slot: 'comida' }),
  });
  expect(bad.status).toBe(400);
  expect(await bad.json()).toEqual({ error: 'datos_invalidos' });

  const spoof = await SELF.fetch('https://x/api/meals/parse', {
    method: 'POST',
    headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify({ image: `data:image/webp;base64,${btoa('<html></html>')}`, slot: 'comida' }),
  });
  expect(spoof.status).toBe(400);
  expect(await spoof.json()).toEqual({ error: 'datos_invalidos' });

  const today = localDate(new Date().toISOString(), 'America/Mexico_City');
  await env.DB.batch(
    Array.from({ length: 60 }, () =>
      env.DB.prepare(
        "INSERT INTO ai_runs (id,user_id,kind,provider,model,status,local_date,created_at) VALUES (?,'u1','k','p','m','ok',?,'2026-12-09T00:00:00Z')",
      ).bind(newId(), today),
    ),
  );
  const okShape = await SELF.fetch('https://x/api/meals/parse', {
    method: 'POST',
    headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify({ image: IMG, slot: 'comida' }),
  });
  // Llega hasta parseMeal (429 por cuota) en lugar de fallar validación (400)
  expect(okShape.status).toBe(429);
});

it('carga portion_calibration en una sola consulta IN (...) sin N+1 para múltiples ítems', async () => {
  await login('u1');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO portion_calibration (user_id, food_id, factor, samples) VALUES (?,?,?,?)').bind(
      'u1',
      'usda_2707823',
      1.25,
      5,
    ),
    env.DB.prepare('INSERT INTO portion_calibration (user_id, food_id, factor, samples) VALUES (?,?,?,?)').bind(
      'u1',
      'usda_171287',
      0.8,
      6,
    ),
  ]);
  const p = fake(
    out([
      item({ name_es: 'Tortilla de maíz', match_id: 'usda_2707823', grams: 60 }),
      item({ name_es: 'Huevo entero', match_id: 'usda_171287', grams: 100 }),
    ]),
  );
  const prepareSpy = vi.spyOn(env.DB, 'prepare');
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);

  const calQueries = prepareSpy.mock.calls.filter(([sql]) => /FROM portion_calibration/i.test(sql));
  expect(calQueries).toHaveLength(1);
  expect(calQueries[0][0]).toMatch(/\bIN\s*\(/i);
  expect(r.items[0]).toMatchObject({ food_id: 'usda_2707823', grams: 75, ai_grams: 60, calibrated: true });
  expect(r.items[1]).toMatchObject({ food_id: 'usda_171287', grams: 80, ai_grams: 100, calibrated: true });
  prepareSpy.mockRestore();
});

it('modelOutput acota items a máx 30 y hidden_additions a máx 20', () => {
  const tooManyItems = Array.from({ length: 31 }, (_, i) => item({ name_es: `food_${i}` }));
  expect(modelOutput.safeParse({ items: tooManyItems, hidden_additions: [], question: null }).success).toBe(false);

  const tooManyHidden = Array.from({ length: 21 }, (_, i) => ({ name_es: `oil_${i}`, grams: 5, reason: 'frito' }));
  expect(modelOutput.safeParse({ items: [], hidden_additions: tooManyHidden, question: null }).success).toBe(false);

  const maxAllowed = {
    items: Array.from({ length: 30 }, (_, i) => item({ name_es: `food_${i}` })),
    hidden_additions: Array.from({ length: 20 }, (_, i) => ({ name_es: `oil_${i}`, grams: 5, reason: 'frito' })),
    question: null,
  };
  expect(modelOutput.safeParse(maxAllowed).success).toBe(true);
});

it('grams_source: cuenta si contó piezas, texto si no, foto con imagen (también en hidden_additions)', async () => {
  await login('u1');
  const counted = item({ name_es: 'Taco', match_id: 'usda_2708530', grams: 180, count: 3, unit: 'taco' });
  const plain = item({ name_es: 'Tortilla de maíz', match_id: 'usda_2707823', grams: 60, count: null, unit: null });
  const hidden = { name_es: 'zzqxw aceite', grams: 5, reason: 'frito' };
  const txt: any = await parseMeal(
    { env, userId: 'u1', provider: fake(out([counted, plain], { hidden_additions: [hidden] })) },
    input,
  );
  expect(txt.items.map((i: any) => i.grams_source)).toEqual(['cuenta', 'texto']);
  expect(txt.hidden_additions.map((i: any) => i.grams_source)).toEqual(['texto']);
  const img: any = await parseMeal(
    { env, userId: 'u1', provider: fake(out([counted, plain], { hidden_additions: [hidden] })) },
    { ...input, image: IMG },
  );
  expect(img.items.map((i: any) => i.grams_source)).toEqual(['cuenta', 'foto']);
  expect(img.hidden_additions.map((i: any) => i.grams_source)).toEqual(['foto']);
});

const IMG = `data:image/webp;base64,${btoa('RIFF\x04\x00\x00\x00WEBPVP8 ')}`;
async function food(id: string, name: string, label: string, grams: number) {
  await env.DB.prepare(
    `INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, default_portion_g, portion_label, updated_at)
     VALUES (?, 'u1', 'user', ?, 100, 10, 10, 2, ?, ?, ?)`,
  )
    .bind(id, name, grams, label, NOW)
    .run();
}
const sources = (r: any) => r.items.map((i: any) => i.grams_source);

it('un plato o una taza contados siguen siendo estimación; las piezas no', async () => {
  await login('u1');
  await food('f_guiso', 'Guiso zzq', '1 plato', 350);
  await food('f_sopa', 'Sopa zzq', '1 taza', 240);
  await env.DB.prepare('INSERT INTO portion_calibration (user_id, food_id, factor, samples) VALUES (?,?,?,?)')
    .bind('u1', 'f_guiso', 1.5, 9)
    .run();
  const plato = fake(out([item({ name_es: 'Guiso zzq', match_id: 'f_guiso', grams: 500, count: 1, unit: 'plato' })]));
  const foto: any = await parseMeal({ env, userId: 'u1', provider: plato }, { slot: 'comida', image: IMG });
  expect(foto.items[0]).toMatchObject({ grams: 350, ai_grams: 350, grams_source: 'foto' });
  expect(foto.items[0].cal_factor).toBeUndefined();
  const taza = fake(out([item({ name_es: 'Sopa zzq', match_id: 'f_sopa', grams: 300, count: 1, unit: 'taza' })]));
  const texto: any = await parseMeal({ env, userId: 'u1', provider: taza }, { ...input, text: '1 taza de sopa' });
  expect(texto.items[0]).toMatchObject({ grams: 240, grams_source: 'texto' });
  const tacos = fake(out([item({ name_es: 'Taco', match_id: 'usda_2708530', grams: 180, count: 3, unit: 'tacos' })]));
  expect(sources(await parseMeal({ env, userId: 'u1', provider: tacos }, { ...input, text: '3 tacos' }))).toEqual([
    'cuenta',
  ]);
});

it('el peso que escribió la persona es "persona" y no se calibra', async () => {
  await login('u1');
  await food('f_pollo', 'Pollo zzq', '1 pieza', 120);
  const pollo = (grams: number) => fake(out([item({ name_es: 'Pollo zzq', match_id: 'f_pollo', grams })]));
  const run = (text: string, grams = 200) =>
    parseMeal({ env, userId: 'u1', provider: pollo(grams) }, { ...input, text }) as Promise<any>;
  expect((await run('200 g de pollo')).items[0]).toMatchObject({ grams: 200, grams_source: 'persona' });
  expect(sources(await run('pollo'))).toEqual(['texto']);
  expect(sources(await run('200 g de pollo', 202))).toEqual(['texto']);

  await env.DB.prepare('INSERT INTO portion_calibration (user_id, food_id, factor, samples) VALUES (?,?,?,?)')
    .bind('u1', 'f_pollo', 1.2, 9)
    .run();
  const r = await run('200 g de pollo');
  expect(r.items[0]).toMatchObject({ grams: 200, ai_grams: 200, grams_source: 'persona' });
  expect(r.items[0].cal_factor).toBeUndefined();
  expect(r.items[0].calibrated).toBeUndefined();
  expect((await run('pollo')).items[0]).toMatchObject({ grams: 240, cal_factor: 1.2, grams_source: 'texto' });
});

it('un peso dicho una vez no alcanza para dos alimentos con los mismos gramos', async () => {
  await login('u1');
  const dos = () => fake(out([item({ name_es: 'zzqa', grams: 200 }), item({ name_es: 'zzqb', grams: 200 })]));
  expect(
    sources(await parseMeal({ env, userId: 'u1', provider: dos() }, { ...input, text: '200 g de pollo y arroz' })),
  ).toEqual(['texto', 'texto']);
  expect(
    sources(
      await parseMeal({ env, userId: 'u1', provider: dos() }, { ...input, text: '200 g de pollo y 200 g de arroz' }),
    ),
  ).toEqual(['persona', 'persona']);
});

it('peso en la nota de la foto y en la aclaración; nunca el de los ítems previos ni en adiciones ocultas', async () => {
  await login('u1');
  const uno = (n = 1) =>
    fake(
      out(
        Array.from({ length: n }, (_, k) => item({ name_es: `zzq${k}`, grams: 150 })),
        { hidden_additions: [{ name_es: 'zzq aceite', grams: 150, reason: 'frito' }] },
      ),
    );
  const refine = (correction: string) => ({ previous_items: [{ name_es: '150 g de pollo', grams: 150 }], correction });
  const nota: any = await parseMeal(
    { env, userId: 'u1', provider: uno() },
    { slot: 'comida', image: IMG, text: '150 g de pollo' },
  );
  expect(sources(nota)).toEqual(['persona']);
  expect(nota.hidden_additions[0].grams_source).toBe('foto');
  // Sin nota: solo la aclaración trae el peso.
  expect(
    sources(
      await parseMeal(
        { env, userId: 'u1', provider: uno() },
        { slot: 'comida', image: IMG, refine: refine('eran 150 g') },
      ),
    ),
  ).toEqual(['persona']);
  expect(
    sources(
      await parseMeal({ env, userId: 'u1', provider: uno() }, { ...input, text: 'pollo', refine: refine('sin piel') }),
    ),
  ).toEqual(['texto']);
  // La pantalla repite la aclaración dentro del texto: se cuenta una sola vez.
  expect(
    sources(
      await parseMeal(
        { env, userId: 'u1', provider: uno(2) },
        { ...input, text: 'pollo y arroz. 150 g de pollo', refine: refine('150 g de pollo') },
      ),
    ),
  ).toEqual(['texto', 'texto']);
});

/** Analiza un alimento con un índice de parecidos falso. */
async function parseSimilar(o: any, matches: Array<{ id: string; score: number }> = []): Promise<any> {
  await login('u1');
  const fakeEnv = { ...env, AI: makeFakeAi(), FOODS_INDEX: makeFakeIndex(matches) } as any;
  return parseMeal({ env: fakeEnv, userId: 'u1', provider: fake(out([item(o)])) }, input);
}

it('un parecido con otra proteína se descarta y gana el que la comparte', async () => {
  const r = await parseSimilar({ name_es: 'Cazuela de atún zzq' }, [
    { id: 'usda_172389', score: 0.9 }, // Muslo de pollo guisado
    { id: 'mx_calabacitas', score: 0.85 }, // sin proteína
    { id: 'usda_173709', score: 0.7 }, // Atún en agua drenado
  ]);
  expect(r.items[0]).toMatchObject({ food_id: 'usda_173709', food_name: 'Atún en agua drenado' });
});

it('sin un parecido que comparta la proteína se usa el que no menciona ninguna', async () => {
  const r = await parseSimilar({ name_es: 'Cazuela de atún zzq' }, [
    { id: 'usda_172389', score: 0.9 },
    { id: 'mx_calabacitas', score: 0.85 },
  ]);
  expect(r.items[0]).toMatchObject({ food_id: 'mx_calabacitas', food_name: 'Calabacitas con elote y queso' });
});

it('si todos los parecidos son de otra proteína, la persona elige', async () => {
  const r = await parseSimilar({ name_es: 'Cazuela de atún zzq' }, [{ id: 'usda_172389', score: 0.9 }]);
  expect(r.items[0]).toMatchObject({ food_id: null, flag: 'sin_coincidencia' });
  expect(r.items[0].food_name).toBeUndefined();
});

it('un parecido de atún sirve para "pescado"', async () => {
  const r = await parseSimilar({ name_es: 'Cazuela de pescado zzq' }, [{ id: 'usda_2706828', score: 0.9 }]);
  expect(r.items[0].food_id).toBe('usda_2706828'); // Ensalada de atún: un pescado
});

it('un match_id con otra proteína se ignora', async () => {
  const r = await parseSimilar({ name_es: 'Atún a la mexicana', match_id: 'usda_172389' });
  expect(r.items[0].food_id).toBe('mx_atun_mexicana');
});

it('un match_id cuyo nombre no menciona proteína se respeta', async () => {
  const r = await parseSimilar({ name_es: 'Chilaquiles con pollo', match_id: 'usda_2708505' });
  expect(r.items[0].food_id).toBe('usda_2708505');
});

it('los alias del alimento también cuentan: un parecido cuyo alias es de pollo no sirve para atún', async () => {
  await login('u1');
  await env.DB.prepare(
    "INSERT INTO foods (id, owner_user_id, source, name_es, aliases, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('casa_u1','u1','user','Guisado de la casa','pollo',150,15,5,8,?)",
  )
    .bind(NOW)
    .run();
  const fakeEnv = { ...env, AI: makeFakeAi(), FOODS_INDEX: makeFakeIndex([{ id: 'casa_u1', score: 0.9 }]) } as any;
  const r: any = await parseMeal(
    { env: fakeEnv, userId: 'u1', provider: fake(out([item({ name_es: 'Cazuela de atún zzq' })])) },
    input,
  );
  expect(r.items[0].food_id).toBeNull();
});

const PREGUNTA = '¿Es correcto «Pollo guisado»? Si no, escribe qué es.';
const pollo = (confidence: number, o: any = {}) => item({ name_es: 'Pollo guisado', confidence, ...o });

it.each([
  ['duda de la proteína', [pollo(0.62)], {}, PREGUNTA],
  ['sin duda', [pollo(0.75)], {}, null],
  ['justo en el límite', [pollo(0.7)], {}, null],
  ['sin proteína', [item({ name_es: 'Cebolla', confidence: 0.4 })], {}, null],
  ['no visible', [pollo(0.5, { visible: false })], {}, null],
  ['la nota ya dice la proteína', [pollo(0.62)], { text: 'es pollo' }, null],
  ['la nota niega la proteína', [pollo(0.62)], { text: 'no es pollo' }, PREGUNTA],
  ['la nota habla de otra cosa', [pollo(0.62)], { text: 'sin aceite' }, PREGUNTA],
  [
    'pregunta por el de menor confianza',
    [item({ name_es: 'Huevo cocido', confidence: 0.65 }), pollo(0.5)],
    {},
    PREGUNTA,
  ],
])('pregunta en fotos: %s', async (_caso, items, extra, esperado) => {
  await login('u1');
  const r: any = await parseMeal(
    { env, userId: 'u1', provider: fake(out(items)) },
    { slot: 'comida', image: IMG, ...extra },
  );
  expect(r.question).toBe(esperado);
});

it('la pregunta de la IA se respeta y una vacía cuenta como ninguna', async () => {
  await login('u1');
  const ask = async (question: string) =>
    (
      (await parseMeal(
        { env, userId: 'u1', provider: fake(out([pollo(0.5)], { question })) },
        { slot: 'comida', image: IMG },
      )) as any
    ).question;
  expect(await ask('¿Maíz o harina?')).toBe('¿Maíz o harina?');
  expect(await ask(' ')).toBe(PREGUNTA);
});

it('no pregunta por la proteína con texto ni después de una aclaración', async () => {
  await login('u1');
  const p = () => fake(out([pollo(0.5)]));
  expect(((await parseMeal({ env, userId: 'u1', provider: p() }, input)) as any).question).toBeNull();
  const refine = { previous_items: [], correction: 'sin aceite' };
  expect(
    ((await parseMeal({ env, userId: 'u1', provider: p() }, { slot: 'comida', image: IMG, refine })) as any).question,
  ).toBeNull();
});

it.each([
  ['Atún sellado zzq', 'Tilapia%'], // su alias dice "pescado"
  ['Carne molida de pavo zzq', 'Carne molida de res%'],
])('"%s" no se registra como otro animal por una palabra genérica', async (name_es, like) => {
  const f = (await env.DB.prepare('SELECT id FROM foods WHERE owner_user_id IS NULL AND name_es LIKE ? LIMIT 1')
    .bind(like)
    .first<any>())!;
  expect(f).toBeTruthy();
  const r = await parseSimilar({ name_es }, [{ id: f.id, score: 0.9 }]);
  expect(r.items[0].food_id).toBeNull();
});

it('"Mojarra frita" acepta la tilapia del catálogo, que tiene ese alias', async () => {
  const similar = await parseSimilar({ name_es: 'Mojarra frita zzq' }, [{ id: 'usda_175177', score: 0.9 }]);
  expect(similar.items[0].food_id).toBe('usda_175177');
});

it('un match_id de tilapia sirve para mojarra', async () => {
  const r = await parseSimilar({ name_es: 'Mojarra frita zzq', match_id: 'usda_175177' });
  expect(r.items[0].food_id).toBe('usda_175177');
});

it('no registra un alimento distinto solo porque su nombre contiene la palabra', async () => {
  await login('u1');
  const names = ['chile', 'pescado', 'sal', 'avena', 'arroz', 'huevos revueltos', 'plátano'];
  const r: any = await parseMeal(
    { env, userId: 'u1', provider: fake(out(names.map((name_es) => item({ name_es })))) },
    input,
  );
  const got = Object.fromEntries(r.items.map((i: any) => [i.name_es, [i.food_name ?? null, i.flag ?? null]]));
  expect(got.chile[1]).toBe('por_confirmar');
  expect(got.pescado).toEqual(['Tilapia cocida', null]);
  expect(got.sal).toEqual([null, 'sin_coincidencia']);
  expect(got.avena).toEqual(['Avena cocida con agua', null]);
  expect(got.arroz).toEqual(['Arroz blanco cocido', null]);
  expect(got['huevos revueltos']).toEqual(['Huevo revuelto', null]);
  expect(got['plátano']).toEqual(['Plátano', null]);
});
