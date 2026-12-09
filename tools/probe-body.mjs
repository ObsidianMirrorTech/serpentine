/**
 * Headless probe for the snake body centerline + frames (twist regression).
 *
 * Builds L-shaped and vertical-turn body paths, sweeps the head-interpolation
 * alpha, and measures the swept geometry for the classic failure modes:
 *   - collapsed segments (degenerate head point => zero-length spline segment)
 *   - tangent reversals (the centerline folding back on itself near the head)
 *   - frame twist blow-ups (normal rotating wildly between samples)
 *   - self-approach (non-adjacent samples colliding => visible knot/spiral)
 *
 * Each probe prints JSON; `allOK: true` when every invariant holds.
 * Run: node tools/probe-body.mjs
 */
import { buildCenterline, rotationMinimizingFrames } from '../src/view/snake-body.js';
import { cellKey } from '../src/sim/constants.js';

const ARENA = { x: 30, y: 20, z: 30 };

// Body paths (head-first cell keys), cell centers added inside buildCenterline.
// L1: snake travelled +x then turned to +z at its current head cell.
const L_PATH = [
  cellKey(10, 5, 10), cellKey(9, 5, 10), cellKey(8, 5, 10),
  cellKey(8, 5, 9), cellKey(8, 5, 8), cellKey(8, 5, 7),
];
// L2: vertical turn — travelled +y then turned to +x.
const V_PATH = [
  cellKey(10, 8, 10), cellKey(10, 7, 10), cellKey(10, 7, 9),
  cellKey(10, 6, 9), cellKey(10, 6, 8),
];

function sample(keys, alpha) {
  const pts = [];
  buildCenterline(ARENA, keys, false, alpha, (x, y, z) => pts.push({ x, y, z }));
  return pts;
}

function analyze(name, keys) {
  const problems = [];
  let minSeg = Infinity, minTangentDot = Infinity, maxTwistDeg = 0, minApproach = Infinity;
  for (let a = 0; a < 0.999; a += 0.05) {
    const pts = sample(keys, a);
    if (pts.length < 4) { problems.push(`alpha=${a.toFixed(2)}: too few samples`); continue; }
    // Segment lengths + tangent reversals + frame twist.
    const { tangents, normals } = rotationMinimizingFrames(pts);
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z);
      if (d < minSeg) minSeg = d;
      if (d < 1e-4) problems.push(`alpha=${a.toFixed(2)}: collapsed segment at ${i} (len ${d.toExponential(2)})`);
    }
    for (let i = 1; i < tangents.length; i++) {
      const dot = tangents[i][0] * tangents[i - 1][0] + tangents[i][1] * tangents[i - 1][1] + tangents[i][2] * tangents[i - 1][2];
      if (dot < minTangentDot) minTangentDot = dot;
    }
    for (let i = 1; i < normals.length; i++) {
      const dot = Math.max(-1, Math.min(1,
        normals[i][0] * normals[i - 1][0] + normals[i][1] * normals[i - 1][1] + normals[i][2] * normals[i - 1][2]));
      const deg = Math.acos(dot) * 180 / Math.PI;
      if (deg > maxTwistDeg) maxTwistDeg = deg;
    }
    // Self-approach: non-adjacent samples (index gap > 6 ≈ 2 cells) must not
    // collide — a fold/knot brings them together.
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 7; j < pts.length; j++) {
        const d = Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y, pts[j].z - pts[i].z);
        if (d < minApproach) minApproach = d;
      }
    }
  }
  if (minTangentDot < 0) problems.push(`tangent reversal (min dot ${minTangentDot.toFixed(3)})`);
  if (maxTwistDeg > 60) problems.push(`frame twist blow-up (max ${maxTwistDeg.toFixed(1)}°)`);
  if (minApproach < 0.45) problems.push(`self-approach knot (min ${minApproach.toFixed(3)} < tube diameter 0.84/2)`);
  return {
    probe: name,
    minSegLen: Number(minSeg.toFixed(4)),
    minTangentDot: Number(minTangentDot.toFixed(3)),
    maxFrameTwistDeg: Number(maxTwistDeg.toFixed(1)),
    minSelfApproach: Number(minApproach.toFixed(3)),
    allOK: problems.length === 0,
    problems,
  };
}

const results = [analyze('L-path horizontal turn', L_PATH), analyze('L-path vertical turn', V_PATH)];
for (const r of results) console.log(JSON.stringify(r));
console.log(JSON.stringify({ allOK: results.every((r) => r.allOK) }));