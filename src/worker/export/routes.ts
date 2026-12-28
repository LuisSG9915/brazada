import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { addDays, formatShortDateEs, isLocalDate, localDate } from '../../shared/dates';
import { scoped, type Scoped } from '../db/scoped';
import { allergyLabel, conditionLabel, parseAllergies, parseConditions } from '../../shared/clinical';
import { requireRecentAuth } from '../auth/session';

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
  plans: 'SELECT * FROM plans WHERE user_id = :uid AND deleted_at IS NULL ORDER BY start_date, id',
  cycle_logs: 'SELECT * FROM cycle_logs WHERE user_id = :uid AND deleted_at IS NULL ORDER BY local_date',
  medications: 'SELECT * FROM medications WHERE user_id = :uid AND deleted_at IS NULL ORDER BY name',
  medication_logs:
    'SELECT l.*, m.name AS medication_name FROM medication_logs l LEFT JOIN medications m ON m.id = l.medication_id WHERE l.user_id = :uid AND l.deleted_at IS NULL ORDER BY l.local_date',
  day_status: 'SELECT * FROM day_status WHERE user_id = :uid AND deleted_at IS NULL ORDER BY local_date',
  goals: 'SELECT * FROM goals WHERE user_id = :uid AND deleted_at IS NULL ORDER BY start_date, id',
  week_goals: 'SELECT * FROM week_goals WHERE user_id = :uid AND deleted_at IS NULL ORDER BY week_start, id',
  habits: 'SELECT * FROM habits WHERE user_id = :uid AND deleted_at IS NULL ORDER BY name',
  habit_logs:
    'SELECT l.*, h.name AS habit_name FROM habit_logs l LEFT JOIN habits h ON h.id = l.habit_id WHERE l.user_id = :uid AND l.deleted_at IS NULL ORDER BY l.local_date',
  routines: 'SELECT * FROM routines WHERE user_id = :uid AND deleted_at IS NULL ORDER BY name',
  practice_logs:
    'SELECT * FROM practice_logs WHERE user_id = :uid AND deleted_at IS NULL ORDER BY local_date, logged_at',
  body_metrics: 'SELECT * FROM body_metrics WHERE user_id = :uid AND deleted_at IS NULL ORDER BY local_date, id',
  // Solo fecha y pose: las imágenes se descargan una por una en Medidas.
  progress_photos: 'SELECT * FROM progress_photos WHERE user_id = :uid ORDER BY local_date, pose',
  daily_steps: 'SELECT * FROM daily_steps WHERE user_id = :uid ORDER BY local_date',
  daily_energy: 'SELECT * FROM daily_energy WHERE user_id = :uid ORDER BY local_date',
  daily_targets: 'SELECT * FROM daily_targets WHERE user_id = :uid ORDER BY local_date',
  // Derecho de acceso (ARCO): también lo que la app calculó o guardó de ti.
  benchmarks: 'SELECT * FROM benchmarks WHERE user_id = :uid ORDER BY 1',
  training_profiles: 'SELECT * FROM training_profiles WHERE user_id = :uid',
  tdee_estimates: 'SELECT * FROM tdee_estimates WHERE user_id = :uid ORDER BY 1',
  portion_calibration: 'SELECT * FROM portion_calibration WHERE user_id = :uid',
  calibration_resets: 'SELECT * FROM calibration_resets WHERE user_id = :uid',
  meal_reminders: 'SELECT * FROM meal_reminders WHERE user_id = :uid',
  own_foods: 'SELECT * FROM foods WHERE owner_user_id = :uid ORDER BY id',
  own_exercises: 'SELECT * FROM exercises WHERE owner_user_id = :uid ORDER BY id',
  feedback: 'SELECT * FROM feedback WHERE user_id = :uid ORDER BY created_at',
  suggestions: 'SELECT * FROM suggestions WHERE user_id = :uid ORDER BY 1',
  ai_runs:
    'SELECT id, kind, provider, model, status, local_date, created_at FROM ai_runs WHERE user_id = :uid ORDER BY created_at',
  passkeys: 'SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = :uid ORDER BY created_at',
};
const INTERNAL = new Set(['user_id', 'synced_at', 'deleted_at', 'photo_key', 'watch_id', 'manual_cols']);

