// Pure geometric hand-gesture classifier + temporal stabiliser.
// Works on MediaPipe world landmarks (metres, 21 points). No DOM dependencies.
import type { Gesture } from '../engine/constants';

export interface Landmark {
  x: number;
  y: number;
  z: number;
}

export type FingerName = 'index' | 'middle' | 'ring' | 'pinky';

export interface FingerFeatures {
  extended: boolean;
  curled: boolean;
  ratio: number;
  angleDeg: number;
}

export interface HandFeatures {
  palmLength: number;
  fingers: Record<FingerName, FingerFeatures>;
  openness: number;
  thumbOut: boolean;
  tipSeparation: number; // |P8 − P12| / palmLength
}

export type Fingeral = { ratio: number; angleDeg: number };

const FINGER_JOINTS: Record<FingerName, [number, number, number, number]> = {
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
};
const THUMB_TIP = 4;
const INDEX_MCP = 5;
const WRIST = 0;
const MIDDLE_MCP = 9;

const EXTENDED_RATIO = 0.85;
const CURLED_RATIO = 0.74;
const EXTENDED_ANGLE = 155;
const CURLED_ANGLE = 110;
const OPEN_PALM_O = 1.55;
const FIST_O = 1.3;
// Peace / horns are held toward the camera while the hand moves, so their
// fingers are often slightly bent and the folded fingers rarely close fully.
// These relaxed thresholds keep the raw label usable from frame to frame.
const RAISED_RATIO = 0.74;
const RAISED_ANGLE = 128;
const FOLDED_RATIO = 0.82;
const FOLDED_ANGLE = 142;
const TWO_SEPARATION = 0.16;

const sub = (a: Landmark, b: Landmark): Landmark => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: Landmark): number => Math.hypot(a.x, a.y, a.z);
const dist = (a: Landmark, b: Landmark): number => len(sub(a, b));

/** Compute dimensionless features, or null when the hand is unusable. */
export function extractFeatures(world: Landmark[]): HandFeatures | null {
  if (!world || world.length < 21) return null;
  const wrist = world[WRIST];
  let palmLength = dist(world[MIDDLE_MCP], wrist);
  if (!Number.isFinite(palmLength) || palmLength < 0.03) {
    palmLength = dist(world[INDEX_MCP], wrist);
  }
  // Degenerate / collapsed landmarks: no usable hand geometry.
  if (!Number.isFinite(palmLength) || palmLength < 0.03) return null;

  const fingers = {} as Record<FingerName, FingerFeatures>;
  let opennessSum = 0;
  for (const name of Object.keys(FINGER_JOINTS) as FingerName[]) {
    const [m, p, d, t] = FINGER_JOINTS[name];
    const mP = sub(world[m], world[p]);
    const dP = sub(world[d], world[p]);
    const tipDir = sub(world[t], world[m]);
    const chain = dist(world[p], world[m]) + dist(world[d], world[p]) + dist(world[t], world[d]);
    const ratio = len(tipDir) / Math.max(1e-6, chain);
    const denom = Math.max(1e-6, len(mP) * len(dP));
    const cosA = Math.min(1, Math.max(-1, (mP.x * dP.x + mP.y * dP.y + mP.z * dP.z) / denom));
    const angleDeg = (Math.acos(cosA) * 180) / Math.PI;
    const extended = ratio >= EXTENDED_RATIO && angleDeg >= EXTENDED_ANGLE;
    const curled = ratio <= CURLED_RATIO || angleDeg <= CURLED_ANGLE;
    fingers[name] = { extended, curled, ratio, angleDeg };
    opennessSum += dist(world[t], wrist) / palmLength;
  }

  const thumbOut = dist(world[THUMB_TIP], world[INDEX_MCP]) / palmLength > 0.75;
  const openness = opennessSum / 4; // four non-thumb fingers
  const tipSeparation = dist(world[8], world[12]) / palmLength;
  return { palmLength, fingers, openness, thumbOut, tipSeparation };
}

