/**
 * Entity definition: EXIT SHARD.
 * @module defs/shard
 */
import { PICKUP_TUNING } from '../../sim/constants.js';

export const def = {
  id: 'shard',
  name: 'EXIT SHARD',
  category: 'progression',
  order: 30,
  art: 'shard',
  blurb: 'A bright beacon deep in the maze. Collect it to open the way out.',
  stats: () => `+${PICKUP_TUNING.shard.score} pts`,
};
