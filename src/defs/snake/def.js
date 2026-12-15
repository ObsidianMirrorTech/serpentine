/**
 * Entity definition: THE SERPENT (custom preview).
 * @module defs/snake
 */
import { TAU, glow, noGlow } from '../_preview.js';

export const def = {
  id: 'snake',
  name: 'THE SERPENT',
  category: 'gear',
  order: 20,
  art: null,
  blurb: 'You. Grows with every meal, dies on regrets. Turns are relative to your view.',
  draw(ctx, w, h, t) {
    const cy = h / 2;
    const n = 6;
    for (let i = n - 1; i >= 0; i--) {
      const x = w * 0.15 + (i / n) * w * 0.7;
      const y = cy + Math.sin(t * 3 - i * 0.9) * h * 0.12;
      const r = i === 0 ? Math.min(w, h) * 0.09 : Math.min(w, h) * 0.07;
      glow(ctx, i === 0 ? '#8dffc4' : '#4de3c2', i === 0 ? 12 : 6);
      ctx.fillStyle = i === 0 ? '#8dffc4' : '#3ecfae';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    noGlow(ctx);
  },
};
