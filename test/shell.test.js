/**
 * Shell proximity-grid kernel tests (view/shell.js). Pure math + geometry —
 * no DOM/WebGL. Verifies the boundary-cue contract: face distances, the
 * proximity alpha ramp (never full opacity), anti-flicker easing, and the
 * full-density grid geometry with contiguous per-face draw ranges.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHELL_PROX, SHELL_MAX_ALPHA, SHELL_TAU,
  shellFaceDistances, shellFaceTargets, easeShellAlphas, buildShellGrid,
} from '../src/view/shell.js';

// Minimal MeshBuilder stand-in: line() appends 2 vertices (matches glutil,
// where `lines` counts line VERTICES). `segs` tracks line segments for clarity.
const mockMB = () => ({
  count: 0, lines: 0, segs: 0,
  line() { this.count += 2; this.lines += 2; this.segs += 1; },
});

test('shellFaceDistances measures into the arena, face order x-,x+,y-,y+,z-,z+', () => {
  const arena = { x: 30, y: 20, z: 30 };
  // Corner at the origin: three faces at distance 0, three at full span.
  assert.deepEqual(shellFaceDistances({ x: 0, y: 0, z: 0 }, arena), [0, 30, 0, 20, 0, 30]);
  // Centre: half-span to every face.
  assert.deepEqual(shellFaceDistances({ x: 15, y: 10, z: 15 }, arena), [15, 15, 10, 10, 15, 15]);
  // Past a boundary reads negative (the snake is dying there).
  assert.deepEqual(shellFaceDistances({ x: -2, y: 10, z: 15 }, arena), [-2, 32, 10, 10, 15, 15]);
});

test('shellFaceTargets ramps 0→max within proximity and never exceeds the cap', () => {
  assert.equal(SHELL_MAX_ALPHA < 1, true, 'the grid must never reach full opacity');
  // Beyond the radius: hidden.
  assert.equal(shellFaceTargets([SHELL_PROX + 1])[0], 0);
  // At the radius: still hidden (ramp starts inside).
  assert.equal(shellFaceTargets([SHELL_PROX])[0], 0);
  // Midpoint: half of the cap.
  assert.ok(Math.abs(shellFaceTargets([SHELL_PROX / 2])[0] - SHELL_MAX_ALPHA / 2) < 1e-9);
  // At and past the boundary: full cap (held, not faded).
  assert.equal(shellFaceTargets([0])[0], SHELL_MAX_ALPHA);
  assert.equal(shellFaceTargets([-5])[0], SHELL_MAX_ALPHA);
  // Monotonic: closer to the boundary ⇒ brighter.
  const near = shellFaceTargets([0.5])[0];
  const far = shellFaceTargets([2.5])[0];
  assert.ok(near > far, 'nearer face must be brighter');
  assert.ok(near <= SHELL_MAX_ALPHA && far >= 0);
});

test('easeShellAlphas converges to targets and snaps when settled', () => {
  const amps = [0, 0];
  const targets = [SHELL_MAX_ALPHA, 0];
  // A large dt overshoots the ease factor toward the target quickly.
  for (let i = 0; i < 100; i++) easeShellAlphas(amps, targets, SHELL_TAU);
  assert.ok(Math.abs(amps[0] - SHELL_MAX_ALPHA) < 0.01, 'must converge to the target');
  assert.equal(amps[1], 0, 'a zero target stays at zero');
  // Snapping: once within the deadband the value locks exactly.
  const a2 = [0];
  easeShellAlphas(a2, [0.001], SHELL_TAU * 10);
  assert.equal(a2[0], 0.001, 'settled values snap exactly');
  // dt=0 is a no-op (no time elapsed).
  const a3 = [0.3];
  easeShellAlphas(a3, [0.9], 0);
  assert.equal(a3[0], 0.3);
});

test('buildShellGrid emits a full-density grid with contiguous per-face ranges', () => {
  const arena = { x: 30, y: 20, z: 30 };
  const mb = mockMB();
  const recs = [];
  buildShellGrid(mb, arena, recs);
  // Six faces, in order.
  assert.equal(recs.length, 6);
  // Contiguous, non-empty ranges that tile the whole builder.
  let cursor = 0;
  for (const r of recs) {
    assert.ok(r.end > r.start, 'each face must emit lines');
    assert.equal(r.start, cursor, 'faces must be contiguous');
    cursor = r.end;
  }
  assert.equal(cursor, mb.count, 'ranges must tile the builder exactly');
  // Full density: 4·(W+H+D+3) line segments total (each face is a cell grid).
  const expectedSegs = 4 * (arena.x + arena.y + arena.z + 3);
  assert.equal(mb.segs, expectedSegs);
});

test('buildShellGrid scales with arena size and is deterministic', () => {
  const mbA = mockMB(), recsA = [];
  buildShellGrid(mbA, { x: 10, y: 10, z: 10 }, recsA);
  const mbB = mockMB(), recsB = [];
  buildShellGrid(mbB, { x: 10, y: 10, z: 10 }, recsB);
  assert.equal(mbA.lines, mbB.lines, 'same arena ⇒ same geometry');
  assert.deepEqual(recsA, recsB);
  const mbC = mockMB(), recsC = [];
  buildShellGrid(mbC, { x: 42, y: 26, z: 42 }, recsC);
  assert.ok(mbC.segs > mbA.segs, 'a larger arena emits more lines');
  assert.equal(mbC.segs, 4 * (42 + 26 + 42 + 3));
});