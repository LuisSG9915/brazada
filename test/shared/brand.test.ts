import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { APP_NAME, APP_SHORT_NAME } from '../../src/shared/brand';
import { manifest } from '../../src/web/pwa-manifest';

const walk = (p: string): string[] =>
  statSync(p).isDirectory()
    ? readdirSync(p).flatMap((f) => walk(join(p, f)))
    : /\.(tsx?|css|html|xml|jsonc)$/.test(p)
      ? [p]
      : [];

/** No son texto visible: el User-Agent de Open Food Facts y el nombre anterior que se normaliza al leer. */
const ALLOWED = ['Brazada/1.0', "OLD_DEFAULT_NAME = 'Braza'"];

const stripComments = (s: string) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(^|\s)\/\/.*$/gm, '');

it('ningún texto visible conserva la marca anterior', () => {
  const files = [
    'src',
    'index.html',
    'public/privacidad.html',
    'capacitor.config.ts',
    'wrangler.jsonc',
    'android/app/src/main/res',
  ].flatMap(walk);
  expect(files.length).toBeGreaterThan(100);
  const hits = files.flatMap((f) => {
    const text = ALLOWED.reduce((s, a) => s.replaceAll(a, ''), stripComments(readFileSync(f, 'utf8')));
    return text
      .split('\n')
      .filter((l) => /\bBrazada\b|\bBraza\b|\bnutria\b/.test(l))
      .map((l) => `${f}: ${l.trim().slice(0, 80)}`);
  });
  expect(hits).toEqual([]);
});

it('el manifest usa el nombre nuevo', () => {
  expect(APP_NAME).toBe('Tali Fitness');
  expect(manifest).toMatchObject({ name: APP_NAME, short_name: APP_SHORT_NAME });
});

it('los identificadores con estado no cambian', () => {
  expect(readFileSync('capacitor.config.ts', 'utf8')).toContain("appId: 'app.brazada'");
  expect(readFileSync('wrangler.jsonc', 'utf8')).toContain('"WEBAUTHN_RP_ID": "brazada.lectal.app"');
});
