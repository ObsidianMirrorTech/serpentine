/**
 * Scene composition: turns a WorldState + interpolation alpha into draw
 * calls on the three GL programs. Owns mesh buffers, particle system and
 * the camera. View-only; never mutates sim state.
 * @module view/scene
 */

import { createProgram, MeshBuilder, upload, bindLitAttribs } from '../gl/glutil.js';
import { PathCamera } from '../gl/camera.js';
import { TravelFrame } from '../gl/frame.js';
import { arenaCenter, buildArena, buildFloorGrid, buildDropLine, buildProps, buildArchitecture, buildTrail, ghostBlock, ghostEdges } from './arena.js';
import { buildTube, buildHead, buildCenterline } from './snake-body.js';
import { ITEM_ART } from './item-art.js';
import { ParticleSystem } from './particles.js';
import { updateGhosts, GHOST_SOLID_EPS } from './ghost.js';
import { SHELL_RGB, shellFaceDistances, shellFaceTargets, easeShellAlphas, buildShellGrid } from './shell.js';
import { idxX, idxY, idxZ } from '../sim/arena.js';
import { keyX, keyY, keyZ, DIRS } from '../sim/constants.js';

// Pickup particle colors derive from the shared item-art spec (single source
// of truth) — every kind, including shard/key/item, is covered automatically.
const PICKUP_RGB = Object.fromEntries(
  Object.entries(ITEM_ART).map(([kind, art]) => [kind, art.color]),
);

export class Scene {
  /** @param {WebGL2RenderingContext} gl */
  constructor(gl) {
    this.gl = gl;
    this.progs = {
      lit: createProgram(gl, 'lit'),
      flat: createProgram(gl, 'flat'),
      points: createProgram(gl, 'points'),
    };
    this.mbLit = new MeshBuilder();
    this.mbFlat = new MeshBuilder();
    this.mbPoints = new MeshBuilder();
    this.mbShell = new MeshBuilder();
    this.mbArchWall = new MeshBuilder();
    this.mbArchDoor = new MeshBuilder();
    this.mbGhostTri = new MeshBuilder();
    this.mbGhostLine = new MeshBuilder();
    this.bufLit = null;
    this.bufFlat = null;
    this.bufPoints = null;
    this.bufShell = null;
    this.bufArchWall = null;
    this.bufArchDoor = null;
    this.bufGhostTri = null;
    this.bufGhostLine = null;
    /** Per-cell occlusion ghost state (idx → {g, ghosted}); see view/ghost.js. */
    this.ghostMap = new Map();
    // Persistent per-panel ghost hysteresis (panel id -> ghosted), owned here
    // and handed to updateGhosts alongside the sim's frozen panel structure.
    this.panelState = new Map();
    /** Per-cell draw records for the eased-alpha ghost pass. */
    this.ghostRecTri = [];
    this.ghostRecLine = [];
    /** Ghost rendering mode: 'wire' (lattice) | 'alpha' (translucent). */
    this.ghostMode = 'wire';
    /** Floor-grid visibility (Settings toggle). View-only. */
    this.floorGrid = true;
    /** Per-face shell proximity-grid line ranges + eased alphas (view/shell.js). */
    this.shellRecs = [];
    this.shellAmps = [0, 0, 0, 0, 0, 0];
    this.particleCount = 0;
    this.particles = new ParticleSystem();
    this.camera = new PathCamera();
    /** Carried-along orientation frame shared by head + camera + steering. */
    this.frame = new TravelFrame();
    this.lastPath = [];
    this._pointBufData = new Float32Array(512 * 8); // pos3 color4 size1
  }

