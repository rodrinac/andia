/**
 * Rasterizes the Android/iOS marker bitmaps in assets/map-pins.
 * Colors and icon names come from the same set as CATEGORY_CONFIG in types/trip.ts.
 * Run: node scripts/generate-map-pins.mjs
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SIZE = 48;
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'map-pins');

/** Keep these aligned with CATEGORY_CONFIG plus the unknown-category fallback. */
const ICONS = {
  star: '#8839ef',
  hotel: '#1e66f5',
  restaurant: '#fe640b',
  tram: '#179299',
  'photo-camera': '#ea76cb',
  lightbulb: '#df8e1d',
  place: '#8839ef',
};

const VARIANTS = ['planned', 'next', 'visited', 'skipped'];
const VISITED = [0x40, 0xa0, 0x2b];

function parseHex(color) {
  return [
    Number.parseInt(color.slice(1, 3), 16),
    Number.parseInt(color.slice(3, 5), 16),
    Number.parseInt(color.slice(5, 7), 16),
  ];
}

function blend(data, x, y, r, g, b, a) {
  const px = Math.floor(x);
  const py = Math.floor(y);
  if (px < 0 || py < 0 || px >= SIZE || py >= SIZE || a <= 0) return;
  const i = (py * SIZE + px) * 4;
  const dstA = data[i + 3] / 255;
  const outA = a + dstA * (1 - a);
  if (outA <= 0) return;
  data[i] = Math.round((r * a + data[i] * dstA * (1 - a)) / outA);
  data[i + 1] = Math.round((g * a + data[i + 1] * dstA * (1 - a)) / outA);
  data[i + 2] = Math.round((b * a + data[i + 2] * dstA * (1 - a)) / outA);
  data[i + 3] = Math.round(outA * 255);
}

function fill(data, covers, r, g, b, alpha = 1) {
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      let cover = 0;
      for (const sy of [0.25, 0.75]) {
        for (const sx of [0.25, 0.75]) {
          if (covers(x + sx, y + sy)) cover += 1;
        }
      }
      if (cover) blend(data, x, y, r, g, b, (cover / 4) * alpha);
    }
  }
}

function disk(cx, cy, radius) {
  const r2 = radius * radius;
  return (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r2;
}

function ring(cx, cy, outer, inner) {
  const outer2 = outer * outer;
  const inner2 = inner * inner;
  return (x, y) => {
    const distance = (x - cx) ** 2 + (y - cy) ** 2;
    return distance <= outer2 && distance >= inner2;
  };
}

function rect(x0, y0, x1, y1) {
  return (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;
}

function anyOf(...shapes) {
  return (x, y) => shapes.some((shape) => shape(x, y));
}

function polygon(points) {
  return (x, y) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      const crosses = yi > y !== yj > y;
      if (crosses && x < ((xj - xi) * (y - yi)) / (yj - yi || 0.00001) + xi) inside = !inside;
    }
    return inside;
  };
}

function star(cx, cy, outer, inner) {
  const points = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return polygon(points);
}

function rotatedRect(cx, cy, width, height, angle) {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const halfW = width / 2;
  const halfH = height / 2;
  const corners = [
    [-halfW, -halfH],
    [halfW, -halfH],
    [halfW, halfH],
    [-halfW, halfH],
  ];
  return polygon(corners.map(([x, y]) => [cx + x * cosine - y * sine, cy + x * sine + y * cosine]));
}

