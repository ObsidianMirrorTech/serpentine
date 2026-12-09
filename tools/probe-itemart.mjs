// Focused verification of the shared item-art spec (single source of truth).
// 1. Every pickup kind the sim can spawn (PICKUP_TUNING) + key/shard/item/
//    crystal has an art entry with a valid color + shape.
// 2. buildItemMesh emits finite, non-degenerate geometry for every kind.
// 3. drawItemIcon runs clean against a mock 2D context for every kind.
// 4. Unknown kinds are safe (mesh: no output; icon: no-op) — the arena's
//    fruit-fallback + warning is the only consumer-side behavior.
import { ITEM_ART, ARCH_COLORS, buildItemMesh, drawItemIcon } from '../src/view/item-art.js';
import { PICKUP_TUNING } from '../src/sim/constants.js';
import { MeshBuilder } from '../src/gl/glutil.js';

const failures = [];
const fail = (msg) => failures.push(msg);

// 1. Coverage: every sim-spawnable kind must have art.
const required = [...Object.keys(PICKUP_TUNING), 'key', 'shard', 'item', 'crystal'];
for (const kind of required) {
  const art = ITEM_ART[kind];
  if (!art) { fail(`missing art for kind "${kind}"`); continue; }
  if (!Array.isArray(art.color) || art.color.length !== 3
      || !art.color.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) {
    fail(`bad color for "${kind}"`);
  }
  if (!art.shape || !art.shape.type) fail(`bad shape for "${kind}"`);
}

// ARCH_COLORS sanity (shared with encyclopedia + renderer).
for (const [name, col] of Object.entries(ARCH_COLORS)) {
  if (!Array.isArray(col) || col.length !== 3 || !col.every((v) => v >= 0 && v <= 1)) {
    fail(`bad ARCH_COLORS.${name}`);
  }
}

// 2. Geometry: each kind emits triangles with finite vertex data.
const mb = new MeshBuilder();
for (const kind of required) {
  mb.begin();
  buildItemMesh(mb, kind, 5, 5, 5, 0.44, 1.234);
  if (mb.count === 0) { fail(`no geometry for "${kind}"`); continue; }
  let finite = true;
  for (let i = 0; i < mb.count * 10; i++) {
    if (!Number.isFinite(mb.data[i])) { finite = false; break; }
  }
  if (!finite) fail(`non-finite vertex data for "${kind}"`);
}

// Unknown kind: emits nothing, does not throw.
mb.begin();
try {
  buildItemMesh(mb, 'not-a-real-kind', 0, 0, 0, 0.4, 0);
  if (mb.count !== 0) fail('unknown kind emitted geometry');
} catch (err) {
  fail(`unknown kind threw: ${err}`);
}

// 3. Icons: every kind draws clean at two time samples.
const mockCtx = new Proxy({}, {
  get(_t, prop) {
    if (prop === 'canvas') return { width: 120, height: 120 };
    return () => {};
  },
  set() { return true; },
});
for (const kind of required) {
  try {
    drawItemIcon(mockCtx, 120, 120, 0.5, kind);
    drawItemIcon(mockCtx, 120, 120, 7.25, kind);
  } catch (err) {
    fail(`drawItemIcon threw for "${kind}": ${err}`);
  }
}
// Unknown kind icon: no-op, no throw.
try { drawItemIcon(mockCtx, 120, 120, 1, 'not-a-real-kind'); } catch (err) {
  fail(`drawItemIcon threw for unknown kind: ${err}`);
}

const allOK = failures.length === 0;
console.log(JSON.stringify({
  kinds: Object.keys(ITEM_ART),
  requiredCovered: required.every((k) => ITEM_ART[k]),
  failures,
  allOK,
}));
process.exit(allOK ? 0 : 1);