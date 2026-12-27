export const SEED_COLUMNS = [
  'id',
  'name_es',
  'aliases',
  'source',
  'source_ref',
  'kcal',
  'protein_g',
  'carbs_g',
  'fat_g',
  'fiber_g',
  'sodium_mg',
  'potassium_mg',
  'magnesium_mg',
  'calcium_mg',
  'iron_mg',
  'default_portion_g',
  'portion_label',
] as const;
const NUMERIC = new Set([
  'kcal',
  'protein_g',
  'carbs_g',
  'fat_g',
  'fiber_g',
  'sodium_mg',
  'potassium_mg',
  'magnesium_mg',
  'calcium_mg',
  'iron_mg',
  'default_portion_g',
]);
const REQUIRED_NUMERIC = ['kcal', 'protein_g', 'carbs_g', 'fat_g'];
export const SEED_UPDATED_AT = '2026-12-09T00:00:00Z';

/** CSV RFC 4180 mínimo: comillas dobles, "" como escape, comas y saltos dentro de comillas. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

const sqlText = (s: string) => (s === '' ? 'NULL' : `'${s.replace(/'/g, "''")}'`);
const sqlNum = (s: string) => (s === '' ? 'NULL' : String(Number(s)));

/** INSERT de una fila global (owner NULL). `estimated` marca verified=0 para platillos calculados con recetas. `aliases` llega separado por `|` y se guarda con espacios. */
export function insertFoodSql(
  r: Record<string, string>,
  updatedAt: string,
  opts: { estimated?: boolean } = {},
): string {
  for (const k of REQUIRED_NUMERIC) {
    if (r[k] === '' || Number.isNaN(Number(r[k]))) throw new Error(`fila ${r.id}: falta ${k}`);
  }
  const aliases = r.aliases
    .split('|')
    .map((a) => a.trim())
    .filter(Boolean)
    .join(' ');
  const values = [
    sqlText(r.id),
    'NULL',
    sqlText(r.source),
    sqlText(r.source_ref),
    sqlText(r.name_es),
    `'${aliases.replace(/'/g, "''")}'`,
    ...[
      'kcal',
      'protein_g',
      'carbs_g',
      'fat_g',
      'fiber_g',
      'sodium_mg',
      'potassium_mg',
      'magnesium_mg',
      'calcium_mg',
      'iron_mg',
      'default_portion_g',
    ].map((k) => (NUMERIC.has(k) ? sqlNum(r[k]) : sqlText(r[k]))),
    sqlText(r.portion_label),
    opts.estimated ? '0' : '1',
    `'${updatedAt}'`,
  ];
  return (
    'INSERT INTO foods (id, owner_user_id, source, source_ref, name_es, aliases, kcal, protein_g, carbs_g, fat_g, fiber_g, ' +
    'sodium_mg, potassium_mg, magnesium_mg, calcium_mg, iron_mg, default_portion_g, portion_label, verified, updated_at) ' +
    `VALUES (${values.join(', ')});`
  );
}

/** Genera los INSERT del catálogo global (owner NULL, verificado). Los triggers indexan FTS. */
export function buildSeedSql(csv: string): string {
  const lines = ['-- Generado por scripts/build-seed.ts desde data/seed-foods.csv. No editar a mano.'];
  for (const r of parseCsv(csv)) lines.push(insertFoodSql(r, SEED_UPDATED_AT));
  return lines.join('\n') + '\n';
}
