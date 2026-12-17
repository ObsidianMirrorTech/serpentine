import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, applyIntent, applyHeading, levelOf, currentTickMs } from '../src/sim/world.js';
import { TUNING, DIRS, TURN, INTENT_INDEX, OPPOSITE, keyX, keyY, keyZ, cellKey } from '../src/sim/constants.js';
import { makeArena, idxOf } from '../src/sim/arena.js';

test('createWorld produces a well-formed starting state', () => {
  const s = createWorld({ seed: 1234, mode: 'normal' });
  assert.equal(s.tick, 0);
  assert.equal(s.dead, false);
  assert.ok(s.body.length >= 3);
  assert.equal(s.pickups.size, 0); // bare world: no zones declared, so nothing spawns
  assert.equal(s.score, 0);
  assert.equal(s.eaten, 0);
});

test('unsteered snake dies on the boundary in normal mode', () => {
  const s = createWorld({ seed: 1234, mode: 'normal' });
  let death = null;
  for (let i = 0; i < 20 && !s.dead; i++) {
    const events = step(s);
    for (const ev of events) if (ev.type === 'death') death = ev;
  }
  assert.equal(s.dead, true);
  assert.ok(death, 'expected a death event');
  // The arena boundary is an unavoidable death with its own cause (shields
  // never absorb it) — distinct from an interior-wall collision.
  assert.equal(death.cause, 'bounds');
});

test('wrapped mode survives straight flight across the seam', () => {
  const s = createWorld({ seed: 1234, mode: 'wrapped' });
  for (let i = 0; i < 20; i++) step(s);
  assert.equal(s.dead, false);
  const hk = s.body[0];
  assert.ok(keyX(hk) >= 0 && keyX(hk) < s.arena.x);
});

test('sandbox walls bump instead of killing', () => {
  const s = createWorld({ seed: 1234, mode: 'sandbox' });
  let bumpSeen = false;
  // Head spawns near the middle and flies +x: allow enough steps to reach
  // the far wall of the (arena-relative) boundary.
  for (let i = 0; i < 20 && !bumpSeen; i++) {
    const events = step(s);
    if (events.some((ev) => ev.type === 'bump')) bumpSeen = true;
  }
  assert.equal(s.dead, false);
  assert.ok(bumpSeen, 'expected a bump event at the wall');
  assert.equal(keyX(s.body[0]), s.arena.x - 1, 'head stops at the wall');
});

test('eating a pickup scores, combos, and resets starvation', () => {
  const s = createWorld({ seed: 1234, mode: 'normal' });
  const hk = s.body[0];
  const d = DIRS[s.dir];
  const nx = keyX(hk) + d.dx;
  const ny = keyY(hk) + d.dy;
  const nz = keyZ(hk) + d.dz;
  assert.ok(nx >= 0 && nx < s.arena.x && ny >= 0 && ny < s.arena.y
    && nz >= 0 && nz < s.arena.z,
    'forward cell must be in bounds for this test');
  const nidx = idxOf(s.arena, nx, ny, nz);
  s.pickups.set(nidx, { kind: 'fruit', idx: nidx });
  const events = step(s);
  const ev = events.find((e) => e.type === 'pickup');
  assert.ok(ev, 'expected a pickup event');
  assert.equal(ev.kind, 'fruit');
  assert.ok(ev.points > 0);
  assert.equal(s.eaten, 1);
  assert.equal(s.combo, 1);
  // COMBO_WINDOW is set on eat, then decremented once by the same step's
  // starvation timer.
  assert.ok(s.comboTicks > 0 && s.comboTicks <= TUNING.COMBO_WINDOW);
  assert.ok(s.score > 0);
});

test('applyIntent only accepts the four-intent vocabulary', () => {
  const s = createWorld({ seed: 1234, mode: 'normal' });
  assert.equal(applyIntent(s, 'left'), true);
  assert.equal(applyIntent(s, 'backwards'), false);
  assert.equal(s.turnBuffer.length, 1);
});

