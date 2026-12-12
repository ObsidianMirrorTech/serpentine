/**
 * Spacebar slowdown: snake-local motion divisor, accumulator gating,
 * render glide hints, and replay determinism for rate changes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, setSnakeDiv, hashState } from '../src/sim/world.js';
import { runReplay, createRecorder } from '../src/sim/replay.js';
import { makeZone } from '../src/sim/zones.js';

test('setSnakeDiv validates and applies', () => {
  const s = createWorld({ seed: 42 });
  assert.equal(setSnakeDiv(s, 2), true);
  assert.equal(s.snakeDiv, 2);
  assert.equal(setSnakeDiv(s, 1), true);
  assert.equal(s.snakeDiv, 1);
  assert.equal(setSnakeDiv(s, 0), false);
  assert.equal(setSnakeDiv(s, -2), false);
  assert.equal(setSnakeDiv(s, 1.5), false);
  assert.equal(setSnakeDiv(s, 'x'), false);
  assert.equal(s.snakeDiv, 1); // rejects leave state untouched
});

test('setSnakeDiv is refused on dead worlds', () => {
  const s = createWorld({ seed: 42 });
  s.dead = true;
  assert.equal(setSnakeDiv(s, 2), false);
  assert.equal(s.snakeDiv, 1);
});

test('div=2: snake acts every second tick, hints match reality', () => {
  const s = createWorld({ seed: 1234, mode: 'wrapped' });
  setSnakeDiv(s, 2);
  let prevHead = s.body[0];
  for (let t = 1; t <= 20; t++) {
    step(s);
    const acted = s.body[0] !== prevHead;
    assert.equal(s.snakeMoved, acted, `snakeMoved on tick ${t}`);
    assert.equal(s.snakeVisDiv, 2);
    assert.equal(s.snakeAcc, t % 2); // 0 right after a move, 1 on a skip
    prevHead = s.body[0];
  }
  assert.equal(s.tick, 20); // global clock unaffected by the divisor
});

test('div=3: accumulator pattern 1,2,0 with matching render hints', () => {
  const s = createWorld({ seed: 99, mode: 'wrapped' });
  setSnakeDiv(s, 3);
  const map = (alpha) => {
    const d = s.snakeVisDiv;
    return s.snakeMoved ? alpha / d : (s.snakeAcc + alpha) / d;
  };
  for (let t = 1; t <= 12; t++) {
    step(s);
    if (s.snakeMoved) {
      assert.equal(s.snakeAcc, 0);
      assert.equal(map(0), 0); // move tick starts at the previous cell
    } else {
      assert.equal(s.snakeAcc, t % 3 === 0 ? 0 : t % 3);
      // Skip ticks glide toward the current cell and land exactly on it:
      assert.ok(map(1) <= 1);
      if (s.snakeAcc === 2) assert.equal(map(1), 1);
    }
  }
});

test('slowdown is snake-local: crystal spawn schedule ignores the divisor', () => {
  const crystalTicks = (div) => {
    const s = createWorld({ seed: 21, mode: 'wrapped', zones: [makeZone({ name: 'cry', kind: 'crystal', x0: 0, y0: 0, z0: 0, x1: 29, y1: 19, z1: 29, inset: 1, concurrent: 3, stock: Infinity })] });
    setSnakeDiv(s, div);
    const out = [];
    // CRYSTAL_BASE_EVERY is 150 ticks at level 1, so run past two spawn windows.
    for (let t = 0; t < 220 && !s.dead; t++) {
      for (const ev of step(s)) {
        if (ev.type === 'crystal') out.push(s.tick);
      }
    }
    return out;
  };
  const slow = crystalTicks(3);
  const fast = crystalTicks(1);
  assert.ok(fast.length > 0, 'expected at least one crystal spawn');
  assert.deepEqual(slow, fast);
});

test('createRecorder records rate changes alongside intents', () => {
  const rec = createRecorder();
  rec.record(3, 'left');
  rec.recordRate(5, 2);
  assert.deepEqual(rec.log, [{ t: 3, intent: 'left' }, { t: 5, div: 2 }]);
});

test('runReplay applies div entries deterministically', () => {
  const log = [{ t: 0, div: 2 }, { t: 6, div: 1 }, { t: 12, intent: 'left' }];
  const a = runReplay(99, { mode: 'wrapped' }, log, 40);
  const b = runReplay(99, { mode: 'wrapped' }, log, 40);
  assert.deepEqual(a.hashes, b.hashes);
  assert.equal(a.state.tick, 40);
  // The slowed run must diverge from a full-rate run.
  const fast = runReplay(99, { mode: 'wrapped' }, [{ t: 0, div: 1 }], 40);
  assert.notDeepEqual(a.hashes, fast.hashes);
});

test('live rate changes match replay hash-for-hash', () => {
  const seed = 555;
  const log = [];
  const live = createWorld({ seed, mode: 'wrapped' });
  const hashes = [hashState(live)];
  let div = 1;
  for (let t = 1; t <= 30; t++) {
    // Mirror main.js: engage at tick 5, release at 15, recorded at the
    // current (pre-step) tick so replay applies them at the same boundary.
    if (t === 5 && div === 1) {
      setSnakeDiv(live, 2);
      log.push({ t: live.tick, div: 2 });
      div = 2;
    }
    if (t === 15 && div === 2) {
      setSnakeDiv(live, 1);
      log.push({ t: live.tick, div: 1 });
      div = 1;
    }
    step(live);
    hashes.push(hashState(live));
  }
  const rep = runReplay(seed, { mode: 'wrapped' }, log, 30);
  assert.deepEqual(rep.hashes, hashes);
});