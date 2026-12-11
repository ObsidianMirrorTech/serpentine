/**
 * Music engine data-integrity tests. The engine is Web Audio (browser-only),
 * so these verify the pure track/mood tables and the engine's inert behavior
 * when no AudioContext exists (Node / pre-gesture).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS, MOODS, MusicEngine } from '../src/audio/music.js';

test('12 tracks with unique ids 1..12', () => {
  assert.equal(TRACKS.length, 12);
  const ids = TRACKS.map((t) => t.id);
  assert.deepEqual(ids, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test('every track mood exists and each mood has exactly 2 tracks', () => {
  const counts = {};
  for (const t of TRACKS) {
    assert.ok(MOODS[t.mood], `track ${t.id}: unknown mood '${t.mood}'`);
    counts[t.mood] = (counts[t.mood] ?? 0) + 1;
  }
  assert.equal(Object.keys(MOODS).length, 6);
  for (const [mood, n] of Object.entries(counts)) {
    assert.equal(n, 2, `mood '${mood}' should have exactly 2 tracks`);
  }
});

test('track data is well-formed', () => {
  for (const t of TRACKS) {
    assert.ok(t.bpm >= 50 && t.bpm <= 160, `track ${t.id}: bpm out of range`);
    assert.ok(Number.isInteger(t.bars) && t.bars > 0, `track ${t.id}: bars`);
    assert.ok(t.root > 20 && t.root < 500, `track ${t.id}: root freq`);
    assert.ok(Array.isArray(t.prog) && t.prog.length > 0, `track ${t.id}: prog`);
    for (const p of t.prog) {
      assert.ok(Number.isInteger(p), `track ${t.id}: prog semitones must be integers`);
    }
  }
});

test('every track has a unique, non-empty full name', () => {
  const names = new Set();
  for (const t of TRACKS) {
    assert.equal(typeof t.name, 'string', `track ${t.id}: name must be a string`);
    assert.ok(t.name.trim().length > 0, `track ${t.id}: name must not be empty`);
    names.add(t.name);
  }
  assert.equal(names.size, 12, 'track names must be unique');
});

test('mood parameter sets are well-formed', () => {
  for (const [name, m] of Object.entries(MOODS)) {
    assert.ok(Array.isArray(m.chord) && m.chord.length >= 3, `mood ${name}: chord`);
    assert.ok(m.padGain > 0 && m.padGain < 0.5, `mood ${name}: padGain`);
    assert.ok(['none', 'soft', 'four', 'hat8'].includes(m.perc), `mood ${name}: perc`);
    assert.ok(['drone', 'sub', 'beat', 'half', 'eighth', 'octave'].includes(m.bass), `mood ${name}: bass`);
    assert.ok(['pluck', 'arp8', 'arp16', 'shimmer', 'sparse'].includes(m.lead), `mood ${name}: lead`);
  }
});

test('MusicEngine is inert without an AudioContext (Node / pre-gesture)', () => {
  const inertSynth = { ctx: null, ensure: () => null, master: null };
  const m = new MusicEngine(inertSynth);
  m.setTrack(3); // must not throw; stores the id for the first gesture
  assert.equal(m.trackId, 3);
  m.resume(); // no ctx → no-op
  m.duck(true); // no bus → records intent only
  assert.equal(m.ducked, true);
  m.setTrack(0);
  assert.equal(m.trackId, 0);
  assert.equal(m.timer, null);
});

test('setTrack rejects out-of-range ids', () => {
  const m = new MusicEngine({ ctx: null, ensure: () => null, master: null });
  m.setTrack(13);
  assert.equal(m.trackId, 0);
  m.setTrack(-1);
  assert.equal(m.trackId, 0);
  m.setTrack(1.5);
  assert.equal(m.trackId, 0);
});