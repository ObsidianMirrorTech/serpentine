/**
 * Thin WebGL2 helpers: program compilation, uniform/VAO plumbing and a
 * growable mesh builder. Zero dependencies.
 * @module gl/glutil
 */

import { vertexSources, fragmentSources, SHADER_NAMES, UNIFORMS } from './shaders.js';

/**
 * Compile one program by name ('lit' | 'flat' | 'points').
 * @param {WebGL2RenderingContext} gl
 * @param {'lit'|'flat'|'points'} name
 */
export function createProgram(gl, name) {
  if (!SHADER_NAMES.includes(name)) throw new Error(`unknown shader: ${name}`);
  const vs = compile(gl, gl.VERTEX_SHADER, vertexSources()[name], name);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragmentSources()[name], name);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`link failed (${name}): ${log}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  const uniforms = {};
  for (const n of UNIFORMS[name]) uniforms[n] = gl.getUniformLocation(prog, n);
  return { program: prog, uniforms };
}

function compile(gl, type, src, label) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`compile failed (${label}): ${log}`);
  }
  return sh;
}

/**
 * Growable interleaved mesh: position(3) normal(3) color(3) glow(1) =
 * 10 floats per vertex. Triangles and dynamic line strips supported.
 */
export class MeshBuilder {
  constructor() {
    this.data = new Float32Array(4096);
    this.count = 0;
    this.tris = 0; // triangle vertex count (prefix)
    this.lines = 0; // total line vertices
  }

  _ensure(n) {
    const need = (this.count + n) * 10; // 10 floats per vertex
    if (need <= this.data.length) return;
    let cap = this.data.length * 2;
    while (cap < need) cap *= 2;
    const next = new Float32Array(cap);
    next.set(this.data.subarray(0, this.count * 10));
    this.data = next;
  }

  _vertex(x, y, z, nx, ny, nz, r, g, b, glow) {
    this._ensure(1);
    const o = this.count * 10;
    this.data[o] = x; this.data[o + 1] = y; this.data[o + 2] = z;
    this.data[o + 3] = nx; this.data[o + 4] = ny; this.data[o + 5] = nz;
    this.data[o + 6] = r; this.data[o + 7] = g; this.data[o + 8] = b;
    this.data[o + 9] = glow;
    this.count++;
  }

  /** Triangle with per-vertex normal and shared color/glow. */
  tri(ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, r, g, b, glow = 0) {
    this._vertex(ax, ay, az, nx, ny, nz, r, g, b, glow);
    this._vertex(bx, by, bz, nx, ny, nz, r, g, b, glow);
    this._vertex(cx, cy, cz, nx, ny, nz, r, g, b, glow);
    this.tris += 3;
  }

  /** Axis-aligned quad (y-up normal) in the XZ plane centered (cx, cz). */
  quadXZ(cx, y, cz, half, r, g, b, glow = 0) {
    this._vertex(cx - half, y, cz - half, 0, 1, 0, r, g, b, glow);
    this._vertex(cx + half, y, cz - half, 0, 1, 0, r, g, b, glow);
    this._vertex(cx + half, y, cz + half, 0, 1, 0, r, g, b, glow);
    this.tri(this.data[(this.count - 3) * 10], y, this.data[(this.count - 3) * 10 + 2],
      this.data[(this.count - 2) * 10], y, this.data[(this.count - 2) * 10 + 2],
      this.data[(this.count - 1) * 10], y, this.data[(this.count - 1) * 10 + 2],
      0, 1, 0, r, g, b, glow);
  }

  /** Line segment (glow color). */
  line(ax, ay, az, bx, by, bz, r, g, b, glow = 1) {
    this._vertex(ax, ay, az, 0, 1, 0, r, g, b, glow);
    this._vertex(bx, by, bz, 0, 1, 0, r, g, b, glow);
    this.lines += 2;
  }

  /** Reset for a new frame; keeps capacity. */
  begin() {
    this.count = 0;
    this.tris = 0;
    this.lines = 0;
  }
}

/** Upload helper: create-or-bufferData a dynamic ARRAY_BUFFER.
 * Accepts a WebGLBuffer (or null on first call) and returns the buffer. */
export function upload(gl, buffer, data, length) {
  let buf = buffer;
  if (!buf) {
    buf = gl.createBuffer();
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  return buf;
}

/** Bind the 10-float interleaved layout for the lit/flat programs. */
export function bindLitAttribs(gl) {
  const stride = 40;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 36);
}