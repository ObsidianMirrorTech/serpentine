/**
 * Level descriptors: declarative content for every level — arena, zones,
 * doors, walls, explicit key/item/shard/crystal placements, spawn cell, the
 * goal descriptor evaluated by the sim, and the branching outcome map the
 * shell applies on completion (via tag -> {nextLevel, reward}).
 *
 * Levels are grouped into REALMS (themed chapters). `REALMS` is the display
 * order for the level select; `LEVELS` stays a flat progression list. The
 * tutorial realm teaches one mechanic per level; the validation realm is a
 * deliberately empty world used to exercise navigation and the realm system.
 *
 * Every level carries its own GEOMETRY: arenas differ in size, and walls are
 * built from purpose-specific helpers (open box, ring, curtain, pillar
 * slalom, vault, cross-partitions) so no two levels look alike.
 *
 * The sim stays pure: descriptors are frozen data, and createWorld consumes
 * them through worldOptionsFor(). Nothing here touches DOM/WebGL/storage.
 * @module sim/levels
 */

import { makeArena, LEVEL1 as LEVEL1_ARENA, idxOf } from './arena.js';
import { makeZone } from './zones.js';
import { cellKey } from './constants.js';

const LEVEL2_ARENA = makeArena(42, 26, 42);

/** Small open tutorial arena (20 x 14 x 20) — room to learn, no clutter. */
const TUT_ARENA = makeArena(20, 14, 20);

/** T3 arena: taller + wider (22 x 16 x 20) — a distinct silhouette. */
const TUT3_ARENA = makeArena(22, 16, 20);

/** T4 arena: the curtain chamber (26 x 14 x 20) — the inset-4 room plus the
 *  antechamber behind the curtain both fit with breathing room. */
const TUT4_ARENA = makeArena(26, 14, 20);

/** T5 arena: the wide fast chamber (24 x 14 x 22). */
const TUT5_ARENA = makeArena(24, 14, 22);

/** T6 arena: the small vault box (18 x 12 x 18). */
const TUT6_ARENA = makeArena(18, 12, 18);

/**
 * Hard-coded vertical clearance for planar (2D) levels: the arena must extend
 * at least this far above the snake's plane so the fixed follow camera
 * (gl/camera.js height=5.2) stays INSIDE the box and the shell proximity grid
 * (SHELL_PROX=3) stays dormant overhead. Derivation: ceil(5.2) + 3. Sim can't
 * import gl/ (golden rule 1), so the number lives here and is ENFORCED against
 * the real PathCamera in test/levels.test.js.
 */
export const PLANAR_ARENA_CLEARANCE = 9;

/** T7 arena: the planar proof-of-concept (56 x 10 x 56) — a big flat plane with
 *  hard-coded camera clearance above the snake's y=1 plane (open-topped; see
 *  PLANAR_ARENA_CLEARANCE). Flat levels sit ON their floor: the floor panel is
 *  the arena bottom boundary (y=0) and the snake plane is one cell above it —
 *  never an empty air row under the snake. */
const TUT7_ARENA = makeArena(56, 1 + PLANAR_ARENA_CLEARANCE, 56);

/** Validation arena: a big blank world to prove navigation + realm plumbing. */
const VOID_ARENA = makeArena(26, 16, 26);

/** Fruit zone for the inset-4 tutorial room (TUT1/TUT2): interior cells only,
 *  so every fruit spawn is reachable from inside the room (the room walls at
 *  x=4/15, z=4/15 sit 4 cells clear of the shell, keeping the proximity
 *  wire-grid dormant while the player is inside). */
const TUT_ROOM_ZONE = Object.freeze([
  makeZone({
    name: 'arena',
    kind: 'fruit',
    x0: 5, y0: 0, z0: 5,
    x1: TUT_ARENA.x - 6, y1: TUT_ARENA.y - 1, z1: TUT_ARENA.z - 6,
    inset: 1,
    concurrent: 3,
    stock: Infinity,
  }),
]);

/** Fruit zone for TUT4: the spawn side of the curtain only, clipped to the
 *  inset-4 room interior (x 5..15; the curtain stands at x=16) — fruit behind
 *  the curtain would be unreachable without a ring, and fruit outside the room
 *  would be sealed behind the walls. */
const TUT4_ZONES = Object.freeze([
  makeZone({
    name: 'arena',
    kind: 'fruit',
    x0: 5, y0: 1, z0: 5,
    x1: 15, y1: 12, z1: 14,
    inset: 1,
    concurrent: 3,
    stock: Infinity,
  }),
]);

/** Fruit zone covering a whole arena (tutorial levels are fruit-only). */
function fruitZone(a, over = {}) {
  return makeZone({
    name: 'arena',
    kind: 'fruit',
    x0: 0, y0: 0, z0: 0,
    x1: a.x - 1, y1: a.y - 1, z1: a.z - 1,
    inset: 1,
    concurrent: 3,
    stock: Infinity,
    ...over,
  });
}

/** Full-height wall cells on the z-plane at coordinate `z`, x from x0..x1. */
function zWallCells(a, z, x0, x1) {
  const cells = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = 0; y < a.y; y++) cells.push(idxOf(a, x, y, z));
  }
  return Int32Array.from(cells);
}

/**
 * Level 2 architecture: a full interior wall at x=21 (the plane midpoint)
 * with a 5x5 door hole centred in the plane (y 11..15, z 19..23) — the
 * proportional doubling of the original 21x13x21 layout (wall at x=10,
 * 3x3 hole at y 5..7, z 9..11). Everything else on the plane is permanent
 * wall.
 */
