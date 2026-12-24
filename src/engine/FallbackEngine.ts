// FallbackEngine: same public surface as OrbEngine, but without WebGL.
// It keeps the simulation, gestures, energy model and telemetry alive when the
// browser cannot create a WebGL2 context, so the controls and energy meter
// still work alongside the CSS fallback sphere.
import { N, CSS_PX_PER_MM, FIT_PLAY, FIT_LANDING } from './constants';
import type { Gesture } from './constants';
import { Sim } from './sim';
import type { AnchorRect, EngineTelemetry, View } from './Engine';

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export interface FallbackEngineOptions {
  onTelemetry?: (t: EngineTelemetry) => void;
}

export class FallbackEngine {
  readonly sim = new Sim();

  private readonly onTelemetry?: (t: EngineTelemetry) => void;
  private raf = 0;
  private last = 0;
  private running = false;
  private disposed = false;
  private paused = false;
  private view: View = 'landing';
  private trackerBackend: string | undefined;
  private width = 1;
  private height = 1;
  private pxPerMm = CSS_PX_PER_MM;
  private cursorNX = 0;
  private cursorNY = 0;
  private cursorInit = false;
  private curX = 0;
  private curY = 0;
  private curVX = 0;
  private curVY = 0;
  private telemetryTimer = 0;
  private fpsEma = 60;

  constructor(opts: FallbackEngineOptions = {}) {
    this.onTelemetry = opts.onTelemetry;
    this.measure();
  }

  // ------------------------------------------------------------- public API
  start(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.last = performance.now();
    this.emitTelemetry();
  }

  setReducedMotion(reduced: boolean): void {
    this.sim.spinScale = reduced ? 0.3 : 1;
    this.sim.orbitCap = reduced ? 0.5 : 10;
  }

  setView(view: View): void {
    this.view = view;
    this.measure();
  }

  setAnchorRect(_rect: AnchorRect): void {
    void _rect;
  }

  setCursorNormalized(ux: number, uy: number): void {
    this.cursorNX = clamp(ux, -1.2, 1.2);
    this.cursorNY = clamp(uy, -1.2, 1.2);
  }

  setGesture(g: Gesture): void {
    this.sim.onGesture(g);
  }

  setTrackerBackend(label: string | undefined): void {
    this.trackerBackend = label;
  }

  stepForTest(dt: number, steps: number): void {
    for (let i = 0; i < steps; i++) this.sim.advance(dt);
  }

  getPxPerMm(): number {
    return this.pxPerMm;
  }

  getZoom(): number {
    return 1;
  }

  getCameraOrbit(): number {
    return 0;
  }

  setCameraOrbit(_angle: number): void {
    // Fallback has no 3D camera; orbit is a no-op.
  }

  setZoom(_z: number): void {
    // Fallback has no zoom; no-op.
  }

  setFormation(_f: 'tree' | 'sphere' | null): void {
    this.sim.setFormation(_f);
  }

  getFormation(): 'tree' | 'sphere' | null {
    return this.sim.getFormation();
  }

  getRenderInfo(): { calls: number; triangles: number } {
    return { calls: 0, triangles: 0 };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
  }

  // ------------------------------------------------------------- internals
  private measure(): void {
    this.width = Math.max(1, window.innerWidth || 1);
    this.height = Math.max(1, window.innerHeight || 1);
    const minSide = Math.min(this.width, this.height);
    const fit = this.view === 'landing' ? FIT_LANDING : FIT_PLAY;
    this.pxPerMm = Math.min(CSS_PX_PER_MM, (fit * minSide) / 108);
  }

  private updateCursor(dt: number): void {
    // Same mapping as OrbEngine, with the orb centred on the stage.
    const halfWmm = this.width / (2 * this.pxPerMm);
    const halfHmm = this.height / (2 * this.pxPerMm);
    const reachX = this.view === 'play' ? 0.94 * halfWmm : 0.82 * Math.min(halfWmm, halfHmm);
    const reachY = this.view === 'play' ? 0.94 * halfHmm : 0.82 * Math.min(halfWmm, halfHmm);
    const tx = this.cursorNX * reachX;
    const ty = this.cursorNY * reachY;
    if (!this.cursorInit) {
      this.cursorInit = true;
      this.curX = tx;
      this.curY = ty;
      this.curVX = 0;
      this.curVY = 0;
    } else {
      const k = 1 - Math.exp(-dt / 0.04);
      const nx = this.curX + (tx - this.curX) * k;
      const ny = this.curY + (ty - this.curY) * k;
      const step = Math.max(dt, 1e-3);
      const vxRaw = clamp((nx - this.curX) / step, -1000, 1000);
      const vyRaw = clamp((ny - this.curY) / step, -1000, 1000);
      const kv = 1 - Math.exp(-dt / 0.06);
      this.curVX += (vxRaw - this.curVX) * kv;
      this.curVY += (vyRaw - this.curVY) * kv;
      this.curX = nx;
      this.curY = ny;
    }
    this.sim.setCursor(this.curX, this.curY, this.curVX, this.curVY);
    if (this.view === 'play') {
      this.sim.setBounds(130);
      this.sim.setScreenBounds(Math.max(30, halfWmm - 4), Math.max(30, halfHmm - 4));
    } else {
      this.sim.setScreenBounds(0, 0);
      this.sim.setBounds(Math.max(30, 0.92 * Math.min(halfWmm, halfHmm)));
    }
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    const rawMs = now - this.last;
    this.last = now;
    const dtMs = clamp(Number.isFinite(rawMs) ? rawMs : 16.7, 0, 50);
    const dt = dtMs / 1000;
    if (dtMs > 0.5) {
      const inst = 1000 / dtMs;
      this.fpsEma += (inst - this.fpsEma) * 0.05;
    }
    if (this.paused) return;
    this.updateCursor(dt);
    this.sim.advance(dt);
    this.telemetryTimer += dt;
    if (this.telemetryTimer >= 0.1) {
      this.telemetryTimer = 0;
      this.emitTelemetry();
    }
  };

  private emitTelemetry(): void {
    if (!this.onTelemetry) return;
    const sim = this.sim;
    let meanE = 0;
    for (let i = 0; i < N; i++) meanE += sim.excitation[i];
    meanE /= N;
    const energy = sim.energy;
    this.onTelemetry({
      mode: sim.mode,
      gesture: sim.gesture,
      energy,
      energyPct: Math.round(energy * 100),
      latched: sim.latched,
      burstKind: sim.burstKind,
      flowBlend: sim.flowBlend,
      chaosBlend: sim.chaosBlend,
      treeBlend: sim.treeBlend,
      christmas: sim.christmas,
      fps: Math.round(this.fpsEma),
      meanExcitation: meanE,
      quality: 2,
      trackerBackend: this.trackerBackend,
    });
  }
}