type Row = Record<string, unknown>;
const clean = (rows: Row[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !INTERNAL.has(k))));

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
  const denied = await requireRecentAuth(c);
  if (denied) return denied;
  const q = scoped(c.env.DB, c.var.userId);
  const entries = Object.entries(TABLES);
  const results = await c.env.DB.batch<Row>([
    ...entries.map(([, sql]) => q.stmt(`${sql} LIMIT ${MAX_EXPORT_ROWS + 1}`)),
    q.stmt('SELECT tz FROM users WHERE id = :uid'),
  ]);
  const out: Record<string, Row[]> = {};
  const truncated: string[] = [];
  entries.forEach(([name], i) => {
    const rows = results[i]!.results;
    out[name] = clean(rows.slice(0, MAX_EXPORT_ROWS));
    if (rows.length > MAX_EXPORT_ROWS) truncated.push(name);
  });
  const tz = (results[entries.length]!.results[0] as { tz?: string } | undefined)?.tz ?? 'America/Mexico_City';
  const date = localDate(new Date().toISOString(), tz);
  const meta = { exported_at: new Date().toISOString(), ...(truncated.length ? { truncated_tables: truncated } : {}) };
  return c.body(
    JSON.stringify({ ...meta, ...out }, null, 2),
    200,
    download(`tali-fitness-${date}.json`, 'application/json'),
  );
});

exportRoutes.get('/csv/:table', async (c) => {
  const table = c.req.param('table');
  if (!Object.hasOwn(TABLES, table)) return c.json({ error: 'tabla_desconocida' }, 404);
  const denied = await requireRecentAuth(c);
  if (denied) return denied;
  const q = scoped(c.env.DB, c.var.userId);
  const { rows, truncated } = await readTable(q, TABLES[table]);
  const note = truncated ? `\r\n"Archivo incompleto: solo las primeras ${MAX_EXPORT_ROWS} filas"` : '';
  // BOM: Excel abre los acentos bien.
  return c.body(`﻿${toCsv(rows)}${note}`, 200, download(`tali-fitness-${table}.csv`, 'text/csv'));
});

const esc = (v: unknown) =>
  String(v ?? '–').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
