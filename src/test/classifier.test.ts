import { describe, it, expect } from 'vitest';
import type { Landmark } from '../input/classifier';
import {
  extractFeatures, rawGesture, rawGestureFromFeatures, GestureStabilizer,
} from '../input/classifier';
import { OneEuroFilter } from '../input/oneEuro';

/** Build a synthetic 21-landmark hand in metres. Fingers either straight up or curled. */
function makeHand(opts: {
  index: 'ext' | 'curl';
  middle: 'ext' | 'curl';
  ring: 'ext' | 'curl';
  pinky: 'ext' | 'curl';
  indexTipX?: number;
  middleTipX?: number;
}): Landmark[] {
  const pts: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  pts[0] = { x: 0, y: 0, z: 0 }; // wrist
  // thumb (approximate, ignored by core rules)
  pts[1] = { x: -0.02, y: 0.02, z: 0.005 };
  pts[2] = { x: -0.035, y: 0.035, z: 0.005 };
  pts[3] = { x: -0.05, y: 0.05, z: 0.0 };
  pts[4] = { x: -0.06, y: 0.06, z: -0.005 };

  const bases: Record<string, [number, number]> = {
    index: [-0.03, 0.075],
    middle: [0.0, 0.082],
    ring: [0.024, 0.078],
    pinky: [0.044, 0.068],
  };
  const tipsX: Record<string, number | undefined> = {
    index: opts.indexTipX,
    middle: opts.middleTipX,
  };
  const start: Record<string, number> = { index: 5, middle: 9, ring: 13, pinky: 17 };
  for (const name of ['index', 'middle', 'ring', 'pinky'] as const) {
    const [bx, by] = bases[name];
    const s = start[name];
    const state = opts[name];
    if (state === 'ext') {
      const tx = tipsX[name] ?? bx;
      const dx = tx - bx;
      pts[s] = { x: bx, y: by, z: 0 };
      pts[s + 1] = { x: bx + dx * 0.35, y: by + 0.035, z: 0 };
      pts[s + 2] = { x: bx + dx * 0.7, y: by + 0.058, z: -0.003 };
      pts[s + 3] = { x: tx, y: by + 0.08, z: -0.006 };
    } else {
      pts[s] = { x: bx, y: by, z: 0 };
      pts[s + 1] = { x: bx, y: by + 0.032, z: 0.012 };
      pts[s + 2] = { x: bx, y: by + 0.008, z: 0.03 };
      pts[s + 3] = { x: bx, y: by - 0.012, z: 0.018 };
    }
  }
  return pts;
}

const FIST = makeHand({ index: 'curl', middle: 'curl', ring: 'curl', pinky: 'curl' });
const PALM = makeHand({ index: 'ext', middle: 'ext', ring: 'ext', pinky: 'ext', indexTipX: -0.055, middleTipX: 0.01 });
const TWO = makeHand({ index: 'ext', middle: 'ext', ring: 'curl', pinky: 'curl', indexTipX: -0.07, middleTipX: 0.035 });
// Index and middle finger held together (a common, slightly sloppy peace sign)
const TWO_PRESSED = makeHand({ index: 'ext', middle: 'ext', ring: 'curl', pinky: 'curl', indexTipX: -0.012, middleTipX: 0.0 });
const DEVIL = makeHand({ index: 'ext', middle: 'curl', ring: 'curl', pinky: 'ext' });
const MIXED = makeHand({ index: 'ext', middle: 'ext', ring: 'ext', pinky: 'curl' });
const THREE = makeHand({ index: 'ext', middle: 'ext', ring: 'curl', pinky: 'ext' });
const IDLE = makeHand({ index: 'curl', middle: 'curl', ring: 'curl', pinky: 'ext' });

describe('hand features', () => {
  it('extracts scale-invariant finger extension/curl features', () => {
    const f = extractFeatures(TWO)!;
    expect(f.fingers.index.extended).toBe(true);
    expect(f.fingers.middle.extended).toBe(true);
    expect(f.fingers.ring.curled).toBe(true);
    expect(f.fingers.pinky.curled).toBe(true);
    expect(f.fingers.ring.extended).toBe(false);
    expect(f.palmLength).toBeCloseTo(0.082, 3);
    expect(f.tipSeparation).toBeGreaterThan(0.9);
  });

  it('is invariant to translation and uniform scaling', () => {
    const scaled = TWO.map((p) => ({ x: p.x * 2.5 + 1.2, y: p.y * 2.5 - 0.4, z: p.z * 2.5 }));
    const a = extractFeatures(TWO)!;
    const b = extractFeatures(scaled)!;
    expect(b.palmLength).toBeCloseTo(a.palmLength * 2.5, 5);
    expect(b.tipSeparation).toBeCloseTo(a.tipSeparation, 4);
    expect(b.openness).toBeCloseTo(a.openness, 4);
    expect(rawGesture(scaled)).toBe('TWO');
  });

  it('handles degenerate input safely', () => {
    expect(extractFeatures([])).toBeNull();
    expect(rawGesture(null)).toBe('NONE');
    const zero = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
    expect(extractFeatures(zero)).toBeNull();
    expect(rawGesture(zero)).toBe('NONE');
    expect(rawGestureFromFeatures).toBeTypeOf('function');
  });
});

