import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, applyIntent, applyHeading, hashState } from '../src/sim/world.js';
import { runReplay } from '../src/sim/replay.js';
import { autopilotIntent } from '../src/sim/autopilot.js';
import { MODES, TURN, INTENT_INDEX } from '../src/sim/constants.js';

// Tick budget. Default 500 (full coverage); REPLAY_TICKS lets constrained
// sandboxes (cumulative-CPU job caps) run the same assertions with fewer ticks.
const TICKS = Number(process.env.REPLAY_TICKS ?? 500);

function drive(mode, seed) {
  const s = createWorld({ seed, mode });
  const log = [];
  const hashes = [hashState(s)];
  for (let i = 0; i < TICKS && !s.dead; i++) {
    const it = autopilotIntent(s);
    if (it) {
      log.push({ t: s.tick, intent: it });
      applyIntent(s, it);
    }
    step(s);
    hashes.push(hashState(s));
  }
  return { s, log, hashes };
}

for (const mode of MODES) {
  test(`replay is byte-identical in ${mode} mode`, () => {
    const { s, log, hashes } = drive(mode, 1234);
    const r = runReplay(1234, { mode }, log, s.tick);
    assert.deepEqual(r.hashes, hashes);
    assert.equal(hashState(r.state), hashState(s));
  });
}

test('replaying twice yields identical results', () => {
  const { log } = drive('wrapped', 99);
  // Bound just past the log: in wrapped mode the snake never dies, so an
  // unbounded replay would run to the 200k default and blow the sandbox CPU cap.
  const bound = (log.length ? log[log.length - 1].t : 0) + 5;
  const a = runReplay(99, { mode: 'wrapped' }, log, bound);
  const b = runReplay(99, { mode: 'wrapped' }, log, bound);
  assert.deepEqual(a.hashes, b.hashes);
});

test('dual-format replay: canonical {t,dir} matches legacy {t,intent}', () => {
  const opts = { seed: 7, mode: 'wrapped' };
  const seq = ['left', 'right', 'left', 'right'];
  // Live world driven with legacy relative names...
  const a = createWorld(opts);
  const logLegacy = [];
  // ...and a twin driven with the same sequence in canonical absolute form.
  const b = createWorld(opts);
  const logCanon = [];
  let pendingDir = b.dir; // buffer is empty between queues (5-tick spacing)
  for (let i = 0; i < 30; i++) {
    if (i % 5 === 0) {
      const it = seq[(i / 5) % seq.length];
      logLegacy.push({ t: a.tick, intent: it });
      applyIntent(a, it);
      const abs = TURN[pendingDir][INTENT_INDEX[it]];
      logCanon.push({ t: b.tick, dir: abs });
      applyHeading(b, abs);
      pendingDir = abs;
    }
    step(a);
    step(b);
  }
  assert.deepEqual(hashState(a), hashState(b), 'live worlds diverged');
  const ra = runReplay(7, opts, logLegacy, 30);
  const rb = runReplay(7, opts, logCanon, 30);
  assert.deepEqual(ra.hashes, rb.hashes, 'replay hashes diverged by format');
  assert.equal(hashState(ra.state), hashState(a));
});