function buildLevel2Architecture() {
  const a = LEVEL2_ARENA;
  const doorCells = [];
  const wallCells = [];
  for (let z = 0; z < a.z; z++) {
    for (let y = 0; y < a.y; y++) {
      const isDoor = y >= 11 && y <= 15 && z >= 19 && z <= 23;
      const idx = idxOf(a, 21, y, z);
      if (isDoor) doorCells.push(idx);
      else wallCells.push(idx);
    }
  }
  return {
    walls: [{ cells: Int32Array.from(wallCells), axis: 'x' }],
    doors: [{ id: 'gate', cells: Int32Array.from(doorCells) }],
  };
}

const LEVEL2_ARCH = buildLevel2Architecture();

// ---------------------------------------------------------------------------
// Tutorial realm — one mechanic per level, escalating only in what's new.
// ---------------------------------------------------------------------------

/**
 * T2 — the looped snake. A longer starting body laid in a closed rectangular
 * loop AROUND the fruit: the player must think about how to reach it without
 * tangling. Stop walls ring the play area so bumps are recoverable (containment
 * lesson). The head sits at the loop's top-right corner facing +x (the sim's
 * default heading) into open space, so the first move is never into the body.
 * The path is traced as ONE connected chain (head first), head at (x1,z0).
 */
function buildTutLoopBody() {
  // Rectangle corners (x,z) at y=7. Interior centre holds the fruit. 18 cells —
  // slightly shorter than the original 22-cell loop, still longer than the
  // normal START_LENGTH (5).
  const x0 = 7, x1 = 12, z0 = 6, z1 = 10, y = 7;
  const cells = [];
  // Top edge, head-first right->left: (x1,z0) .. (x0,z0)
  for (let x = x1; x >= x0; x--) cells.push([x, z0]);
  // Left edge down: (x0, z0+1) .. (x0, z1)
  for (let z = z0 + 1; z <= z1; z++) cells.push([x0, z]);
  // Bottom edge left->right: (x0+1, z1) .. (x1, z1)
  for (let x = x0 + 1; x <= x1; x++) cells.push([x, z1]);
  // Right edge up: (x1, z1-1) .. (x1, z0+1)
  for (let z = z1 - 1; z >= z0 + 1; z--) cells.push([x1, z]);
  return cells.map(([x, z]) => cellKey(x, y, z));
}

/** T3 — lethal crystals packed into the partition opening (x=11 plane, hole
 *  y 7..9 x z 9..11): they fill z 9..10 and leave the z=11 column as the only
 *  visible gap — the lesson is "read the hazard, thread the gap". */
const TUT3_CRYSTALS = Object.freeze([
  { x: 11, y: 7, z: 9 }, { x: 11, y: 8, z: 9 }, { x: 11, y: 9, z: 9 },
  { x: 11, y: 7, z: 10 }, { x: 11, y: 8, z: 10 }, { x: 11, y: 9, z: 10 },
]);

/** T4 — a FULL crystal curtain at one x coordinate. It divides the room, so
 *  the ring phase is the only way through: outside a ring the curtain is
 *  lethal, inside it the cells are feed. With `roomD` > 0 the curtain covers
 *  only the interior cross-section of an inset-`roomD` buildTutRoom box
 *  (y 1..a.y-2, z roomD+1..a.z-2-roomD) — the room's floor/ceiling and
 *  front/back panels own the outer cells, so no crystal is buried in a wall. */
function buildTutCurtain(a, x, roomD = 0) {
  const y0 = roomD > 0 ? 1 : 0;
  const y1 = roomD > 0 ? a.y - 2 : a.y - 1;
  const z0 = roomD > 0 ? roomD + 1 : 0;
  const z1 = roomD > 0 ? a.z - 2 - roomD : a.z - 1;
  const cells = [];
  for (let z = z0; z <= z1; z++)
    for (let y = y0; y <= y1; y++)
      cells.push({ x, y, z });
  return cells;
}

/** KILL pillars at (x,z) spots: lethal obstacles that motivate a careful
 *  weave (one touch ends the run). One planar group per pillar (shared x).
 *  Trimmed to the room interior cross-section (y 1..a.y-2) so the
 *  buildTutRoom floor/ceiling panels own the boundary planes — every cell
 *  keeps exactly one owner. Arena is a REQUIRED arg — no default: a forgotten
 *  arg would silently build pillars at the wrong arena dims. */
function buildTutPillarWalls(positions, a) {
  return positions.map(([px, pz]) => {
    const cells = [];
    for (let y = 1; y < a.y - 1; y++) cells.push(idxOf(a, px, y, pz));
    return { cells: Int32Array.from(cells), axis: 'x', hazard: 'kill' };
  });
}

/**
 * Build a room partition: an x-plane wall at coordinate `x` with a doorway
 * hole centred vertically and horizontally. The hole spans `holeY` cells
 * vertically (centred) and `holeZ` cells deep (centred). All other cells on
 * the plane are permanent wall. Returns a single planar wall group.
 *
 * With `roomD` > 0 the plane covers only the interior cross-section of an
 * inset-`roomD` buildTutRoom box (y 1..a.y-2, z roomD+1..a.z-2-roomD): the
 * room's floor/ceiling and front/back panels own the outer cells, so every
 * cell keeps exactly one owner. The doorway stays centred and untouched.
 *
 * This creates two connected rooms (x < partition and x > partition) linked
 * by the doorway. Walls are inset ≥4 from arena edges to respect shell
 * proximity (SHELL_PROX=3), so the boundary grid never overlaps the wall.
 */