function drawIcon(data, name, [r, g, b]) {
  const white = (shape) => fill(data, shape, 255, 255, 255);
  const punch = (shape) => fill(data, shape, r, g, b);

  if (name === 'star') {
    white(star(24, 24, 8.2, 3.5));
    return;
  }
  if (name === 'hotel') {
    white(disk(16.5, 19.5, 2.5));
    white(rect(15.2, 22.2, 33.2, 29.2));
    punch(rect(16.4, 23.4, 21.2, 28));
    return;
  }
  if (name === 'restaurant') {
    white(
      anyOf(
        rect(15.4, 15.5, 17.2, 23),
        rect(18.2, 15.5, 20, 23),
        rect(21, 15.5, 22.8, 23),
        rect(15.4, 21.2, 22.8, 23.4),
        rect(18.2, 22.2, 20, 32.4),
        polygon([
          [26.2, 15.6],
          [28.4, 15.6],
          [28.2, 24.5],
          [29.2, 25.4],
          [29.2, 32.4],
          [27.4, 32.4],
          [27.4, 25.4],
          [26.2, 24.2],
        ]),
      ),
    );
    return;
  }
  if (name === 'tram') {
    white(
      polygon([
        [24, 14.6],
        [20.6, 17.4],
        [27.4, 17.4],
      ]),
    );
    white(rect(15.4, 17.2, 32.6, 30.4));
    punch(rect(17.4, 19.2, 22.4, 23.4));
    punch(rect(25.6, 19.2, 30.6, 23.4));
    punch(disk(19.4, 27.4, 1.5));
    punch(disk(28.6, 27.4, 1.5));
    return;
  }
  if (name === 'photo-camera') {
    white(rect(18.2, 16.2, 24.4, 19.2));
    white(rect(14.6, 18.6, 33.4, 31.6));
    punch(disk(24, 25, 3.3));
    return;
  }
  if (name === 'lightbulb') {
    white(disk(24, 20.6, 6.2));
    white(rect(21.2, 26.2, 26.8, 28.4));
    white(rect(21.6, 29, 26.4, 31.6));
    punch(rect(22.6, 27.2, 25.4, 28.2));
    return;
  }
  if (name === 'place') {
    white(disk(24, 19.6, 5.6));
    white(
      polygon([
        [18.4, 22.2],
        [29.6, 22.2],
        [24, 33.4],
      ]),
    );
    punch(disk(24, 19.6, 2.2));
    return;
  }
  throw new Error(`No map pin glyph for ${name}`);
}

function drawPin(icon, color, variant) {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  const [r, g, b] = parseHex(color);
  const radius = variant === 'next' ? 15.4 : 14.2;
  if (variant === 'next') fill(data, ring(24, 24, 22.6, 17.6), r, g, b, 0.42);
  fill(data, disk(24, 24, radius + 1.7), 255, 255, 255);
  fill(data, disk(24, 24, radius), r, g, b);
  drawIcon(data, icon, [r, g, b]);

  if (variant === 'visited') {
    fill(data, disk(34.2, 34.2, 6.6), 255, 255, 255);
    fill(data, disk(34.2, 34.2, 5.2), VISITED[0], VISITED[1], VISITED[2]);
    fill(
      data,
      anyOf(rotatedRect(32.2, 34.6, 4.2, 1.7, 0.8), rotatedRect(35.2, 33.2, 6.4, 1.7, -0.85)),
      255,
      255,
      255,
    );
  }

  if (variant === 'skipped') {
    for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * 0.55);
    fill(data, rotatedRect(24, 24, 24, 2.2, Math.PI / 4), 255, 255, 255);
  }

  return data;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const name = Buffer.from(type);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}

function encodePng(pixels) {
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
  for (let y = 0; y < SIZE; y += 1) {
    const start = y * (SIZE * 4 + 1);
    raw[start] = 0;
    Buffer.from(pixels.buffer, pixels.byteOffset + y * SIZE * 4, SIZE * 4).copy(raw, start + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function preview(pixels) {
  const shades = ' .:-=+*#%@';
  const lines = [];
  for (let y = 0; y < SIZE; y += 2) {
    let line = '';
    for (let x = 0; x < SIZE; x += 1) {
      const i = (y * SIZE + x) * 4;
      const alpha = pixels[i + 3] / 255;
      const tone = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / (3 * 255);
      const ink = (1 - tone) * alpha;
      line += shades[Math.min(shades.length - 1, Math.round(ink * (shades.length - 1)))];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

mkdirSync(OUT_DIR, { recursive: true });
const previewOnly = process.argv.includes('--preview');

for (const [icon, color] of Object.entries(ICONS)) {
  for (const variant of VARIANTS) {
    const pixels = drawPin(icon, color, variant);
    if (previewOnly && (icon === 'star' || variant === 'planned')) {
      process.stdout.write(`\n${icon} ${variant}\n${preview(pixels)}\n`);
    }
    if (!previewOnly) {
      writeFileSync(join(OUT_DIR, `${icon}-${variant}.png`), encodePng(pixels));
    }
  }
}

if (!previewOnly) process.stdout.write(`Wrote map pins to ${OUT_DIR}\n`);
