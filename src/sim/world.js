/**
 * Serpentine world simulation: pure, deterministic, integer-grid.
 * No floats, no wall-clock, no DOM/WebGL imports. Replays are
 * byte-identical from (seed, options, inputLog).
 * @module sim/world
 */

import {
  TUNING, DIRS, PICKUP_TUNING,
  TURN, INTENT_INDEX, OPPOSITE, cellKey, keyX, keyY, keyZ,
} from './constants.js';
import { LEVEL1, idxOf, idxX, idxY, idxZ } from './arena.js';
import { buildPanels, validateHazard } from './walls.js';
import { hashState } from './rng.js';
import { isFree, spawnIsSafe } from './bfs.js';
import { eligibleZones, eligibleCrystalZones, zoneAt, zoneAtKind, spawnBounds } from './zones.js';

export { hashState };
export { flood } from './bfs.js';

/**
 * @typedef {'normal'|'wrapped'|'sandbox'} Mode
 * @typedef {'left'|'right'|'up'|'down'} Intent
 * @typedef {{kind:string, idx:number}} Pickup
 *
 * @typedef {Object} WorldOptions
 * @property {number} [seed=1]
 * @property {Mode} [mode='normal']
 * @property {number} [length]
 * @property {import('./zones.js').Zone[]} [zones=[]] spawn zones with per-zone food economy (default: none — a bare world spawns nothing)
 * @property {Array<{id:string, cells:Int32Array}>} [doors] interior door cells (solid until the matching key is eaten)
 * @property {Array<{cells:Int32Array, axis?:'x'|'y'|'z', hazard?:'safe'|'stop'|'kill', lethal?:boolean, zones?:Array<{box:{x0:number,y0:number,z0:number,x1:number,y1:number,z1:number}, hazard?:'safe'|'stop'|'kill', lethal?:boolean}>}>} [walls] interior wall cells, grouped into 2D panels. `axis` declares the panel plane (optional — auto-detected when absent). Per-cell outcome resolves safe/stop/kill: per-block zone (`hazard`, or legacy `lethal`) > per-group (`hazard`, or legacy `lethal`) > per-level `hazardPolicy` > default 'kill'. `safe` cells are pass-through (not solid); `stop` cells bump+pin; `kill` cells are lethal (shield absorbs one).
 * @property {{walls?:'kill'|'stop'|'safe'}} [hazardPolicy] per-level default wall outcome for UNLABELED groups (default 'kill')
 * @property {number} [maxPickups=3] global pickup safety cap (per-level override; per-zone concurrent is the real ceiling)
 * @property {{starvation?:boolean, selfCollision?:boolean}} [rules] death rules. starvation defaults OFF (opt-in; hunger clock still runs, tail shedding disabled unless enabled). selfCollision defaults ON (opt-out; the snake dies on its own body unless disabled).
 * @property {Array<{keyId:string, x:number, y:number, z:number}>} [keys] explicit key placements
 * @property {Array<{itemId:string, x:number, y:number, z:number}>} [items] explicit consumable placements
 * @property {Array<{x:number, y:number, z:number}>} [shards] explicit Exit Shard placements (goal objects)
 * @property {Object} [goal] declarative goal descriptor (see goalMet)
 * @property {{x:number, y:number, z:number}} [spawn] head spawn cell override (default: arena centre)
 * @property {Object<string,number>} [inventory] starting inventory counts
 *
 * @typedef {Object} WorldState
 * @property {number} tick
 * @property {Mode} mode
 * @property {{x:number,y:number,z:number,count:number}} arena arena descriptor
 * @property {import('./zones.js').Zone[]} zones spawn zones (food economy)
 * @property {Object<string,number>} zoneStock remaining fruit stock per zone name
 * @property {Array<{id:string, cells:Int32Array}>} doors interior door descriptors
 * @property {Object<string,boolean>} openDoors doorId -> open
 * @property {Set<number>} walls flat idx set of interior wall cells
 * @property {Set<number>} lethalWalls subset of `walls` that kill on contact
 * @property {Set<number>} stopWalls subset of `walls` that bump+pin (never lethal)
 * @property {Set<number>} safeWalls subset of `walls` that are pass-through (not solid)
 * @property {import('./walls.js').WallPanel[]} wallPanels 2D panel structure (built once, frozen per world)
 * @property {Int32Array} cellPanel flat idx -> panel id (-1 = not a wall)
 * @property {{starvation:boolean, selfCollision:boolean}} rules resolved optional death rules
 * @property {Object<string,number>} inventory consumable counts (itemId -> count)
 * @property {boolean} shieldActive true while an armed shield awaits a lethal hit
 * @property {boolean} pinned single-collision latch: the snake stopped against
 *   a hazard and holds still (no further collision events) until steered
 * @property {Object<string,number>} collected pickup kinds eaten (goal progress)
 * @property {Object} goal level goal descriptor (null = no goal)
 * @property {Object<string,number>} goalEaten fruit eaten per zone name (goal progress)
 * @property {{via:string}|null} won set once the goal completes
 * @property {number[]} body cell keys, head first
 * @property {Int32Array} occ occupancy (flat idx -> 0 empty, else body pos+1)
 * @property {Uint8Array} crystalMap
 * @property {Set<number>} crystals flat idx set
 * @property {Map<number,Pickup>} pickups flat idx -> pickup
 * @property {number} dir
 * @property {number[]} turnBuffer queued ABSOLUTE direction indices (canonical
 *   interchange format — relative intent names never enter the sim state)
 * @property {number} score
 * @property {number} combo
 * @property {number} comboTicks
 * @property {number} grow pending tail-grow segments
 * @property {number} eaten
 * @property {number} phaseTicks
 * @property {number} slowTicks
 * @property {number} prismTicks
 * @property {number} starveTicks
 * @property {number} nextCrystalTick
 * @property {boolean} dead
 * @property {number} snakeDiv snake motion divisor: act every N ticks (1 = full rate)
 * @property {number} snakeAcc ticks accumulated toward the next snake action
 * @property {boolean} snakeMoved true when the snake acted on the latest tick
 * @property {number} snakeVisDiv snakeDiv snapshot at the latest tick (render mapping)
 * @property {string} deathCause
 * @property {number} rngState internal PRNG word (for hashing)
 */

