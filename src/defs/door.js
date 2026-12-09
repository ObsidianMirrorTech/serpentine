/**
 * Entity definition: DOOR (custom animated preview).
 * @module defs/door
 */
import { ARCH_COLORS } from '../view/item-art.js';
import { rgba, glow, noGlow } from './_preview.js';

export const def = {
  id: 'door',
  name: 'DOOR',
  category: 'progression',
  order: 20,
  art: null,
  blurb: 'A solid amber barrier that blocks your path. It stays shut until you carry its key.',
  draw(ctx, w, h, t) {
    const col = ARCH_COLORS.door;
    const open = (Math.sin(t * 1.2) + 1) / 2; // 0 closed → 1 open
    const slabH = (h * 0.6) * (1 - open * 0.85);
    ctx.fillStyle = rgba(col, 0.5);
    glow(ctx, rgba(col, 1), 10);
    ctx.fillRect(w * 0.25, h * 0.2, w * 0.5, Math.max(2, slabH));
    noGlow(ctx);
    ctx.strokeStyle = rgba(col, 0.9);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(w * 0.25, h * 0.2, w * 0.5, h * 0.6);
  },
};