describe('raw gesture rules', () => {
  it('classifies the five canonical hand shapes', () => {
    expect(rawGesture(FIST)).toBe('FIST');
    expect(rawGesture(PALM)).toBe('PALM');
    expect(rawGesture(TWO)).toBe('TWO');
    expect(rawGesture(DEVIL)).toBe('DEVIL');
    expect(rawGesture(makeHand({ index: 'ext', middle: 'curl', ring: 'curl', pinky: 'curl' }))).toBe('NONE');
  });

  it('rejects ambiguous mixed states', () => {
    expect(rawGesture(MIXED)).toBe('NONE');
    expect(rawGesture(THREE)).toBe('NONE');
    expect(rawGesture(IDLE)).toBe('NONE');
  });

  it('accepts a peace sign with the two fingers held close together', () => {
    expect(rawGesture(TWO_PRESSED)).toBe('TWO');
  });

  it('accepts a relaxed open palm with the thumb tucked', () => {
    // Thumb position does not affect the core palm rule.
    const palm = PALM.map((p) => ({ ...p }));
    palm[4] = { ...palm[5], x: palm[5].x + 0.002, y: palm[5].y + 0.005, z: 0.01 };
    expect(rawGesture(palm)).toBe('PALM');
  });
});

describe('GestureStabilizer', () => {
  it('locks on after 3 frames and holds through two noisy frames', () => {
    const s = new GestureStabilizer();
    expect(s.update('PALM', true, 0)).toBe('NONE');
    expect(s.update('PALM', true, 33)).toBe('NONE');
    expect(s.update('PALM', true, 66)).toBe('PALM');

    // Up to three anomalous frames do not drop an established gesture (the old
    // gesture still holds 2 of the last 5 votes).
    expect(s.update('NONE', true, 99)).toBe('PALM');
    expect(s.update('NONE', true, 132)).toBe('PALM');
    expect(s.update('NONE', true, 165)).toBe('PALM');
    // The fourth consecutive bad frame (old gesture only 1/5) releases it.
    expect(s.update('NONE', true, 198)).toBe('NONE');
  });

  it('keeps a flickering gesture stable instead of toggling every frame', () => {
    const s = new GestureStabilizer();
    for (let i = 0; i < 3; i++) s.update('TWO', true, i * 33);
    expect(s.value).toBe('TWO');
    for (let i = 3; i < 12; i++) {
      expect(s.update(i % 2 === 0 ? 'TWO' : 'NONE', true, i * 33)).toBe('TWO');
    }
  });

  it('resets to NONE after the hand has been lost for more than 180 ms', () => {
    const s = new GestureStabilizer();
    for (let i = 0; i < 3; i++) s.update('FIST', true, i * 33);
    expect(s.value).toBe('FIST');
    // hand absent but within the 180 ms timeout: a dropped frame is tolerated
    expect(s.update(null, false, 170)).toBe('FIST');
    // after more than 180 ms without a hand the stable label is cleared
    expect(s.update(null, false, 400)).toBe('NONE');
    expect(s.value).toBe('NONE');
    // reacquisition needs 3 stable frames again
    for (let i = 0; i < 2; i++) expect(s.update('PALM', true, 430 + i * 33)).toBe('NONE');
    expect(s.update('PALM', true, 430 + 2 * 33)).toBe('PALM');
  });

  it('a single dropped frame does not lose an established gesture', () => {
    const s = new GestureStabilizer();
    for (let i = 0; i < 3; i++) s.update('TWO', true, i * 33);
    expect(s.value).toBe('TWO');
    expect(s.update(null, false, 170)).toBe('TWO');
    expect(s.update('TWO', true, 200)).toBe('TWO');
  });

  it('switches to a new gesture after 4 of the last 5 frames', () => {
    const s = new GestureStabilizer();
    for (let i = 0; i < 3; i++) s.update('FIST', true, i * 33);
    expect(s.value).toBe('FIST');
    expect(s.update('TWO', true, 100)).toBe('FIST'); // 3 FIST / 1 TWO
    expect(s.update('TWO', true, 133)).toBe('FIST'); // 3 FIST / 2 TWO
    expect(s.update('TWO', true, 166)).toBe('FIST'); // 2 FIST / 3 TWO: held by hysteresis
    expect(s.update('TWO', true, 199)).toBe('TWO'); // 1 FIST / 4 TWO: switch
    expect(s.update('TWO', true, 232)).toBe('TWO');
  });

  it('classifies a devil-horns hand as DEVIL and stabilises it', () => {
    const s = new GestureStabilizer();
    for (let i = 0; i < 3; i++) s.update(rawGesture(DEVIL), true, i * 33);
    expect(s.value).toBe('DEVIL');
  });
});

describe('OneEuroFilter', () => {
  it('returns the first sample unchanged and smooths noise', () => {
    const f = new OneEuroFilter(1.2, 0.04, 1.0);
    expect(f.filter(0.5, 0)).toBe(0.5);
    let v = 0.5;
    for (let i = 1; i < 60; i++) v = f.filter(0.5 + (i % 2 === 0 ? 0.01 : -0.01), i / 30);
    expect(Math.abs(v - 0.5)).toBeLessThan(0.01);
  });

  it('follows fast motion with less lag than a heavy fixed filter', () => {
    const f = new OneEuroFilter(1.2, 0.4, 1.0);
    let t = 0;
    let v = 0;
    for (let i = 0; i < 20; i++) {
      t += 1 / 30;
      v = f.filter(i * 0.05, t);
    }
    expect(v).toBeGreaterThan(0.5);
  });
});
