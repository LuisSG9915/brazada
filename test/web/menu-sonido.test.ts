import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('el menú «Sonido» se desplaza por dentro: vive en un encabezado fijo y, sin tope, tapa la rutina', () => {
  const css = readFileSync('src/web/styles.css', 'utf8');
  expect(/\.subbar \{[^}]*position: sticky/.test(css)).toBe(true);
  const body = /\.player-menu-body \{([^}]*)\}/.exec(css)![1]!;
  const max = /max-height: (\d+)dvh/.exec(body);
  expect(Number(max?.[1])).toBeLessThanOrEqual(50);
  expect(body).toContain('overflow-y: auto');
});
