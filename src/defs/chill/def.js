/**
 * Entity definition: CHILL BERRY.
 * @module defs/chill
 */
import { PICKUP_TUNING, TUNING } from '../../sim/constants.js';

export const def = {
  id: 'chill',
  name: 'CHILL BERRY',
  category: 'pickups',
  order: 50,
  art: 'chill',
  blurb: 'Slows the whole arena tempo for a few merciful seconds.',
  stats: () => `${TUNING.SLOW_TICKS} ticks of slow tempo`,
};
