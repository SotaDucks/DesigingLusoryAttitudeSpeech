import * as THREE from 'three';

/**
 * Shared stylized open-world rendering core inspired by ssochi/land (BotW / TotK art direction).
 * Provides:
 * - Exact sRGB color vector helpers (safe under Three.js r187 ColorManagement)
 * - Shared atmosphere, sun, wind, toon lighting, and shadow uniforms
 * - Common GLSL prelude: noise, wind gusts, cloud shadows, 4x4 PCF shadows, two-band BotW lighting,
 *   sky-blue aerial perspective fog, valley mist, and hue-preserving highlight shoulder + split-tone grade
 * - Shared meadow tone & clump functions used identically by terrain and GPU grass blades
 * - Startup GPU texture baker (painted sward + fractured rock albedo/normal/cavity) & leaf sprig atlas
 */

export const SHADOW_LAYER = 1;

/**
 * Parses a hex string directly into raw 0..1 sRGB components (THREE.Vector3),
 * bypassing Three.js linear ColorManagement so custom ShaderMaterials match calibrated sRGB palettes.
 */
export function srgbVec3(hex) {
  const h = typeof hex === 'string' ? parseInt(hex.replace('#', ''), 16) : hex;
  return new THREE.Vector3(
    ((h >> 16) & 255) / 255,
    ((h >> 8) & 255) / 255,
    (h & 255) / 255
  );
}

/**
 * Parses a hex color into a mutable sRGB RGB object { r, g, b } for procedural vertex colors.
 */
export function srgbRgb(hex) {
  const h = typeof hex === 'string' ? parseInt(hex.replace('#', ''), 16) : hex;
  return {
    r: ((h >> 16) & 255) / 255,
    g: ((h >> 8) & 255) / 255,
    b: (h & 255) / 255,
  };
}

