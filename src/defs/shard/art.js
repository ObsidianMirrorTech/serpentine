/**
 * EXIT SHARD art data — this entity's ITEM_ART entry.
 * @module defs/shard/art
 */

/** Tall thin diamond silhouette (Exit Shard beacon). */
const SHARD = [[0, 1.25], [0.34, 0], [0, -1.25], [-0.34, 0]];

export const itemArt = {
  color: [0.62, 0.95, 1.0],
  glow: 1.0,
  shape: { type: 'extrude', polys: [SHARD], depth: 0.4, spin: 2.2 },
};
