/**
 * Arena visuals: interior architecture (walls/doors), pickup gems and
 * crystals, the floor marker under the head, the optional floor grid, and the
 * recent-path "trail" ribbon. The shell itself is INVISIBLE — its only cue is
 * the proximity wire-grid in view/shell.js. Wrapped mode keeps its seam
 * lattice. All seam-aware.
 * @module view/arena
 */

import { idxX, idxY, idxZ } from '../sim/arena.js';
import { ITEM_ART, ARCH_COLORS, buildItemMesh } from './item-art.js';
import { GHOST_SOLID_EPS } from './ghost.js';

/** Pickup kinds already warned about (unknown → fruit fallback), once each. */
const warnedKinds = new Set();

/** Arena world-space center (cell units) for a given arena descriptor. */
export function arenaCenter(arena) {
  return [arena.x / 2, arena.y / 2, arena.z / 2];
}

/**
 * Emit arena boundary geometry.
 *
 * The shell is an INVISIBLE collision mechanism — it is never rendered as solid
 * panels or a bright edge lattice (removed). The only shell cue is the proximity
 * wire-grid in view/shell.js, drawn by the scene. Wrapped mode keeps its seam
 * lattice (the torus has no boundary, but the wrap seams need a visual hint).
 * @param {import('../gl/glutil.js').MeshBuilder} mb lit mesh builder
 * @param {import('../gl/glutil.js').MeshBuilder} mbFlat flat mesh builder
 * @param {{x:number,y:number,z:number}} arena arena descriptor
 * @param {'normal'|'wrapped'|'sandbox'} mode
 * @param {number} nowMs for subtle animation
 */
export function buildArena(mb, mbFlat, arena, mode, nowMs) {
  const W = arena.x, H = arena.y, D = arena.z;
  if (mode !== 'wrapped') return; // normal/sandbox: shell is invisible (see above)
  // Ghost lattice: dim lines at every boundary plane intersection.
  const pulse = 0.5 + 0.5 * Math.sin(nowMs / 900);
  const a = 0.10 + 0.05 * pulse;
  // x-planes
  for (const x of [0, W]) {
    for (let y = 0; y <= H; y++) mbFlat.line(x, y, 0, x, y, D, 0.3, 0.7, 1.0, a);
    for (let z = 0; z <= D; z++) mbFlat.line(x, 0, z, x, H, z, 0.3, 0.7, 1.0, a);
  }
  for (const y of [0, H]) {
    for (let x = 0; x <= W; x++) mbFlat.line(x, y, 0, x, y, D, 0.3, 0.7, 1.0, a);
    for (let z = 0; z <= D; z++) mbFlat.line(0, y, z, W, y, z, 0.3, 0.7, 1.0, a);
  }
  for (const z of [0, D]) {
    for (let x = 0; x <= W; x++) mbFlat.line(x, 0, z, x, H, z, 0.3, 0.7, 1.0, a);
    for (let y = 0; y <= H; y++) mbFlat.line(0, y, z, W, y, z, 0.3, 0.7, 1.0, a);
  }
}

/**
 * Faint per-cell floor grid so every cell is countable (spatial reference).
 * NOT part of the shell — kept as a readability aid. Toggle-able in Settings
 * (scene.floorGrid). Normal/sandbox modes only (wrapped has no floor grid).
 * @param {import('../gl/glutil.js').MeshBuilder} mbFlat
 * @param {{x:number,y:number,z:number}} arena
 */
export function buildFloorGrid(mbFlat, arena) {
  const W = arena.x, D = arena.z;
  for (let x = 1; x < W; x++) mbFlat.line(x, 0.005, 0, x, 0.005, D, 0.2, 0.55, 0.65, 0.09);
  for (let z = 1; z < D; z++) mbFlat.line(0, 0.005, z, W, 0.005, z, 0.2, 0.55, 0.65, 0.09);
}

function quad(mb, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, r, g, b, glow) {
  mb.tri(ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, r, g, b, glow);
  mb.tri(ax, ay, az, cx, cy, cz, dx, dy, dz, nx, ny, nz, r, g, b, glow);
}