/** Create a fresh world. @param {WorldOptions} [options] @returns {WorldState} */
export function createWorld(options = {}) {
  const seed = (options.seed ?? 1) >>> 0;
  const mode = options.mode ?? 'normal';
  const length = options.length ?? TUNING.START_LENGTH;
  const arena = options.arena ?? LEVEL1;
  const zones = options.zones ?? [];
  // Global pickup safety cap (per-level override). Per-zone `concurrent` is the
  // real ceiling; this is a backstop so no world can exceed a sane map total.
  const maxPickups = options.maxPickups ?? TUNING.MAX_PICKUPS;
  const doors = options.doors ?? [];
  const walls = options.walls ?? [];
  const keys = options.keys ?? [];
  const items = options.items ?? [];
  const goal = options.goal ?? null;
  if (goal) validateGoal(goal); // fail-fast: invalid goal shapes throw here, not mid-replay
  const spawn = options.spawn ?? null;

  // Wall panels + per-cell hazard resolution, ONCE here (per-block zone >
  // per-group flag > per-level hazard policy > default 'kill'). Doors keep
  // their own mode-based lethality and are never affected by wall flags.
  // Panels are built from frozen descriptor data → replay-safe by
  // construction (they never join the replay hash).
  const { panels, cellPanel } = buildPanels(walls, arena);
  const wallSet = new Set();
  const lethalWalls = new Set();
  const stopWalls = new Set();
  const safeWalls = new Set();
  const policyHazard = options.hazardPolicy?.walls;
  if (policyHazard !== undefined) validateHazard(policyHazard, "hazardPolicy.walls");
  for (const w of walls) {
    // Group-level outcome: explicit hazard > legacy lethal flag > unlabeled.
    let groupHazard;
    if (w.hazard !== undefined) {
      groupHazard = validateHazard(w.hazard, 'group');
    } else if (w.lethal === false) {
      groupHazard = 'stop'; // legacy non-lethal = stop+pin
    } else if (w.lethal === true) {
      groupHazard = 'kill';
    } else {
      groupHazard = policyHazard ?? 'kill'; // policy applies only to UNLABELED groups
    }
    for (const c of w.cells) {
      if (!Number.isInteger(c) || c < 0 || c >= arena.count) {
        throw new RangeError(`wall cell ${c} out of arena bounds`);
      }
      wallSet.add(c);
      let hazard = groupHazard;
      // Per-block rectangular zones override everything below them.
      if (w.zones) {
        const wx = idxX(arena, c);
        const wy = idxY(arena, c);
        const wz = idxZ(arena, c);
        for (const zone of w.zones) {
          validateWallBox(zone.box, arena);
          if (wx >= zone.box.x0 && wx <= zone.box.x1 &&
              wy >= zone.box.y0 && wy <= zone.box.y1 &&
              wz >= zone.box.z0 && wz <= zone.box.z1) {
            hazard = zone.hazard !== undefined
              ? validateHazard(zone.hazard, 'zone')
              : (zone.lethal === false ? 'stop' : 'kill'); // legacy zone flag
            break;
          }
        }
      }
      if (hazard === 'kill') lethalWalls.add(c);
      else if (hazard === 'safe') safeWalls.add(c);
      else stopWalls.add(c);
    }
  }
  // Optional death rules (frozen per world — replay-safe by construction).
  const rules = {
    // Starvation is OFF by default (positive opt-in): the hunger clock always
    // runs, but tail shedding only happens when a level explicitly enables it.
    starvation: options.rules?.starvation === true,
    // Self-collision is ON by default: the snake dies on its own body unless a
    // level explicitly disables it.
    selfCollision: options.rules?.selfCollision !== false,
    // Planar is OFF by default: pitch headings (up/down) are legal. When ON the
    // snake's headings are restricted to the four side directions — pitch turns
    // are silently dropped. The world geometry itself stays fully 3D; only the
    // snake is planar. Frozen per world — replay-safe by construction.
    planar: options.rules?.planar === true,
  };

  /** @type {WorldState} */
  const state = {
    tick: 0,
    mode,
    arena,
    zones,
    maxPickups,
    body: [],
    occ: new Int32Array(arena.count),
    crystalMap: new Uint8Array(arena.count),
    crystals: new Set(),
    pickups: new Map(),
    zoneStock: {},
    doors,
    openDoors: {},
    walls: wallSet,
    lethalWalls,
    stopWalls,
    safeWalls,
    wallPanels: panels,
    cellPanel,
    rules,
    inventory: {},
    shieldActive: false,
    pinned: false,
    collected: {},
    goal,
    goalEaten: {},
    won: null,
    dir: options.dir ?? 0,
    turnBuffer: [],
    score: 0,
    combo: 0,
    comboTicks: 0,
    grow: 0,
    eaten: 0,
    phaseTicks: 0,
    slowTicks: 0,
    prismTicks: 0,
    starveTicks: 0,
    // Crystal cadence is a GLOBAL timing modifier; placement is zone-driven.
    // No crystal zone declared -> Infinity -> zero crystals, ever (positive
    // opt-in). The cadence only fires for levels that declare a crystal zone.
    nextCrystalTick: zones.some((z) => z.kind === 'crystal') ? TUNING.CRYSTAL_BASE_EVERY : Infinity,
    dead: false,
    snakeDiv: 1,
    snakeAcc: 0,
    snakeMoved: false,
    snakeVisDiv: 1,
    deathCause: '',
    rngState: seed,
  };

  // Internal PRNG: we keep the raw word in state for hashing and derive
  // the stream from it so replays stay byte-identical.
  let rngWord = seed;
  const nextRand = () => {
    rngWord = (rngWord + 0x6D2B79F5) | 0;
    let t = Math.imul(rngWord ^ (rngWord >>> 15), 1 | rngWord);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const out = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    state.rngState = rngWord >>> 0;
    return out;
  };
  state._rand = nextRand;

  // Initial body: straight run heading +x. Spawn cell is overridable (levels
  // with interior architecture place the snake deliberately, e.g. behind a wall).
  // `body` (explicit cell-key list, head first) overrides the straight run —
  // tutorial levels use it to lay the snake in a deliberate shape.
  const hy = spawn ? spawn.y : (arena.y / 2) | 0;
  const hz = spawn ? spawn.z : (arena.z / 2) | 0;
  const hx0 = spawn ? spawn.x : ((arena.x / 2) | 0) + length - 1;
  if (options.body && options.body.length > 0) {
    for (let i = 0; i < options.body.length; i++) {
      const k = options.body[i];
      state.body.push(k);
      state.occ[idxOf(arena, keyX(k), keyY(k), keyZ(k))] = i + 1;
    }
  } else {
    for (let i = 0; i < length; i++) {
      const x = hx0 - i;
      const idx = idxOf(arena, x, hy, hz);
      state.body.push(cellKey(x, hy, hz));
      state.occ[idx] = i + 1;
    }
  }

  // Food economy: seed remaining stock per zone (Infinity = unlimited).
  for (const z of zones) state.zoneStock[z.name] = z.stock;
  // Doors start closed.
  for (const d of doors) state.openDoors[d.id] = false;

  // Initial pickups.
  for (let i = 0; i < state.maxPickups; i++) spawnPickup(state, nextRand);

  // Explicit level placements (keys, items) go on top: they override any
  // fruit that happened to land on the same cell during the initial spawn.
  for (const k of keys) {
    const idx = idxOf(arena, k.x, k.y, k.z);
    state.pickups.set(idx, { kind: 'key', idx, keyId: k.keyId });
  }
  for (const it of items) {
    const idx = idxOf(arena, it.x, it.y, it.z);
    state.pickups.set(idx, { kind: 'item', idx, itemId: it.itemId });
  }
  // Exit Shards: explicit goal objects, placed by the level descriptor.
  for (const sh of options.shards ?? []) {
    const idx = idxOf(arena, sh.x, sh.y, sh.z);
    state.pickups.set(idx, { kind: 'shard', idx });
  }
  // Explicit crystal placements (tutorial levels): deterministic hazard
  // geometry. Auto-spawn is zone-driven — it only runs if the level declares a
  // crystal zone (see addCrystal), so curated levels stay curated.
  for (const c of options.crystals ?? []) {
    const idx = idxOf(arena, c.x, c.y, c.z);
    if (state.crystalMap[idx] === 0) {
      state.crystals.add(idx);
      state.crystalMap[idx] = 1;
    }
  }
  // Explicit pickup placements (tutorial levels): deterministic ring/chill/
  // prism placements. Overrides any random pickup on the same cell. Frozen
  // descriptor data → replay-safe by construction (same path as keys/items).
  for (const p of options.pickups ?? []) {
    const idx = idxOf(arena, p.x, p.y, p.z);
    const pickup = { kind: p.kind, idx };
    if (p.itemId !== undefined) pickup.itemId = p.itemId;
    if (p.keyId !== undefined) pickup.keyId = p.keyId;
    state.pickups.set(idx, pickup);
  }
  // Inventory seed (global upgrades / provided items arrive via options).
  for (const [id, n] of Object.entries(options.inventory ?? {})) state.inventory[id] = n;
  return state;
}