function buildRoomPartition(a, x, holeY = 5, holeZ = 5, roomD = 0) {
  const cells = [];
  const yMid = (a.y / 2) | 0;
  const zMid = (a.z / 2) | 0;
  const y0 = yMid - ((holeY / 2) | 0);
  const z0 = zMid - ((holeZ / 2) | 0);
  const yLo = roomD > 0 ? 1 : 0;
  const yHi = roomD > 0 ? a.y - 2 : a.y - 1;
  const zLo = roomD > 0 ? roomD + 1 : 0;
  const zHi = roomD > 0 ? a.z - 2 - roomD : a.z - 1;
  for (let z = zLo; z <= zHi; z++) {
    for (let y = yLo; y <= yHi; y++) {
      const inHole = y >= y0 && y < y0 + holeY && z >= z0 && z < z0 + holeZ;
      if (!inHole) cells.push(idxOf(a, x, y, z));
    }
  }
  return { cells: Int32Array.from(cells), axis: 'x', hazard: 'stop' };
}

/** Z-plane room partition: a full z-plane wall at coordinate `z` with a
 *  centred doorway (holeY tall, holeX wide). One declared z-axis panel. */
function buildRoomPartitionZ(a, z, holeY = 5, holeX = 5) {
  const cells = [];
  const yMid = (a.y / 2) | 0;
  const xMid = (a.x / 2) | 0;
  const y0 = yMid - ((holeY / 2) | 0);
  const x0 = xMid - ((holeX / 2) | 0);
  for (let x = 0; x < a.x; x++) {
    for (let y = 0; y < a.y; y++) {
      const inHole = y >= y0 && y < y0 + holeY && x >= x0 && x < x0 + holeX;
      if (!inHole) cells.push(idxOf(a, x, y, z));
    }
  }
  return { cells: Int32Array.from(cells), axis: 'z', hazard: 'stop' };
}

/** Flatland slalom: three 1-cell-tall STOP walls (bump+pin, never kill) at the
 *  snake's y=1 plane, staggered west→east with alternating north/south openings:
 *  A x=20 (z 3..38, gap north), B x=28 (z 17..52, gap south), C x=36 (z 3..38,
 *  gap north). Corridors 7 wide, openings 14 wide — a simple readable weave,
 *  never a tail trap. */
function buildFlatlandMaze(a) {
  const spans = [
    { x: 20, z0: 3, z1: 38 },
    { x: 28, z0: 17, z1: 52 },
    { x: 36, z0: 3, z1: 38 },
  ];
  return spans.map(({ x, z0, z1 }) => {
    const cells = [];
    for (let z = z0; z <= z1; z++) cells.push(idxOf(a, x, 1, z));
    return { cells: Int32Array.from(cells), axis: 'x', hazard: 'stop' };
  });
}

// ---------------------------------------------------------------------------
// Level descriptors
// ---------------------------------------------------------------------------

/** LEVEL1's whole-arena spawn box; per-zone inset/concurrent/stock/weight below. */
const LEVEL1_BOX = Object.freeze({
  x0: 0, y0: 0, z0: 0,
  x1: LEVEL1_ARENA.x - 1, y1: LEVEL1_ARENA.y - 1, z1: LEVEL1_ARENA.z - 1,
});

/**
 * Level 1 — the classic crystal arena (doubled to 30x20x30), now with a goal
 * (eat 12 fruit), a tutorial SHIELD consumable, and a room partition.
 *
 * Classic mixed arena: a fruit-dominant base zone plus a small, explicitly
 * declared set of power-ups (bounded stock, one-on-map each). This is the
 * per-level rule engine — there is no global lottery. Fruit weight 6 vs 1 per
 * power-up keeps fruit the staple (~60% of spawns). Tune freely: remove a zone
 * to drop that power-up, or adjust weight/stock/concurrent to re-balance.
 *
 * Room partition at x=15 splits the arena into two connected chambers, each
 * with its own fruit population. The doorway lets the snake travel between
 * rooms to hunt fruit across the full arena.
 */
export const LEVEL1 = Object.freeze({
  id: 'level1',
  name: 'Crystal Arena',
  realm: 'crystal',
  arena: LEVEL1_ARENA,
  zones: Object.freeze([
    makeZone({ ...LEVEL1_BOX, name: 'arena', kind: 'fruit', inset: 1, concurrent: 3, stock: Infinity, weight: 6 }),
    makeZone({ ...LEVEL1_BOX, name: 'ring', kind: 'ring', inset: 1, concurrent: 1, stock: 4, weight: 1 }),
    makeZone({ ...LEVEL1_BOX, name: 'chill', kind: 'chill', inset: 1, concurrent: 1, stock: 4, weight: 1 }),
    makeZone({ ...LEVEL1_BOX, name: 'golden', kind: 'golden', inset: 1, concurrent: 1, stock: 3, weight: 1 }),
    makeZone({ ...LEVEL1_BOX, name: 'prism', kind: 'prism', inset: 1, concurrent: 1, stock: 3, weight: 1 }),
  ]),
  doors: [],
  walls: Object.freeze([buildRoomPartition(LEVEL1_ARENA, 15)]),
  keys: [],
  items: [{ itemId: 'shield', x: 6, y: 10, z: 24 }],
  shards: [],
  goal: Object.freeze({ type: 'eat', zone: 'arena', count: 12, via: 'clear' }),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: 'level2', reward: Object.freeze({ credits: 100 }) }),
  }),
});

