import * as THREE from 'three';
import {
  LAND_PAL,
  SHADOW_LAYER,
  createLandMaterial,
  getLeafAtlasTexture,
  lerpRgb,
  mulRgb,
  srgbRgb,
} from './land-core.js';
import { createRng, getTerrainHeight, getTerrainNormal, smoothstep, vnoise, vnoise3 } from './utils.js';

/**
 * Stylized BotW-inspired botanical props & landscape dressing adapted from ssochi/land:
 * - Broadleaf lobe-crown oak trees with projected-normal sprig leaf cards (crown.js + trees.js)
 * - Stacked-skirt stylized conifers/pines for distant hillside groves (trees.js)
 * - Soft foliage bushes (trees.js)
 * - Rounded half-space sculpted mossy rocks using baked triplanar rock texture (rocks.js)
 * - Delicate meadow wildflowers: daisies, buttercups, white yarrow umbels, and soft lupines (flowers.js)
 */

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

class MeshBuilder {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.s = [];
    this.uv = [];
    this.k = [];
    this.i = [];
  }

  v(x, y, z, nx, ny, nz, col, sw = 0, u = 0, w = 0, card = 0) {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.c.push(col.r, col.g, col.b);
    this.s.push(sw);
    this.uv.push(u, w);
    this.k.push(card);
    return this.p.length / 3 - 1;
  }

  tri(a, b, c) {
    this.i.push(a, b, c);
  }

  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.s, 1));
    g.setAttribute('aUV', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aCard', new THREE.Float32BufferAttribute(this.k, 1));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

const ICO_CACHE = {};
function icoDirs(detail) {
  if (ICO_CACHE[detail]) return ICO_CACHE[detail];
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const out = [];
  for (let i = 0; i < p.count; i++) {
    out.push(V3(p.getX(i), p.getY(i), p.getZ(i)).normalize());
  }
  g.dispose();
  ICO_CACHE[detail] = out;
  return out;
}

const ICO_IDX_CACHE = {};
function icoIndexed(detail) {
  if (ICO_IDX_CACHE[detail]) return ICO_IDX_CACHE[detail];
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const map = new Map();
  const verts = [];
  const idx = [];
  for (let i = 0; i < p.count; i++) {
    const v = V3(p.getX(i), p.getY(i), p.getZ(i)).normalize();
    const key = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
    if (!map.has(key)) {
      map.set(key, verts.length);
      verts.push(v);
    }
    idx.push(map.get(key));
  }
  g.dispose();
  ICO_IDX_CACHE[detail] = { verts, idx };
  return ICO_IDX_CACHE[detail];
}

function addTube(mb, pts, radii, segs, colorFn, swayFn) {
  const rings = [];
  let prevN = null;
  for (let k = 0; k < pts.length; k++) {
    const T = pts[Math.min(k + 1, pts.length - 1)]
      .clone()
      .sub(pts[Math.max(k - 1, 0)])
      .normalize();
    const Nn = prevN
      ? prevN.clone().sub(T.clone().multiplyScalar(prevN.dot(T))).normalize()
      : (Math.abs(T.y) < 0.9 ? V3(0, 1, 0) : V3(1, 0, 0)).cross(T).normalize();
    prevN = Nn;
    const B = T.clone().cross(Nn);
    const ring = [];
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const dir = Nn.clone().multiplyScalar(Math.cos(a)).add(B.clone().multiplyScalar(Math.sin(a)));
      const P = pts[k].clone().add(dir.clone().multiplyScalar(radii[k]));
      ring.push(mb.v(P.x, P.y, P.z, dir.x, dir.y, dir.z, colorFn(k / (pts.length - 1), a, P), swayFn(P)));
    }
    rings.push(ring);
  }
  for (let k = 0; k < rings.length - 1; k++) {
    for (let s = 0; s < segs; s++) {
      const a = rings[k][s];
      const b = rings[k][s + 1];
      const c = rings[k + 1][s];
      const d = rings[k + 1][s + 1];
      mb.tri(a, b, c);
      mb.tri(b, d, c);
    }
  }
}

function addBlob(mb, C, r, detail, o) {
  const dirs = icoDirs(detail);
  const ncen = o.ncenter || C;
  const nb = o.nblend != null ? o.nblend : 0.6;
  const lump = o.lump != null ? o.lump : 0.25;
  const sq = o.squash || 1;
  const seed = o.seed || 0;
  for (let t = 0; t < dirs.length; t += 3) {
    const ids = [];
    for (let q = 0; q < 3; q++) {
      const d = dirs[t + q];
      const f = 1 + lump * (vnoise3(d.x * 2.3 + seed, d.y * 2.3, d.z * 2.3 - seed) - 0.5) * 2;
      const P = V3(C.x + d.x * r * f, C.y + d.y * r * f * sq, C.z + d.z * r * f);
      const nn = P.clone().sub(ncen).normalize().multiplyScalar(nb).add(d.clone().multiplyScalar(1 - nb)).normalize();
      ids.push(mb.v(P.x, P.y, P.z, nn.x, nn.y, nn.z, o.color(P, d), o.sway(P), 0, 0, o.card || 0));
    }
    mb.tri(ids[0], ids[1], ids[2]);
  }
}

