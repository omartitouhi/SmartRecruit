/**
 * QR code of a short text (FE-AUTH-07): byte mode, error correction L, versions 1 to 9 (230 bytes), fixed mask 0.
 * Written here because no QR library is installed, and an otpauth address must not be sent to an outside service.
 * ponytail: the eight masks are not compared; do it if a scanner has trouble.
 */

/** Error correction codewords per block, and blocks, by version (index 0 unused). */
const ECC = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30];
const BLOCKS = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2];
const ALIGNMENT = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];

function totalCodewords(version: number) {
  let modules = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const n = Math.floor(version / 7) + 2;
    modules -= (25 * n - 10) * n - 55;
    if (version >= 7) modules -= 36;
  }
  return Math.floor(modules / 8);
}

/** Product in GF(256) with the QR polynomial 0x11d. */
function multiply(a: number, b: number) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((b >>> i) & 1) * a;
  }
  return z;
}

function errorCorrection(data: number[], degree: number) {
  const divisor = new Array<number>(degree).fill(0);
  divisor[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      divisor[j] = multiply(divisor[j], root);
      if (j + 1 < degree) divisor[j] ^= divisor[j + 1];
    }
    root = multiply(root, 2);
  }
  const remainder = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder.shift()!;
    remainder.push(0);
    divisor.forEach((d, i) => (remainder[i] ^= multiply(d, factor)));
  }
  return remainder;
}

/** Rows of modules, true = dark; null when the text is too long. */
export function qrMatrix(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)];
  const version = ECC.findIndex((ecc, v) => v > 0 && bytes.length + 2 <= totalCodewords(v) - ecc * BLOCKS[v]);
  if (version < 0) return null;

  // Mode (4 bits) + length (8 bits) + data + terminator (4 bits): everything is shifted by half a byte.
  const capacity = totalCodewords(version) - ECC[version] * BLOCKS[version];
  const stream = [bytes.length, ...bytes];
  const data = [0x40 | (stream[0] >> 4)];
  stream.forEach((byte, i) => data.push(((byte & 15) << 4) | ((stream[i + 1] ?? 0) >> 4)));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  // Up to version 9 with level L, every block has the same length.
  const blockLength = capacity / BLOCKS[version];
  const blocks = Array.from({ length: BLOCKS[version] }, (_, i) => data.slice(i * blockLength, (i + 1) * blockLength));
  const corrections = blocks.map((block) => errorCorrection(block, ECC[version]));
  const codewords: number[] = [];
  for (let i = 0; i < blockLength; i++) blocks.forEach((b) => codewords.push(b[i]));
  for (let i = 0; i < ECC[version]; i++) corrections.forEach((c) => codewords.push(c[i]));

  return draw(version, codewords);
}

function draw(version: number, codewords: number[]) {
  const size = 17 + 4 * version;
  /** undefined = free for the data. */
  const grid: (boolean | undefined)[][] = Array.from({ length: size }, () => new Array<boolean | undefined>(size).fill(undefined));
  const set = (x: number, y: number, dark: boolean) => {
    if (x >= 0 && y >= 0 && x < size && y < size) grid[y][x] = dark;
  };
  const square = (cx: number, cy: number, radius: number, dark: (distance: number) => boolean) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) set(cx + dx, cy + dy, dark(Math.max(Math.abs(dx), Math.abs(dy))));
    }
  };

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) square(x, y, 4, (d) => d !== 2 && d !== 4);
  const centers = ALIGNMENT[version];
  const last = centers.length - 1;
  centers.forEach((x, i) =>
    centers.forEach((y, j) => {
      const onFinder = (i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0);
      if (!onFinder) square(x, y, 2, (d) => d !== 1);
    }),
  );

  // Format: level L (01), mask 0 (000), with its BCH code.
  let remainder = 0b01000;
  for (let i = 0; i < 10; i++) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  const format = ((0b01000 << 10) | remainder) ^ 0x5412;
  const bit = (value: number, i: number) => ((value >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(format, i));
  set(8, 7, bit(format, 6));
  set(8, 8, bit(format, 7));
  set(7, 8, bit(format, 8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(format, i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(format, i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(format, i));
  set(8, size - 8, true);

  if (version >= 7) {
    let rest = version;
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    const info = (version << 12) | rest;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, bit(info, i));
      set(b, a, bit(info, i));
    }
  }

  // Data, in columns of two from the bottom right corner, going up then down; mask 0 flips one module in two.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = upward ? size - 1 - step : step;
        if (grid[y][x] !== undefined) continue;
        const value = i < codewords.length * 8 && bit(codewords[i >>> 3], 7 - (i & 7));
        grid[y][x] = value !== ((x + y) % 2 === 0);
        i++;
      }
    }
  }
  return grid as boolean[][];
}