export function lerpRgb(a, b, t) {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

export function mulRgb(c, s) {
  return { r: c.r * s, g: c.g * s, b: c.b * s };
}

// Calibrated BotW daytime meadow palette harmonized with the grasshopper's botanical greens
export const LAND_PAL = {
  root: srgbVec3('#496a33'),
  mid: srgbVec3('#749847'),
  tipA: srgbVec3('#d6ce7d'),
  tipB: srgbVec3('#adc166'),
  rockTint: new THREE.Vector3(1.02, 1.0, 0.98),
};

// Shared uniforms referenced across sky, terrain, GPU grass, and foliage props
export const LAND_U = {
  uTime: { value: 0 },
  uWind: { value: 0.44 },
  uWindDir: { value: new THREE.Vector2(0.86, -0.44).normalize() },

  // Warm late-morning / early-afternoon sun from upper back-right
  uSunDir: { value: new THREE.Vector3(0.58, 0.56, -0.59).normalize() },
  uSunColor: { value: new THREE.Vector3(1.08, 1.01, 0.87) },
  uSkyAmb: { value: new THREE.Vector3(0.36, 0.46, 0.59) },
  uGroundAmb: { value: new THREE.Vector3(0.24, 0.28, 0.20) },

  // Clear luminous BotW sky blue zenith & crisp sky-mist horizon
  uZenith: { value: srgbVec3('#4c88c4') },
  uFogColor: { value: srgbVec3('#c6dfe8') },
  uFogDensity: { value: 0.0044 },
  uHazeFar: { value: 0.42 },
  // Valley mist: x = base height, y = thickness, z = density (applied softly in far valley)
  uVFog: { value: new THREE.Vector3(1.5, 6.5, 0.0048) },

  uCloudCover: { value: 0.48 },
  uCloudSpeed: { value: 1.0 },
  uGlare: { value: 0.85 },

  // Live grass geometry & shading multipliers
  uGrassHeightScale: { value: 1.0 },
  uGrassWidthScale: { value: 1.0 },
  uGrassDensityScale: { value: 1.0 },
  uGrassClumpAmt: { value: 1.0 },
  uGrassGustGlow: { value: 1.0 },
  uGrassBacklight: { value: 1.0 },

  // BotW two-tone stylization: soft terminator over lifted, hue-rich cool-tinted shade
  uToon: { value: 0.78 },
  uShadeTint: { value: new THREE.Vector3(0.89, 0.96, 1.05) },

  // Custom depth shadow map (1024/2048 DepthTexture) for smooth shadows onto terrain & grass
  uShadowMap: { value: null },
  uShadowMatrix: { value: new THREE.Matrix4() },
  uShadowOn: { value: 0 },
  uShadowTexel: { value: 1 / 1024 },
};

// Common GLSL prelude shared by all land-style shaders
export const LAND_COMMON_GLSL = /* glsl */ `
uniform float uTime;
uniform float uWind;
uniform vec2 uWindDir;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmb;
uniform vec3 uGroundAmb;
uniform vec3 uFogColor;
uniform vec3 uZenith;
uniform float uFogDensity;
uniform float uHazeFar;
uniform vec3 uVFog;
uniform float uCloudCover;
uniform float uCloudSpeed;
uniform float uGlare;
uniform float uGrassHeightScale;
uniform float uGrassWidthScale;
uniform float uGrassDensityScale;
uniform float uGrassClumpAmt;
uniform float uGrassGustGlow;
uniform float uGrassBacklight;
uniform float uToon;
uniform vec3 uShadeTint;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowOn;
uniform float uShadowTexel;

float gShadow = 1.0;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

vec3 vnoiseD(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 du = 6.0 * f * (1.0 - f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  float k = a - b - c + d;
  return vec3(
    a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y,
    du.x * ((b - a) + k * u.y),
    du.y * ((c - a) + k * u.x)
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return v;
}

// Rolling sunlit wind gusts sweeping across the meadow
float gustAt(vec2 xz) {
  vec2 w = xz * 0.095 - uWindDir * uTime * (0.62 + uWind * 1.25);
  return smoothstep(0.42, 0.84, vnoise(w) * 0.62 + vnoise(w * 2.3 + 3.1) * 0.38);
}

// Soft drifting cloud shadows across rolling midground hills (gentle near hero so focal point stays radiant)
float cloudShadow(vec2 xz) {
  float c = fbm(xz * 0.017 + uWindDir * uTime * 0.022 + vec2(3.7, 1.3));
  float heroKeep = smoothstep(5.5, 18.0, length(xz - vec2(1.1, 0.1)));
  return 1.0 - (0.08 + 0.28 * heroKeep) * smoothstep(0.50, 0.69, c);
}

// 4x4 bilinear-weighted 3-texel box PCF shadow lookup (from ssochi/land)
float shadowAt(vec3 wp, vec3 N) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMatrix * vec4(wp + N * 0.032, 1.0);
  vec3 p = sc.xyz * 0.5 + 0.5;
  if (p.x <= 0.0 || p.y <= 0.0 || p.x >= 1.0 || p.y >= 1.0 || p.z >= 1.0) return 1.0;
  float edge = smoothstep(0.0, 0.08, min(min(p.x, p.y), min(1.0 - p.x, 1.0 - p.y)));
  vec2 t = p.xy / uShadowTexel - 0.5;
  vec2 f = fract(t);
  vec2 b = (floor(t) - 0.5) * uShadowTexel;
  float s = 0.0;
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      float wx = i == 0 ? 1.0 - f.x : i == 3 ? f.x : 1.0;
      float wy = j == 0 ? 1.0 - f.y : j == 3 ? f.y : 1.0;
      s += wx * wy * step(p.z - 0.0012, texture2D(uShadowMap, b + (vec2(float(i), float(j)) + 0.5) * uShadowTexel).r);
    }
  }
  return mix(1.0, s / 9.0, edge);
}

// BotW stylized two-band lighting with lifted, hue-enriched cool shadows
vec3 lighting(vec3 alb, vec3 N, vec3 wp, float sharp) {
  float ndl = dot(N, uSunDir);
  float diff = smoothstep(-0.12 + sharp * 0.12, 0.52 - sharp * 0.30, ndl)
             * mix(0.70, 1.0, smoothstep(0.0, 0.8, ndl));
  gShadow = shadowAt(wp, N) * cloudShadow(wp.xz);
  vec3 amb = mix(uGroundAmb, uSkyAmb, N.y * 0.5 + 0.5) * 1.18
           + uGroundAmb * 0.32 * (1.0 - abs(N.y));
  float L = diff * gShadow;
  float t = uToon;
  float lit = mix(L, smoothstep(0.20, 0.50, L) * 0.82 + L * 0.18, t);
  vec3 ambT = amb * (1.0 + 0.72 * t);
  float lum = dot(alb, vec3(0.299, 0.587, 0.114));
  vec3 shade = mix(alb, max(mix(vec3(lum), alb, 1.35), 0.0), t * 0.68) * ambT * mix(vec3(1.0), uShadeTint, t);
  return mix(shade, alb * (ambT + uSunColor * (1.0 - 0.30 * t)), lit);
}

// Height fog + BotW sky-blue aerial perspective + gentle distant valley mist
vec3 applyFog(vec3 c, vec3 wp) {
  vec3 dv = wp - cameraPosition;
  float d = length(dv);
  float hAvg = max(0.5 * (wp.y + cameraPosition.y), 0.0);
  float f = 1.0 - exp(-d * uFogDensity * exp(-hAvg / 85.0));
  f = 1.0 - (1.0 - f) * (1.0 - uHazeFar * smoothstep(75.0, 340.0, d));
  float s = pow(max(dot(dv / max(d, 1e-4), uSunDir), 0.0), 6.0);
  // Distant mountains shift into serene atmospheric sky blue instead of washing out flat white
  vec3 fc = mix(uFogColor, mix(uFogColor, uZenith, 0.58) * 0.90, smoothstep(32.0, 210.0, d) * (1.0 - s * 0.75));
  fc = mix(fc, uSunColor * 0.92 + uFogColor * 0.22, s * 0.42);
  c = mix(c, fc, f);

  // Subtle drifting mist banks nestled in the distant valley floor (kept clear of foreground meadow)
  if (uVFog.z > 0.0 && d > 18.0) {
    float farMask = smoothstep(20.0, 62.0, d);
    float H = uVFog.y;
    float dy = dv.y;
    float k = abs(dy) > 0.05 ? (1.0 - exp(-dy / H)) / (dy / H) : 1.0;
    float od = min(uVFog.z * d * exp(-(cameraPosition.y - uVFog.x) / H) * k, 4.0) * farMask;
    vec2 q = wp.xz * 0.015 + uWindDir * uTime * 0.016;
    float bank = smoothstep(0.28, 0.72, vnoise(q) * 0.65 + vnoise(q * 2.5 + 5.2) * 0.35);
    float fv = 1.0 - exp(-od * (0.14 + 0.86 * bank));
    vec3 mist = mix(uFogColor, vec3(1.0), 0.28) * (0.88 + 0.20 * max(uSunDir.y, 0.0)) + uSunColor * s * 0.28;
    c = mix(c, mist, fv * 0.68);
  }
  return c;
}

// Hue-preserving highlight roll-off + BotW airy colour grade (from ssochi/land post.js)
vec3 shoulder(vec3 c) {
  float m = max(max(c.r, c.g), c.b);
  if (m <= 0.72) return c;
  float k = 0.72 + 0.28 * (1.0 - exp(-(m - 0.72) / 0.32));
  return mix(c * (k / m), vec3(k), smoothstep(0.98, 1.95, m) * 0.72);
}

vec3 botwGrade(vec3 c) {
  c = shoulder(max(c, 0.0));
  c = c * (1.0 - 0.065 * uToon) + vec3(0.055, 0.064, 0.072) * uToon;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 0.98 + 0.08 * uToon);
  c = mix(c * vec3(0.95, 0.99, 1.05), c, smoothstep(0.06, 0.48, l));
  c = mix(c, c * vec3(1.03, 1.00, 0.94), smoothstep(0.62, 1.0, l));
  return clamp(c, 0.0, 1.0);
}

// Exact sRGB -> Linear conversion so BotW shaders blend seamlessly in the linear HDR + MSAA + Bokeh target
vec3 srgbToLinear(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow((c + 0.055) / 1.055, vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}
`;

// Meadow colour & clump field shared seamlessly between terrain surface and GPU grass blades
export const GRASS_TONE_GLSL = /* glsl */ `
float grassClump(vec2 xz) {
  return vnoise(xz * 1.05 + 3.7) * 0.64 + vnoise(xz * 2.8 - 1.3) * 0.36;
}

void grassTone(vec2 xz, out vec3 midc, out vec3 tip) {
  float pn = fbm(xz * 0.065);
  float pn2 = vnoise(xz * 0.22 + 7.0);
  float big = fbm(xz * 0.015 + 13.0);
  tip = mix(uTipB, uTipA, smoothstep(0.34, 0.70, pn));
  tip = mix(tip, vec3(0.88, 0.82, 0.46), smoothstep(0.55, 0.74, big) * 0.44);
  tip = mix(tip, vec3(0.56, 0.72, 0.40), smoothstep(0.45, 0.26, big) * 0.42);
  midc = mix(uMid * (0.87 + 0.26 * pn2), vec3(0.33, 0.52, 0.31), smoothstep(0.45, 0.26, big) * 0.50);
}
`;

/**
 * Factory for land-style stylized ShaderMaterials sharing LAND_U + LAND_COMMON_GLSL.
 */
export function createLandMaterial(vs, fs, extraUniforms = {}, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: Object.assign({}, LAND_U, extraUniforms),
    vertexShader: LAND_COMMON_GLSL + vs,
    fragmentShader: LAND_COMMON_GLSL + fs,
    ...opts,
  });
}

