import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync('src/web/styles.css', 'utf8');
const token = (name: string) => {
  const m = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`falta --${name}`);
  return m[1];
};
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [lo, hi] = [lum(a), lum(b)].sort((x, y) => x - y);
  return (hi + 0.05) / (lo + 0.05);
};

it.each(['ink', 'ink-2', 'muted', 'lane', 'terra-ink', 'float-deep', 'night', 'alert', 'ok'])('--%s se lee sobre papel, crema y superficie secundaria', (name) => {
  for (const bg of ['tile', 'foam', 'foam-soft']) expect(contrast(token(name), token(bg)), `${name} sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
});

it('cada tinta se lee sobre su propio fondo suave', () => {
  for (const [fg, bg] of [['lane', 'lane-soft'], ['float-deep', 'float-soft'], ['ok', 'ok-soft'], ['alert', 'alert-soft']]) {
    expect(contrast(token(fg), token(bg)), `${fg} sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
  }
});

it('usa la paleta del diseño y ninguna fuente por CDN', () => {
  expect([token('tile'), token('foam'), token('terra'), token('terra-ink')].map((c) => c.toUpperCase())).toEqual(['#F7F3EB', '#FFFDF9', '#C85A32', '#A3441F']);
  expect(css).toContain("@import '@fontsource/fraunces/latin-600.css'");
  expect(css).not.toMatch(/googleapis|[Bb]arlow/);
});

it('la hoja de dictado es un panel opaco con desplazamiento propio', () => {
  const rule = css.match(/\.sheet:has\(\.quicklog\) \{([^}]*)\}/)?.[1] ?? '';
  expect(rule).toContain('background: var(--foam)');
  expect(rule).toContain('overflow-y: auto');
});
