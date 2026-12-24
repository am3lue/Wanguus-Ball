// OrbEngine: owns the single requestAnimationFrame loop, Three.js scene,
// post-processing, instanced ball rendering, trails, halo and shockwave.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  N, R0, BALL_RADIUS, CSS_PX_PER_MM, FIT_LANDING, FIT_PLAY, BLAST_DURATION,
} from './constants';
import type { Gesture, Mode, BurstKind } from './constants';
import { Sim } from './sim';
import { buildColorLut, sampleLut } from './color';
import {
  createOrbMaterial, createSwordMaterial, createHaloMaterial, createShockwaveMaterial, createTrailMaterial,
} from './materials';
import { createSwordGeometry } from './sword';
import { treePalette, XMAS_HALO_GOLD, XMAS_NIGHT_RGB } from './xmas';
import { mulberry32 } from './fibonacci';
import { TreeScene } from './treeScene';

export type View = 'landing' | 'play';

export interface AnchorRect {
  x: number; // CSS px, left
  y: number; // CSS px, top
  width: number;
  height: number;
}

export interface EngineTelemetry {
  mode: Mode;
  gesture: Gesture;
  energy: number;
  energyPct: number;
  latched: boolean;
  burstKind: BurstKind;
  flowBlend: number;
  chaosBlend: number;
  treeBlend: number;
  christmas: boolean;
  fps: number;
  meanExcitation: number;
  quality: number;
  trackerBackend?: string;
}

