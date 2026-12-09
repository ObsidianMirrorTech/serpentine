/**
 * Attract-mode autopilot: BFS distance-field player used by the title
 * screen demo and by tools/diag.js. Pure simulation-side logic.
 * @module sim/autopilot
 */

import { DIRS, OPPOSITE, intentFor, keyX, keyY, keyZ } from './constants.js';
import { idxOf } from './arena.js';
import { flood, isFree } from './bfs.js';

/**
 * Choose the next heading-relative intent for the attract-mode snake.
 * Strategy: flood from the head, target the nearest reachable pickup,
 * step toward it while preferring the neighbour with the largest
 * flood area (safety). Falls back to max-area moves when nothing is
 * reachable. Never emits a reversal.
 * @param {import('./world.js').WorldState} state
 * @returns {'left'|'right'|'up'|'down'|null}
 */
export function autopilotIntent(state) {
  if (state.dead) return null;
  const headKey = state.body[0];
  const headIdx = idxOf(state.arena, keyX(headKey), keyY(headKey), keyZ(headKey));
  const tailIdx = tailIndexOf(state);

  // Nearest reachable pickup: flood from the head (its own cell seeds the
  // flood even though it is occupied; free cells get valid distances).
  // Then flood from the winning pickup so candidate neighbours are scored by
  // true step-toward-target distance — a flood-from-head dist map would give
  // every neighbour distance 1 and degenerate to area-only wandering.
  // (Scoring against a flood-from-pickup map directly would never see the
  // head: its cell is occupied and stays dist -1.)
  const headFlood = flood(state, headIdx);
  let targetIdx = -1;
  let best = Infinity;
  for (const [pIdx] of state.pickups) {
    const d = headFlood.dist[pIdx];
    if (d >= 0 && d < best) {
      best = d;
      targetIdx = pIdx;
    }
  }
  const targetDist = targetIdx >= 0 ? flood(state, targetIdx).dist : null;

  const candidates = [];
  for (let abs = 0; abs < 6; abs++) {
    if (abs === OPPOSITE[state.dir]) continue; // reversal-proof
    const n = neighbourIdx(state, headIdx, abs);
    if (n < 0) continue;
    if (!isFree(state, n) && n !== tailIdx) continue;
    let score;
    if (targetDist && targetDist[n] >= 0) {
      score = 100000 - targetDist[n] * 100; // primary: closer to target
    } else {
      score = -1000000; // off the path to the target
    }
    // Safety: flood area from the candidate (crystals block).
    const area = flood(state, n).area;
    score += area;
    candidates.push({ abs, score, area });
  }

  if (candidates.length === 0) {
    // Cornered: allow any non-reversal move (will likely die; attract mode
    // simply restarts).
    for (let abs = 0; abs < 6; abs++) {
      if (abs === OPPOSITE[state.dir]) continue;
      candidates.push({ abs, score: 0, area: 0 });
    }
    if (candidates.length === 0) return null;
  }

  candidates.sort((a, b) => (b.score - a.score) || (b.area - a.area) || (a.abs - b.abs));
  const intent = intentFor(state.dir, candidates[0].abs);
  return intent === '' ? null : intent;
}

function tailIndexOf(state) {
  const k = state.body[state.body.length - 1];
  return idxOf(state.arena, keyX(k), keyY(k), keyZ(k));
}

function neighbourIdx(state, idx, abs) {
  const a = state.arena;
  const wrapped = state.mode === 'wrapped';
  const x = idx % a.x;
  const y = Math.floor(idx / a.x) % a.y;
  const z = Math.floor(idx / (a.x * a.y));
  const d = DIRS[abs];
  let nx = x + d.dx, ny = y + d.dy, nz = z + d.dz;
  if (wrapped) {
    nx = ((nx % a.x) + a.x) % a.x;
    ny = ((ny % a.y) + a.y) % a.y;
    nz = ((nz % a.z) + a.z) % a.z;
    return idxOf(a, nx, ny, nz);
  }
  if (nx < 0 || nx >= a.x || ny < 0 || ny >= a.y || nz < 0 || nz >= a.z) return -1;
  return idxOf(a, nx, ny, nz);
}