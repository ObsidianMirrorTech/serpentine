/**
 * Snake body: Catmull-Rom swept tube with rotation-minimizing (double
 * reflection) frames, seam-unwrapped path, eyes/tongue, phase/slow/prism
 * visual states. Pure vertex generation into a MeshBuilder.
 * @module view/snake-body
 */

import { catmullRom3D } from '../gl/math3d.js';
import { latticeShift } from '../gl/seams.js';

const SEGMENTS_PER_CELL = 3;
const RADIAL = 8;
const DENSE_SUB = 8; // dense spline subdivisions per control segment
const DEDUPE_EPS = 1e-4;

/**
 * Convert discrete body cell keys into an interpolated, seam-unwrapped
 * world-space centerline (cell units). `alpha` ∈ [0,1) interpolates the
 * newest segment; `keys` is the sim body (head first).
 * @param {{x:number,y:number,z:number}} arena arena descriptor (for seam unwrap)
 * @param {number[]} keys
 * @param {boolean} wrapped
 * @param {number} alpha
 * @param {(x:number,y:number,z:number)=>void} out push callback (world units)
 */
export function buildCenterline(arena, keys, wrapped, alpha, out) {
  if (keys.length === 0) return;
  // Unwrap into continuous coordinates.
  // Cell centers (+0.5) so the snake aligns with pickups, particles and grid.
  const pts = [{
    x: (keys[0] & 0xff) + 0.5,
    y: ((keys[0] >> 8) & 0xff) + 0.5,
    z: ((keys[0] >> 16) & 0xff) + 0.5,
  }];
  let sx = 0, sy = 0, sz = 0;
  for (let i = 1; i < keys.length; i++) {
    const shift = wrapped ? latticeShift(arena, keys[i - 1], keys[i], true) : { sx: 0, sy: 0, sz: 0 };
    sx += shift.sx; sy += shift.sy; sz += shift.sz;
    pts.push({
      x: (keys[i] & 0xff) + sx + 0.5,
      y: ((keys[i] >> 8) & 0xff) + sy + 0.5,
      z: ((keys[i] >> 16) & 0xff) + sz + 0.5,
    });
  }
  // Head interpolation by alpha: slide from the previous cell (where the
  // head was last tick) forward to the current cell center as alpha -> 1,
  // so the snake visibly travels AWAY from the follow camera between ticks.
  const h0 = pts[0], h1 = pts[1] ?? pts[0];
  const hx = h1.x - h0.x, hy = h1.y - h0.y, hz = h1.z - h0.z;
  const inv = 1 - alpha;
  const head = { x: h0.x + hx * inv, y: h0.y + hy * inv, z: h0.z + hz * inv };
  // The interpolated head REPLACES pts[0] as the first control point — it is
  // never prepended in front of it. The head lies ON the pts[0]-pts[1]
  // segment, so prepending folded the spline back through the head (a cusp:
  // tangent reversal, collapsed frame, visible knot at every turn), and at
  // alpha -> 1 it coincided with pts[0], degenerating the first segment.
  // The turn itself lives at pts[1] (the cell before the head), which the
  // spline still rounds.
  const path = [head];
  for (let i = 1; i < pts.length; i++) path.push(pts[i]);
  // Drop coincident consecutive points (alpha = 0 puts the head exactly on
  // pts[1]) so no zero-length chord ever reaches the spline.
  const cp = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const p = cp[cp.length - 1], q = path[i];
    if (Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) > DEDUPE_EPS) cp.push(q);
  }
  if (cp.length === 1) {
    // Degenerate single-cell body: emit the point twice so downstream tube
    // building still has a segment.
    out(cp[0].x, cp[0].y, cp[0].z);
    out(cp[0].x, cp[0].y, cp[0].z);
    return;
  }

  // Centripetal Catmull-Rom, densely sampled, then resampled at uniform arc
  // length (SEGMENTS_PER_CELL samples per cell) so ring spacing — and with it
  // the swept tube and frame transport — is even along the whole body.
  const n = cp.length;
  const get = (i) => cp[Math.max(0, Math.min(n - 1, i))];
  const dense = [];
  for (let seg = 0; seg < n - 1; seg++) {
    const p0 = get(seg - 1), p1 = get(seg), p2 = get(seg + 1), p3 = get(seg + 2);
    for (let k = 0; k < DENSE_SUB; k++) {
      dense.push(catmullRom3D(p0, p1, p2, p3, k / DENSE_SUB));
    }
  }
  dense.push({ x: cp[n - 1].x, y: cp[n - 1].y, z: cp[n - 1].z });

  let total = 0;
  for (let i = 1; i < dense.length; i++) {
    total += Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y, dense[i].z - dense[i - 1].z);
  }
  const count = Math.max(2, Math.round(total * SEGMENTS_PER_CELL) + 1);
  const samples = [dense[0]];
  const step = total / (count - 1);
  let next = step, acc = 0;
  for (let i = 1; i < dense.length && samples.length < count; i++) {
    const a = dense[i - 1], b = dense[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    while (d > 0 && acc + d >= next && samples.length < count) {
      const f = (next - acc) / d;
      samples.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f });
      next += step;
    }
    acc += d;
  }
  while (samples.length < count) {
    const last = dense[dense.length - 1];
    samples.push({ x: last.x, y: last.y, z: last.z });
  }

  for (const p of samples) out(p.x, p.y, p.z);
}