test('applyHeading queues absolute indices and enforces its fail-fast contract', () => {
  const s = createWorld({ seed: 1234, mode: 'wrapped' });
  const d0 = s.dir;
  let legal = -1;
  for (let i = 0; i < DIRS.length; i++) {
    if (i !== d0 && i !== OPPOSITE[d0]) { legal = i; break; }
  }
  assert.equal(applyHeading(s, legal), true);
  // The buffer holds RAW absolute direction indices — relative names never
  // enter sim state (RC5 canonical interchange format).
  assert.deepEqual(s.turnBuffer, [legal]);
  // Against the PROJECTED heading (the queued tail = `legal`), straight-ahead
  // and reversal are rejected; the buffer is untouched.
  assert.equal(applyHeading(s, legal), false);           // straight vs projected
  assert.equal(applyHeading(s, OPPOSITE[legal]), false); // reversal vs projected
  assert.deepEqual(s.turnBuffer, [legal]);
  // Turning back toward the CURRENT heading is a legal 90° from the projected
  // one — the S-curve case the old stale-heading check wrongly rejected.
  assert.equal(applyHeading(s, d0), true);
  assert.deepEqual(s.turnBuffer, [legal, d0]);
  // Non-integer / out-of-range indices are programming errors → throw.
  assert.throws(() => applyHeading(s, 6), RangeError);
  assert.throws(() => applyHeading(s, -1), RangeError);
  assert.throws(() => applyHeading(s, 1.5), RangeError);
  // Buffer cap is respected: length never exceeds TURN_BUFFER_MAX even when
  // presses keep coming (replace-last swaps the tail instead of growing).
  const s2 = createWorld({ seed: 1234, mode: 'wrapped' });
  for (let i = 0; i < DIRS.length; i++) applyHeading(s2, i);
  assert.ok(
    s2.turnBuffer.length >= 1 && s2.turnBuffer.length <= TUNING.TURN_BUFFER_MAX,
    `turnBuffer length ${s2.turnBuffer.length} outside [1, ${TUNING.TURN_BUFFER_MAX}]`
  );
});

test('applyIntent is a parse-only wrapper over applyHeading', () => {
  const a = createWorld({ seed: 1234, mode: 'wrapped' });
  const b = createWorld({ seed: 1234, mode: 'wrapped' });
  const abs = TURN[a.dir][INTENT_INDEX['left']];
  assert.equal(applyIntent(a, 'left'), applyHeading(b, abs));
  assert.deepEqual(a.turnBuffer, b.turnBuffer);
  assert.equal(applyIntent(a, 'bogus'), false); // unknown vocabulary rejected
});

test('applyHeading accepts the second quarter of a U-turn (projected heading)', () => {
  const s = createWorld({ seed: 1234, mode: 'wrapped' });
  const d0 = s.dir;
  const left1 = TURN[d0][INTENT_INDEX['left']];
  assert.equal(applyHeading(s, left1), true); // first quarter
  // Second left turn: 180° from d0 — for a horizontal heading this is a
  // reversal against the CURRENT heading, but a legal 90° from the PROJECTED
  // one (the queued tail). The old stale-heading check rejected it.
  const left2 = TURN[left1][INTENT_INDEX['left']];
  assert.equal(applyHeading(s, left2), true);
  assert.deepEqual(s.turnBuffer, [left1, left2]);
});

test('applyHeading accepts turning back toward the current heading (S-curve)', () => {
  const s = createWorld({ seed: 1234, mode: 'wrapped' });
  const d0 = s.dir;
  const left1 = TURN[d0][INTENT_INDEX['left']];
  assert.equal(applyHeading(s, left1), true);
  // d0 is a legal 90° from the projected heading (left1) even though it
  // equals the current heading — the old check rejected it as straight-ahead.
  assert.equal(applyHeading(s, d0), true);
  assert.deepEqual(s.turnBuffer, [left1, d0]);
});

test('applyHeading still rejects a true single reversal on an empty buffer', () => {
  const s = createWorld({ seed: 1234, mode: 'wrapped' });
  assert.equal(s.turnBuffer.length, 0);
  assert.equal(applyHeading(s, OPPOSITE[s.dir]), false); // true reversal, empty buffer
  assert.deepEqual(s.turnBuffer, []);
});

test('applyHeading replace-last overflow swaps the tail and never exceeds the cap', () => {
  const s = createWorld({ seed: 1234, mode: 'wrapped' });
  let ref = s.dir;
  while (s.turnBuffer.length < TUNING.TURN_BUFFER_MAX) {
    const next = TURN[ref][INTENT_INDEX['left']];
    assert.equal(applyHeading(s, next), true);
    ref = next;
  }
  assert.equal(s.turnBuffer.length, TUNING.TURN_BUFFER_MAX);
  // With the buffer full, scan every absolute direction: an accepted press
  // must swap the tail (length stays at the cap, content changes); a
  // rejected press must leave the buffer untouched. The cap never grows.
  let swaps = 0;
  for (let i = 0; i < DIRS.length; i++) {
    const snapshot = s.turnBuffer.slice();
    const accepted = applyHeading(s, i);
    assert.ok(s.turnBuffer.length <= TUNING.TURN_BUFFER_MAX, 'cap exceeded');
    if (accepted) {
      swaps++;
      assert.equal(s.turnBuffer.length, TUNING.TURN_BUFFER_MAX);
      assert.notDeepEqual(s.turnBuffer, snapshot);
    } else {
      assert.deepEqual(s.turnBuffer, snapshot);
    }
    s.turnBuffer = snapshot;
  }
  assert.ok(swaps >= 1, 'expected at least one legal replace-last swap');
});