  /** Spawn particles for an event emitted by the sim step. Events carry
   * packed cell keys ({@code cell}) per world.js step() docs. */
  onEvent(ev) {
    if (!ev) return;
    const ps = this.particles;
    const cellPos = (cell) => [keyX(cell) + 0.5, keyY(cell) + 0.5, keyZ(cell) + 0.5];
    if (ev.type === 'pickup') {
      const [x, y, z] = cellPos(ev.cell);
      const rgb = PICKUP_RGB[ev.kind] ?? [1, 1, 1];
      ps.burst(x, y, z, rgb, ev.kind === 'golden' ? 26 : 14);
    } else if (ev.type === 'death') {
      const [x, y, z] = cellPos(ev.cell);
      ps.burst(x, y, z, [1.0, 0.35, 0.3], 48, 6, 1.1);
    } else if (ev.type === 'crystal') {
      const [x, y, z] = cellPos(ev.cell);
      ps.burst(x, y, z, [0.75, 0.45, 1.0], 12, 3, 0.9);
    } else if (ev.type === 'bump') {
      const [x, y, z] = cellPos(ev.cell);
      ps.burst(x, y, z, [0.5, 0.8, 1.0], 8, 2.5, 0.5);
    } else if (ev.type === 'phase' || ev.type === 'slow' || ev.type === 'prism') {
      const h = this.lastPath[0];
      if (h) ps.burst(h.x, h.y, h.z, [0.6, 0.9, 1.0], 16, 3, 0.6);
    }
  }

