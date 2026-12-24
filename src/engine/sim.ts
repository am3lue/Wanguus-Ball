// Deterministic, render-free simulation core for Wanguu's Ball.
// Anchor-relative coordinates: local offset d from a kinematic lattice anchor,
// world position p = Q · (R(E)·s + d). 1 unit = 1 mm.
import {
  N, R0, CHARGE_CONTRACTION, CHARGE_RATE, DECAY_RATE, DECAY_GRACE, E_BLAST_MIN,
  PHYS_H, MAX_SUBSTEPS, V_MAX, K_REST, K_CHARGE, K_FLUID, K_CHAOS, K_SPREAD, K_TREE, K_BLEND_RATE,
  ZETA_REST, ZETA_CHARGE, ZETA_FLUID, ZETA_CHAOS, ZETA_TREE, BLAST_DURATION, SPREAD_DURATION, BLAST_FREE_FLIGHT,
  BLAST_BASE, BLAST_GAIN, BLAST_SWIRL, SPREAD_BASE, SPREAD_GAIN, COOLDOWN_AFTER_BURST,
  ORBIT_IDLE, ORBIT_MAX, ORBIT_FLUID, ORBIT_CHAOS, ORBIT_AXIS_TILT, TAU_RISE, TAU_FALL, SPEED_FOR_FULL,
  SWORD_DURATION, CELL_SIZE, SEP_SOFT, SEP_HARD, K_REP, K_WALL, C_WALL,
} from './constants';
import type { Mode, BurstKind, Gesture } from './constants';
import { fibonacciSphere, lowDiscrepancy, mulberry32 } from './fibonacci';
import { buildTreeTargets } from './xmas';

const TAU = Math.PI * 2;
const HSIZE = 2048;
const HMASK = HSIZE - 1;
const GRID_OFFSET = 1024; // keeps cell coords positive for Int16 storage

// Flow constants (mm, s) — wide, responsive field so the peace sign visibly
// stirs the whole sphere and carries balls across the screen.
const FLOW_SIGMA = 50;
const FLOW_LAMBDA = 12;
const FLOW_SWIRL = 420; // mm/s tangential target near the cursor
const FLOW_HAND_GAIN = 1.15;
const FLOW_CURL = 130; // mm/s
const FLOW_NOISE_LEN = 42; // mm
const FLOW_DRAG = 14.0;

// Chaos constants (devil horns): balls break loose and roam the whole screen.
const CHAOS_DRAG = 5.5;
const CHAOS_TARGET_MIN = 330; // mm/s random-walk target speed
const CHAOS_TARGET_SPAN = 470;
const CHAOS_IMPULSE_BASE = 240; // mm/s scatter impulse when chaos begins
const CHAOS_IMPULSE_SPAN = 420;
const CHAOS_TAU_IN = 0.14;
const CHAOS_TAU_OUT = 0.26;
const SCREEN_Z_LIMIT = 70; // mm; keeps chaos balls safely in front of the camera

type Quat = [number, number, number, number];

function quatMul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function quatFromAxisAngle(ax: number, ay: number, az: number, angle: number): Quat {
  const s = Math.sin(angle / 2);
  return [ax * s, ay * s, az * s, Math.cos(angle / 2)];
}

/** Rotate (x,y,z) by unit quaternion q. */
function quatRotate(qx: number, qy: number, qz: number, qw: number, x: number, y: number, z: number): [number, number, number] {
  // t = 2 * cross(q.xyz, v)
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [
    x + qw * tx + (qy * tz - qz * ty),
    y + qw * ty + (qz * tx - qx * tz),
    z + qw * tz + (qx * ty - qy * tx),
  ];
}

// Smooth value noise + its gradient (for the curl-noise stream function).
function hash2(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}
function smooth(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}
function valueNoise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

export interface SimTelemetry {
  mode: Mode;
  gesture: Gesture;
  energy: number;
  latched: boolean;
  burstKind: BurstKind;
  flowBlend: number;
  treeBlend: number;
  christmas: boolean;
}

export class Sim {
  readonly sites: Float32Array; // unit Fibonacci vectors
  readonly d: Float32Array; // local offset from anchor (mm)
  readonly u: Float32Array; // local offset velocity (mm/s)
  readonly x: Float32Array; // local position a + d
  readonly worldPos: Float32Array; // p = Q·x
  readonly worldVel: Float32Array; // world velocity (for trails)
  readonly excitation: Float32Array; // e_i
  readonly phase: Float32Array;
  readonly xi: Float32Array; // low-discrepancy burst variation
  readonly spinQ: Float32Array; // per-ball spin quaternion
  readonly spinAxis: Float32Array;
  readonly spinSpeed: Float32Array;
  // Christmas tree layout (world mm targets, kind and tint per ball)
  readonly treePos: Float32Array;
  readonly treeKind: Uint8Array;
  readonly treeTint: Float32Array;

  // Orb state
  q: Quat = [0, 0, 0, 1];
  omega = ORBIT_IDLE; // rev/s smoothed
  orbAngle = 0;
  R = R0;
  axis: [number, number, number];

  // Interaction state
  mode: Mode = 'REST';
  burstKind: BurstKind = null;
  burstTimer = 0;
  cooldown = 0;
  flowBlend = 0;
  chaosBlend = 0;
  swordBlend = 0;
  treeBlend = 0;
  /** True once a charged blast has resolved into the Christmas tree state. */
  christmas = false;
  /** A charged blast is in flight; the tree assembles when the burst ends. */
  private treePending = false;
  private treeSettleTimer = 0;
  /** Formation override: 'tree' pulls balls to the tree layout, 'sphere'
   *  returns them to the spherical shell. Null = default behaviour (tree when
   *  christmas, sphere otherwise). Used by TREE / SPHERE mode switching. */
  private formationOverride: 'tree' | 'sphere' | null = null;
  runEnergy = 0;
  charge = 0; // exposes "stored E consumed at blast" as E_relStorage for tint
  latched = false;
  gesture: Gesture = 'NONE';
  prevGesture: Gesture = 'NONE';

  // Internal continuous state
  private k = K_REST;
  private zeta = ZETA_REST;
  private decayDelay = 0;
  blastTint = 0;
  private sinceBlast = 10;
  private sepTimer = 0;
  private swordTimer = 0;
  private chaosSeed = 0;
  time = 0;
  simTime = 0;
  private accumulator = 0;

