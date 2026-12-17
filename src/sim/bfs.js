/**
 * Integer BFS flood fill over free arena cells, with torus-wrap adjacency
 * when the world is in wrapped mode. Used for reachability-checked crystal
 * and pickup spawning and for the attract-mode autopilot.
 * @module sim/bfs
 */

import { idxOf, idxX, idxY, idxZ } from './arena.js';
import { keyX, keyY, keyZ } from './constants.js';

/**
 * @typedef {import('./world.js').WorldState} WorldState
 */

/** Neighbour iteration callback-friendly helper. */
function eachNeighbor(state, idx, fn) {
  const a = state.arena;
  const wrapped = state.mode === 'wrapped';
  const x = idxX(a, idx), y = idxY(a, idx), z = idxZ(a, idx);
  for (let d = 0; d < 6; d++) {
    // Planar worlds: pitch moves (4/5) are not legal snake moves, so the
    // movement graph — autopilot, spawn safety, flood-fill reachability —
    // must agree with applyHeading's drop.
    if (state.rules?.planar && d >= 4) continue;
    let nx, ny, nz;
    if (d === 0) { nx = x + 1; ny = y; nz = z; }
    else if (d === 1) { nx = x - 1; ny = y; nz = z; }
    else if (d === 2) { nx = x; ny = y; nz = z + 1; }
    else if (d === 3) { nx = x; ny = y; nz = z - 1; }
    else if (d === 4) { nx = x; ny = y + 1; nz = z; }
    else { nx = x; ny = y - 1; nz = z; }
    if (wrapped) {
      nx = ((nx % a.x) + a.x) % a.x;
      ny = ((ny % a.y) + a.y) % a.y;
      nz = ((nz % a.z) + a.z) % a.z;
    } else if (nx < 0 || nx >= a.x || ny < 0 || ny >= a.y || nz < 0 || nz >= a.z) {
      continue;
    }
    fn(idxOf(a, nx, ny, nz), d);
  }
}

/**
 * Whether a cell is free (no body, no crystal) for movement purposes.
 * @param {WorldState} state
 * @param {number} idx
 * @param {boolean} [ignoreCrystals=false]
 */
export function isFree(state, idx, ignoreCrystals = false) {
  if (state.occ[idx] !== 0) return false;
  if (!ignoreCrystals && state.crystalMap[idx] !== 0) return false;
  return true;
}

/**
 * Breadth-first flood over free cells starting from `start` (which may be
 * itself occupied — flood begins at its free neighbours).
 * @param {WorldState} state
 * @param {number} start flat cell index
 * @param {{ignoreCrystals?: boolean, blocked?: number}} [opts]
 * @returns {{dist: Int32Array, area: number}} dist map (-1 unreachable) + area
 */
export function flood(state, start, opts = {}) {
  const dist = new Int32Array(state.arena.count).fill(-1);
  const ignoreCrystals = !!opts.ignoreCrystals;
  const blocked = opts.blocked ?? -1;
  const queue = [];
  if (blocked >= 0) {
    // Temporarily treat `blocked` as occupied.
    state.crystalMap[blocked] = 1;
    try {
      return floodInner(state, start, dist, queue, ignoreCrystals);
    } finally {
      state.crystalMap[blocked] = 0;
    }
  }
  return floodInner(state, start, dist, queue, ignoreCrystals);
}

function floodInner(state, start, dist, queue, ignoreCrystals) {
  dist[start] = 0;
  queue.push(start);
  let area = 0;
  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    area++;
    eachNeighbor(state, idx, (nidx) => {
      if (dist[nidx] !== -1) return;
      if (!isFree(state, nidx, ignoreCrystals)) return;
      dist[nidx] = (dist[idx] | 0) + 1;
      queue.push(nidx);
    });
  }
  return { dist, area };
}

/**
 * Safety check for spawning a hazard/pickup at `idx`: with `idx` blocked,
 * the head must still reach every pickup and a healthy share of free space
 * (so the head is never entombed and nothing is stranded).
 * @param {WorldState} state
 * @param {number} idx candidate cell
 * @param {{minArea?: number}} [opts]
 * @returns {boolean}
 */
export function spawnIsSafe(state, idx, opts = {}) {
  if (!isFree(state, idx)) return false;
  const minArea = opts.minArea ?? 24;
  const headKey = state.body[0];
  const headIdx = idxOf(state.arena, keyX(headKey), keyY(headKey), keyZ(headKey));
  const { dist, area } = flood(state, headIdx, { blocked: idx });
  if (area < minArea) return false;
  for (const pIdx of state.pickups.keys()) {
    if (pIdx === idx) continue;
    if (dist[pIdx] === -1) return false;
  }
  return true;
}

/**
 * Find a safe random-ish free cell using the provided uniform [0,1) draw.
 * Tries up to `attempts` random cells; deterministic given the draw fn.
 * @param {WorldState} state
 * @param {() => number} rand
 * @param {number} [attempts=64]
 * @returns {number} flat index or -1
 */
export function findSafeCell(state, rand, attempts = 64) {
  const total = state.arena.count;
  for (let a = 0; a < attempts; a++) {
    const idx = Math.floor(rand() * total) % total;
    if (spawnIsSafe(state, idx)) return idx;
  }
  // Deterministic fallback sweep.
  for (let idx = 0; idx < total; idx++) {
    if (spawnIsSafe(state, idx)) return idx;
  }
  return -1;
}