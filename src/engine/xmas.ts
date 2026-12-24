// Festive colours and the Christmas tree layout used after a charged blast.
// All colour values are linear sRGB (the renderer works in linear space).
import { mulberry32 } from './fibonacci';

export type LinearRGB = readonly [number, number, number];

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function hex(hexColor: string): LinearRGB {
  const n = parseInt(hexColor.slice(1), 16);
  return [
    srgbToLinear(((n >> 16) & 255) / 255),
    srgbToLinear(((n >> 8) & 255) / 255),
    srgbToLinear((n & 255) / 255),
  ];
}

function mix(a: LinearRGB, b: LinearRGB, t: number): LinearRGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Christmas light colours, cycled around the garland and through chaos. */
export const XMAS_LIGHT_COLORS: ReadonlyArray<LinearRGB> = [
  hex('#FF3B30'), // red
  hex('#FFD166'), // gold
  hex('#2EE67A'), // emerald
  hex('#5CE1FF'), // ice
  hex('#FFF2CC'), // warm white
  hex('#FF9F1C'), // tangerine
];

export const TREE_GREEN_DARK: LinearRGB = hex('#0A4A2C');
export const TREE_GREEN_MID: LinearRGB = hex('#1B8A52');
export const TREE_TRUNK_BROWN: LinearRGB = hex('#8A552B');
export const TREE_STAR_GOLD: LinearRGB = hex('#FFE08A');
export const XMAS_HALO_GOLD: LinearRGB = hex('#FFC65C');
export const XMAS_NIGHT_BG = '#04101c';
export const XMAS_NIGHT_RGB: LinearRGB = hex(XMAS_NIGHT_BG);

/** Kind tags shared between the simulation targets and the renderer palette. */
export const TREE_BODY = 0;
export const TREE_LIGHT = 1;
export const TREE_TRUNK = 2;
export const TREE_STAR = 3;

export interface TreeTargets {
  /** World-space target positions (mm), 3 floats per ball. */
  pos: Float32Array;
  kind: Uint8Array;
  /** Body/trunk shade in [0,1]; light palette index; star variation. */
  tint: Float32Array;
  counts: { body: number; light: number; trunk: number; star: number };
}

const TAU = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** Target minimum centre-to-centre distance so the settled tree never fights PBD. */
export const TREE_MIN_SEP = 3.45;

// Tree envelope (mm). Everything stays inside the ±71 mm play-screen box,
// leaving room for the 1.5 mm ball radius.
const TIER_COUNT = 5;
const TIER_BOTTOM = -45;
const TIER_HEIGHT = 22;
const TIER_SPACING = 18.75;
const TIER_RADII = [40, 33.5, 27, 20.5, 14];
const TIER_WEIGHTS = [0.31, 0.25, 0.2, 0.14, 0.1];
const LIGHT_WEIGHTS = [0.3, 0.25, 0.21, 0.15, 0.09];
const TRUNK_BOTTOM = -64;
const TRUNK_HEIGHT = 21;
const STAR_CENTER_Y = 57.5;
const STAR_OUTER = 9.8;
const STAR_INNER = 4.2;
const STAR_LAYERS = [-4.2, 0, 4.2];

function tierForIndex(i: number, weights: number[]): number {
  let x = i;
  for (let k = 0; k < weights.length; k++) {
    x -= weights[k];
    if (x < 0) return k;
  }
  return weights.length - 1;
}

function tierBaseY(tier: number): number {
  return TIER_BOTTOM + tier * TIER_SPACING;
}

function tierRadius(tier: number, v: number): number {
  return TIER_RADII[tier] * (1 - 0.62 * v);
}

/** Vertices of an upright 5-point star (alternating outer and inner tips). */
function starPolygon(cx: number, cy: number, outer: number, inner: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function pointInPolygon(x: number, y: number, pts: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1];
    const xj = pts[j][0], yj = pts[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Local spatial hash used once at startup to keep tree balls separated. */
class PointGrid {
  private readonly cells = new Map<number, number[]>();
  private readonly xs: number[] = [];
  private readonly ys: number[] = [];
  private readonly zs: number[] = [];
  private readonly cell: number;
  private readonly cell2: number;

  constructor(cell: number) {
    this.cell = cell;
    this.cell2 = cell * cell;
  }

  private key(ix: number, iy: number, iz: number): number {
    return (ix + 1024) + (iy + 1024) * 2048 + (iz + 1024) * 4194304;
  }

  /** Return true and store the point when it clears `minSep` from every point so far. */
  tryAdd(x: number, y: number, z: number, minSep = TREE_MIN_SEP): boolean {
    const inv = 1 / this.cell;
    const ix = Math.floor(x * inv), iy = Math.floor(y * inv), iz = Math.floor(z * inv);
    const min2 = minSep * minSep;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const bucket = this.cells.get(this.key(ix + dx, iy + dy, iz + dz));
          if (!bucket) continue;
          for (const j of bucket) {
            const ex = this.xs[j] - x, ey = this.ys[j] - y, ez = this.zs[j] - z;
            if (ex * ex + ey * ey + ez * ez < min2) return false;
          }
        }
      }
    }
    const idx = this.xs.length;
    this.xs.push(x);
    this.ys.push(y);
    this.zs.push(z);
    const k = this.key(ix, iy, iz);
    const bucket = this.cells.get(k);
    if (bucket) bucket.push(idx);
    else this.cells.set(k, [idx]);
    return true;
  }
}

