import * as THREE from 'three';

export type PlanetVariant =
  | 'banded'
  | 'ringed'
  | 'ocean'
  | 'desert'
  | 'city'
  | 'icy'
  | 'lava'
  | 'moon'
  | 'sun';

const GLSL_NOISE_3D = `
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);

    return mix(
      mix(
        mix(hash31(i + vec3(0.0, 0.0, 0.0)), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x),
        f.y
      ),
      mix(
        mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x),
        f.y
      ),
      f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.03 + vec3(13.1, 7.7, 5.3);
      a *= 0.5;
    }
    return v;
  }
`;

export function createPlanetShaderMaterial(
  variant: PlanetVariant,
  sunPos: THREE.Vector3,
): THREE.ShaderMaterial {
  const variantMap: Record<PlanetVariant, number> = {
    banded: 0,
    ringed: 1,
    ocean: 2,
    desert: 3,
    city: 4,
    icy: 5,
    lava: 6,
    moon: 7,
    sun: 8,
  };

  const atmoColors: Record<PlanetVariant, string> = {
    banded: '#f5b971',
    ringed: '#f6dfb0',
    ocean: '#38bdf8',
    desert: '#f97316',
    city: '#60a5fa',
    icy: '#bae6fd',
    lava: '#fb7185',
    moon: '#cbd5e1',
    sun: '#ffd269',
  };

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uVariant: { value: variantMap[variant] },
      uSunPos: { value: sunPos.clone() },
      uAtmoColor: { value: new THREE.Color(atmoColors[variant]) },
      uShipLightPos: { value: new THREE.Vector3(999, 999, 999) },
      uShipLightStrength: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormalWorld;
      varying vec3 vPosLocal;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;

      void main() {
        vPosLocal = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform int uVariant;
      uniform vec3 uSunPos;
      uniform vec3 uAtmoColor;
      uniform vec3 uShipLightPos;
      uniform float uShipLightStrength;

      varying vec3 vNormalWorld;
      varying vec3 vPosLocal;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;

      ${GLSL_NOISE_3D}

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDir);
        vec3 L = normalize(uSunPos - vWorldPos);
        float NdotL = dot(N, L);
        float diffuse = smoothstep(-0.18, 0.78, NdotL);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

        vec3 p = vPosLocal * 3.1;
        vec3 baseCol = vec3(0.5);
        vec3 emissiveCol = vec3(0.0);

        if (uVariant == 0) {
          // Jupiter-like banded gas giant with drifting cloud bands
          float swirl = fbm(p * 1.4 + vec3(uTime * 0.08, 0.0, uTime * 0.04));
          float bands = sin(p.y * 5.2 + swirl * 3.2) * 0.5 + 0.5;
          float fine = fbm(vec3(p.x * 2.2 + uTime * 0.1, p.y * 8.0, p.z * 2.2));
          vec3 cream = vec3(0.95, 0.86, 0.72);
          vec3 ochre = vec3(0.84, 0.52, 0.30);
          vec3 rust = vec3(0.60, 0.27, 0.19);
          baseCol = mix(ochre, cream, smoothstep(0.25, 0.82, bands));
          baseCol = mix(baseCol, rust, smoothstep(0.62, 0.95, fine) * 0.55);
        } else if (uVariant == 1) {
          // Saturn-like warm golden ringed gas giant
          float n = fbm(p * 1.2 + vec3(uTime * 0.05, 0.0, 0.0));
          float bands = sin(p.y * 6.4 + n * 1.8) * 0.5 + 0.5;
          vec3 pale = vec3(0.96, 0.90, 0.74);
          vec3 sand = vec3(0.80, 0.67, 0.45);
          baseCol = mix(sand, pale, bands * 0.85);
        } else if (uVariant == 2) {
          // Blue ocean planet with clouds & emerald landmasses
          float land = fbm(p * 1.35 + vec3(1.7, 2.3, 0.5));
          float clouds = fbm(p * 2.1 + vec3(uTime * 0.04, 0.0, -uTime * 0.03));
          vec3 deepSea = vec3(0.05, 0.22, 0.58);
          vec3 shallow = vec3(0.11, 0.48, 0.76);
          vec3 earth = vec3(0.22, 0.52, 0.36);
          baseCol = mix(deepSea, shallow, smoothstep(0.25, 0.52, land));
          baseCol = mix(baseCol, earth, smoothstep(0.54, 0.63, land));
          baseCol = mix(baseCol, vec3(0.95, 0.98, 1.0), smoothstep(0.56, 0.78, clouds) * 0.68);
        } else if (uVariant == 3) {
          // Red desert planet with canyons and dusty poles
          float n1 = fbm(p * 1.8);
          float n2 = fbm(p * 4.2 + vec3(n1));
          vec3 rust = vec3(0.76, 0.31, 0.16);
          vec3 darkRock = vec3(0.38, 0.14, 0.10);
          vec3 dust = vec3(0.92, 0.58, 0.38);
          baseCol = mix(darkRock, rust, smoothstep(0.3, 0.7, n1));
          baseCol = mix(baseCol, dust, smoothstep(0.58, 0.85, n2) * 0.55);
        } else if (uVariant == 4) {
          // Night-side city lights planet
          float cont = fbm(p * 1.5 + vec3(4.2, 1.1, 2.9));
          float urban = fbm(p * 7.5);
          vec3 oceanDark = vec3(0.07, 0.14, 0.30);
          vec3 landDark = vec3(0.16, 0.24, 0.22);
          baseCol = mix(oceanDark, landDark, smoothstep(0.47, 0.56, cont));
          float nightMask = smoothstep(0.12, -0.32, NdotL);
          float cities = smoothstep(0.51, 0.57, cont) * smoothstep(0.58, 0.76, urban);
          emissiveCol = vec3(1.0, 0.78, 0.36) * cities * nightMask * 1.65;
        } else if (uVariant == 5) {
          // Icy white-blue planet with frozen ridges
          float ice = fbm(p * 2.0);
          float cracks = abs(fbm(p * 4.8) - 0.5);
          vec3 snow = vec3(0.88, 0.95, 1.0);
          vec3 glacier = vec3(0.48, 0.74, 0.94);
          baseCol = mix(glacier, snow, smoothstep(0.35, 0.72, ice));
          baseCol = mix(vec3(0.24, 0.45, 0.72), baseCol, smoothstep(0.02, 0.12, cracks));
        } else if (uVariant == 6) {
          // Lava planet with pulsing molten orange cracks
          float crust = fbm(p * 2.4);
          float veins = 1.0 - smoothstep(0.0, 0.095, abs(fbm(p * 3.6 + vec3(uTime * 0.03)) - 0.5));
          baseCol = mix(vec3(0.08, 0.06, 0.07), vec3(0.20, 0.12, 0.11), crust);
          float pulse = 0.8 + 0.25 * sin(uTime * 2.2 + crust * 6.0);
          emissiveCol = mix(vec3(1.0, 0.24, 0.04), vec3(1.0, 0.78, 0.22), veins) * veins * 2.0 * pulse;
        } else if (uVariant == 7) {
          // Cratered moon
          float craters = fbm(p * 3.4);
          float fine = fbm(p * 7.2);
          baseCol = mix(vec3(0.44, 0.46, 0.52), vec3(0.80, 0.82, 0.86), smoothstep(0.32, 0.75, craters));
          baseCol *= 0.85 + 0.25 * fine;
        } else {
          // Sun-like boiling star
          float plasma = fbm(p * 2.6 + vec3(uTime * 0.16, -uTime * 0.12, uTime * 0.08));
          vec3 deepOrange = vec3(1.0, 0.42, 0.08);
          vec3 brightGold = vec3(1.0, 0.92, 0.58);
          vec3 sunCol = mix(deepOrange, brightGold, smoothstep(0.28, 0.78, plasma));
          sunCol += uAtmoColor * fresnel * 0.55;
          gl_FragColor = vec4(sunCol * 1.45, 1.0);
          return;
        }

        // Dynamic pass-by glow from the hero spaceship
        float shipDist = distance(vWorldPos, uShipLightPos);
        float shipGlow = uShipLightStrength * (1.0 / (1.0 + 0.04 * shipDist * shipDist));
        vec3 lit = baseCol * (0.09 + 0.95 * diffuse);
        lit += vec3(0.52, 0.82, 1.0) * shipGlow * 0.85;
        lit += uAtmoColor * fresnel * (0.28 + 0.52 * max(diffuse, 0.25));
        lit += emissiveCol;

        gl_FragColor = vec4(lit, 1.0);
      }
    `,
  });
}

export function createSpiralGalaxyShaderMaterial(
  pixelRatio: number,
  isDustLayer = false,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uOpacity: { value: isDustLayer ? 0.24 : 0.72 },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aRadius;
      attribute float aPhase;

      uniform float uTime;
      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vColor = aColor;
        // Differential rotation: inner stars spin faster than outer arms
        float speed = 0.055 / (0.28 + aRadius * 0.055);
        float angle = uTime * speed;
        float c = cos(angle);
        float s = sin(angle);
        vec3 rotated = vec3(
          position.x * c - position.z * s,
          position.y,
          position.x * s + position.z * c
        );

        vTwinkle = 0.82 + 0.18 * sin(uTime * 2.1 + aPhase);
        vec4 mvPosition = modelViewMatrix * vec4(rotated, 1.0);
        gl_PointSize = aSize * uPixelRatio * (135.0 / max(1.0, -mvPosition.z));
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        float d = distance(gl_PointCoord, vec2(0.5));
        if (d > 0.5) discard;
        float falloff = pow(max(0.0, 1.0 - d * 2.0), 2.6);
        gl_FragColor = vec4(vColor * vTwinkle, falloff * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
}

export const CinematicPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAberration: { value: 0.0018 },
    uVignette: { value: 0.34 },
    uGrain: { value: 0.016 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAberration;
    uniform float uVignette;
    uniform float uGrain;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 offset = vUv - vec2(0.5);
      float distSq = dot(offset, offset);
      vec2 shift = offset * distSq * uAberration * 4.0;

      float r = texture2D(tDiffuse, vUv + shift).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - shift).b;
      vec3 col = vec3(r, g, b);

      // Soft cinematic vignette
      float vig = smoothstep(0.88, 0.25, length(offset));
      col *= mix(1.0 - uVignette, 1.0, vig);

      // Subtle film grain weighted by luminance so deep black space stays black
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      float noise = (rand(vUv + fract(uTime * 0.37)) - 0.5) * uGrain * smoothstep(0.0, 0.05, luma);
      col += noise;

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};
