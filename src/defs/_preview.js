/**
 * Shared 2D preview helpers for entity def draw functions.
 * Leading underscore: the registry generator skips this file.
 * @module defs/_preview
 */
export const TAU = Math.PI * 2;

export function glow(ctx, color, blur) {
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
}

export function noGlow(ctx) {
  ctx.shadowBlur = 0;
}

/** rgb tuple in [0,1] → rgba() string. */
export const rgba = ([r, g, b], a) =>
  `rgba(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0},${a})`;
