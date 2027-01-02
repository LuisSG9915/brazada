/** Medidas corporales opcionales (cm). Una sola fuente de claves, etiquetas y rangos para la app y las pruebas. */
export const MEASURES = [
  { key: 'waist_cm', label: 'Cintura', min: 30, max: 300 },
  { key: 'hip_cm', label: 'Cadera', min: 30, max: 300 },
  { key: 'chest_cm', label: 'Pecho', min: 30, max: 300 },
  { key: 'arm_cm', label: 'Brazo', min: 10, max: 100 },
  { key: 'thigh_cm', label: 'Muslo', min: 20, max: 200 },
] as const;

export type MeasureKey = (typeof MEASURES)[number]['key'];

/** Texto → número en rango, o null si está vacío; lanza Error con la etiqueta si no es válido. */
export function parseMeasure(m: (typeof MEASURES)[number], raw: string): number | null {
  const t = raw.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n)) throw new Error(`${m.label}: escribe un número, como 82.5`);
  if (n < m.min || n > m.max) throw new Error(`${m.label}: entre ${m.min} y ${m.max} cm`);
  return Math.round(n * 10) / 10;
}

type Row = { local_date: string; updated_at?: string; deleted_at?: string | null } & Partial<
  Record<MeasureKey, number | null>
>;

export type MeasureDay = { date: string; values: Partial<Record<MeasureKey, number>> };

/** Un registro por día, del más reciente al más antiguo. Si hay varios el mismo día, gana el más nuevo de cada medida. */
export function measureDays(rows: Row[]): MeasureDay[] {
  const byDay = new Map<string, MeasureDay['values']>();
  const oldestFirst = rows
    .filter((r) => !r.deleted_at)
    .sort((a, b) => (a.updated_at ?? '').localeCompare(b.updated_at ?? ''));
  for (const r of oldestFirst) {
    for (const { key } of MEASURES) {
      const v = r[key];
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      byDay.set(r.local_date, { ...byDay.get(r.local_date), [key]: v });
    }
  }
  return [...byDay].map(([date, values]) => ({ date, values })).sort((a, b) => b.date.localeCompare(a.date));
}

/** Última medida de cada clave y su diferencia contra la del día anterior con dato (null si solo hay una). */
export function latestWithChange(
  rows: Row[],
  key: MeasureKey,
): { value: number; date: string; change: number | null } | null {
  const [cur, prev] = measureDays(rows).filter((d) => d.values[key] != null);
  if (!cur) return null;
  return {
    value: cur.values[key]!,
    date: cur.date,
    change: prev ? Math.round((cur.values[key]! - prev.values[key]!) * 10) / 10 : null,
  };
}
