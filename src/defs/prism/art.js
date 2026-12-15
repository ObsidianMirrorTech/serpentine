/**
 * PRISM art data — this entity's ITEM_ART entry.
 * @module defs/prism/art
 */

/** Equilateral-ish triangle silhouette (unit space, y-up). */
const TRIANGLE = [[0, 1], [-0.87, -0.55], [0.87, -0.55]];

export const itemArt = {
  color: [1.0, 0.5, 0.9],
  glow: 0.9,
  shape: { type: 'extrude', polys: [TRIANGLE], depth: 0.5 },
};
