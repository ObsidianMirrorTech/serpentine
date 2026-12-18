/**
 * Progress-bar deck tests (src/ui/bars.js). The deck is headless-safe, so these
 * run under plain `node --test` with no DOM. Covers: add/remove/clear, source
 * evaluation + non-finite clamp, up/down movement (set/nudge), set/nudge vs
 * source precedence, max resolution (number / function / captured first value),
 * fill clamping, and the shipped FRUIT LEFT demo source counting down.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { BarDeck } from '../src/ui/bars.js';
import { LEVELS, levelById } from '../src/sim/levels.js';

test('add/remove/clear manage the bar set', () => {
  const deck = new BarDeck();
  deck.add({ id: 'a', label: 'A' });
  deck.add({ id: 'b', label: 'B' });
  assert.deepEqual([...deck.bars.keys()], ['a', 'b']);
  deck.remove('a');
  assert.equal(deck.bars.has('a'), false);
  assert.equal(deck.bars.has('b'), true);
  deck.remove('nope'); // no-op, must not throw
  deck.clear();
  assert.equal(deck.bars.size, 0);
  deck.clear(); // idempotent
});

test('add with no id is a no-op; re-add replaces by id', () => {
  const deck = new BarDeck();
  assert.equal(deck.add(null), null);
  assert.equal(deck.add({}), null);
  assert.equal(deck.bars.size, 0);
  deck.add({ id: 'x', label: 'first' });
  deck.add({ id: 'x', label: 'second' });
  assert.equal(deck.bars.size, 1);
  assert.equal(deck.bars.get('x').spec.label, 'second');
});

test('source-driven bar re-derives its value on every update', () => {
  const deck = new BarDeck();
  let fuel = 10;
  deck.add({ id: 'fuel', source: () => fuel, max: 10 });
  deck.update({});
  assert.equal(deck.bars.get('fuel').value, 10);
  fuel = 4;
  deck.update({});
  assert.equal(deck.bars.get('fuel').value, 4);
});

test('non-finite source values clamp to 0', () => {
  const deck = new BarDeck();
  deck.add({ id: 'f', source: () => NaN, max: 5 });
  deck.update({});
  assert.equal(deck.bars.get('f').value, 0);
  assert.equal(deck.frac('f'), 0);
});

test('set/nudge drive non-source bars in both directions; source bars ignore them', () => {
  const deck = new BarDeck();
  deck.add({ id: 'manual', max: 10 });
  deck.set('manual', 6);
  assert.equal(deck.bars.get('manual').value, 6);
  deck.nudge('manual', -2); // down
  assert.equal(deck.bars.get('manual').value, 4);
  deck.nudge('manual', 3); // up
  assert.equal(deck.bars.get('manual').value, 7);
  deck.set('manual', 'not-a-number'); // non-finite -> 0
  assert.equal(deck.bars.get('manual').value, 0);

  // A source-driven bar ignores set/nudge — the source wins on update.
  deck.add({ id: 'src', source: () => 9, max: 10 });
  deck.set('src', 1);
  deck.nudge('src', 5);
  deck.update({});
  assert.equal(deck.bars.get('src').value, 9);
});

test('fill fraction is clamped to [0, 1]', () => {
  const deck = new BarDeck();
  deck.add({ id: 'c', max: 10 });
  deck.set('c', 25); // over max
  assert.equal(deck.frac('c'), 1);
  deck.set('c', -3); // under zero
  assert.equal(deck.frac('c'), 0);
  deck.set('c', 5);
  assert.equal(deck.frac('c'), 0.5);
  assert.equal(deck.frac('unknown'), 0);
});

test('max resolution: explicit number, function of state, or captured first value', () => {
  const deck = new BarDeck();
  // Explicit number.
  deck.add({ id: 'num', source: () => 3, max: 6 });
  deck.update({});
  assert.equal(deck.bars.get('num').max, 6);
  // Function of state (re-evaluated each update).
  deck.add({ id: 'fn', source: (s) => s.left, max: (s) => s.total });
  deck.update({ left: 2, total: 8 });
  assert.equal(deck.bars.get('fn').max, 8);
  assert.equal(deck.frac('fn'), 0.25);
  deck.update({ left: 4, total: 8 });
  assert.equal(deck.frac('fn'), 0.5);
  // Captured first value (a counting-down bar starts full).
  deck.add({ id: 'cap', source: () => 7 });
  deck.update({});
  assert.equal(deck.bars.get('cap').max, 7);
});

test('shipped FRUIT LEFT demo source counts down as the goal is eaten', () => {
  // TUT1 and TUT2 both ship the demo bar; both have goal {eat, zone arena, count 5}.
  for (const id of ['tut1', 'tut2']) {
    const level = levelById(id);
    assert.ok(level.bars?.length, `${id} ships at least one bar`);
    const bar = level.bars[0];
    assert.equal(bar.id, 'fruit');
    assert.equal(bar.label, 'FRUIT LEFT');
    const deck = new BarDeck();
    deck.add(bar);
    // Nothing eaten yet: full.
    deck.update({ goal: { count: 5, zone: 'arena' }, goalEaten: {} });
    assert.equal(deck.bars.get('fruit').value, 5, `${id}: starts full`);
    assert.equal(deck.frac('fruit'), 1);
    // Three eaten: two left.
    deck.update({ goal: { count: 5, zone: 'arena' }, goalEaten: { arena: 3 } });
    assert.equal(deck.bars.get('fruit').value, 2, `${id}: counts down`);
    assert.equal(deck.frac('fruit'), 0.4);
    // Goal complete (and then some): empty, never negative.
    deck.update({ goal: { count: 5, zone: 'arena' }, goalEaten: { arena: 9 } });
    assert.equal(deck.bars.get('fruit').value, 0, `${id}: clamps at zero`);
  }
});

test('TUT3 ships dual per-room FRUIT LEFT mirrors over the allOf goal', () => {
  const level = levelById('tut3');
  assert.equal(level.bars?.length, 2, 'tut3: exactly two bars');
  assert.deepEqual(level.bars.map((b) => b.id), ['fruitA', 'fruitB']);
  const deck = new BarDeck();
  for (const bar of level.bars) deck.add(bar);
  // Nothing eaten: both full.
  deck.update({ goalEaten: {} });
  assert.equal(deck.frac('fruitA'), 1);
  assert.equal(deck.frac('fruitB'), 1);
  // One fruit in room A only: A counts down, B untouched — per-room isolation.
  deck.update({ goalEaten: { roomA: 2 } });
  assert.equal(deck.bars.get('fruitA').value, 1);
  assert.equal(deck.frac('fruitA'), 1 / 3);
  assert.equal(deck.bars.get('fruitB').value, 3);
  assert.equal(deck.frac('fruitB'), 1);
  // Both complete: empty, never negative.
  deck.update({ goalEaten: { roomA: 9, roomB: 9 } });
  assert.equal(deck.bars.get('fruitA').value, 0);
  assert.equal(deck.bars.get('fruitB').value, 0);
});

test('demo bars are scoped to TUT1/TUT2/TUT3 only', () => {
  // Guard: the FRUIT LEFT demo must not silently spread to other levels.
  const withBars = LEVELS.filter((l) => l.bars?.length).map((l) => l.id);
  assert.deepEqual(withBars, ['tut1', 'tut2', 'tut3']);
});