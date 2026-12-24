// Pure, render-free layout for the pine-tree scenery built around the
// Christmas tree balls: drooping needle-sprig branches inside the existing
// tier cone, dense inner foliage and a crown tuft. No three.js or DOM here so
// the layout can be unit-tested and is deterministic for a fixed seed.
import { mulberry32 } from './fibonacci';
import { buildTreeTargets, TREE_LIGHT, TREE_TRUNK, TREE_STAR } from './xmas';
import { N } from './constants';

const TAU = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Shade rows (0 darkest .. 5 brightest) in the needle-sprig atlas. */
export const SPRIG_LEVELS = 6;
/** Atlas columns: 3 sprig variants plus one frosted variant. */
export const SPRIG_COLS = 4;

export interface TreeTier {
  baseY: number;
  height: number;
  radius: number;
}

/**
 * Same tier stack as the 1,000-ball tree in xmas.ts (base, height, radius),
 * exported as plain data so the needle scenery follows the balls' silhouette.
 */
export const TREE_TIERS: ReadonlyArray<TreeTier> = [
  { baseY: -45, height: 22, radius: 40 },
  { baseY: -26.25, height: 22, radius: 33.5 },
  { baseY: -7.5, height: 22, radius: 27 },
  { baseY: 11.25, height: 22, radius: 20.5 },
  { baseY: 30, height: 22, radius: 14 },
];

export const TREE_NEEDLE_BOTTOM = -52;
export const TREE_NEEDLE_TOP = 54;
export const TREE_STAR_Y = 57.5;

/** Outer cone radius of the tiered tree silhouette at world height `y` (mm). */
export function treeRadiusAt(y: number): number {
  let r = 0;
  for (const tier of TREE_TIERS) {
    if (y < tier.baseY || y > tier.baseY + tier.height) continue;
    const v = (y - tier.baseY) / tier.height;
    r = Math.max(r, tier.radius * (1 - 0.62 * v));
  }
  return r;
}

export interface TreeSprig {
  /** Branch attachment point in world mm. */
  x: number;
  y: number;
  z: number;
  /** Unit direction the sprig points in world space. */
  dx: number;
  dy: number;
  dz: number;
  /** Screen-space rotation (radians) of the sprig quad. */
  ang: number;
  /** Quad width in mm (height is 0.7x this). */
  size: number;
  /** Atlas shade level 0..5. */
  level: number;
  /** Atlas column 0..2 (variant) or 3 (frosted). */
  col: number;
  /** Warm spill from nearby fairy-light balls, 0..1. */
  warm: number;
  /** Growth order, 0 (first) .. 1 (last). */
  delay: number;
  /** Twinkle phase. */
  phase: number;
}

/** Growth factor of a sprig at a given tree blend; eases out from its branch. */
export function sprigGrowth(treeBlend: number, delay: number): number {
  const b = Math.min(1, Math.max(0, treeBlend));
  const start = delay * 0.42;
  const g = Math.min(1, Math.max(0, (b - start) / (1 - start)));
  return 1 - (1 - g) * (1 - g) * (1 - g);
}

