// ShaderMaterial factories: instanced balls, additive halo, shockwave ring, trails.
import * as THREE from 'three';

export function createOrbMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aEnergy;
      varying vec3 vColor;
      varying float vEnergy;
      varying vec3 vNormalW;
      varying vec3 vLocal;

      void main() {
        vColor = aColor;
        vEnergy = aEnergy;
        vLocal = position / 1.5;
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
      varying vec3 vLocal;

      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = vec3(0.0, 0.0, 1.0); // orthographic camera looks down -Z
        vec3 L1 = normalize(vec3(-0.45, 0.62, 0.64)); // warm key light, upper left front
        vec3 L2 = normalize(vec3(0.62, -0.32, 0.72)); // cool fill, lower right

        float diff = max(dot(N, L1), 0.0);
        float fill = max(dot(N, L2), 0.0);
        float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.6);

        // Object-space pattern so each ball's own-axis spin is visible.
        vec3 p = normalize(vLocal);
        float meridian = exp(-(p.x * p.x) / (0.17 * 0.17));
        float cap = smoothstep(0.80, 0.94, abs(p.y));
        float belt = exp(-(p.y * p.y) / (0.11 * 0.11));
        float pattern = 0.86 + 0.20 * meridian + 0.16 * cap + 0.10 * belt;

        vec3 base = vColor;
        vec3 col = base * (0.34 + 0.78 * diff + 0.16 * fill) * pattern;

        // specular highlight (Blinn-Phong)
        vec3 H = normalize(L1 + V);
        float spec = pow(max(dot(N, H), 0.0), 42.0);
        col += vec3(1.0, 0.96, 0.9) * spec * (0.42 + 0.55 * vEnergy);

        // fresnel rim picks up the ball colour, stronger when excited
        col += base * rim * (0.55 + 1.5 * vEnergy);

        // emissive lift: idle stays rich cobalt, excited balls feed the bloom
        float em = 0.06 + 0.95 * vEnergy * vEnergy + 0.22 * vEnergy;
        col += base * em;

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
