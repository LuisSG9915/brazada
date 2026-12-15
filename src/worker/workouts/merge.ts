import { addDays } from '../../shared/dates';
import { scoped } from '../db/scoped';

/** Igual que SQL_NOW de sync/apply (copiado para evitar import circular). */
const SQL_NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/** Métricas que solo aporta el reloj: se copian al entreno guiado sin tocar duración ni RPE (load_srpe/kcal_net siguen válidos). */
export const DEVICE_METRICS = [
  'avg_hr', 'max_hr', 'kcal_device', 'swolf', 'steps', 'avg_cadence_spm',
  'aerobic_te', 'anaerobic_te', 'vo2max', 'recovery_h', 'hr_zones',
] as const;

/** Fracción mínima del entreno más corto que debe solaparse para considerarlos la misma sesión. */
export const MIN_OVERLAP = 0.5;

type Row = {
  id: string;
  kind: string;
  source: string;
  started_at: string;
  duration_min: number;
} & Partial<Record<(typeof DEVICE_METRICS)[number], unknown>>;

const span = (r: Row) => {
  const start = Date.parse(r.started_at);
  return { start, end: start + Number(r.duration_min) * 60_000 };
};

/** Solapamiento entre dos entrenos como fracción del más corto (0 si alguno no tiene hora válida). */
export function overlapRatio(a: Row, b: Row): number {
  const x = span(a);
  const y = span(b);
  if (!Number.isFinite(x.start) || !Number.isFinite(y.start)) return 0;
  const shorter = Math.min(x.end - x.start, y.end - y.start);
  if (shorter <= 0) return 0;
  const inter = Math.min(x.end, y.end) - Math.max(x.start, y.start);
  return Math.max(0, inter) / shorter;
}

/** Empareja manual↔reloj solo cuando la relación es única en ambos sentidos. */
export function pairWorkouts(rows: Row[]): { manual: Row; device: Row }[] {
  const manual = rows.filter((r) => r.source === 'manual');
  const device = rows.filter((r) => r.source !== 'manual');
  const matches = (m: Row, d: Row) => m.kind === d.kind && overlapRatio(m, d) >= MIN_OVERLAP;
  const pairs: { manual: Row; device: Row }[] = [];
  for (const m of manual) {
    const cands = device.filter((d) => matches(m, d));
    if (cands.length !== 1) continue;
    const d = cands[0];
    if (manual.filter((o) => matches(o, d)).length !== 1) continue;
    pairs.push({ manual: m, device: d });
  }
  return pairs;
}

/**
 * Fusiona sesiones guiadas (source='manual') con el mismo entreno registrado por el reloj
 * en las fechas dadas (±1 día por sesiones que cruzan medianoche o zonas horarias distintas).
 * Sobrevive el guiado (de él cuelgan gym_set/swim_set); el del reloj queda borrado (soft-delete),
 * así la reingesta del puente es un no-op. Idempotente.
 */
export async function mergeWatchWorkouts(db: D1Database, userId: string, dates: string[]): Promise<number> {
  const uniq = [...new Set(dates.filter(Boolean))];
  if (!uniq.length) return 0;
  const all = [...uniq].sort();
  const from = addDays(all[0], -1);
  const to = addDays(all[all.length - 1], 1);
  const q = scoped(db, userId);
  const rows = await q.all<Row>(
    `SELECT id, kind, source, started_at, duration_min, ${DEVICE_METRICS.join(', ')}
       FROM workouts
      WHERE user_id = :uid AND deleted_at IS NULL AND started_at IS NOT NULL
        AND local_date BETWEEN ? AND ?`,
    from, to,
  );
  const pairs = pairWorkouts(rows);
  if (!pairs.length) return 0;
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (const { manual, device } of pairs) {
    const sets = DEVICE_METRICS.map((c) => `${c} = COALESCE(?, ${c})`).join(', ');
    stmts.push(q.stmt(
      `UPDATE workouts SET ${sets}, updated_at = ?, synced_at = ${SQL_NOW}
        WHERE id = ? AND user_id = :uid AND deleted_at IS NULL`,
      ...DEVICE_METRICS.map((c) => device[c] ?? null), now, manual.id,
    ));
    stmts.push(q.stmt(
      `UPDATE workouts SET deleted_at = ${SQL_NOW}, updated_at = ?, synced_at = ${SQL_NOW}
        WHERE id = ? AND user_id = :uid AND deleted_at IS NULL`,
      now, device.id,
    ));
  }
  await db.batch(stmts);
  return pairs.length;
}
