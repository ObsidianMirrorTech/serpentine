/**
 * Entity definition: PRISM.
 * @module defs/prism
 */
import { PICKUP_TUNING, TUNING } from '../../sim/constants.js';

export const def = {
  id: 'prism',
  name: 'PRISM',
  category: 'pickups',
  order: 40,
  art: 'prism',
  blurb: 'Refacts time: double points for a short burst. Stack it with combos for big numbers.',
  stats: () => `${TUNING.PRISM_TICKS} ticks of double points (+${PICKUP_TUNING.prism.score} base)`,
};
