/**
 * Phase 5a progression store tests: round-trip, corrupt-data fallback,
 * reset, score banking (best-max, credits-always), derived global score,
 * linear unlocks, inventory credits, and credit spending.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultProgress, loadProgress, saveProgress, resetProgress,
  globalScore, isUnlocked, bankWin, creditItem, spendCredits,
} from '../src/progress.js';

/** Minimal in-memory Storage fake. */
function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
}

test('loadProgress returns defaults when storage is empty or unavailable', () => {
  assert.deepEqual(loadProgress(fakeStorage()), defaultProgress());
  assert.deepEqual(loadProgress(null), defaultProgress()); // no storage at all
  const broken = { getItem() { throw new Error('denied'); } };
  assert.deepEqual(loadProgress(broken), defaultProgress());
});

test('corrupt or wrong-version JSON falls back to defaults', () => {
  const s = fakeStorage({ 'serpentine.progress': '{{{not json' });
  assert.deepEqual(loadProgress(s), defaultProgress());
  const s2 = fakeStorage({ 'serpentine.progress': JSON.stringify({ version: 99, unlocked: ['level1'] }) });
  assert.deepEqual(loadProgress(s2), defaultProgress());
});

test('round-trip: save then load preserves the schema', () => {
  const s = fakeStorage();
  const p = defaultProgress();
  p.bests.level1 = 250;
  p.credits = 100;
  p.inventory.shield = 2;
  saveProgress(p, s);
  const q = loadProgress(s);
  assert.deepEqual(q, p);
});

test('loadProgress fills missing fields defensively', () => {
  const s = fakeStorage({
    'serpentine.progress': JSON.stringify({ version: 2, unlocked: ['level1', 42, 'level2'] }),
  });
  const p = loadProgress(s);
  assert.deepEqual(p.unlocked, ['level1', 'level2']); // non-strings dropped
  assert.equal(p.credits, 0);
  assert.deepEqual(p.bests, {});
});

test('v1 stores migrate: chain head unlocked, everything else kept', () => {
  // The exact shape a pre-tutorial-realm save has: mid-chain unlocks.
  const s = fakeStorage({
    'serpentine.progress': JSON.stringify({
      version: 1,
      unlocked: ['level1', 'level2'],
      bests: { level1: 850, level2: 490 },
      credits: 120,
      inventory: { shield: 1 },
    }),
  });
  const p = loadProgress(s);
  assert.equal(p.version, 2);
  assert.deepEqual(p.unlocked, ['tut1', 'level1', 'level2']);
  assert.deepEqual(p.bests, { level1: 850, level2: 490 });
  assert.equal(p.credits, 120);
  assert.equal(p.inventory.shield, 1);
});

test('v1 store that already knows the chain head migrates without duplication', () => {
  const s = fakeStorage({
    'serpentine.progress': JSON.stringify({ version: 1, unlocked: ['tut1', 'level1'] }),
  });
  const p = loadProgress(s);
  assert.equal(p.version, 2);
  assert.deepEqual(p.unlocked, ['tut1', 'level1']);
});

test('resetProgress wipes back to defaults and persists', () => {
  const s = fakeStorage();
  const p = defaultProgress();
  p.credits = 999;
  saveProgress(p, s);
  const wiped = resetProgress(s);
  assert.deepEqual(wiped, defaultProgress());
  assert.deepEqual(loadProgress(s), defaultProgress());
});

