/**
 * Item art: the SINGLE SOURCE OF TRUTH for how pickups and objects look.
 *
 * Each kind has one spec: a color, a glow, and a 3D shape recipe.
 * Two renderers consume the same spec:
 *   - buildItemMesh() → 3D geometry for the arena: extruded silhouettes
 *     (fruit, prism, key, shard), a swept torus (ring, item), a low-poly
 *     sphere (chill), and a pyramid-spike ball (crystal).
 *   - drawItemIcon() → flat 2D canvas icon (encyclopedia): renders the
 *     EXACT geometry buildItemMesh() emits, orthographically projected and
 *     flat-shaded to mimic the arena's LIT shader. The icon IS the game
 *     asset — it cannot drift from gameplay.
 *
 * Adding a new pickup = adding one entry here. Both renderers pick it up.
 * @module view/item-art
 */

import { MeshBuilder } from '../gl/glutil.js';

// --- 2D silhouettes (unit space, y-up, roughly within [-1, 1]) ------------

/** Diamond gem (fruit / golden fruit). */
const DIAMOND = [[0, 1], [0.72, 0], [0, -1], [-0.72, 0]];
/** Tall thin diamond (Exit Shard beacon). */
const SHARD = [[0, 1.25], [0.34, 0], [0, -1.25], [-0.34, 0]];
/** Equilateral-ish triangle (prism). */
const TRIANGLE = [[0, 1], [-0.87, -0.55], [0.87, -0.55]];

/** Regular n-gon (used for the key's bow). */
function ngon(cx, cy, r, n = 8) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.PI / 8;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

/** Old-school key silhouette: bow + shaft + two teeth (multi-polygon). */
const KEY_POLYS = [
  ngon(0, 0.55, 0.4),                                  // bow
  [[-0.09, -0.95], [0.09, -0.95], [0.09, 0.3], [-0.09, 0.3]], // shaft
  [[0.09, -0.88], [0.45, -0.88], [0.45, -0.64], [0.09, -0.64]], // tooth 1
  [[0.09, -0.52], [0.36, -0.52], [0.36, -0.3], [0.09, -0.3]],  // tooth 2
];

// --- The catalogue -----------------------------------------------------------

/**
 * @typedef {Object} ItemArt
 * @property {number[]} color rgb in [0,1]
 * @property {number} glow emissive strength
 * @property {{type:'extrude', polys:number[][][], depth:number, spin?:number}
 *          |{type:'torus'} |{type:'sphere'} |{type:'spiky', points:number}} shape
 */

/** @type {Object<string, ItemArt>} */
export const ITEM_ART = {
  fruit: { color: [1.0, 0.3, 0.35], glow: 0.9, shape: { type: 'extrude', polys: [DIAMOND], depth: 0.55 } },
  golden: { color: [1.0, 0.85, 0.25], glow: 1.0, shape: { type: 'extrude', polys: [DIAMOND], depth: 0.55 } },
  prism: { color: [1.0, 0.5, 0.9], glow: 0.9, shape: { type: 'extrude', polys: [TRIANGLE], depth: 0.5 } },
  chill: { color: [0.45, 0.6, 1.0], glow: 0.8, shape: { type: 'sphere' } },
  ring: { color: [0.3, 0.9, 1.0], glow: 0.9, shape: { type: 'torus' } },
  key: { color: [1.0, 0.75, 0.2], glow: 0.9, shape: { type: 'extrude', polys: KEY_POLYS, depth: 0.28 } },
  shard: { color: [0.62, 0.95, 1.0], glow: 1.0, shape: { type: 'extrude', polys: [SHARD], depth: 0.4, spin: 2.2 } },
  item: { color: [0.45, 1.0, 0.6], glow: 0.9, shape: { type: 'torus' } },
  crystal: { color: [0.75, 0.45, 1.0], glow: 0.5, shape: { type: 'spiky', points: 5 } },
};

/** Interior architecture colors (shared by renderer + encyclopedia). */
export const ARCH_COLORS = {
  door: [1.0, 0.72, 0.18],
  wall: [0.38, 0.44, 0.56],
};

