import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import type { AiProvider } from '../../src/worker/ai/provider';
import { parseQuickLog } from '../../src/worker/ai/quick-log';
import { parseCoachRoutine } from '../../src/worker/workouts/parse-screenshot';
import { aiWeeklyReview } from '../../src/worker/push/weekly-review';
import { resetDb } from './helpers';

beforeEach(resetDb);
const user = async (userId: string) => {
  await env.DB.prepare(
    `INSERT INTO users (id, email, tz, created_at) VALUES (?, ?, 'America/Mexico_City', '2026-01-01T00:00:00Z')`,
  )
    .bind(userId, `${userId}@x.com`)
    .run();
  await env.DB.prepare(
    `INSERT INTO profiles (user_id, birth_date, health_consent_at, updated_at) VALUES (?, '1990-01-01', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  )
    .bind(userId)
    .run();
  return userId;
};

const fake = (json: unknown) => {
  const calls: string[] = [];
  const provider: AiProvider = {
    name: 'fake',
    model: 'fake',
    async complete(req, tier) {
      calls.push(`${tier}:${req.user}`);
      return { text: JSON.stringify(json) };
    },
  };
  return { provider, calls };
};

describe('IA de la Ola 3', () => {
  it('quick-log separa entreno, agua y dolor y descarta solo lo inválido', async () => {
    const userId = await user('ql');
    const { provider } = fake({
      workout: { activity: 'natacion', stroke: 'crol', distance_m: 1500, duration_min: 40, rpe: 99 },
      water_ml: 500,
      pain: [{ region: 'hombro_der', level: 3 }],
    });
    const r = await parseQuickLog({ env, userId, provider }, 'Nadé 1500 crol en 40 min, 500 ml, molesta el hombro');
    expect(r).toMatchObject({
      workout: { distance_m: 1500, rpe: null },
      water_ml: 500,
      pain: [{ region: 'hombro_der' }],
    });
  });

  it('quick-log conserva fútbol como actividad', async () => {
    const userId = await user('ql_fut');
    const { provider } = fake({
      workout: { activity: 'futbol', stroke: null, distance_m: null, duration_min: 60, rpe: null },
      water_ml: null,
      pain: [],
    });
    const r = await parseQuickLog({ env, userId, provider }, 'Jugué fútbol una hora');
    expect(r).toMatchObject({ workout: { activity: 'futbol', duration_min: 60 } });
  });

  it('lee la rutina del entrenador', async () => {
    const userId = await user('coach');
    const { provider } = fake({
      sets: [{ block: 'principal', reps: 8, distance_m: 50, stroke: 'patada', rest_s: null, send_off_s: 60 }],
    });
    const r = await parseCoachRoutine({ env, userId, provider }, { text: '8x50 patada c/1:00' });
    expect(r).toMatchObject({ sets: [{ reps: 8, send_off_s: 60 }] });
  });

  it('la revisión dominical llama una sola vez por semana y con reasoning alto', async () => {
    const userId = await user('wr');
    await env.DB.prepare(
      `INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at)
       VALUES ('m_wr', ?, '2026-12-12', '2026-12-12T18:00:00Z', 'comida', 'manual', '2026-12-12T18:00:00Z')`,
    )
      .bind(userId)
      .run();
    const { provider, calls } = fake({ lines: ['a', 'b', 'c'] });
    expect(await aiWeeklyReview(env, userId, '2026-12-13', provider)).toEqual(['a', 'b', 'c']);
    expect(await aiWeeklyReview(env, userId, '2026-12-15', provider)).toEqual(['a', 'b', 'c']);
    expect(calls).toHaveLength(1);
    expect(calls[0].startsWith('strong:')).toBe(true);
  });

  it('la narrativa promedia también el domingo: esa semana ya terminó', async () => {
    const userId = await user('wr_avg');
    for (const [day, kcal] of [
      ['2026-12-12', 2000],
      ['2026-12-13', 1000],
    ] as const) {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at)
           VALUES (?, ?, ?, ?, 'comida', 'manual', ?)`,
        ).bind(`m_${day}`, userId, day, `${day}T18:00:00Z`, `${day}T18:00:00Z`),
        env.DB.prepare(
          `INSERT INTO meal_items (id,meal_id,user_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at)
           VALUES (?, ?, ?, 100, ?, 50, 10, 5, ?)`,
        ).bind(`i_${day}`, `m_${day}`, userId, kcal, `${day}T18:00:00Z`),
      ]);
    }
    const { provider, calls } = fake({ lines: ['a', 'b', 'c'] });
    await aiWeeklyReview(env, userId, '2026-12-13', provider);
    expect(calls[0]).toContain('"kcal_promedio":1500');
  });

  it('sin consentimiento de salud o con tamizaje alimentario positivo no se llama a la IA', async () => {
    const userId = await user('wr_gate');
    await env.DB.prepare(
      `INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at)
       VALUES ('m_gate', ?, '2026-12-12', '2026-12-12T18:00:00Z', 'comida', 'manual', '2026-12-12T18:00:00Z')`,
    )
      .bind(userId)
      .run();
    const { provider, calls } = fake({ lines: ['a', 'b', 'c'] });
    await env.DB.prepare('UPDATE profiles SET ed_screen_positive = 1 WHERE user_id = ?').bind(userId).run();
    expect(await aiWeeklyReview(env, userId, '2026-12-13', provider)).toBeNull();
    await env.DB.prepare('UPDATE profiles SET ed_screen_positive = 0, health_consent_at = NULL WHERE user_id = ?')
      .bind(userId)
      .run();
    expect(await aiWeeklyReview(env, userId, '2026-12-13', provider)).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('sin comidas pero con entrenos hay resumen, y los datos de comida van vacíos; sin nada no se llama', async () => {
    const userId = await user('wr_gym');
    const { provider, calls } = fake({ lines: ['a', 'b', 'c'] });
    expect(await aiWeeklyReview(env, userId, '2026-12-13', provider)).toBeNull();
    expect(calls).toHaveLength(0);
    await env.DB.prepare(
      `INSERT INTO workouts (id,user_id,local_date,started_at,kind,duration_min,source,updated_at)
       VALUES ('w_gym', ?, '2026-12-12', '2026-12-12T18:00:00Z', 'gym', 40, 'manual', '2026-12-12T18:00:00Z')`,
    )
      .bind(userId)
      .run();
    expect(await aiWeeklyReview(env, userId, '2026-12-13', provider)).toEqual(['a', 'b', 'c']);
    expect(JSON.parse(calls[0]!.slice('strong:'.length))).toMatchObject({
      entrenos: 1,
      dias_registrados: null,
      kcal_promedio: null,
      proteina_promedio_g: null,
      gasto_estimado_kcal: null,
    });
  });

  it('si la IA falla, la revisión dominical se reintenta en la siguiente apertura', async () => {
    const userId = await user('wr2');
    await env.DB.prepare(
      `INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at)
       VALUES ('m_wr2', ?, '2026-12-12', '2026-12-12T18:00:00Z', 'comida', 'manual', '2026-12-12T18:00:00Z')`,
    )
      .bind(userId)
      .run();
    expect(await aiWeeklyReview(env, userId, '2026-12-13', fake({ nada: true }).provider)).toBeNull();
    const ok = fake({ lines: ['a', 'b', 'c'] });
    expect(await aiWeeklyReview(env, userId, '2026-12-13', ok.provider)).toEqual(['a', 'b', 'c']);
    expect(ok.calls).toHaveLength(1);
  });

  it('un intento colgado (sin respuesta hace minutos) se puede reclamar', async () => {
    const userId = await user('wr3');
    await env.DB.prepare(
      `INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at)
       VALUES ('m_wr3', ?, '2026-12-12', '2026-12-12T18:00:00Z', 'comida', 'manual', '2026-12-12T18:00:00Z')`,
    )
      .bind(userId)
      .run();
    await env.DB.prepare(
      `INSERT INTO suggestions (id, user_id, for_date, kind, input, output, accepted, created_at)
       VALUES (?, ?, '2026-12-13', 'weekly_review_ai', '{}', '', NULL, '2000-01-01T00:00:00Z')`,
    )
      .bind(`wr_${userId}_2026-12-13`, userId)
      .run();
    expect(await aiWeeklyReview(env, userId, '2026-12-13', fake({ lines: ['a', 'b', 'c'] }).provider)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });
});
