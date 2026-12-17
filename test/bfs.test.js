import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { flood, isFree, findSafeCell } from '../src/sim/bfs.js';
import { mulberry32 } from '../src/sim/rng.js';
import { idxOf, idxY } from '../src/sim/arena.js';
import { keyX, keyY, keyZ } from '../src/sim/constants.js';

function headIdx(state) {
  const k = state.body[0];
  return idxOf(state.arena, keyX(k), keyY(k), keyZ(k));
}

test('flood from head reaches every free cell in normal mode', () => {
  const s = createWorld({ seed: 5, mode: 'normal' });
  const { dist, area } = flood(s, headIdx(s));
  assert.ok(area > 0);
  // Every body cell except the (occupied) start is unreachable.
  for (let b = 1; b < s.body.length; b++) {
    const k = s.body[b];
    assert.equal(dist[idxOf(s.arena, keyX(k), keyY(k), keyZ(k))], -1);
  }
  // Free cells are reachable (arena is open at start). The occupied head
  // seed cell itself is also counted in `area`, hence +1.
  assert.equal(area, s.arena.count - s.body.length + 1);
});

test('flood covers the whole torus in wrapped mode', () => {
  const s = createWorld({ seed: 5, mode: 'wrapped' });
  const { area } = flood(s, headIdx(s));
  assert.equal(area, s.arena.count - s.body.length + 1);
});

test('isFree reflects occupancy', () => {
  const s = createWorld({ seed: 5, mode: 'normal' });
  const k = s.body[1];
  assert.equal(isFree(s, idxOf(s.arena, keyX(k), keyY(k), keyZ(k))), false);
});

test('findSafeCell is deterministic per draw stream and returns a free cell', () => {
  const s = createWorld({ seed: 9, mode: 'normal' });
  const a = findSafeCell(s, mulberry32(77));
  const b = findSafeCell(s, mulberry32(77));
  assert.equal(a, b);
  assert.ok(a >= 0);
  assert.equal(isFree(s, a), true);
});

test('planar world: flood never crosses y levels (bfs never proposes pitch)', () => {
  // eachNeighbor skips pitch moves (d >= 4) in planar worlds so the movement
  // graph — autopilot, spawn safety, flood reachability — agrees with
  // applyHeading's drop. Flood must therefore stay on the head's y plane.
  const s = createWorld({ seed: 5, mode: 'normal', rules: { planar: true } });
  const h = headIdx(s);
  const headY = idxY(s.arena, h);
  const { dist, area } = flood(s, h);
  assert.ok(area > 0, 'flood reaches the head plane');
  assert.ok(s.arena.y > 1, 'arena is multi-level (test is not vacuous)');
  for (let i = 0; i < s.arena.count; i++) {
    if (dist[i] >= 0) {
      assert.equal(idxY(s.arena, i), headY, `cell ${i} off the head plane is reachable`);
    }
  }
});