/** Difficulty level (1-based) from pickups eaten. */
export function levelOf(state) {
  return 1 + Math.floor(state.eaten / TUNING.LEVEL_EVERY);
}

/**
 * Current tick interval in ms for the HUD `TEMPO` readout.
 * Reflects SLOW when active.
 * @param {WorldState} state
 * @returns {number}
 */
export function currentTickMs(state) {
  const base = Math.max(
    TUNING.MIN_TICK_MS,
    TUNING.BASE_TICK_MS - (levelOf(state) - 1) * TUNING.LEVEL_STEP_MS
  );
  return state.slowTicks > 0 ? base * 2 : base;
}

/**
 * Queue an ABSOLUTE heading change (the sim's canonical command interface).
 *
 * RC5 hardening: the sim's interchange format is absolute direction indices,
 * not relative intent names. Fail-fast contract:
 *   - non-integer or out-of-range index → throws (programming error);
 *   - reversal or straight-ahead → returns false (never a legal turn);
 *   - dead world or full buffer → returns false.
 * Buffered entries are applied one per step by stepSnake.
 * @param {WorldState} state
 * @param {number} absDirIdx DIRS index (0–5)
 * @returns {boolean} whether the heading was buffered
 */
export function applyHeading(state, absDirIdx) {
  if (!Number.isInteger(absDirIdx) || absDirIdx < 0 || absDirIdx >= DIRS.length) {
    throw new RangeError(`applyHeading: direction index out of range: ${absDirIdx}`);
  }
  // Planar worlds: pitch headings (4/5) are illegal — silently dropped with the
  // same contract as a reversal (player input is legitimate, not a bug).
  if (state.rules.planar && absDirIdx >= 4) return false;
  if (state.dead) return false;
  // Validate against the PROJECTED heading — the queue tail (the direction
  // the snake will actually hold when this turn is applied), or the current
  // heading when the queue is empty. Buffered turns apply one per step, so
  // the second quarter of a U-turn is legal relative to the first even
  // though it would be a reversal against the current heading. Empty-buffer
  // behaviour is unchanged: a single reversal / straight-ahead is rejected.
  const ref = state.turnBuffer.length
    ? state.turnBuffer[state.turnBuffer.length - 1]
    : state.dir;
  if (absDirIdx === ref || absDirIdx === OPPOSITE[ref]) return false;
  if (state.turnBuffer.length >= TUNING.TURN_BUFFER_MAX) {
    // Replace-last overflow: rather than dropping the press, replace the
    // most-recent queued turn. Re-validate against the tail that remains
    // after the swap so the incoming turn is always a legal 90° — never an
    // accidental reversal. An illegal swap is rejected and the buffer is
    // left intact. Deterministic, and hashState covers turnBuffer, so this
    // is replay-safe by construction.
    const refAfter =
      state.turnBuffer.length > 1
        ? state.turnBuffer[state.turnBuffer.length - 2]
        : state.dir;
    if (absDirIdx === refAfter || absDirIdx === OPPOSITE[refAfter]) return false;
    state.turnBuffer[state.turnBuffer.length - 1] = absDirIdx;
    return true;
  }
  state.turnBuffer.push(absDirIdx);
  return true;
}