// =====================================================================
// Startup GPU Texture Baker (ported from ssochi/land src/render/texgen.js)
// =====================================================================

const TEX_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const TEX_LIB = /* glsl */ `
varying vec2 vUv;
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float pnoise(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  float a = h12(mod(i, per)), b = h12(mod(i + vec2(1.0, 0.0), per));
  float c = h12(mod(i + vec2(0.0, 1.0), per)), d = h12(mod(i + 1.0, per));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float pfbm(vec2 p, float per) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * pnoise(p, per); p *= 2.0; per *= 2.0; a *= 0.5; }
  return v;
}
vec3 pvoro(vec2 p, vec2 per, out vec2 rel, out vec2 id) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0;
  rel = vec2(0.0); id = vec2(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y)), c = mod(i + g, per);
      vec2 r = g + h22(c) * 0.9 + 0.05 - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; rel = -r; id = c; }
      else if (d < d2) d2 = d;
    }
  }
  return vec3(sqrt(d1), sqrt(d2), h12(id + 17.3));
}
`;

// Painted overlapping meadow blade strokes (modulation: r = brightness, g = tipness, a = height)
const SWARD_FS = /* glsl */ `
void main() {
  const float N = 22.0;
  vec2 p = vUv * N;
  float top = -1.0, bright = 0.62, tipness = 0.15, h = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      for (int k = 0; k < 3; k++) {
        vec2 base = floor(p) + vec2(float(x), float(y));
        vec2 cell = mod(base, N);
        vec2 c = base + h22(cell + float(k) * 13.7);
        float a = h12(cell + float(k) * 7.1) * 6.2831;
        float len = 0.55 + h12(cell + float(k) * 3.3) * 0.75;
        float wid = 0.10 + h12(cell + float(k) * 9.9) * 0.08;
        vec2 d = vec2(cos(a), sin(a));
        vec2 o = p - c;
        float t = clamp(dot(o, d) / len + 0.5, 0.0, 1.0);
        float dist = length(o - d * (t - 0.5) * len);
        float wt = wid * (1.0 - t * 0.85);
        float cover = 1.0 - smoothstep(wt * 0.6, wt, dist);
        float order = h12(cell + float(k) * 21.1);
        if (cover > 0.5 && order > top) {
          top = order;
          bright = 0.78 + 0.45 * order + 0.15 * t;
          tipness = smoothstep(0.4, 1.0, t) * (0.4 + 0.6 * h12(cell + float(k) * 5.5));
          h = 0.35 + 0.55 * order * (1.0 - dist / max(wt, 1e-4) * 0.5);
        }
      }
    }
  }
  float clump = pfbm(vUv * 5.0, 5.0);
  gl_FragColor = vec4(bright * (0.85 + 0.3 * clump) * 0.82, tipness, 0.0, h);
}
`;