const table = (caption: string, head: string[], rows: unknown[][]) =>
  rows.length
    ? `<table><caption>${esc(caption)}</caption><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : `<p class="muted">${esc(caption)}: sin registros.</p>`;

const GOAL_LABEL: Record<string, string> = {
  perder: 'Bajar grasa',
  mantener: 'Mantener',
  recomposicion: 'Recomposición',
  ganar: 'Ganar músculo',
  rendimiento: 'Rendimiento',
};
const num1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString('es-MX');

/** Reporte de 4 semanas para entrenador o nutriólogo; se imprime o se guarda como PDF desde el navegador. */
exportRoutes.get('/report/:end', async (c) => {
  const end = c.req.param('end');
  if (!isLocalDate(end)) return c.json({ error: 'fecha_invalida' }, 400);
  const start = addDays(end, -27);
  const q = scoped(c.env.DB, c.var.userId);
  const profile = await q.first<{
    goal: string | null;
    allergies: string | null;
    conditions: string | null;
    medications: string | null;
  }>('SELECT goal, allergies, conditions, medications FROM profiles WHERE user_id = :uid');
  const user = await q.first<{ email: string }>('SELECT email FROM users WHERE id = :uid');
  const food = await q.all<Row>(
    `SELECT m.local_date AS d, ROUND(SUM(mi.kcal)) AS kcal, ROUND(SUM(mi.protein_g)) AS prot, ROUND(SUM(mi.carbs_g)) AS carbs, ROUND(SUM(mi.fat_g)) AS fat
       FROM meals m JOIN meal_items mi ON mi.meal_id = m.id AND mi.user_id = :uid AND mi.deleted_at IS NULL
      WHERE m.user_id = :uid AND m.deleted_at IS NULL AND m.local_date BETWEEN ? AND ? GROUP BY m.local_date ORDER BY m.local_date`,
    start,
    end,
  );
  const workouts = await q.all<Row>(
    `SELECT local_date AS d, activity, duration_min, distance_m, rpe, load_srpe, avg_hr, swolf FROM workouts
      WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ? ORDER BY local_date`,
    start,
    end,
  );
  const body = await q.all<Row>(
    `SELECT w.local_date AS d, w.sleep_h, w.resting_hr, w.hrv_ms, w.hooper, w.pain_regions FROM wellness w
      WHERE w.user_id = :uid AND w.deleted_at IS NULL AND w.local_date BETWEEN ? AND ? ORDER BY w.local_date`,
    start,
    end,
  );
  const weights = await q.all<Row>(
    `SELECT local_date AS d, weight_kg FROM body_metrics
      WHERE user_id = :uid AND deleted_at IS NULL AND weight_kg IS NOT NULL AND local_date BETWEEN ? AND ? ORDER BY local_date`,
    start,
    end,
  );
  const day = (r: Row) => formatShortDateEs(String(r.d));

  const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const avgKcal = avg(food.map((r) => Number(r.kcal)).filter(Number.isFinite));
  const avgProt = avg(food.map((r) => Number(r.prot)).filter(Number.isFinite));
  const workoutMin = workouts.reduce((s, r) => s + (Number(r.duration_min) || 0), 0);
  const sleepAvg = avg(body.map((r) => Number(r.sleep_h)).filter((n) => Number.isFinite(n) && n > 0));
  const firstWeight = weights.length ? Number(weights[0].weight_kg) : null;
  const lastWeight = weights.length ? Number(weights[weights.length - 1].weight_kg) : null;
  const weightChange =
    firstWeight != null && lastWeight != null && weights.length >= 2 ? lastWeight - firstWeight : null;
  const allergies = parseAllergies(profile?.allergies).map(allergyLabel);
  const conditions = parseConditions(profile?.conditions).map(conditionLabel);
  const meds = profile?.medications?.trim();

  const kpi = (label: string, value: string) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
  const html = `<!doctype html>