  // Cursor (world, relative to orb centre; z = 0)
  cursor = { x: 0, y: 0, vx: 0, vy: 0 };
  R_bound = 120;
  // Screen-space play bounds (world mm, relative to the centred orb). When
  // enabled these replace the spherical bound so balls can cross the viewport.
  private screenBounds = false;
  private halfW = 0;
  private halfH = 0;

  // Scratch
  private readonly aRep = new Float32Array(N * 3);
  private readonly cellHead = new Int32Array(HSIZE);
  private readonly cellNext = new Int32Array(N);
  private readonly cellX = new Int16Array(N);
  private readonly cellY = new Int16Array(N);
  private readonly cellZ = new Int16Array(N);
  // Tunables (tests / reduced motion)
  spinScale = 1;
  orbitCap = 10;

  constructor(seed = 20261225) {
    this.sites = fibonacciSphere(N);
    this.d = new Float32Array(N * 3);
    this.u = new Float32Array(N * 3);
    this.x = new Float32Array(N * 3);
    this.worldPos = new Float32Array(N * 3);
    this.worldVel = new Float32Array(N * 3);
    this.excitation = new Float32Array(N);
    this.phase = new Float32Array(N);
    this.xi = lowDiscrepancy(N);
    this.spinQ = new Float32Array(N * 4);
    this.spinAxis = new Float32Array(N * 3);
    this.spinSpeed = new Float32Array(N);
    const tree = buildTreeTargets(N);
    this.treePos = tree.pos;
    this.treeKind = tree.kind;
    this.treeTint = tree.tint;
    const rnd = mulberry32(seed);
    for (let i = 0; i < N; i++) {
      // random axis tilted 25–65° from Y
      const tilt = ((25 + rnd() * 40) * Math.PI) / 180;
      const az = rnd() * TAU;
      this.spinAxis[i * 3] = Math.sin(tilt) * Math.cos(az);
      this.spinAxis[i * 3 + 1] = Math.cos(tilt);
      this.spinAxis[i * 3 + 2] = Math.sin(tilt) * Math.sin(az);
      this.spinSpeed[i] = 0.8 + rnd() * 1.4;
      this.phase[i] = rnd() * TAU;
      this.spinQ[i * 4 + 3] = 1;
    }
    const t = ORBIT_AXIS_TILT;
    const ax = -Math.sin(t);
    const ay = Math.cos(t);
    const az = 0.22;
    const al = Math.hypot(ax, ay, az);
    this.axis = [ax / al, ay / al, az / al];
    // Initial orientation tilts the Fibonacci poles away from the view axis.
    const qy = quatFromAxisAngle(0, 1, 0, 0.55);
    const qx = quatFromAxisAngle(1, 0, 0, 0.32);
    const qz = quatFromAxisAngle(0, 0, 1, 0.1);
    this.q = quatMul(quatMul(qz, qx), qy);
    this.recomputeLocal();
    this.computeWorld();
  }

  // ------------------------------------------------------------------ input
  setBounds(rBound: number): void {
    this.R_bound = Math.max(40, rBound);
  }

  /**
   * Enable full-viewport world bounds (half extents in mm from the orb centre).
   * Pass zeros to return to the spherical R_bound used on the landing page and
   * in headless tests.
   */
  setScreenBounds(halfW: number, halfH: number): void {
    if (halfW > 0 && halfH > 0) {
      this.halfW = halfW;
      this.halfH = halfH;
      this.screenBounds = true;
    } else {
      this.screenBounds = false;
    }
  }

  setCursor(x: number, y: number, vx: number, vy: number): void {
    this.cursor.x = x;
    this.cursor.y = y;
    this.cursor.vx = vx;
    this.cursor.vy = vy;
  }

  /** Override the Christmas formation: 'tree' = tree layout, 'sphere' =
   *  spherical shell, null = default (tree when christmas). */
  setFormation(f: 'tree' | 'sphere' | null): void {
    this.formationOverride = f;
  }

  getFormation(): 'tree' | 'sphere' | null {
    return this.formationOverride;
  }

  /** Keep the collision pass active for a while after motion, then skip it when idle. */
  private wakeSeparation(seconds: number): void {
    if (seconds > this.sepTimer) this.sepTimer = seconds;
  }

  /** Feed the latest stable gesture. Rising edges are handled here. */
  onGesture(g: Gesture): void {
    if (g === this.gesture) return;
    if (this.christmas) {
      // After the blast only chaos (devil horns) remains; every other gesture
      // is removed and reads as no hand.
      this.gesture = g === 'DEVIL' ? 'DEVIL' : 'NONE';
      return;
    }
    const prev = this.gesture;
    this.gesture = g;
    if (g === 'PALM' && prev !== 'PALM') this.tryPalm();
  }

  private tryPalm(): void {
    if (this.burstTimer > 0 || this.cooldown > 0) return;
    if (this.charge >= E_BLAST_MIN) {
      const eRel = this.latched ? 1 : this.charge;
      this.charge = 0;
      this.latched = false;
      this.decayDelay = 0;
      this.mode = 'BURST';
      this.burstKind = 'BLAST';
      this.burstTimer = BLAST_DURATION;
      this.wakeSeparation(2.8);
      this.blastTint = 0.55 * eRel;
      this.sinceBlast = 0;
      this.swordTimer = SWORD_DURATION;
      // A charged blast clears the shell and reassembles it as the Christmas tree.
      this.treePending = true;
      // A charged sphere was held tight by K_CHARGE; release that spring at
      // once so the impulse carries the balls (as swords) right across the
      // screen instead of being damped back into the shell.
      this.k = 0;
      this.zeta = ZETA_REST;
      this.applyBurstImpulse('BLAST', eRel);
    } else {
      this.mode = 'BURST';
      this.burstKind = 'SPREAD';
      this.burstTimer = SPREAD_DURATION;
      this.wakeSeparation(2.4);
      this.applyBurstImpulse('SPREAD', 1);
    }
  }

