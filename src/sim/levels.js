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

/** Validation arena: an empty world to prove navigation + realm plumbing. */
const VOID_ARENA = makeArena(24, 16, 24);

/** One zone covering the whole tutorial arena, unlimited fruit stock. */
const TUT_ZONES = Object.freeze([
  makeZone({
    name: 'arena',
    kind: 'fruit',
    x0: 0, y0: 0, z0: 0,
    x1: TUT_ARENA.x - 1, y1: TUT_ARENA.y - 1, z1: TUT_ARENA.z - 1,
    inset: 1,
    concurrent: 3,
    stock: Infinity,
  }),
]);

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
  // Rectangle corners (x,z) at y=7. Interior centre (~10, ~8.5) holds the fruit.
  const x0 = 7, x1 = 13, z0 = 6, z1 = 11, y = 7;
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

/** T3 — a crystal cluster the fruit is placed around (route-around lesson). */
const TUT3_CRYSTALS = Object.freeze([
  { x: 10, y: 7, z: 10 }, { x: 11, y: 7, z: 10 }, { x: 10, y: 7, z: 11 },
  { x: 11, y: 7, z: 11 }, { x: 10, y: 8, z: 10 }, { x: 11, y: 8, z: 11 },
]);

/** T4 — a FULL crystal curtain at one x coordinate (every y, every z). It
 *  divides the arena, so the ring phase is the only way through: outside a
 *  ring the curtain is lethal, inside it the cells are feed. */
function buildTutCurtain(a, x) {
  const cells = [];
  for (let z = 0; z < a.z; z++)
    for (let y = 0; y < a.y; y++)
      cells.push({ x, y, z });
  return cells;
}

/** T5 — full-height stop-wall pillars at (x,z) spots: recoverable obstacles
 *  (bump + pin, never death). One planar group per pillar (shared x). */
function buildTutPillarWalls(positions) {
  const a = TUT_ARENA;
  return positions.map(([px, pz]) => {
    const cells = [];
    for (let y = 0; y < a.y; y++) cells.push(idxOf(a, px, y, pz));
    return { cells: Int32Array.from(cells), axis: 'x', hazard: 'stop' };
  });
}

/**
 * Build a room partition: a full x-plane wall at coordinate `x` with a doorway
 * hole centred vertically and horizontally. The hole spans `holeY` cells
 * vertically (centred) and `holeZ` cells deep (centred). All other cells on
 * the plane are permanent wall. Returns a single planar wall group.
 *
 * This creates two connected rooms (x < partition and x > partition) linked
 * by the doorway. Walls are inset ≥4 from arena edges to respect shell
 * proximity (SHELL_PROX=3), so the boundary grid never overlaps the wall.
 */
function buildRoomPartition(a, x, holeY = 5, holeZ = 5) {
  const cells = [];
  const yMid = (a.y / 2) | 0;
  const zMid = (a.z / 2) | 0;
  const y0 = yMid - ((holeY / 2) | 0);
  const z0 = zMid - ((holeZ / 2) | 0);
  for (let z = 0; z < a.z; z++) {
    for (let y = 0; y < a.y; y++) {
      const inHole = y >= y0 && y < y0 + holeY && z >= z0 && z < z0 + holeZ;
      if (!inHole) cells.push(idxOf(a, x, y, z));
    }
  }
  return { cells: Int32Array.from(cells), axis: 'x', hazard: 'stop' };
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

/** T1 — First Light: eat 5 fruit in two connected rooms. Nothing to die to. */
export const TUT1 = Object.freeze({
  id: 'tut1',
  name: 'First Light',
  realm: 'tutorial',
  arena: TUT_ARENA,
  zones: TUT_ZONES,
  doors: [],
  walls: Object.freeze([buildRoomPartition(TUT_ARENA, 10)]),
  keys: [],
  items: [],
  shards: [],
  crystals: [],
  goal: Object.freeze({ type: 'eat', zone: 'arena', count: 5, via: 'clear' }),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: 'tut2', reward: Object.freeze({ credits: 20 }) }),
  }),
});

/** T2 — The Long Snake: a looped starting body around the fruit; stop-wall ring.
 *  The ring IS this level's roomed structure (a walled enclosure) — no extra
 *  partition, which would collide with the looped body and muddy the lesson. */
