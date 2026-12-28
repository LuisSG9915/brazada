import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/** Ids del catálogo de ejercicios tras aplicar todas las migraciones. Sin el `sqlite3` del sistema, que puede no traer FTS5. */
export function loadCatalogIds(): Set<string> {
  const db = new DatabaseSync(':memory:');
  try {
    for (const f of readdirSync('migrations')
      .filter((f) => f.endsWith('.sql'))
      .sort())
      db.exec(readFileSync(`migrations/${f}`, 'utf8'));
    return new Set((db.prepare('SELECT id FROM exercises').all() as { id: string }[]).map((r) => r.id));
  } finally {
    db.close();
  }
}
