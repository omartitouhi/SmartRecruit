import { describe, expect, it } from 'vitest';
import { qrMatrix } from './qr';

describe('qrMatrix (FE-AUTH-07)', () => {
  it('picks the smallest version and refuses what does not fit', () => {
    expect(qrMatrix('a'.repeat(17))).toHaveLength(21);
    expect(qrMatrix('a'.repeat(18))).toHaveLength(25);
    expect(qrMatrix('a'.repeat(230))).toHaveLength(53);
    expect(qrMatrix('a'.repeat(231))).toBeNull();
  });

  it('writes the format of level L and mask 0 on both copies', () => {
    const m = qrMatrix('otpauth://totp/x')!;
    const size = m.length;
    // Published sequence for L/0, most significant bit first.
    const expected = '111011111000100';
    const row = [0, 1, 2, 3, 4, 5, 7, 8].map((x) => m[8][x]).concat([7, 5, 4, 3, 2, 1, 0].map((y) => m[y][8]));
    expect(row.map(Number).join('')).toBe(expected);
    const second = [1, 2, 3, 4, 5, 6, 7].map((i) => m[size - i][8]).concat([8, 7, 6, 5, 4, 3, 2, 1].map((i) => m[8][size - i]));
    expect(second.map(Number).join('')).toBe(expected);
  });
});