/** Build the deterministic needle-sprig layout around the ball tree. */
export function buildTreeSprigs(seed = 0x7ee5c0de): TreeSprig[] {
  const rnd = mulberry32(seed);
  const out: TreeSprig[] = [];
  const target = buildTreeTargets(N);

  // Positions of the fairy-light balls (warm spill sources).
  const lights: number[] = [];
  for (let i = 0; i < N; i++) {
    if (target.kind[i] === TREE_LIGHT) lights.push(i);
  }

  const add = (
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    size: number,
    depth: number,
    col: number,
  ): void => {
    let l = Math.hypot(dx, dy, dz);
    if (l < 1e-6) { dx = 0; dy = 1; dz = 0; l = 1; }
    dx /= l; dy /= l; dz /= l;
    const flat = Math.hypot(dx, dy);
    const radial = Math.max(0.6, Math.hypot(x, z));
    // Key light upper-left front, darker inside the tree, brighter facing us.
    const lit =
      0.22 + depth * 0.30 + (z / radial) * 0.22 - (x / radial) * 0.15 +
      dy * 0.08 + (rnd() - 0.5) * 0.08;
    const level = Math.max(0, Math.min(SPRIG_LEVELS - 1, Math.round(lit * 1.14 * (SPRIG_LEVELS - 1))));
    // Warm spill from the nearest fairy lights (inverse-square-ish falloff).
    let warm = 0;
    for (const li of lights) {
      const l3 = li * 3;
      const ox = target.pos[l3] - x;
      const oy = target.pos[l3 + 1] - y;
      const oz = target.pos[l3 + 2] - z;
      const d2 = ox * ox + oy * oy + oz * oz;
      if (d2 < 260) {
        const w = Math.exp(-d2 / 34);
        if (w > warm) warm = w;
      }
    }
    warm = Math.min(1, warm * 1.15);
    const delay = Math.min(1, Math.max(0, (y - TREE_NEEDLE_BOTTOM) / (TREE_NEEDLE_TOP - TREE_NEEDLE_BOTTOM))) * 0.42 + rnd() * 0.08;
    out.push({
      x, y, z,
      dx, dy, dz,
      ang: Math.atan2(dy, dx),
      size: size * (0.58 + 0.42 * flat),
      level,
      col,
      warm,
      delay,
      phase: rnd() * TAU * 2,
    });
  };

  // ---- drooping branches per tier
  const branchCounts = [24, 21, 17, 13, 9];
  let branchIdx = 0;
  for (let tier = 0; tier < TREE_TIERS.length; tier++) {
    const spec = TREE_TIERS[tier];
    const tierScale = 0.70 + 0.30 * (1 - tier / (TREE_TIERS.length - 1));
    for (let b = 0; b < branchCounts[tier]; b++, branchIdx++) {
      const u = (b + rnd()) / branchCounts[tier];
      const angle = branchIdx * GOLDEN_ANGLE + tier * 0.9 + (rnd() - 0.5) * 0.5;
      const y0 = spec.baseY + 0.9 + u * spec.height * 0.26 + (rnd() - 0.5) * 1.2;
      // Keep the branch peak inside the tier's cone, with a few tips poking out.
      const envAtPeak = treeRadiusAt(Math.min(y0 + 3.2, spec.baseY + spec.height - 0.5));
      const len = Math.max(4, Math.min(spec.radius * 0.98, envAtPeak * (0.86 + 0.14 * rnd())));
      const ox = Math.cos(angle), oz = Math.sin(angle);
      const droop = (t: number): number => y0 + len * (0.30 * t - 0.24 * t * t * t);
      const count = Math.round(7 + len * 0.27);
      for (let k = 0; k < count; k++) {
        const t = 0.10 + 0.88 * ((k + rnd()) / count);
        const side = k % 3 === 0 ? 0 : k % 3 === 1 ? 1 : -1;
        const spread = side * len * 0.20 * (1 - 0.65 * t) * (0.7 + 0.5 * rnd());
        const r = len * t;
        const x = ox * r - oz * spread;
        const z = oz * r + ox * spread;
        const y = droop(t) + (rnd() - 0.5) * 1.2;
        const dTan = side * 0.72 + (rnd() - 0.5) * 0.25;
        const dY = (0.30 - 0.72 * t * t) + (rnd() - 0.5) * 0.12;
        const dx = ox - oz * dTan;
        const dz = oz + ox * dTan;
        const size = (6.7 + 2.5 * rnd()) * tierScale * (0.82 + 0.30 * t);
        const frost = t > 0.66 && rnd() < 0.30;
        const col = frost ? 3 : (branchIdx + k) % 3;
        add(x, y, z, dx, dY, dz, size, t, col);
      }
    }
  }

  // ---- dense inner foliage so the trunk and ball gaps never read as empty
  for (let i = 0; i < 450; i++) {
    const y = TREE_NEEDLE_BOTTOM + 2 + rnd() * (TREE_NEEDLE_TOP - TREE_NEEDLE_BOTTOM - 5);
    const env = treeRadiusAt(y);
    if (env < 2.0) continue;
    const a = rnd() * TAU;
    const r = env * Math.sqrt(rnd()) * 0.86;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const dx = Math.cos(a) * 0.92 + (rnd() - 0.5) * 0.30;
    const dz = Math.sin(a) * 0.92 + (rnd() - 0.5) * 0.30;
    const dy = 0.18 + (rnd() - 0.5) * 0.30;
    const size = 5.8 + 2.4 * rnd();
    add(x, y, z, dx, dy, dz, size, 0.15, i % 3);
  }

  // ---- crown tuft pointing up at the apex
  for (let i = 0; i < 24; i++) {
    const a = i * GOLDEN_ANGLE;
    const h = i / 24;
    const r = h * 2.6;
    add(
      Math.cos(a) * r,
      48.4 + h * 3.4,
      Math.sin(a) * r,
      Math.cos(a) * 0.45 + (rnd() - 0.5) * 0.1,
      1.0,
      Math.sin(a) * 0.45 + (rnd() - 0.5) * 0.1,
      5.9 + 1.4 * rnd(),
      0.9,
      i % 3,
    );
  }

  return out;
}

/** Small summary used by tests and diagnostics. */
export function sprigStats(sprigs: TreeSprig[]): {
  count: number;
  frosted: number;
  warm: number;
  minX: number; maxX: number; minY: number; maxY: number; maxR: number;
} {
  let frosted = 0, warm = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, maxR = 0;
  for (const s of sprigs) {
    if (s.col === 3) frosted++;
    if (s.warm > 0.25) warm++;
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
    maxR = Math.max(maxR, Math.hypot(s.x, s.z));
  }
  return { count: sprigs.length, frosted, warm, minX, maxX, minY, maxY, maxR };
}

export const TREE_SCENERY_KINDS = { TREE_LIGHT, TREE_TRUNK, TREE_STAR } as const;
