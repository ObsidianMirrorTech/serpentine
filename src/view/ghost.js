/**
 * Occlusion ghosting: decides which wall cells dissolve so they never hide the
 * snake. Pure math — no DOM/WebGL — so it is unit-testable.
 *
 * Rule (locked 2026-12-09, supersedes the 2026-12-08 camera-axis plane): a
 * cell ghosts iff it is BOTH behind the head along the direction of travel AND
 * above it along the carried frame's up axis — the "behind-and-above" wedge.
 * That wedge is exactly where the follow camera (which sits behind-and-above,
 * eye = head − fwd·dist + up·height) can be occluded by geometry, so ghosting
 * it un-hides the snake without ever touching a wall it is about to hit.
 *
 * Panel rule (locked 2026-12-09): when wall panels are available (sim builds
 * them at world creation), ghosting operates on WHOLE PANELS, not ragged
 * per-cube cutouts. A panel may ghost only if its plane is perpendicular to
 * the travel axis or the up axis — SIDE-AXIS panels (flanking walls whose
 * normal points left/right) NEVER ghost, ever. An eligible panel dissolves as
 * a sheet once ANY of its cells enters the wedge, and holds until NONE of its
 * cells remains past the exit deadband (panel-level hysteresis). Contact
 * protection still applies per cell. Cells without a panel fall back to the
 * per-cell wedge rule.
 *
 * Why travel-relative (not the camera axis): the camera lags the head and the
 * camera→head axis is a diagonal, which produced a delayed, angled ghost cut.
 * Anchoring to the head + the carried TravelFrame's fwd/up axes is grid-aligned
 * and lag-free, and treats vertical motion identically to horizontal — "behind"
 * is always −fwd, "above" is always +up, whatever the heading.
 *
 * Contact cells (the head cell + its 26 neighbours) never ghost — the wall you
 * are bumping stays solid and readable. Hysteresis (separate enter/exit
 * thresholds) + exponential easing prevent flicker as the head crosses a cell
 * boundary; τ is small because nothing here chases a lagging camera.
 *
 * View-only concern: zero sim/replay impact.
 *
 * @module view/ghost
 */

import { idxX, idxY, idxZ } from '../sim/arena.js';

/** How far BEHIND the head (cells, along −fwd) a cell must be to start ghosting. */
export const GHOST_BEHIND = 0.5;
/** How far ABOVE the head (cells, along +up) a cell must be to start ghosting. */
export const GHOST_ABOVE = 0.5;
/** Deadband (cells) a cell must drop below to STOP ghosting. */
export const GHOST_EXIT = 0.1;
/** Easing time constant (seconds) for the 0→1 ghost amount. */
export const GHOST_TAU = 0.08;
/** Below this ghost amount a cell renders as fully solid. */
export const GHOST_SOLID_EPS = 0.02;

/** Dominant grid axis of a unit-ish direction vector ('x' | 'y' | 'z'). */
function axisOf(v) {
  const ax = Math.abs(v[0]), ay = Math.abs(v[1]), az = Math.abs(v[2]);
  if (ax >= ay && ax >= az) return 'x';
  if (ay >= az) return 'y';
  return 'z';
}

/** Shortest signed delta on a torus of the given span. */
function wrapDelta(a, b, span) {
  let d = a - b;
  const half = span / 2;
  if (d > half) d -= span;
  else if (d < -half) d += span;
  return d;
}

/**
 * Update ghost amounts for every wall cell. Mutates and returns `ghostMap`.
 * Entries are `{ g: number (0..1), ghosted: boolean }`.
 *
 * @param {Set<number>} walls flat idx set of wall cells
 * @param {Map<number,{g:number,ghosted:boolean}>} ghostMap persistent per-cell state
 * @param {{x:number,y:number,z:number}} head head position (may be unwrapped in wrap mode)
 * @param {{fwd:number[],up:number[]}} frame carried TravelFrame (fwd = heading, up = carried up)
 * @param {number} dt frame delta (seconds)
 * @param {{x:number,y:number,z:number}} arena arena descriptor (wrap + idx decode)
 * @param {{panels:Array<{axis:string,cells:number[]}>, cellPanel:Int32Array,
 *          state:Map<number,boolean>}} [panelInfo] panel structure from the sim
 *        plus persistent per-panel hysteresis state (owned by the caller).
 *        When absent, the per-cell wedge rule applies instead.
 * @returns {Map<number,{g:number,ghosted:boolean}>} ghostMap
 */
