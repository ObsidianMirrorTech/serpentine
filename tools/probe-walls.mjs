// probe-walls: wall-lethality resolution + optional-rules assertions.
// Run: node tools/probe-walls.mjs
import { createWorld, applyHeading, step } from '../src/sim/world.js';
import { makeArena, idxOf } from '../src/sim/arena.js';

let failures = 0;
const fail = (msg) => { failures++; console.error('FAIL:', msg); };
const ok = (cond, msg) => { if (!cond) fail(msg); };

const A = makeArena(10, 6, 10);

// --- 1. Default: unlabeled walls are lethal (fail-safe). -------------------
{
  const cells = Int32Array.from([idxOf(A, 5, 3, 5)]);
  const w = createWorld({ seed: 1, arena: A, walls: [{ cells }] });
  ok(w.lethalWalls.has(cells[0]), 'unlabeled wall defaults to lethal');
  ok(w.walls.has(cells[0]), 'wall is solid');
}

// --- 2. Per-group flag: lethal:false → non-lethal. --------------------------
{
  const cells = Int32Array.from([idxOf(A, 5, 3, 5)]);
  const w = createWorld({ seed: 1, arena: A, walls: [{ cells, lethal: false }] });
  ok(w.walls.has(cells[0]), 'lethal:false wall is still solid');
  ok(!w.lethalWalls.has(cells[0]), 'lethal:false wall is non-lethal');
}

// --- 3. Per-block zones override the group flag. ----------------------------
{
  // Group is non-lethal, but a zone inside it re-enables lethality.
  const cells = Int32Array.from([idxOf(A, 4, 3, 5), idxOf(A, 5, 3, 5), idxOf(A, 6, 3, 5)]);
  const w = createWorld({
    seed: 1, arena: A,
    walls: [{
      cells, lethal: false,
      zones: [{ box: { x0: 5, y0: 3, z0: 5, x1: 5, y1: 3, z1: 5 }, lethal: true }],
    }],
  });
  ok(!w.lethalWalls.has(cells[0]), 'zone miss → group flag (non-lethal)');
  ok(w.lethalWalls.has(cells[1]), 'zone hit → zone flag overrides group');
  ok(!w.lethalWalls.has(cells[2]), 'zone miss → group flag (non-lethal)');
}

// --- 4. Per-level hazard policy applies to unlabeled groups only. -----------
{
  const unlabeled = Int32Array.from([idxOf(A, 4, 3, 5)]);
  const labeledKill = Int32Array.from([idxOf(A, 6, 3, 5)]);
  const w = createWorld({
    seed: 1, arena: A, hazardPolicy: { walls: 'stop' },
    walls: [{ cells: unlabeled }, { cells: labeledKill, lethal: true }],
  });
  ok(!w.lethalWalls.has(unlabeled[0]), "policy 'stop' disarms unlabeled wall");
  ok(w.lethalWalls.has(labeledKill[0]), "explicit lethal:true beats policy 'stop'");
}

// --- 5. Bad zone boxes fail loudly at world creation. -----------------------
{
  const cells = Int32Array.from([idxOf(A, 5, 3, 5)]);
  let threw = false;
  try {
    createWorld({
      seed: 1, arena: A,
      walls: [{ cells, zones: [{ box: { x0: 9, y0: 0, z0: 0, x1: 20, y1: 5, z1: 9 } }] }],
    });
  } catch { threw = true; }
  ok(threw, 'out-of-bounds zone box throws');
  threw = false;
  try {
    createWorld({
      seed: 1, arena: A,
      walls: [{ cells, zones: [{ box: { x0: 5, y0: 3, z0: 5, x1: 4, y1: 3, z1: 5 } }] }],
    });
  } catch { threw = true; }
  ok(threw, 'non-axis-aligned zone box throws');
}

