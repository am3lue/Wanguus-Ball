import { describe, it, expect } from 'vitest';
import { fibonacciSphere } from '../engine/fibonacci';
import { N, R0, CHARGE_CONTRACTION, BALL_RADIUS, CSS_PX_PER_MM } from '../engine/constants';

function minNeighbourDistance(points: Float32Array): { min: number; mean: number } {
  let min = Infinity;
  let sum = 0;
  for (let i = 0; i < N; i++) {
    let nearest = Infinity;
    for (let j = 0; j < N; j++) {
      if (i === j) continue;
      const dx = points[i * 3] - points[j * 3];
      const dy = points[i * 3 + 1] - points[j * 3 + 1];
      const dz = points[i * 3 + 2] - points[j * 3 + 2];
      const d = Math.hypot(dx, dy, dz);
      if (d < nearest) nearest = d;
    }
    if (nearest < min) min = nearest;
    sum += nearest;
  }
  return { min, mean: sum / N };
}

describe('Fibonacci shell geometry', () => {
  const unit = fibonacciSphere(N);
  const stats = minNeighbourDistance(unit);

  it('places exactly 1000 unique points on the unit sphere', () => {
    expect(unit.length).toBe(N * 3);
    for (let i = 0; i < N; i++) {
      const len = Math.hypot(unit[i * 3], unit[i * 3 + 1], unit[i * 3 + 2]);
      expect(len).toBeCloseTo(1, 5);
    }
    expect(stats.min).toBeGreaterThan(0.09);
  });

  it('matches the planned minimum spacing at rest', () => {
    expect(stats.min).toBeCloseTo(0.09777, 3);
    expect(stats.mean).toBeCloseTo(0.10662, 3);
    const minCentre = stats.min * R0;
    expect(minCentre).toBeGreaterThanOrEqual(5.27);
    expect(minCentre - 2 * BALL_RADIUS).toBeGreaterThanOrEqual(2.27);
  });

  it('keeps at least 1.6 mm clear gap at full charge contraction', () => {
    const rContracted = R0 * (1 - CHARGE_CONTRACTION);
    expect(rContracted).toBeCloseTo(47.52, 5);
    const minGap = stats.min * rContracted - 2 * BALL_RADIUS;
    expect(minGap).toBeGreaterThanOrEqual(1.64);
  });

  it('maps millimetres through the CSS pixel scale without exceeding the cap', () => {
    expect(CSS_PX_PER_MM).toBeCloseTo(3.779527559, 6);
    const maxBallRadiusPx = BALL_RADIUS * CSS_PX_PER_MM;
    expect(maxBallRadiusPx).toBeCloseTo(5.669, 3);
    // Play scale on a 390 px wide phone
    const pxPerMm = Math.min(CSS_PX_PER_MM, (0.72 * 390) / 108);
    expect(pxPerMm).toBeCloseTo(2.6, 5);
    expect(108 * pxPerMm).toBeCloseTo(280.8, 1);
    // Desktop is capped at CSS-mm
    expect(Math.min(CSS_PX_PER_MM, (0.72 * 900) / 108)).toBe(CSS_PX_PER_MM);
  });
});
