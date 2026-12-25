import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { it, expect } from 'vitest';

function walkTsx(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walkTsx(full));
    else if (full.endsWith('.tsx')) out.push(full);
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
  for (const file of walkTsx(root)) {
    const text = readFileSync(file, 'utf8');
    if (/\bstyle="[^"]*"|\bstyle=\{`/.test(text)) offenders.push(file);
  }
  expect(offenders).toEqual([]);
});
