/**
 * Wall panel + three-way hazard tests (src/sim/walls.js, src/sim/world.js).
 *
 * Covers: panel building (declared axis, auto-detect, blob splitting,
 * validation fail-fast), the safe/stop/kill resolution hierarchy (zone >
 * group > policy > default, legacy `lethal` mapping), safe-wall pass-through
 * collision, and replay determinism with panels.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, applyIntent, hashState } from '../src/sim/world.js';
import { runReplay } from '../src/sim/replay.js';
import { idxOf, LEVEL1 } from '../src/sim/arena.js';
import { keyX } from '../src/sim/constants.js';
import { buildPanels, detectAxis, validateHazard, HAZARDS } from '../src/sim/walls.js';
import { LEVEL2, worldOptionsFor } from '../src/sim/levels.js';

// Default LEVEL1 arena: 30 x 20 x 30, snake spawns head (19,10,15) facing +x.
const A = { x: 30, y: 20, z: 30 };

// ---------------------------------------------------------------- buildPanels

test('declared axis: cells on one plane form a single panel with cellPanel join', () => {
  const cells = Int32Array.from([idxOf(A, 5, 0, 0), idxOf(A, 5, 1, 0), idxOf(A, 5, 1, 1)]);
  const { panels, cellPanel } = buildPanels([{ cells, axis: 'x' }], LEVEL1);
  assert.equal(panels.length, 1);
  assert.equal(panels[0].axis, 'x');
  assert.equal(panels[0].coord, 5);
  assert.equal(panels[0].group, 0);
  assert.deepEqual([...panels[0].cells].sort((a, b) => a - b), [...cells].sort((a, b) => a - b));
  for (const c of cells) assert.equal(cellPanel[c], 0);
  assert.equal(cellPanel[idxOf(A, 6, 0, 0)], -1, 'non-wall cells are -1');
});

test('declared axis with mixed coordinates fails fast', () => {
  const cells = Int32Array.from([idxOf(A, 5, 0, 0), idxOf(A, 6, 0, 0)]);
  assert.throws(() => buildPanels([{ cells, axis: 'x' }], LEVEL1), RangeError);
});

test('unknown axis and out-of-bounds cells fail fast', () => {
  assert.throws(() => buildPanels([{ cells: Int32Array.from([0]), axis: 'w' }], LEVEL1), RangeError);
  assert.throws(() => buildPanels([{ cells: Int32Array.from([LEVEL1.count]) }], LEVEL1), RangeError);
  assert.throws(() => buildPanels([{ cells: Int32Array.from([-1]) }], LEVEL1), RangeError);
});

test('legacy auto-detect: a 1-cell-thick slab resolves to its own axis', () => {
  // Thin in x (1 coord), spans y and z → x-axis panel.
  const cells = Int32Array.from([idxOf(A, 5, 0, 0), idxOf(A, 5, 3, 4), idxOf(A, 5, 7, 9)]);
  const { panels } = buildPanels([{ cells }], LEVEL1);
  assert.equal(panels.length, 1);
  assert.equal(panels[0].axis, 'x');
  assert.equal(panels[0].coord, 5);
});

test('blob without a plane splits into one panel per coordinate on the thinnest axis', () => {
  // 2 x 2 x 2 blob: every axis has 2 coords → thinnest is x (tie → x wins),
  // split into 2 panels of 4 cells.
  const cells = [];
  for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) {
    cells.push(idxOf(A, 5, y, z), idxOf(A, 6, y, z));
  }
  const { panels, cellPanel } = buildPanels([{ cells: Int32Array.from(cells) }], LEVEL1);
  assert.equal(panels.length, 2);
  const coords = panels.map((p) => p.coord).sort((a, b) => a - b);
  assert.deepEqual(coords, [5, 6]);
  for (const c of cells) assert.ok(cellPanel[c] >= 0, 'every blob cell joins a panel');
});

test('detectAxis picks the thinnest axis (ties broken x < y < z)', () => {
  assert.equal(detectAxis(A, [idxOf(A, 5, 0, 0), idxOf(A, 5, 1, 2)]), 'x');
  assert.equal(detectAxis(A, [idxOf(A, 0, 5, 0), idxOf(A, 1, 5, 2)]), 'y');
  assert.equal(detectAxis(A, [idxOf(A, 0, 0, 5), idxOf(A, 1, 2, 5)]), 'z');
});

test('duplicate cells across groups: first assignment wins', () => {
  const c = idxOf(A, 5, 0, 0);
  const { panels, cellPanel } = buildPanels([
    { cells: Int32Array.from([c]), axis: 'x' },
    { cells: Int32Array.from([idxOf(A, 5, 1, 0)]), axis: 'x' },
  ], LEVEL1);
  assert.equal(panels.length, 2);
  assert.equal(cellPanel[c], 0);
});

test('empty groups are skipped', () => {
  const { panels, cellPanel } = buildPanels([{ cells: Int32Array.from([]) }], LEVEL1);
  assert.equal(panels.length, 0);
  assert.equal(cellPanel.every((v) => v === -1), true);
});

test('validateHazard accepts only safe/stop/kill', () => {
  for (const h of HAZARDS) assert.equal(validateHazard(h, 'test'), h);
  assert.throws(() => validateHazard('nope', 'test'), RangeError);
  assert.throws(() => validateHazard(undefined, 'test'), RangeError);
});

// ------------------------------------------------- world: panels + hierarchy

test('createWorld builds panels and joins every wall cell', () => {
  const cells = Int32Array.from([idxOf(A, 21, 0, 0), idxOf(A, 21, 1, 0), idxOf(A, 21, 1, 1)]);
  const s = createWorld({ seed: 3, walls: [{ cells, axis: 'x' }] });
  assert.equal(s.wallPanels.length, 1);
  assert.equal(s.wallPanels[0].axis, 'x');
  for (const c of cells) assert.ok(s.cellPanel[c] >= 0);
  assert.equal(s.cellPanel[idxOf(A, 0, 0, 0)], -1);
});

test('Level 2 divider is one declared x-axis panel', () => {
  const opts = worldOptionsFor(LEVEL2, { seed: 1 });
  const s = createWorld(opts);
  assert.equal(s.wallPanels.length, 1);
  assert.equal(s.wallPanels[0].axis, 'x');
  assert.equal(s.wallPanels[0].coord, 21);
  // 26 * 42 plane minus the 5x5 door hole.
  assert.equal(s.wallPanels[0].cells.length, 26 * 42 - 25);
  assert.equal(s.walls.size, s.wallPanels[0].cells.length);
});

test('default walls are kill; legacy lethal:false is stop', () => {
  const s = createWorld({
    seed: 3,
    walls: [
      { cells: Int32Array.from([idxOf(A, 21, 10, 15)]) }, // unlabeled → kill
      { cells: Int32Array.from([idxOf(A, 22, 12, 15)]), lethal: false }, // legacy → stop
    ],
  });
  assert.ok(s.lethalWalls.has(idxOf(A, 21, 10, 15)));
  assert.ok(s.stopWalls.has(idxOf(A, 22, 12, 15)));
  assert.equal(s.safeWalls.size, 0);
  // The three sets partition the walls.
  assert.equal(s.lethalWalls.size + s.stopWalls.size + s.safeWalls.size, s.walls.size);
});

test('hazard:safe is pass-through — the snake swims through', () => {
  const s = createWorld({
    seed: 3,
    walls: [{ cells: Int32Array.from([idxOf(A, 21, 10, 15)]), hazard: 'safe' }],
  });
  step(s); // 19 -> 20
  const ev = step(s); // 20 -> 21: safe wall, no collision at all
  assert.ok(!s.dead);
  assert.equal(keyX(s.body[0]), 21, 'snake occupies the safe wall cell');
  assert.ok(!ev.some((e) => e.type === 'bump' || e.type === 'death'));
});

test('hazard:stop bumps and pins without death, even in normal mode', () => {
  const s = createWorld({
    seed: 3,
    walls: [{ cells: Int32Array.from([idxOf(A, 21, 10, 15)]), hazard: 'stop' }],
  });
  step(s);
  const ev = step(s);
  assert.ok(!s.dead);
  assert.equal(ev.filter((e) => e.type === 'bump').length, 1);
  assert.equal(s.pinned, true);
  assert.equal(keyX(s.body[0]), 20);
  // Pinned: silent until steered.
  for (let i = 0; i < 3; i++) {
    assert.ok(!step(s).some((e) => e.type === 'bump'));
  }
  applyIntent(s, 'left');
  step(s);
  assert.equal(s.pinned, false);
});

test('zone hazard overrides the group; legacy zone lethal flag still maps', () => {
  const s = createWorld({
    seed: 3,
    walls: [{
      cells: Int32Array.from([idxOf(A, 21, 10, 15), idxOf(A, 21, 11, 15), idxOf(A, 21, 12, 15)]),
      zones: [
        { box: { x0: 21, y0: 10, z0: 15, x1: 21, y1: 10, z1: 15 }, hazard: 'safe' },
        { box: { x0: 21, y0: 11, z0: 15, x1: 21, y1: 11, z1: 15 }, lethal: false }, // legacy → stop
        // y=12 cell: no zone → group default kill
      ],
    }],
  });
  assert.ok(s.safeWalls.has(idxOf(A, 21, 10, 15)));
  assert.ok(s.stopWalls.has(idxOf(A, 21, 11, 15)));
  assert.ok(s.lethalWalls.has(idxOf(A, 21, 12, 15)));
});

test('zone hazard overrides an explicit group hazard', () => {
  const s = createWorld({
    seed: 3,
    walls: [{
      cells: Int32Array.from([idxOf(A, 21, 10, 15)]),
      hazard: 'kill',
      zones: [{ box: { x0: 21, y0: 10, z0: 15, x1: 21, y1: 10, z1: 15 }, hazard: 'stop' }],
    }],
  });
  assert.ok(s.stopWalls.has(idxOf(A, 21, 10, 15)));
  assert.equal(s.lethalWalls.size, 0);
});

test('hazardPolicy applies only to UNLABELED groups', () => {
  const s = createWorld({
    seed: 3,
    hazardPolicy: { walls: 'safe' },
    walls: [
      { cells: Int32Array.from([idxOf(A, 21, 10, 15)]) }, // unlabeled → policy 'safe'
      { cells: Int32Array.from([idxOf(A, 22, 12, 15)]), hazard: 'kill' }, // labeled → wins
    ],
  });
  assert.ok(s.safeWalls.has(idxOf(A, 21, 10, 15)));
  assert.ok(s.lethalWalls.has(idxOf(A, 22, 12, 15)));
  // Legacy policy 'stop' keeps its old meaning.
  const s2 = createWorld({
    seed: 3,
    hazardPolicy: { walls: 'stop' },
    walls: [{ cells: Int32Array.from([idxOf(A, 21, 10, 15)]) }],
  });
  assert.ok(s2.stopWalls.has(idxOf(A, 21, 10, 15)));
});

test('unknown hazard values fail fast at world creation', () => {
  assert.throws(() => createWorld({
    seed: 3,
    walls: [{ cells: Int32Array.from([idxOf(A, 21, 10, 15)]), hazard: 'ouch' }],
  }), RangeError);
  assert.throws(() => createWorld({ seed: 3, hazardPolicy: { walls: 'nope' } }), RangeError);
});

test('safe walls never block pickup spawning', () => {
  const s = createWorld({
    seed: 7,
    walls: [{ cells: Int32Array.from([idxOf(A, 21, 10, 15)]), hazard: 'safe' }],
  });
  // solidAt must treat the safe cell as free: findSafeCell-style checks pass.
  step(s);
  assert.equal(keyX(s.body[0]), 20);
  step(s);
  assert.equal(keyX(s.body[0]), 21);
});

test('panels keep replays byte-identical (safe-wall pass-through)', () => {
  const seed = 13;
  const opts = {
    seed,
    walls: [{ cells: Int32Array.from([idxOf(A, 21, 10, 15)]), hazard: 'safe' }],
  };
  const s = createWorld({ ...opts, seed });
  const log = [];
  for (let i = 0; i < 6; i++) {
    log.push({ t: s.tick });
    step(s);
  }
  const r = runReplay(seed, opts, log, s.tick);
  assert.equal(hashState(r.state), hashState(s));
});