import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BREATH_WORDS } from '../../src/shared/breath/voice';
import { MOTIVATION, MOTIVATION_MAX_S, type Moment } from '../../src/shared/motivation';

const manifest = (): Record<string, string> => JSON.parse(readFileSync('src/web/voz-manifest.json', 'utf8'));

function catalogNames(): string[] {
  const sql: string = readdirSync('migrations')
    .sort()
    .map((f: string) => readFileSync(`migrations/${f}`, 'utf8'))
    .join('\n');
  const names = new Map<string, string>();
  for (const m of sql.matchAll(
    /INSERT (?:OR \w+ )?INTO exercises\s*\([^)]*\)\s*VALUES\s*\('([^']+)'\s*,\s*NULL\s*,\s*'((?:[^']|'')*)'/g,
  ))
    names.set(m[1], m[2]);
  for (const m of sql.matchAll(/UPDATE exercises SET name\s*=\s*'((?:[^']|'')*)'[^;]*?WHERE id\s*=\s*'([^']+)'/g))
    names.set(m[2], m[1]);
  return [...names.values()].map((n) => n.replaceAll("''", "'"));
}

it('cubre las frases fijas', () => {
  const m = manifest();
  for (const key of ['1', '2', '3', '¡Vamos!', 'Rutina terminada. Buen trabajo.', 'Voz activada'])
    expect(m).toHaveProperty([key]);
});

it('cubre el conteo de repeticiones', () => {
  const m = manifest();
  for (const key of [...Array.from({ length: 30 }, (_, i) => String(i + 1)), 'Dos más.', 'Cambia de lado.'])
    expect(m).toHaveProperty([key]);
});

it('cubre N de 5 a 300', () => {
  const m = manifest();
  for (let n = 5; n <= 300; n += 5) {
    expect(m).toHaveProperty([`Empieza, ${n} segundos`]);
    expect(m).toHaveProperty([`Descansa ${n} segundos.`]);
  }
});

it('cubre el catálogo', () => {
  const m = manifest();
  const names = catalogNames();
  expect(names.length).toBeGreaterThanOrEqual(157);
  // Si falla: correr scripts/voz/generar.py.
  expect(names.filter((n) => !m[`Sigue ${n}.`])).toEqual([]);
});

it('cada archivo existe y no está vacío', () => {
  for (const file of Object.values(manifest())) {
    expect(existsSync(`public/voz/${file}`), file).toBe(true);
    expect(statSync(`public/voz/${file}`).size, file).toBeGreaterThan(1000);
  }
});

/** Duración del `mvhd` de un m4a, en segundos. */
function clipSeconds(file: string): number {
  const b = readFileSync(`public/voz/${file}`);
  const at = b.indexOf('mvhd') + 4;
  return b.readUInt8(at) === 1
    ? Number(b.readBigUInt64BE(at + 24)) / b.readUInt32BE(at + 20)
    : b.readUInt32BE(at + 16) / b.readUInt32BE(at + 12);
}

it('cada palabra de respiración existe y cabe en su momento', () => {
  const m = manifest();
  const words = Object.values(BREATH_WORDS);
  expect(words).toHaveLength(7);
  for (const { text, maxS } of words) {
    expect(m).toHaveProperty([text]);
    const s = clipSeconds(m[text]);
    expect(s, text).toBeGreaterThan(0.3);
    expect(s, text).toBeLessThanOrEqual(maxS);
  }
});

it('las frases motivadoras están en el generador con el mismo máximo, y sus clips lo respetan', () => {
  const m = manifest();
  const generator = readFileSync('scripts/voz/generar.py', 'utf8');
  for (const moment of Object.keys(MOTIVATION) as Moment[])
    for (const text of MOTIVATION[moment]) {
      expect(generator).toContain(`"${text}": ${MOTIVATION_MAX_S[moment]}`);
      expect(m).toHaveProperty([text]);
      expect(clipSeconds(m[text]), text).toBeLessThanOrEqual(MOTIVATION_MAX_S[moment]);
    }
});