test('bankWin: best is max-scored, credits always grow, unlock is linear', () => {
  const p = defaultProgress();
  // First clear: banks score, unlocks level2, +100 credits.
  let r = bankWin(p, 'level1', 250, { credits: 100, nextLevel: 'level2' });
  assert.equal(r.improved, true);
  assert.equal(p.bests.level1, 250);
  assert.equal(p.credits, 100);
  assert.ok(isUnlocked(p, 'level2'));
  // Replay with a worse score: best stays, credits still grow, no double unlock.
  r = bankWin(p, 'level1', 120, { credits: 100, nextLevel: 'level2' });
  assert.equal(r.improved, false);
  assert.equal(p.bests.level1, 250);
  assert.equal(p.credits, 200);
  assert.equal(p.unlocked.filter((x) => x === 'level2').length, 1);
  // New best replaces.
  r = bankWin(p, 'level1', 400, { credits: 0 });
  assert.equal(r.improved, true);
  assert.equal(p.bests.level1, 400);
});

test('bankWin tolerates missing outcome and negative scores', () => {
  const p = defaultProgress();
  bankWin(p, 'level1', 50);
  assert.equal(p.bests.level1, 50);
  assert.equal(p.credits, 0);
  bankWin(p, 'level1', -10);
  assert.equal(p.bests.level1, 50, 'negative scores never lower a best');
});

test('bankWin reads credits nested under reward (level-descriptor shape)', () => {
  const p = defaultProgress();
  // The exact shape levels.js produces: { nextLevel, reward: { credits } }.
  bankWin(p, 'level1', 250, { nextLevel: 'level2', reward: { credits: 100 } });
  assert.equal(p.credits, 100);
  assert.ok(isUnlocked(p, 'level2'));
  // Direct credits still work and take precedence when both are present.
  bankWin(p, 'level1', 0, { credits: 7, reward: { credits: 999 } });
  assert.equal(p.credits, 107);
});

test('globalScore is derived from bests, never stored', () => {
  const p = defaultProgress();
  p.bests.level1 = 250;
  p.bests.level2 = 130;
  assert.equal(globalScore(p), 380);
  assert.equal(p.global, undefined, 'no stored global field');
  // Spending credits never touches the derived total.
  spendCredits(p, 100);
  assert.equal(globalScore(p), 380);
});

test('creditItem accumulates inventory counts', () => {
  const p = defaultProgress();
  creditItem(p, 'shield');
  creditItem(p, 'shield', 2);
  assert.equal(p.inventory.shield, 3);
});

test('spendCredits refuses insufficient balance and bad amounts', () => {
  const p = defaultProgress();
  p.credits = 50;
  assert.equal(spendCredits(p, 100), false);
  assert.equal(p.credits, 50);
  assert.equal(spendCredits(p, -5), false);
  assert.equal(spendCredits(p, 50), true);
  assert.equal(p.credits, 0);
});

test('saveProgress returns false when storage throws (session-only fallback)', () => {
  const broken = { setItem() { throw new Error('quota'); } };
  assert.equal(saveProgress(defaultProgress(), broken), false);
});

test('dev flag: defaults false, survives save/load, reset clears it', () => {
  // Defaults carry the flag off.
  assert.equal(defaultProgress().dev, false);
  // Round-trip: dev:true persists through save → load.
  const s = fakeStorage();
  const p = defaultProgress();
  p.dev = true;
  saveProgress(p, s);
  assert.equal(loadProgress(s).dev, true);
  // RESTART PROGRESS (resetProgress writes defaults) clears the flag.
  const p2 = loadProgress(s);
  p2.dev = true;
  saveProgress(p2, s);
  const p3 = resetProgress(s);
  assert.equal(p3.dev, false);
  assert.equal(loadProgress(s).dev, false);
});

test('dev flag: v2 saves without the field load with dev:false (no migration needed)', () => {
  const legacy = { version: 2, unlocked: ['tut1'], bests: {}, credits: 0, upgrades: [], inventory: {} };
  const s = fakeStorage({ 'serpentine.progress': JSON.stringify(legacy) });
  const p = loadProgress(s);
  assert.equal(p.dev, false);
  // Non-boolean junk is coerced off, never trusted.
  const s2 = fakeStorage({ 'serpentine.progress': JSON.stringify({ ...legacy, dev: 'yes' }) });
  assert.equal(loadProgress(s2).dev, false);
});