/**
 * Build the 1,000-ball Christmas tree layout: a tiered evergreen cone of
 * foliage, a brown trunk, a string of 105 colourful lights around the tiers
 * and a layered gold star on top. Points are rejection-sampled with a minimum
 * separation so the settled tree stays crisp instead of bunching.
 * Deterministic for a given ball count.
 */
const treeCache = new Map<number, TreeTargets>();

export function buildTreeTargets(count: number): TreeTargets {
  const cached = treeCache.get(count);
  if (cached) return cached;
  const pos = new Float32Array(count * 3);
  const kind = new Uint8Array(count);
  const tint = new Float32Array(count);
  const rnd = mulberry32(0x5a17c0de);
  const grid = new PointGrid(TREE_MIN_SEP);

  const starCount = Math.max(5, Math.round(count * 0.018));
  const trunkCount = Math.max(5, Math.round(count * 0.026));
  const lightCount = Math.max(6, Math.round(count * 0.105));
  const bodyCount = count - starCount - trunkCount - lightCount;

  let idx = 0;

  // ---- star: a layered gold 5-point star at the top (placed first so the
  // foliage never crowds it out)
  const starPts = starPolygon(0, STAR_CENTER_Y, STAR_OUTER, STAR_INNER);
  for (let s = 0; s < starCount; s++, idx++) {
    const layer = STAR_LAYERS[s % STAR_LAYERS.length];
    let placed = false;
    let bx = 0, by = STAR_CENTER_Y, bz = layer;
    for (let attempt = 0; attempt < 600; attempt++) {
      const x = (rnd() * 2 - 1) * STAR_OUTER;
      const y = STAR_CENTER_Y + (rnd() * 2 - 1) * STAR_OUTER;
      const z = layer + (rnd() - 0.5) * 0.7;
      if (!pointInPolygon(x, y, starPts)) continue;
      bx = x; by = y; bz = z;
      if (grid.tryAdd(x, y, z)) {
        placed = true;
        break;
      }
    }
    if (!placed) grid.tryAdd(bx, by, bz, 0);
    const i3 = idx * 3;
    pos[i3] = bx; pos[i3 + 1] = by; pos[i3 + 2] = bz;
    kind[idx] = TREE_STAR;
    tint[idx] = rnd();
  }

  // ---- trunk: short brown cone below the lowest tier
  for (let t = 0; t < trunkCount; t++, idx++) {
    let placed = false;
    let bx = 0, by = TRUNK_BOTTOM, bz = 0;
    for (let attempt = 0; attempt < 400; attempt++) {
      const v = rnd();
      const y = TRUNK_BOTTOM + v * TRUNK_HEIGHT;
      const rMax = 6.8 - 1.7 * v;
      const r = rMax * Math.sqrt(rnd()) * 0.96;
      const theta = rnd() * TAU;
      const x = r * Math.cos(theta);
      const z = r * Math.sin(theta);
      bx = x; by = y; bz = z;
      if (grid.tryAdd(x, y, z)) {
        placed = true;
        break;
      }
    }
    if (!placed) grid.tryAdd(bx, by, bz, 0);
    const i3 = idx * 3;
    pos[i3] = bx; pos[i3 + 1] = by; pos[i3 + 2] = bz;
    kind[idx] = TREE_TRUNK;
    tint[idx] = 0.25 + 0.6 * rnd();
  }

  // ---- foliage: filled tiered cones (green)
  for (let j = 0; j < bodyCount; j++, idx++) {
    const tier = tierForIndex(rnd(), TIER_WEIGHTS);
    let placed = false;
    let bx = 0, by = tierBaseY(tier), bz = 0;
    for (let attempt = 0; attempt < 300; attempt++) {
      const v = rnd();
      const y = tierBaseY(tier) + v * TIER_HEIGHT;
      const rMax = tierRadius(tier, v);
      const r = rMax * Math.sqrt(rnd()) * 0.96;
      const theta = rnd() * TAU;
      const x = r * Math.cos(theta);
      const z = r * Math.sin(theta);
      bx = x; by = y; bz = z;
      if (grid.tryAdd(x, y, z)) {
        placed = true;
        break;
      }
    }
    if (!placed) grid.tryAdd(bx, by, bz, 0);
    const i3 = idx * 3;
    pos[i3] = bx; pos[i3 + 1] = by; pos[i3 + 2] = bz;
    kind[idx] = TREE_BODY;
    // Bias the shade by height + random depth variation for a fuller look.
    tint[idx] = Math.min(1, 0.25 + 0.5 * rnd() + 0.25 * (1 - (by - TIER_BOTTOM) / 97));
  }

  // ---- Christmas lights: strings wrapped just outside each tier surface
  for (let l = 0; l < lightCount; l++, idx++) {
    const tier = tierForIndex(rnd(), LIGHT_WEIGHTS);
    let placed = false;
    let bx = 0, by = tierBaseY(tier), bz = 0;
    for (let attempt = 0; attempt < 200; attempt++) {
      const v = 0.18 + rnd() * 0.62;
      const y = tierBaseY(tier) + v * TIER_HEIGHT;
      const r = tierRadius(tier, v) + 2.8 + rnd() * 0.9;
      const theta = rnd() * TAU;
      const x = r * Math.cos(theta);
      const z = r * Math.sin(theta);
      bx = x; by = y; bz = z;
      if (grid.tryAdd(x, y, z)) {
        placed = true;
        break;
      }
    }
    if (!placed) grid.tryAdd(bx, by, bz, 0);
    const i3 = idx * 3;
    pos[i3] = bx; pos[i3 + 1] = by; pos[i3 + 2] = bz;
    kind[idx] = TREE_LIGHT;
    tint[idx] = l % XMAS_LIGHT_COLORS.length;
  }

  const result: TreeTargets = { pos, kind, tint, counts: { body: bodyCount, light: lightCount, trunk: trunkCount, star: starCount } };
  treeCache.set(count, result);
  return result;
}

