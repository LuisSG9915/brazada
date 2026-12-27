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
  if (!Number.isFinite(n) || n < m.min || n > m.max) throw new Error(`${m.label}: entre ${m.min} y ${m.max} cm`);
  return Math.round(n * 10) / 10;
}

type Row = { local_date: string; deleted_at?: string | null } & Partial<Record<MeasureKey, number | null>>;

/** Última medida de cada clave y su diferencia contra la anterior (null si solo hay una). Orden: más reciente primero. */
export function latestWithChange(
  rows: Row[],
  key: MeasureKey,
): { value: number; date: string; change: number | null } | null {
  const vals = rows
    .filter((r) => !r.deleted_at && typeof r[key] === 'number' && Number.isFinite(r[key] as number))
    .sort((a, b) => b.local_date.localeCompare(a.local_date));
  if (vals.length === 0) return null;
  const cur = vals[0]!;
  const prev = vals[1];
  return {
    value: cur[key] as number,
    date: cur.local_date,
    change: prev ? Math.round(((cur[key] as number) - (prev[key] as number)) * 10) / 10 : null,
  };
}
