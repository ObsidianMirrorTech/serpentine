import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, applyIntent, applyHeading, levelOf, currentTickMs } from '../src/sim/world.js';
import { TUNING, DIRS, TURN, INTENT_INDEX, OPPOSITE, keyX, keyY, keyZ } from '../src/sim/constants.js';
import { idxOf } from '../src/sim/arena.js';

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
  // Reversal and straight-ahead are rejected; the buffer is untouched.
  assert.equal(applyHeading(s, d0), false);
  assert.equal(applyHeading(s, OPPOSITE[d0]), false);
  assert.deepEqual(s.turnBuffer, [legal]);
  // Non-integer / out-of-range indices are programming errors → throw.
  assert.throws(() => applyHeading(s, 6), RangeError);
  assert.throws(() => applyHeading(s, -1), RangeError);
  assert.throws(() => applyHeading(s, 1.5), RangeError);
  // Buffer cap is respected.
  const s2 = createWorld({ seed: 1234, mode: 'wrapped' });
  let queued = 0;
  for (let i = 0; i < DIRS.length; i++) if (applyHeading(s2, i)) queued++;
  assert.equal(queued, TUNING.TURN_BUFFER_MAX);
});

test('applyIntent is a parse-only wrapper over applyHeading', () => {
  const a = createWorld({ seed: 1234, mode: 'wrapped' });
  const b = createWorld({ seed: 1234, mode: 'wrapped' });
  const abs = TURN[a.dir][INTENT_INDEX['left']];
  assert.equal(applyIntent(a, 'left'), applyHeading(b, abs));
  assert.deepEqual(a.turnBuffer, b.turnBuffer);
  assert.equal(applyIntent(a, 'bogus'), false); // unknown vocabulary rejected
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