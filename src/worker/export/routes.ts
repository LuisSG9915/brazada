import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { addDays, formatShortDateEs, isLocalDate, localDate } from '../../shared/dates';
import { scoped, type Scoped } from '../db/scoped';

export const exportRoutes = new Hono<AppEnv>();

/** Todo lo que la persona registró; sin lo borrado ni columnas internas. */
const TABLES: Record<string, string> = {
  profiles: 'SELECT * FROM profiles WHERE user_id = :uid',
  meals: 'SELECT * FROM meals WHERE user_id = :uid AND deleted_at IS NULL ORDER BY local_date, id',
  meal_items: `SELECT mi.*, f.name_es AS food_name FROM meal_items mi LEFT JOIN foods f ON f.id = mi.food_id
                WHERE mi.user_id = :uid AND mi.deleted_at IS NULL ORDER BY mi.meal_id, mi.id`,
  recipes: 'SELECT * FROM recipes WHERE user_id = :uid AND deleted_at IS NULL ORDER BY id',
  recipe_items: 'SELECT * FROM recipe_items WHERE user_id = :uid AND deleted_at IS NULL ORDER BY recipe_id, id',
  water_logs: 'SELECT * FROM water_logs WHERE user_id = :uid AND deleted_at IS NULL ORDER BY local_date, id',
  workouts: 'SELECT * FROM workouts WHERE user_id = :uid AND deleted_at IS NULL ORDER BY local_date, id',
  swim_sets: 'SELECT * FROM swim_sets WHERE user_id = :uid AND deleted_at IS NULL ORDER BY workout_id, ord',
  gym_sets: `SELECT gs.*, e.name AS exercise_name FROM gym_sets gs LEFT JOIN exercises e ON e.id = gs.exercise_id
              WHERE gs.user_id = :uid AND gs.deleted_at IS NULL ORDER BY gs.workout_id, gs.ord`,
  wellness: 'SELECT * FROM wellness WHERE user_id = :uid AND deleted_at IS NULL ORDER BY local_date',
  body_metrics: 'SELECT * FROM body_metrics WHERE user_id = :uid AND deleted_at IS NULL ORDER BY local_date, id',
  daily_steps: 'SELECT * FROM daily_steps WHERE user_id = :uid ORDER BY local_date',
  daily_targets: 'SELECT * FROM daily_targets WHERE user_id = :uid ORDER BY local_date',
};
const INTERNAL = new Set(['user_id', 'synced_at', 'deleted_at', 'photo_key']);

type Row = Record<string, unknown>;
const clean = (rows: Row[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !INTERNAL.has(k))));

async function today(q: Scoped): Promise<string> {
  const u = await q.first<{ tz: string }>('SELECT tz FROM users WHERE id = :uid');
  return localDate(new Date().toISOString(), u?.tz ?? 'America/Mexico_City');
}

const SECURITY = { 'x-content-type-options': 'nosniff' };

/** Tope de filas por tabla: un worker tiene 128 MB y el JSON se arma entero en memoria. */
export const MAX_EXPORT_ROWS = 20_000;

/** Lee una tabla con tope; `truncated` avisa que había más filas que el tope. */
async function readTable(q: Scoped, sql: string): Promise<{ rows: Row[]; truncated: boolean }> {
  const rows = await q.all<Row>(`${sql} LIMIT ${MAX_EXPORT_ROWS + 1}`);
  return { rows: clean(rows.slice(0, MAX_EXPORT_ROWS)), truncated: rows.length > MAX_EXPORT_ROWS };
}

const download = (name: string, type: string) => ({
  ...SECURITY,
  'content-type': `${type}; charset=utf-8`,
  'content-disposition': `attachment; filename="${name}"`,
  'cache-control': 'no-store',
});

