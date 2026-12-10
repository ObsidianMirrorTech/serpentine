/**
 * Spawn zones: named axis-aligned boxes carrying the per-object spawn rules —
 * which KIND spawns here (fruit by default), where (bounds + inset), how many
 * at once (concurrent cap), how many in total (finite stock), and how often
 * relative to sibling zones (weight). Pure descriptors + predicates — no DOM,
 * no WebGL.
 *
 * This is the ONLY spawn mechanism: there is no global pickup lottery. A kind
 * appears in a level only if that level declares a zone for it, so a tutorial
 * that declares fruit-only zones can never contaminate with power-ups.
 * @module sim/zones
 */

import { LEVEL1, idxX, idxY, idxZ } from './arena.js';
import { TUNING, PICKUP_KINDS } from './constants.js';

/**
 * @typedef {Object} Zone
 * @property {string} name unique zone name
 * @property {string} kind pickup kind this zone spawns (must be auto-spawnable)
 * @property {number} x0 inclusive min corner
 * @property {number} y0 inclusive min corner
 * @property {number} z0 inclusive min corner
 * @property {number} x1 inclusive max corner
 * @property {number} y1 inclusive max corner
 * @property {number} z1 inclusive max corner
 * @property {number} inset spawn-region shrink (cells off every face)
 * @property {number} concurrent max pickups of this kind on the map inside this zone
 * @property {number} stock total supply for the level (Infinity = unlimited)
 * @property {number} weight relative spawn likelihood among eligible zones (>= 1)
 */

/**
 * Build a validated, frozen zone descriptor.
 * @param {Object} opts
 * @param {string} opts.name
 * @param {string} [opts.kind='fruit'] pickup kind this zone spawns
 * @param {number} opts.x0 @param {number} opts.y0 @param {number} opts.z0
 * @param {number} opts.x1 @param {number} opts.y1 @param {number} opts.z1
 * @param {number} [opts.inset=0]
 * @param {number} [opts.concurrent=1]
 * @param {number} [opts.stock=Infinity]
 * @param {number} [opts.weight=1]
 * @returns {Zone}
 */
export function makeZone(opts) {
  const { name, x0, y0, z0, x1, y1, z1 } = opts;
  const kind = opts.kind ?? 'fruit';
  const inset = opts.inset ?? 0;
  const concurrent = opts.concurrent ?? 1;
  const stock = opts.stock ?? Infinity;
  const weight = opts.weight ?? 1;
  if (typeof name !== 'string' || name.length === 0) {
    throw new Error('zone: name must be a non-empty string');
  }
  if (!PICKUP_KINDS.includes(kind)) {
    throw new Error(`zone ${name}: kind must be an auto-spawnable pickup (${PICKUP_KINDS.join('/')})`);
  }
  for (const [k, v] of Object.entries({ x0, y0, z0, x1, y1, z1 })) {
    if (!Number.isInteger(v) || v < 0) {
      throw new Error(`zone ${name}: ${k} must be a non-negative integer`);
    }
  }
  if (x1 < x0 || y1 < y0 || z1 < z0) {
    throw new Error(`zone ${name}: max bounds must be >= min bounds`);
  }
  if (!Number.isInteger(inset) || inset < 0) {
    throw new Error(`zone ${name}: inset must be a non-negative integer`);
  }
  if (!Number.isInteger(concurrent) || concurrent < 0) {
    throw new Error(`zone ${name}: concurrent must be a non-negative integer`);
  }
  if (!(stock >= 0)) {
    throw new Error(`zone ${name}: stock must be >= 0 or Infinity`);
  }
  if (!(weight >= 1)) {
    throw new Error(`zone ${name}: weight must be >= 1`);
  }
  return Object.freeze({ name, kind, x0, y0, z0, x1, y1, z1, inset, concurrent, stock, weight });
}