/**
 * Build a rotation-minimizing frame along the sampled path (double
 * reflection method, Bishop-frame style).
 * @param {{x:number,y:number,z:number}[]} samples
 * @returns {{tangents: number[][], normals: number[][], binormals: number[][]}}
 */
export function rotationMinimizingFrames(samples) {
  const n = samples.length;
  const tangents = [];
  let prevTangent = null;
  for (let i = 0; i < n; i++) {
    const a = samples[Math.max(0, i - 1)];
    const b = samples[Math.min(n - 1, i + 1)];
    let tx = b.x - a.x, ty = b.y - a.y, tz = b.z - a.z;
    const len = Math.hypot(tx, ty, tz);
    if (len < 1e-9 && prevTangent) {
      // Degenerate sample pair: carry the previous tangent instead of
      // seeding a zero vector (which would collapse the frame).
      tangents.push(prevTangent);
      continue;
    }
    const inv = 1 / (len || 1);
    prevTangent = [tx * inv, ty * inv, tz * inv];
    tangents.push(prevTangent);
  }
  // Initial normal: any vector perpendicular to tangent[0].
  const t0 = tangents[0];
  let nx, ny, nz;
  if (Math.abs(t0[1]) < 0.9) {
    // cross(t0, up)
    nx = t0[2]; ny = 0; nz = -t0[0];
  } else {
    nx = 0; ny = t0[2]; nz = -t0[1];
  }
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;
  const normals = [[nx, ny, nz]];
  const binormals = [cross([nx, ny, nz], t0)];
  // Rotation-minimizing transport: carry each frame vector by the MINIMAL
  // rotation taking tPrev -> tCur (Rodrigues). The old double-reflection
  // sketch applied a single Householder reflection, which reverses
  // orientation and flips the normal's in-plane component ~180° even for a
  // tiny tangent change — adjacent tube rings ended up counter-rotated, the
  // visible body twist.
  for (let i = 1; i < n; i++) {
    const tPrev = tangents[i - 1], tCur = tangents[i];
    let nrm = rotateTo(normals[i - 1], tPrev, tCur);
    // Re-orthonormalize against tCur (Gram-Schmidt) as numerical insurance.
    const d = dot(nrm, tCur);
    nrm = [nrm[0] - d * tCur[0], nrm[1] - d * tCur[1], nrm[2] - d * tCur[2]];
    const nl2 = Math.hypot(nrm[0], nrm[1], nrm[2]) || 1;
    nrm = [nrm[0] / nl2, nrm[1] / nl2, nrm[2] / nl2];
    normals.push(nrm);
    binormals.push(cross(tCur, nrm));
  }
  return { tangents, normals, binormals };
}

/**
 * Rotate `v` by the minimal rotation carrying unit vector `a` onto unit
 * vector `b` (rotation-minimizing transport step).
 */