/**
 * Drop-line + floor marker under the head for spatial readability.
 * @param {import('../gl/glutil.js').MeshBuilder} mbFlat
 * @param {number} hx head x (continuous, may exceed bounds in wrapped view)
 * @param {number} hy head y
 * @param {number} hz head z
 */
export function buildDropLine(mbFlat, hx, _hy, hz) {
  // Vertical drop-line removed (it read as a pole attached to the head).
  // Only a faint floor cross remains as the height reference.
  const s = 0.3;
  mbFlat.line(hx - s, 0.01, hz, hx + s, 0.01, hz, 0.4, 1.0, 0.7, 0.35);
  mbFlat.line(hx, 0.01, hz - s, hx, 0.01, hz + s, 0.4, 1.0, 0.7, 0.35);
}

/**
 * Emit pickup gems (octahedra) and crystals (spiked boxes).
 * @param {import('../gl/glutil.js').MeshBuilder} mb
 * @param {Map<number,{kind:string,idx:number}>} pickups
 * @param {Set<number>} crystals flat idx set
 * @param {{x:number,y:number,z:number}} arena arena descriptor
 * @param {number} nowMs
 */
export function buildProps(mb, pickups, crystals, arena, nowMs) {
  const spin = nowMs / 1000;
  const bob = Math.sin(nowMs / 400) * 0.12;
  for (const [idx, p] of pickups) {
    const x = idxX(arena, idx) + 0.5;
    const y = idxY(arena, idx) + 0.5;
    const z = idxZ(arena, idx) + 0.5;
    // Single source of truth: item-art.js. Unknown kinds warn loudly and
    // fall back to fruit so gameplay objects are never invisible.
    let kind = p.kind;
    if (!ITEM_ART[kind]) {
      if (!warnedKinds.has(kind)) {
        warnedKinds.add(kind);
        console.warn(`item-art: unknown pickup kind "${kind}" — rendering fruit fallback`);
      }
      kind = 'fruit';
    }
    buildItemMesh(mb, kind, x, y + bob * 0.3, z, 0.44 + bob * 0.08, spin);
  }
  for (const idx of crystals) {
    const x = idxX(arena, idx) + 0.5;
    const y = idxY(arena, idx) + 0.5;
    const z = idxZ(arena, idx) + 0.5;
    buildItemMesh(mb, 'crystal', x, y, z, 0.36, spin * 0.7);
  }
}

/**
 * Emit interior architecture: solid walls → mbWalls, closed doors → mbDoors.
 * Walls are OPAQUE by default (the "real walls" moment); cells dissolving
 * between the camera and the head are skipped here and drawn by the scene's
 * ghost pass instead (see view/ghost.js). Doors stay translucent.
 * @param {import('../gl/glutil.js').MeshBuilder} mbWalls
 * @param {import('../gl/glutil.js').MeshBuilder} mbDoors
 * @param {{x:number,y:number,z:number}} arena arena descriptor
 * @param {Array<{id:string, cells:Int32Array}>} [doors]
 * @param {Object<string,boolean>} [openDoors]
 * @param {Set<number>} [walls] flat idx set of always-solid interior wall cells
 * @param {Map<number,{g:number,ghosted:boolean}>|null} [ghostMap] per-cell ghost state
 */
export function buildArchitecture(mbWalls, mbDoors, arena, doors, openDoors, walls, ghostMap = null) {
  // Closed doors render as amber blocks; open doors render nothing.
  if (doors) {
    for (const d of doors) {
      if (openDoors && openDoors[d.id]) continue;
      for (let i = 0; i < d.cells.length; i++) {
        const idx = d.cells[i];
        const x = idxX(arena, idx) + 0.5;
        const y = idxY(arena, idx) + 0.5;
        const z = idxZ(arena, idx) + 0.5;
        doorBlock(mbDoors, x, y, z, 0.5);
      }
    }
  }
  // Interior walls render as opaque slate blocks — unless ghosting.
  if (walls) {
    for (const idx of walls) {
      if (ghostMap) {
        const e = ghostMap.get(idx);
        if (e && e.g >= GHOST_SOLID_EPS) continue; // ghost pass draws it
      }
      const x = idxX(arena, idx) + 0.5;
      const y = idxY(arena, idx) + 0.5;
      const z = idxZ(arena, idx) + 0.5;
      wallBlock(mbWalls, x, y, z, 0.5);
    }
  }
}

