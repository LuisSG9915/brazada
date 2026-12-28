import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { grantConsent, resetDb } from './helpers';
import { buildFallbackCloseDayOptions, closeDay } from '../../src/worker/suggestions/close-day';
import type { AiProvider } from '../../src/worker/ai/provider';

const NOW = '2026-12-09T12:00:00Z';
const D = '2026-12-09';
const EGG = 'usda_171287';
const TORTILLA = 'usda_2707823';
let n = 0;

async function user(u: string, o: { profile?: boolean; quota?: number } = {}) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at,ai_daily_quota) VALUES (?,?,?,?)').bind(
      u,
      `${u}@x.com`,
      NOW,
      o.quota ?? 60,
    ),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
    ...(o.profile === false
      ? []
      : [
          env.DB.prepare(
            "INSERT INTO profiles (user_id,sex,birth_date,height_cm,goal,protein_g_per_kg,updated_at) VALUES (?,'M','1991-03-15',178,'mantener',1.8,?)",
          ).bind(u, NOW),
          env.DB.prepare(
            'INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES (?,?,?,80,?)',
          ).bind(`b${++n}`, u, D, NOW),
          grantConsent(u),
        ]),
  ]);
}
/** Come hoy `kcal`/`protein` registrados con el alimento `food` (así queda entre los frecuentes). */
async function eat(u: string, kcal: number, protein: number, food = EGG, date = D) {
  const id = `m${++n}`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,?,?,'comida','manual',?)",
    ).bind(id, u, date, NOW, NOW),
    env.DB.prepare(
      'INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,?,?,?,100,?,?,10,5,?)',
    ).bind(`i${n}`, id, u, food, kcal, protein, NOW),
  ]);
}
const provider = (options: unknown[]): AiProvider => ({
  name: 'fake',
  model: 'fake',
  async complete() {
    return { text: JSON.stringify({ options }) };
  },
});
const opt = (items: { food_id: string; grams: number }[], name = 'Opción') => ({ name, items, why: 'porque sí' });
const run = (u: string, options: unknown[]) =>
  closeDay({ env, userId: u, provider: provider(options) }, { date: D, time_local: '20:10' }) as Promise<any>;
const per100 = (id: string) =>
  env.DB.prepare('SELECT kcal, protein_g FROM foods WHERE id = ?')
    .bind(id)
    .first<{ kcal: number; protein_g: number }>();

beforeEach(resetDb);

/** Faltan ≈391 kcal y ≈24 g de proteína (meta 2091 kcal / 144 g). */
async function withGap(u = 'u1') {
  await user(u);
  await eat(u, 1700, 120);
}

it('devuelve opciones con macros calculados por el servidor, no por el modelo', async () => {
  await withGap();
  const egg = (await per100(EGG))!;
  const r = await run('u1', [opt([{ food_id: EGG, grams: 150 }], 'Huevos')]);
  expect(r.remaining.protein_g).toBeCloseTo(24, 0);
  expect(r.options).toHaveLength(1);
  expect(r.options[0]).toMatchObject({ name: 'Huevos', why: 'porque sí' });
  expect(r.options[0].items[0]).toMatchObject({ food_id: EGG, grams: 150, name_es: expect.any(String) });
  expect(r.options[0].totals.protein_g).toBeCloseTo((egg.protein_g * 150) / 100, 0);
  expect(r.options[0].totals.kcal).toBeCloseTo((egg.kcal * 150) / 100, 0);
});

it('descarta ids inventados, opciones que no cierran el 70 % de la proteína y las que pasan el tope de kcal', async () => {
  await withGap();
  await eat('u1', 100, 5, TORTILLA);
  const r = await run('u1', [
    opt([{ food_id: 'inventado_1', grams: 150 }], 'Inventada'),
    opt([{ food_id: EGG, grams: 40 }], 'Poca proteína'),
    opt([{ food_id: TORTILLA, grams: 1500 }], 'Demasiadas kcal'),
    opt(
      [
        { food_id: EGG, grams: 150 },
        { food_id: 'inventado_2', grams: 50 },
      ],
      'Mixta',
    ),
  ]);
  expect(r.options.map((o: any) => o.name)).toEqual(['Mixta']);
  expect(r.options[0].items).toHaveLength(1);
});