  /**
   * Render one frame.
   * @param {import('../sim/world.js').WorldState} state
   * @param {number} alpha interpolation alpha [0,1)
   * @param {number} dtSeconds frame delta (clamped by caller)
   * @param {number} nowMs wall clock for idle animation
   * @param {number} width CSS pixels
   * @param {number} height CSS pixels
   * @param {number} dpr devicePixelRatio
   * @param {number} [headMs=nowMs] animation clock for the HEAD only (tongue
   *   flicker). Pass a frozen value to hold the head still during sim-frozen
   *   phases while props keep animating.
   */
  render(state, alpha, dtSeconds, nowMs, width, height, dpr, headMs = nowMs) {
    const gl = this.gl;
    gl.viewport(0, 0, Math.floor(width * dpr), Math.floor(height * dpr));
    gl.clearColor(0.015, 0.02, 0.045, 1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const wrapped = state.mode === 'wrapped';
    this.particles.update(Math.min(dtSeconds, 0.05));

    // Advance the carried frame to the current heading BEFORE building any
    // geometry that consumes it (head) or the camera rig. Bump-safe: the sim
    // heading never changes on a bump, so the frame simply holds.
    const hd = DIRS[state.dir];
    this.frame.setForward(hd.dx, hd.dy, hd.dz);

    // Build geometry.
    this.mbLit.begin();
    this.mbFlat.begin();
    buildArena(this.mbLit, this.mbFlat, state.arena, state.mode, nowMs);
    buildTube(this.mbLit, state.body, wrapped, alpha, state);
    buildHead(this.mbLit, state.arena, state.body, wrapped, alpha, headMs, this.frame);
    buildProps(this.mbLit, state.pickups, state.crystals, state.arena, nowMs);
    if (!wrapped && this.floorGrid) buildFloorGrid(this.mbFlat, state.arena);

    // Centerline path (world units) for camera + drop line + trail.
    const path = [];
    buildCenterline(state.arena, state.body, wrapped, alpha, (x, y, z) => path.push({ x, y, z }));
    this.lastPath = path;
    if (path.length > 0 && !state.dead) {
      buildDropLine(this.mbFlat, path[0].x, path[0].y, path[0].z);
      buildTrail(this.mbFlat, path, 24);
    }

    const aspect = width / Math.max(1, height);
    const ac = arenaCenter(state.arena);
    this.camera.update(path, this.frame, dtSeconds, aspect, ac[0], ac[1], ac[2]);
    const cam = this.camera;

    // --- Occlusion ghosting (view-only): whole wall PANELS whose plane is
    // perpendicular to the travel or up axis dissolve as sheets when they sit
    // in the behind-and-above wedge; SIDE-AXIS panels never ghost (locked).
    // Walls AHEAD of the head stay fully opaque. Travel-relative (not
    // camera-axis), so the cut is grid-aligned and lag-free at any heading.
    const headPt = this.lastPath[0];
    if (state.walls.size > 0 && headPt) {
      updateGhosts(state.walls, this.ghostMap, headPt, this.frame, Math.min(dtSeconds, 0.05), state.arena,
        state.wallPanels ? { panels: state.wallPanels, cellPanel: state.cellPanel, state: this.panelState } : null);
    } else if (this.ghostMap.size > 0) {
      this.ghostMap.clear();
      this.panelState.clear();
    }

    // --- Shell proximity grid (view-only): the invisible boundary's only cue.
    // Full-density wire grid on the 6 shell faces; each face fades in as the
    // head nears it (never full opacity). Wrapped mode has no boundary.
    if (!wrapped && headPt) {
      this.mbShell.begin();
      buildShellGrid(this.mbShell, state.arena, this.shellRecs);
      easeShellAlphas(this.shellAmps,
        shellFaceTargets(shellFaceDistances(headPt, state.arena)),
        Math.min(dtSeconds, 0.05));
    } else {
      this.shellRecs.length = 0;
    }

    // Architecture builds AFTER the camera so ghost state is current.
    this.mbArchWall.begin();
    this.mbArchDoor.begin();
    buildArchitecture(this.mbArchWall, this.mbArchDoor, state.arena, state.doors, state.openDoors, state.walls, this.ghostMap);

    // Ghost geometry: per-cell sub-range records for eased per-cell alpha draws.
    this.mbGhostTri.begin();
    this.mbGhostLine.begin();
    this.ghostRecTri.length = 0;
    this.ghostRecLine.length = 0;
    const wire = this.ghostMode === 'wire';
    for (const [idx, e] of this.ghostMap) {
      if (e.g < GHOST_SOLID_EPS) continue; // still solid: drawn with the walls
      const x = idxX(state.arena, idx) + 0.5;
      const y = idxY(state.arena, idx) + 0.5;
      const z = idxZ(state.arena, idx) + 0.5;
      const tStart = this.mbGhostTri.count;
      ghostBlock(this.mbGhostTri, x, y, z, 0.5);
      this.ghostRecTri.push({ start: tStart, end: this.mbGhostTri.count, g: e.g });
      if (wire) {
        const lStart = this.mbGhostLine.count;
        ghostEdges(this.mbGhostLine, x, y, z, 0.5);
        this.ghostRecLine.push({ start: lStart, end: this.mbGhostLine.count, g: e.g });
      }
    }

    // --- LIT pass ---
    const lit = this.progs.lit;
    gl.useProgram(lit.program);
    gl.uniformMatrix4fv(lit.uniforms.uProj, false, cam.proj);
    gl.uniformMatrix4fv(lit.uniforms.uView, false, cam.view);
    gl.uniformMatrix4fv(lit.uniforms.uModel, false, IDENTITY_M4);
    gl.uniform3fv(lit.uniforms.uEye, cam.eye);
    gl.uniform3fv(lit.uniforms.uLightDir, LIGHT_DIR);
    gl.uniform3fv(lit.uniforms.uFogColor, [0.015, 0.02, 0.045]);
    gl.uniform1f(lit.uniforms.uFogNear, 30);
    gl.uniform1f(lit.uniforms.uFogFar, 90);
    gl.uniform1f(lit.uniforms.uAlpha, state.phaseTicks > 0 ? 0.72 : 1);
    this.bufLit = upload(gl, this.bufLit, this.mbLit.data, this.mbLit.count * 10);
    bindLitAttribs(gl);
    if (state.phaseTicks > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.drawArrays(gl.TRIANGLES, 0, this.mbLit.tris);
    // Solid interior walls: OPAQUE pass (the "real walls" moment) — same
    // alpha/blend state as the lit pass so ring-phase transparency matches.
    if (this.mbArchWall.tris > 0) {
      this.bufArchWall = upload(gl, this.bufArchWall, this.mbArchWall.data, this.mbArchWall.count * 10);
      bindLitAttribs(gl);
      gl.drawArrays(gl.TRIANGLES, 0, this.mbArchWall.tris);
    }
    if (state.phaseTicks > 0) gl.disable(gl.BLEND);

    // --- Interior doors: blended, depth-read only (0.50) so the player can
    // see through door cells. Interior WALLS are now drawn opaque above; only
    // dissolving (ghosted) cells reach the ghost pass below.
    const drawArch = (mb, buf, alpha) => {
      if (mb.tris === 0) return buf;
      gl.uniform1f(lit.uniforms.uAlpha, alpha);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      const b = upload(gl, buf, mb.data, mb.count * 10);
      bindLitAttribs(gl);
      gl.drawArrays(gl.TRIANGLES, 0, mb.tris);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      return b;
    };
    this.bufArchDoor = drawArch(this.mbArchDoor, this.bufArchDoor, 0.50);

    // --- Ghost walls: per-cell sub-range draws with eased alpha. Blocks fade
    // OUT as cells ghost; in wire mode the lattice fades IN. Ghosted cells are
    // never fully invisible — door holes and wall ends stay readable.
    if (this.ghostRecTri.length > 0 || this.ghostRecLine.length > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      if (this.ghostRecTri.length > 0) {
        this.bufGhostTri = upload(gl, this.bufGhostTri, this.mbGhostTri.data, this.mbGhostTri.count * 10);
        bindLitAttribs(gl);
        for (const r of this.ghostRecTri) {
          const a = wire ? 0.92 * (1 - r.g) * (1 - r.g) : 0.92 - 0.80 * r.g;
          gl.uniform1f(lit.uniforms.uAlpha, a);
          gl.drawArrays(gl.TRIANGLES, r.start, r.end - r.start);
        }
      }
      if (wire && this.ghostRecLine.length > 0) {
        this.bufGhostLine = upload(gl, this.bufGhostLine, this.mbGhostLine.data, this.mbGhostLine.count * 10);
        bindLitAttribs(gl);
        for (const r of this.ghostRecLine) {
          gl.uniform1f(lit.uniforms.uAlpha, 0.70 * r.g); // lattice fades in
          gl.drawArrays(gl.LINES, r.start, r.end - r.start);
        }
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // --- FLAT pass (additive lines) ---
    const flat = this.progs.flat;
    gl.useProgram(flat.program);
    gl.uniformMatrix4fv(flat.uniforms.uProj, false, cam.proj);
    gl.uniformMatrix4fv(flat.uniforms.uView, false, cam.view);
    gl.uniformMatrix4fv(flat.uniforms.uModel, false, IDENTITY_M4);
    this.bufFlat = upload(gl, this.bufFlat, this.mbFlat.data, this.mbFlat.count * 10);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    bindLitAttribs(gl);
    gl.uniform4f(flat.uniforms.uColor, 1, 1, 1, 1);
    if (this.mbFlat.lines > 0) {
      gl.drawArrays(gl.LINES, 0, this.mbFlat.lines);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // --- Shell proximity grid: additive lines, per-face eased alpha. The FLAT
    // program outputs uColor directly, so each face's alpha rides uColor.a.
    if (!wrapped && this.shellRecs.length > 0) {
      gl.useProgram(flat.program);
      this.bufShell = upload(gl, this.bufShell, this.mbShell.data, this.mbShell.count * 10);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      bindLitAttribs(gl);
      const [sr, sg, sb] = SHELL_RGB;
      for (let i = 0; i < this.shellRecs.length; i++) {
        const a = this.shellAmps[i];
        if (a < 0.004) continue; // face out of proximity range
        const r = this.shellRecs[i];
        gl.uniform4f(flat.uniforms.uColor, sr, sg, sb, a);
        gl.drawArrays(gl.LINES, r.start, r.end - r.start);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // --- POINTS pass (particles) ---
    if (this.particles.count > 0) {
      const pts = this.progs.points;
      gl.useProgram(pts.program);
      gl.uniformMatrix4fv(pts.uniforms.uProj, false, cam.proj);
      gl.uniformMatrix4fv(pts.uniforms.uView, false, cam.view);
      gl.uniform1f(pts.uniforms.uPointScale, height * dpr * 0.08);
      const n = this.particles.count;
      const src = this.particles.data;
      const dst = this._pointBufData;
      for (let i = 0; i < n; i++) {
        const so = i * 10, dop = i * 8;
        dst[dop] = src[so]; dst[dop + 1] = src[so + 1]; dst[dop + 2] = src[so + 2];
        dst[dop + 3] = src[so + 6]; dst[dop + 4] = src[so + 7];
        dst[dop + 5] = src[so + 8]; dst[dop + 6] = src[so + 9];
        dst[dop + 7] = 0.55; // size
      }
      this.bufPoints = upload(gl, this.bufPoints, dst, n * 8);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 28);
      gl.disableVertexAttribArray(3);
      gl.drawArrays(gl.POINTS, 0, n);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    this.particleCount = this.particles.count;
  }

  reset() {
    this.particles.reset();
    this.camera._smoothedEye = null;
    this.frame.reset();
    this.ghostMap.clear();
    this.shellAmps.fill(0);
  }
}

const IDENTITY_M4 = (() => {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
})();

const LIGHT_DIR = new Float32Array([-0.45, -0.8, -0.4]);