export const TUT2 = Object.freeze({
  id: 'tut2',
  name: 'The Long Snake',
  realm: 'tutorial',
  arena: TUT_ARENA,
  zones: TUT_ZONES,
  doors: [],
  walls: Object.freeze(buildStopRing(TUT_ARENA, 4)),
  keys: [],
  items: [],
  shards: [],
  crystals: [],
  body: buildTutLoopBody(),
  goal: Object.freeze({ type: 'eat', zone: 'arena', count: 5, via: 'clear' }),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: 'tut3', reward: Object.freeze({ credits: 25 }) }),
  }),
});

/** T3 — Dangerous Crystals: eat fruit placed around a crystal cluster; room partition. */
export const TUT3 = Object.freeze({
  id: 'tut3',
  name: 'Dangerous Crystals',
  realm: 'tutorial',
  arena: TUT_ARENA,
  zones: TUT_ZONES,
  doors: [],
  walls: Object.freeze([buildRoomPartition(TUT_ARENA, 10)]),
  keys: [],
  items: [],
  shards: [],
  crystals: TUT3_CRYSTALS,
  goal: Object.freeze({ type: 'eat', zone: 'arena', count: 5, via: 'clear' }),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: 'tut4', reward: Object.freeze({ credits: 30 }) }),
  }),
});

/** T4 — The Ring: reach the far crystal through a curtain; ring before it. */
export const TUT4 = Object.freeze({
  id: 'tut4',
  name: 'The Ring',
  realm: 'tutorial',
  arena: TUT_ARENA,
  zones: TUT_ZONES,
  doors: [],
  walls: [],
  keys: [],
  items: [],
  shards: [],
  // A FULL crystal curtain at x=16 divides the arena; the goal crystal burns
  // at x=18 beyond it. The ring (placed at x=15, one step ahead of the spawn)
  // is the only way through: outside a ring the curtain is lethal, inside it
  // the cells are feed.
  crystals: Object.freeze([...buildTutCurtain(TUT_ARENA, 16), { x: 18, y: 7, z: 10 }]),
  pickups: Object.freeze([{ kind: 'ring', x: 15, y: 7, z: 10 }]),
  goal: Object.freeze({ type: 'reachCrystal', x: 18, y: 7, z: 10, via: 'clear' }),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: 'tut5', reward: Object.freeze({ credits: 40 }) }),
  }),
});

/** T5 — Slow Waters: a wide fast chamber; chill berry; stop-wall pillars + room partition. */
export const TUT5 = Object.freeze({
  id: 'tut5',
  name: 'Slow Waters',
  realm: 'tutorial',
  arena: TUT_ARENA,
  zones: TUT_ZONES,
  doors: [],
  // Full-height stop-wall pillars between spawn and goal: bumping one is a
  // recoverable pin, never death (the recovery lesson). Room partition at x=10
  // splits the arena into two connected chambers.
  walls: Object.freeze([
    ...buildTutPillarWalls([[15, 8], [15, 13], [16, 11], [16, 15], [17, 13]]),
    buildRoomPartition(TUT_ARENA, 10),
  ]),
  keys: [],
  items: [],
  shards: [],
  crystals: Object.freeze([{ x: 17, y: 7, z: 16 }]),
  // Chill berry just ahead of the spawn: slows the snake for precise pillar
  // navigation (the "slow waters" lesson). Goal crystal at the far corner.
  pickups: Object.freeze([{ kind: 'chill', x: 15, y: 7, z: 10 }]),
  goal: Object.freeze({ type: 'reachCrystal', x: 17, y: 7, z: 16, via: 'clear' }),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: 'tut6', reward: Object.freeze({ credits: 40 }) }),
  }),
});

/** T6 — The Vault: key + door + shard (the gate concept, tutorial scale). */
export const TUT6 = Object.freeze({
  id: 'tut6',
  name: 'The Vault',
  realm: 'tutorial',
  arena: TUT_ARENA,
  zones: Object.freeze([
    makeZone({ name: 'roomA', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: 9, y1: 13, z1: 19, inset: 1, concurrent: 3, stock: 8 }),
    makeZone({ name: 'roomB', kind: 'fruit', x0: 11, y0: 0, z0: 0, x1: 19, y1: 13, z1: 19, inset: 1, concurrent: 3, stock: 8 }),
  ]),
  walls: Object.freeze([buildVaultWall(TUT_ARENA)]),
  doors: Object.freeze([{ id: 'vault', cells: Int32Array.from(buildVaultDoor(TUT_ARENA)) }]),
  keys: Object.freeze([{ keyId: 'vault', x: 5, y: 7, z: 10 }]),
  items: [],
  shards: Object.freeze([{ x: 16, y: 7, z: 10 }]),
  crystals: [],
  spawn: Object.freeze({ x: 4, y: 7, z: 10 }),
  goal: Object.freeze({ type: 'collect', kind: 'shard', via: 'collect' }),
  outcomes: Object.freeze({
    collect: Object.freeze({ nextLevel: 'void1', reward: Object.freeze({ credits: 60 }) }),
  }),
});

