/**
 * Phase 4a level framework tests: descriptor sanity, worldOptionsFor,
 * declarative goal evaluation (eat / reach / collect / anyOf / allOf), and the
 * Level 2 key -> door -> Exit Shard flow.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, hashState, applyHeading } from '../src/sim/world.js';
import { runReplay } from '../src/sim/replay.js';
import { LEVELS, REALMS, TUT1, TUT2, TUT3, TUT4, TUT5, TUT6, TUT7, VOID1, LEVEL1, LEVEL2, levelById, realmById, worldOptionsFor, PLANAR_ARENA_CLEARANCE } from '../src/sim/levels.js';
import { makeZone, spawnBounds } from '../src/sim/zones.js';
import { idxOf, idxX, idxY, idxZ } from '../src/sim/arena.js';
import { keyX, keyY, keyZ, DIRS } from '../src/sim/constants.js';
import { flood } from '../src/sim/bfs.js';
import { PathCamera } from '../src/gl/camera.js';

test('LEVELS registry is ordered and lookup works', () => {
  // Tutorial realm first (7 levels), then the validation blank. The crystal
  // realm (level1/level2) is backed out of the registry (definitions kept).
  assert.equal(LEVELS.length, 8);
  assert.equal(LEVELS[0].id, 'tut1');
  assert.equal(LEVELS[7].id, 'void1');
  assert.deepEqual(LEVELS.map((l) => l.id), ['tut1', 'tut2', 'tut3', 'tut4', 'tut5', 'tut6', 'tut7', 'void1']);
  assert.equal(levelById('level1'), null); // crystal realm backed out
  assert.equal(levelById('level2'), null);
  assert.equal(levelById('tut4'), TUT4);
  assert.equal(levelById('nope'), null);
});

test('REALMS group every level exactly once and chain linearly', () => {
  const ids = REALMS.flatMap((r) => r.levels);
  assert.equal(ids.length, LEVELS.length);
  assert.equal(new Set(ids).size, ids.length, 'no level in two realms');
  for (const id of ids) assert.ok(levelById(id), `realm references unknown level ${id}`);
  // Every level's outcomes chain to a level that exists (or null = end).
  for (const lvl of LEVELS) {
    for (const outcome of Object.values(lvl.outcomes)) {
      assert.ok(outcome.nextLevel === null || levelById(outcome.nextLevel),
        `${lvl.id} outcome chains to unknown level`);
    }
  }
  // The tutorial realm is first and its first level is the default unlock.
  assert.equal(REALMS[0].id, 'tutorial');
  assert.equal(realmById('tutorial'), REALMS[0]);
  assert.equal(realmById('nope'), null);
});

test('tutorial levels declare realm + an outcome each', () => {
  const tut = [TUT1, TUT2, TUT3, TUT4, TUT5, TUT6];
  for (const lvl of tut) {
    assert.equal(lvl.realm, 'tutorial', `${lvl.id} must be in the tutorial realm`);
    assert.ok(lvl.outcomes.clear || lvl.outcomes.collect, `${lvl.id} needs an outcome`);
  }
  assert.equal(VOID1.realm, 'validation');
  assert.equal(LEVEL1.realm, 'crystal');
  assert.equal(LEVEL2.realm, 'crystal');
});

test('tutorial realm is fruit-only: no power-up zones can leak in', () => {
  // The original complaint — power-ups appearing in the tutorial — must never
  // recur. Every tutorial level's zones must spawn fruit only.
  const tut = [TUT1, TUT2, TUT3, TUT4, TUT5, TUT6];
  for (const lvl of tut) {
    assert.ok(lvl.zones.length > 0, `${lvl.id} must declare at least one zone`);
    for (const z of lvl.zones) {
      assert.equal(z.kind, 'fruit', `${lvl.id} zone '${z.name}' must be fruit-only in the tutorial`);
    }
  }
});

test('explicit body: createWorld lays the snake in the given shape', () => {
  const s = createWorld(worldOptionsFor(TUT2, { seed: 3 }));
  assert.equal(s.body.length, TUT2.body.length);
  assert.deepEqual(s.body, TUT2.body, 'body matches the descriptor shape');
  // Occupancy agrees with the body.
  for (let i = 0; i < s.body.length; i++) {
    const k = s.body[i];
    const idx = idxOf(s.arena, keyX(k), keyY(k), keyZ(k));
    assert.equal(s.occ[idx], i + 1);
  }
});

test('explicit crystals: createWorld places them deterministically', () => {
  const s = createWorld(worldOptionsFor(TUT3, { seed: 5 }));
  for (const c of TUT3.crystals) {
    const idx = idxOf(s.arena, c.x, c.y, c.z);
    assert.ok(s.crystals.has(idx), `crystal at ${c.x},${c.y},${c.z} must exist`);
    assert.equal(s.crystalMap[idx], 1);
  }
});

test('invalid goal shapes throw at world creation (asset-role separation)', () => {
  const base = { seed: 7, arena: TUT1.arena, zones: TUT1.zones };
  // reachCrystal is gone — crystals are hazards, shards are goals.
  assert.throws(() => createWorld({
    ...base, spawn: { x: 10, y: 7, z: 10 }, crystals: [{ x: 11, y: 7, z: 10 }],
    goal: { type: 'reachCrystal', x: 11, y: 7, z: 10, via: 'clear' },
  }), RangeError);
  // collect must name its kind (no implicit 'shard' default).
  assert.throws(() => createWorld({ ...base, goal: { type: 'collect', via: 'clear' } }), RangeError);
  // unknown goal type.
  assert.throws(() => createWorld({ ...base, goal: { type: 'fly', via: 'clear' } }), RangeError);
  // an invalid sub-goal inside allOf is caught by the tree walk.
  assert.throws(() => createWorld({
    ...base,
    goal: { allOf: [{ type: 'eat', zone: 'roomA', count: 1 }, { type: 'reachCrystal', x: 1, y: 1, z: 1 }], via: 'clear' },
  }), RangeError);
});

test('LEVEL2 architecture is consistent (walls + door partition the wall plane)', () => {
  const a = LEVEL2.arena;
  assert.deepEqual({ x: a.x, y: a.y, z: a.z }, { x: 42, y: 26, z: 42 });
  const wallSet = new Set(LEVEL2.walls.flatMap((w) => Array.from(w.cells)));
  const doorSet = new Set();
  for (const d of LEVEL2.doors) for (const c of d.cells) doorSet.add(c);
  // Wall plane x=21 has 26*42 = 1092 cells; 25 of them are the door gate.
  let wallPlane = 0;
  for (let y = 0; y < a.y; y++) for (let z = 0; z < a.z; z++) {
    const idx = idxOf(a, 21, y, z);
    if (wallSet.has(idx) || doorSet.has(idx)) wallPlane++;
  }
  assert.equal(wallPlane, a.y * a.z);
  assert.equal(doorSet.size, 25);
  // No cell is both wall and door.
  for (const c of doorSet) assert.ok(!wallSet.has(c));
  // Key, item, shard and spawn cells must be free.
  for (const k of LEVEL2.keys ?? []) {
    const idx = idxOf(a, k.x, k.y, k.z);
    assert.ok(!wallSet.has(idx) && !doorSet.has(idx), 'key inside architecture');
  }
  for (const sh of LEVEL2.shards ?? []) {
    const idx = idxOf(a, sh.x, sh.y, sh.z);
    assert.ok(!wallSet.has(idx) && !doorSet.has(idx), 'shard inside architecture');
    assert.ok(idxX(a, idx) > 21, 'shard must sit in room B');
  }
  const spawnIdx = idxOf(a, LEVEL2.spawn.x, LEVEL2.spawn.y, LEVEL2.spawn.z);
  assert.ok(!wallSet.has(spawnIdx) && !doorSet.has(spawnIdx), 'spawn inside architecture');
  assert.ok(idxX(a, spawnIdx) < 21, 'spawn must be in room A');
});

test('worldOptionsFor maps the descriptor and honours overrides', () => {
  const opts = worldOptionsFor(LEVEL2, { seed: 42, mode: 'sandbox' });
  assert.equal(opts.seed, 42);
  assert.equal(opts.mode, 'sandbox');
  assert.equal(opts.arena, LEVEL2.arena);
  assert.deepEqual(opts.walls, LEVEL2.walls);
  assert.equal(opts.doors, LEVEL2.doors);
  assert.deepEqual(opts.shards, LEVEL2.shards);
  assert.equal(opts.goal, LEVEL2.goal);
  assert.equal(opts.spawn, LEVEL2.spawn);
});

test('eat goal wins via its tag and emits exactly one goal event', () => {
  const s = createWorld({
    seed: 7,
    zones: [makeZone({ name: 'arena', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: 29, y1: 19, z1: 29, inset: 0, concurrent: 3, stock: Infinity })],
    goal: { type: 'eat', zone: 'arena', count: 2, via: 'clear' },
  });
  const head = () => s.body[0];
  for (let i = 0; i < 2; i++) {
    const d = { 0: [1, 0, 0], 1: [-1, 0, 0], 2: [0, 0, 1], 3: [0, 0, -1], 4: [0, 1, 0], 5: [0, -1, 0] }[s.dir];
    const hk = head();
    const x = keyX(hk) + d[0], y = keyY(hk) + d[1], z = keyZ(hk) + d[2];
    const idx = idxOf(s.arena, x, y, z);
    s.pickups.set(idx, { kind: 'fruit', idx });
    step(s);
  }
  assert.ok(s.won, 'goal should be met after 2 fruit');
  assert.equal(s.won.via, 'clear');
  assert.equal(s.goalEaten.arena, 2);
});

test('reach goal: head inside the zone wins, outside does not', () => {
  // Whole-arena zone: the snake starts inside, so one step wins.
  const s = createWorld({
    seed: 7,
    zones: [makeZone({ name: 'home', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: 29, y1: 19, z1: 29 })],
    goal: { type: 'reach', zone: 'home', via: 'home' },
  });
  step(s);
  assert.ok(s.won);
  assert.equal(s.won.via, 'home');

  // A zone that excludes the spawn area never wins.
  const s2 = createWorld({
    seed: 7,
    zones: [makeZone({ name: 'corner', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: 2, y1: 2, z1: 2 })],
    goal: { type: 'reach', zone: 'corner', via: 'corner' },
  });
  for (let i = 0; i < 5; i++) step(s2);
  assert.ok(!s2.won);
});

test('collect goal: eating the shard wins, eating nothing does not', () => {
  const s = createWorld({
    seed: 7,
    shards: [{ x: 20, y: 10, z: 15 }], // directly ahead of the spawn
    goal: { type: 'collect', kind: 'shard', via: 'collect' },
  });
  const ev = step(s); // head 19 -> 20 eats the shard
  assert.ok(ev.some((e) => e.type === 'pickup' && e.kind === 'shard'));
  assert.equal(s.collected.shard, 1);
  assert.ok(s.won, 'collecting the shard must win');
  assert.equal(s.won.via, 'collect');
});

test('anyOf goal takes the first satisfied branch', () => {
  const s = createWorld({
    seed: 7,
    zones: [makeZone({ name: 'arena', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: 29, y1: 19, z1: 29, inset: 0, concurrent: 3, stock: Infinity })],
    goal: {
      anyOf: [
        { type: 'eat', zone: 'arena', count: 99 }, // unreachable
        { type: 'reach', zone: 'arena', via: 'reach' },
      ],
      via: 'either',
    },
  });
  step(s);
  assert.ok(s.won);
  assert.equal(s.won.via, 'either'); // the anyOf's own tag wins
});

test('allOf goal requires every branch to complete', () => {
  const s = createWorld({
    seed: 7,
    zones: [makeZone({ name: 'arena', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: 29, y1: 19, z1: 29, inset: 0, concurrent: 3, stock: Infinity })],
    goal: {
      allOf: [
        { type: 'eat', zone: 'a', count: 1 },
        { type: 'eat', zone: 'b', count: 1 },
      ],
      via: 'both',
    },
  });
  s.goalEaten.a = 1;
  step(s);
  assert.ok(!s.won, 'one completed branch must not win');
  s.goalEaten.b = 1;
  step(s);
  assert.ok(s.won, 'every branch completed must win');
  assert.equal(s.won.via, 'both');
});

test('goal events are replay-safe (hash matches a live run)', () => {
  // Reach goal: won deterministically on tick 1 regardless of fruit luck.
  const opts = { seed: 9, zones: [makeZone({ name: 'arena', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: 29, y1: 19, z1: 29, inset: 0, concurrent: 3, stock: Infinity })], goal: { type: 'reach', zone: 'arena', via: 'clear' } };
  const s = createWorld(opts);
  step(s);
  assert.ok(s.won, 'goal must fire on the first tick');
  // runReplay terminates on death, so drive the live world the same way.
  while (!s.dead) step(s);
  const r = runReplay(9, opts, []);
  assert.equal(hashState(r.state), hashState(s));
});

test('LEVEL2 flow: closed door blocks, key opens, shard collection wins', () => {
  const opts = worldOptionsFor(LEVEL2, { seed: 13 });
  // Closed door: driving straight into the gate bumps+pins — never lethal.
  const s = createWorld(opts);
  for (let i = 0; i < 20; i++) step(s);
  assert.ok(!s.dead, 'closed door must never kill');
  assert.equal(s.pinned, true);

  // Open the gate manually: the snake walks through and wins by collecting
  // the Exit Shard deep in room B.
  const s2 = createWorld(opts);
  s2.openDoors.gate = true;
  let won = false;
  for (let i = 0; i < 45 && !s2.dead; i++) {
    step(s2);
    if (s2.won) { won = true; break; }
  }
  assert.ok(!s2.dead, 'open door must be passable');
  assert.ok(won, 'collecting the Exit Shard must win');
  assert.equal(s2.won.via, 'collect');
  assert.equal(s2.collected.shard, 1);
  assert.ok(keyX(s2.body[0]) >= 22, 'snake must be past the wall');
});

test('LEVEL2 key placement opens the gate when eaten', () => {
  const s = createWorld(worldOptionsFor(LEVEL2, { seed: 13 }));
  // The descriptor's key sits in room A; teleport it onto the snake's path.
  const key = LEVEL2.keys[0];
  const pathIdx = idxOf(s.arena, 9, 12, 20); // directly ahead of the spawn
  s.pickups.set(pathIdx, { kind: 'key', idx: pathIdx, keyId: key.keyId ?? 'gate' });
  step(s); // eat the key
  assert.equal(s.openDoors.gate, true);
});

test('TUT6 vault is sealed: the shard is reachable only through the door', () => {
  const s = createWorld(worldOptionsFor(TUT6, { seed: 11 }));
  const a = s.arena;
  const shard = TUT6.shards[0];
  const shardIdx = idxOf(a, shard.x, shard.y, shard.z);
  const headIdx = idxOf(a, keyX(s.body[0]), keyY(s.body[0]), keyZ(s.body[0]));
  // Flood-fill from the head over free cells. With the door treated as
  // BLOCKED the vault must be unreachable (the old side walls left a
  // walk-around gap at the arena edge); with the door open it must connect.
  const flood = (extraBlocked) => {
    const blocked = new Set(s.walls);
    if (extraBlocked) for (const d of TUT6.doors) for (const c of d.cells) blocked.add(c);
    const seen = new Set([headIdx]);
    const q = [headIdx];
    while (q.length) {
      const c = q.pop();
      const cx = idxX(a, c), cy = idxY(a, c), cz = idxZ(a, c);
      const nb = [];
      if (cx > 0) nb.push([cx - 1, cy, cz]);
      if (cx < a.x - 1) nb.push([cx + 1, cy, cz]);
      if (cy > 0) nb.push([cx, cy - 1, cz]);
      if (cy < a.y - 1) nb.push([cx, cy + 1, cz]);
      if (cz > 0) nb.push([cx, cy, cz - 1]);
      if (cz < a.z - 1) nb.push([cx, cy, cz + 1]);
      for (const [nx, ny, nz] of nb) {
        const ni = idxOf(a, nx, ny, nz);
        if (!blocked.has(ni) && !seen.has(ni)) { seen.add(ni); q.push(ni); }
      }
    }
    return seen;
  };
  assert.ok(!flood(true).has(shardIdx), 'shard must be unreachable with the door closed');
  assert.ok(flood(false).has(shardIdx), 'shard must be reachable with the door open');
});

test('TUT5/TUT6: sealed rooms; only TUT5 pillars are lethal', () => {
  for (const [lvl, lethalPillars] of [[TUT5, true], [TUT6, false]]) {
    // Sealed: floor (y=0) AND ceiling (y=a.y-1) panels exist — no flying out.
    let hasFloor = false, hasCeil = false;
    for (const g of lvl.walls) {
      for (const c of g.cells) {
        const y = idxY(lvl.arena, c);
        if (y === 0) hasFloor = true;
        if (y === lvl.arena.y - 1) hasCeil = true;
      }
    }
    assert.ok(hasFloor, `${lvl.id}: floor panel missing`);
    assert.ok(hasCeil, `${lvl.id}: ceiling panel missing`);
    // Lethality: TUT5 = the 8 pillars only; TUT6 = nothing kills.
    let lethal = 0;
    for (const g of lvl.walls) if (g.hazard === 'kill') lethal += g.cells.length;
    if (lethalPillars) assert.equal(lethal, 8 * (lvl.arena.y - 2), `${lvl.id}: pillar lethal cells`);
    else assert.equal(lethal, 0, `${lvl.id}: nothing may kill here`);
  }
});

test('TUT6 vault stays sealed under torus wrap (east face walled, door the only way in)', () => {
  const s = createWorld(worldOptionsFor(TUT6, { seed: 11 }));
  const a = s.arena;
  const shard = TUT6.shards[0];
  const shardIdx = idxOf(a, shard.x, shard.y, shard.z);
  const headIdx = idxOf(a, keyX(s.body[0]), keyY(s.body[0]), keyZ(s.body[0]));
  // Wrapped-mode connectivity: the arena is a full torus (all three axes wrap,
  // see stepCell), so the vault must not leak through the arena boundary the
  // way a non-enclosed room would. Door blocked; flood with wrap-aware neighbours.
  const blocked = new Set(s.walls);
  for (const d of TUT6.doors) for (const c of d.cells) blocked.add(c);
  const W = (v, n) => ((v % n) + n) % n;
  const seen = new Set([headIdx]);
  const q = [headIdx];
  while (q.length) {
    const c = q.pop();
    const cx = idxX(a, c), cy = idxY(a, c), cz = idxZ(a, c);
    const nb = [
      [W(cx - 1, a.x), cy, cz], [W(cx + 1, a.x), cy, cz],
      [cx, W(cy - 1, a.y), cz], [cx, W(cy + 1, a.y), cz],
      [cx, cy, W(cz - 1, a.z)], [cx, cy, W(cz + 1, a.z)],
    ];
    for (const [nx, ny, nz] of nb) {
      const ni = idxOf(a, nx, ny, nz);
      if (!blocked.has(ni) && !seen.has(ni)) { seen.add(ni); q.push(ni); }
    }
  }
  assert.ok(!seen.has(shardIdx), 'wrapped: shard must be unreachable with the door closed');
});

test('every level: head spawns clear of walls; zone cells and exit shards reachable', () => {
  // Regression guard for the defect class that shipped in the first geometry
  // pass: a head buried in a wall (VOID1) or fruit cut off behind sealed
  // geometry (TUT2). For each level: head must not sit in a wall, and every
  // FREE cell of every zone's spawn bounds must be flood-fill reachable from
  // the head (doors open). Wall cells inside a zone bound are never spawned
  // on (spawnIsSafe avoids them), so they are skipped.
  for (const level of LEVELS) {
    const s = createWorld(worldOptionsFor(level, { seed: 5 }));
    const a = s.arena;
    const headIdx = idxOf(a, keyX(s.body[0]), keyY(s.body[0]), keyZ(s.body[0]));
    assert.ok(!s.walls.has(headIdx), `${level.id}: head spawns inside a wall`);
    const seen = new Set([headIdx]);
    const q = [headIdx];
    while (q.length) {
      const c = q.pop();
      const cx = idxX(a, c), cy = idxY(a, c), cz = idxZ(a, c);
      const nb = [];
      if (cx > 0) nb.push([cx - 1, cy, cz]);
      if (cx < a.x - 1) nb.push([cx + 1, cy, cz]);
      if (cy > 0) nb.push([cx, cy - 1, cz]);
      if (cy < a.y - 1) nb.push([cx, cy + 1, cz]);
      if (cz > 0) nb.push([cx, cy, cz - 1]);
      if (cz < a.z - 1) nb.push([cx, cy, cz + 1]);
      for (const [nx, ny, nz] of nb) {
        const ni = idxOf(a, nx, ny, nz);
        if (!s.walls.has(ni) && !seen.has(ni)) { seen.add(ni); q.push(ni); }
      }
    }
    // Exit shards are the win condition — they must be reachable too.
    for (const sh of (level.shards || [])) {
      const si = idxOf(a, sh.x, sh.y, sh.z);
      assert.ok(!s.walls.has(si), `${level.id}: shard (${sh.x},${sh.y},${sh.z}) is buried in a wall`);
      assert.ok(seen.has(si), `${level.id}: shard (${sh.x},${sh.y},${sh.z}) is unreachable from spawn`);
    }
    for (const z of (level.zones || [])) {
      const b = spawnBounds(z, a);
      for (let x = b.x0; x <= b.x1; x++)
        for (let y = b.y0; y <= b.y1; y++)
          for (let zz = b.z0; zz <= b.z1; zz++) {
            const ci = idxOf(a, x, y, zz);
            if (s.walls.has(ci)) continue;
            assert.ok(seen.has(ci), `${level.id}: zone '${z.name}' cell (${x},${y},${zz}) free but unreachable`);
          }
    }
  }
});

test('geometry lint: every level descriptor is structurally sound', () => {
  // Generic structural guard over ALL level descriptors (active registry +
  // the dormant LEVEL1/LEVEL2 backups, so a future re-add is covered too).
  // Catches the defect class behind the original tutorial bugs: out-of-arena
  // cells, doors buried in walls, malformed axis declarations, disconnected
  // bodies — plus the REAL runtime invariant that every wall cell resolves to
  // exactly one outcome (no cell with two purposes).
  const all = [...LEVELS, LEVEL1, LEVEL2];
  for (const level of all) {
    const a = level.arena;
    const maxIdx = a.x * a.y * a.z;
    const walls = level.walls || [];
    const doors = level.doors || [];

    // 1. Every wall cell in-arena (friendly message; world construction also
    //    enforces this, but this reports the level/group before it throws).
    const wallCells = new Set();
    for (const g of walls)
      for (const idx of g.cells) {
        assert.ok(idx >= 0 && idx < maxIdx,
          `${level.id}: wall group has out-of-arena cell ${idx}`);
        wallCells.add(idx);
      }

    // 2. Door cells in-arena and never overlapping a wall cell (doors and
    //    walls must be complementary — else cellPanel ownership collides).
    for (const d of doors)
      for (const idx of d.cells) {
        assert.ok(idx >= 0 && idx < maxIdx,
          `${level.id}: door '${d.id}' has out-of-arena cell ${idx}`);
        assert.ok(!wallCells.has(idx),
          `${level.id}: door '${d.id}' cell ${idx} overlaps a wall group`);
      }

    // 3. Declared-axis groups actually share that axis coordinate (panel
    //    validity — a wall panel must be planar on its declared axis).
    for (const [gi, g] of walls.entries()) {
      if (!g.axis) continue; // axis-less groups are auto-detected by walls.js
      const coord = g.axis === 'x' ? idxX : g.axis === 'y' ? idxY : idxZ;
      let shared = null;
      for (const idx of g.cells) {
        const c = coord(a, idx);
        if (shared === null) shared = c;
        assert.equal(c, shared,
          `${level.id}: wall group ${gi} declares axis '${g.axis}' but cell ${idx} differs`);
      }
    }

    // 4. Body chains are 1-cell-connected (consecutive cells adjacent).
    if (level.body) {
      for (let i = 1; i < level.body.length; i++) {
        const dx = Math.abs(keyX(level.body[i]) - keyX(level.body[i - 1]));
        const dy = Math.abs(keyY(level.body[i]) - keyY(level.body[i - 1]));
        const dz = Math.abs(keyZ(level.body[i]) - keyZ(level.body[i - 1]));
        assert.equal(dx + dy + dz, 1,
          `${level.id}: body cell ${i} is not adjacent to cell ${i - 1}`);
      }
    }

    // 5. REAL runtime invariant: construct the world and assert every wall
    //    cell resolves to exactly ONE outcome — lethalWalls/stopWalls/
    //    safeWalls must be pairwise disjoint. This TOLERATES harmless
    //    same-hazard overlaps (walls.js cellPanel is first-assignment-wins and
    //    the wall Set de-dupes — e.g. VOID1's crossing partitions share a
    //    corner column) but CATCHES a genuine conflict where one cell ends up
    //    with two purposes (e.g. both lethal and stop).
    const s = createWorld(worldOptionsFor(level, { seed: 5 }));
    const assertDisjoint = (p, q, label) => {
      for (const c of p)
        assert.ok(!q.has(c),
          `${level.id}: wall cell ${c} (x${idxX(a, c)},y${idxY(a, c)},z${idxZ(a, c)}) is ${label}`);
    };
    assertDisjoint(s.lethalWalls, s.stopWalls, 'both lethal and stop');
    assertDisjoint(s.lethalWalls, s.safeWalls, 'both lethal and safe');
    assertDisjoint(s.stopWalls, s.safeWalls, 'both stop and safe');
  }

  // TUT2's body is documented as a CLOSED rectangular loop — the wrap
  // (last cell adjacent to first) must hold too.
  const b = TUT2.body;
  const wrapDist = Math.abs(keyX(b[0]) - keyX(b[b.length - 1]))
    + Math.abs(keyY(b[0]) - keyY(b[b.length - 1]))
    + Math.abs(keyZ(b[0]) - keyZ(b[b.length - 1]));
  assert.equal(wrapDist, 1, 'tut2: loop body is not closed (first/last not adjacent)');
});

test('TUT1/TUT2: room is fully enclosed — ceiling + floor seal the box', () => {
  for (const level of [TUT1, TUT2]) {
    const a = level.arena;
    const walls = level.walls;
    // SIX planar groups: four vertical sides + ceiling + floor.
    assert.equal(walls.length, 6, `${level.id}: expected 6 wall groups`);
    const yGroups = walls.filter((g) => g.axis === 'y');
    assert.equal(yGroups.length, 2, `${level.id}: expected ceiling + floor (2 y-axis groups)`);
    const ys = yGroups.map((g) => idxY(a, g.cells[0])).sort((p, q) => p - q);
    assert.equal(ys[0], 0, `${level.id}: floor not at y=0`);
    assert.equal(ys[1], a.y - 1, `${level.id}: ceiling not at y=a.y-1`);
    // Interior-only span: 10x10 = 100 cells each (inset 4 on the 20-wide arena).
    for (const g of yGroups)
      assert.equal(g.cells.length, 100, `${level.id}: y-group must span the 10x10 interior`);
    // Total: four sides (616) + ceiling/floor (200) = 816.
    let total = 0;
    for (const g of walls) total += g.cells.length;
    assert.equal(total, 816, `${level.id}: expected 816 wall cells`);
  }
});

test('TUT3/TUT4: rooms enclosed; internal geometry trimmed to one owner', () => {
  // TUT3: inset-4 room (1008 cells) + trimmed partition (14x10 - 9 hole = 131).
  assert.equal(TUT3.walls.length, 7, 'tut3: expected 6 room groups + 1 partition');
  let t3 = 0;
  for (const g of TUT3.walls) t3 += g.cells.length;
  assert.equal(t3, 1139, 'tut3: expected 1139 wall cells');
  const part = TUT3.walls[6];
  assert.equal(part.axis, 'x');
  for (const c of part.cells) {
    const y = idxY(TUT3.arena, c);
    assert.ok(y >= 1 && y <= TUT3.arena.y - 2,
      'tut3: partition must not own floor/ceiling cells');
  }
  // TUT4: inset-4 room only — the curtain is crystals, not walls.
  assert.equal(TUT4.walls.length, 6, 'tut4: expected 6 room groups');
  let t4 = 0;
  for (const g of TUT4.walls) t4 += g.cells.length;
  assert.equal(t4, 1104, 'tut4: expected 1104 wall cells');
  // Curtain: interior cross-section 12 x 10 = 120 crystals (the exit is a
  // shard now — see the exit-shard test below).
  assert.equal(TUT4.crystals.length, 120, 'tut4: expected 120 curtain crystals');
  for (const c of TUT4.crystals) {
    assert.ok(c.y >= 1 && c.y <= 12, 'tut4: curtain must not own floor/ceiling cells');
  }
});

test('TUT4/TUT5: exits are collect shards, not reachCrystal goals', () => {
  for (const level of [TUT4, TUT5]) {
    assert.equal(level.goal.type, 'collect', `${level.id}: goal must be collect`);
    assert.equal(level.goal.kind, 'shard', `${level.id}: goal kind must be shard`);
    assert.ok(level.shards.length >= 1, `${level.id}: expected an exit shard`);
    for (const sh of level.shards)
      assert.ok(!level.crystals.some((c) => c.x === sh.x && c.y === sh.y && c.z === sh.z),
        `${level.id}: no crystal may sit at a shard cell`);
  }
});

test('every level: spawn faces a clear runway (no lethal cell in the next 3 cells)', () => {
  for (const lvl of LEVELS) {
    const s = createWorld(worldOptionsFor(lvl, { seed: 11 }));
    const a = s.arena;
    const hx = keyX(s.body[0]), hy = keyY(s.body[0]), hz = keyZ(s.body[0]);
    const d = DIRS[s.dir];
    for (let n = 1; n <= 3; n++) {
      const x = hx + d.dx * n, y = hy + d.dy * n, z = hz + d.dz * n;
      if (x < 0 || x >= a.x || y < 0 || y >= a.y || z < 0 || z >= a.z) break;
      const idx = idxOf(a, x, y, z);
      assert.ok(!s.crystalMap[idx], `${lvl.id}: crystal ${n} cells ahead of spawn`);
      assert.ok(!(s.walls.has(idx) && !s.stopWalls.has(idx) && !s.safeWalls.has(idx)),
        `${lvl.id}: kill wall ${n} cells ahead of spawn`);
    }
  }
});

test('TUT7 Flatland: open-topped planar level with reachable shard', () => {
  const s = createWorld(worldOptionsFor(TUT7, { seed: 5 }));
  assert.equal(s.rules.planar, true, 'TUT7 must be planar');
  // Floor exists; the room is open-topped (planar worlds get no ceiling).
  let hasFloor = false, hasCeil = false;
  for (const c of s.walls.keys()) {
    if (idxY(s.arena, c) === 0) hasFloor = true;
    if (idxY(s.arena, c) === s.arena.y - 1) hasCeil = true;
  }
  assert.ok(hasFloor, 'TUT7: floor panel missing');
  assert.equal(hasCeil, false, 'TUT7: planar rooms are open-topped (no ceiling)');
  // Shard reachable across the plane — read from the descriptor so the shard
  // can move without breaking the test; this flood is the maze-gap regression
  // (if a slalom wall ever fully blocked the path, this fails).
  const shard = TUT7.shards[0];
  const shardIdx = idxOf(s.arena, shard.x, shard.y, shard.z);
  const startIdx = idxOf(s.arena, keyX(s.body[0]), keyY(s.body[0]), keyZ(s.body[0]));
  assert.ok(flood(s, startIdx).dist[shardIdx] >= 0, 'TUT7 shard must be reachable');
  // Pitch headings are dropped; nothing queued.
  assert.equal(applyHeading(s, 4), false);
  assert.equal(applyHeading(s, 5), false);
  assert.equal(s.turnBuffer.length, 0);
});

test('planar replay is byte-identical', () => {
  const opts = { ...worldOptionsFor(TUT7, { seed: 9 }), mode: 'normal' };
  const log = [{ t: 3, dir: 2 }, { t: 6, dir: 1 }, { t: 9, dir: 3 }];
  const r1 = runReplay(9, opts, log, 5000);
  const r2 = runReplay(9, opts, log, 5000);
  assert.equal(hashState(r1.state), hashState(r2.state));
});

test('planar arenas carry hard-coded camera clearance (enforced vs real PathCamera)', () => {
  const cam = new PathCamera();
  // The clearance constant must cover the camera's actual height plus the
  // shell-proximity margin (SHELL_PROX=3 in src/view/shell.js): the follow
  // rig rides `height` above the head, and the shell grid fades in within
  // 3 cells. If the camera ever grows taller, this fails and the constant
  // (src/sim/levels.js PLANAR_ARENA_CLEARANCE) must be bumped with it.
  assert.ok(PLANAR_ARENA_CLEARANCE >= Math.ceil(cam.height) + 3,
    `PLANAR_ARENA_CLEARANCE ${PLANAR_ARENA_CLEARANCE} must cover ceil(cam.height=${cam.height}) + shell margin 3`);
  // Every planar level's arena extends at least planeY + clearance above the
  // snake's plane, and the real camera eye (planeY + height) stays inside.
  for (const lvl of LEVELS) {
    if (!lvl.rules?.planar) continue;
    const planeY = 1; // planar snakes live on the y=1 plane, directly on the floor
    assert.ok(lvl.arena.y >= planeY + PLANAR_ARENA_CLEARANCE,
      `${lvl.id}: arena.y ${lvl.arena.y} < plane ${planeY} + clearance ${PLANAR_ARENA_CLEARANCE}`);
    assert.ok(planeY + cam.height < lvl.arena.y,
      `${lvl.id}: camera eye y ${planeY + cam.height} must stay inside arena.y ${lvl.arena.y}`);
  }
});

test('TUT7: open-topped room with a 1-cell rim at the snake plane', () => {
  const s = createWorld(worldOptionsFor(TUT7, { seed: 5 }));
  const ys = new Set();
  for (const c of s.walls.keys()) ys.add(idxY(s.arena, c));
  // Wall cells live only on the floor (y=0) and the 1-cell rim at the snake's
  // plane (y=1, directly on the floor) — nothing above the plane, so the room
  // reads open-topped and the overhead never ghosts a ceiling lattice.
  for (const y of ys) {
    assert.ok(y === 0 || y === 1,
      `TUT7: unexpected wall layer at y=${y} (expected only floor y=0 and rim y=1)`);
  }
  assert.ok(ys.has(0), 'TUT7: floor missing');
  assert.ok(ys.has(1), 'TUT7: rim at plane y=1 missing');
});

test('TUT7 Flatland: slalom maze + 18 scattered crystals, shard on the far side', () => {
  const s = createWorld(worldOptionsFor(TUT7, { seed: 5 }));
  // Three stop-wall panels at the snake's plane (bump+pin, never kill).
  const mazePanels = s.wallPanels.filter(
    (p) => p.axis === 'x' && (p.coord === 20 || p.coord === 28 || p.coord === 36)
      && p.cells.every((c) => idxY(s.arena, c) === 1));
  assert.equal(mazePanels.length, 3, 'TUT7: expected 3 slalom stop-wall panels at y=1');
  for (const p of mazePanels) {
    for (const c of p.cells) {
      assert.ok(s.stopWalls.has(c), `TUT7: maze cell at x=${p.coord} must be a stop wall`);
      assert.ok(!s.lethalWalls.has(c), `TUT7: maze wall at x=${p.coord} must never kill`);
    }
  }
  // Exactly 18 crystals, all on the snake plane, none on a wall/shard/spawn/body cell.
  const crystalCells = [...s.crystals.keys()];
  assert.equal(crystalCells.length, 18, 'TUT7: expected exactly 18 crystals');
  const occupied = new Set([...s.walls, ...s.body]);
  const shardIdx = idxOf(s.arena, TUT7.shards[0].x, TUT7.shards[0].y, TUT7.shards[0].z);
  const spawnIdx = idxOf(s.arena, TUT7.spawn.x, TUT7.spawn.y, TUT7.spawn.z);
  for (const c of crystalCells) {
    assert.equal(idxY(s.arena, c), 1, 'TUT7: crystal must sit on the snake plane');
    assert.ok(!occupied.has(c), 'TUT7: crystal must not overlap a wall or body cell');
    assert.notEqual(c, shardIdx, 'TUT7: crystal must not sit on the shard');
    assert.notEqual(c, spawnIdx, 'TUT7: crystal must not sit on the spawn');
  }
  // Opposite sides: spawn west (x < arena midpoint), shard east.
  assert.ok(keyX(s.body[0]) < s.arena.x / 2, 'TUT7: snake must spawn on the west side');
  assert.ok(TUT7.shards[0].x > s.arena.x / 2, 'TUT7: shard must sit on the east side');
  // The slalom gaps stay fully open (crystals are scattered away from them) —
  // each 14-wide opening is unobstructed.
  const gaps = [
    { x: 20, z0: 39, z1: 52 },
    { x: 28, z0: 3, z1: 16 },
    { x: 36, z0: 39, z1: 52 },
  ];
  for (const g of gaps) {
    let free = 0;
    for (let z = g.z0; z <= g.z1; z++) {
      if (!s.walls.has(idxOf(s.arena, g.x, 1, z)) && !s.crystals.has(idxOf(s.arena, g.x, 1, z))) free++;
    }
    assert.equal(free, 14, `TUT7: gap at x=${g.x} must be fully open (got ${free} of 14)`);
  }
  // Crystals are scattered across all four regions (west field, both corridors,
  // east field) — not clustered in one place.
  const regions = { west: 0, ab: 0, bc: 0, east: 0 };
  for (const c of crystalCells) {
    const x = idxX(s.arena, c);
    if (x <= 19) regions.west++;
    else if (x <= 27) regions.ab++;
    else if (x <= 35) regions.bc++;
    else regions.east++;
  }
  for (const [name, n] of Object.entries(regions)) {
    assert.ok(n >= 3, `TUT7: crystals must be scattered — region ${name} has only ${n}`);
  }
});