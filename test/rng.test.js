import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, fnv1a, hashState } from '../src/sim/rng.js';
import { createWorld } from '../src/sim/world.js';

test('mulberry32 is deterministic for a given seed', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});

test('mulberry32 produces values in [0,1) and differs across seeds', () => {
  const a = mulberry32(1);
  const c = mulberry32(2);
  let diff = false;
  for (let i = 0; i < 50; i++) {
    const v = a();
    assert.ok(v >= 0 && v < 1);
    if (v !== c()) diff = true;
  }
  assert.ok(diff, 'different seeds should diverge');
});

test('fnv1a is deterministic, order-sensitive, uint32', () => {
  assert.equal(fnv1a('serpentine'), fnv1a('serpentine'));
  assert.notEqual(fnv1a('serpentine'), fnv1a('SERPENTINE'));
  assert.notEqual(fnv1a('ab'), fnv1a('ba'));
  const h = fnv1a('');
  assert.ok(Number.isInteger(h) && h >= 0 && h <= 0xffffffff);
});

test('hashState is stable for identical worlds and sensitive to changes', () => {
  const s1 = createWorld({ seed: 7, mode: 'normal' });
  const s2 = createWorld({ seed: 7, mode: 'normal' });
  assert.equal(hashState(s1), hashState(s2));

  const s3 = createWorld({ seed: 7, mode: 'normal' });
  s3.score += 1;
  assert.notEqual(hashState(s1), hashState(s3));

  const s4 = createWorld({ seed: 8, mode: 'normal' });
  assert.notEqual(hashState(s1), hashState(s4));
});