// --- 2D renderer (encyclopedia) ------------------------------------------------

/** Scratch mesh builder reused across icon draws (zero per-frame allocation). */
const _iconMb = new MeshBuilder();
let _sx = new Float32Array(0);    // screen x per vertex
let _sy = new Float32Array(0);    // screen y per vertex
let _depth = new Float32Array(0); // view depth per triangle (painter's sort)
let _col = new Uint8Array(0);     // shaded rgb per triangle
let _order = [];                  // visible triangle indices, farthest first

/** Icon camera tilt (radians about X) — shows top facets like the game view. */
const ICON_TILT = 0.42;
/** Light direction matching the arena's LIT shader (uLightDir = −L). */
const ICON_L = (() => {
  const l = Math.hypot(0.45, 0.8, 0.4);
  return [0.45 / l, 0.8 / l, 0.4 / l];
})();

/**
 * Draws the icon for `kind` into a 2D canvas context, centered at
 * (w/2, h/2). The icon IS the game asset: the exact geometry
 * buildItemMesh() emits for the arena, orthographically projected and
 * flat-shaded to mimic the LIT shader — the icon cannot drift from
 * gameplay. Animates with time `t` (seconds). No-op for unknown kinds.
 * @param {CanvasRenderingContext2D} ctx
 */
