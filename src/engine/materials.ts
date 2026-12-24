// ShaderMaterial factories: instanced glass balls, additive halo, shockwave ring, trails.
import * as THREE from 'three';

/**
 * Ball material: a small hand-blown glass sphere lit by a procedural night room.
 * The environment is evaluated analytically (no textures), so every ball
 * reflects the amber window, cool softbox and warm practicals without loading
 * any assets. Per-instance attributes vary roughness and tint; vDepth and
 * vCrowd come from the engine so far or tightly packed balls lose light.
 */
export function createOrbMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aEnergy;
      attribute float aRough;
      attribute float aTint;
      attribute float aDepth;
      attribute float aCrowd;
      varying vec3 vColor;
      varying float vEnergy;
      varying float vRough;
      varying float vTint;
      varying float vDepth;
      varying float vCrowd;
      varying vec3 vNormalW;
      varying vec3 vShadeNormalW;

      void main() {
        vColor = aColor;
        vEnergy = aEnergy;
        vRough = aRough;
        vTint = aTint;
        vDepth = aDepth;
        vCrowd = aCrowd;

        vec3 nObj = normalize(normal);
        // A smooth, low-frequency irregularity in object space: as each ball
        // spins, reflections glide across the glass instead of painted stripes.
        float ph = aTint * 6.2831853 + aRough * 4.7;
        vec3 bend = vec3(
          sin(nObj.y * 2.1 + ph) * cos(nObj.z * 1.7 - ph * 0.6),
          sin(nObj.z * 2.4 + ph * 1.4) * cos(nObj.x * 1.9 + ph * 0.8),
          sin(nObj.x * 1.8 - ph) * cos(nObj.y * 2.0 + ph * 1.1)
        );
        vec3 nGlass = normalize(nObj + bend * 0.12);

        mat3 rot = mat3(instanceMatrix);
        vec4 instanced = instanceMatrix * vec4(position, 1.0);
        vec4 world = modelMatrix * instanced;
        gl_Position = projectionMatrix * viewMatrix * world;
        vNormalW = normalize(rot * nObj);
        vShadeNormalW = normalize(rot * nGlass);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vColor;
      varying float vEnergy;
      varying float vRough;
      varying float vTint;
      varying float vDepth;
      varying float vCrowd;
      varying vec3 vNormalW;
      varying vec3 vShadeNormalW;

      // Soft-edged rectangle in projected angular coordinates (a window pane).
      float pane(vec2 p, vec2 halfSize, float soft) {
        vec2 e = vec2(
          1.0 - smoothstep(max(halfSize.x - soft, 0.0), halfSize.x + soft, abs(p.x)),
          1.0 - smoothstep(max(halfSize.y - soft, 0.0), halfSize.y + soft, abs(p.y))
        );
        return e.x * e.y;
      }

      // Procedural studio / night room: deep blue walls, warm floor bounce, an
      // amber mullioned window, a cool softbox, and a few practical lights.
      // Roughness widens every lobe and dims the sharpest sources.
      vec3 nightRoom(vec3 dir, float rough) {
        vec3 d = normalize(dir);
        float r2 = rough * rough;

        vec3 col = mix(
          vec3(0.050, 0.032, 0.020),
          vec3(0.016, 0.028, 0.060),
          smoothstep(-0.35, 0.35, d.y)
        );
        col = mix(col, vec3(0.006, 0.011, 0.030), smoothstep(0.30, 0.95, d.y));
        col += vec3(0.030, 0.045, 0.075) * exp(-pow((d.y + 0.02) / 0.22, 2.0));

        // amber window, upper-left front
        vec3 wN = normalize(vec3(-0.52, 0.30, 0.80));
        vec3 wT = normalize(cross(vec3(0.0, 1.0, 0.0), wN));
        vec3 wB = cross(wN, wT);
        float wc = dot(d, wN);
        if (wc > 0.05) {
          vec2 q = vec2(dot(d, wT), dot(d, wB)) / wc;
          float m = pane(q, vec2(0.26, 0.38), 0.025 + 0.22 * rough);
          float mull = 1.0 - clamp(
            smoothstep(0.055 + 0.08 * rough, 0.015, abs(q.x)) +
            smoothstep(0.060 + 0.08 * rough, 0.015, abs(q.y)), 0.0, 1.0
          ) * (1.0 - 0.6 * rough);
          col += vec3(1.0, 0.56, 0.22) * m * mull * mix(2.35, 0.55, r2);
          float halo = smoothstep(0.92 - 0.35 * rough, 0.995, wc);
          col += vec3(0.16, 0.24, 0.42) * halo * mix(0.35, 0.15, rough);
        }

        // cool studio softbox, upper-right
        vec3 cN = normalize(vec3(0.60, 0.48, 0.64));
        float cbox = smoothstep(mix(0.90, 0.55, rough), 0.995, max(dot(d, cN), 0.0));
        col += vec3(0.46, 0.68, 1.0) * cbox * mix(1.55, 0.35, r2);

        // warm practical lamp, lower right
        vec3 lN = normalize(vec3(0.52, -0.30, 0.80));
        col += vec3(1.0, 0.58, 0.26)
          * pow(max(dot(d, lN), 0.0), mix(64.0, 3.0, rough)) * mix(1.5, 0.35, rough);

        // cool bounce, lower left
        vec3 bN = normalize(vec3(-0.55, -0.40, 0.73));
        col += vec3(0.22, 0.40, 0.85)
          * pow(max(dot(d, bN), 0.0), mix(20.0, 2.0, rough)) * mix(0.8, 0.25, rough);

        // small warm fairy lights across the ceiling
        vec3 fN = normalize(vec3(0.05, 0.78, 0.62));
        col += vec3(1.0, 0.86, 0.60)
          * pow(max(dot(d, fN), 0.0), mix(90.0, 8.0, rough)) * mix(0.9, 0.2, rough);

        return col;
      }

      void main() {
        vec3 N = normalize(vNormalW);
        vec3 Ng = normalize(vShadeNormalW);
        vec3 V = vec3(0.0, 0.0, 1.0); // orthographic camera looks down -Z

        vec3 L1 = normalize(vec3(-0.45, 0.62, 0.64)); // warm key, upper left front
        vec3 L2 = normalize(vec3(0.62, -0.32, 0.72)); // cool fill, lower right

        float rough = clamp(vRough, 0.03, 0.9);

        // Slight per-ball tint: some glass leans azure, some older royal blue.
        vec3 tint = mix(vec3(0.88, 0.97, 1.10), vec3(1.07, 1.01, 0.93), vTint);
        vec3 base = vColor * tint;

        float NoV = clamp(dot(N, V), 0.0, 1.0);
        float fres = 0.04 + 0.96 * pow(1.0 - NoV, 5.0);

        float keyDiff = clamp(dot(N, L1), 0.0, 1.0);
        float fillDiff = clamp(dot(N, L2), 0.0, 1.0);
        float wrap = clamp(dot(N, L1) * 0.5 + 0.5, 0.0, 1.0);

        // Translucent glass body: wrapped light and a focused caustic opposite
        // the key, so the sphere reads as solid glass rather than matte paint.
        vec3 col = base * (0.20 + 0.58 * wrap * wrap + 0.16 * fillDiff);
        float focus = pow(clamp(dot(N, normalize(vec3(0.50, -0.58, 0.64))), 0.0, 1.0), 8.0);
        col += base * focus * 0.32;

        // Environment reflection, weighted toward grazing angles by Fresnel.
        vec3 R = reflect(-V, Ng);
        vec3 refl = nightRoom(R, rough);
        col += refl * (0.36 + 0.64 * fres);

        // Fresnel rim glint tinted by the ball's own colour.
        vec3 rimCol = mix(base, vec3(0.62, 0.78, 1.0), 0.35);
        col += rimCol * pow(1.0 - NoV, 3.2) * (0.55 + 1.25 * vEnergy);

        // Small sharp highlight from the key light.
        vec3 H1 = normalize(L1 + V);
        float spec = pow(clamp(dot(Ng, H1), 0.0, 1.0), mix(140.0, 24.0, rough));
        col += vec3(1.0, 0.95, 0.86) * spec * mix(2.1, 0.45, rough) * (0.85 + 0.35 * vEnergy);

        // Tiny cool pin highlight from the fill light.
        vec3 H2 = normalize(L2 + V);
        float pin = pow(clamp(dot(Ng, H2), 0.0, 1.0), mix(140.0, 24.0, rough));
        col += vec3(0.74, 0.88, 1.0) * pin * mix(0.65, 0.18, rough);

        // Soft broad highlight, like a large softbox reflected in the glass.
        float broad = pow(clamp(dot(Ng, H1), 0.0, 1.0), mix(10.0, 3.5, rough));
        col += vec3(1.0, 0.84, 0.64) * broad * (0.24 + 0.30 * vEnergy);

        // Excitation colour: idle glass stays below bloom, active balls glow.
        float em = 0.025 + 0.12 * vEnergy + 0.42 * vEnergy * vEnergy;
        col += base * em;

        // Fake depth: balls further back are darker and cooler.
        float depth = clamp(vDepth, 0.0, 1.0);
        float depthShade = mix(0.50, 1.0, depth);
        vec3 depthTint = mix(vec3(0.66, 0.80, 1.0), vec3(1.0), depth);
        col *= depthShade * depthTint;

        // Tightly packed areas lose ambient light (soft contact shading).
        col *= 1.0 - 0.36 * clamp(vCrowd, 0.0, 1.0);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function createSwordMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aEnergy;
      varying vec3 vColor;
      varying float vEnergy;
      varying vec3 vNormalW;

      void main() {
        vColor = aColor;
        vEnergy = aEnergy;
        vec4 instanced = instanceMatrix * vec4(position, 1.0);
        vec4 world = modelMatrix * instanced;
        gl_Position = projectionMatrix * viewMatrix * world;
        vNormalW = normalize(mat3(instanceMatrix) * normal);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vColor;
      varying float vEnergy;
      varying vec3 vNormalW;

      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = vec3(0.0, 0.0, 1.0);
        vec3 L1 = normalize(vec3(-0.45, 0.62, 0.72));
        vec3 L2 = normalize(vec3(0.62, -0.32, 0.72));

        float diff = max(dot(N, L1), 0.0);
        float fill = max(dot(N, L2), 0.0);
        float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.2);

        // Faceted metal: saturated blade faces, crisp specular edge, restrained
        // bloom so every flying sword stays readable against the dark sky.
        vec3 base = vColor;
        vec3 col = base * (0.55 + 0.75 * diff + 0.18 * fill);

        vec3 H = normalize(L1 + V);
        float spec = pow(max(dot(N, H), 0.0), 38.0);
        col += vec3(1.0, 0.93, 0.8) * spec * (0.22 + 0.3 * vEnergy);

        col += base * rim * (0.25 + 0.45 * vEnergy);

        float em = 0.05 + 0.16 * vEnergy * vEnergy + 0.06 * vEnergy;
        col += base * em;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function createHaloMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(0.02, 0.08, 0.6) },
      uIntensity: { value: 0.16 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        if (d > 1.0) discard;
        float glow = exp(-d * d * 4.2) * 0.50;
        float core = exp(-d * d * 22.0) * 0.55;
        float edge = smoothstep(1.0, 0.72, d);
        gl_FragColor = vec4(uColor * (glow + core) * edge * uIntensity, 1.0);
      }
    `,
  });
}

export function createShockwaveMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(1.0, 0.78, 0.42) },
      uRing: { value: 0.1 },
      uThickness: { value: 0.02 },
      uAlpha: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform float uRing;
      uniform float uThickness;
      uniform float uAlpha;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5);
        float band = smoothstep(uThickness, 0.0, abs(d - uRing));
        float soft = exp(-pow((d - uRing) / (uThickness * 2.5), 2.0)) * 0.35;
        float a = (band + soft) * uAlpha;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor * a * 2.2, 1.0);
      }
    `,
  });
}

export function createTrailMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    vertexShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        vColor = color;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor, 1.0);
      }
    `,
  });
}