// Fractured stone slabs for distant mountain rock faces and mossy boulders
const ROCK_FS = /* glsl */ `
void main() {
  vec2 uv = vUv;
  vec2 w = vec2(pfbm(uv * 3.0, 3.0), pfbm(uv * 3.0 + 7.3, 3.0)) - 0.5;
  vec2 q = uv + w * vec2(0.1, 0.18);
  vec2 rel, id;
  vec3 v = pvoro(q * vec2(5.0, 3.0), vec2(5.0, 3.0), rel, id);
  vec2 dir = h22(id + 3.1) * 2.0 - 1.0;
  float gap = v.y - v.x;
  float bevel = smoothstep(0.0, 0.4, gap);
  float slab = 0.5 + dot(rel, dir) * 0.6 + (h12(id + 5.0) - 0.5) * 0.3;
  float seen = smoothstep(0.3, 0.65, pnoise(q * 9.0 + 4.0, 9.0));
  vec2 rel2, id2;
  vec3 v2 = pvoro(q * vec2(12.0, 7.0) + w * 2.0, vec2(12.0, 7.0), rel2, id2);
  float sub = 1.0 - smoothstep(0.0, 0.09, v2.y - v2.x);
  float lump = pfbm(uv * 7.0 + 2.0, 7.0);
  float grain = pfbm(uv * 28.0, 28.0);
  float fine = pnoise(uv * 112.0, 112.0);
  float h = slab * mix(mix(0.8, 0.3, seen), 1.0, bevel) + (lump - 0.5) * 0.5 - sub * 0.08 * bevel * seen + (grain - 0.5) * 0.16 + (fine - 0.5) * 0.04;
  float crack = (1.0 - smoothstep(0.0, 0.06, gap)) * seen;
  vec3 c = mix(vec3(0.66, 0.63, 0.60), vec3(0.88, 0.85, 0.80), v.z * 0.4 + lump * 0.6);
  c *= 1.0 - crack * 0.3;
  c *= 1.0 - sub * 0.1 * bevel * seen;
  c *= 1.0 + (1.0 - smoothstep(0.05, 0.22, gap)) * (1.0 - crack) * 0.08;
  c *= 0.9 + 0.2 * grain + (fine - 0.5) * 0.1;
  gl_FragColor = vec4(c, clamp(h, 0.0, 1.0));
}
`;