/** Las celdas que Excel leería como fórmula se neutralizan con un apóstrofo. */
export function toCsv(rows: Row[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    if (v == null) return '';
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
}

exportRoutes.get('/data.json', async (c) => {
  const q = scoped(c.env.DB, c.var.userId);
  const out: Record<string, Row[]> = {};
  const truncated: string[] = [];
  for (const [name, sql] of Object.entries(TABLES)) {
    const t = await readTable(q, sql);
    out[name] = t.rows;
    if (t.truncated) truncated.push(name);
  }
  const date = await today(q);
  const meta = { exported_at: new Date().toISOString(), ...(truncated.length ? { truncated_tables: truncated } : {}) };
  return c.body(JSON.stringify({ ...meta, ...out }, null, 2), 200,
    download(`brazada-${date}.json`, 'application/json'));
});

exportRoutes.get('/csv/:table', async (c) => {
  const table = c.req.param('table');
  if (!Object.hasOwn(TABLES, table)) return c.json({ error: 'tabla_desconocida' }, 404);
  const q = scoped(c.env.DB, c.var.userId);
  // BOM: Excel abre los acentos bien.
  return c.body(`﻿${toCsv((await readTable(q, TABLES[table])).rows)}`, 200, download(`brazada-${table}.csv`, 'text/csv'));
});

const esc = (v: unknown) => String(v ?? '–').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
const table = (head: string[], rows: unknown[][]) => (rows.length
  ? `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
  : '<p>Sin registros.</p>');

/** Reporte de 4 semanas para entrenador o nutriólogo; se imprime o se guarda como PDF desde el navegador. */
exportRoutes.get('/report/:end', async (c) => {
  const end = c.req.param('end');
  if (!isLocalDate(end)) return c.json({ error: 'fecha_invalida' }, 400);
  const start = addDays(end, -27);
  const q = scoped(c.env.DB, c.var.userId);
  const food = await q.all<Row>(
    `SELECT m.local_date AS d, ROUND(SUM(mi.kcal)) AS kcal, ROUND(SUM(mi.protein_g)) AS prot, ROUND(SUM(mi.carbs_g)) AS carbs, ROUND(SUM(mi.fat_g)) AS fat
       FROM meals m JOIN meal_items mi ON mi.meal_id = m.id AND mi.user_id = :uid AND mi.deleted_at IS NULL
      WHERE m.user_id = :uid AND m.deleted_at IS NULL AND m.local_date BETWEEN ? AND ? GROUP BY m.local_date ORDER BY m.local_date`, start, end);
  const workouts = await q.all<Row>(
    `SELECT local_date AS d, activity, duration_min, distance_m, rpe, load_srpe, avg_hr, swolf FROM workouts
      WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ? ORDER BY local_date`, start, end);
  const body = await q.all<Row>(
    `SELECT w.local_date AS d, w.sleep_h, w.resting_hr, w.hrv_ms, w.hooper, w.pain_regions FROM wellness w
      WHERE w.user_id = :uid AND w.deleted_at IS NULL AND w.local_date BETWEEN ? AND ? ORDER BY w.local_date`, start, end);
  const weights = await q.all<Row>(
    `SELECT local_date AS d, weight_kg FROM body_metrics
      WHERE user_id = :uid AND deleted_at IS NULL AND weight_kg IS NOT NULL AND local_date BETWEEN ? AND ? ORDER BY local_date`, start, end);
  const day = (r: Row) => formatShortDateEs(String(r.d));
  const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Brazada · reporte ${start} a ${end}</title>
<style>body{font:14px/1.4 system-ui,sans-serif;margin:24px;color:#102a33}table{border-collapse:collapse;width:100%;margin-bottom:24px}th,td{border:1px solid #bbb;padding:4px 6px;text-align:left}h2{break-after:avoid}</style>
<h1>Reporte de 4 semanas</h1><p>${formatShortDateEs(start)} – ${formatShortDateEs(end)}. Para imprimir o guardar como PDF usa el menú del navegador.</p>
<h2>Peso</h2>${table(['Día', 'kg'], weights.map((r) => [day(r), r.weight_kg]))}
<h2>Alimentación</h2>${table(['Día', 'kcal', 'Proteína (g)', 'Carbos (g)', 'Grasa (g)'], food.map((r) => [day(r), r.kcal, r.prot, r.carbs, r.fat]))}
<h2>Entrenos</h2>${table(['Día', 'Actividad', 'Min', 'Metros', 'RPE', 'Carga', 'FC', 'SWOLF'], workouts.map((r) => [day(r), r.activity, r.duration_min, r.distance_m, r.rpe, r.load_srpe, r.avg_hr, r.swolf]))}
<h2>Sueño y recuperación</h2>${table(['Día', 'Sueño (h)', 'FC reposo', 'VFC (ms)', 'Hooper', 'Dolor'], body.map((r) => [day(r), r.sleep_h, r.resting_hr, r.hrv_ms, r.hooper, r.pain_regions]))}
</html>`;
  return c.body(html, 200, {
    ...SECURITY,
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    // Solo HTML y su <style> en línea: sin scripts, sin cargas externas, sin incrustarse en otro sitio.
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
});
