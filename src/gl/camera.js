/**
 * Path camera: rides the snake's interpolated centerline with three modes
 * (follow / world / body). Follow mode is driven by a shared TravelFrame:
 * the rig sits behind the head along the carried forward and "above" along
 * the carried up, so every heading — including vertical ones — is framed
 * identically and roll accumulates persistently.
 * @module gl/camera
 */

import { m4, m4perspective, m4lookAt } from './math3d.js';

const DEG = Math.PI / 180;

// Aspect-aware framing constants. On narrow (portrait) screens a fixed
// VERTICAL fov collapses the HORIZONTAL field of view (a 62° vfov on a
// 0.46-aspect phone is only ~31° across — the rig reads as extreme zoom).
// We floor the horizontal half-angle, widening the vertical fov (capped to
// avoid fish-eye distortion) and pulling the rig back for the remainder.
const H_MIN = 33 * DEG;        // horizontal half-angle floor (~66° across)
const MAX_V_HALF = 46 * DEG;   // vertical half-angle cap (92° across)

/**
 * @typedef {Object} CameraState
 * @property {'follow'|'world'|'body'} mode
 */

export class PathCamera {
  constructor() {
    /** @type {'follow'|'world'|'body'} */
    this.mode = 'follow';
    this.fovRad = 62 * DEG;
    this.near = 0.1;
    this.far = 200;
    this.eye = [12, 14, 26];
    this.center = [7, 4.5, 7];
    this.up = [0, 1, 0];
    this.proj = m4();
    this.view = m4();
    this.viewProj = m4();
    // follow tuning
    this.distance = 7.5;
    this.height = 5.2;
    this.lookAhead = 3.0;
    this.smoothing = 6.5; // exponential rate (per second) — position follow
    this.upSmoothing = 4.5; // orientation follow — the "map rotation" eases
    this._smoothedEye = null;
    this._smoothedCenter = null;
    this._smoothedUp = null;
    /** Effective vertical fov after aspect compensation (set by update). */
    this.effFov = this.fovRad;
    /** Rig pull-back factor after aspect compensation (1 = untouched). */
    this.distScale = 1;
  }

  setMode(mode) {
    this.mode = mode;
    this._smoothedEye = null; // snap on mode change
    this._smoothedUp = null;
  }

