/**
 * Replay support: record (tick, intent) logs and replay them to produce
 * byte-identical worlds from (seed, options, inputLog).
 * @module sim/replay
 */

import { createWorld, step, applyIntent, applyHeading, setSnakeDiv, useItem, hashState } from './world.js';

/**
 * Create a recorder that appends `{t, dir}`, `{t, intent}`, `{t, div}` or
 * `{t, item}` entries.
 * @param {{t:number, dir?:number, intent?:string, div?:number, item?:string}[]} [log]
 */
export function createRecorder(log = []) {
  return {
    log,
    /** Record an ABSOLUTE heading queued while the world is at tick `t`
     * (canonical format — the sim's interchange vocabulary). */
    recordDir(t, dir) {
      log.push({ t, dir });
      return log;
    },
    /** Record a legacy relative intent name (compat; parsed at replay). */
    record(t, intent) {
      log.push({ t, intent });
      return log;
    },
    /** Record a snake motion divisor change engaged at tick `t`. */
    recordRate(t, div) {
      log.push({ t, div });
      return log;
    },
    /** Record a consumable use (e.g. shield arm) at tick `t`. */
    recordItem(t, item) {
      log.push({ t, item });
      return log;
    },
  };
}

/**
 * Replay an input log against a fresh world.
 * Accepts both entry vocabularies: canonical `{t, dir}` (absolute heading)
 * and legacy `{t, intent}` (relative name, parsed via the kernel at the door).
 * @param {number} seed
 * @param {import('./world.js').WorldOptions} options
 * @param {{t:number, dir?:number, intent?:string, div?:number, item?:string}[]} inputLog entries sorted by t
 * @param {number} [maxTicks=200000]
 * @returns {{state: import('./world.js').WorldState, hashes: number[]}}
 */
export function runReplay(seed, options, inputLog, maxTicks = 200000) {
  const state = createWorld({ ...options, seed });
  const hashes = [hashState(state)];
  let i = 0;
  const sorted = inputLog.slice().sort((a, b) => a.t - b.t);
  while (!state.dead && state.tick < maxTicks) {
    while (i < sorted.length && sorted[i].t <= state.tick) {
      const e = sorted[i];
      if (e.dir !== undefined) applyHeading(state, e.dir);
      else if (e.intent !== undefined) applyIntent(state, e.intent);
      else if (e.div !== undefined) setSnakeDiv(state, e.div);
      else if (e.item !== undefined) useItem(state, e.item);
      i++;
    }
    step(state);
    hashes.push(hashState(state));
  }
  return { state, hashes };
}