test('applyIntent chains relative turns against the projected heading', () => {
  const s = createWorld({ seed: 1234, mode: 'wrapped' });
  const d0 = s.dir;
  assert.equal(applyIntent(s, 'left'), true);
  const afterFirst = s.turnBuffer.slice();
  // The second 'left' resolves against the projected heading (the tail), so
  // it chains to a genuine second turn instead of duplicating the first.
  assert.equal(applyIntent(s, 'left'), true);
  assert.equal(s.turnBuffer.length, 2);
  assert.equal(s.turnBuffer[0], TURN[d0][INTENT_INDEX['left']]);
  assert.equal(s.turnBuffer[1], TURN[afterFirst[0]][INTENT_INDEX['left']]);
});

test('levelOf scales with pickups eaten', () => {
  const s = createWorld({ seed: 1234, mode: 'normal' });
  assert.equal(levelOf(s), 1);
  s.eaten = TUNING.LEVEL_EVERY;
  assert.equal(levelOf(s), 2);
});

test('currentTickMs reflects level and SLOW', () => {
  const s = createWorld({ seed: 1234, mode: 'normal' });
  const base = currentTickMs(s);
  assert.ok(base >= TUNING.MIN_TICK_MS && base <= TUNING.BASE_TICK_MS);
  s.slowTicks = 3;
  assert.equal(currentTickMs(s), base * 2);
});

test('frozen head: turning into own body is blocked, not lethal', () => {
  const a = makeArena(24, 14, 22);
  const h = (x, y, z) => idxOf(a, x, y, z);   // walls: flat linear index
  const ck = (x, y, z) => cellKey(x, y, z);   // body: bit-packed cell key
  const s = createWorld({
    seed: 5,
    mode: 'normal',
    arena: a,
    spawn: { x: 10, y: 7, z: 10 },
    body: [ck(10, 7, 10), ck(9, 7, 10), ck(8, 7, 10), ck(7, 7, 10), ck(6, 7, 10)],
    walls: [
      { cells: Int32Array.from([h(11, 7, 10)]), axis: 'x', hazard: 'stop' },
      { cells: Int32Array.from([h(10, 7, 9)]), axis: 'z', hazard: 'stop' },
    ],
  });
  assert.equal(s.dir, 0); // +x
  // Fly into the front stop wall: bump + pin, head stays.
  step(s);
  assert.ok(!s.dead);
  assert.equal(s.pinned, true);
  assert.equal(keyX(s.body[0]), 10);
  // Two chained left turns: +x -> -z (wall, re-pin) -> -x (own neck).
  assert.equal(applyIntent(s, 'left'), true);
  assert.equal(applyIntent(s, 'left'), true);
  step(s); // consume -z: wall bump, head stays pinned
  assert.equal(s.pinned, true);
  assert.equal(keyX(s.body[0]), 10);
  assert.equal(keyZ(s.body[0]), 10);
  const ev = step(s); // consume -x: target = body[1] -> frozen-head guard
  assert.ok(!s.dead, 'frozen head turning into its body must not die');
  assert.equal(s.pinned, true);
  assert.equal(keyX(s.body[0]), 10);
  assert.equal(keyY(s.body[0]), 7);
  assert.equal(keyZ(s.body[0]), 10);
  assert.ok(!ev.some((e) => e.type === 'death'));
});

test('planar world drops pitch headings, keeps side headings', () => {
  const s = createWorld({ seed: 5, rules: { planar: true } });
  assert.equal(s.rules.planar, true);
  assert.equal(applyHeading(s, 4), false); // up — dropped
  assert.equal(applyHeading(s, 5), false); // down — dropped
  assert.equal(s.turnBuffer.length, 0);
  assert.equal(applyHeading(s, 2), true);  // +z — queued
  assert.equal(s.turnBuffer.length, 1);
  assert.equal(s.turnBuffer[0], 2);
});

test('non-planar worlds still allow pitch headings', () => {
  const s = createWorld({ seed: 5 });
  assert.equal(s.rules.planar, false);
  assert.equal(applyHeading(s, 4), true);
  assert.equal(s.turnBuffer.length, 1);
});