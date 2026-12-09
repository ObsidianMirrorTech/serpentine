/**
 * 3-axis toroidal seam algebra (pure integer math, shared by SnakeBody,
 * Arena.drawTrail and PathCamera). Handles x, y and z uniformly. All
 * functions are arena-aware: the arena descriptor ({x,y,z}) is passed
 * explicitly (Option B) so multiple arenas can coexist and a larger Level 2
 * grid resolves its seams correctly.
 * @module gl/seams
 */

import { keyX, keyY, keyZ, cellKey } from '../sim/constants.js';
import { idxOf } from '../sim/arena.js';

/**
 * Shortest signed delta from cell `a` to cell `b`. When `wrapped` is true
 * the delta is taken on the 3-torus (always within ±half), otherwise it is
 * the raw coordinate difference.
 * @param {{x:number,y:number,z:number}} arena arena descriptor
 * @param {number} a cell key
 * @param {number} b cell key
 * @param {boolean} wrapped
 * @returns {{dx:number, dy:number, dz:number}}
 */
export function worldDelta(arena, a, b, wrapped) {
  let dx = keyX(b) - keyX(a);
  let dy = keyY(b) - keyY(a);
  let dz = keyZ(b) - keyZ(a);
  if (wrapped) {
    if (dx > arena.x / 2) dx -= arena.x; else if (dx < -arena.x / 2) dx += arena.x;
    if (dy > arena.y / 2) dy -= arena.y; else if (dy < -arena.y / 2) dy += arena.y;
    if (dz > arena.z / 2) dz -= arena.z; else if (dz < -arena.z / 2) dz += arena.z;
  }
  return { dx, dy, dz };
}

/**
 * The integer lattice shift to apply to `b` so it becomes the contiguous
 * representative nearest `a` (components in {-1, 0, +1}). Zero vector when
 * the pair does not cross a seam (or when not wrapped).
 * @param {{x:number,y:number,z:number}} arena arena descriptor
 * @param {number} a cell key
 * @param {number} b cell key
 * @param {boolean} wrapped
 * @returns {{sx:number, sy:number, sz:number}}
 */
export function latticeShift(arena, a, b, wrapped) {
  if (!wrapped) return { sx: 0, sy: 0, sz: 0 };
  const { dx, dy, dz } = worldDelta(arena, a, b, false);
  const sx = dx > arena.x / 2 ? -1 : dx < -arena.x / 2 ? 1 : 0;
  const sy = dy > arena.y / 2 ? -1 : dy < -arena.y / 2 ? 1 : 0;
  const sz = dz > arena.z / 2 ? -1 : dz < -arena.z / 2 ? 1 : 0;
  return { sx, sy, sz };
}

/**
 * Whether the step a→b crosses a seam on any axis (x, y or z).
 * @param {{x:number,y:number,z:number}} arena arena descriptor
 * @param {number} a cell key
 * @param {number} b cell key
 * @param {boolean} wrapped
 */
export function crossesSeam(arena, a, b, wrapped) {
  const { sx, sy, sz } = latticeShift(arena, a, b, wrapped);
  return sx !== 0 || sy !== 0 || sz !== 0;
}

/** Cell key translated by an integer lattice shift (wrapping per axis). */
export function shiftKey(arena, key, sx, sy, sz) {
  const x = ((keyX(key) + sx) % arena.x + arena.x) % arena.x;
  const y = ((keyY(key) + sy) % arena.y + arena.y) % arena.y;
  const z = ((keyZ(key) + sz) % arena.z + arena.z) % arena.z;
  return cellKey(x, y, z);
}

/** Cell key translated by an integer lattice shift WITHOUT wrapping. */
export function shiftKeyRaw(key, sx, sy, sz) {
  return cellKey(keyX(key) + sx, keyY(key) + sy, keyZ(key) + sz);
}

/** Flat index of the shifted (possibly out-of-bounds) representative. */
export function shiftIdx(arena, idx, sx, sy, sz) {
  const x = idx % arena.x;
  const y = Math.floor(idx / arena.x) % arena.y;
  const z = Math.floor(idx / (arena.x * arena.y));
  return idxOf(arena, x + sx, y + sy, z + sz);
}

/**
 * Unwrap a sequence of cell keys into continuous world coordinates (cell
 * units), accumulating lattice shifts. Returns an array of
 * `{x, y, z, key}` with x/y/z possibly outside [0, dim).
 * @param {{x:number,y:number,z:number}} arena arena descriptor
 * @param {number[]} keys cell keys, head first
 * @param {boolean} wrapped
 */
export function unwrapPath(arena, keys, wrapped) {
  if (keys.length === 0) return [];
  const out = [{ x: keyX(keys[0]), y: keyY(keys[0]), z: keyZ(keys[0]), key: keys[0], shiftX: 0, shiftY: 0, shiftZ: 0 }];
  let ax = 0, ay = 0, az = 0; // accumulated shifts
  for (let i = 1; i < keys.length; i++) {
    const { sx, sy, sz } = latticeShift(arena, keys[i - 1], keys[i], wrapped);
    ax += sx; ay += sy; az += sz;
    const k = keys[i];
    out.push({
      x: keyX(k) + ax, y: keyY(k) + ay, z: keyZ(k) + az,
      key: k, shiftX: ax, shiftY: ay, shiftZ: az,
    });
  }
  return out;
}