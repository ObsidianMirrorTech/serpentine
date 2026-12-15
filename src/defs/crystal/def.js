/**
 * Entity definition: CRYSTAL.
 * @module defs/crystal
 */
import { TUNING } from '../../sim/constants.js';

export const def = {
  id: 'crystal',
  name: 'CRYSTAL',
  category: 'hazards',
  order: 10,
  art: 'crystal',
  blurb: 'Violet spiky ball. Lethal on contact — unless a ring is active.',
  stats: () => `up to ${TUNING.MAX_CRYSTALS} in the arena`,
};