/**
 * Parse a relative intent name at the input boundary and queue the resulting
 * absolute heading. Thin wrapper over applyHeading via the canonical kernel
 * (constants.TURN) — relative names never enter sim state.
 * @param {WorldState} state
 * @param {Intent} intent
 * @returns {boolean} whether the intent was buffered
 */
export function applyIntent(state, intent) {
  if (state.dead) return false;
  if (!(intent in INTENT_INDEX)) return false;
  // Resolve against the PROJECTED heading (queue tail, or current heading
  // when empty) — the same reference applyHeading validates against — so
  // chained relative turns chain correctly.
  const ref = state.turnBuffer.length
    ? state.turnBuffer[state.turnBuffer.length - 1]
    : state.dir;
  return applyHeading(state, TURN[ref][INTENT_INDEX[intent]]);
}

/**
 * Set the snake's motion divisor: the snake acts (turns + moves) once every
 * `div` ticks while the environment keeps ticking. `div = 1` restores full
 * rate. Used by the spacebar slowdown — purely snake-local: crystals,
 * starve pressure and powerup timers are unaffected.
 * @param {WorldState} state
 * @param {number} div positive integer (1 = full rate)
 * @returns {boolean} whether it was applied
 */
export function setSnakeDiv(state, div) {
  if (state.dead) return false;
  if (!Number.isInteger(div) || div < 1) return false;
  state.snakeDiv = div;
  return true;
}

/**
 * Spawn one pickup of the level, rule-driven. The ONLY source of auto-spawned
 * pickups is the level's declared zones — there is no global lottery. A kind
 * appears only if some zone declares it (so a fruit-only tutorial can never
 * leak power-ups). Among eligible zones we pick one by each zone's declared
 * weight (default 1); zones are frozen at world creation, so the choice is
 * replay-safe.
 * @param {import('./world.js').WorldState} state
 * @param {() => number} rand
 * @returns {number} the cell index the pickup landed on, or -1
 */
function spawnPickup(state, rand) {
  if (state.pickups.size >= state.maxPickups) return -1;
  const eligible = eligibleZones(state);
  if (eligible.length === 0) return -1;
  // Weighted pick among eligible zones (per-zone declared weight).
  let total = 0;
  for (const z of eligible) total += z.weight;
  let roll = rand() * total;
  let zone = eligible[eligible.length - 1];
  for (const z of eligible) {
    roll -= z.weight;
    if (roll < 0) { zone = z; break; }
  }
  const idx = findZoneCell(state, zone, rand);
  if (idx < 0) return -1;
  // Never stack a new pickup on an existing one: keys/items are explicit and
  // must survive, and respawns degrade gracefully by skipping the tick.
  if (state.pickups.has(idx)) return -1;
  state.pickups.set(idx, { kind: zone.kind, idx });
  return idx;
}

/**
 * True when `idx` is a cell of a door that is still closed. Doors are
 * architecture: solid regardless of ring phase (the snake never tunnels
 * through them).
 * @param {WorldState} state
 * @param {number} idx flat cell index
 * @returns {boolean}
 */
function closedDoorAt(state, idx) {
  for (const d of state.doors) {
    if (state.openDoors[d.id]) continue;
    for (let i = 0; i < d.cells.length; i++) {
      if (d.cells[i] === idx) return true;
    }
  }
  return false;
}

/**
 * True when `idx` is blocked for movement AND spawning: an interior wall
 * cell or a closed door cell. Walls never open; doors open via their key.
 * @param {WorldState} state
 * @param {number} idx flat cell index
 * @returns {boolean}
 */
function solidAt(state, idx) {
  // Safe walls are pass-through decoration: present in `walls` but not solid.
  return (state.walls.has(idx) && !state.safeWalls.has(idx)) || closedDoorAt(state, idx);
}

/**
 * Validate a wall-zone bounding box: integer fields, axis-aligned ordering,
 * fully inside the arena. Called at world-creation time so bad descriptors
 * fail loudly instead of silently mis-resolving lethality.
 * @param {{x0:number,y0:number,z0:number,x1:number,y1:number,z1:number}} b
 * @param {{x:number,y:number,z:number}} arena
 */
