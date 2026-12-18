/**
 * briefings.js — registry, generic scoped seen-state API, universal trigger
 * matcher. Pure shell-side logic: node:test with fake storage (no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRIEFINGS, briefingFor,
  loadSeen, saveSeen, isSeen, markSeen, resetSeen, resetScope,
  TRIGGERS, registerTrigger, triggerMatches, seenKeyFor, resolveTrigger,
} from '../src/ui/briefings.js';

const KEY = 'serpentine.briefingsSeen';

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    _map: m,
  };
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

test('registry: briefingFor returns the registered spec or null', () => {
  assert.equal(briefingFor('nosuchlevel'), null, 'empty-ready: miss → null');
  BRIEFINGS.testlevel = { title: 'T', lines: ['x'] };
  assert.equal(briefingFor('testlevel').title, 'T');
  delete BRIEFINGS.testlevel;
  assert.equal(briefingFor('testlevel'), null);
});

test('all tutorial levels ship real card specs (locked 2026-12-20 copy)', () => {
  const expected = {
    tut1: 'FIRST LIGHT', tut2: 'THE LONG SNAKE', tut3: 'DANGEROUS CRYSTALS',
    tut4: 'THE RING', tut5: 'SLOW WATERS', tut6: 'THE VAULT', tut7: 'FLATLAND',
  };
  for (const [id, title] of Object.entries(expected)) {
    const spec = briefingFor(id);
    assert.ok(spec, `${id}: ships a card`);
    assert.equal(spec.id, id, `${id}: spec id matches the level`);
    assert.equal(spec.title, title, `${id}: exact level-name title`);
    assert.equal(spec.repeat, 'always', `${id}: every level start shows the card`);
    assert.ok(Array.isArray(spec.lines) && spec.lines.length >= 2 && spec.lines.length <= 3,
      `${id}: 2-3 lines`);
    assert.ok(spec.lines.every((l) => typeof l === 'string' && l.length > 0), `${id}: non-empty lines`);
  }
  // Shard-objective levels say EXIT SHARD (registry name), never bare "shard".
  for (const id of ['tut4', 'tut5', 'tut7']) {
    assert.ok(briefingFor(id).lines.some((l) => l.includes('EXIT SHARD')),
      `${id}: shard objective says EXIT SHARD`);
  }
});

test('placeholder: validation realm (void1) is excluded — plays as-is', () => {
  assert.equal(briefingFor('void1'), null);
});

test('registry: a real entry takes precedence over the placeholder', () => {
  const real = BRIEFINGS.tut2;
  BRIEFINGS.tut2 = { title: 'REAL', lines: ['x'] };
  assert.equal(briefingFor('tut2').title, 'REAL');
  BRIEFINGS.tut2 = real; // restore the shipped spec (registry is frozen; tests mutate freely)
  assert.equal(briefingFor('tut2').title, 'THE LONG SNAKE');
});

// ---------------------------------------------------------------------------
// Seen-state API (Q3: generic scoped keys, everyone is a consumer)
// ---------------------------------------------------------------------------

test('seen API: mark/isSeen round-trip + persistence', () => {
  const s = fakeStorage();
  loadSeen(s);
  assert.equal(isSeen('level:tut3'), false);
  markSeen('level:tut3');
  assert.equal(isSeen('level:tut3'), true);
  // The key persists under serpentine.briefingsSeen and reloads.
  const raw = JSON.parse(s.getItem(KEY));
  assert.ok(Array.isArray(raw) && raw.includes('level:tut3'));
  const s2 = fakeStorage();
  s2._map.set(KEY, s.getItem(KEY));
  loadSeen(s2);
  assert.equal(isSeen('level:tut3'), true);
});

test('seen API: corrupt storage falls back to empty', () => {
  const s = fakeStorage();
  s._map.set(KEY, '{{{not json');
  loadSeen(s);
  assert.equal(isSeen('anything'), false);
});

test('seen API: storage that throws keeps an in-memory session', () => {
  const broken = { getItem() { throw new Error('nope'); }, setItem() { throw new Error('nope'); } };
  loadSeen(broken); // must not throw
  markSeen('mem:1');
  assert.equal(isSeen('mem:1'), true); // survives without storage
  assert.equal(saveSeen(broken), false); // reports the failure
});

test('seen API: resetSeen clears all / by prefix / by predicate; resetScope prefixes', () => {
  const s = fakeStorage();
  loadSeen(s);
  for (const k of ['level:tut1', 'level:tut2', 'area:vault:d1', 'menu:x']) markSeen(k);
  resetScope('area:');
  assert.equal(isSeen('area:vault:d1'), false);
  assert.equal(isSeen('level:tut1'), true);
  resetSeen((k) => k.startsWith('level:'));
  assert.equal(isSeen('level:tut1'), false);
  assert.equal(isSeen('menu:x'), true);
  resetSeen();
  assert.equal(isSeen('menu:x'), false);
  assert.equal(JSON.parse(s.getItem(KEY)).length, 0, 'resets persist');
});

// ---------------------------------------------------------------------------
// Trigger matcher (Q2: interceptor pattern — data, not code paths)
// ---------------------------------------------------------------------------

test('triggerMatches: event field, extra event fields, context fields', () => {
  const ctx = { events: [{ type: 'death', cause: 'wall' }], phase: 'playing', levelId: 'tut1' };
  assert.equal(triggerMatches({ event: 'death' }, ctx), true);
  assert.equal(triggerMatches({ event: 'pickup' }, ctx), false);
  assert.equal(triggerMatches({ event: 'death', cause: 'wall' }, ctx), true);
  assert.equal(triggerMatches({ event: 'death', cause: 'self' }, ctx), false,
    'extra event fields must match');
  assert.equal(triggerMatches({ phase: 'gameover' }, ctx), false);
  assert.equal(triggerMatches({ levelId: 'tut1' }, ctx), true,
    'context fields match directly');
  assert.equal(triggerMatches({}, ctx), true, 'empty when matches everything');
  assert.equal(triggerMatches(undefined, ctx), true);
});

test('seenKeyFor: unless.seen > scope:id > id > null', () => {
  assert.equal(seenKeyFor({ id: 'a', scope: 's', unless: { seen: 'u' } }), 'u');
  assert.equal(seenKeyFor({ id: 'a', scope: 's' }), 's:a');
  assert.equal(seenKeyFor({ id: 'a' }), 'a');
  assert.equal(seenKeyFor({}), null);
});

const deathCtx = () => ({ events: [{ type: 'death', cause: 'wall' }], phase: 'playing', levelId: 'tut1' });

test('resolveTrigger: repeat always fires every time', () => {
  TRIGGERS.length = 0;
  loadSeen(fakeStorage());
  registerTrigger({ id: 't-always', when: { event: 'death' }, repeat: 'always', card: { title: 'A' } });
  assert.ok(resolveTrigger(deathCtx()));
  assert.ok(resolveTrigger(deathCtx()));
  assert.ok(resolveTrigger(deathCtx()));
});

test('resolveTrigger: repeat once fires exactly once, then marks seen', () => {
  TRIGGERS.length = 0;
  loadSeen(fakeStorage());
  registerTrigger({ id: 't-once', when: { event: 'death' }, repeat: 'once', card: { title: 'O' } });
  assert.equal(resolveTrigger(deathCtx())?.id, 't-once');
  assert.equal(isSeen('t-once'), true, 'firing marks seen');
  assert.equal(resolveTrigger(deathCtx()), null, 'spent — no further match');
});

test('resolveTrigger: repeat scoped uses a namespaced key, resetScope re-arms', () => {
  TRIGGERS.length = 0;
  loadSeen(fakeStorage());
  registerTrigger({ id: 'd1', scope: 'area:vault', when: { event: 'death' }, repeat: 'scoped', card: { title: 'S' } });
  assert.equal(resolveTrigger(deathCtx())?.id, 'd1');
  assert.equal(isSeen('area:vault:d1'), true);
  assert.equal(resolveTrigger(deathCtx()), null);
  resetScope('area:vault');
  assert.equal(resolveTrigger(deathCtx())?.id, 'd1', 'scope reset re-arms the trigger');
});

test('resolveTrigger: unless.seen suppresses a trigger', () => {
  TRIGGERS.length = 0;
  loadSeen(fakeStorage());
  registerTrigger({ id: 'u1', when: { event: 'death' }, unless: { seen: 'u1:done' }, card: { title: 'U' } });
  assert.ok(resolveTrigger(deathCtx()));
  markSeen('u1:done');
  assert.equal(resolveTrigger(deathCtx()), null, 'unless.seen suppresses');
});

test('resolveTrigger: non-always without a trackable key behaves like always', () => {
  TRIGGERS.length = 0;
  loadSeen(fakeStorage());
  registerTrigger({ when: { event: 'death' }, repeat: 'once', card: { title: 'K' } }); // no id
  assert.ok(resolveTrigger(deathCtx()));
  assert.ok(resolveTrigger(deathCtx()), 'cannot gate what cannot be remembered');
});

test('resolveTrigger: first match wins; non-matching triggers are skipped', () => {
  TRIGGERS.length = 0;
  loadSeen(fakeStorage());
  registerTrigger({ id: 'no', when: { event: 'pickup' }, card: { title: 'N' } });
  registerTrigger({ id: 'yes', when: { event: 'death', cause: 'wall' }, card: { title: 'Y' } });
  assert.equal(resolveTrigger(deathCtx())?.id, 'yes');
  assert.equal(resolveTrigger({ events: [{ type: 'phase', phase: 'gameover' }] }), null);
});