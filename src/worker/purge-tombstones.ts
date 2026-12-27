/** Tablas de salud sensible: al borrar, la fila queda como tombstone para sincronizar y luego se elimina de verdad. */
const TOMBSTONE_TABLES = [
  'cycle_logs',
  'practice_logs',
  'medications',
  'medication_logs',
  'goals',
  'week_goals',
  'habit_logs',
  'habits',
  'routines',
] as const;

/** Días que se conserva un tombstone. Un teléfono sin sincronizar más tiempo que esto no recibirá el borrado. */
export const TOMBSTONE_TTL_DAYS = 90;

/** Purga diaria de filas borradas (`deleted_at`) de ciclo y práctica con más de `TOMBSTONE_TTL_DAYS`. */
export async function purgeTombstones(db: D1Database, now = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - TOMBSTONE_TTL_DAYS * 86_400_000).toISOString();
  await db.batch(
    TOMBSTONE_TABLES.map((t) =>
      db.prepare(`DELETE FROM ${t} WHERE deleted_at IS NOT NULL AND deleted_at < ?`).bind(cutoff),
    ),
  );
}
