import { CSS_PROTOCOL } from '../../shared/css';
import { scoped } from '../db/scoped';

export type CssResult = { id: string; local_date: string; t400_s: number; t200_s: number; css_pace_100_s: number };

function parse(row: { id: string; local_date: string; result: string }): CssResult | null {
  try {
    const r = JSON.parse(row.result) as Partial<CssResult>;
    return typeof r.css_pace_100_s === 'number' ? { id: row.id, local_date: row.local_date, t400_s: Number(r.t400_s), t200_s: Number(r.t200_s), css_pace_100_s: r.css_pace_100_s } : null;
  } catch { return null; }
}

export async function loadCssHistory(db: D1Database, userId: string, limit = 10): Promise<CssResult[]> {
  const rows = await scoped(db, userId).all<{ id: string; local_date: string; result: string }>(
    'SELECT id, local_date, result FROM benchmarks WHERE user_id = :uid AND protocol = ? ORDER BY local_date DESC, rowid DESC LIMIT ?',
    CSS_PROTOCOL, limit,
  );
  return rows.map(parse).filter((r): r is CssResult => r !== null);
}