function validateWallBox(b, arena) {
  if (!b || typeof b !== 'object') throw new RangeError('wall zone box must be an object');
  for (const k of ['x0', 'y0', 'z0', 'x1', 'y1', 'z1']) {
    if (!Number.isInteger(b[k])) throw new RangeError(`wall zone box field ${k} must be an integer`);
  }
  if (b.x0 > b.x1 || b.y0 > b.y1 || b.z0 > b.z1) {
    throw new RangeError('wall zone box is not axis-aligned');
  }
  if (b.x0 < 0 || b.y0 < 0 || b.z0 < 0 ||
      b.x1 >= arena.x || b.y1 >= arena.y || b.z1 >= arena.z) {
    throw new RangeError('wall zone box out of arena bounds');
  }
}

/**
 * Find a safe cell inside a zone's inset spawn bounds. Deterministic given
 * `rand`; falls back to a full sweep of the region. Returns -1 when the
 * region is empty or every cell is unsafe (graceful degradation).
 */
function findZoneCell(state, zone, rand, attempts = 64) {
  const a = state.arena;
  const b = spawnBounds(zone, a);
  const nx = b.x1 - b.x0 + 1, ny = b.y1 - b.y0 + 1, nz = b.z1 - b.z0 + 1;
  if (nx <= 0 || ny <= 0 || nz <= 0) return -1;
  const total = nx * ny * nz;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const off = Math.floor(rand() * total) % total;
    const idx = idxOf(a, b.x0 + off % nx, b.y0 + Math.floor(off / nx) % ny,
      b.z0 + Math.floor(off / (nx * ny)));
    if (spawnIsSafe(state, idx) && !solidAt(state, idx)) return idx;
  }
  for (let z = b.z0; z <= b.z1; z++) {
    for (let y = b.y0; y <= b.y1; y++) {
      for (let x = b.x0; x <= b.x1; x++) {
        const idx = idxOf(a, x, y, z);
        if (spawnIsSafe(state, idx) && !solidAt(state, idx)) return idx;
      }
    }
  }
  return -1;
}

function addCrystal(state, rand) {
  if (state.crystals.size >= TUNING.MAX_CRYSTALS) return -1;
  // Crystal spawning is zone-driven and positive-only: a crystal appears only
  // if the level declares an eligible crystal zone. No crystal zone -> no
  // crystal, ever. The global cadence (caller) is a timing modifier; the zones
  // decide WHERE and WHETHER a crystal spawns.
  const eligible = eligibleCrystalZones(state);
  if (eligible.length === 0) return -1;
  // Weighted pick among eligible crystal zones (same pattern as spawnPickup).
  let total = 0;
  for (const z of eligible) total += z.weight;
  let roll = rand() * total;
  let zone = eligible[eligible.length - 1];
  for (const z of eligible) {
    roll -= z.weight;
    if (roll < 0) { zone = z; break; }
  }
  const idx = findZoneCell(state, zone, rand);
  if (idx < 0) return -1;
  // Never place a crystal on an existing crystal or pickup.
  if (state.crystalMap[idx] !== 0 || state.pickups.has(idx)) return -1;
  // Charge the zone's production budget (stock = total crystals it may spawn).
  const left = state.zoneStock[zone.name];
  if (Number.isFinite(left) && left > 0) state.zoneStock[zone.name] = left - 1;
  state.crystals.add(idx);
  state.crystalMap[idx] = 1;
  return idx;
}

/** Step coordinates for the current heading, applying torus wrap if wrapped. */
function stepCell(state) {
  const a = state.arena;
  const head = state.body[0];
  const d = DIRS[state.dir];
  let x = keyX(head) + d.dx;
  let y = keyY(head) + d.dy;
  let z = keyZ(head) + d.dz;
  if (state.mode === 'wrapped') {
    x = ((x % a.x) + a.x) % a.x;
    y = ((y % a.y) + a.y) % a.y;
    z = ((z % a.z) + a.z) % a.z;
    return { x, y, z, idx: idxOf(a, x, y, z), out: false };
  }
  const out = x < 0 || x >= a.x || y < 0 || y >= a.y || z < 0 || z >= a.z;
  return { x, y, z, idx: out ? -1 : idxOf(a, x, y, z), out };
}

/**
 * Advance the world by one discrete tick. Mutates `state` and returns the
 * emitted event list:
 *  - {type:'turn', dir}
 *  - {type:'move', from, to}
 *  - {type:'bump', cell}          sandbox wall stop
 *  - {type:'pickup', kind, cell, points, combo}
 *  - {type:'phase'|'slow'|'prism', ticks}
 *  - {type:'crystal', cell}
 *  - {type:'starve', cell}
 *  - {type:'level', level}
 *  - {type:'key', keyId}
 *  - {type:'item-got', itemId, cell}
 *  - {type:'shield', cell}            armed shield absorbed a lethal hit
 *  - {type:'goal', via}               level goal completed (state.won set)
 *  - {type:'death', cause, cell}
 * useItem() additionally returns {type:'item', itemId} when it fires.
 * @param {WorldState} state
 * @returns {Object[]}
 */