function addPetal(mb, base, dir, len, wid, tilt, cup, colA, colB, sw) {
  const side = V3(-dir.z, 0, dir.x);
  const S = 4;
  const ids = [];
  for (let s = 0; s <= S; s++) {
    const t = s / S;
    const w = wid * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.15)) * (t < 0.15 ? 0.5 : 1);
    const lift = Math.sin(tilt) * len * t + cup * len * t * t;
    const C = base.clone().add(dir.clone().multiplyScalar(Math.cos(tilt) * len * t));
    C.y += lift;
    const nrm = V3(-dir.x * (0.4 + cup), 1, -dir.z * (0.4 + cup)).normalize();
    const col = lerpRgb(colA, colB, t);
    const L = C.clone().add(side.clone().multiplyScalar(-w * 0.5));
    const R = C.clone().add(side.clone().multiplyScalar(w * 0.5));
    ids.push([
      mb.v(L.x, L.y, L.z, nrm.x, nrm.y, nrm.z, col, sw(L)),
      mb.v(R.x, R.y, R.z, nrm.x, nrm.y, nrm.z, col, sw(R)),
    ]);
  }
  for (let s = 0; s < S; s++) {
    const [a, b] = ids[s];
    const [c, d] = ids[s + 1];
    mb.tri(a, c, b);
    mb.tri(b, c, d);
  }
}

