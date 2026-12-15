/**
 * Entity definition: FRUIT.
 * @module defs/fruit
 */
import { PICKUP_TUNING } from '../../sim/constants.js';

export const def = {
  id: 'fruit',
  name: 'FRUIT',
  category: 'pickups',
  order: 10,
  art: 'fruit',
  blurb: 'The staple. Refills the hunger clock and grows you.',
  stats: () => `+${PICKUP_TUNING.fruit.score} pts · +${PICKUP_TUNING.fruit.grow} seg`,
};
