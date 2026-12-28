import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { strengthCatalog } from '../../src/shared/combined-session';
import { isMobility, levelOf } from '../../src/shared/exercise-meta';
import { deriveReadinessAndConstraints } from '../../src/shared/readiness';
import { filterGymTemplates, isExerciseAllowed } from '../../src/shared/workout-templates';
import { searchExercises } from '../../src/worker/exercises/routes';

const NOW = '2026-12-09T12:00:00Z';
async function login(u: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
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
  await env.DB.prepare(
    "INSERT INTO exercises (id, owner_user_id, name, muscle_groups) VALUES ('mine','u1','Press de banca con pausa','[\"pecho\"]')",
  ).run();
  expect(
    (await (await SELF.fetch('https://x/api/exercises?q=pausa', { headers: h1 })).json<any[]>()).map((x) => x.id),
  ).toEqual(['mine']);
  expect(await (await SELF.fetch('https://x/api/exercises?q=pausa', { headers: h2 })).json<any[]>()).toEqual([]);
});

it('sin q lista todos los globales (para elegir)', async () => {
  const h = await login('u1');
  expect(
    (await (await SELF.fetch('https://x/api/exercises', { headers: h })).json<any[]>()).length,
  ).toBeGreaterThanOrEqual(40);
});

it('salto con cuerda: se encuentra por "cuerda", es de casa y trae dos fotos', async () => {
  const h = await login('u1');
  const hits = await (await SELF.fetch('https://x/api/exercises?q=cuerda', { headers: h })).json<any[]>();
  expect(hits.find((x) => x.id === 'fx_Rope_Jumping')).toMatchObject({
    id: 'fx_Rope_Jumping',
    name: 'Salto con cuerda',
    place: 'casa',
    images: ['/ex/Rope_Jumping/0.jpg', '/ex/Rope_Jumping/1.jpg'],
  });
});

