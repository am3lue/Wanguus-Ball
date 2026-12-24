// Three.js scenery for the Christmas tree: pine needle sprigs (instanced quads
// sampling a code-drawn atlas), a bark-textured trunk, a gold star with a soft
// flare, and a snowy floor with a contact shadow and warm light spill.
// Everything grows in and out with sim.treeBlend; no external assets.
import * as THREE from 'three';
import {
  buildTreeSprigs, sprigGrowth, TREE_NEEDLE_BOTTOM, TREE_STAR_Y, TREE_TIERS,
  SPRIG_LEVELS, SPRIG_COLS, type TreeSprig,
} from './treeLayout';
import { mulberry32 } from './fibonacci';
import type { Sim } from './sim';

const TILE_W = 192;
const TILE_H = 128;
const ATLAS_W = TILE_W * SPRIG_COLS; // 768
const ATLAS_H = TILE_H * SPRIG_LEVELS; // 768
const GROUND_Y = -68;
const TRUNK_BOTTOM = -64;
const TRUNK_HEIGHT = 21;

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

/** Draw the 6 brightness levels x (3 variants + frost) needle-sprig atlas. */
function createSprigAtlas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  for (let level = 0; level < SPRIG_LEVELS; level++) {
    const light = level / (SPRIG_LEVELS - 1);
    const rowTop = SPRIG_LEVELS - 1 - level; // darkest row at the bottom of the atlas
    for (let col = 0; col < SPRIG_COLS; col++) {
      const variant = col === 3 ? 1 : col;
      const frost = col === 3;
      const rnd = mulberry32(0x51a6 + level * 977 + col * 131);
      const rand = (a: number, b: number): number => a + rnd() * (b - a);

      ctx.save();
      ctx.beginPath();
      ctx.rect(col * TILE_W, rowTop * TILE_H, TILE_W, TILE_H);
      ctx.clip();
      ctx.translate(col * TILE_W, rowTop * TILE_H);
      ctx.scale(2, 2); // author in a 96x64 tile, draw at 192x128
      ctx.lineCap = 'round';

      // woody twig
      ctx.strokeStyle = `hsl(28, 35%, ${10 + light * 14}%)`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(4, 32);
      ctx.quadraticCurveTo(48, 30 + (variant - 1) * 3, 84, 32);
      ctx.stroke();

      // needles, alternating sides of the twig
      for (let i = 0; i < 70; i++) {
        const t = i / 70;
        const x = 6 + t * 74;
        const side = i % 2 ? 1 : -1;
        const len = rand(13, 25) * (1 - t * 0.4);
        const a = side * rand(0.45, 1.15) + (variant - 1) * 0.16;
        const hue = rand(128, 162);
        const lum = 7 + light * 30 + rand(-4, 7);
        ctx.strokeStyle = `hsl(${hue.toFixed(0)}, ${rand(35, 55).toFixed(0)}%, ${lum.toFixed(1)}%)`;
        ctx.lineWidth = rand(1.1, 2.0);
        ctx.beginPath();
        ctx.moveTo(x, 31.5);
        ctx.lineTo(x + Math.cos(a) * len, 31.5 + Math.sin(a) * len);
        ctx.stroke();
      }

      // snow dusting for the frosted variant
      if (frost) {
        for (let i = 0; i < 46; i++) {
          ctx.fillStyle = `rgba(235, 245, 255, ${(rand(0.25, 0.85) * (0.4 + light * 0.6)).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(rand(20, 88), rand(20, 38), rand(0.6, 2.2), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }
  return canvas;
}

/** Procedural bark: wavy vertical ridges, knots and a baked key-light gradient. */
function createBarkTexture(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const rnd = mulberry32(0xba4b0b1e);
  const rand = (a: number, b: number): number => a + rnd() * (b - a);

  ctx.fillStyle = '#3d2314';
  ctx.fillRect(0, 0, 256, 256);

  // vertical bark furrows, drawn three times so the wrap seam stays hidden
  for (let i = 0; i < 110; i++) {
    const x = rand(0, 256);
    const y0 = rand(-30, 160);
    const len = rand(70, 190);
    const tone = rnd();
    ctx.strokeStyle =
      tone < 0.42 ? `rgba(28, 14, 7, ${rand(0.5, 0.9).toFixed(2)})`
      : tone < 0.78 ? `rgba(107, 65, 40, ${rand(0.45, 0.85).toFixed(2)})`
      : `rgba(154, 104, 64, ${rand(0.35, 0.7).toFixed(2)})`;
    ctx.lineWidth = rand(1, 4.5);
    ctx.lineCap = 'round';
    const bend = rand(-7, 7);
    for (const dx of [-256, 0, 256]) {
      ctx.beginPath();
      ctx.moveTo(x + dx, y0);
      ctx.quadraticCurveTo(x + dx + bend, y0 + len * 0.5, x + dx + rand(-3, 3), y0 + len);
      ctx.stroke();
    }
  }

  // knots
  for (let k = 0; k < 5; k++) {
    const kx = rand(20, 236), ky = rand(30, 226);
    const rx = rand(4, 8), ry = rand(6, 11);
    for (const dx of [-256, 0, 256]) {
      ctx.fillStyle = 'rgba(24, 11, 5, 0.85)';
      ctx.beginPath();
      ctx.ellipse(kx + dx, ky, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 76, 46, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(kx + dx, ky, rx + 2.5, ry + 3, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // baked directional lighting around the cylinder (key front-left)
  ctx.globalCompositeOperation = 'multiply';
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0.0, 'rgb(120, 128, 150)');
  g.addColorStop(0.22, 'rgb(255, 242, 220)');
  g.addColorStop(0.48, 'rgb(232, 226, 224)');
  g.addColorStop(0.78, 'rgb(120, 122, 140)');
  g.addColorStop(1.0, 'rgb(120, 128, 150)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const v = ctx.createLinearGradient(0, 0, 0, 256);
  v.addColorStop(0, 'rgb(255, 255, 255)');
  v.addColorStop(0.55, 'rgb(226, 222, 220)');
  v.addColorStop(1, 'rgb(140, 140, 150)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, 256, 256);
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

export class TreeScene {
  readonly group = new THREE.Group();

  private readonly sprigs: TreeSprig[];
  private readonly needles: THREE.InstancedMesh;
  private readonly needleMat: THREE.ShaderMaterial;
  private readonly needleWarm: Float32Array;
  private readonly needlePhase: Float32Array;

  private readonly trunk: THREE.Mesh;
  private readonly star: THREE.Mesh;
  private readonly starMat: THREE.ShaderMaterial;
  private readonly flare: THREE.Mesh;
  private readonly flareMat: THREE.ShaderMaterial;
  private readonly ground: THREE.Mesh;
  private readonly groundMat: THREE.ShaderMaterial;
  private readonly atlas: THREE.CanvasTexture;
  private readonly bark: THREE.CanvasTexture;

  private lastBlend = -1;
  private disposed = false;

  constructor() {
    this.sprigs = buildTreeSprigs();
    const count = this.sprigs.length;

    // ---- needle sprigs
    this.atlas = new THREE.CanvasTexture(createSprigAtlas());
    this.atlas.minFilter = THREE.LinearMipmapLinearFilter;
    this.atlas.magFilter = THREE.LinearFilter;
    this.atlas.generateMipmaps = true;

    const needleGeo = new THREE.PlaneGeometry(1, 1);
    const uvOff = new Float32Array(count * 2);
    this.needleWarm = new Float32Array(count);
    this.needlePhase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const s = this.sprigs[i];
      const rowTop = SPRIG_LEVELS - 1 - s.level;
      uvOff[i * 2] = s.col / SPRIG_COLS;
      uvOff[i * 2 + 1] = 1 - (rowTop + 1) / SPRIG_LEVELS;
      this.needleWarm[i] = s.warm;
      this.needlePhase[i] = s.phase;
    }
    needleGeo.setAttribute('aUvOffset', new THREE.InstancedBufferAttribute(uvOff, 2));
    needleGeo.setAttribute('aWarm', new THREE.InstancedBufferAttribute(this.needleWarm, 1));
    needleGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(this.needlePhase, 1));

    this.needleMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: this.atlas },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec2 aUvOffset;
        attribute float aWarm;
        attribute float aPhase;
        varying vec2 vUv;
        varying float vWarm;
        varying float vPhase;
        void main() {
          // inset one texel so mip levels never bleed across atlas tiles
          vec2 pad = vec2(1.2 / ${ATLAS_W.toFixed(1)}, 1.2 / ${ATLAS_H.toFixed(1)});
          vec2 tile = vec2(${(1 / SPRIG_COLS).toFixed(6)}, ${(1 / SPRIG_LEVELS).toFixed(6)});
          vUv = aUvOffset + pad + uv * (tile - 2.0 * pad);
          vWarm = aWarm;
          vPhase = aPhase;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uMap;
        uniform float uTime;
        varying vec2 vUv;
        varying float vWarm;
        varying float vPhase;
        void main() {
          vec4 t = texture2D(uMap, vUv);
          if (t.a < 0.30) discard;
          // canvas colours are sRGB; bring them into the linear working space
          vec3 base = pow(t.rgb, vec3(2.2));
          float tw = 0.86 + 0.14 * sin(uTime * 2.2 + vPhase + vWarm * 6.2831);
          // warm fairy-light spill onto nearby needles
          vec3 warmCol = vec3(1.0, 0.60, 0.25);
          vec3 col = base * (1.12 + 1.5 * vWarm * tw) + warmCol * vWarm * 0.32 * tw;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.needles = new THREE.InstancedMesh(needleGeo, this.needleMat, count);
    this.needles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.needles.frustumCulled = false;
    this.needles.matrixAutoUpdate = false;
    this.needles.visible = false;
    this.group.add(this.needles);

    // ---- textured bark trunk
    this.bark = new THREE.CanvasTexture(createBarkTexture());
    this.bark.colorSpace = THREE.SRGBColorSpace;
    this.bark.wrapS = THREE.ClampToEdgeWrapping;
    this.bark.wrapT = THREE.ClampToEdgeWrapping;
    const trunkGeo = new THREE.CylinderGeometry(3.2, 6.5, TRUNK_HEIGHT, 16, 1, true);
    const trunkMat = new THREE.MeshBasicMaterial({ map: this.bark });
    this.trunk = new THREE.Mesh(trunkGeo, trunkMat);
    this.trunk.position.set(0, TRUNK_BOTTOM + TRUNK_HEIGHT / 2, 0);
    this.trunk.visible = false;
    this.group.add(this.trunk);

    // ---- proper five-point gold star in front of the ball star
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 9.3 : 4.05;
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const starGeo = new THREE.ShapeGeometry(shape);
    this.starMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vP;
        void main() {
          vP = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec2 vP;
        void main() {
          float r = clamp(length(vP) / 9.4, 0.0, 1.0);
          float tw = 0.88 + 0.12 * sin(uTime * 2.4);
          vec3 core = vec3(1.22, 1.0, 0.62);
          vec3 mid = vec3(1.05, 0.68, 0.17);
          vec3 edge = vec3(0.68, 0.32, 0.04);
          vec3 col = mix(core, mid, smoothstep(0.0, 0.50, r));
          col = mix(col, edge, smoothstep(0.42, 0.96, r));
          // facet glint: the upper-left half catches the key light
          float glint = clamp(0.5 - 0.075 * (vP.x + vP.y), 0.0, 1.0);
          col *= 0.88 + 0.26 * glint;
          gl_FragColor = vec4(col * tw, 1.0);
        }
      `,
    });
    this.star = new THREE.Mesh(starGeo, this.starMat);
    this.star.position.set(0, TREE_STAR_Y, 6.3);
    this.star.visible = false;
    this.group.add(this.star);

    // ---- soft four-point flare over the star
    this.flareMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float core = exp(-r * r * 150.0);
          float halo = exp(-r * r * 8.0) * 0.34;
          float hray = exp(-abs(p.y) * 150.0) * exp(-abs(p.x) * 4.4);
          float vray = exp(-abs(p.x) * 150.0) * exp(-abs(p.y) * 5.2) * 0.85;
          float d1 = (p.x + p.y) * 0.7071;
          float d2 = (p.x - p.y) * 0.7071;
          float diag = (exp(-abs(d1) * 130.0) * exp(-abs(d2) * 9.0) +
                        exp(-abs(d2) * 130.0) * exp(-abs(d1) * 9.0)) * 0.30;
          float pulse = 0.88 + 0.12 * sin(uTime * 2.1);
          vec3 col = vec3(1.0, 0.86, 0.58) * (core * 1.0 + hray * 0.85 + vray * 0.72 + diag * 0.5) * pulse;
          col += vec3(1.0, 0.68, 0.30) * halo * pulse;
          gl_FragColor = vec4(col, uOpacity);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.flare = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.flareMat);
    this.flare.position.set(0, TREE_STAR_Y, 9);
    this.flare.renderOrder = 6;
    this.flare.frustumCulled = false;
    this.flare.visible = false;
    this.group.add(this.flare);

    // ---- snowy floor with pool, warm spill and contact shadow
    this.groundMat = new THREE.ShaderMaterial({
      uniforms: {
        uXmasSky: { value: 0 },
        uTree: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uXmasSky;
        uniform float uTree;
        uniform float uTime;
        varying vec2 vUv;
        float hash2(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        void main() {
          // elliptical pool of light on the snow, centred under the tree
          vec2 c = (vUv - vec2(0.5, 0.56)) / vec2(0.40, 0.34);
          float d = length(c);
          float pool = smoothstep(1.0, 0.12, d);
          float vis = smoothstep(0.04, 0.65, uTree) * uXmasSky;
          if (vis < 0.003) discard;

          // moonlit snow, brighter toward the tree
          vec3 snow = mix(vec3(0.042, 0.070, 0.112), vec3(0.145, 0.20, 0.285), smoothstep(0.0, 0.85, pool));

          // warm tree-light spill across the snow
          vec2 wc = (vUv - vec2(0.5, 0.585)) / vec2(0.31, 0.23);
          float warm = exp(-dot(wc, wc) * 1.9);
          snow = mix(snow, vec3(0.40, 0.235, 0.085), clamp(warm * 0.62, 0.0, 1.0));

          // soft contact shadow under the trunk
          vec2 sc = (vUv - vec2(0.5, 0.575)) / vec2(0.075, 0.036);
          float shadow = exp(-dot(sc, sc) * 1.6);
          snow *= 1.0 - 0.80 * shadow * uTree;

          // sparse round snow glints that twinkle slowly
          vec2 gp = vUv * vec2(150.0, 34.0);
          vec2 gg = floor(gp);
          vec2 gf = fract(gp) - 0.5;
          float h = hash2(gg);
          vec2 off = (vec2(hash2(gg + 11.3), hash2(gg + 27.1)) - 0.5) * 0.62;
          float dotr = smoothstep(0.26, 0.03, length(gf - off));
          float glint = step(0.90, h) * dotr * pow(0.5 + 0.5 * sin(uTime * (1.2 + h * 3.5) + h * 47.0), 5.0);
          snow += vec3(0.42, 0.54, 0.70) * glint * pool * 0.75;

          float alpha = clamp(pool * 0.9 * vis + warm * 0.10 * vis, 0.0, 1.0);
          gl_FragColor = vec4(snow, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
    });
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.groundMat);
    this.ground.scale.set(240, 54, 1);
    this.ground.position.set(0, GROUND_Y, -26);
    this.ground.renderOrder = -1;
    this.ground.frustumCulled = false;
    this.ground.visible = false;
    this.group.add(this.ground);

    this.writeNeedleMatrices(0);
  }

  /** Update growth, lighting and the snow floor for this frame. */
  update(sim: Sim, xmasSky: number, animTime: number, dt: number): void {
    if (this.disposed) return;
    void dt;
    const treeBlend = clamp(sim.treeBlend, 0, 1);
    const visible = treeBlend > 0.002;

    // needle sprigs
    this.needles.visible = visible;
    if (visible && (Math.abs(treeBlend - this.lastBlend) > 1e-4 || this.lastBlend < 0)) {
      this.writeNeedleMatrices(treeBlend);
      this.lastBlend = treeBlend;
    }
    this.needleMat.uniforms.uTime.value = animTime;

    // bark trunk grows upward from its base
    const gTrunk = sprigGrowth(treeBlend, 0.04);
    this.trunk.visible = visible && gTrunk > 0.002;
    if (this.trunk.visible) {
      const s = Math.max(0.002, gTrunk);
      this.trunk.scale.set(1, s, 1);
      this.trunk.position.y = TRUNK_BOTTOM + (TRUNK_HEIGHT * s) / 2;
    }

    // gold star pops in near the end with a small overshoot
    const gStar = sprigGrowth(treeBlend, 0.30);
    const starVisible = gStar > 0.002;
    this.star.visible = starVisible;
    this.starMat.uniforms.uTime.value = animTime;
    if (starVisible) {
      const s = Math.max(0.001, easeOutBack(gStar));
      this.star.scale.set(s, s, 1);
    }

    // soft flare fades in as the star lands
    const flareVis = smoothstep(0.55, 1.0, treeBlend);
    this.flare.visible = flareVis > 0.01;
    this.flareMat.uniforms.uTime.value = animTime;
    this.flareMat.uniforms.uOpacity.value = flareVis * 0.95;
    if (this.flare.visible) {
      const pulse = 1 + 0.035 * Math.sin(animTime * 2.1);
      this.flare.scale.set(46 * pulse, 46 * pulse, 1);
    }

    // snow floor (visible only once Christmas has taken over the sky)
    const groundVisible = xmasSky > 0.004 && treeBlend > 0.004;
    this.ground.visible = groundVisible;
    this.groundMat.uniforms.uXmasSky.value = xmasSky;
    this.groundMat.uniforms.uTree.value = treeBlend;
    this.groundMat.uniforms.uTime.value = animTime;
  }

  private writeNeedleMatrices(treeBlend: number): void {
    const arr = this.needles.instanceMatrix.array as Float32Array;
    for (let i = 0; i < this.sprigs.length; i++) {
      const s = this.sprigs[i];
      const g = sprigGrowth(treeBlend, s.delay);
      const m = i * 16;
      if (g <= 0.0005) {
        arr[m] = 0; arr[m + 1] = 0; arr[m + 2] = 0; arr[m + 3] = 0;
        arr[m + 4] = 0; arr[m + 5] = 0; arr[m + 6] = 0; arr[m + 7] = 0;
        arr[m + 8] = 0; arr[m + 9] = 0; arr[m + 10] = 0; arr[m + 11] = 0;
        arr[m + 12] = 0; arr[m + 13] = 0; arr[m + 14] = 0; arr[m + 15] = 1;
        continue;
      }
      const w = s.size * g;
      const h = s.size * 0.70 * g;
      const c = Math.cos(s.ang), sn = Math.sin(s.ang);
      const reach = s.size * 0.42 * g;
      arr[m] = c * w; arr[m + 1] = sn * w; arr[m + 2] = 0; arr[m + 3] = 0;
      arr[m + 4] = -sn * h; arr[m + 5] = c * h; arr[m + 6] = 0; arr[m + 7] = 0;
      arr[m + 8] = 0; arr[m + 9] = 0; arr[m + 10] = 1; arr[m + 11] = 0;
      arr[m + 12] = s.x + c * reach; arr[m + 13] = s.y + sn * reach; arr[m + 14] = s.z; arr[m + 15] = 1;
    }
    this.needles.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.disposed = true;
    this.atlas.dispose();
    this.bark.dispose();
    this.needleMat.dispose();
    this.starMat.dispose();
    this.flareMat.dispose();
    this.groundMat.dispose();
  }
}

/** Layout constants re-exported for tests / diagnostics. */
export const TREE_SCENERY_BOUNDS = {
  needleBottom: TREE_NEEDLE_BOTTOM,
  starY: TREE_STAR_Y,
  tiers: TREE_TIERS.length,
  groundY: GROUND_Y,
} as const;