/**
 * Linear-RGB colour + emissive energy for one ball of the Christmas tree.
 * Writes into `out[offset..offset+2]` and returns the energy hint in [0,1].
 * `phase` is the ball's deterministic phase in radians for twinkling.
 */
export function treePalette(
  kind: number,
  tint: number,
  phase: number,
  time: number,
  out: Float32Array,
  offset = 0,
): number {
  let r = 0, g = 0, b = 0, energy = 0;
  if (kind === TREE_LIGHT) {
    const col = XMAS_LIGHT_COLORS[Math.abs(Math.round(tint)) % XMAS_LIGHT_COLORS.length];
    const tw = 0.5 + 0.5 * Math.sin(time * (2.6 + 0.6 * (tint % 3)) + phase + tint * 1.7);
    const s = 0.55 + 1.1 * tw * tw;
    r = col[0] * s; g = col[1] * s; b = col[2] * s;
    energy = 0.62 + 0.55 * tw;
  } else if (kind === TREE_STAR) {
    const tw = 0.5 + 0.5 * Math.sin(time * 2.4 + phase * 2 + tint * 3.1);
    const s = 0.85 + 0.45 * tw;
    r = TREE_STAR_GOLD[0] * s; g = TREE_STAR_GOLD[1] * s; b = TREE_STAR_GOLD[2] * s;
    energy = 0.5 + 0.4 * tw;
  } else if (kind === TREE_TRUNK) {
    const m = mix(hexDarkTrunk(), TREE_TRUNK_BROWN, Math.min(1, Math.max(0, tint)));
    const s = 0.55 + 0.25 * tint;
    r = m[0] * s; g = m[1] * s; b = m[2] * s;
    energy = 0.06;
  } else {
    const m = mix(TREE_GREEN_DARK, TREE_GREEN_MID, Math.min(1, Math.max(0, tint)));
    const s = 0.82 + 0.42 * tint;
    r = m[0] * s; g = m[1] * s; b = m[2] * s;
    energy = 0.1 + 0.08 * tint;
  }
  out[offset] = r;
  out[offset + 1] = g;
  out[offset + 2] = b;
  return energy;
}

let trunkDark: LinearRGB | null = null;
function hexDarkTrunk(): LinearRGB {
  if (!trunkDark) trunkDark = hex('#4C2D15');
  return trunkDark;
}
