/**
 * Fixed-timestep accumulator loop with bounded catch-up and interpolation
 * alpha. Time is injected (no internal wall-clock reads) so tests can drive
 * it deterministically.
 * @module loop
 */

/**
 * @typedef {Object} LoopOptions
 * @property {() => void} onTick advanced one simulation tick
 * @property {(alpha:number) => void} onRender called once per frame with
 *   interpolation alpha in [0,1)
 * @property {() => number} [now] ms clock (defaults to performance.now)
 * @property {number} [tickMs=170] simulation step duration
 * @property {number} [maxCatchUp=5] max sim ticks per frame
 * @property {number} [maxFrameMs=250] clamp on frame delta (tab switch)
 */

/**
 * @param {LoopOptions} options
 */
export function createLoop(options) {
  const now = options.now ?? (() => Date.now());
  const maxCatchUp = options.maxCatchUp ?? 5;
  const maxFrameMs = options.maxFrameMs ?? 250;
  let tickMs = options.tickMs ?? 170;
  let acc = 0;
  let last = now();
  let started = false;

  return {
    /** Current interpolation alpha in [0,1). */
    get alpha() {
      return Math.min(1, acc / tickMs);
    },
    get accumulated() {
      return acc;
    },
    /** Update the tick rate (e.g. SLOW / difficulty changes). */
    setTickMs(ms) {
      tickMs = ms;
    },
    getTickMs() {
      return tickMs;
    },
    /** Reset timing anchors (on run start / resume). */
    reset() {
      last = now();
      acc = 0;
      started = true;
    },
    /**
     * Advance the loop to time `t` (ms). Returns the number of sim ticks
     * executed this frame.
     * @param {number} [t]
     * @returns {number}
     */
    advance(t = now()) {
      if (!started) this.reset();
      let dt = t - last;
      last = t;
      if (dt < 0) dt = 0;
      if (dt > maxFrameMs) dt = maxFrameMs; // bounded catch-up
      acc += dt;
      let ticks = 0;
      while (acc >= tickMs && ticks < maxCatchUp) {
        acc -= tickMs;
        options.onTick();
        ticks++;
      }
      if (ticks === maxCatchUp && acc >= tickMs) acc = tickMs - 1; // drop backlog
      options.onRender(this.alpha);
      return ticks;
    },
  };
}