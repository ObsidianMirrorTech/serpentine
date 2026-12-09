/**
 * Entity definition: INNER WALL (custom preview).
 * @module defs/wall
 */
import { ARCH_COLORS } from '../view/item-art.js';
import { rgba } from './_preview.js';

export const def = {
  id: 'wall',
  name: 'INNER WALL',
  category: 'hazards',
  order: 20,
  art: null,
  blurb: 'Solid slate partitions that carve the arena into rooms. Most are lethal on contact — some are marked safe to bump.',
  draw(ctx, w, h, t) {
    const col = ARCH_COLORS.wall;
    const a = 0.3 + 0.08 * Math.sin(t * 2);
    ctx.fillStyle = rgba(col, a.toFixed(3));
    ctx.strokeStyle = rgba([col[0] + 0.3, col[1] + 0.3, col[2] + 0.3], 0.7);
    ctx.lineWidth = 1;
    for (const [ox, oy] of [[0.15, 0.15], [0.55, 0.15], [0.15, 0.55], [0.55, 0.55]]) {
      ctx.fillRect(w * ox, h * oy, w * 0.3, h * 0.3);
      ctx.strokeRect(w * ox, h * oy, w * 0.3, h * 0.3);
    }
  },
};