// --- 6. Non-lethal wall: stop + pin, no death (normal mode). ----------------
{
  // Head spawns at hx0 = centre + length - 1 = 8 heading +x; wall at x=9 is
  // the very next cell (NOT the spawn cell — that was the earlier bug).
  const wx = ((A.x / 2) | 0) + 4; // = 9, one cell ahead of the head
  const cells = Int32Array.from([idxOf(A, wx, (A.y / 2) | 0, (A.z / 2) | 0)]);
  const w = createWorld({ seed: 7, arena: A, walls: [{ cells, lethal: false }], length: 4 });
  // Step until the snake meets the wall (it moves +x every tick).
  let bumped = false;
  for (let i = 0; i < 12 && !w.dead; i++) {
    const events = step(w);
    if (events.some((e) => e.type === 'bump')) bumped = true;
  }
  ok(bumped, 'non-lethal wall emits bump');
  ok(!w.dead, 'non-lethal wall does not kill');
  ok(w.pinned, 'non-lethal wall pins the snake');
}

// --- 7. Lethal wall (default) still kills in normal mode. -------------------
{
  const wx = ((A.x / 2) | 0) + 4; // one cell ahead of the head, not the boundary
  const cells = Int32Array.from([idxOf(A, wx, (A.y / 2) | 0, (A.z / 2) | 0)]);
  const w = createWorld({ seed: 7, arena: A, walls: [{ cells }], length: 4 });
  for (let i = 0; i < 12 && !w.dead; i++) step(w);
  ok(w.dead && w.deathCause === 'wall', 'default wall kills in normal mode');
}

// --- 8. Starvation rule off: clock runs, no shedding. -----------------------
{
  // Sandbox mode: nothing is lethal (boundary bumps, crystals shatter, self
  // passes through), so the snake survives 620 ticks and shedding is gated
  // purely by the starvation rule.
  const w = createWorld({ seed: 3, arena: A, length: 5, mode: 'sandbox', rules: { starvation: false } });
  const startLen = w.body.length;
  for (let i = 0; i < 620; i++) step(w); // well past STARVE_LIMIT (500)
  ok(!w.dead, 'starvation-off never kills');
  ok(w.body.length >= startLen, 'starvation-off never sheds (length preserved)');
  ok(w.starveTicks > 500, 'hunger clock still runs with starvation off');
}

// --- 9. Starvation rule on (opt-in): shedding happens. -----------------------
{
  // Starvation defaults to OFF since the rules rework; opt in explicitly.
  const w = createWorld({ seed: 3, arena: A, length: 5, mode: 'sandbox', rules: { starvation: true } });
  const startLen = w.body.length;
  for (let i = 0; i < 620; i++) step(w);
  ok(w.body.length < startLen, 'starvation-on sheds the tail past the limit');
}

// --- 10. Self-collision rule: behavioral square-loop test. ------------------
{
  // Bigger arena so the spawn fits: head at (12,3,7) heading +x, body x=12..7.
  // Trace a square back into a NON-tail body cell at (12,3,7):
  //   +x → (13,3,7); +z → (13,3,8); -x → (12,3,8); -z → (12,3,7) = body.
  // DIRS: 0=+x, 1=-x, 2=+z, 3=-z.
  const A2 = makeArena(14, 6, 14);
  const runSquare = (rules) => {
    const w = createWorld({ seed: 5, arena: A2, length: 6, rules });
    step(w);                    // move +x to (13,3,7)
    applyHeading(w, 2); step(w); // turn +z, move to (13,3,8)
    applyHeading(w, 1); step(w); // turn -x, move to (12,3,8)
    applyHeading(w, 3); step(w); // turn -z, move to (12,3,7) → body cell
    return w;
  };
  const off = runSquare({ selfCollision: false });
  ok(!off.dead, 'selfCollision off: body pass-through, no death');
  const on = runSquare({ selfCollision: true });
  ok(on.dead && on.deathCause === 'self', 'selfCollision on: body kills (default)');
}

// --- 11. Rules resolve to defaults when unspecified. -------------------------
{
  const w = createWorld({ seed: 11, arena: A });
  ok(w.rules.starvation === false, 'starvation defaults to off');
  ok(w.rules.selfCollision === true, 'selfCollision defaults to on');
  const a = createWorld({ seed: 11, arena: A, rules: { starvation: false, selfCollision: false } });
  const b = createWorld({ seed: 11, arena: A, rules: { starvation: false, selfCollision: false } });
  ok(a.rules.starvation === b.rules.starvation && a.rules.selfCollision === b.rules.selfCollision,
    'identical options → identical rules (replay-safe)');
}

console.log(JSON.stringify({ failures, ok: failures === 0 }));
process.exit(failures === 0 ? 0 : 1);
