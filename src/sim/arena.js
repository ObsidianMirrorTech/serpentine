/**
 * Arena geometry: dimensions + flat-index helpers, arena-aware (Option B).
 *
 * The arena is a plain frozen descriptor ({x, y, z, count}) created once per
 * world and threaded explicitly through sim and view — there is no global
 * mutable arena. Flat index packs as `x + y*a.x + z*a.x*a.y`, matching the
 * 10-bits-per-axis cell key packing in constants.js (cellKey/keyX/keyY/keyZ
 * stay arena-independent and live there).
 *
 * Pure: no DOM/WebGL imports. @module sim/arena
 */

/**
 * Build a frozen arena descriptor.
 * @param {number} x width  (cells)
 * @param {number} y height (cells)
 * @param {number} z depth  (cells)
 * @returns {{x:number, y:number, z:number, count:number}}
 */
export function makeArena(x, y, z) {
  return Object.freeze({ x, y, z, count: x * y * z });
}

/**
 * Default Level-1 arena (30 x 20 x 30 — doubled from the original 15x10x15).
 * Every axis stays far below the 256-per-axis cell-key packing limit, so the
 * key format still round-trips.
 */
export const LEVEL1 = makeArena(30, 20, 30);

/** Flat index of (x,y,z) in arena `a`. @param {{x:number,y:number,z:number}} a */
export const idxOf = (a, x, y, z) => x + y * a.x + z * a.x * a.y;

/** x coordinate of flat index `i` in arena `a`. */
export const idxX = (a, i) => i % a.x;

/** y coordinate of flat index `i` in arena `a`. */
export const idxY = (a, i) => Math.floor(i / a.x) % a.y;

/** z coordinate of flat index `i` in arena `a`. */
export const idxZ = (a, i) => Math.floor(i / (a.x * a.y));