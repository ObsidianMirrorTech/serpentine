/**
 * Level descriptors: declarative content for every level — arena, zones,
 * doors, walls, explicit key/item/shard placements, spawn cell, the goal
 * descriptor evaluated by the sim, and the branching outcome map the shell
 * applies on completion (via tag -> {nextLevel, reward}).
 *
 * The sim stays pure: descriptors are frozen data, and createWorld consumes
 * them through worldOptionsFor(). Nothing here touches DOM/WebGL/storage.
 * @module sim/levels
 */

import { makeArena, LEVEL1 as LEVEL1_ARENA, idxOf } from './arena.js';
import { LEVEL1_ZONES, makeZone } from './zones.js';

const LEVEL2_ARENA = makeArena(42, 26, 42);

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

/**
 * Level 1 — the classic crystal arena (doubled to 30x20x30), now with a goal
 * (eat 12 fruit) and a tutorial SHIELD consumable placed in the arena.
 */
export const LEVEL1 = Object.freeze({
  id: 'level1',
  name: 'Crystal Arena',
  arena: LEVEL1_ARENA,
  zones: LEVEL1_ZONES,
  doors: [],
  walls: [],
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
  arena: LEVEL2_ARENA,
  zones: Object.freeze([
    makeZone({ name: 'roomA', x0: 0, y0: 0, z0: 0, x1: 20, y1: 25, z1: 41, inset: 1, concurrent: 3, stock: 12 }),
    makeZone({ name: 'roomB', x0: 22, y0: 0, z0: 0, x1: 41, y1: 25, z1: 41, inset: 1, concurrent: 3, stock: 12 }),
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

/** All levels in progression order. */
export const LEVELS = Object.freeze([LEVEL1, LEVEL2]);

/** Look up a level descriptor by id, or null. */
export function levelById(id) {
  return LEVELS.find((l) => l.id === id) ?? null;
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
    goal: level.goal,
    spawn: level.spawn ?? null,
    inventory: { ...(level.inventory ?? {}) },
    hazardPolicy: level.hazardPolicy ?? null,
    rules: level.rules ?? {},
    ...extra,
  };
}