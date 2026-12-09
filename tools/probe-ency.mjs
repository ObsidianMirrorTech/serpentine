// Focused verification of encyclopedia data integrity (no DOM needed:
// top-level module data only). Checks: categories non-empty, every entry
// has id/name/blurb/draw, ids unique, draw functions callable against a
// recording 2D-context mock.
import { ENCY_CATEGORIES } from '../src/ui/encyclopedia.js';

const ids = new Set();
let entries = 0;
let drawOK = true;

const mockCtx = new Proxy({}, {
  get(_t, prop) {
    if (prop === 'canvas') return { width: 120, height: 120 };
    return () => {};
  },
  set() { return true; },
});

for (const cat of ENCY_CATEGORIES) {
  if (!cat.id || !cat.label || !Array.isArray(cat.entries) || cat.entries.length === 0) {
    drawOK = false;
    console.error('bad category:', cat);
    continue;
  }
  for (const e of cat.entries) {
    entries++;
    if (!e.id || !e.name || !e.blurb || typeof e.draw !== 'function') {
      drawOK = false;
      console.error('bad entry:', e);
      continue;
    }
    if (ids.has(e.id)) { drawOK = false; console.error('duplicate id:', e.id); }
    ids.add(e.id);
    try {
      e.draw(mockCtx, 120, 120, 1.234);
      e.draw(mockCtx, 120, 120, 9.876);
    } catch (err) {
      drawOK = false;
      console.error('draw threw for', e.id, err);
    }
  }
}

const catsOK = ENCY_CATEGORIES.length >= 4;
const allOK = catsOK && drawOK && entries >= 13;
console.log(JSON.stringify({ categories: ENCY_CATEGORIES.length, entries, uniqueIds: ids.size, catsOK, drawOK, allOK }));
process.exit(allOK ? 0 : 1);