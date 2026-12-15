/**
 * Phase 3 door/key system tests: closed-door non-lethality (bump+pin),
 * sandbox bump + pinned latch, ring-phase non-tunneling, key/door id
 * matching (including N-way), spawn guards, and replay determinism with
 * doors + items.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, applyIntent, hashState, useItem } from '../src/sim/world.js';
import { runReplay } from '../src/sim/replay.js';
import { idxOf } from '../src/sim/arena.js';
import { DIRS, keyX, keyY, keyZ } from '../src/sim/constants.js';
import { makeZone } from '../src/sim/zones.js';

// Default LEVEL1 arena: 30 x 20 x 30, snake spawns head (19,10,15) facing +x.
const A = { x: 30, y: 20, z: 30 };

const doorAt = (x, y, z, id = 'd1') => ({ id, cells: Int32Array.from([idxOf(A, x, y, z)]) });

function placeKey(s, x, y, z, keyId) {
  const idx = idxOf(s.arena, x, y, z);
  s.pickups.set(idx, { kind: 'key', idx, keyId });
  return idx;
}

test('closed door bumps and pins in normal mode (never kills)', () => {
  const s = createWorld({ seed: 3, doors: [doorAt(21, 10, 15)] });
  step(s); // 19 -> 20
  const ev = step(s); // 20 -> 21 (door): bump + pin, no death
  assert.ok(!s.dead);
  assert.equal(s.pinned, true);
  assert.ok(ev.some((e) => e.type === 'bump'));
  assert.equal(keyX(s.body[0]), 20);
});

test('closed door bumps once in sandbox mode, then pins', () => {
  const s = createWorld({ seed: 3, mode: 'sandbox', doors: [doorAt(21, 10, 15)] });
  step(s);
  const ev = step(s);
  assert.ok(!s.dead);
  assert.equal(ev.filter((e) => e.type === 'bump').length, 1);
  assert.equal(s.pinned, true);
  // Head stayed put at x=20, and further ticks are silent while pinned.
  assert.equal(keyX(s.body[0]), 20);
  for (let i = 0; i < 5; i++) {
    const ev2 = step(s);
    assert.ok(!ev2.some((e) => e.type === 'bump'), 'pinned snake must not re-bump');
    assert.ok(!s.dead);
  }
  // Steering releases the latch.
  applyIntent(s, 'left');
  step(s);
  assert.equal(s.pinned, false);
});

test('ring phase does NOT tunnel through closed doors', () => {
  const s = createWorld({ seed: 3, doors: [doorAt(20, 10, 15)] });
  s.phaseTicks = 100; // ring active
  step(s);
  // The door stays solid during the ring phase — but it pins, never kills.
  assert.ok(!s.dead, 'door must stay solid during ring phase');
  assert.equal(s.pinned, true);
  assert.equal(keyX(s.body[0]), 19);
});

test('matching key opens the door and the snake passes', () => {
  const s = createWorld({ seed: 3, doors: [doorAt(21, 10, 15, 'd1')] });
  placeKey(s, 20, 10, 15, 'd1');
  const ev1 = step(s); // eat key at 20
  assert.equal(s.openDoors.d1, true);
  assert.ok(ev1.some((e) => e.type === 'key' && e.keyId === 'd1'));
  const ev2 = step(s); // move into the (now open) door cell
  assert.ok(!s.dead);
  assert.equal(keyX(s.body[0]), 21);
  assert.ok(!ev2.some((e) => e.type === 'death'));
});

test('wrong key does NOT open the door', () => {
  const s = createWorld({ seed: 3, doors: [doorAt(21, 10, 15, 'd1')] });
  placeKey(s, 20, 10, 15, 'other');
  step(s); // eat the wrong key
  assert.equal(s.openDoors.d1, false);
  step(s); // bump the still-closed door: pins, never kills
  assert.equal(s.openDoors.d1, false);
  assert.ok(!s.dead);
  assert.equal(s.pinned, true);
});

test('N-way: a key opens only its own door', () => {
  const s = createWorld({
    seed: 3,
    doors: [doorAt(21, 10, 15, 'd1'), doorAt(21, 12, 15, 'd2')],
  });
  placeKey(s, 20, 10, 15, 'd1');
  step(s);
  assert.equal(s.openDoors.d1, true);
  assert.equal(s.openDoors.d2, false);
});

test('no pickups or crystals ever spawn inside closed doors', () => {
  const plane = [];
  for (let y = 0; y < 20; y++) for (let z = 0; z < 30; z++) plane.push(idxOf(A, 25, y, z));
  const doorSet = new Set(plane);
  const s = createWorld({ seed: 5, mode: 'sandbox', doors: [{ id: 'd1', cells: Int32Array.from(plane) }], zones: [makeZone({ name: 'cry', kind: 'crystal', x0: 0, y0: 0, z0: 0, x1: 29, y1: 19, z1: 29, inset: 1, concurrent: 3, stock: Infinity })] });
  let turns = 0;
  for (let i = 0; i < 170; i++) {
    // Circle away from the door plane so the snake keeps moving and eating.
    if (turns < 8 && i % 20 === 19) { applyIntent(s, 'left'); turns++; }
    const d = DIRS[s.dir];
    const hk = s.body[0];
    const x = keyX(hk) + d.dx, y = keyY(hk) + d.dy, z = keyZ(hk) + d.dz;
    if (x >= 0 && x < 30 && y >= 0 && y < 20 && z >= 0 && z < 30) {
      const idx = idxOf(s.arena, x, y, z);
      if (!doorSet.has(idx) && s.occ[idx] === 0 && !s.crystalMap[idx]) {
        s.pickups.set(idx, { kind: 'fruit', idx }); // induce eats -> respawns
      }
    }
    step(s);
    for (const [, p] of s.pickups) {
      assert.ok(!doorSet.has(p.idx), 'pickup spawned inside a closed door');
    }
    for (const c of s.crystals) {
      assert.ok(!doorSet.has(c), 'crystal spawned inside a closed door');
    }
  }
  assert.ok(!s.dead);
  assert.ok(s.crystals.size > 0, 'test should have exercised crystal spawning');
});

test('doors + items replay byte-identically', () => {
  const seed = 11;
  const opts = {
    mode: 'normal',
    doors: [doorAt(21, 10, 15)],
    items: [{ itemId: 'shield', x: 20, y: 10, z: 15 }], // on the snake's path
  };
  const s = createWorld({ ...opts, seed });
  const log = [];
  step(s); // head 19 -> 20, eats the shield pickup
  assert.equal(s.inventory.shield, 1);
  const ev = useItem(s, 'shield');
  assert.ok(ev && ev.type === 'item');
  log.push({ t: s.tick, item: 'shield' });
  const ev2 = step(s); // door bump -> pinned WITHOUT spending the shield
  assert.ok(ev2.some((e) => e.type === 'bump'));
  assert.ok(!ev2.some((e) => e.type === 'shield'), 'door bump must not spend the shield');
  assert.ok(!s.dead);
  assert.equal(s.pinned, true);
  // Pinned: further ticks are silent (single-collision rule), never fatal.
  for (let i = 0; i < 4; i++) {
    const ev3 = step(s);
    log.push({ t: s.tick });
    assert.ok(!ev3.some((e) => e.type === 'death'));
    assert.ok(!s.dead);
  }
  // maxTicks bound: the pinned snake never dies, so the replay must not run
  // to its 200k default.
  const r = runReplay(seed, opts, log, s.tick);
  assert.equal(hashState(r.state), hashState(s));
});