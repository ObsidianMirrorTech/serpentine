/**
 * Shared geometry helpers for entity art data.
 *
 * Underscore-prefixed = shared helper module, NOT an entity (the registry
 * generator skips it). Entity folders may import math/shape helpers from
 * here; they must NEVER import another entity's data — full isolation means
 * every piece of entity data lives in that entity's own folder.
 *
 * @module defs/_primitives
 */

/** Regular n-gon (used for the key's bow). */
export function ngon(cx, cy, r, n = 8) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.PI / 8;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

/** Diamond gem silhouette (shared by fruit / golden fruit). */
export const DIAMOND = [[0, 1], [0.72, 0], [0, -1], [-0.72, 0]];
