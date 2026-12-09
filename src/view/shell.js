/**
 * Shell proximity grid — the arena's invisible out-of-bounds boundary, hinted
 * by a full-density wire grid that fades in as the snake approaches. The shell
 * itself is a pure collision mechanism (never rendered as solid geometry); this
 * grid is its only visible cue. View-only: zero sim/replay impact.
 *
 * Locked design rules:
 *  - Full density: one line per cell boundary on each of the 6 shell faces.
 *  - Always on, but NEVER full opacity (SHELL_MAX_ALPHA caps below 1).
 *  - Fades in within SHELL_PROX cells of a face; the closer the head, the
 *    brighter the face — a death warning that intensifies near the edge.
 *  - Visible from ANY angle: no camera-angle culling. Any face within
 *    proximity range shows, whichever way the camera looks.
 *  - Wrapped mode has no boundary (torus) — the scene skips this entirely.
 *
 * Level-design note: keep the furthest wall cells at least SHELL_PROX inside
 * the arena bounds, or this grid will glow during normal play near those walls.
 *
 * @module view/shell
 */

/** Cells: the grid appears once the head is within this distance of a face. */
export const SHELL_PROX = 3;

/** Alpha cap — the grid never reaches full opacity. */
export const SHELL_MAX_ALPHA = 0.7;

/** Exponential easing time constant (seconds) — anti-flicker. */
export const SHELL_TAU = 0.12;

/** Line colour (matches the removed edge-lattice hue). */
export const SHELL_RGB = [0.35, 0.9, 1.0];

/**
 * Signed distance from the head to each of the 6 shell faces, measured INTO
 * the arena (negative = past the boundary). Face order: x-, x+, y-, y+, z-, z+.
 * @param {{x:number,y:number,z:number}} head interpolated head position
 * @param {{x:number,y:number,z:number}} arena
 * @returns {number[]}
 */
export function shellFaceDistances(head, arena) {
  return [
    head.x,            // x = 0
    arena.x - head.x,  // x = W
    head.y,            // y = 0
    arena.y - head.y,  // y = H
    head.z,            // z = 0
    arena.z - head.z,  // z = D
  ];
}

/**
 * Per-face target alpha: 0 beyond the proximity radius, rising linearly to
 * SHELL_MAX_ALPHA at the boundary (and holding there past it — the snake is
 * dying, so the warning must not fade).
 * @param {number[]} dists from shellFaceDistances
 * @returns {number[]}
 */
export function shellFaceTargets(dists) {
  return dists.map((d) => {
    if (d >= SHELL_PROX) return 0;
    if (d <= 0) return SHELL_MAX_ALPHA;
    return SHELL_MAX_ALPHA * (1 - d / SHELL_PROX);
  });
}

/**
 * Ease per-face alphas toward their targets, in place. Returns amps.
 * @param {number[]} amps mutable per-face alphas
 * @param {number[]} targets
 * @param {number} dt seconds
 * @returns {number[]} amps
 */
export function easeShellAlphas(amps, targets, dt) {
  const ease = 1 - Math.exp(-Math.max(0, dt) / SHELL_TAU);
  for (let i = 0; i < amps.length; i++) {
    amps[i] += (targets[i] - amps[i]) * ease;
    if (Math.abs(amps[i] - targets[i]) < 0.004) amps[i] = targets[i];
  }
  return amps;
}

/**
 * Build the full-density wire grid on all 6 shell faces into a flat mesh
 * builder, recording per-face line-vertex ranges for eased per-face draws.
 * Static per arena — build once, draw each face with its own uColor alpha.
 * @param {import('../gl/glutil.js').MeshBuilder} mb
 * @param {{x:number,y:number,z:number}} arena
 * @param {{start:number,end:number}[]} recs filled per face (x-,x+,y-,y+,z-,z+)
 */
export function buildShellGrid(mb, arena, recs) {
  const W = arena.x, H = arena.y, D = arena.z;
  const [r, g, b] = SHELL_RGB;
  recs.length = 0;
  // x faces (span y,z): lines along z at each y, lines along y at each z.
  for (const x of [0, W]) {
    const start = mb.count;
    for (let y = 0; y <= H; y++) mb.line(x, y, 0, x, y, D, r, g, b);
    for (let z = 0; z <= D; z++) mb.line(x, 0, z, x, H, z, r, g, b);
    recs.push({ start, end: mb.count });
  }
  // y faces (span x,z): lines along z at each x, lines along x at each z.
  for (const y of [0, H]) {
    const start = mb.count;
    for (let x = 0; x <= W; x++) mb.line(x, y, 0, x, y, D, r, g, b);
    for (let z = 0; z <= D; z++) mb.line(0, y, z, W, y, z, r, g, b);
    recs.push({ start, end: mb.count });
  }
  // z faces (span x,y): lines along y at each x, lines along x at each y.
  for (const z of [0, D]) {
    const start = mb.count;
    for (let x = 0; x <= W; x++) mb.line(x, 0, z, x, H, z, r, g, b);
    for (let y = 0; y <= H; y++) mb.line(0, y, z, W, y, z, r, g, b);
    recs.push({ start, end: mb.count });
  }
}