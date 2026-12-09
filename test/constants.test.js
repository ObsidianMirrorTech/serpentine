import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cellKey, keyX, keyY, keyZ, DIRS, OPPOSITE, MODES,
  TURN, INTENT_INDEX, intentFor,
} from '../src/sim/constants.js';
import { makeArena, LEVEL1, idxOf, idxX, idxY, idxZ } from '../src/sim/arena.js';

test('LEVEL1 arena is 30x20x30', () => {
  assert.deepEqual({ ...LEVEL1 }, { x: 30, y: 20, z: 30, count: 30 * 20 * 30 });
});

test('cell key and flat index round-trip for every cell', () => {
  // Covers the shipped Level 1 grid AND the Level 2 dimensions, so any
  // future arena size is validated by the same invariant.
  for (const a of [LEVEL1, makeArena(42, 26, 42)]) {
    for (let z = 0; z < a.z; z++) {
      for (let y = 0; y < a.y; y++) {
        for (let x = 0; x < a.x; x++) {
          const k = cellKey(x, y, z);
          assert.equal(keyX(k), x);
          assert.equal(keyY(k), y);
          assert.equal(keyZ(k), z);
          const i = idxOf(a, x, y, z);
          assert.equal(idxX(a, i), x);
          assert.equal(idxY(a, i), y);
          assert.equal(idxZ(a, i), z);
        }
      }
    }
  }
});

test('OPPOSITE is an involution over the six headings', () => {
  assert.equal(DIRS.length, 6);
  for (let d = 0; d < 6; d++) {
    assert.equal(OPPOSITE[OPPOSITE[d]], d);
    assert.notEqual(OPPOSITE[d], d);
  }
});

test('turn table is reversal-proof for every heading and intent', () => {
  const intents = ['left', 'right', 'up', 'down'];
  for (const intent of intents) assert.ok(intent in INTENT_INDEX);
  for (let dir = 0; dir < 6; dir++) {
    for (const intent of intents) {
      const next = TURN[dir][INTENT_INDEX[intent]];
      assert.notEqual(next, OPPOSITE[dir], `${intent} from ${dir} must not reverse`);
      assert.ok(next >= 0 && next < 6);
    }
    // A 180-degree "intent" simply does not exist.
    assert.equal(intentFor(dir, OPPOSITE[dir]), '');
  }
});

test('intentFor maps a target heading to a valid intent vocabulary word', () => {
  for (let dir = 0; dir < 6; dir++) {
    for (let abs = 0; abs < 6; abs++) {
      const it = intentFor(dir, abs);
      assert.ok(it === '' || ['left', 'right', 'up', 'down'].includes(it));
    }
  }
});

test('modes are exactly normal, wrapped, sandbox', () => {
  assert.deepEqual([...MODES], ['normal', 'wrapped', 'sandbox']);
});