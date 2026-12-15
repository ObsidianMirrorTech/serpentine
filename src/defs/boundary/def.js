/**
 * Entity definition: BOUNDARY (custom preview).
 * @module defs/boundary
 */
import { TAU } from '../_preview.js';

export const def = {
  id: 'boundary',
  name: 'BOUNDARY',
  category: 'hazards',
  order: 30,
  art: null,
  blurb: 'The edge of reality. Drift past it in standard mode and the run ends — no shield will save you. In wrapped arenas the space folds back on itself instead, so there is no edge at all.',
  draw(ctx, w, h, t) {
    const pulse = 0.55 + 0.25 * Math.sin(t * 1.5);
    ctx.strokeStyle = `rgba(90,230,255,${pulse.toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(w * 0.18, h * 0.18, w * 0.64, h * 0.64);
    ctx.strokeStyle = 'rgba(90,230,255,0.25)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(w * (0.18 + (i / 4) * 0.64), h * 0.18);
      ctx.lineTo(w * (0.18 + (i / 4) * 0.64), h * 0.82);
      ctx.moveTo(w * 0.18, h * (0.18 + (i / 4) * 0.64));
      ctx.lineTo(w * 0.82, h * (0.18 + (i / 4) * 0.64));
      ctx.stroke();
    }
  },
};
