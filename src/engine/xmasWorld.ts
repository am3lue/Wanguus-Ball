// Canvas 2D immersive Christmas overlay.
// Renders a star field, collectible falling snowflakes, collectible festive
// objects and particle bursts on top of the WebGL scene. All assets are drawn
// procedurally — no external textures. Hit-tests pointer taps for collection.
//
// Mounted by App when the Christmas tree is up; unmounted when the sim resets.

import * as THREE from 'three';
import { mulberry32 } from './fibonacci';
import {
  collectionStore,
  type CollectedItem,
  type CollectibleType,
  type SnowRarity,
} from '../state/collection';

type Phase = 'tree' | 'sphere' | 'chaos';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Procedural sprite helpers (Canvas 2D offscreen canvases reused every frame)
// ---------------------------------------------------------------------------

const offscreen = (w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  return c;
};

// Snowflake sprite: six-pointed ice crystal with soft glow.
const snowSprite = (size: number, color: string): HTMLCanvasElement =>
  offscreen(size * 2, size * 2, (ctx) => {
    const r = size;
    ctx.translate(r, r);
    // glow
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.6);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
    grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.35)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.6, 0, TAU);
    ctx.fill();
    // crystal arms
    ctx.strokeStyle = color;
    ctx.lineWidth = size * 0.18;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
      // side branches
      for (const side of [-1, 1]) {
        const ba = a + side * 0.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55);
        ctx.lineTo(
          Math.cos(ba) * r * 0.85,
          Math.sin(ba) * r * 0.85,
        );
        ctx.stroke();
      }
    }
  });

// Rare snowflake tints.
const RARE_COLORS: Record<SnowRarity, string> = {
  common: '#e8f4fd',
  uncommon: '#cfe8ff',
  rare: '#ffe066',
  legendary: '#b3e5ff',
};

// Present sprite: gift box with ribbon.
const presentSprite = (size: number): HTMLCanvasElement =>
  offscreen(size * 2, size * 2, (ctx) => {
    const r = size;
    ctx.translate(r, r);
    const box = r * 0.72;
    // box body
    ctx.fillStyle = '#d00000';
    ctx.fillRect(-box, -box, box * 2, box * 2);
    // lid highlight
    ctx.fillStyle = '#ff4d4d';
    ctx.fillRect(-box, -box, box * 2, box * 0.18);
    // ribbon vertical
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(-box * 0.12, -box, box * 0.24, box * 2);
    // ribbon horizontal
    ctx.fillRect(-box, -box * 0.12, box * 2, box * 0.24);
    // bow knot
    ctx.beginPath();
    ctx.arc(0, 0, box * 0.3, 0, TAU);
    ctx.fill();
  });

// Golden star sprite.
const starSprite = (size: number): HTMLCanvasElement =>
  offscreen(size * 2, size * 2, (ctx) => {
    const r = size;
    ctx.translate(r, r);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const outer = (Math.PI / 2) + (i * TAU) / 5;
      const inner = outer + Math.PI / 5;
      const ox = Math.cos(outer) * r * 0.75;
      const oy = Math.sin(outer) * r * 0.75;
      const ix = Math.cos(inner) * r * 0.32;
      const iy = Math.sin(inner) * r * 0.32;
      if (i === 0) ctx.moveTo(ox, oy);
      else ctx.lineTo(ox, oy);
      ctx.lineTo(ix, iy);
    }
    ctx.closePath();
    ctx.fill();
    // glow
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.3);
    grad.addColorStop(0, 'rgba(255, 240, 150, 0.6)');
    grad.addColorStop(1, 'rgba(255, 240, 150, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.3, 0, TAU);
    ctx.fill();
  });

// Bell sprite.
const bellSprite = (size: number): HTMLCanvasElement =>
  offscreen(size * 2, size * 2, (ctx) => {
    const r = size;
    ctx.translate(r, r);
    ctx.fillStyle = '#e5c85a';
    ctx.beginPath();
    ctx.arc(0, -r * 0.2, r * 0.5, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, r * 0.35);
    ctx.lineTo(-r * 0.55, r * 0.75);
    ctx.quadraticCurveTo(0, r * 0.95, r * 0.55, r * 0.75);
    ctx.lineTo(r * 0.55, r * 0.35);
    ctx.fill();
    // clapper
    ctx.fillStyle = '#b89238';
    ctx.beginPath();
    ctx.arc(0, r * 0.62, r * 0.12, 0, TAU);
    ctx.fill();
  });