// Normal (rgb) + cavity AO (a) derived from baked height channel
const NORMAL_FS = /* glsl */ `
uniform sampler2D tH;
uniform vec2 uTexel;
uniform float uStrength;
float H(vec2 o) { return texture2D(tH, vUv + o * uTexel).a; }
void main() {
  float l = H(vec2(-1.0, 0.0)), r = H(vec2(1.0, 0.0));
  float d = H(vec2(0.0, -1.0)), u = H(vec2(0.0, 1.0));
  float c = H(vec2(0.0));
  vec3 n = normalize(vec3((l - r) * uStrength, (d - u) * uStrength, 1.0));
  float m = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785;
    m += H(vec2(cos(a), sin(a)) * 3.0) + H(vec2(cos(a + 0.39), sin(a + 0.39)) * 9.0);
  }
  float cav = clamp(0.62 + (c - m / 16.0) * 3.5, 0.0, 1.0);
  gl_FragColor = vec4(n * 0.5 + 0.5, cav);
}
`;

/**
 * Bakes tileable mipmapped sward & rock textures on the GPU once at startup.
 */
export function bakeLandTextures(renderer) {
  const bakeScene = new THREE.Scene();
  const bakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  bakeScene.add(quad);

  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const makeTarget = (size) => {
    const rt = new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
    });
    rt.texture.anisotropy = aniso;
    return rt;
  };

  const drawPass = (fs, rt, uniforms = {}) => {
    quad.material = new THREE.ShaderMaterial({
      vertexShader: TEX_VS,
      fragmentShader: TEX_LIB + fs,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });
    const prevTarget = renderer.getRenderTarget();
    const prevTone = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(rt);
    renderer.render(bakeScene, bakeCam);
    renderer.setRenderTarget(prevTarget);
    renderer.toneMapping = prevTone;
    quad.material.dispose();
  };

  const specs = {
    sward: [SWARD_FS, 512, 1.45],
    rock: [ROCK_FS, 512, 5.8],
  };

  const out = {};
  for (const [name, [fs, size, strength]] of Object.entries(specs)) {
    const albedoRT = makeTarget(size);
    const normalRT = makeTarget(size);
    drawPass(fs, albedoRT);
    drawPass(NORMAL_FS, normalRT, {
      tH: { value: albedoRT.texture },
      uTexel: { value: new THREE.Vector2(1 / size, 1 / size) },
      uStrength: { value: strength },
    });
    out[name] = { albedo: albedoRT.texture, normal: normalRT.texture, targets: [albedoRT, normalRT] };
  }

  quad.geometry.dispose();
  return out;
}

/**
 * Generates the painted leaf-card atlas (left half: broadleaf sprig cluster, right half: conifer spruce sprays).
 * Directly adapted from ssochi/land src/render/textures.js.
 */
