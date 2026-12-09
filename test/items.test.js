/**
 * Phase 4a consumable inventory tests: pickup -> inventory, useItem
 * arming, shield absorption of lethal hits with the pinned latch
 * (single-collision rule), and replay determinism.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, applyIntent, hashState, useItem } from '../src/sim/world.js';
import { runReplay } from '../src/sim/replay.js';
import { idxOf } from '../src/sim/arena.js';
import { keyX, keyY, keyZ, DIRS } from '../src/sim/constants.js';

test('item pickup goes into the inventory and emits item-got', () => {
  const s = createWorld({ seed: 4, items: [{ itemId: 'shield', x: 20, y: 10, z: 15 }] });
  assert.equal(s.inventory.shield ?? 0, 0, 'inventory starts empty; items are picked up');
  const ev = step(s); // head 19 -> 20 eats the shield
  assert.equal(s.inventory.shield, 1);
  assert.ok(ev.some((e) => e.type === 'item-got' && e.itemId === 'shield'));
});

test('options.inventory seeds the starting inventory', () => {
  const s = createWorld({ seed: 4, inventory: { shield: 2 } });
  assert.equal(s.inventory.shield, 2);
});

test('useItem arms the shield, decrements, and refuses double-arm', () => {
  const s = createWorld({ seed: 4, inventory: { shield: 2 } });
  const ev = useItem(s, 'shield');
  assert.ok(ev && ev.type === 'item' && ev.itemId === 'shield');
  assert.equal(s.shieldActive, true);
  assert.equal(s.inventory.shield, 1);
  // Already armed: refused, and the count is NOT consumed.
  assert.equal(useItem(s, 'shield'), null);
  assert.equal(s.inventory.shield, 1);
});

test('useItem with no matching item returns null', () => {
  const s = createWorld({ seed: 4 });
  assert.equal(useItem(s, 'shield'), null);
  assert.equal(useItem(s, 'nope'), null);
  assert.equal(s.shieldActive, false);
});

test('useItem while dead returns null', () => {
  const s = createWorld({ seed: 4, inventory: { shield: 1 } });
  s.dead = true;
  assert.equal(useItem(s, 'shield'), null);
});

test('shield absorbs one lethal wall hit, pins the snake, steering releases', () => {
  const s = createWorld({ seed: 4, inventory: { shield: 1 } });
  const ev = useItem(s, 'shield');
  assert.ok(ev && ev.type === 'item' && ev.itemId === 'shield');
  assert.equal(s.shieldActive, true);
  assert.equal(s.inventory.shield, 0);

  // Place a lethal interior wall two cells ahead of the head (the seed-4 spawn
  // path is crystal-free, so nothing intervenes). Walls/lethalWalls are plain
  // Sets on state, so this test-local mutation is deterministic.
  const hk = s.body[0];
  const d = DIRS[s.dir];
  const wallIdx = idxOf(s.arena, keyX(hk) + d.dx * 2, keyY(hk) + d.dy * 2, keyZ(hk) + d.dz * 2);
  s.walls.add(wallIdx);
  s.lethalWalls.add(wallIdx);

  let shieldEv = null;
  for (let i = 0; i < 14; i++) {
    const events = step(s);
    const hit = events.find((e) => e.type === 'shield');
    if (hit) { shieldEv = hit; break; }
    assert.ok(!s.dead, `died before the wall (tick ${s.tick})`);
  }
  assert.ok(shieldEv, 'shield event must fire on the wall hit');
  assert.equal(s.shieldActive, false);
  assert.ok(!s.dead, 'shield must convert the lethal hit into a bump');
  assert.equal(s.pinned, true, 'the absorbed hit must latch the pin');

  // Single-collision rule: no further collision events while pinned.
  for (let i = 0; i < 6; i++) {
    const events = step(s);
    assert.ok(!events.some((e) => e.type === 'bump'), 'pinned snake must stay silent');
    assert.ok(!events.some((e) => e.type === 'death'));
    assert.ok(!s.dead);
  }

  // Steering releases the latch and the snake moves again.
  const headBefore = s.body[0];
  applyIntent(s, 'left');
  step(s);
  assert.equal(s.pinned, false);
  assert.notEqual(s.body[0], headBefore, 'snake must move after steering');
  assert.ok(!s.dead);
});

test('shield does NOT absorb a boundary hit (unavoidable death)', () => {
  const s = createWorld({ seed: 4, inventory: { shield: 1 } });
  useItem(s, 'shield');
  assert.equal(s.shieldActive, true);
  // Drive into the +x boundary (head starts at x=19, arena x=30); the seed-4
  // spawn path is crystal-free, so the boundary is the only hazard.
  let death = null;
  for (let i = 0; i < 20 && !s.dead; i++) {
    const events = step(s);
    for (const ev of events) if (ev.type === 'death') death = ev;
    assert.ok(!events.some((e) => e.type === 'shield'), 'shield must not fire at the boundary');
  }
  assert.equal(s.dead, true);
  assert.equal(death.cause, 'bounds');
  assert.equal(s.shieldActive, true, 'the shield is never spent on the boundary');
});

test('shield absorbs a crystal hit without shattering the snake', () => {
  const s = createWorld({ seed: 4, inventory: { shield: 1 } });
  useItem(s, 'shield');
  // Park a crystal directly ahead.
  const idx = idxOf(s.arena, 20, 10, 15);
  s.crystalMap[idx] = 1;
  s.crystals.add(idx);
  const ev = step(s);
  assert.ok(ev.some((e) => e.type === 'shield'));
  assert.ok(!s.dead);
  assert.equal(s.shieldActive, false);
  // The crystal shatters when it absorbs the hit.
  assert.equal(s.crystalMap[idx], 0);
});

test('ring phase turns crystals into feed: eaten, scored, grown', () => {
  const s = createWorld({ seed: 4 });
  // Park a crystal directly ahead and arm the ring phase manually (the seed-4
  // spawn path is crystal-free, so this is the only hazard on the path).
  const hk = s.body[0];
  const d = DIRS[s.dir];
  const idx = idxOf(s.arena, keyX(hk) + d.dx, keyY(hk) + d.dy, keyZ(hk) + d.dz);
  s.crystalMap[idx] = 1;
  s.crystals.add(idx);
  s.phaseTicks = 10;
  const scoreBefore = s.score;
  const growBefore = s.grow;
  const ev = step(s);
  assert.ok(!s.dead, 'a crystal during ring phase must never kill');
  const feed = ev.find((e) => e.type === 'crystal-feed');
  assert.ok(feed, 'crystal-feed event must fire');
  assert.equal(s.crystalMap[idx], 0, 'the fed crystal is consumed');
  assert.ok(!s.crystals.has(idx));
  assert.equal(feed.points, s.score - scoreBefore, 'score delta matches the event');
  assert.ok(feed.points >= 50, `feed must be worth golden-fruit points (got ${feed.points})`);
  assert.equal(s.grow, growBefore + 1, 'feeding grows like fruit');
  assert.ok(!ev.some((e) => e.type === 'death'));
});

test('crystal-feed does not count toward eat goals or the speed ramp', () => {
  const s = createWorld({ seed: 4 });
  const hk = s.body[0];
  const d = DIRS[s.dir];
  const idx = idxOf(s.arena, keyX(hk) + d.dx, keyY(hk) + d.dy, keyZ(hk) + d.dz);
  s.crystalMap[idx] = 1;
  s.crystals.add(idx);
  s.phaseTicks = 10;
  const eatenBefore = s.eaten;
  step(s);
  assert.equal(s.eaten, eatenBefore, 'fed crystals must not inflate state.eaten');
});

test('crystal stays lethal outside ring phase (regression)', () => {
  const s = createWorld({ seed: 4 });
  const hk = s.body[0];
  const d = DIRS[s.dir];
  const idx = idxOf(s.arena, keyX(hk) + d.dx, keyY(hk) + d.dy, keyZ(hk) + d.dz);
  s.crystalMap[idx] = 1;
  s.crystals.add(idx);
  const ev = step(s);
  assert.ok(ev.some((e) => e.type === 'death' && e.cause === 'crystal'));
  assert.ok(!ev.some((e) => e.type === 'crystal-feed'));
});

test('inventory + shield replay byte-identically', () => {
  const seed = 21;
  // First pass discovers the spawn head cell so a lethal wall can be placed
  // directly in front of it (deterministic per seed). The wall lives in opts
  // so BOTH the live world and the replay reproduce it — and spawning avoids
  // wall cells, so nothing (crystal/fruit) sits on the impact cell.
  const probe = createWorld({ seed, mode: 'normal' });
  const hk = probe.body[0];
  const d = DIRS[probe.dir];
  const wallIdx = idxOf(probe.arena, keyX(hk) + d.dx, keyY(hk) + d.dy, keyZ(hk) + d.dz);
  const opts = { mode: 'normal', inventory: { shield: 1 }, walls: [{ cells: [wallIdx] }] };
  const s = createWorld({ ...opts, seed });
  const log = [];
  const ev = useItem(s, 'shield');
  assert.ok(ev);
  log.push({ t: s.tick, item: 'shield' });
  // The snake hits the wall next tick, the shield absorbs it, and the pinned
  // latch keeps the run alive silently — fully deterministic.
  for (let i = 0; i < 40; i++) {
    step(s);
    log.push({ t: s.tick });
  }
  assert.ok(!s.dead, 'the pinned latch must keep the run alive');
  // maxTicks bound: the pinned snake never dies, so the replay must not run
  // to its 200k default.
  const r = runReplay(seed, opts, log, s.tick);
  assert.equal(hashState(r.state), hashState(s));
});