<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>Tali Fitness · reporte ${start} a ${end}</title>
<style>
*{box-sizing:border-box}
body{font:15px/1.5 system-ui,-apple-system,sans-serif;margin:0 auto;padding:24px;max-width:960px;color:#102a33;background:#fff}
h1{font-size:1.6rem;margin:0 0 4px}
h2{margin:28px 0 8px;font-size:1.15rem;border-bottom:2px solid #4f6f52;padding-bottom:4px;break-after:avoid}
p{margin:6px 0}
.muted{color:#486069}
dl.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:12px 0}
dl.kpis div{border:1px solid #b8cccc;border-radius:10px;padding:10px 12px}
dl.kpis dt{font-size:.85rem;color:#486069}
dl.kpis dd{margin:2px 0 0;font-weight:700;font-size:1.05rem}
table{border-collapse:collapse;width:100%;margin-bottom:20px;font-size:.92rem}
caption{caption-side:top;text-align:left;font-weight:700;padding-bottom:6px}
th,td{border:1px solid #b8cccc;padding:6px 8px;text-align:left;vertical-align:top}
thead th{background:#eef5f4}
footer{margin-top:32px;padding-top:12px;border-top:1px solid #b8cccc;font-size:.85rem;color:#486069}
@media print{body{padding:0;max-width:none}tr{break-inside:avoid}a{color:inherit;text-decoration:none}}
</style>
</head>
<body>
<main>
<header>
<h1>Reporte de 4 semanas</h1>
<p class="muted">${formatShortDateEs(start)} – ${formatShortDateEs(end)} · Generado el ${end}</p>
${user?.email ? `<p class="muted">Cuenta: ${esc(user.email)}</p>` : ''}
</header>

<section aria-labelledby="resumen">
<h2 id="resumen">Resumen</h2>
<dl class="kpis">
${kpi('Días con registro de comida', String(food.length))}
${kpi('Promedio de kcal por día registrado', avgKcal == null ? '–' : String(Math.round(avgKcal)))}
${kpi('Promedio de proteína (g)', avgProt == null ? '–' : num1(avgProt))}
${kpi('Peso inicial → final', weights.length === 0 ? '–' : weights.length === 1 ? `${num1(lastWeight!)} kg` : `${num1(firstWeight!)} → ${num1(lastWeight!)} kg${weightChange != null ? ` (${weightChange > 0 ? '+' : ''}${num1(weightChange)} kg)` : ''}`)}
${kpi('Entrenos', `${workouts.length}${workouts.length ? ` · ${Math.round(workoutMin)} min` : ''}`)}
${kpi('Sueño promedio (h)', sleepAvg == null ? '–' : num1(sleepAvg))}
</dl>
<p class="muted">Los datos son autorreportados en Tali Fitness; los promedios usan solo días con registro.</p>
</section>

<section aria-labelledby="contexto">
<h2 id="contexto">Contexto</h2>
<p><strong>Objetivo:</strong> ${esc(GOAL_LABEL[profile?.goal ?? ''] ?? 'Sin definir')}</p>
<p><strong>Alergias:</strong> ${allergies.length ? esc(allergies.join(', ')) : 'Sin datos capturados'}</p>
<p><strong>Condiciones:</strong> ${conditions.length ? esc(conditions.join(', ')) : 'Sin datos capturados'}</p>
<p><strong>Medicamentos:</strong> ${meds ? esc(meds) : 'Sin datos capturados'}</p>
<p class="muted">Contexto declarado por la persona; no verificado clínicamente. La app no revisa interacciones.</p>
</section>

<section aria-labelledby="peso">
<h2 id="peso">Peso</h2>
${table(
  'Peso por día',
  ['Día', 'kg'],
  weights.map((r) => [day(r), r.weight_kg]),
)}
</section>
<section aria-labelledby="alimentacion">
<h2 id="alimentacion">Alimentación</h2>
${table(
  'Alimentación por día',
  ['Día', 'kcal', 'Proteína (g)', 'Carbos (g)', 'Grasa (g)'],
  food.map((r) => [day(r), r.kcal, r.prot, r.carbs, r.fat]),
)}
</section>
<section aria-labelledby="entrenos">
<h2 id="entrenos">Entrenos</h2>
${table(
  'Entrenos por día',
  ['Día', 'Actividad', 'Min', 'Metros', 'RPE', 'Carga', 'FC', 'SWOLF'],
  workouts.map((r) => [day(r), r.activity, r.duration_min, r.distance_m, r.rpe, r.load_srpe, r.avg_hr, r.swolf]),
)}
</section>
<section aria-labelledby="sueno">
<h2 id="sueno">Sueño y recuperación</h2>
${table(
  'Sueño y recuperación por día',
  ['Día', 'Sueño (h)', 'FC reposo', 'VFC (ms)', 'Hooper', 'Dolor'],
  body.map((r) => [
    day(r),
    r.sleep_h,
    r.resting_hr,
    r.hrv_ms,
    r.hooper,
    r.pain_regions === '[]' ? null : r.pain_regions,
  ]),
)}
</section>

<footer>
<p><strong>Tali Fitness no es un dispositivo médico</strong> ni sustituye la valoración, el diagnóstico o el tratamiento de un profesional de la salud. Estimaciones y metas son orientativas; si hay síntomas de riesgo o dudas clínicas, consulta a un profesional.</p>
<p>Para imprimir o guardar como PDF usa el menú del navegador.</p>
</footer>
</main>
</body>
</html>`;
  return c.body(html, 200, {
    ...SECURITY,
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    // Solo HTML y su <style> en línea: sin scripts, sin cargas externas, sin incrustarse en otro sitio.
    'content-security-policy':
      "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
});
