// Genera los íconos y pantallas de inicio desde store-assets/tali-icon.svg: Tali sobre papel.
// Uso: node scripts/make-icons.mjs
import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const PAPER = '#f7f3eb';
const svg = readFileSync('store-assets/tali-icon.svg');
const RES = 'android/app/src/main/res';

/** `scale` es el alto de Tali respecto al lado menor; `round` recorta en círculo. */
async function icon(path, width, height, scale, { transparent = false, round = false } = {}) {
  const h = Math.round(Math.min(width, height) * scale);
  const tali = await sharp(svg, { density: 72 * Math.max(1, h / 100) })
    .resize({ height: h })
    .png()
    .toBuffer();
  const layers = [{ input: tali, gravity: 'centre' }];
  if (round)
    layers.push({
      input: Buffer.from(
        `<svg width="${width}" height="${height}"><circle cx="${width / 2}" cy="${height / 2}" r="${width / 2}"/></svg>`,
      ),
      blend: 'dest-in',
    });
  const out = sharp({
    create: { width, height, channels: 4, background: transparent ? { r: 0, g: 0, b: 0, alpha: 0 } : PAPER },
  })
    .composite(layers)
    .png();
  await (
    transparent || round
      ? out
      : sharp(await out.toBuffer())
          .removeAlpha()
          .png()
  ).toFile(path);
}

await Promise.all([
  icon('public/icons/icon-192.png', 192, 192, 0.76),
  icon('public/icons/icon-512.png', 512, 512, 0.76),
  icon('public/icons/icon-maskable-512.png', 512, 512, 0.58),
  icon('public/apple-touch-icon.png', 180, 180, 0.74),
  icon('store-assets/icon-512.png', 512, 512, 0.76),
  ...Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }).flatMap(([d, k]) => [
    icon(`${RES}/mipmap-${d}/ic_launcher.png`, 48 * k, 48 * k, 0.76),
    icon(`${RES}/mipmap-${d}/ic_launcher_round.png`, 48 * k, 48 * k, 0.66, { round: true }),
    // Capa adaptativa: Android recorta hasta el 61 % central.
    icon(`${RES}/mipmap-${d}/ic_launcher_foreground.png`, 108 * k, 108 * k, 0.48, { transparent: true }),
  ]),
  ...Object.entries({
    mdpi: [480, 320],
    hdpi: [800, 480],
    xhdpi: [1280, 720],
    xxhdpi: [1600, 960],
    xxxhdpi: [1920, 1280],
  }).flatMap(([d, [l, s]]) => [
    icon(`${RES}/drawable-land-${d}/splash.png`, l, s, 0.3),
    icon(`${RES}/drawable-port-${d}/splash.png`, s, l, 0.3),
  ]),
  icon(`${RES}/drawable/splash.png`, 480, 320, 0.3),
]);
console.log('íconos de Tali escritos');