/**
 * Level 2 — two rooms split by a full wall with a 5x5 amber door (arena
 * doubled to 42x26x42). The gate key sits in room A; the Exit Shard beacon
 * burns deep in room B — recovering it completes the level.
 */
export const LEVEL2 = Object.freeze({
  id: 'level2',
  name: 'The Gate',
  realm: 'crystal',
  arena: LEVEL2_ARENA,
  zones: Object.freeze([
    makeZone({ name: 'roomA', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: 20, y1: 25, z1: 41, inset: 1, concurrent: 3, stock: 12 }),
    makeZone({ name: 'roomB', kind: 'fruit', x0: 22, y0: 0, z0: 0, x1: 41, y1: 25, z1: 41, inset: 1, concurrent: 3, stock: 12 }),
  ]),
  doors: LEVEL2_ARCH.doors,
  walls: LEVEL2_ARCH.walls,
  keys: [{ keyId: 'gate', x: 10, y: 12, z: 28 }],
  items: [],
  shards: [{ x: 36, y: 12, z: 20 }],
  spawn: Object.freeze({ x: 8, y: 12, z: 20 }),
  goal: Object.freeze({ type: 'collect', kind: 'shard', via: 'collect' }),
  outcomes: Object.freeze({
    collect: Object.freeze({ nextLevel: null, reward: Object.freeze({ credits: 250 }) }),
  }),
});

/**
 * T1 — First Light: eat 5 fruit inside a proper stop-wall room. Walls are
 * bump-only (never death) so the lesson stays pure movement + eating, and the
 * room is inset 4 from the shell so the proximity wire-grid (SHELL_PROX=3)
 * never renders across the view. The fruit zone is the room interior — every
 * spawn is reachable.
 */
export const TUT1 = Object.freeze({
  id: 'tut1',
  name: 'First Light',
  realm: 'tutorial',
  arena: TUT_ARENA,
  zones: TUT_ROOM_ZONE,
  doors: [],
  walls: Object.freeze(buildTutRoom(TUT_ARENA, 4)),
  keys: [],
  items: [],
  shards: [],
  crystals: [],
  // Explicit spawn: the default centre puts the head one step from the far
  // wall; (10,7,10) leaves a 4-cell runway and keeps the 5-cell body inside.
  spawn: Object.freeze({ x: 10, y: 7, z: 10 }),
  goal: Object.freeze({ type: 'eat', zone: 'arena', count: 5, via: 'clear' }),
  // Display-only FRUIT LEFT mirror (src/ui/bars.js) — counts down as the eat
  // goal is met. Pure mirror; nothing here triggers anything (v1).
  bars: Object.freeze([Object.freeze({
    id: 'fruit',
    label: 'FRUIT LEFT',
    source: (s) => {
      const need = s.goal?.count ?? 0;
      const eaten = s.goalEaten?.[s.goal?.zone] ?? 0;
      return Math.max(0, need - eaten);
    },
    max: (s) => s.goal?.count ?? 0,
    showNumber: true,
  })]),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: 'tut2', reward: Object.freeze({ credits: 20 }) }),
  }),
});

/** T2 — The Long Snake: the SAME full room as TUT1 (no doors, no tube) with a
 *  longer looped starting body — the lesson is managing a long snake inside a
 *  known space. The fruit zone is the room interior, so every spawn is
 *  reachable from inside. */
export const TUT2 = Object.freeze({
  id: 'tut2',
  name: 'The Long Snake',
  realm: 'tutorial',
  arena: TUT_ARENA,
  zones: TUT_ROOM_ZONE,
  doors: [],
  walls: Object.freeze(buildTutRoom(TUT_ARENA, 4)),
  keys: [],
  items: [],
  shards: [],
  crystals: [],
  body: buildTutLoopBody(),
  goal: Object.freeze({ type: 'eat', zone: 'arena', count: 5, via: 'clear' }),
  // Display-only FRUIT LEFT mirror (src/ui/bars.js) — counts down as the eat
  // goal is met. Pure mirror; nothing here triggers anything (v1).
  bars: Object.freeze([Object.freeze({
    id: 'fruit',
    label: 'FRUIT LEFT',
    source: (s) => {
      const need = s.goal?.count ?? 0;
      const eaten = s.goalEaten?.[s.goal?.zone] ?? 0;
      return Math.max(0, need - eaten);
    },
    max: (s) => s.goal?.count ?? 0,
    showNumber: true,
  })]),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: 'tut3', reward: Object.freeze({ credits: 25 }) }),
  }),
});

/**
 * T3 — Dangerous Crystals: two rooms split by a full partition (x=11) whose
 * single opening is packed with lethal crystals — only the z=11 column stays
 * open. Fruit lives in BOTH rooms (3 concurrent each) and the goal demands 3
 * from each, so the player must read the hazard, thread the gap, and keep
 * eating on the far side. Bigger arena (22 x 16 x 20).
 */
