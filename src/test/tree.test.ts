import { describe, it, expect } from 'vitest';
import {
  buildTreeSprigs, sprigGrowth, sprigStats, treeRadiusAt, TREE_TIERS, SPRIG_LEVELS, SPRIG_COLS,
} from '../engine/treeLayout';
import { Sim } from '../engine/sim';
import { N } from '../engine/constants';

describe('Christmas tree needle scenery layout', () => {
  it('sits inside the existing tier silhouette', () => {
    // Tier stack mirrors the ball tree: bottom radius 40, top tier base 14.
    expect(TREE_TIERS[0].baseY).toBe(-45);
    expect(TREE_TIERS[TREE_TIERS.length - 1].baseY).toBe(30);
    expect(treeRadiusAt(-45)).toBeCloseTo(40, 5);
    expect(treeRadiusAt(52)).toBeCloseTo(14 * 0.38, 5);
    expect(treeRadiusAt(-30)).toBeGreaterThan(22);
    expect(treeRadiusAt(80)).toBe(0);

    const sprigs = buildTreeSprigs();
    expect(sprigs.length).toBeGreaterThan(1200);
    const stats = sprigStats(sprigs);
    // Attachment points stay within the cones; sprig quads extend a few mm past.
    expect(stats.minY).toBeGreaterThan(-47);
    expect(stats.maxY).toBeLessThan(54);
    expect(stats.maxR).toBeLessThan(36);
    expect(Math.abs(stats.minX)).toBeLessThan(36);
    expect(Math.abs(stats.maxX)).toBeLessThan(36);
  });

  it('is deterministic, varied and carries warm spill from nearby lights', () => {
    const a = buildTreeSprigs();
    const b = buildTreeSprigs();
    expect(a.length).toBe(b.length);
    expect(a[0]).toEqual(b[0]);
    expect(a[a.length - 1]).toEqual(b[b.length - 1]);
    const other = buildTreeSprigs(0x1234abcd);
    expect(other.length).toBeGreaterThan(1200);
    expect(other[0]).not.toEqual(a[0]);

    const stats = sprigStats(a);
    expect(stats.frosted).toBeGreaterThan(40);
    // Lights exist around the tree, so many sprigs receive warm spill.
    expect(stats.warm).toBeGreaterThan(60);
    let maxWarm = 0, maxSize = 0, minSize = Infinity;
    for (const s of a) {
      expect(s.level).toBeGreaterThanOrEqual(0);
      expect(s.level).toBeLessThan(SPRIG_LEVELS);
      expect(s.col).toBeGreaterThanOrEqual(0);
      expect(s.col).toBeLessThan(SPRIG_COLS);
      expect(s.warm).toBeGreaterThanOrEqual(0);
      expect(s.warm).toBeLessThanOrEqual(1);
      expect(s.delay).toBeGreaterThanOrEqual(0);
      expect(s.delay).toBeLessThanOrEqual(1);
      expect(Number.isFinite(s.ang)).toBe(true);
      expect(Math.hypot(s.dx, s.dy, s.dz)).toBeCloseTo(1, 5);
      maxWarm = Math.max(maxWarm, s.warm);
      maxSize = Math.max(maxSize, s.size);
      minSize = Math.min(minSize, s.size);
    }
    expect(maxWarm).toBeGreaterThan(0.5);
    expect(maxSize).toBeGreaterThan(5);
    expect(minSize).toBeGreaterThan(2.5);
    // All shade levels are represented so the tree has depth.
    const levels = new Set(a.map((s) => s.level));
    expect(levels.size).toBe(SPRIG_LEVELS);
  });

  it('grows in and out with treeBlend, ordered by delay', () => {
    expect(sprigGrowth(0, 0)).toBe(0);
    expect(sprigGrowth(0, 0.5)).toBe(0);
    expect(sprigGrowth(1, 0)).toBe(1);
    expect(sprigGrowth(1, 1)).toBe(1);
    expect(sprigGrowth(-1, 0)).toBe(0);
    expect(sprigGrowth(2, 0)).toBe(1);
    // A late sprig is still hidden while an early one has started.
    expect(sprigGrowth(0.2, 0.9)).toBe(0);
    expect(sprigGrowth(0.2, 0.0)).toBeGreaterThan(0);
    // Monotonic in treeBlend.
    let prev = -1;
    for (let k = 0; k <= 20; k++) {
      const g = sprigGrowth(k / 20, 0.3);
      expect(g).toBeGreaterThanOrEqual(prev);
      prev = g;
    }
    // Shrinks back to zero as the tree dissolves into chaos.
    expect(sprigGrowth(0.03, 0.2)).toBe(0);
  });

  it('previewTree() lands every ball on the tree layout and keeps only horns', () => {
    const sim = new Sim();
    sim.previewTree();
    expect(sim.mode).toBe('TREE');
    expect(sim.christmas).toBe(true);
    expect(sim.treeBlend).toBe(1);
    expect(sim.energy).toBe(0);
    let maxErr = 0;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const e = Math.hypot(
        sim.worldPos[i3] - sim.treePos[i3],
        sim.worldPos[i3 + 1] - sim.treePos[i3 + 1],
        sim.worldPos[i3 + 2] - sim.treePos[i3 + 2],
      );
      if (e > maxErr) maxErr = e;
    }
    expect(maxErr).toBeLessThan(0.01);
    // A fist after Christmas must not charge or change the mode.
    sim.onGesture('FIST');
    for (let k = 0; k < 60; k++) sim.advance(1 / 60);
    expect(sim.mode).toBe('TREE');
    expect(sim.energy).toBe(0);
    expect(sim.treeBlend).toBeCloseTo(1, 3);
    // Devil horns still scatter the tree.
    sim.onGesture('DEVIL');
    for (let k = 0; k < 40; k++) sim.advance(1 / 60);
    expect(sim.mode).toBe('CHAOS');
    expect(sim.treeBlend).toBeLessThan(0.3);
  });
});