function rotateTo(v, a, b) {
  const c = Math.max(-1, Math.min(1, dot(a, b)));
  if (c > 1 - 1e-9) return v; // tangents identical: nothing to rotate
  const k = cross(a, b);
  const s2 = 1 - c * c;
  if (s2 < 1e-12) {
    // Antiparallel (180°): rotate about any axis perpendicular to a.
    let u = cross(a, [0, 1, 0]);
    if (Math.hypot(u[0], u[1], u[2]) < 1e-6) u = cross(a, [1, 0, 0]);
    const ul = Math.hypot(u[0], u[1], u[2]) || 1;
    u = [u[0] / ul, u[1] / ul, u[2] / ul];
    const dv = dot(u, v);
    return [2 * u[0] * dv - v[0], 2 * u[1] * dv - v[1], 2 * u[2] * dv - v[2]];
  }
  // Rodrigues with unnormalized k = a×b: v' = v·c + k×v + k(k·v)/(1+c).
  const kv = cross(k, v);
  const kd = dot(k, v) / (1 + c);
  return [v[0] * c + kv[0] + k[0] * kd, v[1] * c + kv[1] + k[1] * kd, v[2] * c + kv[2] + k[2] * kd];
}

function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

/** Palette per state. */
export function bodyColors(state) {
  // returns [r,g,b] base, [r,g,b] head, glow
  if (state.phaseTicks > 0) return [[0.45, 0.85, 1.0], [0.75, 0.95, 1.0], 0.55];
  if (state.slowTicks > 0) return [[0.35, 0.55, 0.95], [0.55, 0.75, 1.0], 0.25];
  if (state.prismTicks > 0) return [[1.0, 0.55, 0.85], [1.0, 0.8, 0.5], 0.6];
  return [[0.16, 0.78, 0.42], [0.4, 0.95, 0.55], 0.08];
}

/**
 * Emit tube triangles for the centerline into a MeshBuilder (lit shader).
 * Radius tapers toward the tail. `state` drives palette and taper.
 * @param {import('../gl/glutil.js').MeshBuilder} mb
 * @param {number[]} bodyKeys head-first
 * @param {boolean} wrapped
 * @param {number} alpha
 * @param {import('../sim/world.js').WorldState} state
 */
export function buildTube(mb, bodyKeys, wrapped, alpha, state) {
  if (bodyKeys.length === 0) return;
  const samples = [];
  buildCenterline(state.arena, bodyKeys, wrapped, alpha, (x, y, z) => samples.push({ x, y, z }));
  if (samples.length < 2) return;
  const { tangents, normals, binormals } = rotationMinimizingFrames(samples);
  const [base, headC, glow] = bodyColors(state);
  const n = samples.length;
  const maxR = 0.42, minR = 0.16;

  // Precompute ring vertices.
  const rings = [];
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    const r = maxR + (minR - maxR) * f;
    const p = samples[i], N = normals[i], B = binormals[i];
    const ring = [];
    for (let j = 0; j < RADIAL; j++) {
      const a = (j / RADIAL) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const ox = N[0] * ca + B[0] * sa;
      const oy = N[1] * ca + B[1] * sa;
      const oz = N[2] * ca + B[2] * sa;
      ring.push([p.x + ox * r, p.y + oy * r, p.z + oz * r, ox, oy, oz]);
    }
    rings.push(ring);
  }

  for (let i = 0; i < n - 1; i++) {
    // Head tint fades along the first few cells.
    const tint = i < SEGMENTS_PER_CELL * 1.5 ? 1 - i / (SEGMENTS_PER_CELL * 1.5) : 0;
    const cr = base[0] + (headC[0] - base[0]) * tint;
    const cg = base[1] + (headC[1] - base[1]) * tint;
    const cb = base[2] + (headC[2] - base[2]) * tint;
    const g = glow * (1 - (i / (n - 1)) * 0.6);
    const r0 = rings[i], r1 = rings[i + 1];
    for (let j = 0; j < RADIAL; j++) {
      const j2 = (j + 1) % RADIAL;
      const a = r0[j], b = r0[j2], c = r1[j2], d = r1[j];
      mb.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
        (a[3] + b[3] + c[3]) / 3, (a[4] + b[4] + c[4]) / 3, (a[5] + b[5] + c[5]) / 3,
        cr, cg, cb, g);
      mb.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2],
        (a[3] + c[3] + d[3]) / 3, (a[4] + c[4] + d[4]) / 3, (a[5] + c[5] + d[5]) / 3,
        cr, cg, cb, g);
    }
  }
}