function addCards(mb, C, r, count, o) {
  const R = createRng((o.seed || 0) * 131 + 7);
  const ncen = o.ncenter || C;
  const nb = o.nblend != null ? o.nblend : 0.75;
  const sq = o.squash || 1;
  const u0 = o.atlas === 'needle' ? 0.5 : 0;
  for (let k = 0; k < count; k++) {
    let d;
    do {
      const u = R() * 2 - 1;
      const a = R() * 6.283;
      const sn = Math.sqrt(1 - u * u);
      d = V3(sn * Math.cos(a), u, sn * Math.sin(a));
    } while (d.y < -0.5 && R() < 0.75);
    const dist = r * (0.5 + R() * 0.55);
    const P = V3(C.x + d.x * dist, C.y + d.y * dist * sq, C.z + d.z * dist);
    const sz = r * (o.size || 0.8) * (0.75 + R() * 0.5);
    const nrm = d.clone().add(V3(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(1.1)).normalize();
    const t1 = (Math.abs(nrm.y) < 0.9 ? V3(0, 1, 0) : V3(1, 0, 0)).cross(nrm).normalize();
    const t2 = nrm.clone().cross(t1);
    const rot = R() * 6.283;
    const ax = t1.clone().multiplyScalar(Math.cos(rot)).addScaledVector(t2, Math.sin(rot));
    const ay = nrm.clone().cross(ax);
    const h = sz * 0.5;
    const tint = 0.92 + R() * 0.16;
    const ids = [
      [-1, -1, 0, 0],
      [1, -1, 1, 0],
      [1, 1, 1, 1],
      [-1, 1, 0, 1],
    ].map(([a, b, u, w]) => {
      const Q = P.clone().addScaledVector(ax, a * h).addScaledVector(ay, b * h);
      const nn = Q.clone().sub(ncen).normalize().multiplyScalar(nb).add(d.clone().multiplyScalar(1 - nb)).normalize();
      return mb.v(Q.x, Q.y, Q.z, nn.x, nn.y, nn.z, mulRgb(o.color(Q, nn), tint), o.sway(Q), u0 + u * 0.5, w, 1);
    });
    mb.tri(ids[0], ids[1], ids[2]);
    mb.tri(ids[0], ids[2], ids[3]);
  }
}

// =====================================================================
// Broadleaf Oak Tree (lobe crown + organic limbs + projected-normal leaf cards)
// Adapted from ssochi/land src/objects/crown.js & trees.js
// =====================================================================

function crownLobes(R, C, rx, ry, n, rmin, rmax) {
  const lobes = [
    {
      c: V3(C.x + (R() - 0.5) * rx * 0.2, C.y + ry * 0.45, C.z + (R() - 0.5) * rx * 0.2),
      r: rmax * (0.9 + R() * 0.1),
    },
  ];
  for (let tries = 0; lobes.length < n && tries < n * 200; tries++) {
    const u = R() * 2 - 1;
    const a = R() * 6.283;
    const s = Math.sqrt(1 - u * u);
    const d = V3(s * Math.cos(a), u, s * Math.sin(a));
    if (d.y < -0.25 || (d.y < 0 && R() < 0.5)) continue;
    const k = 0.45 + R() * 0.5;
    const r = rmin + (rmax - rmin) * Math.pow(R(), 0.7);
    const c = V3(C.x + d.x * rx * k, C.y + d.y * ry * k, C.z + d.z * rx * k);
    if (lobes.some((L) => L.c.distanceTo(c) < (L.r + r) * 0.5)) continue;
    lobes.push({ c, r });
  }
  return lobes;
}

export function makeOakGeometry(seed, big = false, lod = 0) {
  const R = createRng(seed);
  const mb = new MeshBuilder();

  const trunkH = big ? 3.2 + R() * 0.7 : 2.5 + R() * 0.7;
  const rx = big ? 6.6 + R() * 1.0 : 4.2 + R() * 0.6;
  const ry = big ? 3.9 + R() * 0.5 : 3.2 + R() * 0.45;
  const rmax = big ? 2.6 : 1.9;
  const sq = 0.82;
  const C = V3((R() - 0.5) * 0.6, trunkH + ry * 0.96, (R() - 0.5) * 0.6);
  const top = C.y + ry;
  const bot = C.y - ry;
  const lobes = crownLobes(
    R,
    C,
    rx - rmax * 0.65,
    ry - rmax * 0.55,
    big ? 14 : 10,
    rmax * 0.58,
    rmax
  );
  const sway = (P) => Math.pow(clamp(P.y / top, 0, 1), 1.7) * 0.42 + (0.025 * Math.hypot(P.x, P.z)) / rx;

  // Trunk & primary sweeping limbs into lobe clusters
  const bark = srgbRgb('#968670');
  const barkD = srgbRgb('#6a5a47');
  const moss = srgbRgb('#889a56');
  const barkFn = (t, a, P) => {
    const c = lerpRgb(barkD, bark, 0.35 + 0.65 * vnoise(a * 2 + seed, P.y * 1.5));
    return lerpRgb(c, moss, smoothstep(0.45, 0.8, vnoise(a * 1.3 + seed * 0.7, P.y * 0.35)) * 0.55);
  };

  const leanX = (R() - 0.5) * 0.25;
  const leanZ = (R() - 0.5) * 0.25;
  const ph = R() * 6.283;
  const baseR = big ? 0.66 : 0.42;
  const trunkPts = [];
  const trunkRad = [];
  for (let k = 0; k <= 6; k++) {
    const t = k / 6;
    const w = 0.32 * Math.sin(t * 3.1 + ph) * t;
    trunkPts.push(
      V3(
        leanX * t * t * trunkH + w * Math.cos(ph),
        k === 0 ? -0.55 : t * trunkH,
        leanZ * t * t * trunkH + w * Math.sin(ph)
      )
    );
    trunkRad.push(k === 0 ? baseR * 1.45 : baseR * (1 - t * 0.36));
  }
  addTube(mb, trunkPts, trunkRad, lod ? 5 : 8, barkFn, sway);

  // Curved primary limbs radiating from trunk crown into outer lobes
  const Ttop = trunkPts[trunkPts.length - 1];
  const limbCount = big ? 5 : 4;
  for (let i = 0; i < limbCount; i++) {
    const targetLobe = lobes[Math.min(lobes.length - 1, 1 + Math.floor((i * (lobes.length - 1)) / limbCount))];
    const D = targetLobe.c.clone().sub(Ttop).multiplyScalar(0.84);
    const P1 = Ttop.clone().addScaledVector(D, 0.48);
    P1.y -= D.y * 0.24;
    const bow = (R() - 0.5) * 0.55;
    P1.x -= D.z * bow * 0.3;
    P1.z += D.x * bow * 0.3;
    const pts = [];
    const rads = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      const q = Ttop.clone()
        .multiplyScalar((1 - t) * (1 - t))
        .addScaledVector(P1, 2 * t * (1 - t))
        .addScaledVector(Ttop.clone().add(D), t * t);
      pts.push(q);
      rads.push(baseR * 0.56 * (1 - t * 0.72));
    }
    addTube(mb, pts, rads, lod ? 4 : 6, barkFn, sway);
  }

  // Lush BotW oak canopy palette (saturated emerald-to-sunlit-chartreuse)
  const hue = 0.95 + R() * 0.1;
  const Pdark = mulRgb(srgbRgb('#467832'), hue);
  const Pmid = mulRgb(srgbRgb('#73a63e'), hue);
  const Plight = mulRgb(srgbRgb('#b6d45d'), hue);

  const leafCol = (Q, L, lh, depth) => {
    const tl = clamp(((Q.y - L.c.y) / (L.r * sq)) * 0.5 + 0.5, 0, 1);
    const tc = clamp((Q.y - bot) / Math.max(top - bot, 0.1), 0, 1);
    let c = lerpRgb(Pdark, Pmid, smoothstep(0.05, 0.6, tl * 0.6 + tc * 0.4));
    c = lerpRgb(c, Plight, smoothstep(0.55, 1, tl) * (0.45 + 0.55 * tc));
    return mulRgb(c, (0.74 + 0.28 * depth) * lh);
  };

  const UP = V3(0, 0.35, 0);
  const nrmFn = (Q, L) => {
    const a = Q.clone().sub(L.c).divideScalar(L.r);
    const b = V3((Q.x - C.x) / rx, (Q.y - C.y) / ry, (Q.z - C.z) / rx);
    return a.multiplyScalar(0.6).addScaledVector(b, 0.4).add(UP).normalize();
  };

  const leafSize = big ? 1.8 : 1.4;
  const density = lod ? 1.05 : big ? 1.7 : 2.3;
  const keep = lod ? 2 : 1;
  const cardScale = Math.sqrt(keep) * (lod ? 1.04 : 1.0);

  lobes.forEach((L, li) => {
    const lh = 0.93 + vnoise(li * 3.7 + seed, 1.3) * 0.14;
    const nc = L.c.clone().lerp(C, 0.4);
    nc.y -= L.r * 0.35;
    addBlob(mb, L.c, L.r * 0.64, 1, {
      card: 12,
      ncenter: nc,
      nblend: 0.85,
      lump: 0.28,
      seed: seed + li * 7,
      squash: sq,
      sway,
      color: (Q) => mulRgb(leafCol(Q, L, lh, 0.45), 0.9),
    });

    const area = 4 * Math.PI * L.r * L.r;
    const n = Math.round(area * density);
    const RC = createRng(seed * 977 + li * 31 + 5);
    for (let k = 0; k < n; k++) {
      const u = RC() * 2 - 1;
      const a = RC() * 6.283;
      const s = Math.sqrt(1 - u * u);
      const d = V3(s * Math.cos(a), u, s * Math.sin(a));
      if (d.y < -0.6 && RC() < 0.6) continue;
      const lump = 1 + (vnoise3(d.x * 2.1 + li, d.y * 2.1, d.z * 2.1 - li) - 0.5) * 0.48;
      const depth = RC() < 0.15 ? 1 + RC() * 0.16 : 0.72 + RC() * 0.3;
      const f = V3(RC() - 0.5, RC() - 0.5, RC() - 0.5).normalize();
      const t1 = (Math.abs(f.y) < 0.9 ? V3(0, 1, 0) : V3(1, 0, 0)).cross(f).normalize();
      const t2 = f.clone().cross(t1);
      const rot = RC() * 6.283;
      const ax = t1.clone().multiplyScalar(Math.cos(rot)).addScaledVector(t2, Math.sin(rot));
      const ay = f.clone().cross(ax);
      const h0 = leafSize * (0.76 + RC() * 0.48) * 0.5;
      const h = h0 * (depth > 1 ? Math.min(cardScale, 1.4) : cardScale);
      const tint = 0.93 + RC() * 0.14;
      if (k % keep) continue;
      const rr = L.r * depth * lump - (h - h0) * 0.55;
      const c = L.c.clone().add(V3(d.x * rr, d.y * rr * sq, d.z * rr));
      const ids = [
        [-1, -1, 0, 0],
        [1, -1, 1, 0],
        [1, 1, 1, 1],
        [-1, 1, 0, 1],
      ].map(([x, y, uu, vv]) => {
        const Q = c.clone().addScaledVector(ax, x * h).addScaledVector(ay, y * h);
        const nn = nrmFn(Q, L);
        return mb.v(Q.x, Q.y, Q.z, nn.x, nn.y, nn.z, mulRgb(leafCol(Q, L, lh, depth), tint), sway(Q), uu * 0.5, vv, 1);
      });
      mb.tri(ids[0], ids[1], ids[2]);
      mb.tri(ids[0], ids[2], ids[3]);
    }
  });

  return mb.geo();
}