export const TUT3 = Object.freeze({
  id: 'tut3',
  name: 'Dangerous Crystals',
  realm: 'tutorial',
  arena: TUT3_ARENA,
  zones: Object.freeze([
    // Both rooms clipped to the inset-4 enclosure interior (walls x=4/x=17,
    // z=4/z=15, floor y=0, ceiling y=15); inset 1 keeps spawns off the panels.
    makeZone({ name: 'roomA', kind: 'fruit', x0: 5, y0: 1, z0: 5, x1: 10, y1: 14, z1: 14, inset: 1, concurrent: 3, stock: Infinity }),
    makeZone({ name: 'roomB', kind: 'fruit', x0: 12, y0: 1, z0: 5, x1: 16, y1: 14, z1: 14, inset: 1, concurrent: 3, stock: Infinity }),
  ]),
  doors: [],
  // Fully enclosed inset-4 room + the trimmed partition (interior cross-
  // section only — no cell owned twice). The 3x3 doorway (y 7..9, z 9..11) is
  // mostly filled by crystals; only the z=11 column stays open.
  walls: Object.freeze([...buildTutRoom(TUT3_ARENA, 4), buildRoomPartition(TUT3_ARENA, 11, 3, 3, 4)]),
  keys: [],
  items: [],
  shards: [],
  crystals: TUT3_CRYSTALS,
  // Explicit spawn: head at (9,8,10) in room A. The body trails along +z
  // (z=10..14) and dir 3 (-z) faces the snake AWAY from the crystal column:
  // a 5-cell runway (z=9..5) to the z=4 room wall (a survivable bump) instead
  // of a one-cell runway to a lethal crystal at (11,8,10).
  body: Object.freeze([cellKey(9, 8, 10), cellKey(9, 8, 11), cellKey(9, 8, 12), cellKey(9, 8, 13), cellKey(9, 8, 14)]),
  dir: 3,
  spawn: Object.freeze({ x: 9, y: 8, z: 10 }),
  goal: Object.freeze({
    allOf: [
      { type: 'eat', zone: 'roomA', count: 3 },
      { type: 'eat', zone: 'roomB', count: 3 },
    ],
    via: 'clear',
  }),
  // Dual display-only FRUIT LEFT mirrors (src/ui/bars.js) — one per room, so
  // the player can see both halves of the allOf goal at a glance. Pure
  // mirrors: read-only sources over goalEaten; nothing here triggers anything.
  bars: Object.freeze([
    Object.freeze({
      id: 'fruitA',
      label: 'FRUIT LEFT · A',
      source: (s) => Math.max(0, 3 - (s.goalEaten?.roomA ?? 0)),
      max: 3,
      showNumber: true,
    }),
    Object.freeze({
      id: 'fruitB',
      label: 'FRUIT LEFT · B',
      source: (s) => Math.max(0, 3 - (s.goalEaten?.roomB ?? 0)),
      max: 3,
      showNumber: true,
    }),
  ]),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: 'tut4', reward: Object.freeze({ credits: 30 }) }),
  }),
});

/**
 * T4 — The Ring: collect the far shard through a curtain; ring before it.
 * The room is a fully enclosed inset-4 box on its own arena (26 x 14 x 20).
 * The curtain sits OFF-CENTRE (x=16, interior cross-section only), so the far
 * side is a small antechamber holding the exit shard — the room is visibly
 * asymmetric, not a half-split. Spawn → ring → curtain → goal are spaced for
 * comfort: 3 free cells to the ring, 2 to the curtain, 2 behind it (ring phase
 * lasts 260 ticks).
 */
export const TUT4 = Object.freeze({
  id: 'tut4',
  name: 'The Ring',
  realm: 'tutorial',
  arena: TUT4_ARENA,
  zones: TUT4_ZONES,
  doors: [],
  walls: Object.freeze(buildTutRoom(TUT4_ARENA, 4)),
  keys: [],
  items: [],
  shards: Object.freeze([{ x: 19, y: 7, z: 10 }]),
  // A FULL crystal curtain at x=16 (interior cross-section only — no crystal
  // buried in a room panel) divides the room. The ring (x=13) is the only way
  // through: outside a ring the curtain is lethal, inside it the cells are
  // feed. The exit shard burns at x=19 beyond the curtain.
  crystals: Object.freeze(buildTutCurtain(TUT4_ARENA, 16, 4)),
  pickups: Object.freeze([{ kind: 'ring', x: 13, y: 7, z: 10 }]),
  // Explicit spawn: head at (9,7,10) facing +x with the ring 3 cells ahead;
  // the 5-cell body trails to x=5..8, inside the room.
  spawn: Object.freeze({ x: 9, y: 7, z: 10 }),
  goal: Object.freeze({ type: 'collect', kind: 'shard', via: 'clear' }),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: 'tut5', reward: Object.freeze({ credits: 40 }) }),
  }),
});

/**
 * T5 — Slow Waters: a staggered pillar SLALOM inside a SEALED ROOM (24 x 14
 * x 22 arena, inset-4 buildTutRoom enclosure — no flying out, no boundary
 * deaths). The pillars are the ONLY KILL walls in the room: one touch ends
 * the run, which is the motivation to slow down and weave carefully. The room
 * itself is stop walls. The chill berry slows the snake for the weave; the
 * exit shard waits far away.
 */
