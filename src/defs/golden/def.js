/**
 * Entity definition: GOLDEN FRUIT.
 * @module defs/golden
 */
import { PICKUP_TUNING } from '../../sim/constants.js';

export const def = {
  id: 'golden',
  name: 'GOLDEN FRUIT',
  category: 'pickups',
  order: 20,
  art: 'golden',
  blurb: 'Rare and bright. Extends your combo window.',
  stats: () => `+${PICKUP_TUNING.golden.score} pts · +${PICKUP_TUNING.golden.grow} seg`,
};
