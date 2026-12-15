/**
 * Entity definition: STARVATION (custom preview).
 * @module defs/starve
 */
import { TUNING } from '../../sim/constants.js';
import { TAU } from '../_preview.js';

export const def = {
  id: 'starve',
  name: 'STARVATION',
  category: 'hazards',
  order: 50,
  art: null,
  blurb: 'The hunger clock. Past the limit without food your tail starts shedding. Optional per level — the clock itself always runs.',
  stats: () => `shed starts at ${TUNING.STARVE_LIMIT} ticks`,
  draw(ctx, w, h, t) {
    // A depleting hunger bar over a shrinking tail.
    const frac = 0.5 + 0.5 * Math.sin(t * 1.2);
    ctx.strokeStyle = 'rgba(255,180,90,0.9)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(w * 0.2, h * 0.28, w * 0.6, h * 0.16);
    ctx.fillStyle = 'rgba(255,150,60,0.85)';
    ctx.fillRect(w * 0.2 + 2, h * 0.28 + 2, (w * 0.6 - 4) * frac, h * 0.16 - 4);
    // Three tail dots, one fading out.
    for (let i = 0; i < 3; i++) {
      const a = i === 2 ? 0.25 + 0.5 * (1 - frac) : 1;
      ctx.fillStyle = `rgba(62,207,174,${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(w * (0.32 + i * 0.18), h * 0.66, Math.min(w, h) * 0.07, 0, TAU);
      ctx.fill();
    }
  },
};