// =====================================================================
// Stylized Conifer / Pine (stacked starry skirts + spruce spray cards)
// Adapted from ssochi/land src/objects/trees.js
// =====================================================================

export function makePineGeometry(seed, lod = 0) {
  const R = createRng(seed);
  const mb = new MeshBuilder();
  const H = 8.5 + R() * 4.5;
  const sway = (P) => Math.pow(Math.max(P.y, 0) / H, 2) * 0.32;
  const bark = srgbRgb('#5d4433');
  addTube(
    mb,
    [V3(0, -0.5, 0), V3(0, H * 0.35, 0), V3(0, H * 0.7, 0), V3(0, H * 0.97, 0)],
    [0.38, 0.25, 0.15, 0.03],
    lod ? 4 : 6,
    (t, a, P) => mulRgb(bark, 0.85 + 0.28 * vnoise(a * 2, P.y * 2)),
    sway
  );

  const tiers = 9 + Math.floor(R() * 3);
  const spikes = 10;
  const dkA = srgbRgb('#2c4b2b');
  const dkB = srgbRgb('#48723d');
  const tip = srgbRgb('#93b45b');
  const under = srgbRgb('#36593b');

  for (let t = 0; t < tiers; t++) {
    const u = t / (tiers - 1);
    const y0 = H * (0.28 + 0.72 * u) + 0.35;
    const Rr = Math.pow(1 - u, 0.95) * (2.2 + R() * 0.45) + 0.26;
    const drop = 0.68 + Rr * 0.42;
    const rot = R() * 6.283;
    const topC = lerpRgb(dkA, dkB, 0.3 + 0.7 * u);
    const off = V3((R() - 0.5) * Rr * 0.12, 0, (R() - 0.5) * Rr * 0.12);

    const T = mb.v(off.x, y0, off.z, 0, 1, 0, topC, sway(V3(0, y0, 0)), 0, 0, 12);
    const U2 = mb.v(off.x, y0 - drop * 0.55, off.z, 0, 0.15, 0, under, sway(V3(0, y0 - drop * 0.55, 0)), 0, 0, 12);

    const tipsU = [];
    const notchU = [];
    const tipsD = [];
    const notchD = [];
    const ns = lod ? 7 : spikes;

    for (let sI = 0; sI < ns; sI++) {
      const a = rot + (sI / ns) * Math.PI * 2 + (R() - 0.5) * 0.24;
      const a2 = a + Math.PI / ns;
      const rr = Rr * (0.78 + R() * 0.42);
      const dy = drop * (0.78 + R() * 0.44);
      const re = lod ? rr * 1.08 : rr;
      const tx = off.x + Math.cos(a) * re;
      const tz = off.z + Math.sin(a) * re;
      const nx = off.x + Math.cos(a2) * rr * 0.62;
      const nz = off.z + Math.sin(a2) * rr * 0.62;
      const tn = V3(Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6).normalize();
      const nn = V3(Math.cos(a2) * 0.45, 0.89, Math.sin(a2) * 0.45).normalize();
      const tc = lerpRgb(topC, tip, 0.55 + R() * 0.3);

      tipsU.push(mb.v(tx, y0 - dy, tz, tn.x, tn.y, tn.z, tc, sway(V3(tx, y0, tz)) + 0.04, 0, 0, 12));
      notchU.push(mb.v(nx, y0 - dy * 0.68, nz, nn.x, nn.y, nn.z, lerpRgb(topC, tip, 0.2), sway(V3(nx, y0, nz)), 0, 0, 12));
      tipsD.push(mb.v(tx, y0 - dy, tz, tn.x, 0.1, tn.z, under, sway(V3(tx, y0, tz)) + 0.04, 0, 0, 12));
      notchD.push(mb.v(nx, y0 - dy * 0.68, nz, nn.x, 0.1, nn.z, under, sway(V3(nx, y0, nz)), 0, 0, 12));
    }

    for (let sI = 0; sI < ns; sI++) {
      const s2 = (sI + 1) % ns;
      mb.tri(T, notchU[sI], tipsU[sI]);
      mb.tri(T, tipsU[s2], notchU[sI]);
      mb.tri(U2, tipsD[sI], notchD[sI]);
      mb.tri(U2, notchD[sI], tipsD[s2]);
    }

    if (!lod) {
      const cardCount = 12;
      for (let c = 0; c < cardCount; c++) {
        const a = R() * 6.283;
        const rad = Rr * (0.35 + 0.78 * Math.sqrt(R()));
        const down = 0.2 + R() * 0.28;
        const sz = Rr * (0.48 + R() * 0.22);
        const P = V3(off.x + Math.cos(a) * rad, y0 - drop * (rad / Rr) * 0.8 + 0.14, off.z + Math.sin(a) * rad);
        const out = V3(Math.cos(a), -down, Math.sin(a)).normalize();
        const nrm = V3(Math.cos(a) * 0.5 + (R() - 0.5) * 0.4, 0.85, Math.sin(a) * 0.5 + (R() - 0.5) * 0.4).normalize();
        const ax = nrm.clone().cross(out).normalize();
        const base = P.clone().addScaledVector(out, -sz * 0.45);
        const k = clamp(rad / Rr, 0, 1);
        const col = mulRgb(lerpRgb(topC, tip, 0.15 + 0.5 * k), 0.88 + R() * 0.18);
        const ids = [
          [-1, 0, 0, 0],
          [1, 0, 1, 0],
          [1, 1, 1, 1],
          [-1, 1, 0, 1],
        ].map(([x, y, uu, w]) => {
          const Q = base.clone().addScaledVector(ax, x * sz * 0.6).addScaledVector(out, y * sz * 1.15);
          return mb.v(Q.x, Q.y, Q.z, nrm.x, nrm.y, nrm.z, col, sway(Q) + 0.03 * y, 0.5 + uu * 0.5, w, 1);
        });
        mb.tri(ids[0], ids[1], ids[2]);
        mb.tri(ids[0], ids[2], ids[3]);
      }
    }
  }
  return mb.geo();
}

