/**
 * Entity definition: KEY.
 * @module defs/key
 */
import { PICKUP_TUNING } from '../../sim/constants.js';

export const def = {
  id: 'key',
  name: 'KEY',
  category: 'progression',
  order: 10,
  art: 'key',
  blurb: 'An amber key. Grab it and its matching door opens.',
  stats: () => `+${PICKUP_TUNING.key.score} pts`,
};
