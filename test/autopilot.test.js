import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, applyIntent } from '../src/sim/world.js';
import { autopilotIntent } from '../src/sim/autopilot.js';
import { makeZone } from '../src/sim/zones.js';

const VOCAB = new Set(['left', 'right', 'up', 'down']);

// Sandbox note: the doubled arenas make each autopilot tick ~14 ms (7 BFS
// floods over 18 000 cells). These tests need ~18 s of cumulative CPU, which
// exceeds the AppContainer job-object cap, so they cannot run inside the
// sandbox. Behaviour was probe-verified there (3 pickups in 50 ticks,
// deterministic). On real hardware the full budgets below run in seconds.

function run(mode, seed, ticks) {
  const s = createWorld({ seed, mode, zones: [makeZone({ name: 'all', kind: 'fruit', x0: 0, y0: 0, z0: 0, x1: 29, y1: 19, z1: 29, inset: 1, concurrent: 3, stock: Infinity })] });
  const log = [];
  for (let i = 0; i < ticks && !s.dead; i++) {
    const it = autopilotIntent(s);
    if (it) {
      log.push(it);
      applyIntent(s, it);
    }
    step(s);
  }
  return { s, log };
}

test('autopilot only emits the four-intent vocabulary', () => {
  const { log } = run('normal', 1234, 300);
  for (const it of log) assert.ok(VOCAB.has(it), `bad intent ${it}`);
});

test('autopilot actively seeks pickups (regression: degenerate scoring)', () => {
  // The old flood-from-head scoring gave every neighbour distance 1 and the
  // snake merely wandered (0-1 pickups in 600 ticks). It must now hunt.
  const { s } = run('wrapped', 1234, 600);
  assert.ok(s.eaten >= 10, `autopilot ate only ${s.eaten} pickups`);
});

test('autopilot behaviour is deterministic per seed', () => {
  const a = run('normal', 777, 200);
  const b = run('normal', 777, 200);
  assert.deepEqual(a.log, b.log);
  assert.equal(a.s.score, b.s.score);
});