/**
 * FRUIT art data — this entity's ITEM_ART entry.
 * @module defs/fruit/art
 */
import { DIAMOND } from '../_primitives.js';

export const itemArt = {
  color: [1.0, 0.3, 0.35],
  glow: 0.9,
  shape: { type: 'extrude', polys: [DIAMOND], depth: 0.55 },
};