// =====================================================================
// Stylized Bush (adapted from ssochi/land src/objects/trees.js)
// =====================================================================

export function makeBushGeometry(seed) {
  const R = createRng(seed);
  const mb = new MeshBuilder();
  const sway = (P) => Math.pow(Math.max(P.y, 0) / 1.8, 1.5) * 0.22;
  const Cc = V3(0, 0.58, 0);
  const dark = srgbRgb('#356430');
  const mid = srgbRgb('#649a3a');
  const light = srgbRgb('#a8ca54');
  const colorFn = (P, n) => {
    const t = clamp((P.y - (Cc.y - 0.8)) / 1.6, 0, 1);
    const lit = clamp(n.y * 0.5 + 0.5, 0, 1);
    const c = lerpRgb(dark, mid, smoothstep(0.05, 0.55, t));
    return lerpRgb(c, light, smoothstep(0.5, 1, t) * (0.4 + 0.6 * lit));
  };

  const nb = 5 + Math.floor(R() * 2);
  for (let b = 0; b < nb; b++) {
    const a = R() * 6.283;
    const rr = R() * 0.72;
    const P0 = V3(Math.cos(a) * rr, 0.34 + R() * 0.5, Math.sin(a) * rr);
    const br = 0.48 + R() * 0.32;
    addBlob(mb, P0, br * 0.74, 1, {
      card: 12,
      ncenter: Cc,
      nblend: 0.72,
      lump: 0.28,
      seed: seed + b,
      squash: 0.85,
      sway,
      color: (P) => mulRgb(colorFn(P, P.clone().sub(Cc).normalize()), 0.84),
    });
    addCards(mb, P0, br * 1.22, 8, {
      ncenter: Cc,
      nblend: 0.75,
      seed: seed + b,
      squash: 0.85,
      size: 0.92,
      sway,
      color: colorFn,
    });
  }
  return mb.geo();
}

// =====================================================================
// Rounded Mossy Rocks & Pebbles (adapted from ssochi/land src/objects/rocks.js)
// =====================================================================

