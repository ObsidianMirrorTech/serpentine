/**
 * Phase 4a level framework tests: descriptor sanity, worldOptionsFor,
 * declarative goal evaluation (eat / reach / collect / anyOf), and the
 * Level 2 key -> door -> Exit Shard flow.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, hashState } from '../src/sim/world.js';
import { runReplay } from '../src/sim/replay.js';
import { LEVELS, LEVEL1, LEVEL2, levelById, worldOptionsFor } from '../src/sim/levels.js';
import { makeZone } from '../src/sim/zones.js';
import { idxOf, idxX } from '../src/sim/arena.js';
import { keyX, keyY, keyZ } from '../src/sim/constants.js';

test('LEVELS registry is ordered and lookup works', () => {
  assert.equal(LEVELS.length, 2);
  assert.equal(LEVELS[0].id, 'level1');
  assert.equal(LEVELS[1].id, 'level2');
  assert.equal(levelById('level2'), LEVEL2);
  assert.equal(levelById('nope'), null);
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
    zones: [makeZone({ name: 'home', x0: 0, y0: 0, z0: 0, x1: 29, y1: 19, z1: 29 })],
    goal: { type: 'reach', zone: 'home', via: 'home' },
  });
  step(s);
  assert.ok(s.won);
  assert.equal(s.won.via, 'home');

  // A zone that excludes the spawn area never wins.
  const s2 = createWorld({
    seed: 7,
    zones: [makeZone({ name: 'corner', x0: 0, y0: 0, z0: 0, x1: 2, y1: 2, z1: 2 })],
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

test('goal events are replay-safe (hash matches a live run)', () => {
  // Reach goal: won deterministically on tick 1 regardless of fruit luck.
  const opts = { seed: 9, goal: { type: 'reach', zone: 'arena', via: 'clear' } };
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
  // Closed door: driving straight into the gate is lethal.
  const s = createWorld(opts);
  for (let i = 0; i < 20 && !s.dead; i++) step(s);
  assert.ok(s.dead);
  assert.equal(s.deathCause, 'door');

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