// OKLab perceptual colour ramp → 256-entry linear-sRGB lookup table.

type RGB = [number, number, number];
type Lab = [number, number, number];

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function hexToLinear(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
}

function linearToOklab([r, g, b]: RGB): Lab {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

function oklabToLinear([L, a, b]: Lab): RGB {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Palette stops (excitation, sRGB hex). Idle cobalt → aqua → gold → ember → warm white. */
export const PALETTE_STOPS: ReadonlyArray<[number, string]> = [
  [0.0, '#1F5BFF'],
  [0.2, '#1487FF'],
  [0.4, '#18C9FF'],
  [0.58, '#5DF2E3'],
  [0.75, '#FFD166'],
  [0.88, '#FF7A2F'],
  [1.0, '#FFF6E0'],
];

export interface ColorLut {
  /** 256 × 3 linear RGB floats, indexed by excitation × 255. */
  table: Float32Array;
  /** Linear RGB of the idle blue (e = 0). */
  idle: RGB;
}

export function buildColorLut(stops: ReadonlyArray<[number, string]> = PALETTE_STOPS): ColorLut {
  const stopLabs: Array<{ e: number; lab: Lab }> = stops.map(([e, hex]) => ({
    e,
    lab: linearToOklab(hexToLinear(hex)),
  }));
  const table = new Float32Array(256 * 3);
  let seg = 0;
  for (let i = 0; i < 256; i++) {
    const e = i / 255;
    while (seg < stopLabs.length - 2 && e > stopLabs[seg + 1].e) seg++;
    const a = stopLabs[seg];
    const b = stopLabs[seg + 1];
    const t = clamp01((e - a.e) / Math.max(1e-6, b.e - a.e));
    const lab: Lab = [
      a.lab[0] + (b.lab[0] - a.lab[0]) * t,
      a.lab[1] + (b.lab[1] - a.lab[1]) * t,
      a.lab[2] + (b.lab[2] - a.lab[2]) * t,
    ];
    const rgb = oklabToLinear(lab);
    table[i * 3] = clamp01(rgb[0]);
    table[i * 3 + 1] = clamp01(rgb[1]);
    table[i * 3 + 2] = clamp01(rgb[2]);
  }
  const idle: RGB = [table[0], table[1], table[2]];
  return { table, idle };
}

/** Sample the LUT into `out` (length ≥ 3) at excitation e ∈ [0,1]. */
export function sampleLut(lut: Float32Array, e: number, out: Float32Array, offset = 0): void {
  const x = clamp01(e) * 255;
  const i = Math.floor(x);
  const j = Math.min(255, i + 1);
  const f = x - i;
  out[offset] = lut[i * 3] + (lut[j * 3] - lut[i * 3]) * f;
  out[offset + 1] = lut[i * 3 + 1] + (lut[j * 3 + 1] - lut[i * 3 + 1]) * f;
  out[offset + 2] = lut[i * 3 + 2] + (lut[j * 3 + 2] - lut[i * 3 + 2]) * f;
}

/** Convert a linear-RGB colour to an sRGB css string (for UI/fallback). */
export function linearToCss([r, g, b]: RGB): string {
  const c = (v: number) => Math.round(clamp01(linearToSrgb(clamp01(v))) * 255);
  return `rgb(${c(r)}, ${c(g)}, ${c(b)})`;
}
