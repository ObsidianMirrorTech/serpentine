import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, hashState } from '../src/sim/world.js';
import { makeZone, zoneContains, spawnBounds, eligibleZones } from '../src/sim/zones.js';
import { idxOf, idxX, idxY, idxZ } from '../src/sim/arena.js';
import { isFree } from '../src/sim/bfs.js';
import { DIRS, keyX, keyY, keyZ } from '../src/sim/constants.js';

/** Place a pickup of `kind` on the cell directly ahead of the head. */
function placeAhead(s, kind = 'fruit') {
  const d = DIRS[s.dir];
  const hk = s.body[0];
  let x = keyX(hk) + d.dx, y = keyY(hk) + d.dy, z = keyZ(hk) + d.dz;
  if (s.mode === 'wrapped') {
    const a = s.arena;
    x = ((x % a.x) + a.x) % a.x;
    y = ((y % a.y) + a.y) % a.y;
    z = ((z % a.z) + a.z) % a.z;
  }
  const idx = idxOf(s.arena, x, y, z);
  s.pickups.set(idx, { kind, idx });
  return idx;
}

const fruitCount = (s) => [...s.pickups.values()].filter((p) => p.kind === 'fruit').length;

const FULL = { x0: 0, y0: 0, z0: 0, x1: 29, y1: 19, z1: 29 };

test('createWorld defaults to no zones — a bare world spawns nothing', () => {
  const s = createWorld({ seed: 1 });
  assert.deepEqual(s.zones, []);
  assert.equal(s.zoneStock.arena, undefined);
});

test('fruit stock depletes: no fruit respawns once a zone is exhausted', () => {
  const zone = makeZone({ ...FULL, name: 'a', kind: 'fruit', inset: 0, concurrent: 3, stock: 2 });
  const s = createWorld({ seed: 7, mode: 'wrapped', zones: [zone] });
  assert.equal(s.zoneStock.a, 2);
  s.pickups.clear();
  placeAhead(s); step(s);
  assert.equal(s.zoneStock.a, 1);
  placeAhead(s); step(s);
  assert.equal(s.zoneStock.a, 0);
  // Exhausted: clear the map, eat one more — stock must not go negative and
  // no fruit may respawn.
  s.pickups.clear();
  placeAhead(s); step(s);
  assert.equal(s.zoneStock.a, 0);
  assert.equal(fruitCount(s), 0);
});

test('concurrent cap: at most `concurrent` fruit per zone', () => {
  const zone = makeZone({ ...FULL, name: 'a', kind: 'fruit', inset: 0, concurrent: 1, stock: Infinity });
  const s = createWorld({ seed: 11, mode: 'wrapped', zones: [zone] });
  s.pickups.clear();
  for (let i = 0; i < 5; i++) {
    placeAhead(s);
    step(s);
    const n = fruitCount(s);
    assert.ok(n <= 1, `fruit count ${n} exceeded the concurrent cap`);
  }
});

test('fruit spawns respect zone inset bounds and never land on the snake', () => {
  const s = createWorld({ seed: 3, mode: 'wrapped', zones: [makeZone({ ...FULL, name: 'a', kind: 'fruit', inset: 1, concurrent: 3, stock: Infinity })] });
  for (let i = 0; i < 8; i++) {
    placeAhead(s);
    step(s);
    for (const [idx, p] of s.pickups) {
      if (p.kind !== 'fruit') continue;
      const x = idxX(s.arena, idx), y = idxY(s.arena, idx), z = idxZ(s.arena, idx);
      assert.ok(x >= 1 && x <= 28, `fruit x=${x} violates inset`);
      assert.ok(y >= 1 && y <= 18, `fruit y=${y} violates inset`);
      assert.ok(z >= 1 && z <= 28, `fruit z=${z} violates inset`);
      assert.ok(isFree(s, idx), 'fruit must not sit on the snake or a crystal');
    }
  }
});

test('power-ups spawn only from declared zones — no global lottery', () => {
  // A fruit-only world can NEVER produce a power-up, no matter how long it runs.
  const s = createWorld({ seed: 5, mode: 'wrapped', zones: [makeZone({ ...FULL, name: 'arena', kind: 'fruit', inset: 1, concurrent: 3, stock: Infinity })] });
  for (let i = 0; i < 30; i++) {
    placeAhead(s); step(s);
    for (const p of s.pickups.values()) {
      assert.equal(p.kind, 'fruit', 'fruit-only zones must never spawn power-ups');
    }
  }
});