export function step(state) {
  const events = [];
  if (state.dead) return events;
  const rand = state._rand;
  state.tick++;

  // Entity motion: the tick is a uniform environment pulse; the snake owns
  // its own movement rate (snakeDiv = act every N ticks). Environment
  // systems (combo decay, starve, powerup timers, crystal spawning) run on
  // every tick regardless, so slowdown is snake-local by construction.
  state.snakeAcc++;
  const snakeActs = state.snakeAcc >= state.snakeDiv;
  state.snakeMoved = snakeActs;
  state.snakeVisDiv = state.snakeDiv;
  if (snakeActs) state.snakeAcc -= state.snakeDiv;

  // Snake action pipeline (turn, move, collision, pickups); skipped on
  // ticks where the snake is between moves. True means it died this tick.
  if (snakeActs && stepSnake(state, events)) return finish(state, events);

  // 6. Combo decay.
  if (state.comboTicks > 0) {
    state.comboTicks--;
    if (state.comboTicks === 0) state.combo = 0;
  }

  // 7. Starvation pressure. The hunger clock ALWAYS runs (it is a
  // score-modifier hook); the tail-shedding consequence is gated by the
  // level's starvation rule so bodies never shrink on starvation-off levels.
  state.starveTicks++;
  if (state.rules.starvation &&
      state.starveTicks > TUNING.STARVE_LIMIT &&
      state.body.length > TUNING.MIN_LENGTH &&
      state.starveTicks % TUNING.STARVE_DROP_EVERY === 0) {
    const dropped = state.body.pop();
    rebuildOcc(state);
    void dropped;
    events.push({ type: 'starve', cell: state.body[state.body.length - 1] });
  }

  // 8. Powerup timers.
  if (state.phaseTicks > 0) state.phaseTicks--;
  if (state.slowTicks > 0) state.slowTicks--;
  if (state.prismTicks > 0) state.prismTicks--;

  // 9. Crystal spawning (reachability-checked).
  if (state.tick >= state.nextCrystalTick) {
    const lvl = levelOf(state);
    const every = Math.max(
      TUNING.CRYSTAL_MIN_EVERY,
      TUNING.CRYSTAL_BASE_EVERY - (lvl - 1) * 10
    );
    state.nextCrystalTick = state.tick + every;
    const c = addCrystal(state, rand);
    if (c >= 0) {
      events.push({
        type: 'crystal',
        cell: cellKey(idxX(state.arena, c), idxY(state.arena, c), idxZ(state.arena, c)),
      });
    }
  }

  return finish(state, events);
}

/**
 * The snake-side of a tick: buffered turn, move, collision resolution and
 * pickups. Runs only on ticks where the snake's motion accumulator fires
 * (see step); the environment sections of step run every tick regardless.
 * Returns true if the snake died this tick.
 * @param {WorldState} state
 * @param {Object[]} events
 * @returns {boolean}
 */