it('quita duplicados y deja máximo 3 opciones', async () => {
  await withGap();
  const r = await run('u1', [
    opt([{ food_id: EGG, grams: 150 }], 'A'),
    opt([{ food_id: EGG, grams: 150 }], 'A repetida'),
    opt([{ food_id: EGG, grams: 160 }], 'B'),
    opt([{ food_id: EGG, grams: 170 }], 'C'),
    opt([{ food_id: EGG, grams: 180 }], 'D'),
  ]);
  expect(r.options.map((o: any) => o.name)).toEqual(['A', 'B', 'C']);
});

it('sin opciones válidas lo dice', async () => {
  await withGap();
  expect(await run('u1', [opt([{ food_id: 'x', grams: 100 }])])).toMatchObject({ options: [], reason: 'sin_opciones' });
});

it('si ya cerró el día no consulta a la IA', async () => {
  await user('u1');
  await eat('u1', 2091, 140);
  const r = await closeDay(
    {
      env,
      userId: 'u1',
      provider: {
        name: 'x',
        model: 'x',
        async complete() {
          throw new Error('no debe llamarse');
        },
      },
    },
    { date: D },
  );
  expect(r).toMatchObject({ options: [], reason: 'nada_que_cerrar' });
});

it('errores: perfil incompleto, sin alimentos frecuentes y cuota agotada', async () => {
  await user('u2', { profile: false });
  expect(await run('u2', [])).toEqual({ error: 'perfil_incompleto' });
  await user('u3');
  expect(await run('u3', [])).toEqual({ error: 'sin_alimentos' });
  await user('u4', { quota: 0 });
  await eat('u4', 1700, 120);
  expect(await run('u4', [opt([{ food_id: EGG, grams: 150 }])])).toEqual({ error: 'cuota_ia' });
});

it('la ruta valida la entrada, exige sesión y responde 409 sin perfil', async () => {
  await user('u2', { profile: false });
  const post = (body: unknown, cookie = 'sid=s_u2') =>
    SELF.fetch('https://x/api/suggestions/close-day', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  expect((await post({ date: 'ayer' })).status).toBe(400);
  expect((await post({ time_local: '8pm' })).status).toBe(400);
  const r = await post({ date: D });
  expect(r.status).toBe(409);
  expect(await r.json()).toEqual({ error: 'perfil_incompleto' });
  expect((await post({}, '')).status).toBe(401);
});

it('incluye recetas personales y contexto de entrenamiento de mañana en el prompt y acepta recipe:<id>', async () => {
  await withGap('u5');
  // Crear receta personal alta en proteína (200 g huevo en 200 g rendidos)
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO recipes (id,user_id,name,yield_g,updated_at) VALUES ('rec1','u5','Omelette casero',200,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO recipe_items (id,recipe_id,user_id,food_id,grams,updated_at) VALUES ('ri1','rec1','u5',?,200,?)",
    ).bind(EGG, NOW),
    // Mañana 2026-12-10 es jueves (índice 3) -> natación 60 min
    env.DB.prepare(
      'INSERT INTO training_profiles (user_id,activities,equipment,week,onboarding_state,updated_at) VALUES (?,?,?,?,?,?)',
    ).bind(
      'u5',
      JSON.stringify(['natacion']),
      JSON.stringify({ natacion: [], gimnasio: [], casa: [] }),
      JSON.stringify(
        Array.from({ length: 7 }, (_, i) =>
          i === 3
            ? { activity: 'natacion', minutes: 60, coach: false }
            : { activity: 'descanso', minutes: 60, coach: false },
        ),
      ),
      'done',
      NOW,
    ),
  ]);

  let capturedUserPrompt = '';
  const spyProvider: AiProvider = {
    name: 'spy',
    model: 'spy',
    async complete(req) {
      capturedUserPrompt = req.user;
      return {
        text: JSON.stringify({
          options: [opt([{ food_id: 'recipe:rec1', grams: 160 }], 'Tu omelette casero')],
        }),
      };
    },
  };

  const r = (await closeDay({ env, userId: 'u5', provider: spyProvider }, { date: D, time_local: '20:30' })) as any;
  const payload = JSON.parse(capturedUserPrompt);
  expect(payload.personal_recipes).toHaveLength(1);
  expect(payload.personal_recipes[0].id).toBe('recipe:rec1');
  expect(payload.tomorrow_plan).toMatchObject({ activity: 'natacion', minutes: 60 });
  expect(r.tomorrow_plan).toMatchObject({ activity: 'natacion', minutes: 60 });
  expect(r.options).toHaveLength(1);
  expect(r.options[0].items[0]).toMatchObject({
    food_id: null,
    recipe_id: 'rec1',
    name_es: 'Omelette casero',
    grams: 160,
  });
});