/**
 * Emit eyes + tongue for the head into the MeshBuilder. Orientation comes
 * from the shared carried TravelFrame — eyes sit on the frame's up side,
 * facing the frame's forward — so the head always reads correctly at any
 * heading or roll.
 * @param {import('../gl/glutil.js').MeshBuilder} mb
 * @param {{x:number,y:number,z:number}} arena arena descriptor (for seam unwrap)
 * @param {number[]} bodyKeys head-first
 * @param {boolean} wrapped
 * @param {number} alpha
 * @param {number} tickMs current tick duration (tongue flicker phase)
 * @param {number} nowMs wall clock for flicker (view-side only)
 * @param {import('../gl/frame.js').TravelFrame} frame carried-along frame
 */
export function buildHead(mb, arena, bodyKeys, wrapped, alpha, nowMs, frame) {
  if (bodyKeys.length < 2) return;
  const samples = [];
  buildCenterline(arena, bodyKeys, wrapped, alpha, (x, y, z) => samples.push({ x, y, z }));
  if (samples.length < 2) return;
  const h = samples[0];
  const fx = frame.fwd[0], fy = frame.fwd[1], fz = frame.fwd[2];
  const ux = frame.up[0], uy = frame.up[1], uz = frame.up[2];
  // right = forward × up
  const rx = fy * uz - fz * uy;
  const ry = fz * ux - fx * uz;
  const rz = fx * uy - fy * ux;

  const eyeR = 0.11;
  for (const side of [-1, 1]) {
    const ex = h.x + fx * 0.18 + rx * side * 0.22 + ux * 0.16;
    const ey = h.y + fy * 0.18 + ry * side * 0.22 + uy * 0.16;
    const ez = h.z + fz * 0.18 + rz * side * 0.22 + uz * 0.16;
    sphere(mb, ex, ey, ez, eyeR, 0.95, 0.95, 0.9, 0.15);
    // pupil
    const px = ex + fx * eyeR * 0.75, py = ey + fy * eyeR * 0.75, pz = ez + fz * eyeR * 0.75;
    sphere(mb, px, py, pz, eyeR * 0.45, 0.05, 0.05, 0.08, 0);
  }
  // Tongue: flickers on a 1.1s cycle, out for 0.25s.
  const phase = (nowMs % 1100) / 1100;
  if (phase < 0.22) {
    const ext = 0.35 + 0.45 * Math.sin((phase / 0.22) * Math.PI);
    const tx = h.x + fx * ext, ty = h.y + fy * ext, tz = h.z + fz * ext;
    const bw = 0.035;
    const bx = h.x + fx * 0.3, by = h.y + fy * 0.3, bz = h.z + fz * 0.3;
    mb.line(bx, by, bz, tx, ty, tz, 1.0, 0.25, 0.35, 0.9);
    mb.line(tx, ty, tz, tx + (rx + ux) * bw, ty + (ry + uy) * bw, tz + (rz + uz) * bw, 1.0, 0.25, 0.35, 0.9);
    mb.line(tx, ty, tz, tx + (rx - ux) * bw, ty + (ry - uy) * bw, tz + (rz - uz) * bw, 1.0, 0.25, 0.35, 0.9);
  }
}

/** Coarse UV sphere into the mesh builder. */
function sphere(mb, cx, cy, cz, r, cr, cg, cb, glow) {
  const LAT = 5, LON = 8;
  for (let i = 0; i < LAT; i++) {
    const t0 = (i / LAT) * Math.PI, t1 = ((i + 1) / LAT) * Math.PI;
    for (let j = 0; j < LON; j++) {
      const p0 = (j / LON) * Math.PI * 2, p1 = ((j + 1) / LON) * Math.PI * 2;
      const v = (t, p) => [
        cx + r * Math.sin(t) * Math.cos(p),
        cy + r * Math.cos(t),
        cz + r * Math.sin(t) * Math.sin(p),
      ];
      const a = v(t0, p0), b = v(t1, p0), c = v(t1, p1), d = v(t0, p1);
      mb.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
        (a[0] - cx + b[0] - cx + c[0] - cx) / (3 * r), (a[1] - cy + b[1] - cy + c[1] - cy) / (3 * r), (a[2] - cz + b[2] - cz + c[2] - cz) / (3 * r),
        cr, cg, cb, glow);
      mb.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2],
        (a[0] - cx + c[0] - cx + d[0] - cx) / (3 * r), (a[1] - cy + c[1] - cy + d[1] - cy) / (3 * r), (a[2] - cz + c[2] - cz + d[2] - cz) / (3 * r),
        cr, cg, cb, glow);
    }
  }
}