// Miniature tree sprite.
const miniTreeSprite = (size: number): HTMLCanvasElement =>
  offscreen(size * 2, size * 2, (ctx) => {
    const r = size;
    ctx.translate(r, r);
    ctx.fillStyle = '#2d6a4f';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.75);
    ctx.lineTo(-r * 0.65, r * 0.35);
    ctx.lineTo(0, r * 0.15);
    ctx.lineTo(r * 0.65, r * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#52b788';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(-r * 0.45, r * 0.15);
    ctx.lineTo(0, r * 0.05);
    ctx.lineTo(r * 0.45, r * 0.15);
    ctx.closePath();
    ctx.fill();
    // trunk
    ctx.fillStyle = '#8d6e63';
    ctx.fillRect(-r * 0.1, r * 0.35, r * 0.2, r * 0.45);
  });

// Santa sprite (hat).
const santaSprite = (size: number): HTMLCanvasElement =>
  offscreen(size * 2, size * 2, (ctx) => {
    const r = size;
    ctx.translate(r, r);
    // face
    ctx.fillStyle = '#f5cba7';
    ctx.beginPath();
    ctx.arc(0, r * 0.1, r * 0.5, 0, TAU);
    ctx.fill();
    // hat
    ctx.fillStyle = '#c00';
    ctx.beginPath();
    ctx.moveTo(-r * 0.6, -r * 0.1);
    ctx.lineTo(0, -r * 0.85);
    ctx.lineTo(r * 0.6, -r * 0.1);
    ctx.quadraticCurveTo(0, r * 0.05, -r * 0.6, -r * 0.1);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(0, -r * 0.85, r * 0.14, 0, TAU);
    ctx.fill();
    // beard
    ctx.beginPath();
    ctx.arc(0, r * 0.35, r * 0.5, 0, TAU);
    ctx.fill();
  });

// Magical particles sprite.
const particlesSprite = (size: number): HTMLCanvasElement =>
  offscreen(size * 2, size * 2, (ctx) => {
    const r = size;
    ctx.translate(r, r);
    const colors = ['#ffd166', '#2ee67a', '#5ce1ff', '#ff3b30'];
    const rnd = mulberry32(0x9a1b2c3d);
    for (let i = 0; i < 14; i++) {
      const a = rnd() * TAU;
      const rr = rnd() * r * 0.75;
      ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
      ctx.beginPath();
      ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr, rnd() * 1.5 + 0.5, 0, TAU);
      ctx.fill();
    }
  });

const spriteFor: Record<CollectibleType, (size: number) => HTMLCanvasElement> = {
  snowflake: (_: number) => snowSprite(12, '#e8f4fd'),
  present: presentSprite,
  star: starSprite,
  bell: bellSprite,
  tree: miniTreeSprite,
  santa: santaSprite,
  particles: particlesSprite,
};

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

interface Star {
  x: number;
  y: number;
  size: number;
  alpha: number;
  twinkle: number;
  phase: number;
  depth: number; // 0..1 parallax factor
}

interface Snowflake {
  x: number;
  y: number;
  z: number; // depth 0..1
  size: number;
  speed: number;
  drift: number;
  driftPhase: number;
  opacity: number;
  rarity: SnowRarity;
  angle: number;
  spin: number;
  collected: boolean;
}

interface Collectible {
  type: CollectibleType;
  rarity?: SnowRarity;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  angle: number;
  spin: number;
  life: number; // 0..1, 1 = freshly spawned
  maxLife: number;
  points: number;
  collected: boolean;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface Burst {
  x: number;
  y: number;
  particles: BurstParticle[];
}

export class XmasWorld {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private running = false;
  private disposed = false;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private time = 0;
  private paused = false;

  private stars: Star[] = [];
  private snow: Snowflake[] = [];
  private collectibles: Collectible[] = [];
  private bursts: Burst[] = [];