/**
 * Membership test against the zone box (inset NOT applied — inset only
 * shrinks the spawn region, not what counts as "in" the zone).
 * @param {Zone} zone
 * @param {number} x @param {number} y @param {number} z
 * @returns {boolean}
 */
export function zoneContains(zone, x, y, z) {
  return x >= zone.x0 && x <= zone.x1 &&
         y >= zone.y0 && y <= zone.y1 &&
         z >= zone.z0 && z <= zone.z1;
}

/**
 * Spawn region of a zone: inset applied, clamped to arena bounds. May be
 * empty (x0 > x1 on some axis) when the inset exceeds the box.
 * @param {Zone} zone
 * @param {{x:number,y:number,z:number}} arena
 * @returns {{x0:number,y0:number,z0:number,x1:number,y1:number,z1:number}}
 */
export function spawnBounds(zone, arena) {
  const i = zone.inset;
  return {
    x0: Math.max(0, zone.x0 + i),
    y0: Math.max(0, zone.y0 + i),
    z0: Math.max(0, zone.z0 + i),
    x1: Math.min(arena.x - 1, zone.x1 - i),
    y1: Math.min(arena.y - 1, zone.y1 - i),
    z1: Math.min(arena.z - 1, zone.z1 - i),
  };
}

/**
 * First zone containing a cell, or null.
 * @param {Zone[]} zones
 * @param {number} x @param {number} y @param {number} z
 * @returns {Zone|null}
 */
export function zoneAt(zones, x, y, z) {
  for (const zone of zones) {
    if (zoneContains(zone, x, y, z)) return zone;
  }
  return null;
}

/**
 * Count pickups of the zone's KIND currently on the map inside the zone.
 * @param {import('./world.js').WorldState} state
 * @param {Zone} zone
 * @returns {number}
 */
export function kindCountIn(state, zone) {
  let n = 0;
  for (const [idx, p] of state.pickups) {
    if (p.kind !== zone.kind) continue;
    if (zoneContains(zone, idxX(state.arena, idx), idxY(state.arena, idx), idxZ(state.arena, idx))) n++;
  }
  return n;
}

/**
 * A zone accepts a new pickup of its kind while it has stock left and is
 * below the concurrent cap.
 * @param {import('./world.js').WorldState} state
 * @param {Zone} zone
 * @returns {boolean}
 */
export function zoneEligible(state, zone) {
  return state.zoneStock[zone.name] > 0 && kindCountIn(state, zone) < zone.concurrent;
}

/**
 * All zones currently eligible to spawn their kind.
 * @param {import('./world.js').WorldState} state
 * @returns {Zone[]}
 */
export function eligibleZones(state) {
  return state.zones.filter((z) => zoneEligible(state, z));
}

/**
 * First zone of a given KIND containing a cell, or null. Used to charge the
 * right stock pool when a pickup is eaten (a ring eaten inside a fruit zone
 * must not drain fruit stock).
 * @param {Zone[]} zones
 * @param {string} kind
 * @param {number} x @param {number} y @param {number} z
 * @returns {Zone|null}
 */
export function zoneAtKind(zones, kind, x, y, z) {
  for (const zone of zones) {
    if (zone.kind === kind && zoneContains(zone, x, y, z)) return zone;
  }
  return null;
}

/**
 * Level 1 layout: one fruit zone covering the whole arena, inset 1 so fruit
 * never hugs walls or corners, unlimited stock, concurrent cap = MAX_PICKUPS.
 * Preserves the classic "three items at a time" feel. Fruit-only by design —
 * this is the default world, so it never leaks power-ups.
 */
export const LEVEL1_ZONES = Object.freeze([
  makeZone({
    name: 'arena',
    kind: 'fruit',
    x0: 0, y0: 0, z0: 0,
    x1: LEVEL1.x - 1, y1: LEVEL1.y - 1, z1: LEVEL1.z - 1,
    inset: 1,
    concurrent: TUNING.MAX_PICKUPS,
    stock: Infinity,
  }),
]);