  /**
   * Update from the interpolated body path (world-space points, cell units,
   * already seam-unwrapped by the caller) and the snake's carried frame.
   * @param {{x:number, y:number, z:number}[]} pathPoints
   * @param {import('./frame.js').TravelFrame} frame carried-along orientation
   * @param {number} dtSeconds
   * @param {number} aspect
   * @param {number} arenaCX center x of arena in world coords
   * @param {number} arenaCY center y
   * @param {number} arenaCZ center z
   */
  update(pathPoints, frame, dtSeconds, aspect, arenaCX, arenaCY, arenaCZ) {
    // --- Aspect-aware framing (see H_MIN/MAX_V_HALF above) ---
    const a = Math.max(0.2, aspect);
    const hHalf = Math.atan(Math.tan(this.fovRad / 2) * a);
    let vfov = this.fovRad;
    let distScale = 1;
    if (hHalf < H_MIN) {
      vfov = Math.min(2 * Math.atan(Math.tan(H_MIN) / a), 2 * MAX_V_HALF);
      const achieved = Math.atan(Math.tan(vfov / 2) * a);
      distScale = Math.min(2.2, Math.tan(H_MIN) / Math.tan(achieved));
    }
    this.effFov = vfov;
    this.distScale = distScale;
    m4perspective(this.proj, vfov, a, this.near, this.far);
    let targetEye, targetCenter;
    let targetUp = [0, 1, 0];
    if (this.mode === 'world') {
      targetCenter = [arenaCX, arenaCY, arenaCZ];
      const d = (Math.max(arenaCX, arenaCY, arenaCZ) * 2.35 + 6) * distScale;
      targetEye = [arenaCX + d * 0.62, arenaCY + d * 0.66, arenaCZ + d * 0.62];
    } else if (pathPoints.length === 0 || !frame) {
      targetCenter = [arenaCX, arenaCY, arenaCZ];
      targetEye = [arenaCX, arenaCY + 18 * distScale, arenaCZ + 22 * distScale];
    } else {
      const head = pathPoints[0];
      // Frame-driven rig: behind along fwd, above along the carried up.
      // Identical framing for all six headings; the up is always ⊥ fwd so
      // vertical travel never degenerates. Bump-safe: setForward holds the
      // last stable frame on degenerate input.
      const f = frame.fwd, u = frame.up;
      const dist = this.distance * distScale;
      const hgt = this.height * distScale;
      targetUp = u;
      targetCenter = [
        head.x + f[0] * this.lookAhead,
        head.y + f[1] * this.lookAhead,
        head.z + f[2] * this.lookAhead,
      ];
      targetEye = [
        head.x - f[0] * dist + u[0] * hgt,
        head.y - f[1] * dist + u[1] * hgt,
        head.z - f[2] * dist + u[2] * hgt,
      ];
    }
    const k = 1 - Math.exp(-this.smoothing * dtSeconds);
    const ku = 1 - Math.exp(-this.upSmoothing * dtSeconds);
    if (!this._smoothedEye) {
      this._smoothedEye = targetEye.slice();
      this._smoothedCenter = targetCenter.slice();
      this._smoothedUp = targetUp.slice();
    } else {
      for (let i = 0; i < 3; i++) {
        this._smoothedEye[i] += (targetEye[i] - this._smoothedEye[i]) * k;
        this._smoothedCenter[i] += (targetCenter[i] - this._smoothedCenter[i]) * k;
        // The up vector eases toward the carried frame instead of snapping:
        // a 90° heading change rolls the horizon over ~0.5s rather than
        // whipping the whole view — this is the "map rotation" smoothing.
        this._smoothedUp[i] += (targetUp[i] - this._smoothedUp[i]) * ku;
      }
    }
    this.eye = this._smoothedEye;
    this.center = this._smoothedCenter;
    this.up = orthoUp(this._smoothedUp, this.eye, this.center, targetUp);
    m4lookAt(this.view, this.eye, this.center, this.up);
    // viewProj = proj * view
    const p = this.proj, v = this.view, o = this.viewProj;
    for (let c = 0; c < 4; c++) {
      const v0 = v[c * 4], v1 = v[c * 4 + 1], v2 = v[c * 4 + 2], v3 = v[c * 4 + 3];
      o[c * 4]     = p[0] * v0 + p[4] * v1 + p[8] * v2 + p[12] * v3;
      o[c * 4 + 1] = p[1] * v0 + p[5] * v1 + p[9] * v2 + p[13] * v3;
      o[c * 4 + 2] = p[2] * v0 + p[6] * v1 + p[10] * v2 + p[14] * v3;
      o[c * 4 + 3] = p[3] * v0 + p[7] * v1 + p[11] * v2 + p[15] * v3;
    }
  }
}

/**
 * Gram-Schmidt: strip the view-direction component from `up` and renormalize,
 * so the smoothed up can drift without ever feeding a sheared basis to
 * m4lookAt. Degenerate (up ∥ view) falls back to the instant target up.
 */
function orthoUp(up, eye, center, fallback) {
  let dx = center[0] - eye[0], dy = center[1] - eye[1], dz = center[2] - eye[2];
  const dl = Math.hypot(dx, dy, dz) || 1;
  dx /= dl; dy /= dl; dz /= dl;
  const d = up[0] * dx + up[1] * dy + up[2] * dz;
  const ux = up[0] - dx * d, uy = up[1] - dy * d, uz = up[2] - dz * d;
  const ul = Math.hypot(ux, uy, uz);
  if (ul < 1e-4) return fallback.slice();
  return [ux / ul, uy / ul, uz / ul];
}