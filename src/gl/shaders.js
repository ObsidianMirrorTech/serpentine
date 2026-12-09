/**
 * GLSL ES 3.00 shader sources. Exactly three programs: LIT (body / arena /
 * props, Lambert + rim), FLAT (uncolored glow quads / lines) and POINTS
 * (particles). Compiled by gl/glutil.js; verified by tools/check-shaders.js.
 * @module gl/shaders
 */

export const SHADER_NAMES = /** @type {const} */ (['lit', 'flat', 'points']);

const COMMON_UNIFORMS_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aGlow;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vGlow;
void main() {
  vec4 wp = uModel * vec4(aPosition, 1.0);
  vWorldPos = wp.xyz;
  vNormal = mat3(uModel) * aNormal;
  vColor = aColor;
  vGlow = aGlow;
  gl_Position = uProj * uView * wp;
}`;

const LIT_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vGlow;
uniform vec3 uEye;
uniform vec3 uLightDir;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uAlpha;
out vec4 outColor;
void main() {
  vec3 n = normalize(vNormal);
  float diff = max(dot(n, normalize(-uLightDir)), 0.0);
  vec3 viewDir = normalize(uEye - vWorldPos);
  float rim = pow(1.0 - max(dot(n, viewDir), 0.0), 2.5);
  vec3 col = vColor * (0.34 + 0.72 * diff) + rim * vColor * 0.55;
  col += vColor * vGlow;
  float dist = length(uEye - vWorldPos);
  float fog = clamp((dist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  col = mix(col, uFogColor, fog * 0.85);
  outColor = vec4(col, uAlpha);
}`;

const FLAT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
void main() {
  gl_Position = uProj * uView * uModel * vec4(aPosition, 1.0);
}`;

const FLAT_FS = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() {
  outColor = uColor;
}`;

const POINTS_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec4 aColor;
layout(location = 2) in float aSize;
uniform mat4 uProj;
uniform mat4 uView;
uniform float uPointScale;
out vec4 vColor;
void main() {
  vec4 vp = uView * vec4(aPosition, 1.0);
  gl_Position = uProj * vp;
  gl_PointSize = clamp(aSize * uPointScale / max(0.1, -vp.z), 1.0, 64.0);
  vColor = aColor;
}`;

const POINTS_FS = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float a = vColor.a * (1.0 - r * r);
  outColor = vec4(vColor.rgb, a);
}`;

/** @returns {Record<string, string>} name -> vertex source */
export function vertexSources() {
  return {
    lit: COMMON_UNIFORMS_VS,
    flat: FLAT_VS,
    points: POINTS_VS,
  };
}

/** @returns {Record<string, string>} name -> fragment source */
export function fragmentSources() {
  return {
    lit: LIT_FS,
    flat: FLAT_FS,
    points: POINTS_FS,
  };
}

/** Uniform names per program (for check-shaders.js cross-validation). */
export const UNIFORMS = /** @type {const} */ ({
  lit: ['uProj', 'uView', 'uModel', 'uEye', 'uLightDir', 'uFogColor', 'uFogNear', 'uFogFar', 'uAlpha'],
  flat: ['uProj', 'uView', 'uModel', 'uColor'],
  points: ['uProj', 'uView', 'uPointScale'],
});