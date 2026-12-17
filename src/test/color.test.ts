import { describe, it, expect } from 'vitest';
import { buildColorLut, sampleLut, PALETTE_STOPS } from '../engine/color';

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('OKLab colour LUT', () => {
  const lut = buildColorLut();

  it('starts at cobalt blue #1F5BFF in linear RGB', () => {
    // #1F5BFF -> sRGB (31, 91, 255)/255 -> linear ≈ (0.0137, 0.1046, 1.0)
    expect(lut.idle[0]).toBeCloseTo(0.0137, 3);
    expect(lut.idle[1]).toBeCloseTo(0.1046, 2);
    expect(lut.idle[2]).toBeCloseTo(1.0, 2);
  });

  it('ends at warm white #FFF6E0 and stays in gamut', () => {
    const out = new Float32Array(3);
    sampleLut(lut.table, 1, out);
    expect(out[0]).toBeGreaterThan(0.9);
    expect(out[1]).toBeGreaterThan(0.9);
    expect(out[2]).toBeGreaterThan(0.7);
    for (let i = 0; i < 256; i++) {
      for (let c = 0; c < 3; c++) {
        const v = lut.table[i * 3 + c];
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('moves from blue through cyan to gold as excitation rises', () => {
    const sample = (e: number) => {
      const o = new Float32Array(3);
      sampleLut(lut.table, e, o);
      return [o[0], o[1], o[2]] as const;
    };
    const blue = sample(0);
    const cyan = sample(0.4);
    const aqua = sample(0.58);
    const gold = sample(0.75);
    // Blue → azure → cyan → aqua: green rises while blue stays strong;
    // gold then has high red and much less blue.
    expect(blue[2]).toBeGreaterThan(0.8);
    expect(cyan[1]).toBeGreaterThan(blue[1]);
    expect(aqua[1]).toBeGreaterThan(cyan[1]);
    expect(gold[0]).toBeGreaterThan(0.8);
    expect(gold[0]).toBeGreaterThan(cyan[0]);
    expect(gold[2]).toBeLessThan(aqua[2]);
    expect(luminance(...cyan)).toBeGreaterThan(luminance(...blue));
    expect(luminance(...gold)).toBeGreaterThan(luminance(...cyan));
  });

  it('interpolates smoothly between adjacent LUT entries', () => {
    const a = new Float32Array(3);
    const b = new Float32Array(3);
    sampleLut(lut.table, 0.5004, a);
    sampleLut(lut.table, 0.5006, b);
    for (let c = 0; c < 3; c++) expect(Math.abs(a[c] - b[c])).toBeLessThan(0.03);
  });

  it('is deterministic and has the documented stop order', () => {
    const lut2 = buildColorLut();
    expect(Array.from(lut2.table)).toEqual(Array.from(lut.table));
    const stops = PALETTE_STOPS.map(([e]) => e);
    expect(stops).toEqual([...stops].sort((a, b) => a - b));
    expect(PALETTE_STOPS[0][1]).toBe('#1F5BFF');
    expect(PALETTE_STOPS[PALETTE_STOPS.length - 1][1]).toBe('#FFF6E0');
  });
});
