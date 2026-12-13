import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

const SIZES = [16, 32, 48, 128] as const;

type ParsedPng = {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  /** Уникальные непрозрачные RGB-цвета. */
  colors: Set<string>;
  hasNearWhite: boolean;
  hasTransparent: boolean;
};

// PNG пишется scripts/make-icons.mjs без libpng: читаем IHDR/IDAT вручную.
function parsePng(path: string): ParsedPng {
  const buf = readFileSync(path);
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  expect([...buf.subarray(0, 8)]).toEqual(signature);

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat: Buffer[] = [];

  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("latin1", offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8]!;
      colorType = data[9]!;
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }

  expect(width).toBeGreaterThan(0);
  expect(height).toBeGreaterThan(0);
  expect(bitDepth).toBe(8);
  expect(colorType === 2 || colorType === 6).toBe(true);

  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  expect(raw.length).toBe(height * (1 + width * channels));

  const colors = new Set<string>();
  let hasNearWhite = false;
  let hasTransparent = false;

  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * channels);
    expect(raw[rowStart]).toBe(0); // единственный поддерживаемый фильтр — None
    for (let x = 0; x < width; x++) {
      const i = rowStart + 1 + x * channels;
      const r = raw[i]!;
      const g = raw[i + 1]!;
      const b = raw[i + 2]!;
      if (channels === 4) {
        const a = raw[i + 3]!;
        if (a === 0) {
          hasTransparent = true;
          continue;
        }
      }
      colors.add(`${r},${g},${b}`);
      if (r > 200 && g > 200 && b > 200) hasNearWhite = true;
    }
  }

  return { width, height, bitDepth, colorType, colors, hasNearWhite, hasTransparent };
}

for (const size of SIZES) {
  test(`icons: ${size}.png — размер из IHDR совпадает с именем файла`, () => {
    const png = parsePng(`public/icons/${size}.png`);
    expect(png.width).toBe(size);
    expect(png.height).toBe(size);
  });

  test(`icons: ${size}.png — не однотонная, есть белый глиф`, () => {
    const png = parsePng(`public/icons/${size}.png`);
    expect(png.colors.size).toBeGreaterThan(2);
    expect(png.hasNearWhite).toBe(true);
  });
}