function stepSnake(state, events) {
  const rand = state._rand;
  // Frozen-head guard: consuming a buffered turn below clears the pin latch
  // immediately, so capture it BEFORE that — the self-collision branch needs
  // to tell "head was frozen when this tick started" from "head was moving".
  const wasPinned = state.pinned;

  // 1. Consume at most one buffered ABSOLUTE heading (turnBuffer holds DIRS
  // indices — validated non-reversal by applyHeading at enqueue). A real
  // heading change releases the pinned latch (single-collision rule): the
  // player has reacted, so the snake may commit to the new heading.
  if (state.turnBuffer.length > 0) {
    const newDir = state.turnBuffer.shift();
    if (newDir !== state.dir) {
      state.dir = newDir;
      state.pinned = false;
      events.push({ type: 'turn', dir: newDir });
    }
  }

  // 2. Resolve the target cell.
  const target = stepCell(state);
  const headKey = state.body[0];
  const tailIdx = idxOf(state.arena, keyX(state.body[state.body.length - 1]),
    keyY(state.body[state.body.length - 1]), keyZ(state.body[state.body.length - 1]));
  const willGrow = state.grow > 0;
  const tailVacates = !willGrow; // tail leaves its cell this tick unless growing

  // 3. Collision resolution. Lethal INTERIOR outcomes (wall/self/crystal/
  // door) route through the shield first: an armed shield absorbs exactly one
  // lethal hit, converting it to the sandbox-style non-lethal fallback for
  // that hazard. The arena BOUNDARY is the one exception — it is an UNAVOIDABLE
  // death: no shield or consumable absorbs it (reserved for future "revive"
  // items, hence the distinct 'bounds' cause). Wrapped mode has no boundary.
  // Single-collision rule (universal, all modes): a stopping collision
  // (boundary or interior architecture) fires exactly one bump and latches
  // `pinned` — the snake holds still with NO further collision events until
  // the player steers. If the new heading runs into a hazard, that is a
  // fresh collision (lethal without a shield).
  let moved = true;
  if (target.out) {
    if (state.pinned) {
      // Held against the boundary: silent until steered.
      moved = false;
    } else if (state.mode === 'sandbox') {
      // sandbox: walls are non-lethal — stop without ending the run.
      moved = false;
      state.pinned = true;
      events.push({ type: 'bump', cell: headKey });
    } else if (state.mode === 'normal') {
      // Boundary = unavoidable death. Shields/consumables never absorb it.
      kill(state, 'bounds', headKey, events);
      return true;
    }
  } else {
    const nidx = target.idx;
    const hitsSelf = state.occ[nidx] !== 0;
    const hitsCrystal = state.crystalMap[nidx] !== 0;
    const hitsSolid = solidAt(state, nidx); // interior wall or closed door
    const phase = state.phaseTicks > 0;
    // 4b. Body self-collision (skipped during phase; the vacating tail cell is
    // not lethal — the tail moves out this same tick). Gated by the level's
    // self-collision rule: when off, the body is passed through.
    if (hitsSelf && !(tailVacates && nidx === tailIdx) && !phase && state.rules.selfCollision) {
      if (wasPinned) {
        // Frozen-head guard: the head never vacated its cell, so the neck is
        // still adjacent — a body-hit is a BLOCKED move, not a death. Hold
        // still (silent, pinned) until the player steers somewhere free.
        // Moving self-collision stays lethal (handled below).
        moved = false;
        state.pinned = true;
      } else if (state.mode === 'sandbox' || consumeShield(state, events, headKey)) {
        // Non-lethal self: pass through (sandbox or shield).
      } else {
        kill(state, 'self', headKey, events);
        return true;
      }
    }
    if (hitsCrystal) {
      if (phase) {
        // Ring phase: the crystal is FEED, not a hazard. Eating it works like
        // fruit (grow 1, combo chain, starve clock reset) but is worth
        // golden-fruit points — the risk of threading the field pays off.
        // Deliberately does NOT touch state.eaten/goalEaten (eat goals and
        // the speed ramp count fruit only) and consumes no RNG.
        state.crystals.delete(nidx);
        state.crystalMap[nidx] = 0;
        state.combo++;
        state.comboTicks = TUNING.COMBO_WINDOW;
        const feedMult = state.prismTicks > 0 ? 2 : 1;
        const feedPoints = TUNING.CRYSTAL_FEED_SCORE * Math.max(1, state.combo) * feedMult;
        state.score += feedPoints;
        state.grow += 1;
        state.starveTicks = 0;
        events.push({
          type: 'crystal-feed',
          cell: cellKey(idxX(state.arena, nidx), idxY(state.arena, nidx), idxZ(state.arena, nidx)),
          points: feedPoints,
        });
      } else if (state.mode === 'sandbox' || consumeShield(state, events, headKey)) {
        // Non-lethal crystals: shatter them instead of dying.
        state.crystals.delete(nidx);
        state.crystalMap[nidx] = 0;
        events.push({ type: 'shatter', cell: cellKey(idxX(state.arena, nidx), idxY(state.arena, nidx), idxZ(state.arena, nidx)) });
      } else {
        kill(state, 'crystal', headKey, events);
        return true;
      }
    }
    if (hitsSolid) {
      // Architecture is solid even during ring phase (no tunneling).
      // Stop walls (per-group/per-zone 'stop', legacy lethal:false) stop and
      // pin regardless of mode — no shield spent, no death. Safe walls never
      // reach here (solidAt excludes them).
      // Closed doors are GATES, not hazards: they bump+pin like stop walls in
      // every mode and never kill (2026-12-15 playtest directive). The shield
      // is NOT spent on a door bump (short-circuits before consumeShield).
      const hitsStopWall = state.stopWalls.has(nidx);
      const hitsDoor = closedDoorAt(state, nidx);
      if (state.pinned) {
        // Held against the architecture: silent until steered.
        moved = false;
      } else if (hitsStopWall || hitsDoor || state.mode === 'sandbox' || consumeShield(state, events, headKey)) {
        moved = false;
        state.pinned = true;
        events.push({ type: 'bump', cell: headKey });
      } else {
        // Shieldless kill-wall contact in normal/wrapped mode: run over.
        // Doors never reach here (handled above); sandbox never kills.
        kill(state, 'wall', headKey, events);
        return true;
      }
    }
  }

  // 4. Move.
  if (moved) {
    state.pinned = false;
    const nidx = target.idx;
    state.body.unshift(cellKey(target.x, target.y, target.z));
    state.occ[nidx] = state.body.length;
    if (willGrow) {
      state.grow--;
    } else {
      state.body.pop();
      // Tail-vacates exception: if the head just entered the tail cell,
      // the occupancy there now belongs to the head — do not clear it.
      if (nidx !== tailIdx) state.occ[tailIdx] = 0;
    }
    events.push({ type: 'move', from: headKey, to: state.body[0] });
  }

  const headIdx = idxOf(state.arena, keyX(state.body[0]), keyY(state.body[0]), keyZ(state.body[0]));

  // 5. Pickups.
  const pickup = state.pickups.get(headIdx);
  if (pickup) {
    state.pickups.delete(headIdx);
    // Charge one unit of stock to the zone this pickup's KIND grew in. Only
    // kind-matching zones count, so a ring eaten inside a fruit zone never
    // drains fruit stock. 'eat' goals stay fruit-scoped.
    const zone = zoneAtKind(state.zones, pickup.kind, target.x, target.y, target.z);
    if (zone) {
      const left = state.zoneStock[zone.name];
      if (Number.isFinite(left) && left > 0) state.zoneStock[zone.name] = left - 1;
      if (pickup.kind === 'fruit') {
        state.goalEaten[zone.name] = (state.goalEaten[zone.name] ?? 0) + 1;
      }
    }
    const tune = PICKUP_TUNING[pickup.kind];
    state.combo++;
    state.comboTicks = TUNING.COMBO_WINDOW;
    const mult = state.prismTicks > 0 ? 2 : 1;
    const points = tune.score * Math.max(1, state.combo) * mult;
    state.score += points;
    state.grow += tune.grow;
    state.eaten++;
    state.starveTicks = 0;
    events.push({
      type: 'pickup', kind: pickup.kind, cell: state.body[0],
      points, combo: state.combo,
    });
    if (pickup.kind === 'ring') {
      state.phaseTicks = Math.max(state.phaseTicks, TUNING.PHASE_TICKS);
      events.push({ type: 'phase', ticks: state.phaseTicks });
    } else if (pickup.kind === 'chill') {
      state.slowTicks = Math.max(state.slowTicks, TUNING.SLOW_TICKS);
      events.push({ type: 'slow', ticks: state.slowTicks });
    } else if (pickup.kind === 'prism') {
      state.prismTicks = Math.max(state.prismTicks, TUNING.PRISM_TICKS);
      events.push({ type: 'prism', ticks: state.prismTicks });
    } else if (pickup.kind === 'key' && pickup.keyId !== undefined) {
      // Eating a key opens every door whose id matches.
      for (const d of state.doors) {
        if (d.id === pickup.keyId) state.openDoors[d.id] = true;
      }
      events.push({ type: 'key', keyId: pickup.keyId });
    } else if (pickup.kind === 'item' && pickup.itemId !== undefined) {
      // Consumable pickup: goes into the inventory for useItem().
      state.inventory[pickup.itemId] = (state.inventory[pickup.itemId] ?? 0) + 1;
      events.push({ type: 'item-got', itemId: pickup.itemId, cell: state.body[0] });
    }
    // Explicit goal objects (Exit Shard): track per-kind counts for
    // 'collect' goals. Score/grow/combo already applied above.
    if (pickup.kind === 'shard') {
      state.collected.shard = (state.collected.shard ?? 0) + 1;
    }
    spawnPickup(state, rand);
    const lvl = levelOf(state);
    const prevLvl = 1 + Math.floor((state.eaten - 1) / TUNING.LEVEL_EVERY);
    if (lvl > prevLvl) events.push({ type: 'level', level: lvl });
  }

  // 6. Goal evaluation (declarative level goals; hybrid win detection — the
  // sim decides deterministically, the shell executes the outcome).
  evalGoal(state, events);

  return false;
}