  private applyBurstImpulse(kind: 'BLAST' | 'SPREAD', eRel: number): void {
    const [ax, ay, az] = this.axis;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const px = this.x[i3];
      const py = this.x[i3 + 1];
      const pz = this.x[i3 + 2];
      let len = Math.hypot(px, py, pz);
      let rx: number, ry: number, rz: number;
      if (len < 1e-3) {
        rx = this.sites[i3];
        ry = this.sites[i3 + 1];
        rz = this.sites[i3 + 2];
      } else {
        rx = px / len;
        ry = py / len;
        rz = pz / len;
      }
      const xi = this.xi[i];
      if (kind === 'BLAST') {
        const speed = (BLAST_BASE + BLAST_GAIN * Math.pow(eRel, 1.2)) * (0.78 + 0.22 * xi);
        // n × ρ
        const tx = ay * rz - az * ry;
        const ty = az * rx - ax * rz;
        const tz = ax * ry - ay * rx;
        const swirl = BLAST_SWIRL * eRel;
        this.u[i3] += rx * speed + tx * swirl;
        this.u[i3 + 1] += ry * speed + ty * swirl;
        this.u[i3 + 2] += rz * speed + tz * swirl;
      } else {
        const speed = SPREAD_BASE + SPREAD_GAIN * xi;
        this.u[i3] += rx * speed;
        this.u[i3 + 1] += ry * speed;
        this.u[i3 + 2] += rz * speed;
      }
    }
  }

  /** Scatter every ball in a random direction when chaos begins (deterministic). */
  private applyChaosImpulse(): void {
    this.chaosSeed++;
    const seed = this.chaosSeed;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const h1 = Math.sin(i * 127.1 + seed * 311.7 + 0.13) * 43758.5453;
      const h2 = Math.sin(i * 269.5 + seed * 183.3 + 1.71) * 43758.5453;
      const h3 = Math.sin(i * 419.2 + seed * 97.1 + 4.17) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const r2 = h2 - Math.floor(h2);
      const r3 = h3 - Math.floor(h3);
      const z = r1 * 2 - 1;
      const a = r2 * TAU;
      const rr = Math.sqrt(Math.max(0, 1 - z * z));
      const dx = rr * Math.cos(a);
      const dy = rr * Math.sin(a);
      const dz = z;
      const px = this.x[i3], py = this.x[i3 + 1], pz = this.x[i3 + 2];
      const pl = Math.hypot(px, py, pz) || 1;
      // Mix a random direction with a radial push so the cloud fills the screen.
      let vx = dx * 0.9 + (px / pl) * 0.75;
      let vy = dy * 0.9 + (py / pl) * 0.75;
      let vz = dz * 0.9 + (pz / pl) * 0.75;
      const vl = Math.hypot(vx, vy, vz) || 1;
      const speed = CHAOS_IMPULSE_BASE + CHAOS_IMPULSE_SPAN * r3;
      vx = (vx / vl) * speed;
      vy = (vy / vl) * speed;
      vz = (vz / vl) * speed;
      this.u[i3] += vx;
      this.u[i3 + 1] += vy;
      this.u[i3 + 2] += vz;
    }
  }

  reset(): void {
    this.d.fill(0);
    this.u.fill(0);
    this.excitation.fill(0);
    this.charge = 0;
    this.latched = false;
    this.decayDelay = 0;
    this.burstTimer = 0;
    this.cooldown = 0;
    this.flowBlend = 0;
    this.chaosBlend = 0;
    this.swordBlend = 0;
    this.treeBlend = 0;
    this.christmas = false;
    this.treePending = false;
    this.treeSettleTimer = 0;
    this.swordTimer = 0;
    this.burstKind = null;
    this.blastTint = 0;
    this.sepTimer = 0;
    this.mode = 'REST';
    this.gesture = 'NONE';
    this.prevGesture = 'NONE';
    this.k = K_REST;
    this.zeta = ZETA_REST;
    this.recomputeLocal();
    this.computeWorld();
  }

  // ------------------------------------------------------------------ stepping
  /** Advance by a frame delta (seconds, already clamped). Uses fixed substeps. */
  advance(dtFrame: number): void {
    const dt = Math.min(Math.max(dtFrame, 0), 0.05);
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= PHYS_H && steps < MAX_SUBSTEPS) {
      this.step(PHYS_H);
      this.accumulator -= PHYS_H;
      steps++;
    }
    if (steps === MAX_SUBSTEPS) this.accumulator = 0; // drop backlog after stalls
    if (steps > 0) this.updateExcitation(dt);
  }

  setChargeForTest(e: number, latched = false): void {
    this.charge = Math.min(1, Math.max(0, e));
    this.latched = latched;
  }

  /**
   * Development preview only: jump straight to the finished, settled tree
   * (used by `?preview=tree`). Produces the same state the blast resolves into.
   */
  previewTree(): void {
    this.reset();
    this.christmas = true;
    this.mode = 'TREE';
    this.treeBlend = 1;
    this.treeSettleTimer = 3.5;
    this.omega = 0;
    this.R = R0;
    // x = Qᵀ · treePos so computeWorld() places every ball on its tree target.
    const qx = this.q[0], qy = this.q[1], qz = this.q[2], qw = this.q[3];
    const r00 = 1 - 2 * (qy * qy + qz * qz), r01 = 2 * (qx * qy - qw * qz), r02 = 2 * (qx * qz + qw * qy);
    const r10 = 2 * (qx * qy + qw * qz), r11 = 1 - 2 * (qx * qx + qz * qz), r12 = 2 * (qy * qz - qw * qx);
    const r20 = 2 * (qx * qz - qw * qy), r21 = 2 * (qy * qz + qw * qx), r22 = 1 - 2 * (qx * qx + qy * qy);
    this.u.fill(0);
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const tx = this.treePos[i3], ty = this.treePos[i3 + 1], tz = this.treePos[i3 + 2];
      const lx = r00 * tx + r10 * ty + r20 * tz;
      const ly = r01 * tx + r11 * ty + r21 * tz;
      const lz = r02 * tx + r12 * ty + r22 * tz;
      this.x[i3] = lx;
      this.x[i3 + 1] = ly;
      this.x[i3 + 2] = lz;
      this.d[i3] = lx - this.R * this.sites[i3];
      this.d[i3 + 1] = ly - this.R * this.sites[i3 + 1];
      this.d[i3 + 2] = lz - this.R * this.sites[i3 + 2];
    }
    this.computeWorld();
    this.excitation.fill(0);
  }

  private step(h: number): void {
    this.simTime += h;
    this.time += h;
    this.sinceBlast += h;
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - h);

    // --- burst timer
    if (this.burstTimer > 0) {
      this.burstTimer -= h;
      if (this.burstTimer <= 0) {
        this.burstTimer = 0;
        const wasBlast = this.burstKind === 'BLAST';
        this.burstKind = null;
        this.cooldown = COOLDOWN_AFTER_BURST;
        if (wasBlast && this.treePending) {
          // The blast clears the shell: gather the blades into the Christmas tree.
          this.treePending = false;
          this.christmas = true;
          this.charge = 0;
          this.latched = false;
          this.decayDelay = 0;
          // Any other gesture made during the blast is dropped; only devil
          // horns remain live from here on.
          if (this.gesture !== 'DEVIL') this.gesture = 'NONE';
          this.mode = 'TREE';
          this.treeSettleTimer = 3.5;
          this.wakeSeparation(3.5);
        } else {
          this.mode = 'SETTLE';
        }
      }
    }

    // --- energy
    if (this.christmas) {
      // The tree has no charge cycle; force the stored energy to rest.
      this.charge = 0;
      this.latched = false;
    } else if (this.gesture === 'FIST' && !this.latched) {
      this.charge = Math.min(1, this.charge + CHARGE_RATE * h);
      this.decayDelay = 0;
      if (this.charge >= 1) this.latched = true;
    } else if (!this.latched) {
      this.decayDelay += h;
      if (this.decayDelay > DECAY_GRACE) {
        this.charge = Math.max(0, this.charge - DECAY_RATE * h);
      }
    } else {
      this.charge = 1;
    }
    if (this.latched) this.charge = 1;

    // --- swords (morph back to balls shortly after the blast)
    if (this.swordTimer > 0) this.swordTimer = Math.max(0, this.swordTimer - h);
    const swordTarget = this.swordTimer > 0 ? 1 : 0;
    const tauSword = swordTarget > this.swordBlend ? 0.05 : 0.2;
    this.swordBlend += (swordTarget - this.swordBlend) * (1 - Math.exp(-h / tauSword));
    if (this.swordBlend < 1e-3 && swordTarget === 0) this.swordBlend = 0;

    // --- mode (priority: BURST > DEVIL/CHAOS > Christmas TREE > latched CHARGE > FLUID > CHARGE > SETTLE > REST)
    const modeBefore = this.mode;
    if (this.burstTimer <= 0) {
      const wasChaos = this.mode === 'CHAOS';
      if (this.christmas) {
        // After the blast only chaos works; otherwise the tree stays standing.
        this.mode = this.gesture === 'DEVIL' ? 'CHAOS' : 'TREE';
      } else if (this.gesture === 'DEVIL') this.mode = 'CHAOS';
      else if (this.latched) this.mode = 'CHARGE';
      else if (this.gesture === 'TWO') this.mode = 'FLUID';
      else if (this.gesture === 'FIST') this.mode = 'CHARGE';
      else if (this.charge > 0.004 || this.flowBlend > 0.02 || this.chaosBlend > 0.02) this.mode = 'SETTLE';
      else this.mode = 'REST';
      if (this.mode === 'CHAOS' && !wasChaos) {
        this.applyChaosImpulse();
        this.wakeSeparation(1.2);
      }
      if (this.mode === 'TREE' && modeBefore !== 'TREE') {
        this.treeSettleTimer = 3.5;
        this.wakeSeparation(0.4);
      }
    }
    if (this.mode === 'TREE' && this.treeSettleTimer > 0) {
      this.treeSettleTimer -= h;
      this.wakeSeparation(0.4);
    }

    // --- flow + chaos blends
    if (this.mode === 'FLUID') this.wakeSeparation(0.4);
    if (this.mode === 'CHAOS') this.wakeSeparation(0.6);
    if (this.sepTimer > 0) this.sepTimer -= h;
    const flowTarget = this.mode === 'FLUID' ? 1 : 0;
    const tauFlow = flowTarget > this.flowBlend ? 0.12 : 0.35;
    this.flowBlend += (flowTarget - this.flowBlend) * (1 - Math.exp(-h / tauFlow));
    if (this.flowBlend < 1e-4) this.flowBlend = 0;
    const chaosTarget = this.mode === 'CHAOS' ? 1 : 0;
    const tauChaos = chaosTarget > this.chaosBlend ? CHAOS_TAU_IN : CHAOS_TAU_OUT;
    this.chaosBlend += (chaosTarget - this.chaosBlend) * (1 - Math.exp(-h / tauChaos));
    if (this.chaosBlend < 1e-4 && chaosTarget === 0) this.chaosBlend = 0;
    // Formation override: TREE mode pulls to the tree, SPHERE mode pulls back
    // to the spherical shell while keeping christmas colours active.
    let treeTarget: number;
    if (this.christmas && this.mode !== 'CHAOS') {
      treeTarget = this.formationOverride === 'sphere' ? 0 : 1;
    } else {
      treeTarget = 0;
    }
    const tauTree = treeTarget > this.treeBlend ? 0.55 : 0.28;
    this.treeBlend += (treeTarget - this.treeBlend) * (1 - Math.exp(-h / tauTree));
    if (this.treeBlend < 1e-4 && treeTarget === 0) this.treeBlend = 0;

    // --- spring constants
    let kTarget: number;
    let zetaTarget: number;
    switch (this.mode) {
      case 'CHARGE':
        kTarget = K_CHARGE;
        zetaTarget = ZETA_CHARGE;
        break;
      case 'FLUID':
        kTarget = K_FLUID;
        zetaTarget = ZETA_FLUID;
        break;
      case 'CHAOS':
        kTarget = K_CHAOS;
        zetaTarget = ZETA_CHAOS;
        break;
      case 'TREE':
        kTarget = K_TREE;
        zetaTarget = ZETA_TREE;
        break;
      case 'BURST':
        if (this.burstKind === 'BLAST') {
          kTarget = this.burstTimer > BLAST_DURATION - BLAST_FREE_FLIGHT ? 0 : K_REST;
        } else {
          kTarget = K_SPREAD;
        }
        zetaTarget = ZETA_REST;
        break;
      case 'SETTLE':
      case 'REST':
      default:
        kTarget = K_REST;
        zetaTarget = ZETA_REST;
        break;
    }
    const bk = 1 - Math.exp(-h * K_BLEND_RATE);
    this.k += (kTarget - this.k) * bk;
    this.zeta += (zetaTarget - this.zeta) * bk;

    // --- orb spin speed
    let orbitTarget: number;
    if (this.mode === 'CHARGE' && !this.latched) orbitTarget = ORBIT_IDLE + (ORBIT_MAX - ORBIT_IDLE) * Math.pow(this.charge, 1.25);
    else if (this.mode === 'CHARGE') orbitTarget = ORBIT_MAX;
    else if (this.mode === 'FLUID') orbitTarget = ORBIT_FLUID;
    else if (this.mode === 'CHAOS') orbitTarget = ORBIT_CHAOS;
    else if (this.mode === 'TREE') orbitTarget = 0; // keep the tree upright and still
    else orbitTarget = ORBIT_IDLE;
    orbitTarget = Math.min(orbitTarget, this.orbitCap);
    const tauOrbit = orbitTarget > this.omega ? 0.12 : this.mode === 'TREE' ? 0.12 : 0.3;
    this.omega += (orbitTarget - this.omega) * (1 - Math.exp(-h / tauOrbit));

    // --- integrate orb orientation
    const [ax, ay, az] = this.axis;
    const ang = TAU * this.omega * h;
    const oq = quatFromAxisAngle(ax, ay, az, ang);
    this.q = quatMul(oq, this.q);
    const ql = Math.hypot(this.q[0], this.q[1], this.q[2], this.q[3]);
    this.q = [this.q[0] / ql, this.q[1] / ql, this.q[2] / ql, this.q[3] / ql];

    // --- shell radius
    this.R = R0 * (1 - CHARGE_CONTRACTION * this.charge);

    // --- ball offsets
    const d = this.d;
    const u = this.u;
    const x = this.x;
    const sites = this.sites;
    const c = 2 * this.zeta * Math.sqrt(this.k);
    const k = this.k;
    const R = this.R;
    const flowOn = this.flowBlend > 0.002 ? this.flowBlend : 0;
    const chaosOn = this.chaosBlend > 0.002 ? this.chaosBlend : 0;
    const phaseArr = this.phase;
    const xiArr = this.xi;
    const chaosT = this.simTime;

    // Cursor in local frame
    let clx = 0, cly = 0, clz = 0;
    let vhlx = 0, vhly = 0, vhlz = 0;
    let nlx = 0, nly = 0, nlz = 0;
    let wx = 0, wy = 0, wz = 0; // world angular velocity vector
    if (flowOn > 0) {
      const [qx, qy, qz, qw] = this.q;
      // conjugate rotation for world → local
      const wc = quatRotate(-qx, -qy, -qz, qw, this.cursor.x, this.cursor.y, 0);
      clx = wc[0];
      cly = wc[1];
      clz = wc[2];
      const vwc = quatRotate(-qx, -qy, -qz, qw, this.cursor.vx, this.cursor.vy, 0);
      // subtract frame rotation: ω_local × c_loc
      wx = ax * TAU * this.omega;
      wy = ay * TAU * this.omega;
      wz = az * TAU * this.omega;
      const wlx = quatRotate(-qx, -qy, -qz, qw, wx, wy, wz);
      vhlx = vwc[0] - (wlx[1] * clz - wlx[2] * cly);
      vhly = vwc[1] - (wlx[2] * clx - wlx[0] * clz);
      vhlz = vwc[2] - (wlx[0] * cly - wlx[1] * clx);
      const nc = quatRotate(-qx, -qy, -qz, qw, 0, 0, 1);
      nlx = nc[0];
      nly = nc[1];
      nlz = nc[2];
    }
    const invTwoSigma2 = 1 / (2 * FLOW_SIGMA * FLOW_SIGMA);
    const noiseT = this.simTime * 0.12;
    const noiseLen = FLOW_NOISE_LEN;
    const eps = 0.04; // in noise units (~1.7 mm)
    const gauss = (v: number): number => {
      const e = -(v * v) * invTwoSigma2;
      return e < -9 ? 0 : Math.exp(e);
    };

    const treeOn = this.treeBlend > 1e-4 ? this.treeBlend : 0;
    const treePos = this.treePos;
    // World ← local rotation matrix (Q) and its transpose for tree goals.
    const tqx = this.q[0], tqy = this.q[1], tqz = this.q[2], tqw = this.q[3];
    const q00 = 1 - 2 * (tqy * tqy + tqz * tqz), q01 = 2 * (tqx * tqy - tqw * tqz), q02 = 2 * (tqx * tqz + tqw * tqy);
    const q10 = 2 * (tqx * tqy + tqw * tqz), q11 = 1 - 2 * (tqx * tqx + tqz * tqz), q12 = 2 * (tqy * tqz - tqw * tqx);
    const q20 = 2 * (tqx * tqz - tqw * tqy), q21 = 2 * (tqy * tqz + tqw * tqx), q22 = 1 - 2 * (tqx * tqx + tqy * tqy);

    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const sx = sites[i3], sy = sites[i3 + 1], sz = sites[i3 + 2];
      let dx = d[i3], dy = d[i3 + 1], dz = d[i3 + 2];
      let ux = u[i3], uy = u[i3 + 1], uz = u[i3 + 2];

      // Home spring on the offset. In TREE the home target slides from the
      // spherical shell to the upright world-space tree layout (Qᵀ · treePos).
      let dgx = 0, dgy = 0, dgz = 0;
      if (treeOn > 0) {
        const tx = treePos[i3], ty = treePos[i3 + 1], tz = treePos[i3 + 2];
        dgx = treeOn * (q00 * tx + q10 * ty + q20 * tz - R * sx);
        dgy = treeOn * (q01 * tx + q11 * ty + q21 * tz - R * sy);
        dgz = treeOn * (q02 * tx + q12 * ty + q22 * tz - R * sz);
      }
      let fx = -k * (dx - dgx) - c * ux;
      let fy = -k * (dy - dgy) - c * uy;
      let fz = -k * (dz - dgz) - c * uz;

      // local position
      let px = R * sx + dx;
      let py = R * sy + dy;
      let pz = R * sz + dz;

      // fluid field (local frame)
      if (flowOn > 0) {
        const rx = px - clx, ry = py - cly, rz = pz - clz;
        const axial = rx * nlx + ry * nly + rz * nlz;
        const perpx = rx - axial * nlx;
        const perpy = ry - axial * nly;
        const perpz = rz - axial * nlz;
        const rxy2 = perpx * perpx + perpy * perpy + perpz * perpz;
        const g = gauss(Math.sqrt(rxy2 + (axial * axial) / (1.6 * 1.6)));
        if (g > 0.002) {
          const rxy = Math.sqrt(rxy2);
          // tangential direction: n × r
          let tx = nly * rz - nlz * ry;
          let ty = nlz * rx - nlx * rz;
          let tz = nlx * ry - nly * rx;
          const tl = Math.hypot(tx, ty, tz);
          const swirlMag = FLOW_SWIRL * (rxy / (rxy + FLOW_LAMBDA));
          if (tl > 1e-4) {
            tx /= tl; ty /= tl; tz /= tl;
          } else {
            tx = ty = tz = 0;
          }
          // curl noise: divergence-free from stream function n(x/ℓ, y/ℓ, t)
          const nx = px / noiseLen;
          const ny = py / noiseLen;
          const dndy = (valueNoise2(nx, ny + eps, 17) - valueNoise2(nx, ny - eps, 17)) / (2 * eps);
          const dndx = (valueNoise2(nx + eps, ny, 17) - valueNoise2(nx - eps, ny, 17)) / (2 * eps);
          // rotate noise plane by time so filaments evolve
          const cx = dndy * FLOW_CURL;
          const cy = -dndx * FLOW_CURL;
          const vtx = g * (tx * swirlMag + FLOW_HAND_GAIN * vhlx + cx);
          const vty = g * (ty * swirlMag + FLOW_HAND_GAIN * vhly + cy);
          const vtz = g * (tz * swirlMag + FLOW_HAND_GAIN * vhlz);

          // current relative velocity in local frame: w_loc = u + Ω_local × d
          const wlx = wx, wly = wy, wzv = wz;
          // Ω_local ≈ world axis (frame rotates with its own axis, so Ω is same in local frame)
          const wlocx = ux + (wly * dz - wzv * dy);
          const wlocy = uy + (wzv * dx - wlx * dz);
          const wlocz = uz + (wlx * dy - wly * dx);
          const drag = flowOn * FLOW_DRAG * g;
          fx += drag * (vtx - wlocx);
          fy += drag * (vty - wlocy);
          fz += drag * (vtz - wlocz);
        }
      }

      // chaos field (devil horns): every ball chases its own wandering target
      // velocity, so the cloud scatters and roams the whole screen.
      if (chaosOn > 0) {
        const p = phaseArr[i];
        const f = 0.7 + 1.3 * xiArr[i];
        let nx = Math.sin(chaosT * 2.9 * f + p * 3.1) + 0.6 * Math.cos(chaosT * 4.3 * f + i * 0.37);
        let ny = Math.cos(chaosT * 3.4 * f + p * 2.3) + 0.6 * Math.sin(chaosT * 5.1 * f + i * 0.73);
        let nz = Math.sin(chaosT * 2.3 * f + p * 4.7) + 0.4 * Math.cos(chaosT * 3.7 * f + i * 0.51);
        const nl = Math.hypot(nx, ny, nz) || 1;
        const targetSp = (chaosOn * (CHAOS_TARGET_MIN + CHAOS_TARGET_SPAN * xiArr[i])) / nl;
        nx *= targetSp;
        ny *= targetSp;
        nz *= targetSp;
        const wlocx = ux + (wy * dz - wz * dy);
        const wlocy = uy + (wz * dx - wx * dz);
        const wlocz = uz + (wx * dy - wy * dx);
        const cd = chaosOn * CHAOS_DRAG * (0.75 + 0.5 * xiArr[i]);
        fx += cd * (nx - wlocx);
        fy += cd * (ny - wlocy);
        fz += cd * (nz - wlocz);
      }

      // integrate offset
      ux += fx * h;
      uy += fy * h;
      uz += fz * h;
      const sp = Math.hypot(ux, uy, uz);
      if (sp > V_MAX) {
        const s = V_MAX / sp;
        ux *= s; uy *= s; uz *= s;
      }
      dx += ux * h;
      dy += uy * h;
      dz += uz * h;

      u[i3] = ux; u[i3 + 1] = uy; u[i3 + 2] = uz;
      d[i3] = dx; d[i3 + 1] = dy; d[i3 + 2] = dz;
      x[i3] = R * sx + dx;
      x[i3 + 1] = R * sy + dy;
      x[i3 + 2] = R * sz + dz;
    }

    // --- soft repulsion + PBD separation via spatial hash (skipped when perfectly idle)
    if (this.sepTimer > 0) this.separate(h);

    // --- bounds: a world-space box covering the whole viewport during play,
    // or the compact spherical wall for landing/headless use.
    if (this.screenBounds) {
      const [qx, qy, qz, qw] = this.q;
      const r00 = 1 - 2 * (qy * qy + qz * qz), r01 = 2 * (qx * qy - qw * qz), r02 = 2 * (qx * qz + qw * qy);
      const r10 = 2 * (qx * qy + qw * qz), r11 = 1 - 2 * (qx * qx + qz * qz), r12 = 2 * (qy * qz - qw * qx);
      const r20 = 2 * (qx * qz - qw * qy), r21 = 2 * (qy * qz + qw * qx), r22 = 1 - 2 * (qx * qx + qy * qy);
      const hw = this.halfW, hh = this.halfH, hz = SCREEN_Z_LIMIT;
      for (let i = 0; i < N; i++) {
        const i3 = i * 3;
        const lx = x[i3], ly = x[i3 + 1], lz = x[i3 + 2];
        const wx = r00 * lx + r01 * ly + r02 * lz;
        const wy = r10 * lx + r11 * ly + r12 * lz;
        const wz = r20 * lx + r21 * ly + r22 * lz;
        const lux = u[i3], luy = u[i3 + 1], luz = u[i3 + 2];
        const vwx = r00 * lux + r01 * luy + r02 * luz;
        const vwy = r10 * lux + r11 * luy + r12 * luz;
        const vwz = r20 * lux + r21 * luy + r22 * luz;
        let axw = 0, ayw = 0, azw = 0;
        let cwx = 0, cwy = 0, cwz = 0;
        if (wx > hw) {
          const over = wx - hw;
          axw -= K_WALL * over + (vwx > 0 ? C_WALL * vwx : 0);
          if (wx > hw + 1.5) cwx = hw + 1.5 - wx;
        } else if (wx < -hw) {
          const over = -hw - wx;
          axw += K_WALL * over - (vwx < 0 ? C_WALL * vwx : 0);
          if (wx < -hw - 1.5) cwx = -hw - 1.5 - wx;
        }
        if (wy > hh) {
          const over = wy - hh;
          ayw -= K_WALL * over + (vwy > 0 ? C_WALL * vwy : 0);
          if (wy > hh + 1.5) cwy = hh + 1.5 - wy;
        } else if (wy < -hh) {
          const over = -hh - wy;
          ayw += K_WALL * over - (vwy < 0 ? C_WALL * vwy : 0);
          if (wy < -hh - 1.5) cwy = -hh - 1.5 - wy;
        }
        if (wz > hz) {
          const over = wz - hz;
          azw -= K_WALL * over + (vwz > 0 ? C_WALL * vwz : 0);
          if (wz > hz + 1.5) cwz = hz + 1.5 - wz;
        } else if (wz < -hz) {
          const over = -hz - wz;
          azw += K_WALL * over - (vwz < 0 ? C_WALL * vwz : 0);
          if (wz < -hz - 1.5) cwz = -hz - 1.5 - wz;
        }
        if (axw !== 0 || ayw !== 0 || azw !== 0) {
          // world acceleration -> local frame (Rᵀ · a)
          u[i3] += (r00 * axw + r10 * ayw + r20 * azw) * h;
          u[i3 + 1] += (r01 * axw + r11 * ayw + r21 * azw) * h;
          u[i3 + 2] += (r02 * axw + r12 * ayw + r22 * azw) * h;
        }
        if (cwx !== 0 || cwy !== 0 || cwz !== 0) {
          // world clamp -> local offset (Rᵀ · c)
          const dlx = r00 * cwx + r10 * cwy + r20 * cwz;
          const dly = r01 * cwx + r11 * cwy + r21 * cwz;
          const dlz = r02 * cwx + r12 * cwy + r22 * cwz;
          x[i3] += dlx; x[i3 + 1] += dly; x[i3 + 2] += dlz;
          d[i3] += dlx; d[i3 + 1] += dly; d[i3 + 2] += dlz;
        }
      }
    } else {
      // --- soft spherical wall on local positions
      const rb = this.R_bound;
      for (let i = 0; i < N; i++) {
        const i3 = i * 3;
        const px = x[i3], py = x[i3 + 1], pz = x[i3 + 2];
        const r = Math.hypot(px, py, pz);
        if (r > rb) {
          const inv = 1 / r;
          const nx = px * inv, ny = py * inv, nz = pz * inv;
          const over = r - rb;
          const vn = u[i3] * nx + u[i3 + 1] * ny + u[i3 + 2] * nz;
          const a = -K_WALL * over - C_WALL * vn;
          // apply radial deceleration and velocity damping
          u[i3] += nx * a * h;
          u[i3 + 1] += ny * a * h;
          u[i3 + 2] += nz * a * h;
          // hard safety margin: keep inside rb + 1.5 mm
          const r2 = Math.hypot(x[i3], x[i3 + 1], x[i3 + 2]);
          if (r2 > rb + 1.5) {
            const s = (rb + 1.5) / r2;
            x[i3] *= s; x[i3 + 1] *= s; x[i3 + 2] *= s;
            d[i3] = x[i3] - R * sites[i3];
            d[i3 + 1] = x[i3 + 1] - R * sites[i3 + 1];
            d[i3 + 2] = x[i3 + 2] - R * sites[i3 + 2];
          }
        }
      }
    }

    // --- per-ball spin
    const spinMult = this.spinScale * (1 + 3.5 * this.charge);
    if (spinMult > 0) {
      const spinQ = this.spinQ;
      const spinAxis = this.spinAxis;
      const spinSpeed = this.spinSpeed;
      for (let i = 0; i < N; i++) {
        const i3 = i * 3, i4 = i * 4;
        const w = spinSpeed[i] * spinMult * (1 + 0.6 * this.excitation[i] * (1 - this.charge));
        const wxv = spinAxis[i3] * w, wyv = spinAxis[i3 + 1] * w, wzv = spinAxis[i3 + 2] * w;
        const qx = spinQ[i4], qy = spinQ[i4 + 1], qz = spinQ[i4 + 2], qw = spinQ[i4 + 3];
        const hh = 0.5 * h;
        let nqx = qx + hh * (wxv * qw + wyv * qz - wzv * qy);
        let nqy = qy + hh * (wyv * qw + wzv * qx - wxv * qz);
        let nqz = qz + hh * (wzv * qw + wxv * qy - wyv * qx);
        let nqw = qw + hh * (-wxv * qx - wyv * qy - wzv * qz);
        const nl = 1 / Math.hypot(nqx, nqy, nqz, nqw);
        spinQ[i4] = nqx * nl; spinQ[i4 + 1] = nqy * nl; spinQ[i4 + 2] = nqz * nl; spinQ[i4 + 3] = nqw * nl;
      }
    }

    // --- blast tint decay
    if (this.blastTint > 0) this.blastTint *= Math.exp(-h / 0.35);
  }

  private separate(h: number): void {
    const x = this.x;
    const d = this.d;
    const u = this.u;
    const sites = this.sites;
    const R = this.R;
    const head = this.cellHead;
    const next = this.cellNext;
    const cxA = this.cellX, cyA = this.cellY, czA = this.cellZ;
    const invCell = 1 / CELL_SIZE;
    head.fill(-1);
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const cx = Math.floor(x[i3] * invCell) + GRID_OFFSET;
      const cy = Math.floor(x[i3 + 1] * invCell) + GRID_OFFSET;
      const cz = Math.floor(x[i3 + 2] * invCell) + GRID_OFFSET;
      cxA[i] = cx; cyA[i] = cy; czA[i] = cz;
      const hsh = ((cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791)) & HMASK;
      next[i] = head[hsh];
      head[hsh] = i;
    }
    const aRep = this.aRep;
    aRep.fill(0);
    const soft2 = SEP_SOFT * SEP_SOFT;
    const repBoost = 1 + 2.2 * this.chaosBlend; // collisions hit harder in chaos
    let anyOverlap = false;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const cx = cxA[i], cy = cyA[i], cz = czA[i];
      const xi = x[i3], yi = x[i3 + 1], zi = x[i3 + 2];
      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx, ny = cy + dy, nz = cz + dz;
            let j = head[((nx * 73856093) ^ (ny * 19349663) ^ (nz * 83492791)) & HMASK];
            while (j !== -1) {
              if (j > i && cxA[j] === nx && cyA[j] === ny && czA[j] === nz) {
                const j3 = j * 3;
                const rx = xi - x[j3], ry = yi - x[j3 + 1], rz = zi - x[j3 + 2];
                const d2 = rx * rx + ry * ry + rz * rz;
                if (d2 < soft2 && d2 > 1e-9) {
                  anyOverlap = true;
                  const dist = Math.sqrt(d2);
                  const f = (K_REP * repBoost * (SEP_SOFT - dist)) / dist;
                  aRep[i3] += rx * f; aRep[i3 + 1] += ry * f; aRep[i3 + 2] += rz * f;
                  aRep[j3] -= rx * f; aRep[j3 + 1] -= ry * f; aRep[j3 + 2] -= rz * f;
                }
              }
              j = next[j];
            }
          }
        }
      }
    }
    if (!anyOverlap) return;

    // apply soft repulsion as velocity kick
    for (let k3 = 0; k3 < N * 3; k3++) u[k3] += aRep[k3] * h;

    // PBD pass: enforce SEP_HARD on local positions, fold correction into offsets
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const cx = cxA[i], cy = cyA[i], cz = czA[i];
      const xi = x[i3], yi = x[i3 + 1], zi = x[i3 + 2];
      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx, ny = cy + dy, nz = cz + dz;
            let j = head[((nx * 73856093) ^ (ny * 19349663) ^ (nz * 83492791)) & HMASK];
            while (j !== -1) {
              if (j > i && cxA[j] === nx && cyA[j] === ny && czA[j] === nz) {
                const j3 = j * 3;
                let rx = x[i3] - x[j3], ry = x[i3 + 1] - x[j3 + 1], rz = x[i3 + 2] - x[j3 + 2];
                let dist = Math.hypot(rx, ry, rz);
                if (dist < SEP_HARD && dist > 1e-6) {
                  const corr = (SEP_HARD - dist) / dist * 0.5;
                  rx *= corr; ry *= corr; rz *= corr;
                  x[i3] += rx; x[i3 + 1] += ry; x[i3 + 2] += rz;
                  x[j3] -= rx; x[j3 + 1] -= ry; x[j3 + 2] -= rz;
                  d[i3] += rx; d[i3 + 1] += ry; d[i3 + 2] += rz;
                  d[j3] -= rx; d[j3 + 1] -= ry; d[j3 + 2] -= rz;
                }
              }
              j = next[j];
            }
          }
        }
      }
    }
  }

  private recomputeLocal(): void {
    // after reset/init: x = R s + d
    const R = this.R;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      this.x[i3] = R * this.sites[i3] + this.d[i3];
      this.x[i3 + 1] = R * this.sites[i3 + 1] + this.d[i3 + 1];
      this.x[i3 + 2] = R * this.sites[i3 + 2] + this.d[i3 + 2];
    }
  }

  /** Compute world positions and velocities from local state (call once per frame). */
  computeWorld(): void {
    const qx = this.q[0], qy = this.q[1], qz = this.q[2], qw = this.q[3];
    const [ax, ay, az] = this.axis;
    const w = TAU * this.omega;
    const wx = ax * w, wy = ay * w, wz = az * w;
    // Precompute rotation matrix (row-major) to avoid per-ball allocations.
    const r00 = 1 - 2 * (qy * qy + qz * qz), r01 = 2 * (qx * qy - qw * qz), r02 = 2 * (qx * qz + qw * qy);
    const r10 = 2 * (qx * qy + qw * qz), r11 = 1 - 2 * (qx * qx + qz * qz), r12 = 2 * (qy * qz - qw * qx);
    const r20 = 2 * (qx * qz - qw * qy), r21 = 2 * (qy * qz + qw * qx), r22 = 1 - 2 * (qx * qx + qy * qy);
    const x = this.x, u = this.u, wp = this.worldPos, wv = this.worldVel;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const lx = x[i3], ly = x[i3 + 1], lz = x[i3 + 2];
      const px = r00 * lx + r01 * ly + r02 * lz;
      const py = r10 * lx + r11 * ly + r12 * lz;
      const pz = r20 * lx + r21 * ly + r22 * lz;
      wp[i3] = px; wp[i3 + 1] = py; wp[i3 + 2] = pz;
      const ux = u[i3], uy = u[i3 + 1], uz = u[i3 + 2];
      const lux = r00 * ux + r01 * uy + r02 * uz;
      const luy = r10 * ux + r11 * uy + r12 * uz;
      const luz = r20 * ux + r21 * uy + r22 * uz;
      // v_world = ω × p + Q·u
      wv[i3] = (wy * pz - wz * py) + lux;
      wv[i3 + 1] = (wz * px - wx * pz) + luy;
      wv[i3 + 2] = (wx * py - wy * px) + luz;
    }
  }

  /** Update per-ball excitation from rest-relative velocity + charge tint. */
  private updateExcitation(dt: number): void {
    this.computeWorld();
    const [ax, ay, az] = this.axis;
    const w = TAU * this.omega;
    const wx = ax * w, wy = ay * w, wz = az * w;
    const chaosOn = this.chaosBlend;
    const chargeTermBase = Math.pow(this.charge, 1.6) * (1 - 0.85 * chaosOn);
    const tint = this.blastTint;
    const e = this.excitation;
    const tauFall = TAU_FALL * (1 - 0.72 * chaosOn);
    const tauRise = TAU_RISE * (1 - 0.5 * chaosOn);
    const t = this.simTime;
    const phase = this.phase;
    const xi = this.xi;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const dx = this.d[i3], dy = this.d[i3 + 1], dz = this.d[i3 + 2];
      const ux = this.u[i3], uy = this.u[i3 + 1], uz = this.u[i3 + 2];
      // w_local = u + Ω × d
      const wlocx = ux + (wy * dz - wz * dy);
      const wlocy = uy + (wz * dx - wx * dz);
      const wlocz = uz + (wx * dy - wy * dx);
      // rotation preserves length, so |w_world| = |w_local|
      const spd = Math.hypot(wlocx, wlocy, wlocz);
      // 8 mm/s dead-zone: tiny settling drift must not keep a ball tinted.
      const speedNorm = Math.max(0, (spd - 8) / (SPEED_FOR_FULL - 8));
      const speedTerm = Math.pow(Math.min(1, speedNorm), 0.55);
      const chargeTerm = chargeTermBase * (0.8 + 0.15 * Math.sin(3 * phase[i]));
      // In chaos, speed still brightens but the dominant term is a fast
      // per-ball flare that sweeps the cyan → gold → ember palette, so every
      // ball flashes through vivid colours on its own rhythm as it roams.
      let target = speedTerm * (1 - 0.6 * chaosOn) + chargeTerm + tint;
      if (chaosOn > 0) {
        const p = phase[i];
        const flare =
          0.5 +
          0.5 * Math.sin(t * (5.2 + 4.5 * xi[i]) + p * 7.0 + 1.6 * Math.sin(t * 2.3 + p * 2.1));
        target += chaosOn * (0.1 + 0.9 * flare);
      }
      if (target > 1) target = 1;
      const tau = target > e[i] ? tauRise : tauFall;
      const kk = 1 - Math.exp(-dt / tau);
      e[i] += (target - e[i]) * kk;
    }
  }

  get energy(): number {
    return this.latched ? 1 : this.charge;
  }
}
