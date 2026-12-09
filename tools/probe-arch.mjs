// Focused verification of buildArchitecture (translucent interior geometry).
// Confirms wall/door blocks emit the expected triangle counts and that open
// doors are skipped — independent of the rAF-driven render loop.
import { buildArchitecture } from '../src/view/arena.js';
import { makeArena, idxOf } from '../src/sim/arena.js';

const mockMB = () => ({
  tris: 0, lines: 0, count: 0, data: new Float32Array(0),
  tri() { this.tris++; }, line() { this.lines++; },
});

const arena = makeArena(30, 20, 30);
const walls = new Set([idxOf(arena, 10, 5, 5), idxOf(arena, 11, 5, 5)]);
const doors = [{ id: 'd1', cells: new Int32Array([idxOf(arena, 15, 5, 5)]) }];

// Closed: 2 wall blocks + 1 door block. Each block = 6 quads = 12 tris.
const mbW = mockMB(), mbD = mockMB();
buildArchitecture(mbW, mbD, arena, doors, {}, walls);
const closedOK = mbW.tris === 24 && mbD.tris === 12;

// Open door 'd1' is skipped: walls still emit, doors emit nothing.
const mbW2 = mockMB(), mbD2 = mockMB();
buildArchitecture(mbW2, mbD2, arena, doors, { d1: true }, walls);
const openOK = mbW2.tris === 24 && mbD2.tris === 0;

// No architecture at all: nothing emitted.
const mbW3 = mockMB(), mbD3 = mockMB();
buildArchitecture(mbW3, mbD3, arena, [], {}, new Set());
const emptyOK = mbW3.tris === 0 && mbD3.tris === 0;

// Ghosted cells are skipped (the scene's ghost pass draws them instead):
// wall (10,5,5) fully ghosted → only (11,5,5) emits; doors unaffected.
const mbW4 = mockMB(), mbD4 = mockMB();
const ghostMap = new Map([[idxOf(arena, 10, 5, 5), { g: 1, ghosted: true }]]);
buildArchitecture(mbW4, mbD4, arena, doors, {}, walls, ghostMap);
const ghostOK = mbW4.tris === 12 && mbD4.tris === 12;

// Partially ghosted cell (g below the solid eps) still emits as solid.
const mbW5 = mockMB(), mbD5 = mockMB();
const ghostMap2 = new Map([[idxOf(arena, 10, 5, 5), { g: 0.01, ghosted: false }]]);
buildArchitecture(mbW5, mbD5, arena, doors, {}, walls, ghostMap2);
const partialOK = mbW5.tris === 24 && mbD5.tris === 12;

console.log(JSON.stringify({
  closed: { wallTris: mbW.tris, doorTris: mbD.tris, ok: closedOK },
  open: { wallTris: mbW2.tris, doorTris: mbD2.tris, ok: openOK },
  empty: { wallTris: mbW3.tris, doorTris: mbD3.tris, ok: emptyOK },
  ghost: { wallTris: mbW4.tris, doorTris: mbD4.tris, ok: ghostOK },
  partial: { wallTris: mbW5.tris, doorTris: mbD5.tris, ok: partialOK },
  allOK: closedOK && openOK && emptyOK && ghostOK && partialOK,
}));
process.exit(closedOK && openOK && emptyOK && ghostOK && partialOK ? 0 : 1);