export const TUT5 = Object.freeze({
  id: 'tut5',
  name: 'Slow Waters',
  realm: 'tutorial',
  arena: TUT5_ARENA,
  // Fruit clipped to the room interior (walls x=4/x=19, z=4/z=17, floor y=0,
  // ceiling y=13); inset 1 keeps spawns off the panels — same pattern as TUT3.
  zones: Object.freeze([makeZone({ name: 'arena', kind: 'fruit', x0: 5, y0: 1, z0: 5, x1: 18, y1: 12, z1: 16, inset: 1, concurrent: 3, stock: Infinity })]),
  doors: [],
  // Sealed room + staggered pillar field: alternating z offsets force a weave
  // from spawn to the far shard. Only the pillars are lethal — one touch ends
  // the run; the room is stop walls. Pillars trimmed to the room interior
  // (y 1..12) so the floor/ceiling panels own the boundary planes.
  walls: Object.freeze([
    ...buildTutRoom(TUT5_ARENA, 4),
    ...buildTutPillarWalls(
      [[9, 6], [9, 15], [12, 9], [12, 16], [15, 6], [15, 12], [18, 9], [18, 15]],
      TUT5_ARENA,
    ),
  ]),
  keys: [],
  items: [],
  shards: Object.freeze([{ x: 17, y: 7, z: 16 }]),
  crystals: Object.freeze([]),
  // Chill berry just ahead of the spawn: slows the snake for precise pillar
  // navigation (the "slow waters" lesson).
  pickups: Object.freeze([{ kind: 'chill', x: 12, y: 7, z: 11 }]),
  // Explicit spawn: head at (10,7,11) — the 5-cell body trails to x=5..9,
  // inside the room; chill berry two cells ahead.
  spawn: Object.freeze({ x: 10, y: 7, z: 11 }),
  goal: Object.freeze({ type: 'collect', kind: 'shard', via: 'clear' }),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: 'tut6', reward: Object.freeze({ credits: 40 }) }),
  }),
});

/**
 * T6 — The Vault: key + door + shard (the gate concept, tutorial scale). The
 * whole arena is a SEALED stop-walled room (buildTutRoom inset 0), and the
 * vault is a sealed sub-room inside it: west wall x=12 with the door hole,
 * side walls z=6/z=12, trimmed to y 1..10 so the room floor/ceiling own the
 * boundary planes. The arena's own x=17 plane caps the east side — sealed in
 * every mode, wrap included. Nothing in this level kills.
 */
export const TUT6 = Object.freeze({
  id: 'tut6',
  name: 'The Vault',
  realm: 'tutorial',
  arena: TUT6_ARENA,
  zones: Object.freeze([
    makeZone({ name: 'roomA', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: 11, y1: 11, z1: 17, inset: 1, concurrent: 3, stock: 8 }),
    makeZone({ name: 'roomB', kind: 'fruit', x0: 13, y0: 0, z0: 0, x1: 17, y1: 11, z1: 17, inset: 1, concurrent: 3, stock: 8 }),
  ]),
  walls: Object.freeze([...buildTutRoom(TUT6_ARENA, 0), buildVaultWall(TUT6_ARENA), ...buildVaultSideWalls(TUT6_ARENA)]),
  doors: Object.freeze([{ id: 'vault', cells: Int32Array.from(buildVaultDoor(TUT6_ARENA)) }]),
  keys: Object.freeze([{ keyId: 'vault', x: 2, y: 6, z: 15 }]),
  items: [],
  shards: Object.freeze([{ x: 15, y: 6, z: 9 }]),
  crystals: [],
  // Explicit spawn: head at (6,6,9) — the body trails to x=1..5, clear of the
  // x=0 room wall. The key waits in the far corner (2,6,15) — a deliberate
  // detour, not an instant pickup.
  spawn: Object.freeze({ x: 6, y: 6, z: 9 }),
  goal: Object.freeze({ type: 'collect', kind: 'shard', via: 'collect' }),
  outcomes: Object.freeze({
    collect: Object.freeze({ nextLevel: 'tut7', reward: Object.freeze({ credits: 60 }) }),
  }),
});

/**
  * T7 — Flatland: the planar proof-of-concept. A big flat arena (56 x 10 x 56)
 * with hard-coded camera clearance above the plane (PLANAR_ARENA_CLEARANCE);
 * the snake lives on the y=1 plane — directly ON the arena floor (the bottom
 * boundary, y=0), never floating — and `rules.planar` drops every
 * pitch heading, so motion is strictly side-to-side. The room is OPEN-TOPPED
 * (no ceiling — a 2D snake can never reach it and it would ghost into a
 * wireframe overhead) with a 1-cell stop-wall rim at the snake's plane marking
  * the visible edge. A three-wall SLALOM (buildFlatlandMaze) weaves across the
  * middle — stop walls, bump+pin, never kill — with 18 kill-crystals scattered
  * through all four regions (a clear path is flood-tested), so the shard on the
  * far side is never a straight shot. The scene itself stays fully 3D — this
  * level is the expansion surface for 2D content.
 */
