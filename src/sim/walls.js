/**
 * Wall panels: walls are 2D SHEETS of cells, not anonymous cube bags.
 *
 * A panel is a group of wall cells sharing one fixed coordinate on a declared
 * grid `axis` — its face is perpendicular to that axis. Level 2's divider is
 * an x-axis panel (face normal along travel when driving at it); a floor slab
 * is a y-axis panel; a wall flanking a corridor left/right is a side-axis
 * panel (the view layer NEVER ghosts those — see view/ghost.js).
 *
 * Panels are built ONCE at world creation from frozen descriptor data, so
 * they are replay-safe by construction (same argument as `lethalWalls`).
 * `cellPanel` is the join key: every wall cell maps to its panel id, so the
 * hazard sets and the ghost system share one lookup.
 *
 * Legacy descriptors without an `axis` still work: the thinnest axis of the
 * cell set is detected automatically, and a set spanning several coordinates
 * on that axis splits into one panel per coordinate (thin slabs).
 *
 * Pure: no DOM/WebGL imports. @module sim/walls
 */

import { idxX, idxY, idxZ } from './arena.js';

/** The three per-cell wall outcomes, weakest to strongest. */
export const HAZARDS = Object.freeze(['safe', 'stop', 'kill']);

const AXIS_GET = { x: idxX, y: idxY, z: idxZ };

/**
 * @typedef {Object} WallPanel
 * @property {'x'|'y'|'z'} axis panel plane axis (face normal along it)
 * @property {number} coord fixed coordinate on `axis` shared by all cells
 * @property {number[]} cells flat idx set of the panel's cells
 * @property {number} group index of the source wall group in the descriptor
 */

/**
 * Validate a hazard value. Fail-fast: unknown values throw at world creation
 * instead of silently mis-resolving wall behavior.
 * @param {unknown} h
 * @param {string} what description for the error message
 * @returns {'safe'|'stop'|'kill'}
 */
export function validateHazard(h, what) {
  if (!HAZARDS.includes(h)) {
    throw new RangeError(`wall ${what}: hazard must be one of ${HAZARDS.join('/')}, got ${JSON.stringify(h)}`);
  }
  return h;
}

/**
 * Detect the thinnest axis of a cell set: the axis with the fewest distinct
 * coordinates (ties broken x < y < z). A 1-cell-thick panel resolves to its
 * own axis; a blob splits across coordinates on the detected axis.
 * @param {{x:number,y:number,z:number}} arena
 * @param {Iterable<number>} cells flat idx set
 * @returns {'x'|'y'|'z'}
 */
export function detectAxis(arena, cells) {
  const seen = { x: new Set(), y: new Set(), z: new Set() };
  for (const c of cells) {
    seen.x.add(idxX(arena, c));
    seen.y.add(idxY(arena, c));
    seen.z.add(idxZ(arena, c));
  }
  if (seen.x.size <= seen.y.size && seen.x.size <= seen.z.size) return 'x';
  if (seen.y.size <= seen.z.size) return 'y';
  return 'z';
}

/**
 * Build the panel structure for a set of wall groups.
 *
 * @param {Array<{cells:Int32Array|number[], axis?:'x'|'y'|'z'}>} wallGroups
 *        level-descriptor wall groups. `axis` is optional; when declared,
 *        EVERY cell must share one coordinate on that axis (fail-fast).
 * @param {{x:number,y:number,z:number,count:number}} arena
 * @returns {{panels:Array<{axis:'x'|'y'|'z', coord:number, cells:number[], group:number}>,
 *            cellPanel:Int32Array}}
 *          `panels[i].group` is the index of the source group in `wallGroups`;
 *          `cellPanel[idx]` is the panel id owning that cell (-1 = not a wall;
 *          on duplicate cells across groups the FIRST assignment wins).
 * @throws {RangeError} out-of-bounds cell, unknown axis, or a declared axis
 *         whose cells span more than one coordinate.
 */
export function buildPanels(wallGroups, arena) {
  const cellPanel = new Int32Array(arena.count).fill(-1);
  const panels = [];
  for (let gi = 0; gi < wallGroups.length; gi++) {
    const group = wallGroups[gi];
    const cells = group.cells;
    if (!cells || cells.length === 0) continue;
    // Bounds validation (same contract as the old world.js inline check).
    for (const c of cells) {
      if (!Number.isInteger(c) || c < 0 || c >= arena.count) {
        throw new RangeError(`wall cell ${c} out of arena bounds`);
      }
    }
    if (group.axis !== undefined) {
      const get = AXIS_GET[group.axis];
      if (!get) throw new RangeError(`wall group ${gi}: axis must be 'x', 'y' or 'z', got ${JSON.stringify(group.axis)}`);
      const coord = get(arena, cells[0]);
      for (const c of cells) {
        if (get(arena, c) !== coord) {
          throw new RangeError(`wall group ${gi}: declared axis '${group.axis}' but cells span more than one coordinate`);
        }
      }
      addPanel(panels, cellPanel, group.axis, coord, cells, gi);
    } else {
      // Legacy/auto: thinnest axis, one panel per coordinate on it.
      const axis = detectAxis(arena, cells);
      const get = AXIS_GET[axis];
      const byCoord = new Map();
      for (const c of cells) {
        const k = get(arena, c);
        if (!byCoord.has(k)) byCoord.set(k, []);
        byCoord.get(k).push(c);
      }
      for (const [coord, list] of byCoord) addPanel(panels, cellPanel, axis, coord, list, gi);
    }
  }
  return { panels, cellPanel };
}

function addPanel(panels, cellPanel, axis, coord, cells, group) {
  const id = panels.length;
  panels.push({ axis, coord, cells: Array.from(cells), group });
  for (const c of cells) {
    if (cellPanel[c] === -1) cellPanel[c] = id; // first assignment wins
  }
}