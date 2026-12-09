import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoop } from '../src/loop.js';

function makeLoop(overrides = {}) {
  let clock = 0;
  let ticks = 0;
  const alphas = [];
  const loop = createLoop({
    onTick: () => { ticks++; },
    onRender: (a) => { alphas.push(a); },
    now: () => clock,
    tickMs: 100,
    ...overrides,
  });
  return { loop, get ticks() { return ticks; }, alphas, setClock: (t) => { clock = t; } };
}

test('loop fires ticks on the fixed grid with interpolation alpha', () => {
  const m = makeLoop();
  assert.equal(m.loop.advance(50), 0); // 50ms of 100ms tick
  assert.ok(Math.abs(m.loop.alpha - 0.5) < 1e-9);
  assert.equal(m.loop.advance(110), 1); // absolute t=110 -> 110ms accumulated -> 1 tick
  assert.ok(Math.abs(m.loop.alpha - 0.1) < 1e-9);
  assert.equal(m.ticks, 1);
});

test('frame delta is clamped (tab-switch safety)', () => {
  const m = makeLoop({ maxFrameMs: 250, maxCatchUp: 5 });
  m.loop.advance(0);
  const n = m.loop.advance(10_000); // would be 100 ticks unclamped
  assert.ok(n <= 5, `expected <= 5 catch-up ticks, got ${n}`);
});

test('backlog is dropped after max catch-up', () => {
  const m = makeLoop({ tickMs: 10, maxCatchUp: 5 });
  m.loop.advance(0);
  const n = m.loop.advance(250); // 25 ticks worth, cap is 5
  assert.equal(n, 5);
  assert.ok(m.loop.accumulated <= 9, 'backlog must be truncated, not banked');
});

test('onRender fires exactly once per advance with alpha in [0,1)', () => {
  const m = makeLoop();
  m.loop.advance(35);
  m.loop.advance(120);
  assert.equal(m.alphas.length, 2);
  for (const a of m.alphas) assert.ok(a >= 0 && a <= 1);
});

test('setTickMs changes the tick rate', () => {
  const m = makeLoop();
  m.loop.advance(0);
  m.loop.setTickMs(50);
  assert.equal(m.loop.getTickMs(), 50);
  assert.equal(m.loop.advance(110), 2); // 110 / 50 -> 2 ticks
});

test('negative time deltas are ignored', () => {
  const m = makeLoop();
  m.loop.advance(100);
  const before = m.ticks;
  m.loop.advance(50); // time went backwards
  assert.equal(m.ticks, before);
});