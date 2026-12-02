/**
 * Shared math, seeded PRNG, procedural noise (including Quilez eroded fBm & ridged noise
 * adapted from ssochi/land), and multi-scale sculpted terrain height utilities.
 *
 * Near the hero mound (z > -4.5), heights stay locked to the original diorama footing
 * so the Game Boy and Grasshopper sit at their exact calibrated poses; beyond the mound,
 * the terrain opens into rolling BotW grassy hills and a layered distant eroded mountain range.
 */

export function createRng(seed = 20260417) {
  let s = seed >>> 0;
  return function next() {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2Int(i, j) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function hash2Sin(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2Sin(ix, iz);
  const b = hash2Sin(ix + 1, iz);
  const c = hash2Sin(ix, iz + 1);
  const d = hash2Sin(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x, z, octaves = 3) {
  let value = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    value += amp * (valueNoise2D(x * freq, z * freq) * 2 - 1);
    freq *= 2.05;
    amp *= 0.5;
  }
  return value;
}

// Fast integer-hashed value noise in [0, 1] + derivatives (ported from ssochi/land src/core/noise.js)
export function vnoise(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2Int(i, j);
  const b = hash2Int(i + 1, j);
  const c = hash2Int(i, j + 1);
  const d = hash2Int(i + 1, j + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function vnoise3(x, y, z) {
  return (vnoise(x + z * 0.71, y - z * 0.37) + vnoise(y * 1.13 + 3.1, z - x * 0.6 + 7.7)) * 0.5;
}

function vnoiseD(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const dux = 6 * fx * (1 - fx);
  const duy = 6 * fy * (1 - fy);
  const a = hash2Int(i, j);
  const b = hash2Int(i + 1, j);
  const c = hash2Int(i, j + 1);
  const d = hash2Int(i + 1, j + 1);
  const k = a - b - c + d;
  return [
    a + (b - a) * ux + (c - a) * uy + k * ux * uy,
    dux * (b - a + k * uy),
    duy * (c - a + k * ux),
  ];
}

function seedOffset(seed) {
  return [(seed * 71.37) % 1000, (seed * 113.91) % 1000];
}

export function fbmLand(x, y, oct = 4, seed = 0) {
  const [sx, sy] = seedOffset(seed);
  x += sx;
  y += sy;
  let v = 0;
  let a = 0.5;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    v += a * vnoise(x, y);
    norm += a;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.2;
    a *= 0.5;
  }
  return v / norm;
}

export function ridgedNoise(x, y, oct = 4, seed = 0) {
  const [sx, sy] = seedOffset(seed);
  x += sx;
  y += sy;
  let v = 0;
  let a = 0.5;
  let w = 1;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    let k = 1 - Math.abs(vnoise(x, y) * 2 - 1);
    k *= k;
    k *= w;
    w = Math.min(1, k * 1.7);
    v += a * k;
    norm += a;
    x = x * 2.1 + 5.3;
    y = y * 2.1 - 2.7;
    a *= 0.5;
  }
  return v / norm;
}

// Quilez-style eroded fBm: steep slopes damp finer octaves -> crisp ridges & branching alpine valleys
export function erodedFbm(x, y, oct = 6, seed = 0) {
  const [sx, sy] = seedOffset(seed);
  x += sx;
  y += sy;
  let a = 0;
  let b = 0.5;
  let dx = 0;
  let dy = 0;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    const [v, nx, ny] = vnoiseD(x, y);
    dx += nx;
    dy += ny;
    a += (b * v) / (1 + dx * dx + dy * dy);
    norm += b;
    b *= 0.5;
    const x2 = 1.6 * x - 1.2 * y;
    const y2 = 1.2 * x + 1.6 * y;
    x = x2 + 17.1;
    y = y2 + 9.2;
  }
  return a / norm;
}

/**
 * Shared Hero Anchor Coordinates
 * Game Boy sits slightly center-right on a gentle grassy rise;
 * Grasshopper sits just in front-left of the Game Boy's face, playing it.
 */
export const HERO_LAYOUT = {
  gameboyPos: { x: 1.48, z: -0.32 },
  gameboyYaw: -0.44, // Angled gracefully toward the viewer & left-front
  gameboyTiltBack: -0.21, // ~12 degrees backward recline
  grasshopperPos: { x: 0.72, z: 0.62 },
};

// Smooth domain-warped hill helper (inspired by ssochi/land terrain/shape.js)
function smoothHill(x, z, cx, cz, rx, rz, height, warp = 0, seed = 1) {
  let dx = x - cx;
  let dz = z - cz;
  if (warp > 0) {
    const s = 1.2 / Math.max(rx, rz);
    dx += (fbmLand(x * s, z * s, 3, seed + 31) - 0.5) * warp * 2;
    dz += (fbmLand(x * s + 7.3, z * s - 2.9, 3, seed + 32) - 0.5) * warp * 2;
  }
  const d = Math.hypot(dx / rx, dz / rz);
  if (d >= 1) return 0;
  const w = smoothstep(1, 0, d);
  return height * w;
}

/**
 * Evaluates the multi-scale sculpted BotW terrain elevation at world (x, z):
 * 1. Cozy hero mound under the Game Boy & Grasshopper (exact footing preserved)
 * 2. Gentle valley drop behind the hero meadow creating crisp depth separation
 * 3. Layered sunlit rolling midground hills across left, center, and right
 * 4. Dramatic distant eroded mountain range wrapping the far horizon
 */
export function getTerrainHeight(x, z) {
  // === 1. HERO FOREGROUND MEADOW (identical footing for Game Boy & Grasshopper) ===
  const dxHero = x - 1.15;
  const dzHero = z - 0.1;
  const heroMound = 0.44 * Math.exp(-(dxHero * dxHero * 0.16 + dzHero * dzHero * 0.18));

  const dxLeft = x + 4.8;
  const dzLeft = z + 4.2;
  const backLeftHill = 0.24 * Math.exp(-(dxLeft * dxLeft * 0.045 + dzLeft * dzLeft * 0.05));

  const dxBackRight = x - 5.2;
  const dzBackRight = z + 4.8;
  const backRightHill = 0.78 * Math.exp(-(dxBackRight * dxBackRight * 0.038 + dzBackRight * dzBackRight * 0.045));

  // Gentle left valley dip so the Slide 1 editorial title breathes over open sky
  const leftValley = -0.32 * smoothstep(-0.6, -4.2, x) * smoothstep(4.5, -2.0, z);

  // Gentle foreground dip so foreground grass frames cleanly without obstructing the lens
  const fgDip = -0.22 * Math.exp(-((z - 4.0) * (z - 4.0) * 0.12));

  // Soft organic ground pillowing (fades smoothly into larger terrain swells in distance)
  const nearMicroMask = smoothstep(-28, -6, z);
  const micro =
    nearMicroMask *
    (0.11 * Math.sin(x * 0.52 + 0.4) * Math.cos(z * 0.48 - 0.3) +
      0.075 * fbm2D(x * 0.36 + 3.1, z * 0.36 - 1.7, 3));

  // Gently flatten the exact small patch under the grasshopper's stance for solid footing
  const dxG = x - HERO_LAYOUT.grasshopperPos.x;
  const dzG = z - HERO_LAYOUT.grasshopperPos.z;
  const stanceFlatten = Math.exp(-(dxG * dxG + dzG * dzG) * 1.4);

  let y =
    heroMound +
    backLeftHill +
    backRightHill +
    leftValley +
    fgDip +
    micro * (1 - 0.55 * stanceFlatten);

  // Everything beyond z = -4.5 blends seamlessly into the sweeping Hyrule valley & mountains
  const openWorldMask = smoothstep(-4.5, -16.0, z);
  if (openWorldMask <= 0) {
    return y;
  }

  // === 2. WIDE SUNLIT VALLEY FLOOR ===
  // Drops softly behind the hero mound so midground hills & distant peaks rise dramatically
  const valleyDrop = -2.35 * smoothstep(-6.0, -24.0, z) * smoothstep(-145.0, -48.0, z);

  // Broad pastoral rolling swells across the open plain
  const broadNoise =
    (fbmLand(x * 0.022, z * 0.022, 3, 2) - 0.46) * 3.8 * smoothstep(-8.0, -34.0, z);

  // === 3. LAYERED MIDGROUND ROLLING GRASSY HILLS (BotW Hyrule Field rhythm) ===
  // Left midground pastoral slope (stays softly below the editorial title column)
  const midHillLeft = smoothHill(x, z, -28, -54, 34, 28, 5.2, 7.5, 11);

  // Center-left distant sunlit knoll (gives layered horizon waves behind the valley)
  const midHillCenterLeft = smoothHill(x, z, -6, -86, 40, 32, 6.2, 9.5, 19);

  // Right midground sunlit grassy ridge (hosts our graceful BotW oak & bushes)
  const midHillRight = smoothHill(x, z, 28, -46, 32, 26, 6.8, 6.5, 27);

  // Deeper center-right rolling meadow hill behind the Game Boy
  const midHillFarRight = smoothHill(x, z, 52, -98, 56, 42, 13.5, 12.0, 37);

  // === 4. DISTANT ERODED MOUNTAIN RANGE (Quilez erodedFbm + ridged peaks) ===
  const distFromHero = Math.hypot(x * 0.72, Math.min(z + 6, 0));
  const mtnRing = smoothstep(95, 195, distFromHero) * smoothstep(-75, -135, z);
  let mountains = 0;
  if (mtnRing > 0) {
    const scale = 0.0085;
    const wx = x + (fbmLand(x * 0.006, z * 0.006, 3, 41) - 0.5) * 46;
    const wz = z + (fbmLand(x * 0.006 + 9, z * 0.006 - 4, 3, 42) - 0.5) * 46;

    const e0 = Math.max(0, (erodedFbm(wx * scale, wz * scale, 6, 53) - 0.18) / 0.46);
    const e = (e0 / (1 + 0.32 * e0)) * 1.32;
    const rg = ridgedNoise(wx * scale * 1.75, wz * scale * 1.75, 4, 61);
    const erodedHeight = Math.pow(e, 1.35) * (0.72 + 0.48 * rg);

    // Sculpt a balanced cinematic silhouette:
    // - Gentle misty blue peaks on far-left (low enough to keep title airy & clean)
    // - Open sky pass behind center-right so sunlit cumulus clouds frame the Game Boy
    // - Bold picturesque alpine peaks on far-left-edge, center-left horizon, and far-right!
    const leftPeak = smoothHill(x, z, -108, -220, 74, 62, 22.0, 14, 71);
    const centerLeftPeak = smoothHill(x, z, -36, -245, 62, 54, 15.5, 12, 79);
    const rightMassif = smoothHill(x, z, 118, -225, 92, 72, 34.0, 18, 83);
    const farRightRidge = smoothHill(x, z, 175, -175, 80, 68, 28.0, 15, 89);

    mountains =
      mtnRing * (4.0 + erodedHeight * 19.0) +
      (leftPeak + centerLeftPeak + rightMassif + farRightRidge) * (0.62 + 0.58 * rg);
  }

  y +=
    openWorldMask *
    (valleyDrop +
      broadNoise +
      midHillLeft +
      midHillCenterLeft +
      midHillRight +
      midHillFarRight +
      mountains);

  return y;
}

/**
 * Computes normalized surface normal of the terrain at (x, z).
 */
export function getTerrainNormal(x, z, targetVec3, eps = 0.08) {
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  targetVec3.set(hL - hR, 2 * eps, hD - hU).normalize();
  return targetVec3;
}

/**
 * Smoothstep helper
 */
export function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}
