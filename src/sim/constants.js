/**
 * Simulation constants: packed cell keys, the six heading
 * directions, the reversal-proof relative-turn table, pickup kinds and
 * tunables. Pure integer domain — no floats, no DOM, no WebGL.
 * @module sim/constants
 */

/** Pack integer grid coords into a single cell key (each coord < 256). */
export const cellKey = (x, y, z) => (x | (y << 8) | (z << 16)) >>> 0;
export const keyX = (k) => k & 0xff;
export const keyY = (k) => (k >>> 8) & 0xff;
export const keyZ = (k) => (k >>> 16) & 0xff;

/** The six unit headings. Index order matters for the turn table. */
export const DIRS = Object.freeze([
  Object.freeze({ dx: 1, dy: 0, dz: 0 }),   // 0: +x
  Object.freeze({ dx: -1, dy: 0, dz: 0 }),  // 1: -x
  Object.freeze({ dx: 0, dy: 0, dz: 1 }),   // 2: +z
  Object.freeze({ dx: 0, dy: 0, dz: -1 }),  // 3: -z
  Object.freeze({ dx: 0, dy: 1, dz: 0 }),   // 4: +y
  Object.freeze({ dx: 0, dy: -1, dz: 0 }),  // 5: -y
]);

/** Reverse-direction lookup: OPPOSITE[dirIdx]. */
export const OPPOSITE = Object.freeze([1, 0, 3, 2, 5, 4]);

/** Board modes. */
export const MODES = Object.freeze(['normal', 'wrapped', 'sandbox']);

/** Pickup kinds. */
export const PICKUP_KINDS = Object.freeze(['fruit', 'golden', 'ring', 'prism', 'chill']);

/** Score / growth / spawn weights per pickup kind (all integers). */
export const PICKUP_TUNING = Object.freeze({
  fruit:  Object.freeze({ score: 10, grow: 1, weight: 62 }),
  golden: Object.freeze({ score: 50, grow: 2, weight: 6 }),
  ring:   Object.freeze({ score: 25, grow: 1, weight: 12 }),
  prism:  Object.freeze({ score: 40, grow: 1, weight: 8 }),
  chill:  Object.freeze({ score: 15, grow: 1, weight: 12 }),
  key:    Object.freeze({ score: 20, grow: 0, weight: 0 }),
  item:   Object.freeze({ score: 0, grow: 0, weight: 0 }),
  shard:  Object.freeze({ score: 150, grow: 0, weight: 0 }), // Exit Shard: explicit placement only
});

/** Tunables (integer ticks / milliseconds). */
export const TUNING = Object.freeze({
  BASE_TICK_MS: 170,
  MIN_TICK_MS: 70,
  LEVEL_STEP_MS: 9,
  LEVEL_EVERY: 4,          // pickups per difficulty level
  START_LENGTH: 5,
  MAX_PICKUPS: 3,
  COMBO_WINDOW: 220,       // ticks before the combo chain decays
  STARVE_LIMIT: 500,       // ticks without fruit before starvation bites
  STARVE_DROP_EVERY: 6,    // drop a tail segment every N starved ticks
  MIN_LENGTH: 3,
  PHASE_TICKS: 260,        // ring powerup: pass through body & crystals
  CRYSTAL_FEED_SCORE: 50,  // ring phase: eating a crystal feeds like fruit, worth golden-fruit points
  SLOW_TICKS: 420,         // chill powerup: doubled tick interval
  PRISM_TICKS: 600,        // prism powerup: double points
  SLOWDOWN_DIV: 2,         // spacebar slowdown: snake acts every N ticks (1 = off)
  CRYSTAL_BASE_EVERY: 150, // ticks between crystal spawns at level 1
  CRYSTAL_MIN_EVERY: 60,
  TURN_BUFFER_MAX: 2,
  MAX_CRYSTALS: 140,
});

// ---------------------------------------------------------------------------
// CANONICAL ORIENTATION KERNEL (RC5 resolution).
//
// This is the ONLY frame definition in the codebase. frameOf/rot90/TURN are
// derived, canonical, and reversal-proof by construction; do not reimplement
// them elsewhere. The sim's interchange format is ABSOLUTE direction indices
// (see world.applyHeading); relative intent names exist only at the input
// boundary and the replay format. The view's TravelFrame (gl/frame.js) is a
// DISPLAY-only carried frame (camera continuity + screen→grid snapping) and
// never defines what a turn means — the shell's resolveCameraIntent is the
// single sanctioned bridge between the two.
//
// Frame for each heading f:
//   right = f × worldUp   (fallback +z when f is vertical)
//   up    = right × f
//   left  = rotate f +90° about `up`;  right-turn = -90° about `up`
//   up    = rotate f +90° about `right`; down = -90° about `right`
// 90° rotations of unit axes are exact integers and can never be a
// reversal, so the table is reversal-proof by construction.
// ---------------------------------------------------------------------------

const WORLD_UP = Object.freeze([0, 1, 0]);

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function isZero3(v) {
  return v[0] === 0 && v[1] === 0 && v[2] === 0;
}

/** Rodrigues rotation of unit vector v by ±90° about unit axis a (exact). */
function rot90(v, a, sign) {
  const d = a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
  const c = cross3(a, v);
  return [
    Math.round(c[0] * sign + a[0] * d),
    Math.round(c[1] * sign + a[1] * d),
    Math.round(c[2] * sign + a[2] * d),
  ];
}

function frameOf(dirIdx) {
  const f = DIRS[dirIdx];
  const fv = [f.dx, f.dy, f.dz];
  let r = cross3(fv, WORLD_UP);
  if (isZero3(r)) r = [0, 0, 1];
  const u = cross3(r, fv);
  return { f: fv, r, u };
}

function dirIndexOf(v) {
  for (let i = 0; i < DIRS.length; i++) {
    const d = DIRS[i];
    if (d.dx === v[0] && d.dy === v[1] && d.dz === v[2]) return i;
  }
  throw new Error('rot90 produced a non-direction vector');
}

const INTENTS = Object.freeze(['left', 'right', 'up', 'down']);

/** TURN[dirIdx][intentIdx] -> new dirIdx. Intent order: left,right,up,down. */
export const TURN = Object.freeze(DIRS.map((_, dir) => {
  const { f, r, u } = frameOf(dir);
  return Object.freeze(INTENTS.map((intent) => {
    let out;
    if (intent === 'left') out = rot90(f, u, +1);
    else if (intent === 'right') out = rot90(f, u, -1);
    else if (intent === 'up') out = rot90(f, r, +1);
    else out = rot90(f, r, -1);
    return dirIndexOf(out);
  }));
}));

export const INTENT_INDEX = Object.freeze(
  INTENTS.reduce((m, name, i) => Object.assign(m, { [name]: i }), {})
);

/**
 * Inverse map: INTENT[dirIdx][absDirIdx] -> intent name ('' when the
 * absolute direction is not reachable with one relative turn, i.e.
 * straight ahead or a reversal).
 */
export const INTENT = Object.freeze(DIRS.map((_, dir) => {
  const row = ['', '', '', '', '', ''];
  for (let i = 0; i < INTENTS.length; i++) {
    row[TURN[dir][i]] = INTENTS[i];
  }
  return Object.freeze(row);
}));

/** Convert an absolute heading change to a heading-relative intent. */
export function intentFor(dirIdx, absDirIdx) {
  return INTENT[dirIdx][absDirIdx];
}