// Golden-angle Fibonacci lattice on the unit sphere (deterministic, N points).
import { N } from './constants';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // 2π / φ

export function fibonacciSphere(count = N): Float32Array {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const z = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    const theta = GOLDEN_ANGLE * i;
    out[i * 3] = r * Math.cos(theta);
    out[i * 3 + 1] = z;
    out[i * 3 + 2] = r * Math.sin(theta);
  }
  return out;
}

/** Deterministic low-discrepancy ξ ∈ [0,1) per ball (golden ratio sequence). */
export function lowDiscrepancy(count = N): Float32Array {
  const out = new Float32Array(count);
  const g = 0.6180339887498949;
  let x = 0.5;
  for (let i = 0; i < count; i++) {
    out[i] = x;
    x = (x + g) % 1;
  }
  return out;
}

/** Seeded PRNG (mulberry32) for reproducible spin axes/phases. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
