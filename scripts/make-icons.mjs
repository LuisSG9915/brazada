// Genera los íconos PNG (sin dependencias): fondo azul de carril con una corchera de flotadores amarillos.
// Uso: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const LANE = hex('#1d6e86'), INK = hex('#12303a'), FLOAT = hex('#f0b93a'), FOAM = hex('#ffffff');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) raw.set(pixel(x / size, y / size), y * (size * 3 + 1) + 1 + x * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Tres carriles; la corchera central con 5 flotadores, 3 encendidos. `pad` encoge el dibujo para la zona segura maskable. */
function design(pad) {
  return (u, v) => {
    const x = (u - pad) / (1 - 2 * pad), y = (v - pad) / (1 - 2 * pad);
    if (x < 0 || x > 1 || y < 0 || y > 1) return LANE;
    for (const ly of [0.22, 0.78]) if (Math.abs(y - ly) < 0.018) return INK;
    const n = 5, r = 0.075;
    for (let i = 0; i < n; i++) {
      const cx = 0.14 + i * (0.72 / (n - 1));
      if ((x - cx) ** 2 + (y - 0.5) ** 2 < r * r) return i < 3 ? FLOAT : FOAM;
    }
    if (Math.abs(y - 0.5) < 0.012) return FOAM;
    return LANE;
  };
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', png(192, design(0.06)));
writeFileSync('public/icons/icon-512.png', png(512, design(0.06)));
writeFileSync('public/icons/icon-maskable-512.png', png(512, design(0.2)));
writeFileSync('public/apple-touch-icon.png', png(180, design(0.06)));
console.log('íconos escritos en public/icons');
