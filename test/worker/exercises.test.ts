import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';

const NOW = '2026-12-09T12:00:00Z';
async function login(u: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(`s_${u}`, u),
  ]);
  return { cookie: `sid=s_${u}` };
}
beforeEach(resetDb);

it('hay al menos 40 ejercicios globales', async () => {
  const r = await env.DB.prepare('SELECT count(*) n FROM exercises WHERE owner_user_id IS NULL').first<{ n: number }>();
  expect(r!.n).toBeGreaterThanOrEqual(40);
});

it('busca por nombre sin importar acentos ni mayúsculas', async () => {
  const h = await login('u1');
  const hits = await (await SELF.fetch('https://x/api/exercises?q=press%20banca', { headers: h })).json<any[]>();
  expect(hits[0]).toMatchObject({ name: 'Press de banca', muscle_groups: expect.arrayContaining(['pecho']) });
  const hits2 = await (await SELF.fetch('https://x/api/exercises?q=SENTADILLA', { headers: h })).json<any[]>();
  expect(hits2.length).toBeGreaterThan(0);
});

it('ejercicios propios solo los ve su dueño', async () => {
  const h1 = await login('u1');
  const h2 = await login('u2');
  await env.DB.prepare("INSERT INTO exercises (id, owner_user_id, name, muscle_groups) VALUES ('mine','u1','Press de banca con pausa','[\"pecho\"]')").run();
  expect((await (await SELF.fetch('https://x/api/exercises?q=pausa', { headers: h1 })).json<any[]>()).map((x) => x.id)).toEqual(['mine']);
  expect(await (await SELF.fetch('https://x/api/exercises?q=pausa', { headers: h2 })).json<any[]>()).toEqual([]);
});

it('sin q lista todos los globales (para elegir)', async () => {
  const h = await login('u1');
  expect((await (await SELF.fetch('https://x/api/exercises', { headers: h })).json<any[]>()).length).toBeGreaterThanOrEqual(40);
});

it('salto con cuerda: se encuentra por "cuerda", es de casa y trae dos fotos', async () => {
  const h = await login('u1');
  const hits = await (await SELF.fetch('https://x/api/exercises?q=cuerda', { headers: h })).json<any[]>();
  expect(hits[0]).toMatchObject({ id: 'fx_Rope_Jumping', name: 'Salto con cuerda', place: 'casa', images: ['/ex/Rope_Jumping/0.jpg', '/ex/Rope_Jumping/1.jpg'] });
});

it('filtra por lugar y conserva los ejercicios previos con sus fotos', async () => {
  const h = await login('u1');
  const ligas = await (await SELF.fetch('https://x/api/exercises?place=ligas', { headers: h })).json<any[]>();
  expect(ligas.length).toBeGreaterThanOrEqual(14);
  expect(ligas.every((x) => x.place === 'ligas')).toBe(true);
  const banca = await (await SELF.fetch('https://x/api/exercises?q=press%20de%20banca', { headers: h })).json<any[]>();
  expect(banca[0]).toMatchObject({ id: 'ex_press_banca', place: 'barra', images: ['/ex/Barbell_Bench_Press_-_Medium_Grip/0.jpg', '/ex/Barbell_Bench_Press_-_Medium_Grip/1.jpg'] });
  const total = await (await SELF.fetch('https://x/api/exercises', { headers: h })).json<any[]>();
  expect(total.length).toBeGreaterThanOrEqual(150);
});

it('ejercicios sin foto devuelven images vacío', async () => {
  const h = await login('u1');
  const hits = await (await SELF.fetch('https://x/api/exercises?q=bird%20dog', { headers: h })).json<any[]>();
  expect(hits[0]).toMatchObject({ id: 'ex_bird_dog', images: [], place: 'casa' });
});

it('place=gimnasio incluye barra, máquinas y poleas', async () => {
  const h = await login('u1');
  const gym = await (await SELF.fetch('https://x/api/exercises?place=gimnasio', { headers: h })).json<any[]>();
  const ids = gym.map((x) => x.id);
  expect(ids).toContain('ex_press_banca');
  expect(ids).toContain('ex_prensa');
  expect(ids).toContain('ex_face_pull');
  expect(gym.every((x) => ['gimnasio', 'barra', 'maquinas', 'poleas'].includes(x.place))).toBe(true);
});