export interface EngineOptions {
  onTelemetry?: (t: EngineTelemetry) => void;
  onContextLost?: () => void;
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export class OrbEngine {
  readonly sim = new Sim();
  readonly lut = buildColorLut();

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly mesh: THREE.InstancedMesh;
  private readonly swords: THREE.InstancedMesh;
  private readonly colorAttr: THREE.InstancedBufferAttribute;
  private readonly energyAttr: THREE.InstancedBufferAttribute;
  private readonly depthAttr: THREE.InstancedBufferAttribute;
  private readonly crowdAttr: THREE.InstancedBufferAttribute;
  private readonly trails: THREE.LineSegments;
  private readonly trailPos: Float32Array;
  private readonly trailCol: Float32Array;
  private readonly halo: THREE.Mesh;
  private readonly haloMat: THREE.ShaderMaterial;
  private readonly ring: THREE.Mesh;
  private readonly ringMat: THREE.ShaderMaterial;
  private readonly treeScene: TreeScene;

  private raf = 0;
  private last = 0;
  private running = false;
  private disposed = false;
  private paused = false;
  private reducedMotion = false;
  private contextLost = false;
  private view: View = 'landing';
  private anchor: AnchorRect = { x: 0, y: 0, width: 400, height: 400 };
  private anchorSet = false;

  // viewport & camera state
  private width = 0;
  private height = 0;
  private dprCap = 2;
  private effectiveDpr = 2;
  private quality = 0;
  private frameMsEma = 16.7;
  private slowFrames = 0;
  private pxPerMm = 3.0;
  private basePx = 3.0;
  private zoom = 1;
  private curAx = 0;
  private curAy = 0;
  private cameraInit = false;

  // cursor smoothing (world mm relative to orb centre)
  private cursorNX = 0;
  private cursorNY = 0;
  private curX = 0;
  private curY = 0;
  private curVX = 0;
  private curVY = 0;
  private cursorInit = false;

  // telemetry
  private telemetryTimer = 0;
  private fpsEma = 60;
  private onTelemetry?: (t: EngineTelemetry) => void;
  private onContextLost?: () => void;
  private trackerBackend: string | undefined;
  private resizeObserver: ResizeObserver | null = null;
  private time = 0;
  private xmasSky = 0;

  // camera orbit / zoom (drag to rotate, scroll to zoom)
  private orbitAngle = 0;

  // scratch
  private readonly tmpColor = new Float32Array(3);
  private readonly treeColor = new Float32Array(3);
  private readonly meanColor = new Float32Array(3);
  private readonly clearColor = new THREE.Color(0, 0, 0);

  // spatial hash for packed-neighbour shading (cell size in mm)
  private static readonly CROWD_CELL = 9;
  private readonly crowdHead = new Int32Array(2048);
  private readonly crowdNext = new Int32Array(N);
  private readonly crowdCX = new Int16Array(N);
  private readonly crowdCY = new Int16Array(N);
  private readonly crowdCZ = new Int16Array(N);
  private readonly crowdCount = new Uint16Array(N);
  private readonly crowdOut = new Float32Array(N);

  constructor(canvas: HTMLCanvasElement, opts: EngineOptions = {}) {
    this.canvas = canvas;
    this.onTelemetry = opts.onTelemetry;
    this.onContextLost = opts.onContextLost;
    this.dprCap =
      typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 1.5 : 2;
    this.effectiveDpr = Math.min(window.devicePixelRatio || 1, this.dprCap);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(this.effectiveDpr);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 600);
    this.camera.position.set(0, 0, 100);
    this.camera.lookAt(0, 0, 0);

    // --- instanced balls
    const geometry = new THREE.SphereGeometry(BALL_RADIUS, 16, 12);
    this.colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    this.colorAttr.setUsage(THREE.DynamicDrawUsage);
    this.energyAttr = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
    this.energyAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aColor', this.colorAttr);
    geometry.setAttribute('aEnergy', this.energyAttr);

    // Per-ball glass character: slight, fixed variation in roughness and tint
    // so no two balls look identical even before their spin separates them.
    const roughArr = new Float32Array(N);
    const tintArr = new Float32Array(N);
    const glassRnd = mulberry32(0x91a55b01);
    for (let i = 0; i < N; i++) {
      roughArr[i] = 0.10 + 0.42 * glassRnd();
      tintArr[i] = glassRnd();
    }
    const roughAttr = new THREE.InstancedBufferAttribute(roughArr, 1);
    const tintAttr = new THREE.InstancedBufferAttribute(tintArr, 1);
    this.depthAttr = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
    this.depthAttr.setUsage(THREE.DynamicDrawUsage);
    this.crowdAttr = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
    this.crowdAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aRough', roughAttr);
    geometry.setAttribute('aTint', tintAttr);
    geometry.setAttribute('aDepth', this.depthAttr);
    geometry.setAttribute('aCrowd', this.crowdAttr);

    const orbMaterial = createOrbMaterial();
    this.mesh = new THREE.InstancedMesh(geometry, orbMaterial, N);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.scene.add(this.mesh);

    // --- instanced swords (blast morph); hidden until a blast transforms the balls
    const swordGeo = createSwordGeometry();
    swordGeo.setAttribute('aColor', this.colorAttr);
    swordGeo.setAttribute('aEnergy', this.energyAttr);
    this.swords = new THREE.InstancedMesh(swordGeo, createSwordMaterial(), N);
    this.swords.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.swords.frustumCulled = false;
    this.swords.matrixAutoUpdate = false;
    this.swords.visible = false;
    this.scene.add(this.swords);

    // --- trails
    this.trailPos = new Float32Array(N * 2 * 3);
    this.trailCol = new Float32Array(N * 2 * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3).setUsage(THREE.DynamicDrawUsage));
    trailGeo.setAttribute('color', new THREE.BufferAttribute(this.trailCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.trails = new THREE.LineSegments(trailGeo, createTrailMaterial());
    this.trails.frustumCulled = false;
    this.trails.visible = false;
    this.trails.renderOrder = 1;
    this.scene.add(this.trails);

    // --- halo (drawn first, additive)
    this.haloMat = createHaloMaterial();
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.haloMat);
    this.halo.position.set(0, 0, -30);
    this.halo.renderOrder = -2;
    this.halo.frustumCulled = false;
    this.scene.add(this.halo);

    // --- shockwave ring
    this.ringMat = createShockwaveMaterial();
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.ringMat);
    this.ring.position.set(0, 0, 20);
    this.ring.renderOrder = 2;
    this.ring.visible = false;
    this.ring.frustumCulled = false;
    this.scene.add(this.ring);

    // --- Christmas tree scenery (needle sprigs, bark trunk, star, snow floor)
    this.treeScene = new TreeScene();
    this.scene.add(this.treeScene.group);