export function makeRockGeometry(seed, kind = 'pebble') {
  const R = createRng(seed);
  const pebble = kind === 'pebble';
  const { verts, idx } = icoIndexed(pebble ? 2 : 3);
  const planes = [];
  const K = pebble ? 4 : 6;
  for (let k = 0; k < K; k++) {
    let n;
    if (k === 0 && !pebble) {
      n = V3((R() - 0.5) * 0.35, 1, (R() - 0.5) * 0.35);
    } else {
      const u = R() * 1.4 - 0.6;
      const a = R() * 6.283;
      const sn = Math.sqrt(Math.max(0, 1 - u * u));
      n = V3(sn * Math.cos(a), u, sn * Math.sin(a));
    }
    planes.push([n.normalize(), (pebble ? 0.78 : k === 0 ? 0.74 : 0.58) + R() * 0.28]);
  }
  planes.push([V3(0, -1, 0), 0.32]);

  const st = V3(1 + R() * 0.55, pebble ? 0.56 + R() * 0.22 : 0.74 + R() * 0.28, 0.82 + R() * 0.4);
  const soft = pebble ? 0.1 : 0.14;
  const pos = new Float32Array(verts.length * 3);
  verts.forEach((d, i) => {
    const p = d
      .clone()
      .multiplyScalar(
        1 +
          (vnoise3(d.x * 1.6 + seed, d.y * 1.6, d.z * 1.6) - 0.5) * (pebble ? 0.22 : 0.34) +
          (vnoise3(d.x * 4.3 - seed, d.y * 4.3, d.z * 4.3) - 0.5) * 0.08
      );
    for (const [n, dd] of planes) {
      const e = p.dot(n) - dd;
      if (e > -soft) {
        p.addScaledVector(
          n,
          (-(e + soft) * (e + soft)) / (4 * soft) * (e < soft ? 1 : 0) - (e >= soft ? e : 0)
        );
      }
    }
    p.multiply(st);
    pos.set([p.x, p.y, p.z], i * 3);
  });

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();

  const gA = srgbRgb(pebble ? '#9d9689' : '#918779');
  const gB = srgbRgb(pebble ? '#c8bfb0' : '#bfb3a1');
  const moss = srgbRgb('#587131');
  const mossLit = srgbRgb('#849844');
  const dk = srgbRgb('#5c564e');
  const nrm = g.attributes.normal;
  const col = new Float32Array(verts.length * 3);

  for (let i = 0; i < verts.length; i++) {
    const x = pos[i * 3];
    const y = pos[i * 3 + 1];
    const z = pos[i * 3 + 2];
    const ny = nrm.getY(i);
    const nz = vnoise(x * 2.3 + seed, z * 2.3);
    let c = lerpRgb(gA, gB, nz);
    const m =
      (pebble ? 0.35 : 0.9) *
      clamp((ny - 0.48 + (vnoise(x * 1.4 - seed, z * 1.4 + 3.1) - 0.5) * 0.65) * 3, 0, 1) *
      (y > 0 ? 1 : 0);
    c = lerpRgb(c, lerpRgb(moss, mossLit, nz), m);
    c = lerpRgb(c, dk, clamp((-y / st.y) * 3, 0, 1) * 0.42);
    col.set([c.r, c.g, c.b], i * 3);
  }

  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSway', new THREE.BufferAttribute(new Float32Array(verts.length), 1));
  g.setAttribute('aUV', new THREE.BufferAttribute(new Float32Array(verts.length * 2), 2));
  g.setAttribute('aCard', new THREE.BufferAttribute(new Float32Array(verts.length).fill(3), 1));
  g.computeBoundingSphere();
  return g;
}

// =====================================================================
// Shared BotW Prop Shader (ported from ssochi/land src/render/props.js)
// =====================================================================

function createPropMaterial({ amp, freq, sharp, trans, doubleSide, rockTex }) {
  return createLandMaterial(
    /* glsl */ `
    attribute vec3 aColor;
    attribute float aSway;
    attribute vec2 aUV;
    attribute float aCard;
    uniform float uSwayAmp;
    uniform float uSwayFreq;
    varying vec3 vC;
    varying vec3 vWP;
    varying vec3 vSP;
    varying vec3 vN;
    varying vec2 vUV;
    varying float vCard;

    void main() {
      vUV = aUV;
      vCard = aCard;
      mat4 m = modelMatrix;
      #ifdef USE_INSTANCING
        m = modelMatrix * instanceMatrix;
      #endif
      vec4 w = m * vec4(position, 1.0);
      vSP = w.xyz;
      vec3 root = (m * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      float g = gustAt(root.xz);
      float ph = sin(uTime * uSwayFreq * (1.0 + uWind) + root.x * 0.37 + root.z * 0.23 + position.y * 0.5);
      float amt = aSway * uSwayAmp * (0.16 + uWind * (0.5 + 0.85 * g));
      w.xz += uWindDir * amt * (0.6 + 0.4 * ph) + vec2(-uWindDir.y, uWindDir.x) * amt * 0.28 * ph;
      w.y -= amt * amt * 0.18;
      vWP = w.xyz;
      vN = normalize(mat3(m) * normal);
      vC = aColor;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
    `,
    /* glsl */ `
    uniform float uSharp;
    uniform float uTrans;
    uniform sampler2D uLeaf;
    uniform sampler2D uRockA;
    uniform sampler2D uRockN;
    uniform vec3 uRockTint;
    varying vec3 vC;
    varying vec3 vWP;
    varying vec3 vSP;
    varying vec3 vN;
    varying vec2 vUV;
    varying float vCard;

    void main() {
      vec3 alb = vC;
      bool card = vCard > 0.5 && vCard < 1.5;
      bool foliage = card || (vCard > 11.5 && vCard < 12.5);
      if (card) {
        vec4 lt = texture2D(uLeaf, vUV);
        vec2 tx = vUV * vec2(1024.0, 512.0);
        float lod = max(0.0, 0.5 * log2(max(dot(dFdx(tx), dFdx(tx)), dot(dFdy(tx), dFdy(tx)))));
        float a = lt.a * (1.0 + lod * 0.22);
        if (a < 0.42) discard;
        alb *= 0.74 + 0.40 * lt.r;
      }

      vec3 N = dot(vN, vN) > 1e-10 ? normalize(vN) : vec3(0.0, 1.0, 0.0);
      if (!gl_FrontFacing && !card) N = -N;

      // Textured stone (aCard == 3): triplanar baked rock texture + cavity + normal map
      if (vCard > 2.5 && vCard < 3.5) {
        vec3 tw = pow(abs(N), vec3(4.0));
        tw /= max(tw.x + tw.y + tw.z, 1e-4);
        vec3 P = vSP / 1.4;
        vec4 ax = texture2D(uRockN, P.zy);
        vec4 ay = texture2D(uRockN, P.xz);
        vec4 az = texture2D(uRockN, P.xy);
        vec3 tx = ax.xyz * 2.0 - 1.0;
        vec3 ty = ay.xyz * 2.0 - 1.0;
        vec3 tz = az.xyz * 2.0 - 1.0;
        tx = vec3(tx.xy + N.zy, abs(tx.z) * N.x);
        ty = vec3(ty.xy + N.xz, abs(ty.z) * N.y);
        tz = vec3(tz.xy + N.xy, abs(tz.z) * N.z);
        N = normalize(tx.zyx * tw.x + ty.xzy * tw.y + tz.xyz * tw.z);
        vec3 ta = texture2D(uRockA, P.zy).rgb * tw.x
                + texture2D(uRockA, P.xz).rgb * tw.y
                + texture2D(uRockA, P.xy).rgb * tw.z;
        float cav = ax.w * tw.x + ay.w * tw.y + az.w * tw.z;
        alb *= (ta / 0.76) * mix(0.68, 1.05, cav) * uRockTint;
      }

      vec3 c = lighting(alb, N, vSP, uSharp);
      // Porous sunlit canopy pass-through in shadow (keeps foliage luminous green)
      if (foliage) {
        c += alb * uSunColor * (1.0 - gShadow) * 0.36 * (0.35 + 0.65 * clamp(dot(N, uSunDir) * 0.5 + 0.5, 0.0, 1.0));
      }

      // Warm backlit foliage glow + crisp BotW contour rim light on sunward silhouette
      vec3 V = normalize(vWP - cameraPosition);
      float back = pow(max(dot(V, uSunDir), 0.0), 3.0);
      c += uSunColor * mix(alb, vec3(0.74, 0.88, 0.32), card ? 0.35 : 0.0) * back * (uTrans + (card ? 0.42 : 0.0)) * gShadow;

      float fr = 1.0 - max(dot(N, -V), 0.0);
      float rim = mix(pow(fr, 3.0), smoothstep(0.62, 0.72, fr) * 0.55, uToon) * max(dot(N, uSunDir) + 0.3, 0.0);
      c += uSunColor * rim * (0.14 + 0.10 * uToon) * mix(1.0, gShadow, uToon * 0.6);

      // Output linear light + alpha 0.5 (landscape geometry: participates in SSAO & tilt-shift DOF)
      gl_FragColor = vec4(srgbToLinear(botwGrade(applyFog(c, vWP))), 0.5);
    }
    `,
    {
      uSwayAmp: { value: amp },
      uSwayFreq: { value: freq },
      uSharp: { value: sharp },
      uTrans: { value: trans },
      uLeaf: { value: getLeafAtlasTexture() },
      uRockA: { value: rockTex.albedo },
      uRockN: { value: rockTex.normal },
      uRockTint: { value: LAND_PAL.rockTint },
    },
    { side: doubleSide ? THREE.DoubleSide : THREE.FrontSide }
  );
}

