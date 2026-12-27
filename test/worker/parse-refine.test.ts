import { env } from 'cloudflare:test';
import { beforeEach, it, expect } from 'vitest';
import { grantConsent, resetDb } from './helpers';
import { modelJsonSchema, parseMeal, parseMealInput } from '../../src/worker/meals/parse';

it('refine opcional: acepta ítems previos y corrección corta', () => {
  const ok = parseMealInput.safeParse({
    text: '2 tacos',
    slot: 'comida',
    refine: { previous_items: [{ name_es: 'Taco de pastor', grams: 180 }], correction: 'eran 3 tacos' },
  });
  expect(ok.success).toBe(true);
});

it('refine rechaza corrección larga, gramos fuera de rango y demasiados ítems', () => {
  const base = { text: 'x', slot: 'comida' as const };
  expect(
    parseMealInput.safeParse({ ...base, refine: { previous_items: [], correction: 'a'.repeat(201) } }).success,
  ).toBe(false);
  expect(
    parseMealInput.safeParse({ ...base, refine: { previous_items: [{ name_es: 'a', grams: 9000 }], correction: 'b' } })
      .success,
  ).toBe(false);
  const many = Array.from({ length: 31 }, () => ({ name_es: 'a', grams: 1 }));
  expect(parseMealInput.safeParse({ ...base, refine: { previous_items: many, correction: 'b' } }).success).toBe(false);
});

const IMG = `data:image/webp;base64,${btoa('RIFF\x04\x00\x00\x00WEBPVP8 ')}`;
const food = (o: any) => ({ name_es: 'x', match_id: null, grams: 100, confidence: 0.9, visible: true, ...o });

beforeEach(resetDb);

async function refine(
  reply: any,
  previous: any[] = [
    { ref: 0, name_es: 'Pollo guisado', grams: 220 },
    { ref: 1, name_es: 'Aceite', grams: 8 },
  ],
  extra: any = {},
) {
  await env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','u1@x.com','2026-12-09T12:00:00Z')").run();
  await grantConsent('u1').run();
  let sent: any;
  const provider = {
    name: 'fake',
    model: 'fake',
    async complete(req: any) {
      sent = req;
      return { text: JSON.stringify(reply) };
    },
  };
  const parsed = parseMealInput.parse({
    slot: 'comida',
    image: IMG,
    text: 'es atún',
    refine: { previous_items: previous, correction: 'es atún', ...extra },
  });
  const r: any = await parseMeal({ env, userId: 'u1', provider }, parsed);
  return { r, user: JSON.parse(sent.user), sent };
}

it('una aclaración manda ref al modelo y lo devuelve en alimentos y adiciones', async () => {
  const { r, user } = await refine({
    items: [food({ name_es: 'Atún a la mexicana', ref: 0 }), food({ name_es: 'Tortilla de maíz', ref: 'x' })],
    hidden_additions: [{ name_es: 'Aceite', grams: 8, reason: 'guisado', ref: 1 }],
    question: null,
  });
  expect(user.correccion.previos).toEqual([
    { ref: 0, name_es: 'Pollo guisado', grams: 220 },
    { ref: 1, name_es: 'Aceite', grams: 8 },
  ]);
  expect(r.items.map((i: any) => i.ref)).toEqual([0, null]);
  expect(r.hidden_additions[0].ref).toBe(1);
});

it('una aclaración no vuelve a guardar la foto', async () => {
  const antes = (await env.PHOTOS.list({ prefix: 'u1/' })).objects.length;
  const { r, sent } = await refine({
    items: [food({ name_es: 'Atún a la mexicana' })],
    hidden_additions: [],
    question: null,
  });
  expect(sent.images).toEqual([IMG]);
  expect(r.photo_key).toBeUndefined();
  expect((await env.PHOTOS.list({ prefix: 'u1/' })).objects).toHaveLength(antes);
});

it('el esquema estricto exige ref en alimentos y adiciones', () => {
  const { items, hidden_additions } = modelJsonSchema.properties;
  for (const list of [items, hidden_additions]) {
    expect(list.items.required).toContain('ref');
    expect((list.items.properties as any).ref).toEqual({ type: ['integer', 'null'] });
  }
});

it('si el primer análisis no dio alimentos, la aclaración sí guarda la foto', async () => {
  const { r } = await refine(
    { items: [food({ name_es: 'Atún a la mexicana' })], hidden_additions: [], question: null },
    [],
  );
  expect(r.photo_key).toMatch(/^u1\//);
});

it.each([
  ['la pantalla no tiene foto guardada', undefined, false, true],
  ['la pantalla ya tiene foto guardada', undefined, true, false],
  ['no hay alimentos, pero la foto ya se guardó', [], true, false],
])('has_photo decide si se guarda: %s', async (_caso, previous, has_photo, guarda) => {
  const { r, user } = await refine(
    { items: [food({ name_es: 'Atún a la mexicana' })], hidden_additions: [], question: null },
    previous,
    { has_photo },
  );
  expect(Boolean(r.photo_key)).toBe(guarda);
  expect(JSON.stringify(user)).not.toContain('has_photo');
});
