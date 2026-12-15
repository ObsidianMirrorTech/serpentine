/**
 * Entity definition: RING.
 * @module defs/ring
 */
import { TUNING } from '../../sim/constants.js';

export const def = {
  id: 'ring',
  name: 'RING',
  category: 'pickups',
  order: 30,
  art: 'ring',
  blurb: 'Brief phase state: slip through your own body and crystals.',
  stats: () => `${TUNING.PHASE_TICKS} ticks of phase`,
};
