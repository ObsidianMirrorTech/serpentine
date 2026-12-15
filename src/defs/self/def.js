/**
 * Entity definition: SELF-COLLISION (custom preview).
 * @module defs/self
 */
import { TAU, glow, noGlow } from '../_preview.js';

export const def = {
  id: 'self',
  name: 'SELF-COLLISION',
  category: 'hazards',
  order: 40,
  art: null,
  blurb: "Your own body is lethal on contact — unless you've just eaten a ring, which lets you slip straight through yourself.",
  draw(ctx, w, h, t) {
    // A coiled body segment with the head about to bite its tail.
    const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.26;
    glow(ctx, '#4de3c2', 8);
    ctx.strokeStyle = '#3ecfae';
    ctx.lineWidth = Math.min(w, h) * 0.09;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0.6, TAU * 0.92);
    ctx.stroke();
    noGlow(ctx);
    // Head dot near the tail end.
    const a = TAU * 0.92;
    glow(ctx, '#8dffc4', 10);
    ctx.fillStyle = '#8dffc4';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, Math.min(w, h) * 0.1, 0, TAU);
    ctx.fill();
    noGlow(ctx);
  },
};
