import { readFileSync, readdirSync } from 'node:fs';
import type { CatalogExercise } from '../../src/shared/workout-templates';

/** El catálogo tal como lo dejan las migraciones, sin base de datos. */
export function seededCatalog(): CatalogExercise[] {
  const out = new Map<string, CatalogExercise>();
  const files = readdirSync('migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const f of files) {
    for (const line of readFileSync(`migrations/${f}`, 'utf8').split('\n')) {
      const ins = line.match(
        /^INSERT INTO exercises \(id, owner_user_id, name, muscle_groups(, place)?.*?VALUES \('([^']+)', NULL, '((?:[^']|'')+)', '(\[.*?\])'(?:, '([^']+)')?(?:, '(\[.*?\])')?/,
      );
      if (ins) {
        out.set(ins[2]!, {
          id: ins[2]!,
          name: ins[3]!.replaceAll("''", "'"),
          muscle_groups: JSON.parse(ins[4]!),
          place: ins[1] ? (ins[5] ?? null) : null,
          images: ins[6] ? JSON.parse(ins[6]) : [],
        });
        continue;
      }
      const up = line.match(/^UPDATE exercises SET (.*) WHERE id (?:= |IN \()(.*?)\)?;/);
      if (!up) continue;
      const name = up[1]!.match(/name = '((?:[^']|'')+)'/)?.[1];
      const place = up[1]!.match(/place = '([^']+)'/)?.[1];
      const images = up[1]!.match(/images = '(\[.*?\])'/)?.[1];
      for (const [, id] of up[2]!.matchAll(/'([^']+)'/g)) {
        const ex = out.get(id!);
        if (!ex) continue;
        if (name) ex.name = name.replaceAll("''", "'");
        if (place) ex.place = place;
        if (images) ex.images = JSON.parse(images);
      }
    }
  }
  return [...out.values()];
}
