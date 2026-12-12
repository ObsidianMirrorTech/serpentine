/**
 * Deterministic PRNG + state hashing for the simulation core.
 * Pure, no floats beyond the normalizer, no wall-clock, no DOM.
 * @module sim/rng
 */

/**
 * Mulberry32 PRNG. Returns a function producing floats in [0,1).
 * @param {number} seed uint32 seed
 * @returns {() => number}
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * FNV-1a 32-bit hash over a string (both bytes of each UTF-16 code unit).
 * @param {string} text
 * @param {number} [seed=0x811c9dc5]
 * @returns {number} uint32 hash
 */
export function fnv1a(text, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i) & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (text.charCodeAt(i) >>> 8) & 0xff;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Deterministic FNV-1a hash of the full world state. Two states with the
 * same hash are treated as byte-identical for replay verification.
 * @param {import('./world.js').WorldState} state
 * @returns {number} uint32
 */
export function hashState(state) {
  const parts = [];
  parts.push('t' + state.tick);
  parts.push('m' + state.mode);
  parts.push('d' + state.dir);
  parts.push('s' + state.score);
  parts.push('c' + state.combo + ',' + state.comboTicks);
  parts.push('g' + state.grow);
  parts.push('e' + state.eaten);
  parts.push('p' + state.phaseTicks + ',' + state.slowTicks + ',' + state.prismTicks);
  parts.push('n' + state.snakeDiv + ',' + state.snakeAcc);
  parts.push('r' + state.starveTicks);
  parts.push('rng' + state.rngState);
  parts.push('b' + state.body.join('.'));
  // turnBuffer holds queued ABSOLUTE headings consumed by future snake actions,
  // so it changes future ticks and must be hashed (golden rule 2).
  parts.push('T' + state.turnBuffer.join('.'));
  const pk = [];
  for (const [idx, p] of state.pickups) pk.push(idx + ':' + p.kind);
  pk.sort();
  parts.push('k' + pk.join(','));
  const cr = Array.from(state.crystals).sort((a, b) => a - b);
  parts.push('x' + cr.join('.'));
  const zs = Object.keys(state.zoneStock ?? {}).sort();
  parts.push('z' + zs.map((k) => k + ':' + state.zoneStock[k]).join(','));
  const od = Object.keys(state.openDoors ?? {}).sort();
  parts.push('o' + od.map((k) => k + ':' + state.openDoors[k]).join(','));
  // Level-framework state: shield, inventory, goal progress and win tag all
  // influence future ticks (useItem availability, goal completion), so they
  // belong in the replay hash. Walls/doors are static per world options.
  parts.push('h' + (state.shieldActive ? 1 : 0));
  // Pinned latch (single-collision rule): a pinned snake holds still until
  // steered, so the flag changes future ticks and must be hashed.
  parts.push('P' + (state.pinned ? 1 : 0));
  const col = Object.keys(state.collected ?? {}).sort();
  parts.push('C' + col.map((k) => k + ':' + state.collected[k]).join(','));
  const inv = Object.keys(state.inventory ?? {}).sort();
  parts.push('v' + inv.map((k) => k + ':' + state.inventory[k]).join(','));
  const ge = Object.keys(state.goalEaten ?? {}).sort();
  parts.push('G' + ge.map((k) => k + ':' + state.goalEaten[k]).join(','));
  parts.push('w' + (state.won ? state.won.via : ''));
  let h = 0x811c9dc5;
  for (const s of parts) h = fnv1a(s, h);
  return h >>> 0;
}