export function updateGhosts(walls, ghostMap, head, frame, dt, arena, panelInfo = null) {
  const fwd = frame.fwd;
  const up = frame.up;
  // Degenerate frame guard: a zero-length axis would poison every projection.
  if (Math.hypot(fwd[0], fwd[1], fwd[2]) < 1e-6 ||
      Math.hypot(up[0], up[1], up[2]) < 1e-6) {
    return ghostMap; // hold previous state
  }

  const W = arena.x, H = arena.y, D = arena.z;
  // Wrapped head cell for contact protection.
  const hcx = Math.floor(((head.x % W) + W) % W);
  const hcy = Math.floor(((head.y % H) + H) % H);
  const hcz = Math.floor(((head.z % D) + D) % D);

  const ease = 1 - Math.exp(-Math.max(0, dt) / GHOST_TAU);

  const usePanels = !!(panelInfo && panelInfo.panels && panelInfo.cellPanel && panelInfo.state);
  const travelAxis = usePanels ? axisOf(fwd) : null;
  const upAxis = usePanels ? axisOf(up) : null;

  // Pass 1: torus-aware wedge evaluation per cell (computed once).
  const scratch = new Map();
  for (const idx of walls) {
    const ccx = idxX(arena, idx), ccy = idxY(arena, idx), ccz = idxZ(arena, idx);
    // Torus-aware position of the cell centre relative to the (possibly
    // unwrapped) head — correct across seams in wrap mode.
    const rx = wrapDelta(ccx + 0.5, head.x, W);
    const ry = wrapDelta(ccy + 0.5, head.y, H);
    const rz = wrapDelta(ccz + 0.5, head.z, D);
    // Travel-relative projections: behind = −fwd side, above = +up side.
    const behind = -(rx * fwd[0] + ry * fwd[1] + rz * fwd[2]);
    const above = rx * up[0] + ry * up[1] + rz * up[2];
    // Contact protection: the head cell + its 26 neighbours never ghost.
    const ax = Math.min(Math.abs(ccx - hcx), W - Math.abs(ccx - hcx));
    const ay = Math.min(Math.abs(ccy - hcy), H - Math.abs(ccy - hcy));
    const az = Math.min(Math.abs(ccz - hcz), D - Math.abs(ccz - hcz));
    scratch.set(idx, { behind, above, contact: ax <= 1 && ay <= 1 && az <= 1 });
  }

  // Pass 2 (panels only): whole-panel wedge membership + panel-level
  // hysteresis. Side-axis panels are skipped entirely — they never ghost.
  if (usePanels) {
    const panelState = panelInfo.state;
    const n = panelInfo.panels.length;
    const anyIn = new Array(n).fill(false);
    const anyOut = new Array(n).fill(false);
    for (const idx of walls) {
      const pid = panelInfo.cellPanel[idx];
      if (pid < 0 || pid >= n) continue;
      const panel = panelInfo.panels[pid];
      if (panel.axis !== travelAxis && panel.axis !== upAxis) continue; // side-axis: locked solid
      const s = scratch.get(idx);
      if (s.behind > GHOST_BEHIND && s.above > GHOST_ABOVE) anyIn[pid] = true;
      if (s.behind > GHOST_EXIT && s.above > GHOST_EXIT) anyOut[pid] = true;
    }
    for (let pid = 0; pid < n; pid++) {
      const prev = panelState.get(pid) ?? false;
      panelState.set(pid, prev ? anyOut[pid] : anyIn[pid]);
    }
    for (const pid of panelState.keys()) {
      if (pid >= n) panelState.delete(pid);
    }
  }

  // Pass 3: apply eased ghost amounts per cell.
  for (const idx of walls) {
    const s = scratch.get(idx);
    let e = ghostMap.get(idx);
    if (!e) { e = { g: 0, ghosted: false }; ghostMap.set(idx, e); }
    if (s.contact) {
      e.ghosted = false; // forced solid while touching the head
    } else if (usePanels && panelInfo.cellPanel[idx] >= 0) {
      e.ghosted = panelInfo.state.get(panelInfo.cellPanel[idx]) ?? false;
    } else if (!e.ghosted && s.behind > GHOST_BEHIND && s.above > GHOST_ABOVE) {
      e.ghosted = true;
    } else if (e.ghosted && (s.behind < GHOST_EXIT || s.above < GHOST_EXIT)) {
      e.ghosted = false;
    }
    const target = e.ghosted ? 1 : 0;
    e.g += (target - e.g) * ease;
    if (Math.abs(e.g - target) < 0.004) e.g = target;
  }

  // Prune cells that are no longer walls.
  for (const idx of ghostMap.keys()) {
    if (!walls.has(idx)) ghostMap.delete(idx);
  }
  return ghostMap;
}