/**
 * Occlusion ghosting kernel tests (src/view/ghost.js).
 *
 * Covers: the behind-and-above wedge (travel-relative), contact protection,
 * hysteresis deadband, easing, wrap-mode torus distances, pruning,
 * determinism, and degenerate-frame safety.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeArena, idxOf } from '../src/sim/arena.js';
import {
  updateGhosts, GHOST_BEHIND, GHOST_ABOVE, GHOST_EXIT, GHOST_SOLID_EPS,
} from '../src/view/ghost.js';
const arena = makeArena(20, 10, 20);
// A neutral carried frame: heading +x, up +y.
const frameOf = (fwd = [1, 0, 0], up = [0, 1, 0]) => ({ fwd, up });
const step = (walls, map, head, frame, frames = 60, dt = 1 / 60) => {
  for (let i = 0; i < frames; i++) updateGhosts(walls, map, head, frame, dt, arena);
  return map;
};

test('behind-and-above cell ghosts; behind-but-below and above-but-ahead stay solid', () => {
  // Head (8.5, 5.5, 8.5), heading +x, up +y.
  //   (2,8,8): behind 6.5, above 3.0  → wedge → ghosts
  //   (2,2,8): behind 6.5, above -3.0 → behind but below → solid
  //   (14,8,8): behind -5.5 (ahead), above 3.0 → above but ahead → solid
  const walls = new Set([idxOf(arena, 2, 8, 8), idxOf(arena, 2, 2, 8), idxOf(arena, 14, 8, 8)]);
  const map = new Map();
  step(walls, map, { x: 8.5, y: 5.5, z: 8.5 }, frameOf());
  assert.ok(map.get(idxOf(arena, 2, 8, 8)).g > 0.9, 'behind-and-above cell ghosts');
  assert.equal(map.get(idxOf(arena, 2, 2, 8)).g, 0, 'behind-but-below cell stays solid');
  assert.equal(map.get(idxOf(arena, 14, 8, 8)).g, 0, 'above-but-ahead cell stays solid');
});

test('vertical motion is no different: descending ghosts the behind-and-above wedge', () => {
  // Heading -y (descending), carried up +x. A cell behind = +y side, above = +x side.
  //   (8,8,8): behind 3.0 (along +y), above 0.0 → not above → solid
  //   (12,8,8): behind 3.0, above 4.0 → wedge → ghosts
  //   (8,2,8): behind -3.0 (ahead along -y), above 0.0 → solid
  const walls = new Set([idxOf(arena, 8, 8, 8), idxOf(arena, 12, 8, 8), idxOf(arena, 8, 2, 8)]);
  const map = new Map();
  step(walls, map, { x: 8.5, y: 5.5, z: 8.5 }, frameOf([0, -1, 0], [1, 0, 0]));
  assert.ok(map.get(idxOf(arena, 12, 8, 8)).g > 0.9, 'behind-and-above ghosts while descending');
  assert.equal(map.get(idxOf(arena, 8, 8, 8)).g, 0, 'behind-but-level stays solid');
  assert.equal(map.get(idxOf(arena, 8, 2, 8)).g, 0, 'ahead cell stays solid');
});

test('door hole: per-cell ghosting keeps the opening and the wall shape', () => {
  // Level-2-style interior wall at x=21 with a 5×5 door hole (y 11..15,
  // z 19..23). The hole cells are absent from the wall set, so they are
  // never ghosted — the opening stays readable no matter what ghosts around
  // it. Ghosting is per-cell, NOT per-wall: only the behind-and-above cubes
  // dissolve while the rest of the wall (and the hole) stay put.
  const a2 = makeArena(42, 26, 42);
  const walls = new Set();
  for (let y = 0; y < 26; y++) {
    for (let z = 0; z < 42; z++) {
      if (y >= 11 && y <= 15 && z >= 19 && z <= 23) continue; // door hole
      walls.add(idxOf(a2, 21, y, z));
    }
  }
  assert.ok(!walls.has(idxOf(a2, 21, 13, 21)), 'door hole cell is not a wall');

  const map = new Map();
  // Head in room A at (18.5, 12.5, 21.5), heading +x (toward the gate), up +y.
  // The wall plane x=21 is AHEAD, so nothing on it is behind the head → no
  // cell ghosts, and the hole + wall shape are fully intact.
  const head = { x: 18.5, y: 12.5, z: 21.5 };
  const frame = { fwd: [1, 0, 0], up: [0, 1, 0] };
  for (let i = 0; i < 120; i++) updateGhosts(walls, map, head, frame, 1 / 60, a2);

  assert.ok(!map.has(idxOf(a2, 21, 13, 21)), 'door hole stays an opening');
  // Every wall cell on the ahead plane stays solid (g === 0 / not ghosted).
  for (const idx of walls) {
    const e = map.get(idx);
    assert.ok(!e || e.g === 0, `ahead wall cell ${idx} stays solid`);
  }
});

test('contact cells never ghost even when in the wedge', () => {
  // Cell (5,5,4) is a direct neighbour of the head cell (5,5,5) AND clearly
  // behind-and-above (behind 1.5, above 1.0) — contact protection must win.
  const walls = new Set([idxOf(arena, 5, 5, 4)]);
  const map = new Map();
  // Heading -z (toward the cell), up +y: behind = +z side, above = +y side.
  step(walls, map, { x: 5.5, y: 5.5, z: 5.5 }, frameOf([0, 0, -1], [0, 1, 0]));
  const e = map.get(idxOf(arena, 5, 5, 4));
  assert.equal(e.ghosted, false);
  assert.equal(e.g, 0);
});

test('hysteresis deadband holds the previous state', () => {
  // Cell (5,5,0), head (5.8, 5.2, 5.5), heading +x, up +y.
  //   behind = 0.3, above = 0.3 — both inside the deadband (EXIT, THRESH).
  //   The previous ghosted state is held either way (no enter, no exit).
  const walls = new Set([idxOf(arena, 5, 5, 0)]);
  const head = { x: 5.8, y: 5.2, z: 5.5 };
  const frame = { fwd: [1, 0, 0], up: [0, 1, 0] };
  const solidMap = new Map();
  updateGhosts(walls, solidMap, head, frame, 1 / 60, arena);
  assert.equal(solidMap.get(idxOf(arena, 5, 5, 0)).ghosted, false,
    'solid cell stays solid inside the deadband');
  const ghostMap = new Map([[idxOf(arena, 5, 5, 0), { g: 1, ghosted: true }]]);
  updateGhosts(walls, ghostMap, head, frame, 1 / 60, arena);
  assert.equal(ghostMap.get(idxOf(arena, 5, 5, 0)).ghosted, true,
    'ghosted cell stays ghosted inside the deadband');
});

test('ghost amount eases toward the target and snaps', () => {
  const walls = new Set([idxOf(arena, 5, 5, 0)]);
  // Head (5.5, 2.5, 4.5), heading +z, up +y. Cell (5,5,0) centre (5.5,5.5,0.5):
  //   behind = 4.0 (cell z=0.5 is on the −fwd side, heading +z), above = 3.0.
  const head = { x: 5.5, y: 2.5, z: 4.5 };
  const frame = { fwd: [0, 0, 1], up: [0, 1, 0] };
  const map = new Map();
  // A few frames: g must be strictly between 0 and 1 (not instant).
  for (let i = 0; i < 5; i++) updateGhosts(walls, map, head, frame, 1 / 60, arena);
  const g5 = map.get(idxOf(arena, 5, 5, 0)).g;
  assert.ok(g5 > 0 && g5 < 1, `mid-easing value expected, got ${g5}`);
  // Long run: snaps to exactly 1.
  step(walls, map, head, frame, 240);
  assert.equal(map.get(idxOf(arena, 5, 5, 0)).g, 1);
  // Move the head so the cell is no longer behind-and-above → eases back to 0.
  // Head (5.5, 2.5, -1.5): cell z=0.5 is now AHEAD (behind = -2.0).
  const head2 = { x: 5.5, y: 2.5, z: -1.5 };
  step(walls, map, head2, frame, 240);
  assert.equal(map.get(idxOf(arena, 5, 5, 0)).g, 0);
});

test('wrap mode: torus-aware distances across the seam', () => {
  const walls = new Set([idxOf(arena, 3, 5, 5)]);
  const map = new Map();
  // Head unwrapped at x=21.5 (wrapped: 1.5, just past the x seam), heading -x,
  // up +y. Cell (3,5,5) centre 3.5: behind = +x side across the seam.
  //   rx = wrapDelta(3.5, 21.5, 20) = -18 → +2. behind = -(-2·1) = 2.0 (fwd=-x).
  //   above = 0 (same y). Hmm, above 0 is not > 0.5 — lift the head below.
  // Head (21.5, 2.5, 5.5): above = 3.0. behind 2.0 → wedge → ghosts.
  step(walls, map, { x: 21.5, y: 2.5, z: 5.5 }, { fwd: [-1, 0, 0], up: [0, 1, 0] });
  assert.ok(map.get(idxOf(arena, 3, 5, 5)).g > 0.9);
});

test('cells removed from the wall set are pruned from the map', () => {
  const walls = new Set([idxOf(arena, 5, 5, 0), idxOf(arena, 6, 5, 0)]);
  const map = new Map();
  const head = { x: 5.5, y: 2.5, z: 5.5 };
  const frame = { fwd: [0, 0, -1], up: [0, 1, 0] };
  step(walls, map, head, frame, 2);
  assert.equal(map.size, 2);
  walls.delete(idxOf(arena, 6, 5, 0));
  updateGhosts(walls, map, head, frame, 1 / 60, arena);
  assert.ok(!map.has(idxOf(arena, 6, 5, 0)), 'stale wall entry pruned');
  assert.equal(map.size, 1);
});

test('deterministic: same inputs → identical map', () => {
  const walls = new Set([idxOf(arena, 5, 5, 0), idxOf(arena, 4, 6, 5)]);
  const head = { x: 5.5, y: 2.5, z: 5.5 };
  const frame = { fwd: [0, 0, -1], up: [0, 1, 0] };
  const a = new Map();
  const b = new Map();
  step(walls, a, head, frame, 30);
  step(walls, b, head, frame, 30);
  assert.equal(a.size, b.size);
  for (const [idx, e] of a) {
    assert.equal(e.g, b.get(idx).g);
    assert.equal(e.ghosted, b.get(idx).ghosted);
  }
});

test('degenerate frame (zero-length axis) holds state', () => {
  const walls = new Set([idxOf(arena, 5, 5, 0)]);
  const map = new Map([[idxOf(arena, 5, 5, 0), { g: 0.5, ghosted: true }]]);
  const before = map.get(idxOf(arena, 5, 5, 0)).g;
  updateGhosts(walls, map, { x: 5.5, y: 5.5, z: 2.5 }, { fwd: [0, 0, 0], up: [0, 1, 0] }, 1 / 60, arena);
  assert.equal(map.get(idxOf(arena, 5, 5, 0)).g, before, 'no update on degenerate frame');
});

test('thresholds are sane (EXIT < BEHIND/ABOVE, eps small)', () => {
  assert.ok(GHOST_EXIT < GHOST_BEHIND);
  assert.ok(GHOST_EXIT < GHOST_ABOVE);
  assert.ok(GHOST_SOLID_EPS > 0 && GHOST_SOLID_EPS < 0.5);
});

// ------------------------------------------------------- panel-aware rule

// Head (8.5, 5.5, 8.5), heading +x (travel axis x), up +y (up axis y).
// A side-axis panel is a z-axis panel; eligible panels are x- and y-axis.
const panelInfoOf = (panels, cellPanel) => ({ panels, cellPanel, state: new Map() });
const stepPanels = (walls, map, head, frame, info, frames = 60) => {
  for (let i = 0; i < frames; i++) updateGhosts(walls, map, head, frame, 1 / 60, arena, info);
  return map;
};

test('side-axis panels NEVER ghost, even inside the wedge', () => {
  // z-axis panel behind-and-above the head: per-cell rule would ghost it,
  // the panel rule locks it solid forever.
  const cells = [];
  for (let x = 0; x <= 5; x++) for (let y = 6; y <= 9; y++) cells.push(idxOf(arena, x, y, 2));
  const walls = new Set(cells);
  const cellPanel = new Int32Array(arena.count).fill(-1);
  for (const c of cells) cellPanel[c] = 0;
  const info = panelInfoOf([{ axis: 'z', cells }], cellPanel);
  const map = stepPanels(walls, new Map(), { x: 8.5, y: 5.5, z: 8.5 }, frameOf(), info);
  for (const c of cells) {
    assert.equal(map.get(c).g, 0, 'side-axis panel cell stays solid');
  }
});

test('travel-axis panel dissolves as a uniform sheet', () => {
  // x-axis panel fully inside the wedge → whole sheet ghosts, all cells in
  // lockstep (identical g — no ragged per-cube cutout).
  const cells = [];
  for (let y = 6; y <= 9; y++) for (let z = 7; z <= 9; z++) cells.push(idxOf(arena, 2, y, z));
  const walls = new Set(cells);
  const cellPanel = new Int32Array(arena.count).fill(-1);
  for (const c of cells) cellPanel[c] = 0;
  const info = panelInfoOf([{ axis: 'x', cells }], cellPanel);
  const map = stepPanels(walls, new Map(), { x: 8.5, y: 5.5, z: 8.5 }, frameOf(), info);
  const gs = new Set();
  for (const c of cells) {
    assert.ok(map.get(c).g > 0.9, 'panel cell ghosts');
    gs.add(map.get(c).g);
  }
  assert.equal(gs.size, 1, 'whole panel eases in lockstep (uniform alpha)');
});

test('full-height panel ghosts whole once ANY cell enters the wedge', () => {
  // Level-2-style full-height divider: only the top cells are individually
  // in the wedge, but the panel commits as a sheet — below-head cells go too.
  const cells = [];
  for (let y = 0; y < 10; y++) for (let z = 7; z <= 9; z++) cells.push(idxOf(arena, 2, y, z));
  const walls = new Set(cells);
  const cellPanel = new Int32Array(arena.count).fill(-1);
  for (const c of cells) cellPanel[c] = 0;
  const info = panelInfoOf([{ axis: 'x', cells }], cellPanel);
  const map = stepPanels(walls, new Map(), { x: 8.5, y: 5.5, z: 8.5 }, frameOf(), info);
  assert.ok(map.get(idxOf(arena, 2, 0, 8)).g > 0.9, 'below-head cell ghosts with the sheet');
  assert.ok(map.get(idxOf(arena, 2, 9, 8)).g > 0.9, 'above-head cell ghosts');
});

test('panel hysteresis: ghosted sheet releases once fully ahead', () => {
  const cells = [];
  for (let y = 6; y <= 9; y++) for (let z = 7; z <= 9; z++) cells.push(idxOf(arena, 2, y, z));
  const walls = new Set(cells);
  const cellPanel = new Int32Array(arena.count).fill(-1);
  for (const c of cells) cellPanel[c] = 0;
  const info = panelInfoOf([{ axis: 'x', cells }], cellPanel);
  const map = new Map();
  stepPanels(walls, map, { x: 8.5, y: 5.5, z: 8.5 }, frameOf(), info);
  assert.ok(map.get(idxOf(arena, 2, 8, 8)).g > 0.9, 'ghosts while behind');
  // Head drives PAST the panel (panel now ahead) → sheet releases.
  stepPanels(walls, map, { x: 15.5, y: 5.5, z: 8.5 }, frameOf(), info);
  assert.equal(map.get(idxOf(arena, 2, 8, 8)).g, 0, 'releases once ahead');
});

test('contact protection still applies inside a ghosted panel', () => {
  // Panel x=7, cells (7,6,8) [contact: within 1 of head] and (7,7,9) [free].
  const cContact = idxOf(arena, 7, 6, 8);
  const cFree = idxOf(arena, 7, 7, 9);
  const walls = new Set([cContact, cFree]);
  const cellPanel = new Int32Array(arena.count).fill(-1);
  cellPanel[cContact] = 0;
  cellPanel[cFree] = 0;
  const info = panelInfoOf([{ axis: 'x', cells: [cContact, cFree] }], cellPanel);
  const map = stepPanels(walls, new Map(), { x: 8.5, y: 5.5, z: 8.5 }, frameOf(), info);
  assert.equal(map.get(cContact).g, 0, 'contact cell stays solid');
  assert.ok(map.get(cFree).g > 0.9, 'non-contact panel cell ghosts');
});

test('cells without a panel fall back to the per-cell wedge', () => {
  // cellPanel all -1 → per-cell rule: behind-and-above cell ghosts.
  const c = idxOf(arena, 2, 8, 8);
  const walls = new Set([c]);
  const cellPanel = new Int32Array(arena.count).fill(-1);
  const info = panelInfoOf([], cellPanel);
  const map = stepPanels(walls, new Map(), { x: 8.5, y: 5.5, z: 8.5 }, frameOf(), info);
  assert.ok(map.get(c).g > 0.9, 'panel-less cell still ghosts via fallback');
});