/**
 * Consume an armed shield to absorb one lethal hit. Returns true when the
 * shield was spent (the caller then applies the non-lethal fallback for its
 * hazard: bump for walls/doors, pass-through for self, shatter for crystals).
 */
function consumeShield(state, events, cell) {
  if (!state.shieldActive) return false;
  state.shieldActive = false;
  events.push({ type: 'shield', cell });
  return true;
}

/**
 * Use a consumable from the inventory. 'shield' arms the shield (absorbs the
 * next lethal hit). Returns the emitted event, or null when the item could
 * not be used (missing, dead, already armed, or unknown id).
 * @param {WorldState} state
 * @param {string} itemId
 * @returns {{type:string, itemId:string}|null}
 */
export function useItem(state, itemId) {
  if (state.dead) return null;
  if ((state.inventory[itemId] ?? 0) <= 0) return null;
  if (itemId === 'shield') {
    if (state.shieldActive) return null; // one activation at a time
    state.inventory[itemId] -= 1;
    state.shieldActive = true;
    return { type: 'item', itemId };
  }
  return null; // unknown item id: nothing happens
}

/** Evaluate the level goal; on completion set state.won and emit 'goal'. */
function evalGoal(state, events) {
  if (!state.goal || state.won || state.dead) return;
  const via = goalMet(state, state.goal);
  if (via) {
    state.won = { via };
    events.push({ type: 'goal', via });
  }
}

/**
 * Validate a goal descriptor tree at world creation (fail-fast, asset-role
 * separation). Unknown goal types and collect goals without an explicit kind
 * throw RangeError here — before any tick runs. Crystals are hazards and
 * shards are goals; a goal must say exactly what it collects. anyOf/allOf
 * recurse into their sub-goals.
 */
function validateGoal(goal) {
  if (!goal) return;
  if (goal.anyOf) { for (const g of goal.anyOf) validateGoal(g); return; }
  if (goal.allOf) { for (const g of goal.allOf) validateGoal(g); return; }
  if (goal.type === 'eat' || goal.type === 'reach') return;
  if (goal.type === 'collect') {
    if (!goal.kind) throw new RangeError('collect goal requires an explicit kind (asset-role separation)');
    return;
  }
  throw new RangeError(`unknown goal type '${goal.type}' (goals must be eat/reach/collect or anyOf/allOf)`);
}

/**
 * Goal predicates. Supported shapes:
 *  - {type:'eat', zone, count, via}   eat `count` fruit grown in `zone`
 *  - {type:'reach', zone, via}        bring the head into `zone`
 *  - {type:'collect', kind, count, via}  eat `count` pickups of `kind`
 *  - {anyOf:[...goals], via}          first sub-goal to complete wins
 *  - {allOf:[...goals], via}          every sub-goal must complete (AND)
 * Returns the `via` tag when met, else null. Invalid shapes (unknown type,
 * collect without an explicit kind) throw at world creation via validateGoal.
 */
function goalMet(state, goal) {
  if (!goal) return null;
  if (goal.anyOf) {
    for (const sub of goal.anyOf) {
      const via = goalMet(state, sub);
      if (via) return goal.via ?? via; // the anyOf's own tag wins when set
    }
    return null;
  }
  if (goal.allOf) {
    // AND-composition: every sub-goal must be met (e.g. eat 3 in each room).
    for (const sub of goal.allOf) {
      if (!goalMet(state, sub)) return null;
    }
    return goal.via ?? 'clear';
  }
  if (goal.type === 'eat') {
    return (state.goalEaten[goal.zone] ?? 0) >= goal.count ? (goal.via ?? 'clear') : null;
  }
  if (goal.type === 'reach') {
    const hk = state.body[0];
    const zone = zoneAt(state.zones, keyX(hk), keyY(hk), keyZ(hk));
    return zone && zone.name === goal.zone ? (goal.via ?? 'clear') : null;
  }
  if (goal.type === 'collect') {
    const kind = goal.kind; // validateGoal guarantees an explicit kind at creation
    const need = goal.count ?? 1;
    return (state.collected[kind] ?? 0) >= need ? (goal.via ?? 'clear') : null;
  }
  return null;
}

function kill(state, cause, cell, events) {
  state.dead = true;
  state.deathCause = cause;
  events.push({ type: 'death', cause, cell });
}

function finish(state, events) {
  state.lastEvents = events;
  return events;
}

/** Rebuild the occupancy map from the body array (after tail surgery). */
export function rebuildOcc(state) {
  state.occ.fill(0);
  for (let i = 0; i < state.body.length; i++) {
    const k = state.body[i];
    state.occ[idxOf(state.arena, keyX(k), keyY(k), keyZ(k))] = i + 1;
  }
}

/** Sanity helper used by tests: total free cell count. */
export function freeCount(state) {
  let n = 0;
  for (let i = 0; i < state.arena.count; i++) {
    if (isFree(state, i)) n++;
  }
  return n;
}