export const TUT7 = Object.freeze({
  id: 'tut7',
  name: 'Flatland',
  realm: 'tutorial',
  arena: TUT7_ARENA,
  zones: Object.freeze([]),
  doors: [],
  walls: Object.freeze([
    ...buildTutRoom(TUT7_ARENA, 2, { ceiling: false, sideHeight: 1, planeY: 1 }),
    ...buildFlatlandMaze(TUT7_ARENA),
  ]),
  keys: [],
  items: [],
  shards: Object.freeze([{ x: 49, y: 1, z: 28 }]),
  // 18 kill-crystals scattered across all four regions (kill on contact;
  // shield absorbs, sandbox passes through). Clear-path guarantee: bfs.isFree
  // treats crystal cells as blocked, so the shard-reachability flood test in
  // levels.test.js proves a clean route exists with every crystal in place.
  crystals: Object.freeze([
    // West field (x 3..19)
    { x: 10, y: 1, z: 20 }, { x: 12, y: 1, z: 35 }, { x: 15, y: 1, z: 12 },
    { x: 16, y: 1, z: 44 }, { x: 9, y: 1, z: 48 }, { x: 14, y: 1, z: 24 },
    // Corridor A-B (x 21..27)
    { x: 23, y: 1, z: 30 }, { x: 25, y: 1, z: 20 }, { x: 24, y: 1, z: 44 },
    // Corridor B-C (x 29..35)
    { x: 31, y: 1, z: 26 }, { x: 33, y: 1, z: 40 }, { x: 32, y: 1, z: 12 },
    // East field (x 37..52)
    { x: 40, y: 1, z: 20 }, { x: 42, y: 1, z: 44 }, { x: 44, y: 1, z: 30 },
    { x: 46, y: 1, z: 12 }, { x: 48, y: 1, z: 40 }, { x: 50, y: 1, z: 20 },
  ]),
  // Explicit spawn: head at (7,1,28) on the y=1 plane facing +x (dir 0),
  // west side; the 5-cell body trails x=6..3 (clear of the x=2 rim). Planar
  // turns drop pitch, so the snake can never leave its layer.
  body: Object.freeze([cellKey(7, 1, 28), cellKey(6, 1, 28), cellKey(5, 1, 28), cellKey(4, 1, 28), cellKey(3, 1, 28)]),
  spawn: Object.freeze({ x: 7, y: 1, z: 28 }),
  goal: Object.freeze({ type: 'collect', kind: 'shard', via: 'collect' }),
  outcomes: Object.freeze({
    collect: Object.freeze({ nextLevel: 'void1', reward: Object.freeze({ credits: 40 }) }),
  }),
  rules: Object.freeze({ planar: true }),
});

/** V1 — The Blank: a big validation world (26 x 16 x 26) split into FOUR rooms
 *  by two crossing stop-wall partitions (x=13 and z=13), each with a centred
 *  doorway. Exercises navigation between rooms + the realm system. */
export const VOID1 = Object.freeze({
  id: 'void1',
  name: 'The Blank',
  realm: 'validation',
  arena: VOID_ARENA,
  zones: Object.freeze([
    makeZone({ name: 'void', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: VOID_ARENA.x - 1, y1: VOID_ARENA.y - 1, z1: VOID_ARENA.z - 1, inset: 1, concurrent: 3, stock: Infinity }),
  ]),
  doors: [],
  walls: Object.freeze([
    buildRoomPartition(VOID_ARENA, 13),
    buildRoomPartitionZ(VOID_ARENA, 13),
  ]),
  keys: [],
  items: [],
  shards: [],
  crystals: [],
  // Explicit spawn: the default centre spawn (17,8,13) lands INSIDE the z=13
  // partition (its doorway spans x 11..15 only). Spawn inside the front-left
  // room instead — the body trails back to x=2, clear of both partitions.
  spawn: Object.freeze({ x: 6, y: 8, z: 6 }),
  goal: Object.freeze({ type: 'eat', zone: 'void', count: 3, via: 'clear' }),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: null, reward: Object.freeze({ credits: 0 }) }),
  }),
});

/**
 * Build the tutorial room: a FULLY enclosed stop-wall box at inset `d`
 * around arena `a`, as SIX planar wall groups (a wall panel must be planar —
 * all cells share one coordinate on the declared axis — so a 3D box is split
 * into its four sides PLUS ceiling and floor). The four vertical walls own
 * the perimeter; the ceiling (y=a.y-1) and floor (y=0) close the interior
 * footprint (x=d+1..x1-1, z=d+1..z1-1) so no cell is owned twice. Inset d
 * keeps a d-cell void between wall and shell so the proximity wire-grid
 * (SHELL_PROX=3) stays dormant; d=0 walls the arena boundary itself (TUT6's
 * vault level). Returns an array of wall-group descriptors; spread into
 * `walls`.
 */
function buildTutRoom(a, d, opts = {}) {
  const { ceiling = true, sideHeight = 'full', planeY = 2 } = opts;
  const x1 = a.x - 1 - d, z1 = a.z - 1 - d;
  // Side-wall vertical span: 'full' = the whole arena height; a number n = an
  // n-cell band anchored at the snake's plane (planeY). Wall height is a
  // per-level aesthetic choice — never forced to arena height (a planar room
  // wants a low rim, not a fence).
  const y0 = sideHeight === 'full' ? 0 : planeY;
  const y1 = sideHeight === 'full' ? a.y - 1 : Math.min(a.y - 1, planeY + sideHeight - 1);
  const front = [], back = [], left = [], right = [], ceil = [], floor = [];
  // Front (z=d) and back (z=z1) span the full x range incl. corners.
  for (let x = d; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      front.push(idxOf(a, x, y, d));
      back.push(idxOf(a, x, y, z1));
    }
  }
  // Left (x=d) and right (x=x1) fill between the corners (z=d+1..z1-1).
  for (let z = d + 1; z <= z1 - 1; z++) {
    for (let y = y0; y <= y1; y++) {
      left.push(idxOf(a, d, y, z));
      right.push(idxOf(a, x1, y, z));
    }
  }
  // Ceiling (y=a.y-1) and floor (y=0) close the INTERIOR footprint only
  // (x=d+1..x1-1, z=d+1..z1-1) — the perimeter walls already own the edges,
  // so interior-only panels never duplicate a wall cell. Both are 'stop'
  // (bump+pin, never kill) like the sides. `ceiling:false` (planar rooms)
  // drops the ceiling: a 2D snake can never reach it, and a ceiling overhead
  // ghosts into a wireframe the follow camera looks straight through.
  for (let x = d + 1; x <= x1 - 1; x++) {
    for (let z = d + 1; z <= z1 - 1; z++) {
      if (ceiling) ceil.push(idxOf(a, x, a.y - 1, z));
      floor.push(idxOf(a, x, 0, z));
    }
  }
  const panels = [
    { cells: Int32Array.from(front), axis: 'z', hazard: 'stop' },
    { cells: Int32Array.from(back), axis: 'z', hazard: 'stop' },
    { cells: Int32Array.from(left), axis: 'x', hazard: 'stop' },
    { cells: Int32Array.from(right), axis: 'x', hazard: 'stop' },
  ];
  if (ceiling) panels.push({ cells: Int32Array.from(ceil), axis: 'y', hazard: 'stop' });
  panels.push({ cells: Int32Array.from(floor), axis: 'y', hazard: 'stop' });
  return panels;
}

