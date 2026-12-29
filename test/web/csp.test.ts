import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { it, expect } from 'vitest';

function walk(dir: string, ext: RegExp): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, ext));
    else if (ext.test(full)) out.push(full);
  }
  return out;
}

it('public/_headers permite wasm-unsafe-eval para el escáner ZXing sin unsafe-eval', () => {
  const headers = readFileSync(join(process.cwd(), 'public/_headers'), 'utf8');
  const scriptSrc = /script-src\s+([^;\r\n]+)/.exec(headers)?.[1] ?? '';
  expect(scriptSrc).toContain("'wasm-unsafe-eval'");
  expect(scriptSrc).not.toContain("'unsafe-eval'");
});

it('src/web no usa atributos style en línea como string bloqueados por style-src', () => {
  const root = join(process.cwd(), 'src/web');
  const offenders: string[] = [];
  for (const file of walk(root, /\.tsx$/)) {
    const text = readFileSync(file, 'utf8');
    if (/\bstyle="[^"]*"|\bstyle=\{`/.test(text)) offenders.push(file);
  }
  expect(offenders).toEqual([]);
});

it('media-src solo permite el propio dominio y blob:, y ningún audio de src/web es data:', () => {
  const headers = readFileSync(join(process.cwd(), 'public/_headers'), 'utf8');
  expect(/media-src\s+([^;\r\n]+)/.exec(headers)?.[1]).toBe("'self' blob:");
  const offenders = walk(join(process.cwd(), 'src/web'), /\.tsx?$/).filter((file) =>
    readFileSync(file, 'utf8').includes('data:audio'),
  );
  expect(offenders).toEqual([]);
});
