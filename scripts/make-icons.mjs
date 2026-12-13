// Генератор иконок расширения: public/icons/{16,32,48,128}.png
// Без сторонних зависимостей — PNG собирается вручную, сжатие через node:zlib.
//
// Формат: 8-bit RGBA (color type 6). Углы скруглённого квадрата прозрачные,
// поэтому иконка читается и на светлой, и на тёмной панели Chrome.
// Фон — градиент #1e3a8a → #3b82f6 по диагонали. Глиф белый: две вложенные
// рамки (макет интерфейса) и точка-акцент; для 16 px глиф упрощён (одна рамка
// и точка), иначе он смазывается.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const SIZES = [16, 32, 48, 128];
const OUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");

const BG_FROM = [0x1e, 0x3a, 0x8a]; // #1e3a8a
const BG_TO = [0x3b, 0x82, 0xf6]; // #3b82f6
const GLYPH = [0xff, 0xff, 0xff];

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([length, body, crc]);
}

function png(size, pixelAt) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  let offset = 0;
  for (let y = 0; y < size; y++) {
    raw[offset++] = 0; // фильтр None
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixelAt(x, y);
      raw[offset++] = r;
      raw[offset++] = g;
      raw[offset++] = b;
      raw[offset++] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t);
}

// Внутри ли пиксель (px, py — центр пикселя) скруглённого квадрата.
function insideRounded(px, py, left, top, width, height, radius) {
  if (px < left || px > left + width || py < top || py > top + height) return false;
  const cx = Math.min(Math.max(px, left + radius), left + width - radius);
  const cy = Math.min(Math.max(py, top + radius), top + height - radius);
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= radius * radius;
}

// Пиксель внутри полосы рамки толщиной `t` по периметру прямоугольника.
function onFrame(px, py, left, top, width, height, t) {
  const right = left + width;
  const bottom = top + height;
  if (px < left || px > right || py < top || py > bottom) return false;
  const innerLeft = left + t;
  const innerTop = top + t;
  const innerRight = right - t;
  const innerBottom = bottom - t;
  const inner =
    px > innerLeft && px < innerRight && py > innerTop && py < innerBottom;
  return !inner;
}

function inDisc(px, py, cx, cy, r) {
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= r * r;
}

function makeIcon(size) {
  const margin = size >= 48 ? Math.max(1, Math.round(size * 0.03)) : 0;
  const boxLeft = margin;
  const boxTop = margin;
  const boxSize = size - margin * 2;
  const radius = Math.max(2, Math.round(boxSize * 0.22));

  // Геометрия глифа в координатах иконки (доли от размера).
  const stroke = Math.max(1, Math.round(size / 16));
  const outerIn = Math.round(size * 0.26);
  const outerOut = Math.round(size * 0.74);
  const innerIn = outerIn + stroke * 2;
  const innerOut = outerOut - stroke * 2;
  const simple = size <= 16;

  // Акцентная точка — в правом нижнем углу внутренней области. Отступ от штриха
  // внутренней рамки гарантирует просвет минимум 1 px на любом размере.
  // На 16 px рамка толщиной 1 px занимает почти всё внутреннее поле: точка
  // заменяется квадратом 3x3 в центре — круг такого размера неотличим от штриха.
  const inset = stroke + 2;
  const dotCx = innerOut - inset;
  const dotCy = innerOut - inset;
  const dotR = Math.max(1, Math.round(size * 0.06));
  const blockHalf = (Math.round(size * 0.09) + 1) / 2;

  return (x, y) => {
    const px = x + 0.5;
    const py = y + 0.5;

    if (!insideRounded(px, py, boxLeft, boxTop, boxSize, boxSize, radius)) {
      return [0, 0, 0, 0];
    }

    // Белый глиф.
    const outerFrame = onFrame(px, py, outerIn, outerIn, outerOut - outerIn, outerOut - outerIn, stroke);
    const innerFrame =
      !simple && innerOut - innerIn >= stroke * 2
        ? onFrame(px, py, innerIn, innerIn, innerOut - innerIn, innerOut - innerIn, stroke)
        : false;

    const accent = simple
      ? Math.abs(px - size / 2) < blockHalf && Math.abs(py - size / 2) < blockHalf
      : inDisc(px, py, dotCx, dotCy, dotR);

    if (outerFrame || innerFrame || accent) {
      return [GLYPH[0], GLYPH[1], GLYPH[2], 255];
    }

    // Градиент по диагонали.
    const t = size === 1 ? 0 : (x + y) / (2 * (size - 1));
    return [
      lerp(BG_FROM[0], BG_TO[0], t),
      lerp(BG_FROM[1], BG_TO[1], t),
      lerp(BG_FROM[2], BG_TO[2], t),
      255,
    ];
  };
}

mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const file = resolve(OUT_DIR, `${size}.png`);
  writeFileSync(file, png(size, makeIcon(size)));
  console.log(`wrote ${file}`);
}