/** Per-frame raw label from features (mutually exclusive rules). */
export function rawGestureFromFeatures(f: HandFeatures): Gesture {
  const { index, middle, ring, pinky } = f.fingers;
  const allCurled = index.curled && middle.curled && ring.curled && pinky.curled;
  const allExtended = index.extended && middle.extended && ring.extended && pinky.extended;
  if (allCurled && f.openness <= FIST_O) return 'FIST';
  if (allExtended && f.openness >= OPEN_PALM_O) return 'PALM';
  const raised = (g: FingerFeatures): boolean => g.ratio >= RAISED_RATIO && g.angleDeg >= RAISED_ANGLE;
  const folded = (g: FingerFeatures): boolean => g.ratio <= FOLDED_RATIO || g.angleDeg <= FOLDED_ANGLE;
  // Devil horns: index + pinky raised, middle + ring folded.
  if (raised(index) && raised(pinky) && folded(middle) && folded(ring)) {
    return 'DEVIL';
  }
  // Peace sign: index + middle raised, ring + pinky folded. Works whether the
  // fingers are spread apart or held together, so a relaxed peace gesture is
  // reliably detected as the stir cursor.
  if (raised(index) && raised(middle) && folded(ring) && folded(pinky)) {
    return 'TWO';
  }
  return 'NONE';
}

export function rawGesture(world: Landmark[] | null | undefined): Gesture {
  if (!world) return 'NONE';
  const f = extractFeatures(world);
  return f ? rawGestureFromFeatures(f) : 'NONE';
}

export interface StabilizerOptions {
  windowSize?: number;
  votesNeeded?: number;
  lostTimeoutMs?: number;
}

/**
 * Temporal stabiliser: a new label becomes stable once it appears in at least 3
 * of the last 5 frames (a clear majority — responsive enough for moving hands,
 * yet rejecting single-frame noise). Once a gesture is established it is held
 * through up to two noisy frames, and switching to another gesture needs 4 of
 * the last 5 frames. Hand loss for > lostTimeoutMs forces a stable NONE.
 */
export class GestureStabilizer {
  private readonly windowSize: number;
  private readonly votesNeeded: number;
  private readonly lostTimeoutMs: number;
  private buffer: Gesture[] = [];
  private stable: Gesture = 'NONE';
  private lastHandAt = -Infinity;
  private hadHand = false;

  constructor(opts: StabilizerOptions = {}) {
    this.windowSize = opts.windowSize ?? 5;
    this.votesNeeded = opts.votesNeeded ?? 3;
    this.lostTimeoutMs = opts.lostTimeoutMs ?? 180;
  }

  get value(): Gesture {
    return this.stable;
  }

  reset(): void {
    this.buffer = [];
    this.stable = 'NONE';
    this.lastHandAt = -Infinity;
    this.hadHand = false;
  }

  /** Feed one camera frame. `handPresent=false` when no landmarks were found. */
  update(raw: Gesture | null, handPresent: boolean, nowMs: number): Gesture {
    if (handPresent) {
      this.lastHandAt = nowMs;
      this.hadHand = true;
    } else if (this.hadHand && nowMs - this.lastHandAt > this.lostTimeoutMs) {
      this.buffer = [];
      this.stable = 'NONE';
      this.hadHand = false;
      return this.stable;
    }

    const label: Gesture = handPresent ? (raw ?? 'NONE') : 'NONE';
    this.buffer.push(label);
    if (this.buffer.length > this.windowSize) this.buffer.shift();

    // Startup needs just enough frames for a majority.
    if (this.buffer.length < this.votesNeeded) return this.stable;

    const counts = new Map<Gesture, number>();
    for (const g of this.buffer) counts.set(g, (counts.get(g) ?? 0) + 1);

    const currentCount = counts.get(this.stable) ?? 0;
    // Hysteresis: keep an established gesture while it still has 2 of 5 votes.
    if (this.stable !== 'NONE' && currentCount >= this.votesNeeded - 1) {
      return this.stable;
    }

    let best: Gesture = this.stable;
    let bestCount = currentCount;
    for (const [g, c] of counts) {
      if (c > bestCount) {
        best = g;
        bestCount = c;
      }
    }
    this.stable = bestCount >= this.votesNeeded ? best : 'NONE';
    return this.stable;
  }
}