/**
 * The vault's dividing wall: the x=12 plane, z 6..12, minus the door hole —
 * the west face of the vault (the other faces are the side walls + the arena
 * room's own planes). STOP walls (bump+pin, never kill; 2026-12-15 playtest
 * directive). Trimmed to the room interior cross-section (y 1..a.y-2) so the
 * floor/ceiling panels own the boundary planes — one owner per cell.
 */
function buildVaultWall(a) {
  const cells = [];
  for (let z = 6; z <= 12; z++) {
    for (let y = 1; y < a.y - 1; y++) {
      const isDoor = y >= 4 && y <= 8 && z >= 8 && z <= 10;
      if (!isDoor) cells.push(idxOf(a, 12, y, z));
    }
  }
  return { cells: Int32Array.from(cells), axis: 'x', hazard: 'stop' };
}

/** The vault's enclosing walls: z=6 and z=12 side planes (x 13..a.x-2), all
 *  STOP (bump+pin, never kill; 2026-12-15 playtest directive), trimmed to
 *  y 1..a.y-2 so the room floor/ceiling own the boundary planes. The arena
 *  room's own x=a.x-1 plane (buildTutRoom inset 0) caps the east side, so the
 *  vault is sealed in EVERY mode — wrap included — with the door the only way
 *  in. No separate east face needed. */
function buildVaultSideWalls(a) {
  const panels = [];
  for (const z of [6, 12]) {
    const cells = [];
    for (let x = 13; x <= a.x - 2; x++) {
      for (let y = 1; y < a.y - 1; y++) cells.push(idxOf(a, x, y, z));
    }
    panels.push({ cells: Int32Array.from(cells), axis: 'z', hazard: 'stop' });
  }
  return panels;
}

/** The vault door hole cells (5-tall x 3-deep opening in the x=12 plane). */
function buildVaultDoor(a) {
  const cells = [];
  for (let z = 8; z <= 10; z++) {
    for (let y = 4; y <= 8; y++) cells.push(idxOf(a, 12, y, z));
  }
  return cells;
}

// ---------------------------------------------------------------------------
// Registries
// ---------------------------------------------------------------------------

/** All levels in progression order (flat). Tutorial first, then validation.
 *  The crystal realm (LEVEL1 'Crystal Arena' + LEVEL2 'The Gate') is backed
 *  out of the active menu: definitions are kept above for a future re-add
 *  but are intentionally absent from this registry and from REALMS. */
export const LEVELS = Object.freeze([TUT1, TUT2, TUT3, TUT4, TUT5, TUT6, TUT7, VOID1]);

/**
 * Realm metadata: display order + labels for the level select. Each realm
 * groups levels by `realm` field; `next` chains realm completion.
 */
export const REALMS = Object.freeze([
  Object.freeze({ id: 'tutorial', name: 'Tutorial', levels: Object.freeze(['tut1', 'tut2', 'tut3', 'tut4', 'tut5', 'tut6', 'tut7']) }),
  Object.freeze({ id: 'validation', name: 'The Void', levels: Object.freeze(['void1']) }),
]);

/** Look up a level descriptor by id, or null. */
export function levelById(id) {
  return LEVELS.find((l) => l.id === id) ?? null;
}

/** Look up a realm descriptor by id, or null. */
export function realmById(id) {
  return REALMS.find((r) => r.id === id) ?? null;
}

/**
 * Map a level descriptor to createWorld options. `extra` (seed, mode,
 * length, …) is spread on top so callers can override anything.
 * @param {Object} level level descriptor
 * @param {Object} [extra]
 * @returns {Object} world options
 */
export function worldOptionsFor(level, extra = {}) {
  return {
    arena: level.arena,
    zones: level.zones,
    doors: level.doors,
    walls: level.walls,
    keys: level.keys,
    items: level.items,
    shards: level.shards ?? [],
    crystals: level.crystals ?? [],
    pickups: level.pickups ?? [],
    body: level.body ?? null,
    dir: level.dir ?? 0,
    goal: level.goal,
    spawn: level.spawn ?? null,
    inventory: { ...(level.inventory ?? {}) },
    hazardPolicy: level.hazardPolicy ?? null,
    rules: level.rules ?? {},
    maxPickups: level.maxPickups,
    ...extra,
  };
}