/** V1 — The Blank: a validation world with room partitions to exercise navigation + the realm system. */
export const VOID1 = Object.freeze({
  id: 'void1',
  name: 'The Blank',
  realm: 'validation',
  arena: VOID_ARENA,
  zones: Object.freeze([
    makeZone({ name: 'void', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: VOID_ARENA.x - 1, y1: VOID_ARENA.y - 1, z1: VOID_ARENA.z - 1, inset: 1, concurrent: 3, stock: Infinity }),
  ]),
  doors: [],
  walls: Object.freeze([buildRoomPartition(VOID_ARENA, 12)]),
  keys: [],
  items: [],
  shards: [],
  crystals: [],
  goal: Object.freeze({ type: 'eat', zone: 'void', count: 3, via: 'clear' }),
  outcomes: Object.freeze({
    clear: Object.freeze({ nextLevel: null, reward: Object.freeze({ credits: 0 }) }),
  }),
});

/**
 * Build a stop-wall ring (perimeter) at inset `d` around arena `a` as FOUR
 * planar wall groups (a wall panel must be planar — all cells share one
 * coordinate on the declared axis — so a 3D ring is split into its four
 * sides). Returns an array of wall-group descriptors; spread into `walls`.
 */
function buildStopRing(a, d) {
  const x1 = a.x - 1 - d, z1 = a.z - 1 - d;
  const front = [], back = [], left = [], right = [];
  // Front (z=d) and back (z=z1) span the full x range incl. corners.
  for (let x = d; x <= x1; x++) {
    for (let y = 0; y < a.y; y++) {
      front.push(idxOf(a, x, y, d));
      back.push(idxOf(a, x, y, z1));
    }
  }
  // Left (x=d) and right (x=x1) fill between the corners (z=d+1..z1-1).
  for (let z = d + 1; z <= z1 - 1; z++) {
    for (let y = 0; y < a.y; y++) {
      left.push(idxOf(a, d, y, z));
      right.push(idxOf(a, x1, y, z));
    }
  }
  return [
    { cells: Int32Array.from(front), axis: 'z', hazard: 'stop' },
    { cells: Int32Array.from(back), axis: 'z', hazard: 'stop' },
    { cells: Int32Array.from(left), axis: 'x', hazard: 'stop' },
    { cells: Int32Array.from(right), axis: 'x', hazard: 'stop' },
  ];
}

/** The vault's dividing wall (x=10 plane) minus the door hole. */
function buildVaultWall(a) {
  const cells = [];
  for (let z = 0; z < a.z; z++) {
    for (let y = 0; y < a.y; y++) {
      const isDoor = y >= 5 && y <= 9 && z >= 8 && z <= 12;
      if (!isDoor) cells.push(idxOf(a, 10, y, z));
    }
  }
  return { cells: Int32Array.from(cells), axis: 'x', hazard: 'kill' };
}

/** The vault door hole cells (3x5 opening in the x=10 plane). */
function buildVaultDoor(a) {
  const cells = [];
  for (let z = 8; z <= 12; z++) {
    for (let y = 5; y <= 9; y++) cells.push(idxOf(a, 10, y, z));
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
export const LEVELS = Object.freeze([TUT1, TUT2, TUT3, TUT4, TUT5, TUT6, VOID1]);

/**
 * Realm metadata: display order + labels for the level select. Each realm
 * groups levels by `realm` field; `next` chains realm completion.
 */
export const REALMS = Object.freeze([
  Object.freeze({ id: 'tutorial', name: 'Tutorial', levels: Object.freeze(['tut1', 'tut2', 'tut3', 'tut4', 'tut5', 'tut6']) }),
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
    goal: level.goal,
    spawn: level.spawn ?? null,
    inventory: { ...(level.inventory ?? {}) },
    hazardPolicy: level.hazardPolicy ?? null,
    rules: level.rules ?? {},
    maxPickups: level.maxPickups,
    ...extra,
  };
}
