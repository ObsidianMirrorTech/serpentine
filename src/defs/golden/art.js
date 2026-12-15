/**
 * GOLDEN FRUIT art data — this entity's ITEM_ART entry.
 * @module defs/golden/art
 */
import { DIAMOND } from '../_primitives.js';

export const itemArt = {
  color: [1.0, 0.85, 0.25],
  glow: 1.0,
  shape: { type: 'extrude', polys: [DIAMOND], depth: 0.55 },
};