test('power-up stock is charged to its own zone, not fruit stock', () => {
  const zones = [
    makeZone({ ...FULL, name: 'fruit', kind: 'fruit', inset: 0, concurrent: 3, stock: Infinity }),
    makeZone({ ...FULL, name: 'gold', kind: 'golden', inset: 0, concurrent: 1, stock: 2 }),
  ];
  const s = createWorld({ seed: 9, mode: 'wrapped', zones });
  assert.equal(s.zoneStock.fruit, Infinity);
  assert.equal(s.zoneStock.gold, 2);
  s.pickups.clear();
  placeAhead(s, 'golden'); step(s);
  assert.equal(s.zoneStock.gold, 1, 'eating a golden charges the golden zone');
  assert.equal(s.zoneStock.fruit, Infinity, 'fruit stock must be untouched');
});

test('a ring eaten inside a fruit zone drains neither fruit stock nor eat goals', () => {
  const zone = makeZone({ ...FULL, name: 'a', kind: 'fruit', inset: 0, concurrent: 3, stock: 5 });
  const s = createWorld({ seed: 13, mode: 'wrapped', zones: [zone] });
  s.pickups.clear();
  placeAhead(s, 'ring'); step(s);
  assert.equal(s.zoneStock.a, 5, 'fruit stock must be untouched by a ring');
  assert.equal(s.goalEaten.a ?? 0, 0, 'a ring must not count toward fruit eat goals');
});

test('weighted zone selection favours high-weight zones', () => {
  const zones = [
    makeZone({ ...FULL, name: 'fruit', kind: 'fruit', inset: 0, concurrent: 3, stock: Infinity, weight: 8 }),
    makeZone({ ...FULL, name: 'ring', kind: 'ring', inset: 0, concurrent: 1, stock: Infinity, weight: 1 }),
  ];
  const s = createWorld({ seed: 17, mode: 'wrapped', zones });
  let fruit = 0, ring = 0;
  for (let i = 0; i < 80; i++) {
    s.pickups.clear();
    placeAhead(s, 'fruit'); step(s);
    for (const p of s.pickups.values()) {
      if (p.kind === 'fruit') fruit++;
      else if (p.kind === 'ring') ring++;
    }
  }
  assert.ok(fruit > ring, `expected fruit (${fruit}) to outnumber rings (${ring})`);
});

test('makeZone validates kind and weight', () => {
  const base = { ...FULL, name: 'z' };
  assert.throws(() => makeZone(base), /kind/, 'kind is required (no implicit default)');
  assert.equal(makeZone({ ...base, kind: 'fruit' }).weight, 1, 'weight defaults to 1');
  assert.throws(() => makeZone({ ...base, kind: 'shard' }), /must be one of/, 'shard is not a valid zone kind');
  assert.throws(() => makeZone({ ...base, kind: 'nope' }), /must be one of/);
  assert.throws(() => makeZone({ ...base, kind: 'fruit', weight: 0 }), /weight must be >= 1/);
});

test('zone economy is deterministic per seed', () => {
  const run = () => {
    const s = createWorld({ seed: 42, mode: 'wrapped', zones: [makeZone({ ...FULL, name: 'arena', kind: 'fruit', inset: 1, concurrent: 3, stock: Infinity })] });
    const hs = [];
    for (let i = 0; i < 40; i++) { step(s); hs.push(hashState(s)); }
    return hs;
  };
  assert.deepEqual(run(), run());
});

test('spawnBounds applies inset and clamps to the arena', () => {
  const zone = makeZone({ name: 'z', kind: 'fruit', x0: 2, y0: 1, z0: 3, x1: 6, y1: 4, z1: 8, inset: 1 });
  assert.deepEqual(spawnBounds(zone, { x: 15, y: 10, z: 15 }),
    { x0: 3, y0: 2, z0: 4, x1: 5, y1: 3, z1: 7 });
  const edge = makeZone({ name: 'e', kind: 'fruit', ...FULL, inset: 1 });
  assert.deepEqual(spawnBounds(edge, { x: 30, y: 20, z: 30 }),
    { x0: 1, y0: 1, z0: 1, x1: 28, y1: 18, z1: 28 });
  assert.ok(zoneContains(zone, 3, 2, 4));
  assert.ok(!zoneContains(zone, 1, 2, 4));
});