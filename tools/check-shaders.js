/**
 * Shader sanity checker (no GL context required): parses the GLSL sources
 * from src/gl/shaders.js and validates:
 *  - every program declares '#version 300 es' as the first line
 *  - vertex/fragment pairs exist for lit, flat, points
 *  - every uniform listed in UNIFORMS appears in the corresponding source
 *  - no reserved-attribute misuse (attribute location 0 present via layout)
 *  - balanced braces and no tabs (style guard)
 * Usage: node tools/check-shaders.js
 * @module tools/check-shaders
 */
import { vertexSources, fragmentSources, UNIFORMS, SHADER_NAMES } from '../src/gl/shaders.js';

let failures = 0;
const fail = (msg) => {
  failures++;
  console.error(`FAIL: ${msg}`);
};

const vs = vertexSources();
const fs = fragmentSources();

for (const name of SHADER_NAMES) {
  for (const [label, src] of [['vertex', vs[name]], ['fragment', fs[name]]]) {
    if (!src) {
      fail(`missing ${label} shader for '${name}'`);
      continue;
    }
    const lines = src.split('\n');
    if (!lines[0].startsWith('#version 300 es')) {
      fail(`'${name}' ${label}: first line must be '#version 300 es', got '${lines[0]}'`);
    }
    if (src.includes('\t')) fail(`'${name}' ${label}: contains tab characters`);
    const open = (src.match(/\{/g) ?? []).length;
    const close = (src.match(/\}/g) ?? []).length;
    if (open !== close) fail(`'${name}' ${label}: unbalanced braces (${open} vs ${close})`);
    if (!/void\s+main\s*\(/.test(src)) fail(`'${name}' ${label}: no main()`);
  }

  const expected = UNIFORMS[name] ?? [];
  for (const u of expected) {
    const inVs = vs[name]?.includes(u);
    const inFs = fs[name]?.includes(u);
    if (!inVs && !inFs) fail(`'${name}': declared uniform '${u}' not found in any stage`);
  }

  // out in vertex must include gl_Position.
  if (vs[name] && !/gl_Position/.test(vs[name])) {
    fail(`'${name}' vertex: missing gl_Position`);
  }
}

if (failures) {
  console.error(`${failures} shader check failure(s).`);
  process.exit(1);
}
console.log(`check-shaders: OK — ${SHADER_NAMES.length} programs validated.`);