    // --- post-processing
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1024, 1024), 0.8, 0.55, 0.86);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    // --- listeners
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    window.addEventListener('resize', this.onWindowResize);
    document.addEventListener('visibilitychange', this.onVisibility);
    canvas.addEventListener('webglcontextlost', this.onWebglLost as EventListener);
    canvas.addEventListener('webglcontextrestored', this.onWebglRestored);

    this.resize();
    this.pxPerMm = this.basePx;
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
    if (this.onTelemetry) this.emitTelemetry();
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    this.sim.spinScale = reduced ? 0.3 : 1;
    this.sim.orbitCap = reduced ? 0.5 : 10;
  }

  setView(view: View): void {
    if (this.view === view) return;
    this.view = view;
    // Re-centre immediately for the new view instead of gliding over from the
    // previous layout (which may have been scrolled far off-screen).
    this.cameraInit = false;
  }

  setAnchorRect(rect: AnchorRect): void {
    this.anchor = rect;
    this.anchorSet = true;
    if (!this.cameraInit) {
      // snap first frame so the orb never flies in from (0,0)
      this.snapCameraTargets();
    }
  }

  /** Cursor in normalized stage coordinates [-1, 1], +x right, +y up. */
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

  /** Advance simulation deterministically (tests). */
  stepForTest(dt: number, steps: number): void {
    for (let i = 0; i < steps; i++) this.sim.advance(dt);
  }

  getPxPerMm(): number {
    return this.pxPerMm;
  }
  getZoom(): number {
    return this.zoom;
  }
  getCameraOrbit(): number {
    return this.orbitAngle;
  }

  /** Rotate the camera around the world origin (radians, +yaw). Used by drag. */
  setCameraOrbit(angle: number): void {
    const TAU = Math.PI * 2;
    this.orbitAngle = ((angle % TAU) + TAU) % TAU;
  }

  /** Zoom factor applied to px-per-mm. 1 = default. Used by scroll/pinch. */
  setZoom(z: number): void {
    this.zoom = Math.max(0.45, Math.min(2.6, z));
  }

  /** Override the Christmas formation: 'tree' / 'sphere' / null (default). */
  setFormation(f: 'tree' | 'sphere' | null): void {
    this.sim.setFormation(f);
  }
  getFormation(): 'tree' | 'sphere' | null {
    return this.sim.getFormation();
  }
  getRenderInfo(): { calls: number; triangles: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.onWindowResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas.removeEventListener('webglcontextlost', this.onWebglLost as EventListener);
    this.canvas.removeEventListener('webglcontextrestored', this.onWebglRestored);
    this.treeScene.dispose();
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
    this.composer.dispose();
    this.renderer.dispose();
  }

  // ------------------------------------------------------------- listeners
  private onWindowResize = (): void => {
    this.resize();
  };

  private onVisibility = (): void => {
    if (!document.hidden) this.last = performance.now();
  };

  private onWebglLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.onContextLost?.();
  };

  private onWebglRestored = (): void => {
    this.contextLost = false;
    this.last = performance.now();
  };

  private resize(): void {
    const w = Math.max(1, Math.round(this.canvas.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.round(this.canvas.clientHeight || window.innerHeight));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.effectiveDpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.effectiveDpr);
    this.composer.setSize(w, h);
  }

  private applyQuality(level: number): void {
    if (level === this.quality) return;
    this.quality = level;
    const base = Math.min(window.devicePixelRatio || 1, this.dprCap);
    this.effectiveDpr = level >= 1 ? Math.min(base, 1.25) : base;
    this.renderer.setPixelRatio(this.effectiveDpr);
    this.composer.setPixelRatio(this.effectiveDpr);
    this.composer.setSize(this.width, this.height);
  }

  // ------------------------------------------------------------- camera math
  private targetPxPerMm(): number {
    if (this.view === 'landing') {
      const rect = this.anchor;
      const minSide = Math.max(1, Math.min(rect.width, rect.height));
      return Math.min(CSS_PX_PER_MM, (FIT_LANDING * minSide) / 108);
    }
    return Math.min(CSS_PX_PER_MM, (FIT_PLAY * Math.min(this.width, this.height)) / 108);
  }

  private snapCameraTargets(): void {
    if (this.view === 'landing' && this.anchorSet) {
      this.curAx = this.anchor.x + this.anchor.width / 2;
      this.curAy = this.anchor.y + this.anchor.height / 2;
    } else {
      this.curAx = this.width / 2;
      this.curAy = this.height / 2;
    }
    this.basePx = this.targetPxPerMm();
    this.pxPerMm = this.basePx * this.zoom;
    this.cameraInit = true;
  }

  private updateCamera(dt: number): void {
    if (!this.cameraInit) this.snapCameraTargets();
    let tax: number, tay: number;
    if (this.view === 'landing' && this.anchorSet) {
      tax = this.anchor.x + this.anchor.width / 2;
      tay = this.anchor.y + this.anchor.height / 2;
    } else {
      tax = this.width / 2;
      tay = this.height / 2;
    }
    const tpx = this.targetPxPerMm();
    const kA = 1 - Math.exp(-dt / 0.22);
    this.curAx += (tax - this.curAx) * kA;
    this.curAy += (tay - this.curAy) * kA;
    if (this.view === 'landing') {
      // Landing size follows its measured DOM slot exactly (no slow "breathing" on layout changes).
      this.basePx = tpx;
    } else {
      const kP = 1 - Math.exp(-dt / 0.25);
      this.basePx += (tpx - this.basePx) * kP;
    }

    // burst zoom-out
    const blasting =
      !this.reducedMotion && this.sim.mode === 'BURST' && this.sim.burstKind === 'BLAST';
    const zoomTarget = blasting ? (this.width < 640 ? 0.78 : 0.88) : 1;
    const tauZ = zoomTarget < this.zoom ? 0.1 : 0.35;
    this.zoom += (zoomTarget - this.zoom) * (1 - Math.exp(-dt / tauZ));
    this.pxPerMm = this.basePx * this.zoom;

    const px = Math.max(1e-4, this.pxPerMm);
    const W = this.width, H = this.height;
    this.camera.left = -W / (2 * px);
    this.camera.right = W / (2 * px);
    this.camera.top = H / (2 * px);
    this.camera.bottom = -H / (2 * px);
    // Base camera position centred on the view anchor.
    let cx = (W / 2 - this.curAx) / px;
    let cy = (this.curAy - H / 2) / px;
    // Drag orbit: rotate the camera position around the world origin so the
    // tree can be viewed from any yaw while staying orthographic.
    if (this.orbitAngle !== 0) {
      const ca = Math.cos(this.orbitAngle);
      const sa = Math.sin(this.orbitAngle);
      const rx = cx * ca - cy * sa;
      const ry = cx * sa + cy * ca;
      cx = rx;
      cy = ry;
    }
    this.camera.position.x = cx;
    this.camera.position.y = cy;
    this.camera.position.z = 100;
    this.camera.updateProjectionMatrix();

    // In play, balls may travel across the whole viewport (box bounds in world
    // mm). On the landing page they stay in a compact sphere around the slot.
    const halfWmm = Math.min(this.curAx, W - this.curAx) / px;
    const halfHmm = Math.min(this.curAy, H - this.curAy) / px;
    if (this.view === 'play') {
      this.sim.setBounds(130);
      this.sim.setScreenBounds(Math.max(30, halfWmm - 4), Math.max(30, halfHmm - 4));
    } else {
      this.sim.setScreenBounds(0, 0);
      this.sim.setBounds(130);
    }
  }

  private updateCursor(dt: number): void {
    const px = Math.max(1e-4, this.pxPerMm);
    const halfWmm = this.width / (2 * px);
    const halfHmm = this.height / (2 * px);
    // Play maps the cursor across the full viewport (independently per axis);
    // landing keeps the tighter circular reach.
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
      const vxRaw = clamp((nx - this.curX) / step, -1400, 1400);
      const vyRaw = clamp((ny - this.curY) / step, -1400, 1400);
      const kv = 1 - Math.exp(-dt / 0.06);
      this.curVX += (vxRaw - this.curVX) * kv;
      this.curVY += (vyRaw - this.curVY) * kv;
      this.curX = nx;
      this.curY = ny;
    }
    this.sim.setCursor(this.curX, this.curY, this.curVX, this.curVY);
  }

  // ------------------------------------------------------------- frame loop
  private frame = (now: number): void => {
    if (!this.running || this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);

    const rawMs = now - this.last;
    this.last = now;
    const dtMs = clamp(Number.isFinite(rawMs) ? rawMs : 16.7, 0, 50);
    const dt = dtMs / 1000;

    if (this.contextLost) return;

    if (this.paused) {
      this.composer.render();
      return;
    }

    // frame-time measurement (ignore absurd first frames)
    if (dtMs > 0.5) {
      const inst = 1000 / dtMs;
      this.fpsEma += (inst - this.fpsEma) * 0.05;
      this.frameMsEma += (dtMs - this.frameMsEma) * 0.04;
      if (this.frameMsEma > 22) this.slowFrames++;
      else this.slowFrames = Math.max(0, this.slowFrames - 2);
      if (this.slowFrames > 90) {
        if (this.quality === 0 && this.frameMsEma > 22) this.applyQuality(1);
        else if (this.quality === 1 && this.frameMsEma > 30) this.applyQuality(2);
        this.slowFrames = 0;
      }
    }

    this.time += dt;
    this.updateCamera(dt);
    this.updateCursor(dt);
    this.sim.advance(dt);
    this.updateScene(dt);
    this.composer.render();

    this.telemetryTimer += dt;
    if (this.telemetryTimer >= 0.1) {
      this.telemetryTimer = 0;
      this.emitTelemetry();
    }
  };

  private updateScene(dt: number): void {
    const sim = this.sim;
    const lut = this.lut.table;
    const world = sim.worldPos;
    const ex = sim.excitation;
    const spinQ = sim.spinQ;
    const matrices = this.mesh.instanceMatrix.array as Float32Array;
    const colors = this.colorAttr.array as Float32Array;
    const energies = this.energyAttr.array as Float32Array;
    const depths = this.depthAttr.array as Float32Array;
    const crowds = this.crowdAttr.array as Float32Array;
    this.computeCrowding(world);
    const crowdOut = this.crowdOut;
    const swordBlend = clamp(sim.swordBlend, 0, 1);
    const treeBlend = clamp(sim.treeBlend, 0, 1);
    const paletteTime = this.reducedMotion ? 0 : this.time;
    const ballScale = 1 - clamp(swordBlend * 1.4, 0, 1);
    const showSwords = swordBlend > 0.01;
    this.mesh.visible = ballScale > 0.001;

    let meanE = 0;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3, i4 = i * 4, m = i * 16;
      const qx = spinQ[i4], qy = spinQ[i4 + 1], qz = spinQ[i4 + 2], qw = spinQ[i4 + 3];
      // rotation matrix from quaternion (column-major), scaled by ballScale
      const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
      const xx = qx * x2, xy = qx * y2, xz = qx * z2;
      const yy = qy * y2, yz = qy * z2, zz = qz * z2;
      const wx = qw * x2, wy = qw * y2, wz = qw * z2;
      matrices[m] = (1 - (yy + zz)) * ballScale;
      matrices[m + 1] = (xy + wz) * ballScale;
      matrices[m + 2] = (xz - wy) * ballScale;
      matrices[m + 3] = 0;
      matrices[m + 4] = (xy - wz) * ballScale;
      matrices[m + 5] = (1 - (xx + zz)) * ballScale;
      matrices[m + 6] = (yz + wx) * ballScale;
      matrices[m + 7] = 0;
      matrices[m + 8] = (xz + wy) * ballScale;
      matrices[m + 9] = (yz - wx) * ballScale;
      matrices[m + 10] = (1 - (xx + yy)) * ballScale;
      matrices[m + 11] = 0;
      matrices[m + 12] = world[i3];
      matrices[m + 13] = world[i3 + 1];
      matrices[m + 14] = world[i3 + 2];
      matrices[m + 15] = 1;

      const e = ex[i];
      meanE += e;
      // Fake depth (z toward the camera = 1) and packed-neighbour shading.
      depths[i] = clamp((world[i3 + 2] + 62) / 124, 0, 1);
      crowds[i] = crowdOut[i];
      // While morphed into swords, blend the palette toward saturated gold →
      // ember (skipping the warm-white top stop) so the blades keep their
      // shape and colour against the bloom.
      const swordE = 0.66 + 0.26 * e;
      sampleLut(lut, e + (swordE - e) * swordBlend, colors, i3);
      let energy = e;
      if (treeBlend > 0.001) {
        const treeE = treePalette(sim.treeKind[i], sim.treeTint[i], sim.phase[i], paletteTime, this.treeColor, 0);
        colors[i3] += (this.treeColor[0] - colors[i3]) * treeBlend;
        colors[i3 + 1] += (this.treeColor[1] - colors[i3 + 1]) * treeBlend;
        colors[i3 + 2] += (this.treeColor[2] - colors[i3 + 2]) * treeBlend;
        energy += (treeE - energy) * treeBlend;
      }
      energies[i] = energy;
    }
    meanE /= N;
    this.mesh.instanceMatrix.needsUpdate = true;

    // The backdrop shifts from pure black to a deep midnight-blue sky once the
    // charged blast resolves into Christmas (and stays there through chaos
    // until the simulation is reset).
    const skyTarget = sim.christmas ? 1 : 0;
    this.xmasSky += (skyTarget - this.xmasSky) * (1 - Math.exp(-dt / 0.7));
    if (skyTarget === 0 && this.xmasSky < 1e-4) this.xmasSky = 0;
    this.clearColor.setRGB(
      XMAS_NIGHT_RGB[0] * this.xmasSky,
      XMAS_NIGHT_RGB[1] * this.xmasSky,
      XMAS_NIGHT_RGB[2] * this.xmasSky,
    );
    this.renderer.setClearColor(this.clearColor, 1);

    // ---- swords: during a blast every ball becomes a blade flying tip-first
    this.swords.visible = showSwords;
    if (showSwords) {
      const sw = this.swords.instanceMatrix.array as Float32Array;
      const wv = sim.worldVel;
      const xi = sim.xi;
      const spinSpeed = sim.spinSpeed;
      const phase = sim.phase;
      for (let i = 0; i < N; i++) {
        const i3 = i * 3, m = i * 16;
        let vx = wv[i3], vy = wv[i3 + 1], vz = wv[i3 + 2];
        let vl = Math.hypot(vx, vy, vz);
        if (vl < 1e-3) {
          vx = world[i3]; vy = world[i3 + 1]; vz = world[i3 + 2];
          vl = Math.hypot(vx, vy, vz) || 1;
        }
        // blade axis (geometry +Y)
        const ux = vx / vl, uy = vy / vl, uz = vz / vl;
        // right = normalize(cross(ref, up)); forward = cross(right, up)
        let rx: number, ry: number, rz: number;
        if (Math.abs(uy) < 0.92) {
          rx = uz; ry = 0; rz = -ux;
        } else {
          rx = 0; ry = -uz; rz = uy;
        }
        const rl = Math.hypot(rx, ry, rz) || 1;
        rx /= rl; ry /= rl; rz /= rl;
        const fx = ry * uz - rz * uy;
        const fy = rz * ux - rx * uz;
        const fz = rx * uy - ry * ux;
        // roll around the blade axis so guards catch the light differently
        const roll = this.time * (1.5 + 2.5 * spinSpeed[i]) + phase[i] * 3.0;
        const cr = Math.cos(roll), sr = Math.sin(roll);
        const r2x = rx * cr + fx * sr, r2y = ry * cr + fy * sr, r2z = rz * cr + fz * sr;
        const f2x = fx * cr - rx * sr, f2y = fy * cr - ry * sr, f2z = fz * cr - rz * sr;
        const s = swordBlend * (10.2 + 2.2 * xi[i]);
        sw[m] = r2x * s; sw[m + 1] = r2y * s; sw[m + 2] = r2z * s; sw[m + 3] = 0;
        sw[m + 4] = ux * s; sw[m + 5] = uy * s; sw[m + 6] = uz * s; sw[m + 7] = 0;
        sw[m + 8] = f2x * s; sw[m + 9] = f2y * s; sw[m + 10] = f2z * s; sw[m + 11] = 0;
        sw[m + 12] = world[i3]; sw[m + 13] = world[i3 + 1]; sw[m + 14] = world[i3 + 2]; sw[m + 15] = 1;
      }
      this.swords.instanceMatrix.needsUpdate = true;
    }
    this.colorAttr.needsUpdate = true;
    this.energyAttr.needsUpdate = true;
    this.depthAttr.needsUpdate = true;
    this.crowdAttr.needsUpdate = true;

    // ---- trails
    const showTrails = !this.reducedMotion && meanE > 0.012 && this.quality < 2 && treeBlend < 0.5;
    this.trails.visible = showTrails;
    if (showTrails) {
      const wp = world;
      const wv = sim.worldVel;
      const tp = this.trailPos;
      const tc = this.trailCol;
      const tau = 0.045;
      for (let i = 0; i < N; i++) {
        const i3 = i * 3, p6 = i * 6;
        const e = ex[i];
        let vx = wv[i3] * tau, vy = wv[i3 + 1] * tau, vz = wv[i3 + 2] * tau;
        const l = Math.hypot(vx, vy, vz);
        if (l > 32) { const s = 32 / l; vx *= s; vy *= s; vz *= s; }
        tp[p6] = wp[i3]; tp[p6 + 1] = wp[i3 + 1]; tp[p6 + 2] = wp[i3 + 2];
        tp[p6 + 3] = wp[i3] - vx; tp[p6 + 4] = wp[i3 + 1] - vy; tp[p6 + 5] = wp[i3 + 2] - vz;
        const a = e > 0.03 ? e * e * 0.55 : 0;
        tc[p6] = colors[i3] * a; tc[p6 + 1] = colors[i3 + 1] * a; tc[p6 + 2] = colors[i3 + 2] * a;
        tc[p6 + 3] = 0; tc[p6 + 4] = 0; tc[p6 + 5] = 0;
      }
      (this.trails.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.trails.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }

    // ---- halo
    sampleLut(lut, clamp(meanE * 1.15, 0, 1), this.meanColor, 0);
    if (treeBlend > 0.001) {
      this.meanColor[0] += (XMAS_HALO_GOLD[0] - this.meanColor[0]) * treeBlend * 0.85;
      this.meanColor[1] += (XMAS_HALO_GOLD[1] - this.meanColor[1]) * treeBlend * 0.85;
      this.meanColor[2] += (XMAS_HALO_GOLD[2] - this.meanColor[2]) * treeBlend * 0.85;
    }
    const charge = sim.energy;
    this.haloMat.uniforms.uColor.value.setRGB(
      this.meanColor[0],
      this.meanColor[1],
      this.meanColor[2],
    );
    let intensity: number;
    if (this.reducedMotion) {
      intensity = 0.1 + 0.22 * meanE + 0.12 * charge;
    } else {
      const pulse = sim.latched
        ? 0.1 * Math.sin(this.time * 7.5)
        : sim.mode === 'CHARGE'
          ? 0.06 * Math.sin(this.time * 10.0)
          : 0;
      intensity = 0.16 + 0.5 * meanE + 0.24 * charge + pulse;
    }
    // Pull the central halo back during a sword blast so the flying blades and
    // shockwave stay legible instead of dissolving into one white bloom.
    intensity *= 1 - 0.9 * swordBlend;
    // Chaos scatters the whole cloud across the screen; pull the central halo
    // back so the balls' own colours read against the midnight sky instead of
    // washing into one bright fog.
    intensity *= 1 - 0.72 * sim.chaosBlend;
    // Warm, quiet Christmas glow behind the tree while it stands.
    if (treeBlend > 0.001) {
      const treeGlow = this.reducedMotion ? 0.12 : 0.12 + 0.02 * Math.sin(this.time * 1.8);
      intensity = intensity * (1 - treeBlend * 0.75) + treeGlow * treeBlend;
    }
    this.haloMat.uniforms.uIntensity.value = intensity;
    // Keep the halo generous on flow but restrained at full charge so the
    // individual balls stay legible inside the blazing sphere.
    const haloSize = 2.9 * sim.R * (1 + 0.16 * charge + 0.1 * meanE);
    this.halo.scale.set(haloSize, haloSize, 1);

    // ---- shockwave
    const blasting = sim.mode === 'BURST' && sim.burstKind === 'BLAST' && !this.reducedMotion;
    this.ring.visible = blasting;
    if (blasting) {
      const progress = clamp(1 - sim.burstTimer / BLAST_DURATION, 0, 1);
      const ease = 1 - Math.pow(1 - progress, 3);
      const rBound = sim.R_bound;
      const halfSize = 1.1 * rBound;
      const ringWorld = R0 * 0.92 + (1.04 * rBound - R0 * 0.92) * ease;
      sampleLut(lut, 0.84, this.tmpColor, 0);
      this.ringMat.uniforms.uColor.value.setRGB(
        this.tmpColor[0],
        this.tmpColor[1],
        this.tmpColor[2],
      );
      this.ringMat.uniforms.uRing.value = (0.5 * ringWorld) / halfSize;
      this.ringMat.uniforms.uThickness.value = (0.5 * (6.5 - 4.5 * progress)) / halfSize;
      this.ringMat.uniforms.uAlpha.value = Math.pow(1 - progress, 2.2);
      this.ring.scale.set(halfSize * 2, halfSize * 2, 1);
    }

    // ---- bloom
    const baseStrength = this.view === 'landing' ? 0.55 : 0.78;
    let strength = baseStrength + 0.14 * charge;
    if (blasting) {
      const progress = clamp(1 - sim.burstTimer / BLAST_DURATION, 0, 1);
      const eRel = clamp(sim.blastTint / 0.55, 0, 1);
      strength *= 1 + 0.28 * eRel * (1 - progress) * (1 - progress);
    }
    // Chaos scatters a thousand bright points over the whole screen; ease the
    // bloom so their individual colours (and the dark sky) stay readable.
    // The tree's body balls are matte foliage, not emitters: pull bloom back
    // harder there so only the fairy lights and highlights glow, never a
    // washed-out green fog.
    strength *= (1 - 0.65 * sim.chaosBlend) * (1 - 0.55 * swordBlend) * (1 - 0.42 * treeBlend);
    this.bloom.strength = this.reducedMotion ? Math.min(strength, 0.22) : strength;
    this.bloom.enabled = this.quality < 2;

    // ---- tree scenery: needles, bark trunk, gold star + flare, snow floor
    this.treeScene.update(sim, this.xmasSky, paletteTime, dt);
  }

  /**
   * Count each ball's neighbours within one 9 mm cell and map that to a soft
   * shading value in [0,1]. Tightly packed regions (charged shell, tree
   * foliage) darken slightly, giving depth and separation for free.
   */
  private computeCrowding(world: Float32Array): void {
    const CELL = OrbEngine.CROWD_CELL;
    const inv = 1 / CELL;
    const head = this.crowdHead;
    const next = this.crowdNext;
    const cxA = this.crowdCX, cyA = this.crowdCY, czA = this.crowdCZ;
    const counts = this.crowdCount;
    head.fill(-1);
    counts.fill(0);
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const cx = Math.floor(world[i3] * inv) + 1024;
      const cy = Math.floor(world[i3 + 1] * inv) + 1024;
      const cz = Math.floor(world[i3 + 2] * inv) + 1024;
      cxA[i] = cx; cyA[i] = cy; czA[i] = cz;
      const h = ((cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791)) & 2047;
      next[i] = head[h];
      head[h] = i;
    }
    const cutoff2 = CELL * CELL;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const cx = cxA[i], cy = cyA[i], cz = czA[i];
      const xi = world[i3], yi = world[i3 + 1], zi = world[i3 + 2];
      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx, ny = cy + dy, nz = cz + dz;
            let j = head[((nx * 73856093) ^ (ny * 19349663) ^ (nz * 83492791)) & 2047];
            while (j !== -1) {
              if (j > i && cxA[j] === nx && cyA[j] === ny && czA[j] === nz) {
                const j3 = j * 3;
                const rx = xi - world[j3], ry = yi - world[j3 + 1], rz = zi - world[j3 + 2];
                if (rx * rx + ry * ry + rz * rz < cutoff2) {
                  counts[i]++;
                  counts[j]++;
                }
              }
              j = next[j];
            }
          }
        }
      }
    }
    const out = this.crowdOut;
    for (let i = 0; i < N; i++) {
      out[i] = clamp((counts[i] - 5) / 12, 0, 1);
    }
  }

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
      quality: this.quality,
      trackerBackend: this.trackerBackend,
    });
  }
}
