/**
 * KEY art data — this entity's ITEM_ART entry.
 * @module defs/key/art
 */
import { ngon } from '../_primitives.js';

/** Old-school key silhouette: bow + shaft + two teeth (multi-polygon). */
const KEY_POLYS = [
  ngon(0, 0.55, 0.4),                                  // bow
  [[-0.09, -0.95], [0.09, -0.95], [0.09, 0.3], [-0.09, 0.3]], // shaft
  [[0.09, -0.88], [0.45, -0.88], [0.45, -0.64], [0.09, -0.64]], // tooth 1
  [[0.09, -0.52], [0.36, -0.52], [0.36, -0.3], [0.09, -0.3]],  // tooth 2
];

export const itemArt = {
  color: [1.0, 0.75, 0.2],
  glow: 0.9,
  shape: { type: 'extrude', polys: KEY_POLYS, depth: 0.28 },
};
