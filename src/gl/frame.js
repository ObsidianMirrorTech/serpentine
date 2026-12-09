/**
 * TravelFrame: the snake's carried-along orientation frame. Forward tracks
 * the heading; up is ROTATION-transported with it (Rodrigues rotation about
 * old-fwd × new-fwd by the angle between the headings), so roll accumulates
 * persistently, the basis stays orthonormal, and NO world axis is
 * privileged. Consumed by the follow camera, the head geometry, and
 * screen-relative steering — all three stay in agreement at any heading or
 * roll.
 *
 * RC5 BOUNDARY (display-only): this frame is a RENDERING convention, not a
 * semantic one. The sim's canonical orientation kernel lives in
 * sim/constants.js (TURN), and the sim's interchange format is ABSOLUTE
 * direction indices (world.applyHeading). This module must never define what
 * a turn means — the shell's resolveCameraIntent (main.js) is the single
 * sanctioned bridge, and tools/check-imports.js enforces the import
 * allowlist mechanically.
 * @module gl/frame
 */

/** Cross product helper (local; math3d exports matrix ops only). */
function cross(a, b, out) {
  out[0] = a[1] * b[2] - a[2] * b[1];
  out[1] = a[2] * b[0] - a[0] * b[2];
  out[2] = a[0] * b[1] - a[1] * b[0];
  return out;
}

export class TravelFrame {
  constructor() {
    /** @type {number[]} unit forward — spawn heading is +x. */
    this.fwd = [1, 0, 0];
    /** @type {number[]} unit up, kept perpendicular to fwd. */
    this.up = [0, 1, 0];
    this._right = [0, 0, 0];
  }

  /** Reset to the spawn pose (heading +x, screen-up = world +Y). */
  reset() {
    this.fwd = [1, 0, 0];
    this.up = [0, 1, 0];
  }

  /**
   * Point the frame at a new forward direction, rotation-transporting `up`.
   * Exact for any angle (not just small ones): up is rotated about the axis
   * old-fwd × new-fwd by the angle between the headings, so 90° pitch turns
   * carry up with the heading instead of collapsing it. Degenerate input
   * (zero vector or an exact reversal) holds the current frame — this is
   * what keeps the camera rock-steady while the snake bumps a wall.
   * @param {number} fx @param {number} fy @param {number} fz
   */
  setForward(fx, fy, fz) {
    const len = Math.hypot(fx, fy, fz);
    if (len < 1e-6) return; // bump / degenerate: hold last stable frame
    const nx = fx / len, ny = fy / len, nz = fz / len;
    const ox = this.fwd[0], oy = this.fwd[1], oz = this.fwd[2];
    const dot = Math.max(-1, Math.min(1, ox * nx + oy * ny + oz * nz));
    if (dot < -0.999999) return; // exact reversal: axis undefined, hold frame
    // c = old-fwd × new-fwd; |c| = sinθ, so trig-free Rodrigues applies:
    //   u' = u·cosθ + (c × u) + c(c·u)/(1 + cosθ)
    const cx = oy * nz - oz * ny;
    const cy = oz * nx - ox * nz;
    const cz = ox * ny - oy * nx;
    const ux = this.up[0], uy = this.up[1], uz = this.up[2];
    const d = cx * ux + cy * uy + cz * uz;
    const inv = 1 / (1 + dot);
    let rx = ux * dot + (cy * uz - cz * uy) + cx * d * inv;
    let ry = uy * dot + (cz * ux - cx * uz) + cy * d * inv;
    let rz = uz * dot + (cx * uy - cy * ux) + cz * d * inv;
    const ul = Math.hypot(rx, ry, rz);
    if (ul < 1e-6) return; // numerically degenerate: hold last stable frame
    this.fwd = [nx, ny, nz];
    this.up = [rx / ul, ry / ul, rz / ul];
  }

  /**
   * Screen-right axis: right = forward × up (right-handed, matches the
   * camera convention where right × up = −forward).
   * @returns {number[]} live reference — copy before retaining.
   */
  right() {
    return cross(this.fwd, this.up, this._right);
  }
}