/**
 * Helper to create an InstancedMesh cleanly placed on the terrain surface.
 */
function buildInstancedProp(geo, mat, placements, { castShadow = false, tiltToSlope = false, name = 'Prop' } = {}) {
  if (!placements.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, placements.length);
  mesh.name = name;
  mesh.frustumCulled = false;
  if (castShadow) {
    mesh.layers.enable(SHADOW_LAYER);
  }

  const dummy = new THREE.Object3D();
  const nrm = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const qSlope = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();

  placements.forEach((p, idx) => {
    const y = getTerrainHeight(p.x, p.z) + (p.yOff || 0);
    qYaw.setFromAxisAngle(up, p.rot || 0);
    if (tiltToSlope) {
      getTerrainNormal(p.x, p.z, nrm, 0.25);
      qSlope.setFromUnitVectors(up, nrm.lerp(up, 0.45).normalize());
      dummy.quaternion.copy(qSlope).multiply(qYaw);
    } else {
      dummy.quaternion.copy(qYaw);
    }
    dummy.position.set(p.x, y, p.z);
    if (Array.isArray(p.scale)) {
      dummy.scale.set(p.scale[0], p.scale[1], p.scale[2]);
    } else {
      dummy.scale.setScalar(p.scale || 1);
    }
    dummy.updateMatrix();
    mesh.setMatrixAt(idx, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/**
 * Populates the diorama-to-open-world landscape with art-directed BotW miniature props:
 * - Lush broadleaf oaks, soft bushes & distant pine accents framing the rolling hills (kept completely clear
 *   behind the left editorial title so typography breathes cleanly over sunlit sky & creamy bokeh hills)
 * - Tactile rounded mossy diorama pebbles & midground field boulders (no ground flowers or lavender)
 */
export function createLandProps(textures) {
  const group = new THREE.Group();
  group.name = 'LandBotanicalProps';

  const treeMat = createPropMaterial({
    amp: 0.72,
    freq: 1.25,
    sharp: 0.48,
    trans: 0.28,
    doubleSide: true,
    rockTex: textures.rock,
  });
  const rockMat = createPropMaterial({
    amp: 0,
    freq: 0,
    sharp: 0.72,
    trans: 0,
    doubleSide: false,
    rockTex: textures.rock,
  });

  // === 1. ART-DIRECTED MIDGROUND BROADLEAF OAKS (plush bokeh framing, never behind title letters!) ===
  const oakHeroGeo = makeOakGeometry(107, false, 0);
  const oakBigGeo = makeOakGeometry(211, true, 0);
  const oakFarGeo = makeOakGeometry(317, false, 1);

  const oakHeroMesh = buildInstancedProp(
    oakHeroGeo,
    treeMat,
    [
      // Sunlit broadleaf oak framing the right midground slope (melts into creamy bokeh behind right edge!)
      { x: 16.5, z: -26.0, scale: 0.82, rot: 1.15, yOff: -0.15 },
      // Companion smaller oak slightly deeper on the right hill
      { x: 24.0, z: -38.0, scale: 0.74, rot: 3.4, yOff: -0.15 },
    ],
    { castShadow: true, name: 'MidgroundOaks' }
  );
  if (oakHeroMesh) group.add(oakHeroMesh);

  const oakBigMesh = buildInstancedProp(
    oakBigGeo,
    treeMat,
    [
      // Iconic Hyrule-style lone umbrella oak far across the sunlit right-back rolling hill
      { x: 40.0, z: -64.0, scale: 1.0, rot: 2.25, yOff: -0.2 },
    ],
    { castShadow: false, name: 'FarUmbrellaOak' }
  );
  if (oakBigMesh) group.add(oakBigMesh);

  const oakFarMesh = buildInstancedProp(
    oakFarGeo,
    treeMat,
    [
      // Distant miniature-scale trees on far rolling ridges (kept clear of left title column!)
      { x: -38.0, z: -66.0, scale: 0.62, rot: 0.7, yOff: -0.15 },
      { x: 5.5, z: -72.0, scale: 0.68, rot: 1.9, yOff: -0.15 },
      { x: 54.0, z: -90.0, scale: 0.85, rot: 4.1, yOff: -0.2 },
    ],
    { castShadow: false, name: 'DistantOaks' }
  );
  if (oakFarMesh) group.add(oakFarMesh);

  // === 2. DISTANT CONIFER / PINE ACCENTS (far ridges only, leaving left title sky clean & serene) ===
  const pineFarGeo = makePineGeometry(509, 1);

  const pineFarMesh = buildInstancedProp(
    pineFarGeo,
    treeMat,
    [
      // Subtle distant pine clusters perched along the far right & far-center-back ridges
      { x: 31.0, z: -52.0, scale: 0.62, rot: 0.9, yOff: -0.15 },
      { x: 35.0, z: -55.5, scale: 0.54, rot: 3.3, yOff: -0.15 },
      { x: 27.8, z: -58.0, scale: 0.48, rot: 5.1, yOff: -0.15 },
      { x: 45.0, z: -80.0, scale: 0.76, rot: 1.1, yOff: -0.2 },
      { x: 49.5, z: -84.0, scale: 0.82, rot: 2.9, yOff: -0.2 },
      { x: -46.0, z: -82.0, scale: 0.66, rot: 0.3, yOff: -0.2 },
      { x: -41.5, z: -86.0, scale: 0.56, rot: 1.8, yOff: -0.2 },
    ],
    { castShadow: false, name: 'DistantPines' }
  );
  if (pineFarMesh) group.add(pineFarMesh);

  // === 3. PLUSH STYLIZED BUSHES ===
  const bushGeo = makeBushGeometry(613);
  const bushMesh = buildInstancedProp(
    bushGeo,
    treeMat,
    [
      { x: 13.8, z: -24.5, scale: 0.82, rot: 0.6, yOff: -0.06 },
      { x: 19.2, z: -28.0, scale: 0.72, rot: 2.5, yOff: -0.06 },
      { x: 10.2, z: -17.5, scale: 0.62, rot: 1.4, yOff: -0.05 },
      { x: 26.5, z: -41.0, scale: 0.88, rot: 1.9, yOff: -0.06 },
      { x: -24.0, z: -42.0, scale: 0.68, rot: 0.9, yOff: -0.05 },
    ],
    { castShadow: true, name: 'MidgroundBushes' }
  );
  if (bushMesh) group.add(bushMesh);

  // === 4. SCULPTED ROUNDED MOSSY DIORAMA PEBBLES & FIELD BOULDERS ===
  const pebbleGeo = makeRockGeometry(701, 'pebble');
  const boulderGeo = makeRockGeometry(809, 'boulder');

  const pebbleMesh = buildInstancedProp(
    pebbleGeo,
    rockMat,
    [
      // Exquisite miniature diorama stones tucked snugly into the velvety turf beside the Game Boy
      { x: 2.38, z: 0.14, scale: [0.21, 0.14, 0.17], rot: 0.4, yOff: -0.035 },
      { x: 2.16, z: 0.42, scale: [0.12, 0.085, 0.1], rot: 1.3, yOff: -0.025 },
      { x: 0.3, z: -0.62, scale: [0.18, 0.12, 0.15], rot: -0.7, yOff: -0.03 },
      { x: -0.22, z: 0.96, scale: [0.13, 0.085, 0.11], rot: 2.1, yOff: -0.025 },
      { x: 1.96, z: -1.16, scale: [0.24, 0.16, 0.19], rot: 0.9, yOff: -0.04 },
      { x: -1.78, z: 0.45, scale: [0.18, 0.11, 0.15], rot: 0.3, yOff: -0.03 },
    ],
    { castShadow: true, tiltToSlope: true, name: 'ForegroundPebbles' }
  );
  if (pebbleMesh) group.add(pebbleMesh);

  const boulderMesh = buildInstancedProp(
    boulderGeo,
    rockMat,
    [
      { x: 8.6, z: -14.2, scale: 0.62, rot: 0.8, yOff: -0.14 },
      { x: 10.0, z: -15.4, scale: 0.4, rot: 2.4, yOff: -0.1 },
      { x: 15.8, z: -23.5, scale: 0.78, rot: 3.1, yOff: -0.18 },
    ],
    { castShadow: true, tiltToSlope: true, name: 'MidgroundBoulders' }
  );
  if (boulderMesh) group.add(boulderMesh);

  const treeMeshes = [oakHeroMesh, oakBigMesh, oakFarMesh, pineFarMesh, bushMesh].filter(Boolean);
  const rockMeshes = [pebbleMesh, boulderMesh].filter(Boolean);

  return {
    group,
    setTreesVisible(visible) {
      for (const m of treeMeshes) m.visible = visible;
    },
    setRocksVisible(visible) {
      for (const m of rockMeshes) m.visible = visible;
    },
  };
}