let _leafTexCache = null;
export function getLeafAtlasTexture() {
  if (_leafTexCache) return _leafTexCache;

  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = S * 2;
  cv.height = S;
  const g = cv.getContext('2d');

  // Seeded mulberry32 RNG
  let seed = 99 >>> 0;
  const R = () => {
    seed += 0x6d2b79f5;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const grey = (v) => {
    const c = Math.round(Math.min(255, Math.max(0, v)));
    return `rgb(${c},${c},${c})`;
  };

  // Left half: broadleaf sprig clusters
  const blade = (x, y, len, w, ang, sh) => {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    for (const sd of [1, -1]) {
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(sd * w * 1.25, -len * 0.18, sd * w * 0.95, -len * 0.78, 0, -len);
      g.closePath();
      g.fillStyle = grey(sd > 0 ? sh : sh * 0.8);
      g.fill();
    }
    g.strokeStyle = grey(sh * 0.62);
    g.lineWidth = S * 0.004;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -len * 0.85);
    g.stroke();
    g.restore();
  };

  g.lineCap = 'round';
  for (let k = 0; k < 12; k++) {
    const a = R() * 6.283;
    const rr = Math.sqrt(R()) * S * 0.2;
    blade(
      S / 2 + Math.cos(a) * rr,
      S / 2 + Math.sin(a) * rr,
      S * (0.1 + R() * 0.03),
      S * 0.036,
      a + Math.PI / 2 + (R() - 0.5),
      95 + R() * 30
    );
  }

  const sprigs = 10;
  for (let f = 0; f < sprigs; f++) {
    const a = (f / sprigs) * 6.283 + (R() - 0.5) * 0.5;
    const len = S * (0.25 + R() * 0.07);
    const bend = (R() - 0.5) * 0.8;
    const x0 = S / 2 + (R() - 0.5) * S * 0.08;
    const y0 = S / 2 + (R() - 0.5) * S * 0.08;
    const base = 125 + (f / sprigs) * 90 + R() * 25;
    const at = (t) => {
      const m = a + bend * t * 0.5;
      return [x0 + Math.cos(m) * len * t, y0 + Math.sin(m) * len * t, a + bend * t];
    };
    g.strokeStyle = grey(base * 0.55);
    g.lineWidth = S * 0.007;
    g.beginPath();
    g.moveTo(x0, y0);
    for (let t = 0.1; t <= 1.001; t += 0.1) {
      const [x, y] = at(t);
      g.lineTo(x, y);
    }
    g.stroke();
    let sd = R() < 0.5 ? 1 : -1;
    for (let t = 0.22; t < 0.95; t += 0.15 + R() * 0.05, sd = -sd) {
      const [x, y, b] = at(t);
      const l = S * (0.1 + R() * 0.035) * (0.8 + 0.3 * Math.sin(t * 3.1));
      blade(x, y, l, l * 0.34, b + Math.PI / 2 + sd * (0.75 + R() * 0.3), base + R() * 40);
    }
    const [x, y, b] = at(1);
    blade(x, y, S * (0.11 + R() * 0.025), S * 0.04, b + Math.PI / 2, base + 30 + R() * 25);
  }

  // Right half: spruce needle sprays
  const line = (x, y, x2, y2, w, sh) => {
    g.strokeStyle = `rgb(${sh},${sh},${sh})`;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x2, y2);
    g.stroke();
  };
  for (let f = 0; f < 7; f++) {
    const a = -Math.PI / 2 + (f / 6 - 0.5) * 1.5 + (R() - 0.5) * 0.2;
    const len = S * (0.5 + R() * 0.3) * (1 - Math.abs(f / 6 - 0.5) * 0.5);
    const x0 = S * 1.5 + (R() - 0.5) * S * 0.1;
    const y0 = S * 0.94;
    const base = Math.round(130 + R() * 60);
    line(x0, y0, x0 + Math.cos(a) * len, y0 + Math.sin(a) * len, S * 0.012, base);
    for (let t = 0.08; t < 1; t += 0.045) {
      const px = x0 + Math.cos(a) * len * t;
      const py = y0 + Math.sin(a) * len * t;
      const nl = S * 0.11 * (1 - t * 0.7);
      for (const sd of [-1, 1]) {
        const b = a + sd * (0.75 + R() * 0.25);
        const sh = Math.round(150 + R() * 105);
        line(px, py, px + Math.cos(b) * nl, py + Math.sin(b) * nl, S * (0.007 + R() * 0.005), sh);
      }
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  _leafTexCache = tex;
  return tex;
}