/** Solid amber door block centred at (cx,cy,cz) with the given half-extent. */
function doorBlock(mb, cx, cy, cz, h) {
  const [r, g, b] = ARCH_COLORS.door;
  solidBlock(mb, cx, cy, cz, h, r, g, b, 0.35);
}

/** Solid slate interior-wall block (distinct from amber doors). */
function wallBlock(mb, cx, cy, cz, h) {
  const [r, g, b] = ARCH_COLORS.wall;
  solidBlock(mb, cx, cy, cz, h, r, g, b, 0.12);
}

/**
 * Translucent block for a ghosting wall cell — drawn by the scene's ghost
 * pass with a per-cell eased alpha. Never fully invisible: the cell keeps a
 * faint presence so door holes and wall ends stay readable.
 */
export function ghostBlock(mb, cx, cy, cz, h) {
  const [r, g, b] = ARCH_COLORS.wall;
  solidBlock(mb, cx, cy, cz, h, r, g, b, 0.12);
}

/** 12 cube edges for a ghosting wall cell (wireframe ghost mode). */
export function ghostEdges(mb, cx, cy, cz, h) {
  const [r, g, b] = ARCH_COLORS.wall;
  const er = Math.min(1, r * 2.1), eg = Math.min(1, g * 2.1), eb = Math.min(1, b * 2.1);
  const gl = 0.35;
  const x0 = cx - h, x1 = cx + h, y0 = cy - h, y1 = cy + h, z0 = cz - h, z1 = cz + h;
  // Bottom square
  mb.line(x0, y0, z0, x1, y0, z0, er, eg, eb, gl);
  mb.line(x1, y0, z0, x1, y0, z1, er, eg, eb, gl);
  mb.line(x1, y0, z1, x0, y0, z1, er, eg, eb, gl);
  mb.line(x0, y0, z1, x0, y0, z0, er, eg, eb, gl);
  // Top square
  mb.line(x0, y1, z0, x1, y1, z0, er, eg, eb, gl);
  mb.line(x1, y1, z0, x1, y1, z1, er, eg, eb, gl);
  mb.line(x1, y1, z1, x0, y1, z1, er, eg, eb, gl);
  mb.line(x0, y1, z1, x0, y1, z0, er, eg, eb, gl);
  // Verticals
  mb.line(x0, y0, z0, x0, y1, z0, er, eg, eb, gl);
  mb.line(x1, y0, z0, x1, y1, z0, er, eg, eb, gl);
  mb.line(x1, y0, z1, x1, y1, z1, er, eg, eb, gl);
  mb.line(x0, y0, z1, x0, y1, z1, er, eg, eb, gl);
}

/** Axis-aligned solid block with the given colour + glow. */
function solidBlock(mb, cx, cy, cz, h, r, g, b, glow) {
  const x0 = cx - h, x1 = cx + h, y0 = cy - h, y1 = cy + h, z0 = cz - h, z1 = cz + h;
  quad(mb, x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1, 1, 0, 0, r, g, b, glow);
  quad(mb, x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, r, g, b, glow);
  quad(mb, x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0, 0, 1, 0, r, g, b, glow);
  quad(mb, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, r * 0.6, g * 0.6, b * 0.6, glow);
  quad(mb, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, r, g, b, glow);
  quad(mb, x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y0, z0, 0, 0, -1, r, g, b, glow);
}


/**
 * Recent-path trail: emissive ribbon through the last N unwrapped head
 * positions (drawn as glowing line strip).
 * @param {import('../gl/glutil.js').MeshBuilder} mbFlat
 * @param {{x:number,y:number,z:number}[]} pathPoints head-first, unwrapped
 * @param {number} count
 */
export function buildTrail(mbFlat, pathPoints, count) {
  const n = Math.min(count, pathPoints.length);
  for (let i = 0; i < n - 1; i++) {
    const fade = 1 - i / n;
    const a = pathPoints[i], b = pathPoints[i + 1];
    mbFlat.line(a.x, a.y, a.z, b.x, b.y, b.z, 0.3, 1.0, 0.6, 0.25 + fade * 0.5);
  }
}