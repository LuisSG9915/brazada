// @ts-ignore el tsconfig no carga tipos de Node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { parseCsv } from '../../scripts/seed-lib';
import { expect, it } from 'vitest';

const manifest = (): Record<string, string> => JSON.parse(readFileSync('src/web/voz-manifest.json', 'utf8'));

function catalogNames(): string[] {
  const sql: string = readdirSync('migrations').sort().map((f: string) => readFileSync(`migrations/${f}`, 'utf8')).join('\n');
  const names = new Map<string, string>();
  for (const m of sql.matchAll(/INSERT (?:OR \w+ )?INTO exercises\s*\([^)]*\)\s*VALUES\s*\('([^']+)'\s*,\s*NULL\s*,\s*'((?:[^']|'')*)'/g)) names.set(m[1], m[2]);
  for (const m of sql.matchAll(/UPDATE exercises SET name\s*=\s*'((?:[^']|'')*)'[^;]*?WHERE id\s*=\s*'([^']+)'/g)) names.set(m[2], m[1]);
  return [...names.values()].map((n) => n.replaceAll("''", "'"));
}

it('cubre las frases fijas', () => {
  const m = manifest();
  for (const key of ['1', '2', '3', '¡Vamos!', 'Rutina terminada. Buen trabajo.', 'Voz activada']) expect(m).toHaveProperty([key]);
});

it('cubre N de 5 a 300', () => {
  const m = manifest();
  for (let n = 5; n <= 300; n += 5) {
    expect(m).toHaveProperty([`Empieza, ${n} segundos`]);
    expect(m).toHaveProperty([`Descansa ${n} segundos.`]);
  }
});

/** Sin clip todavía: el reproductor usa la voz del teléfono. Quitar de aquí al correr scripts/voz/generar.py. */
const SIN_CLIP = [
  'Colgarse de la barra', 'Dominada escapular', 'Remo invertido', 'Dominada negativa',
  'Rodillas alternas colgado de la barra', 'Patada de pierna atrás de pie', 'Patada de nado en banco', 'Extensión de espalda en banco',
  ...parseCsv(readFileSync('data/exercise-map-2.csv', 'utf8')).map((r) => r.name_es),
];

it('cubre el catálogo', () => {
  const m = manifest();
  const names = catalogNames();
  expect(names.length).toBeGreaterThanOrEqual(157);
  expect(names.filter((n) => !m[`Sigue ${n}.`]).sort()).toEqual([...SIN_CLIP].sort());
});

it('cada archivo existe y no está vacío', () => {
  for (const file of Object.values(manifest())) {
    expect(existsSync(`public/voz/${file}`), file).toBe(true);
    expect(statSync(`public/voz/${file}`).size, file).toBeGreaterThan(1000);
  }
});
