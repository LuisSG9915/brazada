const D1_IN_CHUNK_SIZE = 80;

async function keysIn(db: D1Database, sql: (marks: string) => string, keys: string[], out: Set<string>) {
  for (let i = 0; i < keys.length; i += D1_IN_CHUNK_SIZE) {
    const chunk = keys.slice(i, i + D1_IN_CHUNK_SIZE);
    const { results } = await db
      .prepare(sql(chunk.map(() => '?').join(', ')))
      .bind(...chunk)
      .all<{ key: string }>();
    for (const r of results) if (r.key) out.add(r.key);
  }
}

/** De estas claves, las que la base todavía usa (comidas, fotos de progreso y etiquetas). */
export async function findReferencedKeys(db: D1Database, keys: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  await keysIn(
    db,
    (m) => `SELECT photo_key AS key FROM meals WHERE deleted_at IS NULL AND photo_key IN (${m})`,
    keys,
    out,
  );
  await keysIn(
    db,
    (m) => `SELECT photo_key AS key FROM progress_photos WHERE photo_key IN (${m})`,
    keys.filter((k) => k.includes('/progress/')),
    out,
  );
  await keysIn(
    db,
    (m) => `SELECT label_photo_key AS key FROM foods WHERE label_photo_key IN (${m})`,
    keys.filter((k) => k.startsWith('labels/')),
    out,
  );
  return out;
}

/** De estas claves, las de comidas que la persona borró: quitarlas es lo esperado. */
export async function findDeletedMealKeys(db: D1Database, keys: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  await keysIn(
    db,
    (m) => `SELECT photo_key AS key FROM meals WHERE deleted_at IS NOT NULL AND photo_key IN (${m})`,
    keys,
    out,
  );
  return out;
}
