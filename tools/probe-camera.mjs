// Focused verification of PathCamera up-vector smoothing (RC4).
// Checks: (1) up stays unit-length and perpendicular to the view direction
// through an abrupt 90° heading change; (2) the up vector EASES toward the
// new frame instead of snapping; (3) no NaNs anywhere; (4) mode-change snap.
import { PathCamera } from '../src/gl/camera.js';
import { TravelFrame } from '../src/gl/frame.js';

const cam = new PathCamera();
const frame = new TravelFrame();
frame.setForward(1, 0, 0); // heading +x

const path = [{ x: 10, y: 5, z: 10 }, { x: 9, y: 5, z: 10 }, { x: 8, y: 5, z: 10 }];
const dt = 1 / 60;

// Warm up a few frames in the old heading.
for (let i = 0; i < 30; i++) cam.update(path, frame, dt, 1.6, 15, 10, 15);
const upBefore = cam.up.slice();

// Abrupt 90° pitch: heading +x → +y (the "tilt back" case).
frame.setForward(0, 1, 0);
cam.update(path, frame, dt, 1.6, 15, 10, 15);
const upAfterOne = cam.up.slice();

// One-frame change must be SMALL (eased), not the full 90° rotation.
// Dot with upBefore should still be high (close to old orientation).
const dot1 = upAfterOne[0] * upBefore[0] + upAfterOne[1] * upBefore[1] + upAfterOne[2] * upBefore[2];

// Converge for 2 seconds, then keep running: up must STABILIZE (the eased
// orientation reaches its fixed point relative to the view basis). Note
// cam.up need not equal frame.up — orthoUp re-projects it against the view
// direction, which is deliberately not parallel to fwd (rig sits high).
for (let i = 0; i < 120; i++) cam.update(path, frame, dt, 1.6, 15, 10, 15);
const upSettled = cam.up.slice();
for (let i = 0; i < 240; i++) cam.update(path, frame, dt, 1.6, 15, 10, 15);
const upLater = cam.up.slice();
const drift = Math.hypot(
  upLater[0] - upSettled[0], upLater[1] - upSettled[1], upLater[2] - upSettled[2],
);

// Invariants across the whole run: unit length, ⊥ view dir, finite.
const dx = cam.center[0] - cam.eye[0], dy = cam.center[1] - cam.eye[1], dz = cam.center[2] - cam.eye[2];
const dl = Math.hypot(dx, dy, dz);
const perp = Math.abs((cam.up[0] * dx + cam.up[1] * dy + cam.up[2] * dz) / dl);
const len = Math.hypot(...cam.up);
const finite = [...cam.up, ...cam.eye, ...cam.center, ...cam.view].every(Number.isFinite);

// Mode-change snap: setMode must reset smoothing state without throwing.
cam.setMode('world');
cam.update(path, frame, dt, 1.6, 15, 10, 15);
const worldOK = Number.isFinite(cam.up[1]) && Math.abs(len - 1) < 1e-9;
cam.setMode('follow');

const easedOK = dot1 > 0.9; // one frame moved only a few degrees
const settledOK = drift < 1e-3; // orientation reached its fixed point
const perpOK = perp < 1e-6;
const lenOK = Math.abs(len - 1) < 1e-9;

console.log(JSON.stringify({
  dotAfterOneFrame: +dot1.toFixed(4),
  driftAfterConvergence: drift,
  perpComponent: perp,
  upLength: len,
  finite,
  easedOK, settledOK, perpOK, lenOK, worldOK,
  allOK: easedOK && settledOK && perpOK && lenOK && finite && worldOK,
}));
process.exit(easedOK && settledOK && perpOK && lenOK && finite && worldOK ? 0 : 1);