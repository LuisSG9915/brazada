import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { readLabel, estimatePortion } from '../../src/worker/foods/ai';
import type { AiProvider, AiRequest } from '../../src/worker/ai/provider';

const NOW = '2026-12-09T12:00:00Z';
const IMG = 'data:image/png;base64,iVBORw0KGgo=';

async function login(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, `${userId}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
  ]);
  return { cookie: `sid=s_${userId}` };
}

const fake = (...texts: string[]) => {
  const p = {
    name: 'fake',
    model: 'fake',
    calls: 0,
    reqs: [] as AiRequest[],
    async complete(req: AiRequest) {
      p.reqs.push(req);
      const t = texts[Math.min(p.calls, texts.length - 1)];
      p.calls++;
      return { text: t };
    },
  };
  return p satisfies AiProvider & { calls: number };
};
const label = (o: any = {}) =>
  JSON.stringify({
    name_es: 'Galleta',
    brand: 'Marca',
    basis: '100g',
    portion_g: null,
    portion_label: null,
    kcal: 450,
    protein_g: 6,
    carbs_g: 70,
    fat_g: 15,
    fiber_g: 2,
    sodium_mg: 300,
    ...o,
  });
const ctx = (provider: any) => ({ env, userId: 'u1', kind: 'food_label', provider });

beforeEach(resetDb);

it('etiqueta por 100 g: draft igual, foto en R2', async () => {
  await login('u1');
  const r: any = await readLabel(ctx(fake(label())), IMG);
  expect(r.ok).toBe(true);
  expect(r.read.draft).toMatchObject({ name_es: 'Galleta', brand: 'Marca', kcal: 450, protein_g: 6, sodium_mg: 300 });
  expect(r.read.draft.portion_source).toBeUndefined();
  expect(r.read.label_photo_key.startsWith('labels/u1/')).toBe(true);
  expect(await env.PHOTOS.get(r.read.label_photo_key)).not.toBeNull();
});

it('etiqueta con gramos de porción: portion_source etiqueta', async () => {
  await login('u1');
  const r: any = await readLabel(
    ctx(fake(label({ basis: 'portion', portion_g: 30, portion_label: '1 galleta', kcal: 120 }))),
    IMG,
  );
  expect(r.read.draft).toMatchObject({
    kcal: 400,
    default_portion_g: 30,
    portion_label: '1 galleta',
    portion_source: 'etiqueta',
  });
});

it('porción sin gramos: sin nutrientes, conserva nombre y marca', async () => {
  await login('u1');
  const r: any = await readLabel(
    ctx(fake(label({ basis: 'portion', portion_g: null, portion_label: '1 pieza' }))),
    IMG,
  );
  expect(r.read.draft.kcal).toBeUndefined();
  expect(r.read.draft.protein_g).toBeUndefined();
  expect(r.read.draft).toMatchObject({ name_es: 'Galleta', brand: 'Marca', portion_label: '1 pieza' });
  expect(r.read.draft.portion_source).toBeUndefined();
});

it('valor fuera de rango se omite', async () => {
  await login('u1');
  const r: any = await readLabel(ctx(fake(label({ kcal: 1500 }))), IMG);
  expect(r.read.draft.kcal).toBeUndefined();
  expect(r.read.draft.protein_g).toBe(6);
});

it('basura dos veces: no_entendido y sin foto en R2', async () => {
  await login('u1');
  const before = (await env.PHOTOS.list({ prefix: 'labels/u1/' })).objects.length;
  const r: any = await readLabel(ctx(fake('basura')), IMG);
  expect(r).toEqual({ ok: false, error: 'no_entendido' });
  expect((await env.PHOTOS.list({ prefix: 'labels/u1/' })).objects.length).toBe(before);
});

it('porción: grams 10 y 5000', async () => {
  await login('u1');
  const c = { env, userId: 'u1', kind: 'portion_estimate' };
  const input = { name_es: 'Pan tostado', brand: 'Bimbo', portion_label: '1 rebanada' };
  const p = fake('{"grams":10}');
  expect(await estimatePortion({ ...c, provider: p }, input)).toEqual({ ok: true, grams: 10 });
  expect(p.reqs[0].system).not.toContain('Pan tostado');
  expect(p.reqs[0].system).not.toContain('Bimbo');
  expect(p.reqs[0].system).not.toContain('1 rebanada');
  expect(JSON.parse(p.reqs[0].user)).toEqual({ alimento: 'Pan tostado', marca: 'Bimbo', porcion: '1 rebanada' });
  expect(await estimatePortion({ ...c, provider: fake('{"grams":5000}') }, input)).toEqual({
    ok: false,
    error: 'no_entendido',
  });
});

it('rutas: imagen inválida → 400', async () => {
  const { cookie } = await login('u1');
  const h = { cookie, 'content-type': 'application/json' };
  const a = await SELF.fetch('http://x/api/foods/label', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({ image: 'x' }),
  });
  expect(a.status).toBe(400);
  const fakeImg = `data:image/webp;base64,${btoa('<html></html>')}`;
  const spoof = await SELF.fetch('http://x/api/foods/label', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({ image: fakeImg }),
  });
  expect(spoof.status).toBe(400);
  const b = await SELF.fetch('http://x/api/foods/portion-estimate', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({}),
  });
  expect(b.status).toBe(400);
});