it('fallback determinista usa recetas personales y añade carbohidratos si mañana hay natación', async () => {
  await withGap('u6');
  await eat('u6', 100, 3, TORTILLA);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO recipes (id,user_id,name,yield_g,updated_at) VALUES ('rec2','u6','Revuelto de casa',200,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO recipe_items (id,recipe_id,user_id,food_id,grams,updated_at) VALUES ('ri2','rec2','u6',?,200,?)",
    ).bind(EGG, NOW),
    env.DB.prepare(
      'INSERT INTO training_profiles (user_id,activities,equipment,week,onboarding_state,updated_at) VALUES (?,?,?,?,?,?)',
    ).bind(
      'u6',
      JSON.stringify(['natacion']),
      JSON.stringify({ natacion: [], gimnasio: [], casa: [] }),
      JSON.stringify(
        Array.from({ length: 7 }, (_, i) =>
          i === 3
            ? { activity: 'natacion', minutes: 60, coach: false }
            : { activity: 'descanso', minutes: 60, coach: false },
        ),
      ),
      'done',
      NOW,
    ),
  ]);

  const failingProvider: AiProvider = {
    name: 'fail',
    model: 'fail',
    async complete() {
      throw new Error('network down');
    },
  };
  const r = (await closeDay({ env, userId: 'u6', provider: failingProvider }, { date: D, time_local: '20:30' })) as any;
  expect(r.options.length).toBeGreaterThan(0);
  expect(r.options.some((o: any) => o.items.some((i: any) => i.recipe_id === 'rec2'))).toBe(true);
  expect(r.options[0].items.some((i: any) => i.food_id === TORTILLA)).toBe(true);
});

it('despensa: "atun" encuentra "Atún" del catálogo y no sugiere combos', async () => {
  await withGap('u_have');
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO foods (id,owner_user_id,source,name_es,kcal,protein_g,carbs_g,fat_g,default_portion_g,updated_at)
      VALUES ('f_atun','u_have','user','Atún en agua',116,26,0,1,100,?)`,
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO recipes (id,user_id,name,yield_g,is_combo,updated_at) VALUES ('combo1','u_have','Combo atún',300,1,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO recipe_items (id,recipe_id,user_id,food_id,grams,updated_at) VALUES ('ci1','combo1','u_have','f_atun',300,?)",
    ).bind(NOW),
  ]);
  let prompt = '';
  const spy: AiProvider = {
    name: 'fake',
    model: 'fake',
    async complete(req) {
      prompt = req.user;
      return { text: JSON.stringify({ options: [] }) };
    },
  };
  await closeDay({ env, userId: 'u_have', provider: spy }, { date: D, time_local: '20:10', have: 'atun' });
  expect(prompt).toContain('f_atun');
  expect(prompt).not.toContain('combo1');
});

it.each([
  ['natacion', 'natación'],
  ['gimnasio', 'gimnasio'],
  ['casa', 'rutina en casa'],
  ['caminata', 'caminata'],
  ['carrera', 'carrera'],
  ['bici', 'bici'],
  ['futbol', 'fútbol'],
] as const)('las opciones sin IA nombran %s como «%s»', (activity, label) => {
  const per = {
    kcal: 150,
    protein_g: 20,
    carbs_g: 5,
    fat_g: 5,
    fiber_g: 0,
    sodium_mg: 0,
    potassium_mg: 0,
    magnesium_mg: 0,
    calcium_mg: 0,
    iron_mg: 0,
  };
  const options = buildFallbackCloseDayOptions({
    remaining: { kcal: 500, protein_g: 30, carbs_g: 40 },
    usual: [{ id: 'f1', name_es: 'Atún', default_portion_g: 100, ...per }] as any,
    recipes: [{ id: 'r1', name: 'Guiso', yield_g: 300, per100: per }] as any,
    tomorrowPlan: { activity, minutes: 60, coach: false },
  });
  expect(options.map((o) => o.why)).toEqual([
    `Tu receta personal con carbohidratos pensando en tu ${label} de mañana.`,
    `Proteína y carbohidratos para tu ${label} de mañana.`,
  ]);
});
