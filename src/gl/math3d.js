/**
 * Minimal mat4/vec3 math for the renderer. Column-major mat4 (WebGL
 * layout), allocation-light. Pure JS, no DOM.
 * @module gl/math3d
 */

/** @typedef {Float32Array|number[]} Vec3 */

export function v3(x = 0, y = 0, z = 0) {
  return new Float32Array(3).map ? new Float32Array([x, y, z]) : [x, y, z];
}

export function m4() {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

export function m4identity(out) {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}

export function m4multiply(out, a, b) {
  const r = out === a || out === b ? new Float32Array(16) : out;
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    r[c * 4]     = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    r[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    r[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    r[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  if (r !== out) out.set(r);
  return out;
}

export function m4perspective(out, fovYRad, aspect, near, far) {
  const f = 1 / Math.tan(fovYRad / 2);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

export function m4lookAt(out, eye, center, up) {
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz);
  if (len === 0) { zz = 1; len = 1; }
  zx /= len; zy /= len; zz /= len;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz);
  if (len === 0) { xx = 1; xy = 0; xz = 0; } else { xx /= len; xy /= len; xz /= len; }
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

/** General 4x4 inverse (out !== a). */
export function m4invert(out, a) {
  const b00 = a[0] * a[5] - a[1] * a[4];
  const b01 = a[0] * a[6] - a[2] * a[4];
  const b02 = a[0] * a[7] - a[3] * a[4];
  const b03 = a[1] * a[6] - a[2] * a[5];
  const b04 = a[1] * a[7] - a[3] * a[5];
  const b05 = a[2] * a[7] - a[3] * a[6];
  const b06 = a[8] * a[9] - a[9] * a[8];
  const b07 = a[8] * a[10] - a[10] * a[8];
  const b08 = a[8] * a[11] - a[11] * a[8];
  const b09 = a[9] * a[10] - a[10] * a[9];
  const b10 = a[9] * a[11] - a[11] * a[9];
  const b11 = a[10] * a[11] - a[11] * a[10];
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (det === 0) return m4identity(out);
  det = 1 / det;
  out[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det;
  out[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det;
  out[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det;
  out[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
  out[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det;
  out[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det;
  out[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det;
  out[7] = (a[8] * b05 - a[10] * b02 - a[11] * b01) * det;
  out[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det;
  out[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det;
  out[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det;
  out[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
  out[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det;
  out[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det;
  out[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det;
  out[15] = (a[8] * b03 - a[9] * b01 - a[10] * b00) * det;
  return out;
}

/** Catmull-Rom interpolation of a scalar sequence at t ∈ [0, n-3+1]. */
export function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * p1) +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/**
 * Centripetal (chord-length, α=0.5) Catmull-Rom through four 3D points,
 * evaluated at t ∈ [0,1] over the p1→p2 span (Barry-Goldman pyramidal form).
 * Chord-length parameterisation avoids the cusps and loops uniform CR draws
 * at sharp corners and near-duplicate control points — the snake body's
 * 90° grid turns need it.
 * @param {{x:number,y:number,z:number}} p0
 * @param {{x:number,y:number,z:number}} p1
 * @param {{x:number,y:number,z:number}} p2
 * @param {{x:number,y:number,z:number}} p3
 * @param {number} t
 * @returns {{x:number,y:number,z:number}}
 */
export function catmullRom3D(p0, p1, p2, p3, t) {
  const EPS = 1e-6;
  const d01 = Math.max(EPS, Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z));
  const d12 = Math.max(EPS, Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z));
  const d23 = Math.max(EPS, Math.hypot(p3.x - p2.x, p3.y - p2.y, p3.z - p2.z));
  const k0 = 0;
  const k1 = k0 + Math.sqrt(d01);
  const k2 = k1 + Math.sqrt(d12);
  const k3 = k2 + Math.sqrt(d23);
  const u = k1 + t * (k2 - k1);
  // Pyramid levels: A (linear), B (quadratic), C (cubic).
  const ax = (k1 - u) * p0.x + (u - k0) * p1.x, ay = (k1 - u) * p0.y + (u - k0) * p1.y, az = (k1 - u) * p0.z + (u - k0) * p1.z;
  const bx = (k2 - u) * p1.x + (u - k1) * p2.x, by = (k2 - u) * p1.y + (u - k1) * p2.y, bz = (k2 - u) * p1.z + (u - k1) * p2.z;
  const cx = (k3 - u) * p2.x + (u - k2) * p3.x, cy = (k3 - u) * p2.y + (u - k2) * p3.y, cz = (k3 - u) * p2.z + (u - k2) * p3.z;
  const A = { x: ax / (k1 - k0), y: ay / (k1 - k0), z: az / (k1 - k0) };
  const B = { x: bx / (k2 - k1), y: by / (k2 - k1), z: bz / (k2 - k1) };
  const C = { x: cx / (k3 - k2), y: cy / (k3 - k2), z: cz / (k3 - k2) };
  const dx = (k2 - u) * A.x + (u - k0) * B.x, dy = (k2 - u) * A.y + (u - k0) * B.y, dz = (k2 - u) * A.z + (u - k0) * B.z;
  const ex = (k3 - u) * B.x + (u - k1) * C.x, ey = (k3 - u) * B.y + (u - k1) * C.y, ez = (k3 - u) * B.z + (u - k1) * C.z;
  const D = { x: dx / (k2 - k0), y: dy / (k2 - k0), z: dz / (k2 - k0) };
  const E = { x: ex / (k3 - k1), y: ey / (k3 - k1), z: ez / (k3 - k1) };
  return { x: ((k2 - u) * D.x + (u - k1) * E.x) / (k2 - k1), y: ((k2 - u) * D.y + (u - k1) * E.y) / (k2 - k1), z: ((k2 - u) * D.z + (u - k1) * E.z) / (k2 - k1) };
}