  // Spawn timers
  private collectibleTimer = 0;
  private snowSpawnTimer = 0;

  // Camera transform (drag rotation + zoom), mirrored from the engine.
  private orbitAngle = 0;
  private zoom = 1;
  private phase: Phase = 'tree';

  // Random stream for deterministic spawning.
  private rnd = mulberry32(0x5a17c0de);

  // Callback fired when items are collected.
  private onCollect?: (items: CollectedItem[], achievements: string[]) => void;

  // Pre-rendered sprites, keyed by size bucket.
  private spriteCache = new Map<string, HTMLCanvasElement>();

  constructor(canvas: HTMLCanvasElement, opts: { onCollect?: (items: CollectedItem[], ids: string[]) => void } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true })!;
    this.onCollect = opts.onCollect;
    this.buildStars();
    this.buildSnow();
    this.resize(canvas.clientWidth || 0, canvas.clientHeight || 0, window.devicePixelRatio || 1);
  }

  // ------------------------------------------------------------------ setup

  private buildStars(): void {
    this.rnd = mulberry32(0x5a17c0de);
    const count = 220;
    this.stars = Array.from({ length: count }, () => {
      const depth = this.rnd();
      return {
        x: this.rnd(),
        y: this.rnd(),
        size: 0.5 + this.rnd() * 1.5,
        alpha: 0.3 + this.rnd() * 0.7,
        twinkle: 0.4 + this.rnd() * 0.6,
        phase: this.rnd() * TAU,
        depth,
      };
    });
  }

  private buildSnow(): void {
    this.snow = [];
    const count = 70;
    for (let i = 0; i < count; i++) {
      this.spawnSnowflake();
    }
  }

  private spawnSnowflake(): void {
    const x = this.rnd();
    const y = -0.08 - this.rnd() * 0.15;
    const z = this.rnd(); // depth
    const size = 4 + z * 10;
    const speed = 0.6 + z * 1.4;
    // weighted rarity via the shared store
    const rarity = collectionStore.randomRarity(() => this.rnd());
    this.snow.push({
      x,
      y,
      z,
      size,
      speed,
      drift: (this.rnd() - 0.5) * 0.9,
      driftPhase: this.rnd() * TAU,
      opacity: 0.5 + z * 0.45,
      rarity,
      angle: this.rnd() * TAU,
      spin: (this.rnd() - 0.5) * 0.12,
      collected: false,
    });
  }

  // ------------------------------------------------------------------ lifecycle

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

  private last = 0;

  resize(w: number, h: number, devicePixelRatio: number): void {
    this.width = Math.max(1, Math.round(w));
    this.height = Math.max(1, Math.round(h));
    this.dpr = Math.max(1, Math.min(devicePixelRatio || 1, 2));
    this.canvas.width = this.width * this.dpr;
    this.canvas.height = this.height * this.dpr;
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  setPaused(p: boolean): void {
    if (this.paused === p) return;
    this.paused = p;
    if (!p) this.last = performance.now();
  }

  /** Mirror the engine's camera orbit so the overlay rotates with the view. */
  setCamera(angle: number, zoom: number): void {
    this.orbitAngle = angle;
    this.zoom = clamp(zoom, 0.5, 2);
  }

  setPhase(p: Phase): void {
    this.phase = p;
    // In chaos, snow drifts faster and collectibles spawn less.
    if (p === 'chaos') {
      this.snow.forEach((s) => { s.speed *= 1.15; });
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.spriteCache.clear();
  }

  // ------------------------------------------------------------------ input

  /** Pointer down at CSS px coords. Returns collected items. */
  pointerDown(clientX: number, clientY: number): CollectedItem[] {
    if (this.paused) return [];
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left) / this.zoom; // back out zoom for hit space
    const y = (clientY - rect.top) / this.zoom;
    // Convert screen px → world space of the overlay (0..1 range).
    const wx = x / this.width;
    const wy = y / this.height;

    const collected: CollectedItem[] = [];

    // Collect snowflakes (nearest within radius).
    const snowRadius = 22 / this.width; // relative radius
    let nearest: Snowflake | null = null;
    let nearestD = snowRadius;
    for (const s of this.snow) {
      if (s.collected) continue;
      const dx = s.x - wx;
      const dy = s.y - wy;
      const d = Math.hypot(dx, dy);
      if (d < nearestD && d < snowRadius * (1 + s.z)) {
        nearestD = d;
        nearest = s;
      }
    }
    if (nearest) {
      nearest.collected = true;
      const rarity = nearest.rarity;
      collected.push({ type: 'snowflake', rarity, points: collectionStore.snowPoints(rarity) });
      this.spawnBurst(nearest.x, nearest.y, RARE_COLORS[rarity], nearest.size);
    }

    // Collect objects.
    for (const c of this.collectibles) {
      if (c.collected) continue;
      const dx = c.x - wx;
      const dy = c.y - wy;
      const d = Math.hypot(dx, dy);
      if (d < 0.035 * (1 + c.size / 40)) {
        c.collected = true;
        collected.push({ type: c.type, rarity: c.rarity, points: c.points });
        this.spawnBurst(c.x, c.y, '#ffd166', c.size);
      }
    }

    if (collected.length > 0) {
      const ids = collectionStore.collect(collected);
      this.onCollect?.(collected, ids);
    }
    return collected;
  }

  // ------------------------------------------------------------------ spawning

  private spawnBurst(x: number, y: number, color: string, size: number): void {
    const count = 8 + Math.floor(size / 3);
    const particles: BurstParticle[] = [];
    for (let i = 0; i < count; i++) {
      const a = this.rnd() * TAU;
      const sp = (0.003 + this.rnd() * 0.012) * size;
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 1,
        maxLife: 0.45 + this.rnd() * 0.35,
        color,
        size: 1 + this.rnd() * 2.5,
      });
    }
    this.bursts.push({ x, y, particles });
  }

  private maybeSpawnCollectible(dt: number): void {
    if (this.phase === 'chaos') return;
    this.collectibleTimer += dt;
    const interval = 3.5 + this.rnd() * 4.5;
    if (this.collectibleTimer < interval) return;
    this.collectibleTimer = 0;

    const roll = this.rnd();
    let type: CollectibleType;
    if (roll < 0.10) type = 'santa';
    else if (roll < 0.22) type = 'star';
    else if (roll < 0.34) type = 'bell';
    else if (roll < 0.44) type = 'tree';
    else if (roll < 0.54) type = 'present';
    else if (roll < 0.64) type = 'particles';
    else return; // no collectible this tick

    const side = this.rnd() < 0.5 ? -1 : 1;
    this.collectibles.push({
      type,
      x: side * (0.42 + this.rnd() * 0.18),
      y: -0.12,
      vx: (this.rnd() - 0.5) * 0.015,
      vy: 0.018 + this.rnd() * 0.012,
      size: 20 + this.rnd() * 18,
      angle: this.rnd() * TAU,
      spin: (this.rnd() - 0.5) * 0.15,
      life: 1,
      maxLife: 14 + this.rnd() * 10,
      points: collectionStore.objectPoints(type),
      collected: false,
    });
  }

  // ------------------------------------------------------------------ frame

  private frame = (now: number): void => {
    if (!this.running || this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);

    const rawMs = now - this.last;
    this.last = now;
    const dtMs = clamp(Number.isFinite(rawMs) ? rawMs : 16.7, 0, 50);
    const dt = dtMs / 1000;
    if (this.paused) return;
    this.time += dt;

    this.updateSnow(dt);
    this.updateCollectibles(dt);
    this.updateBursts(dt);
    this.maybeSpawnCollectible(dt);
    this.draw();
  };

  private updateSnow(dt: number): void {
    const wind = Math.sin(this.time * 0.9) * 0.0008;
    const fallSpeed = this.phase === 'chaos' ? 1.35 : 1.0;

    for (const s of this.snow) {
      if (s.collected) continue;
      s.y += s.speed * fallSpeed * dt * 0.5;
      s.x += (s.drift + wind) * dt * 0.35;
      s.angle += s.spin * dt;
      // wrap horizontally
      if (s.x > 1.08) s.x = -0.08;
      else if (s.x < -0.08) s.x = 1.08;
      // respawn at top when fallen off
      if (s.y > 1.12) {
        s.y = -0.1 - this.rnd() * 0.1;
        s.x = this.rnd();
        s.speed = 0.6 + s.z * 1.4;
        s.drift = (this.rnd() - 0.5) * 0.9;
      }
    }
    // respawn collected flakes
    let collectedCount = 0;
    for (const s of this.snow) if (s.collected) collectedCount++;
    const target = 70;
    while (collectedCount < target && this.snow.length < target + 20) {
      this.spawnSnowflake();
      collectedCount++;
    }
  }

  private updateCollectibles(dt: number): void {
    for (const c of this.collectibles) {
      if (c.collected) continue;
      c.x += c.vx;
      c.y += c.vy;
      c.angle += c.spin * dt;
      c.life -= dt / c.maxLife;
      if (c.life <= 0 || c.y > 1.15) c.collected = true;
    }
    this.collectibles = this.collectibles.filter((c) => !c.collected);
  }

  private updateBursts(dt: number): void {
    for (const b of this.bursts) {
      for (const p of b.particles) {
        p.x += p.vx * dt * 60;
        p.y += p.vy * dt * 60;
        p.life -= dt / p.maxLife;
      }
    }
    this.bursts = this.bursts.filter((b) => b.particles.some((p) => p.life > 0));
  }

  // ------------------------------------------------------------------ draw

  private draw(): void {
    const { ctx, width, height, time, orbitAngle, zoom } = this;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // Apply camera orbit as a rotation around the centre.
    ctx.translate(width / 2, height / 2);
    ctx.rotate(orbitAngle);
    ctx.scale(zoom, zoom);
    ctx.translate(-width / 2, -height / 2);

    // --- stars (parallax by depth)
    for (const s of this.stars) {
      const parallax = 1 - s.depth * 0.35;
      const sx = (s.x + Math.sin(time * 0.15 + s.depth) * 0.02 * s.depth) * width * parallax;
      const sy = s.y * height;
      const tw = 0.5 + 0.5 * Math.sin(time * s.twinkle * 2 + s.phase);
      const alpha = s.alpha * tw;
      if (alpha < 0.05) continue;
      const size = s.size * parallax;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(sx, sy, size, 0, TAU);
      ctx.fill();
    }

    ctx.globalAlpha = 1;

    // --- snowflakes
    const flakeScale = 1 / zoom;
    for (const s of this.snow) {
      if (s.collected) continue;
      const sx = s.x * width;
      const sy = s.y * height;
      if (sy < -40 || sy > height + 40 || sx < -40 || sx > width + 40) continue;
      const sprite = this.getSnowSprite(s.size, s.rarity);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(s.angle);
      ctx.globalAlpha = s.opacity;
      ctx.drawImage(sprite, -sprite.width / 2 * flakeScale, -sprite.height / 2 * flakeScale, sprite.width * flakeScale, sprite.height * flakeScale);
      ctx.restore();
    }

    // --- collectible objects
    for (const c of this.collectibles) {
      if (c.collected) continue;
      const sx = c.x * width;
      const sy = c.y * height;
      if (sy < -60 || sy > height + 60) continue;
      const sprite = spriteFor[c.type](c.size);
      const bob = Math.sin(time * 3 + c.x * 10) * 6;
      ctx.save();
      ctx.translate(sx, sy + bob);
      ctx.rotate(c.angle);
      ctx.globalAlpha = clamp(c.life, 0, 1);
      ctx.drawImage(sprite, -c.size, -c.size, c.size * 2, c.size * 2);
      ctx.restore();
    }

    // --- bursts
    for (const b of this.bursts) {
      const sx = b.x * width;
      const sy = b.y * height;
      for (const p of b.particles) {
        if (p.life <= 0) continue;
        const px = sx + p.vx * 0; // already integrated
        const py = sy + p.vy * 0;
        ctx.save();
        ctx.translate(px, py);
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * p.life, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private getSnowSprite(size: number, rarity: SnowRarity): HTMLCanvasElement {
    const key = `${Math.round(size)}|${rarity}`;
    let sprite = this.spriteCache.get(key);
    if (!sprite) {
      sprite = snowSprite(size, RARE_COLORS[rarity]);
      this.spriteCache.set(key, sprite);
    }
    return sprite;
  }
}