export function drawItemIcon(ctx, w, h, t, kind) {
  const art = ITEM_ART[kind];
  if (!art) return;
  const [r, g, b] = art.color;

  // Same geometry, same spin rates as the arena (crystals spin slower).
  const mb = _iconMb;
  mb.begin();
  buildItemMesh(mb, kind, 0, 0, 0, 1, kind === 'crystal' ? t * 0.7 : t);
  const nTri = mb.tris / 3;
  if (nTri === 0) return;

  if (_sx.length < nTri * 3) {
    _sx = new Float32Array(nTri * 3);
    _sy = new Float32Array(nTri * 3);
    _depth = new Float32Array(nTri);
    _col = new Uint8Array(nTri * 3);
  }
  const data = mb.data;
  const ct = Math.cos(ICON_TILT), st = Math.sin(ICON_TILT);
  _order.length = 0;
  for (let i = 0; i < nTri; i++) {
    let zsum = 0;
    for (let v = 0; v < 3; v++) {
      const o = (i * 3 + v) * 10;
      _sx[i * 3 + v] = data[o];
      _sy[i * 3 + v] = -(data[o + 1] * ct - data[o + 2] * st);
      zsum += data[o + 1] * st + data[o + 2] * ct;
    }
    const o = i * 30; // first vertex: shared normal/color/glow per triangle
    const nx = data[o + 3], ny = data[o + 4], nz = data[o + 5];
    const nzView = ny * st + nz * ct;
    if (nzView <= 0.04) continue; // back-facing — culled
    _depth[i] = zsum / 3;
    // Flat shading mirroring the arena's LIT shader (minus fog).
    const diff = Math.max(nx * ICON_L[0] + ny * ICON_L[1] + nz * ICON_L[2], 0);
    const rim = Math.pow(1 - nzView, 2.5) * 0.55;
    const f = 0.34 + 0.72 * diff + rim + data[o + 9];
    _col[i * 3] = Math.min(255, r * 255 * f);
    _col[i * 3 + 1] = Math.min(255, g * 255 * f);
    _col[i * 3 + 2] = Math.min(255, b * 255 * f);
    _order.push(i);
  }
  _order.sort((a, c) => _depth[a] - _depth[c]); // painter's: farthest first

  const R = Math.min(w, h) * 0.3;
  const scale = R / 1.35; // spike apexes reach ~1.35 units
  const cx = w / 2, cy = h / 2 + Math.sin(t * 2) * R * 0.12;

  ctx.save();
  // Soft glow halo (two translucent discs; no per-triangle shadowBlur).
  for (const [rad, a] of [[1.45, 0.05], [1.1, 0.08]]) {
    ctx.fillStyle = `rgba(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0},${(a * art.glow).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(cx, cy, R * rad, 0, Math.PI * 2);
    ctx.fill();
  }
  // Triangles: fill + same-color stroke to hide hairline seams.
  ctx.lineWidth = 1;
  for (const i of _order) {
    const col = `rgb(${_col[i * 3]},${_col[i * 3 + 1]},${_col[i * 3 + 2]})`;
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    ctx.beginPath();
    ctx.moveTo(cx + _sx[i * 3] * scale, cy + _sy[i * 3] * scale);
    ctx.lineTo(cx + _sx[i * 3 + 1] * scale, cy + _sy[i * 3 + 1] * scale);
    ctx.lineTo(cx + _sx[i * 3 + 2] * scale, cy + _sy[i * 3 + 2] * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// --- 3D builders (arena renderer) ---------------------------------------------

/**
 * Emits the 3D geometry for `kind` into a MeshBuilder, centered at
 * (cx, cy, cz) with nominal radius `r`, spinning by `spin` radians.
 * Unknown kinds emit nothing (the caller decides on fallback + warning).
 * @param {import('../gl/glutil.js').MeshBuilder} mb
 */
export function buildItemMesh(mb, kind, cx, cy, cz, r, spin) {
  const art = ITEM_ART[kind];
  if (!art) return;
  const [cr, cg, cb] = art.color;
  const s = art.shape;
  const rot = spin * (s.spin ?? 1);
  if (s.type === 'extrude') extrude(mb, s, cx, cy, cz, r, rot, cr, cg, cb, art.glow);
  else if (s.type === 'torus') torus(mb, cx, cy, cz, r, rot, cr, cg, cb, art.glow);
  else if (s.type === 'sphere') sphere(mb, cx, cy, cz, r, cr, cg, cb, art.glow);
  else if (s.type === 'spiky') spikyBall(mb, cx, cy, cz, r, rot, s.points, cr, cg, cb, art.glow);
}

/** Extrude 2D silhouette polygons into 3D (fan caps + side walls), spin about Y. */
function extrude(mb, s, cx, cy, cz, r, rot, cr, cg, cb, glow) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const d = s.depth * r;
  // Rotate a local (x, z) offset about Y and place in world space.
  const X = (px, pz) => cx + (px * cos - pz * sin) * r;
  const Z = (px, pz) => cz + (px * sin + pz * cos) * r;
  // Normals rotate with the SAME matrix as positions (a rotation, not a
  // reflection) so they stay unit-length and point the right way.
  const NX = (nx, nz) => nx * cos - nz * sin;
  const NZ = (nx, nz) => nx * sin + nz * cos;

  for (const poly of s.polys) {
    // Centroid for the cap fans.
    let gx = 0, gy = 0;
    for (const [px, py] of poly) { gx += px; gy += py; }
    gx /= poly.length; gy /= poly.length;

    // Signed area → winding direction (outward normal side).
    let area = 0;
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[(i + 1) % poly.length];
      area += ax * by - bx * ay;
    }
    const sgn = area >= 0 ? 1 : -1; // CCW → outward (dy,-dx); CW → (-dy,dx)

    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[(i + 1) % poly.length];
      const ya = cy + ay * r, yb = cy + by * r;

      // Front cap (z = +d/2), normal (0,0,1) rotated.
      mb.tri(
        X(gx, d / 2), cy + gy * r, Z(gx, d / 2),
        X(ax, d / 2), ya, Z(ax, d / 2),
        X(bx, d / 2), yb, Z(bx, d / 2),
        NX(0, 1), 0, NZ(0, 1), cr, cg, cb, glow,
      );
      // Back cap (z = -d/2), slightly dimmer.
      mb.tri(
        X(gx, -d / 2), cy + gy * r, Z(gx, -d / 2),
        X(bx, -d / 2), yb, Z(bx, -d / 2),
        X(ax, -d / 2), ya, Z(ax, -d / 2),
        NX(0, -1), 0, NZ(0, -1), cr * 0.85, cg * 0.85, cb * 0.85, glow * 0.6,
      );
      // Side wall: outward 2D normal. For a CCW polygon the outward normal of
      // edge (a→b) is (dy,-dx); for CW it is (-dy,dx). (The old code had this
      // sign inverted, pointing every side wall inward.)
      const ex = bx - ax, ey = by - ay;
      const el = Math.hypot(ex, ey) || 1;
      const ox = (ey / el) * sgn, oy = (-ex / el) * sgn;
      const onx = NX(ox, 0), onz = NZ(ox, 0);
      const sr = cr * 0.72, sg = cg * 0.72, sb = cb * 0.72;
      mb.tri(
        X(ax, d / 2), ya, Z(ax, d / 2),
        X(bx, d / 2), yb, Z(bx, d / 2),
        X(bx, -d / 2), yb, Z(bx, -d / 2),
        onx, oy, onz, sr, sg, sb, glow * 0.5,
      );
      mb.tri(
        X(ax, d / 2), ya, Z(ax, d / 2),
        X(bx, -d / 2), yb, Z(bx, -d / 2),
        X(ax, -d / 2), ya, Z(ax, -d / 2),
        onx, oy, onz, sr, sg, sb, glow * 0.5,
      );
    }
  }
}

/** Torus (ring / item): main circle in the XY plane, tube swept around it. */
function torus(mb, cx, cy, cz, r, rot, cr, cg, cb, glow) {
  const R = r * 0.78, tr = r * 0.3;
  const NA = 10, NB = 6;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  // Upright torus: the main circle sits in the XY plane (a vertical ring),
  // the tube is swept around it, then the whole thing spins about Y.
  const P = (a, b) => {
    const rr = R + tr * Math.cos(b);
    const x = rr * Math.cos(a), y = rr * Math.sin(a), z = tr * Math.sin(b);
    return [cx + x * cos - z * sin, cy + y, cz + x * sin + z * cos];
  };
  const N = (a, b) => {
    // Outward normal points away from the tube's centre circle; rotate exactly
    // like P (no reflection).
    const nx = Math.cos(b) * Math.cos(a), ny = Math.cos(b) * Math.sin(a), nz = Math.sin(b);
    return [nx * cos - nz * sin, ny, nx * sin + nz * cos];
  };
  for (let i = 0; i < NA; i++) {
    for (let j = 0; j < NB; j++) {
      const a0 = (i / NA) * Math.PI * 2, a1 = ((i + 1) / NA) * Math.PI * 2;
      const b0 = (j / NB) * Math.PI * 2, b1 = ((j + 1) / NB) * Math.PI * 2;
      const p00 = P(a0, b0), p10 = P(a1, b0), p11 = P(a1, b1), p01 = P(a0, b1);
      const n00 = N(a0, b0);
      // tri() takes THREE points + one shared normal (10 args).
      mb.tri(...p00, ...p10, ...p11, ...n00, cr, cg, cb, glow);
      mb.tri(...p00, ...p11, ...p01, ...n00, cr, cg, cb, glow);
    }
  }
}

/** Low-poly sphere (chill berry). */
function sphere(mb, cx, cy, cz, r, cr, cg, cb, glow) {
  const LAT = 5, LON = 8;
  const P = (t, a) => [
    cx + Math.cos(t) * Math.cos(a) * r,
    cy + Math.sin(t) * r,
    cz + Math.cos(t) * Math.sin(a) * r,
  ];
  for (let i = 0; i < LAT; i++) {
    for (let j = 0; j < LON; j++) {
      const t0 = -Math.PI / 2 + (i / LAT) * Math.PI;
      const t1 = -Math.PI / 2 + ((i + 1) / LAT) * Math.PI;
      const a0 = (j / LON) * Math.PI * 2, a1 = ((j + 1) / LON) * Math.PI * 2;
      const p00 = P(t0, a0), p10 = P(t0, a1), p11 = P(t1, a1), p01 = P(t1, a0);
      const dim = 0.75 + 0.25 * Math.sin((i / LAT) * Math.PI);
      // Normal of the first corner (unit offset from center); tri() takes
      // THREE points + one shared normal (10 args).
      const nrm = (p) => p.map((v, k) => (v - [cx, cy, cz][k]) / r);
      const n00 = nrm(p00);
      mb.tri(...p00, ...p10, ...p11, ...n00, cr * dim, cg * dim, cb * dim, glow);
      mb.tri(...p00, ...p11, ...p01, ...n00, cr * dim, cg * dim, cb * dim, glow);
    }
  }
}

/** Spiky ball (crystal): a low-poly spherical core with pyramid spikes in
 *  14 directions — the 6 axis directions plus the 8 cube-corner diagonals —
 *  spun about Y by `rot`. Spikes cover the whole surface; no preferred axis.
 *  (`points` is kept for spec compatibility; the layout is fixed.) */
function spikyBall(mb, cx, cy, cz, r, rot, points, cr, cg, cb, glow) {
  // Low-poly core sphere.
  const LAT = 4, LON = 8;
  const coreR = r * 0.62;
  const P = (t, a) => [
    cx + Math.cos(t) * Math.cos(a) * coreR,
    cy + Math.sin(t) * coreR,
    cz + Math.cos(t) * Math.sin(a) * coreR,
  ];
  for (let i = 0; i < LAT; i++) {
    for (let j = 0; j < LON; j++) {
      const t0 = -Math.PI / 2 + (i / LAT) * Math.PI;
      const t1 = -Math.PI / 2 + ((i + 1) / LAT) * Math.PI;
      const a0 = (j / LON) * Math.PI * 2, a1 = ((j + 1) / LON) * Math.PI * 2;
      const p00 = P(t0, a0), p10 = P(t0, a1), p11 = P(t1, a1), p01 = P(t1, a0);
      const dim = 0.75 + 0.25 * Math.sin((i / LAT) * Math.PI);
      const n00 = [(p00[0] - cx) / coreR, (p00[1] - cy) / coreR, (p00[2] - cz) / coreR];
      mb.tri(...p00, ...p10, ...p11, ...n00, cr * dim, cg * dim, cb * dim, glow);
      mb.tri(...p00, ...p11, ...p01, ...n00, cr * dim, cg * dim, cb * dim, glow);
    }
  }

  // Spike directions: 6 axis + 8 cube-corner diagonals, spun about Y by rot.
  const dirs = [
    [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
    [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1],
    [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1],
  ];
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const apexDist = r * 1.3, baseDist = coreR * 0.9, baseRad = r * 0.24;
  for (const d0 of dirs) {
    const l = Math.hypot(d0[0], d0[1], d0[2]);
    const dx0 = d0[0] / l, dy = d0[1] / l, dz0 = d0[2] / l;
    const dx = dx0 * cos - dz0 * sin, dz = dx0 * sin + dz0 * cos;
    // Perpendicular basis (u, v) around the spike direction.
    const up = Math.abs(dy) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let ux = dy * up[2] - dz * up[1];
    let uy = dz * up[0] - dx * up[2];
    let uz = dx * up[1] - dy * up[0];
    const ul = Math.hypot(ux, uy, uz);
    ux /= ul; uy /= ul; uz /= ul;
    const vx = dy * uz - dz * uy;
    const vy = dz * ux - dx * uz;
    const vz = dx * uy - dy * ux;
    // Base ring (4 points) on the core surface; apex along the direction.
    const bx = cx + dx * baseDist, by = cy + dy * baseDist, bz = cz + dz * baseDist;
    const ax = cx + dx * apexDist, ay = cy + dy * apexDist, az = cz + dz * apexDist;
    const ring = [];
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const ca = Math.cos(a) * baseRad, sa = Math.sin(a) * baseRad;
      ring.push([bx + ux * ca + vx * sa, by + uy * ca + vy * sa, bz + uz * ca + vz * sa]);
    }
    for (let k = 0; k < 4; k++) {
      const p0 = ring[k], p1 = ring[(k + 1) % 4];
      mb.tri(ax, ay, az, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2],
        dx, dy, dz, cr, cg, cb, glow);
    }
  }
}