it('filtra por lugar y conserva los ejercicios previos con sus fotos', async () => {
  const h = await login('u1');
  const ligas = await (await SELF.fetch('https://x/api/exercises?place=ligas', { headers: h })).json<any[]>();
  expect(ligas.length).toBeGreaterThanOrEqual(14);
  expect(ligas.every((x) => x.place === 'ligas')).toBe(true);
  const banca = await (await SELF.fetch('https://x/api/exercises?q=press%20de%20banca', { headers: h })).json<any[]>();
  expect(banca[0]).toMatchObject({
    id: 'ex_press_banca',
    place: 'barra',
    images: ['/ex/Barbell_Bench_Press_-_Medium_Grip/0.jpg', '/ex/Barbell_Bench_Press_-_Medium_Grip/1.jpg'],
  });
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

const send = (h: Record<string, string>, method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x/api/exercises${path}`, {
    method,
    headers: { ...h, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const list = async (h: Record<string, string>, qs = '') =>
  (await SELF.fetch(`https://x/api/exercises${qs}`, { headers: h })).json<any[]>();

it('crear, cambiar y quitar un ejercicio propio; nadie más puede tocarlo', async () => {
  const h1 = await login('u1'),
    h2 = await login('u2');
  const input = { name: 'Remo en máquina azul', muscle: 'espalda', place: 'gimnasio' };
  const res = await send(h1, 'POST', '', input);
  expect(res.status).toBe(201);
  const x = await res.json<any>();
  expect(x).toMatchObject({ name: input.name, muscle_groups: ['espalda'], owner: 'mio' });
  expect((await send(h1, 'POST', '', { ...input, name: 'REMO EN MAQUINA AZUL' })).status).toBe(409);
  expect((await send(h1, 'POST', '', { ...input, name: 'x', muscle: 'espalda' })).status).toBe(400);
  expect((await send(h1, 'POST', '', { ...input, name: 'Otro', muscle: 'nariz' })).status).toBe(400);
  expect((await send(h2, 'PUT', `/${x.id}`, input)).status).toBe(404);
  expect((await send(h2, 'DELETE', `/${x.id}`)).status).toBe(404);
  expect((await send(h1, 'PUT', '/ex_colgarse', input)).status).toBe(409);
  expect((await send(h1, 'PUT', '/ex_colgarse', { ...input, name: 'Mío' })).status).toBe(404);
  expect((await send(h1, 'DELETE', '/ex_colgarse')).status).toBe(404);
  expect((await send(h1, 'PUT', `/${x.id}`, { ...input, name: 'Remo azul' })).status).toBe(200);
  expect((await send(h1, 'DELETE', `/${x.id}`)).status).toBe(200);
  expect((await list(h1)).some((e) => e.id === x.id)).toBe(false);
  // Archivado: conserva el nombre para el historial.
  expect((await list(h1, '?archived=1')).find((e) => e.id === x.id)).toMatchObject({
    name: 'Remo azul',
    archived: true,
  });
  expect((await list(h2, '?archived=1')).some((e) => e.id === x.id)).toBe(false);
});

it('pasos por rango: solo los propios y con un tope de días', async () => {
  const h = await login('u1');
  await login('u2');
  await env.DB.batch(
    ['u1', 'u2'].map((u, i) =>
      env.DB.prepare(
        "INSERT INTO daily_steps (user_id, local_date, steps, source, updated_at) VALUES (?, '2026-12-08', ?, 'x', ?)",
      ).bind(u, 5000 + i, NOW),
    ),
  );
  const get = (qs: string) => SELF.fetch(`https://x/api/day/steps?${qs}`, { headers: h });
  expect(await (await get('from=2026-12-03&to=2026-12-09')).json()).toEqual({ '2026-12-08': 5000 });
  expect((await get('from=2026-01-01&to=2026-12-09')).status).toBe(400);
  expect((await get('from=x')).status).toBe(400);
});

it('con el catálogo real, un principiante conserva al menos 3 ejercicios por plantilla con cualquier equipo', async () => {
  const catalog = await searchExercises(env.DB, 'u1', '');
  expect(catalog).toHaveLength(308);
  for (const region of [null, 'hombro_izq', 'rodilla_izq', 'espalda_baja']) {
    const { readiness, constraints } = deriveReadinessAndConstraints({
      date: '2026-12-10',
      workouts28d: [],
      yesterdayGymMuscles: [],
      wellness: region ? ({ pain_regions: JSON.stringify([{ region, level: 5 }]) } as any) : null,
    });
    const beginner = strengthCatalog(catalog, readiness, constraints, true);
    expect(beginner.some((e) => levelOf(e.id) === 'experto' || isMobility(e.id))).toBe(false);
    for (const place of ['casa', 'ligas', 'mancuernas', 'kettlebell', 'pelota', 'barra', 'maquinas', 'poleas']) {
      const prefs = { mode: 'gym' as const, duration_min: 45, allowedPlaces: new Set(['casa', place]) };
      const kept = filterGymTemplates(constraints, prefs, beginner);
      expect(kept.length, `${region} ${place}`).toBe(
        filterGymTemplates(constraints, prefs, strengthCatalog(catalog, readiness, constraints)).length,
      );
      expect(kept.length, `${region} ${place}`).toBeGreaterThan(0);
      for (const o of kept)
        expect(o.resolved.gym_exercises!.length, `${o.resolved.template_id} ${place}`).toBeGreaterThanOrEqual(3);
    }
  }
});

it('encuentra los ejercicios como los nombra la gente', async () => {
  await login('u1');
  for (const q of [
    'sentadillas',
    'desplantes',
    'flexiones',
    'flexiones de pecho',
    'abdomen',
    'abdominales',
    'estocadas',
    'chamorro',
    'pompas',
    'dorsales',
    'deltoides',
    'pectorales',
    'crunches',
    'saltar',
    'isquiotibiales',
    'gemelos',
    'lumbares',
    'bandas',
  ]) {
    expect((await searchExercises(env.DB, 'u1', q)).length, q).toBeGreaterThan(0);
  }
  expect(await searchExercises(env.DB, 'u1', 'press banca')).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'Press de banca' })]),
  );
});

it('con dolor de hombro o rodilla, el catálogo no ofrece colgarse, cargas sobre la cabeza ni impacto', async () => {
  const { results } = await env.DB.prepare('SELECT * FROM exercises WHERE owner_user_id IS NULL').all<any>();
  const allowed = (code: string) =>
    results
      .map((e) => ({ ...e, name: e.name_es ?? e.name, muscle_groups: JSON.parse(e.muscle_groups) }))
      .filter((e) => isExerciseAllowed(e, { codes: [code], volume_factor: 1 } as any))
      .map((e) => e.name as string);
  const shoulder = allowed('evitar_pecho_hombro');
  expect(shoulder.length).toBeGreaterThan(100);
  expect(
    shoulder.filter((n) =>
      /dominada|colga|sobre la cabeza|azote|turco|cubano|al ment[oó]n|elevaci[oó]n (lateral|frontal)|press (militar|de hombro|de banca)|lagartija|burpee/i.test(
        n,
      ),
    ),
  ).toEqual([]);
  const knee = allowed('sin_impacto_pierna');
  expect(knee.length).toBeGreaterThan(100);
  expect(knee.filter((n) => /thruster|turco|escaladores|salto|sentadilla|zancada|sprint/i.test(n))).toEqual([]);
});
