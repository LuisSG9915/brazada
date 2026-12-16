import { env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { exportRoutes } from '../../src/worker/export/routes';
import { resetDb } from './helpers';

const as = (userId: string) => {
  const h = new Hono<any>();
  h.use('*', async (c, next) => { c.set('userId', userId); await next(); });
  h.route('/', exportRoutes);
  return h;
};

beforeEach(resetDb);

it('el reporte para profesionales incluye resumen, contexto clínico y tablas accesibles', async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('r1','r1@x.com','2026-01-01T00:00:00Z')"),
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('r2','r2@x.com','2026-01-01T00:00:00Z')"),
    env.DB.prepare(
      `INSERT INTO profiles (user_id, sex, birth_date, height_cm, goal, protein_g_per_kg, pool_length_m, allergies, conditions, medications, updated_at)
       VALUES ('r1','F','1990-05-01',165,'mantener',1.8,25,'["leche"]','["embarazo"]','Levotiroxina','2026-12-01T00:00:00Z')`,
    ),
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m1','r1','2026-12-10','2026-12-10T14:00:00Z','comida','text','x')",
    ),
    env.DB.prepare(
      "INSERT INTO meal_items (id,meal_id,user_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES ('i1','m1','r1',100,500,40,50,15,'x')",
    ),
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,rpe,updated_at) VALUES ('w1','r1','2026-12-10','swim',50,6,'x')",
    ),
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('b1','r1','2026-12-02',65,'x')",
    ),
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('b2','r1','2026-12-12',64.5,'x')",
    ),
    env.DB.prepare(
      "INSERT INTO wellness (user_id,local_date,sleep_h,updated_at) VALUES ('r1','2026-12-10',7.5,'x')",
    ),
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('b3','r2','2026-12-12',90,'x')",
    ),
  ]);
  const res = await as('r1').request('/report/2026-12-13', {}, env);
  expect(res.status).toBe(200);
  expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
  const html = await res.text();
  expect(html).toContain('<html lang="es-MX">');
  expect(html).toContain('Reporte de 4 semanas');
  expect(html).toContain('r1@x.com');
  expect(html).toContain('Resumen');
  expect(html).toContain('Contexto');
  expect(html).toContain('Leche');
  expect(html).toContain('Embarazo');
  expect(html).toContain('Levotiroxina');
  expect(html).toContain('65 → 64.5 kg (-0.5 kg)');
  expect(html).toContain('1 · 50 min');
  expect(html).toContain('<caption>Alimentación por día</caption>');
  expect(html).toContain('<th scope="col">kcal</th>');
  expect(html).toContain('no es un dispositivo médico');
  expect(html).not.toContain('<script');
  expect(html).not.toContain('90 kg');
  expect((await as('r1').request('/report/2026-13-40', {}, env)).status).toBe(400);
});
