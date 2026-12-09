/**
 * Headless diagnostics: drives the pure sim + autopilot + replay pipeline
 * without a browser and reports determinism, survival and perf metrics.
 * Usage: node tools/diag.js [ticks]
 * @module tools/diag
 */
import { createWorld, step, applyIntent, hashState, currentTickMs, levelOf } from '../src/sim/world.js';
import { autopilotIntent } from '../src/sim/autopilot.js';
import { runReplay } from '../src/sim/replay.js';
import { TUNING } from '../src/sim/constants.js';

const TICKS = Number(process.argv[2] ?? 2000);

function runAutopilot(seed, mode, ticks) {
  const state = createWorld({ seed, mode });
  const inputLog = [];
  let deaths = 0;
  for (let i = 0; i < ticks && !state.dead; i++) {
    const intent = autopilotIntent(state);
    if (intent) {
      applyIntent(state, intent);
      inputLog.push({ t: state.tick, intent });
    }
    step(state);
  }
  return { state, inputLog, deaths: state.dead ? 1 : 0 };
}

console.log(`diag: ${TICKS} ticks per mode`);
for (const mode of ['normal', 'wrapped', 'sandbox']) {
  const t0 = process.hrtime.bigint();
  const { state, inputLog } = runAutopilot(1234, mode, TICKS);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;

  // Determinism: replay the same log into a fresh world for exactly the
  // same number of ticks (runReplay runs while tick < maxTicks).
  const replay = runReplay(1234, { mode }, inputLog, state.tick);
  const liveHash = hashState(state);
  const replayHash = hashState(replay.state);
  const identical = replayHash === liveHash;

  console.log(
    `  ${mode.padEnd(8)} ticks=${String(state.tick).padStart(5)}` +
    ` score=${String(state.score).padStart(5)}` +
    ` len=${String(state.body.length).padStart(3)}` +
    ` level=${levelOf(state)}` +
    ` dead=${state.dead ? state.deathCause : 'no'}` +
    ` ${ms.toFixed(1)}ms` +
    ` replay=${identical ? 'IDENTICAL' : `MISMATCH ${liveHash} vs ${replayHash}`}`
  );
  if (!identical) process.exitCode = 1;
}

// Tick-rate sanity.
const s = createWorld({ seed: 1 });
console.log(`  tickMs base=${currentTickMs(s)} min=${TUNING.MIN_TICK_MS}`);
console.log(process.exitCode ? 'diag: FAIL' : 'diag: OK');