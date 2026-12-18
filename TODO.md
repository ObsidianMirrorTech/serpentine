# Serpentine — Level Framework, Progression & Menus Plan

Running log of upcoming and completed work. Update as phases land.
Last updated: universal card system DONE (ui/card.js CardDeck + ui/briefings.js
registry/seen-state/triggers; interceptor chokepoint in main.js — death is just
another event; new `briefing` phase; capture-phase modal exclusion; persists as
serpentine.briefingsSeen; deep-dive docs/cards.md) and planar 2D level TUT7
Flatland DONE (rules.planar frozen per world, pitch dropped in applyHeading +
bfs.eachNeighbor, replay byte-identical). Level select: 8 levels / 2 realms
(Tutorial TUT1–TUT7, The Void VOID1). Procedural music, panel walls, ghost
rewrite, shell-rendering removal, Phases 0–6, RC5, A–E all done. Remaining:
shop UI, narrative, story field, real-device mobile camera testing.

## Agreed batch (locked 2026-12) — execution phases

### Phase A — Encyclopedia cleanup + countdown freeze  [DONE]
- [x] PRISM blurb fixed: double points for a short burst (not "burst of speed").
- [x] WALL blurb fixed: lethal in normal mode; sandbox = hit once, then stop.
- [x] Added SELF-COLLISION entry (lethal body; ring/sandbox pass through) with
      custom coiled-snake preview.
- [x] Added STARVATION entry (hunger clock, tail shed, optional per level) with
      custom depleting-bar preview. probe-ency: 15 entries, allOK.
- [x] Countdown freeze: `scene.render` gains `headMs` param (head-only clock);
      main.js pins snakeAlpha=1 and passes FROZEN_HEAD_MS=600 (tongue sheathed)
      during countdown/paused/levelclear/gameover. Props keep animating.
      View-only; zero sim/replay impact.

### Phase B — Wall lethality system (Option 2)  [DONE]
- [x] Three declaration layers: per-level `hazardPolicy: { walls: 'stop' }`,
      per-wall-group `lethal` flag, per-block `zones: [{box, lethal}]`.
- [x] Precedence: per-block zone > per-group flag > per-level policy > default
      lethal (unlabeled = lethal everywhere, fail-safe).
- [x] `validateWallBox` at world creation: integer fields, axis-aligned, in-bounds
      — bad descriptors throw RangeError loudly.
- [x] Collision: non-lethal wall cells stop+pin (no shield spent, no death) in
      every mode; lethal walls/doors keep mode-based lethality. Doors unaffected
      by wall flags.
- [x] Replay-safe by construction (frozen options; hashState unchanged).
- [x] `tools/probe-walls.mjs`: 11 assertion groups — resolution table, validation,
      bump+pin behavior, default-lethal kill. Green (failures: 0).

### Phase C — Optional rules: starvation + self-collision  [DONE]
- [x] `rules: { starvation, selfCollision }` booleans on level descriptors
      (default on; L1/L2 unchanged). Threaded via `worldOptionsFor`.
- [x] Starvation OFF: hunger clock KEEPS running (score-modifier hook reserved)
      but tail shedding is disabled — body never unnaturally disappears.
- [x] Self-collision OFF: body pass-through (verified with a square-loop
      re-entry test: off = survive, on = death cause 'self').
- [x] Both derive from frozen options → replay-safe; hashState unchanged.
- [x] Full regression sweep green: constants 6/6, world 10/10, levels 10/10,
      doors 8/8, items 8/8, food-economy 7/7, slowdown 8/8, bfs 4/4,
      progress 12/12, rng 4/4, loop 6/6, replay 5/5; check-imports/check-shaders
      OK; all probes allOK.

### Phase D — Entity registry + generator + pagination  [DONE]
- [x] `src/defs/<entity>.js` — 15 entity files (one per entity): id, category,
      order, name, hybrid blurb (prose + `stats()` pulled live from
      PICKUP_TUNING/TUNING — numbers can never go stale), `art` kind (feeds
      ITEM_ART) or custom animated `draw()` preview. Shared canvas helpers in
      `src/defs/_preview.js` (underscore = skipped by the generator).
- [x] `tools/gen-registry.mjs` — scans src/defs/, validates, generates
      `src/defs/index.js` (ENTITY_DEFS + ENCY_CATEGORIES). Validation gate:
      id↔filename match, unique ids, known categories, art∈ITEM_ART or custom
      draw, stats() callable, no orphaned ITEM_ART kinds. It caught a real
      defect during build (crystal def referenced a non-existent
      PICKUP_TUNING.crystal — crystals are hazards, not pickups).
- [x] Mirror mode: defs read sim tuning for display; sim exports untouched;
      check-imports still OK (sim pure).
- [x] `src/ui/encyclopedia.js` — fully registry-driven: ENCY_CATEGORIES derived
      from the generated index (export contract preserved for probe-ency);
      ‹ › arrow pagination per tab (PAGE_SIZE 4, counter, edge-disable,
      hidden when single page); stats lines rendered under blurbs; custom
      previews kept as def draw fns. styles.css: .ency-pager/.ency-page-btn/
      .ency-counter/.ency-stats.
- [x] Verified: generator exit 0 (15 entities / 4 categories); probe-ency
      allOK (15 entries, 15 unique ids, drawOK); full regression green
      (constants/world/levels/doors/items/food-economy/slowdown/bfs/progress/
      rng/loop 6/6 replay 5/5); check-imports/check-shaders OK; all probes OK.
      Browser E2E: encyclopedia opens from menu, 4 tabs render, pagination
      advances 1/2 → 2/2 (CHILL BERRY on page 2), GEAR & YOU shows SHIELD +
      THE SERPENT with dpr-sized canvases, zero console errors.

### Phase E — LAN exposure + firewall  [DONE]
- [x] `tools/serve.js` binds 0.0.0.0; prints local + LAN URLs (first
      non-internal IPv4 via `lanAddress()`) and the admin PowerShell firewall
      command (New-NetFirewallRule, Private profile).
- [x] Syntax + boot verified; browser reload after edits: zero console errors.
- Note: firewall rule itself needs an admin PowerShell run (printed at startup).

### Later (agreed direction, not scheduled)
- Shop UI (spend credits on upgrades/items) — store + currency ready, UI deferred.
- Narrative/story content per level (field reserved now).
- Worlds/regions grouping in level select (field reserved now).
- RC4 — camera up-vector smoothing (user-hold).
- Hunger score-modifier design (clock already runs; modifier TBD).
- Wall behavior actions (bounce/teleport) — resolver slot reserved.

### Panel walls — cube → 2D panel conversion  [DONE — 2026-12-09]

**Implemented:** `src/sim/walls.js` (`buildPanels`, `detectAxis`,
`validateHazard`, `HAZARDS`); `state.wallPanels` + `state.cellPanel` join key;
three-way hierarchy `safeWalls`/`stopWalls`/`lethalWalls` (zone > group >
policy > default; legacy `lethal` flag maps to stop/kill; `safe` = pass-through,
excluded from `solidAt`); Level 2 divider declares `axis: 'x'`. View: ghost.js
panel-aware rule (whole-panel dissolution, side-axis panels locked solid,
panel-level hysteresis, per-cell wedge fallback) wired through scene.js.
Tests: `test/walls.test.js` (20) + 6 new panel ghost tests; 131/131 suite
green, `npm run check` + probe-arch green. One deviation from the plan: the
renderer was NOT re-grouped per panel — whole-panel ghosting falls out of the
shared per-panel state driving the existing per-cell eased draws (lockstep
alpha, verified in tests), so `buildArchitecture` is untouched.

Problem (user, 2026-12-09): side walls — walls perpendicular to the left/right
axis — currently dissolve into ragged per-cube cutouts. Walls whose faces point
sideways should NEVER be transparent. Only walls perpendicular to the front/back
(travel) axis and the up/down axis may ghost.

Goal: walls become real 2D *panels* (flat sheets of cells sharing one fixed
coordinate on a declared axis), so whole-wall rules can be expressed, while
per-block (per-square) behavior and appearance stay available as overrides.

Plan (six parts):
1. `src/sim/walls.js` (new): wall groups become panels `{ cells, axis, lethal?,
   zones?, style? }`. Fail-fast validation at world creation (mixed-plane group
   throws). `detectPanels(cells, arena)` for legacy axis-less descriptors
   (thinnest-axis scan; blobs split into thin slabs).
2. Join key: `state.wallPanels` + `cellPanel: Int32Array(arena.count)` (cell →
   panel id, −1 none). Kill sets and ghost system both look up this one array.
3. Hierarchy extends from lethal/not to **safe / stop / kill** per cell
   (`state.safeWalls`, `state.stopWalls`, `state.lethalWalls`; a cell is in
   exactly one). Resolution order unchanged: per-block zone > per-panel flag >
   per-level policy > default. Doors keep mode-based rules, untouched.
4. Replay-safe by construction: panels built once at world creation from frozen
   descriptor data (like `lethalWalls` today); never join the replay hash.
   Legacy descriptors and old input logs keep working.
5. View: `buildArchitecture` groups draws by panel; ghost pass dissolves a whole
   panel at once (one eased alpha) when the panel is in the occlusion wedge AND
   its face is perpendicular to the travel axis or the up axis. Side-axis panels
   never ghost. Per-cell wedge remains the fallback for non-panel geometry
   (pillars, edge-on slabs) until the panel pass is proven.
6. Tests: `test/walls.test.js` (validation, detectPanels, three-way hierarchy,
   collision per outcome, replay determinism with panels); update existing
   world/doors hierarchy assertions; AGENTS.md rule 4/5 + decisions log.

Reliability assessment (why this is low-risk):
- `state.walls` (cell Set) and `solidAt` are KEPT — collision, sim purity, and
  replay are untouched by the panel layer; panels are additive metadata.
- Sim touch points are tiny: world.js wall-resolution block (~30 lines),
  `solidAt`, one collision branch; levels.js descriptor shape is backward-
  compatible (axis optional, detected when absent).
- View touch points: ghost.js (panel-aware rule), arena.js buildArchitecture
  (panel grouping), scene.js call site. All view-only, all testable headless.
- Hash safety: panels derive from frozen level data at creation — same argument
  that already makes `lethalWalls` replay-safe.
- Main risk: ghost.js rule rewrite + panel grouping in the renderer (the ragged
  cutout fix). Mitigated by keeping the per-cell wedge as fallback and gating
  the panel pass behind tests.

### Wall transparency / occlusion ghosting  [DONE — travel-axis wedge rule]

Goal: walls stay opaque and "real" (future: textures/colors) but never block
the view of the snake. The arena SHELL is the primary target (user, 2026-12-08).

Core rule (LOCKED 2026-12-09 — the travel-axis wedge; supersedes the 2026-12-08
camera-axis plane):
- A cell ghosts iff it is BOTH behind the head along the direction of travel AND
  above it along the carried `TravelFrame` up axis — the behind-and-above wedge.
  That wedge is exactly where the follow camera (behind-and-above,
  `eye = head − fwd·dist + up·height`) can be occluded, so ghosting it un-hides
  the snake without ever touching a wall ahead.
- Travel-relative, NOT camera-axis: the cut is grid-aligned and lag-free, and
  vertical motion is identical to horizontal ("behind" is always −fwd, "above"
  is always +up). The old camera-axis plane was rejected: it lagged the head and
  cut at an angle through the grid.
- Walls the snake is in contact with never ghost (contact protection).
- This is ONE stable geometric law (predictable, learnable), NOT arbitrary
  per-wall flicker. Tied to the deterministic travel frame, not per-wall state.

Why the generic options were rejected (2026-12-08):
- Camera pull-in: motion sickness + blocks the map; this game needs a
  deterministic grid-snapped camera with constant motion. No.
- Half-height walls: arbitrary/choppy wall removal reads as visual stress when
  you must track wall edges. No.
- X-ray the snake only: rooms are too small; you'd never see inside them. No.
- See-through walls AHEAD of the head: defeats the opaque-wall purpose. No.

Ghost treatment — settings toggle (wireframe vs transparency):
- [x] Wireframe lattice (edge outlines) — matches the existing aesthetic (floor
      grid, wrapped-mode ghost lattice, trail lines). Default.
- [x] Alpha ghost (translucent fill) — keeps more "wall-ness."
- [x] Toggle lives in a SETTINGS submenu, persisted to localStorage.
      View-only concern — zero sim/replay impact.

Stabilization (non-negotiable, cheap):
- Wedge-membership test (NOT line-piercing): for each solid cell, compute the
  torus-wrapped vector from head to cell centre and project it onto the carried
  travel frame. behind = −(r·fwd), above = (r·up). Ghost iff behind > 0.5 AND
  above > 0.5. Per-cell, but the test is wedge membership. Line-piercing was
  rejected 2026-12-08: it ghosts only the pierced cubes → keyhole view. Wedge
  membership clears the whole behind-and-above region.
- Contact protection: cells adjacent to the head never ghost.
- Hysteresis: separate enter/exit thresholds (a deadband) so a cell commits to
  ghosting until decisively clear — prevents flicker at the boundary.
- Easing: alpha lerps over ~80ms instead of snapping — no strobe. Small τ is
  safe because nothing chases a lagging camera (the rule is travel-relative).

Implementation sketch: buildArchitecture already rebuilds the arch mesh every
frame from state, and the blended pass exists. Per-cell alpha (or a line-vs-
quad choice) is a parameter, not new plumbing. Pure view-side.

SHELL DECISION (user, 2026-12-08 — resolves the Option A/B fork):
- The shell (arena box) becomes COMPLETELY INVISIBLE — a pure game mechanism
  (collision boundary, coordinate space, wrap topology). No panels, no lattice.
- The VISIBLE boundary of the map is made of WALL CELLS ("line it with walls").
  These ghost via the occlusion system exactly like interior walls.
- The shell is sized LARGER than the map's maximum dimensions (buffer between
  the visible map and the invisible shell).
- Net effect: the ghosting system has ONE uniform case (wall cells). No special
  shell handling. Cleaner than the old Option A (two-case) framing.

Implications / open questions raised by this decision:
1. WRAP MODE: wrap mode is a pure torus with NO shell today. If the visible
   boundary is wall cells, wrap can't have a solid wall boundary (the snake
   can't pass through walls). Decision needed: does wrap mode simply have no
   visible boundary (shell wraps, no wall cells), or does it get its own look?
2. BOUNDARY WALL GENERATION: how do the boundary wall cells get placed — hand
   authored per level, or auto-generated from arena dimensions?
3. THE GAP: what lives between the visible wall boundary and the oversized
   invisible shell? (Camera breathing room? Future non-box maps?)
4. COLLISION UNIFICATION: if the visible boundary is wall cells, then hitting
   it is a wall collision (solidAt), and the shell becomes a redundant safety
   net. Confirm the shell's out-of-bounds check stays as a backstop only.

SHELL-RENDERING REMOVAL — IMPLEMENTED [DONE 2026-12-08]:
- [x] Sim: boundary hit is now a distinct `'bounds'` death cause (world.js);
      shields do NOT absorb it (unavoidable). Sandbox stays stop+pin; wrapped
      has no boundary. `DEATH_TEXT.bounds` added (overlays.js).
- [x] View: shell box/panels/edge-lattice/corner-ticks removed from buildArena()
      (non-wrapped ⇒ shell invisible). New `src/view/shell.js` proximity wire-grid:
      full-density grid on all 6 faces, per-face eased alpha (SHELL_PROX=3,
      SHELL_MAX_ALPHA=0.7, SHELL_TAU=0.12), additive FLAT pass via uColor.
- [x] Floor grid extracted to `buildFloorGrid()` (arena.js) — faint per-cell
      spatial reference (alpha 0.09), NOT part of the shell. Toggle-able in
      Settings (`scene.floorGrid`, persisted as `serpentine.floorGrid`).
- [x] scene.js: mbShell/bufShell replace the wall-panel pass; shell proximity
      grid drawn per-face; floor grid conditional on `this.floorGrid && !wrapped`.
- [x] Tests: world.test.js boundary-cause updated; items.test.js shield test
      redirected to an interior wall + new "shield does NOT absorb boundary" test
      + replay test made deterministic via opts-walled world; new shell.test.js
      (5 tests). Full suite 107/107 green; check-imports/check-shaders/probes OK.
- Level-design rule (see AGENTS.md): size the shell comfortably OUTSIDE the
  furthest wall dimensions so the snake never accidentally triggers the boundary
  grid — the visible wall boundary is the real edge; the shell is a safety net.

SETTINGS SUBMENU (planned, not yet built):
- Current state is SPLIT: INVERT Y + SLOWDOWN live in the PAUSE overlay;
  RESTART PROGRESS lives in the MAIN MENU. No unified settings submenu exists.
- Build a main-menu SETTINGS submenu consolidating: invert-Y, slowdown mode,
  ghost-mode toggle (wireframe/transparency), reset-progress (+ maybe mute and
  camera mode). Persist to localStorage.

### Aspect-aware camera framing  [DONE 2026-12-08]
- [x] Root cause (phone screenshot): fixed 62° VERTICAL fov collapses the
      horizontal field on portrait aspects (~31° across at 0.46) — rig read
      as extreme zoom, snake filled the screen.
- [x] Fix in `src/gl/camera.js`: continuous aspect compensation, NOT per-device
      tables. Floor the horizontal half-angle (H_MIN 33°): widen vfov (capped
      92° vertical) and pull the rig back (distScale ≤ 2.2×) for the remainder.
      Landscape ≥ ~1.0 aspect is bit-identical (formula inert, distScale 1).
- [x] Verified: probe-camera allOK; numeric sweep (16:9 → 62°/1.0×, 4:3 →
      62°/1.0×, 0.46 portrait → 92°/1.36×, 0.3 → 92°/2.09×); live browser
      portrait emulation (390×844) confirmed 92°/51.1° hfov/1.36× in-render.
- [ ] Note: H_MIN / pull-back cap are tuning dials — adjust after real-phone feel test.

## Locked design decisions

### Food / zones / doors (established earlier)
- **Zone-driven spawning** (rewritten 2026-12-10 — the global `pickKind` lottery is GONE):
  a pickup kind appears in a level ONLY if that level declares a zone for it. Each zone
  declares its own `kind` (in `PICKUP_KINDS`), `weight` (>=1, weighted pick among eligible
  zones), `concurrent` (max on-map at once), and `stock` (finite supply; Infinity = unlimited).
  - Respawn rule: only if `currentInZone < concurrent` AND `stockRemaining > 0`. No countdown timer.
  - Graceful degradation: place fewer items than desired if no safe cell, never crash / never spawn inside snake.
  - Stock is charged to the kind-matching zone (`zoneAtKind`): eating a ring inside a fruit
    zone drains neither fruit stock nor eat goals. Fruit-only zones can never leak power-ups.
- **Zones**: named axis-aligned boxes with an `inset` (shrink spawn region so items don't hug
  walls/corners). ALL auto-spawnable kinds (fruit/golden/ring/prism/chill) spawn zone-scoped.
- **Keys & doors**: `keyId` ↔ `doorId` matching; N-way pairs supported. Doors solid always
  (ring phase does NOT tunnel architecture). Keys/shards/items never auto-spawn — levels place
  them explicitly; they are not in `PICKUP_KINDS`.
- **Arena refactor = Option B**: pass arena/layout explicitly to every function (future-proof). No global mutable arena.
- **Ring phase**: unchanged for crystals (pass through, no death).

### Level framework (agreed)
- **Hybrid win detection**: the SIM detects completion (deterministic, replay-safe — emits a
  `goal` event and sets `state.won = { via }`), the SHELL (`main.js`) executes the outcome
  (progression, UI, world rebuild). Sim stays pure; headless tools/tests see goals for free.
- **Declarative goals**: each level carries a goal descriptor evaluated by the sim on relevant
  events. Shipped types: `eat` (N fruit in a zone), `reach` (enter a zone/cell), `anyOf`
  (multiple completion options). Extensible to future types (`defeatBoss`, `escape`, …) —
  a new goal is a new predicate + a `via` tag.
- **Branching outcomes**: a win carries a `via` tag. The level descriptor maps `via` →
  outcome `{ nextLevel, reward }`. Example (future boss level): beat boss → permanent
  upgrade + level X; escape → different level Y. Shell applies rewards via the store.
- **Level descriptor**: `{ id, world?, arena, zones, doors, keyPlacements, goal, outcomes,
  startOverride?, itemPolicy?, story? }`. Levels live in pure `src/sim/levels.js`.
- **Worlds/regions** (ClusterTruck-style): optional `world` grouping on descriptors for
  future level-select organization; no mechanical effect yet.

### Score & progression (LOCKED — split pool, ClusterTruck-inspired)
- **Per-level score**: the world's `state.score` during that level. Awarded ONLY on level
  completion — dying discards the run's points entirely.
- **Global score**: sum of the player's BEST score per level. Replaying a level only
  replaces that level's entry when the new score is higher; the total is recomputed from
  the per-level bests. Farming replays never inflates the global score.
- **Credits** (currency): separate pool that grows on EVERY completion, even when the
  global score doesn't move. Spent on upgrades/items; spending never touches the global score.
- **Unlocks**: linear, enforced by the level selector (only unlocked levels listed).
  Death → retry the SAME level (fresh world/seed; nothing carries over).
- **Nothing carries over between levels.** Every level starts from: sim defaults + global
  settings/upgrades + optional per-level `startOverride` (handicaps/gifts/level items).
  "Upgrade from beating the boss" is a global store setting applied at every level start.
- **Progression store** (shell-side, localStorage `serpentine.progress`):
  `{ version, unlocked, bests: {levelId: score}, credits, upgrades: [], inventory: {} }`
  + settings (invertV, slowMode migrate in). Global score is DERIVED (sum of bests), never
  stored separately. `resetProgress()` wipes it (confirm step). Sim never touches it.
  localStorage is browser-side → progression is inherently out of git.

### Inventory / consumables (LOCKED — framework AND first item ship together)
- Store owns items: `{ itemId: count }`. Sources: purchased (credits) or found in a level
  (pickup kind `item` with `itemId`).
- **First consumable ships with Level 1** so the framework is validated by real content
  (and doubles as tutorial material). Pick it up in Level 1 → it enters the global
  inventory → usable in any level that allows items.
- Levels may carry `itemPolicy: { allowed?, provided?, banned? }` — `provided` = level-local
  items not kept globally; `banned` = no items in that level.
- Sim support (Phase 4a): `item` pickup kind, inventory in state + hashState, an item-use
  action (replay-logged like intents/div entries), use effects + `{type:'item'}` event.
- **First item: SHIELD (LOCKED)** — consume one charge to survive the next lethal hit
  (self/crystal/wall/door), one activation per arm. Keybinding: **Tab**. Inventory uncapped
  for now (per-item caps deferred).

### Menus & shell (agreed)
- **Win card** (`levelclear` phase): Replay / Next Level / Main Menu. World keeps
  animating behind the card (render path unchanged; only ticks stop).
- **Main menu**: Play, Level Select (unlocked only; shows per-level best), Settings
  (incl. Restart Progress with confirm), [Shop later when currency content exists].
  Attract demo keeps rendering behind.
- **Game-over card**: Retry same level / Main Menu.
- **HUD**: shows current level + level score (and global total somewhere unobtrusive).
- **`?level=N` URL flag**: DEV-ONLY bypass of unlock requirement (confirmed).

### Git hygiene
- No git repo yet. `.gitignore` added preemptively (node_modules, logs, OS junk, any
  future exported save/progress files). Progression lives in localStorage → never in repo.

## Phases

### Audio — ambient hum fix  [DONE 2026-12]
- [x] Root cause: `Synth.startPad()` — two continuous 55 Hz / 82.5 Hz sine oscillators
      (gain 0.05) started on first game start and never stopped. Only continuous sound
      source in the synth; event-driven SFX unaffected.
- [x] Fix: removed pad nodes + `startPad`/`stopPad` methods from `src/audio/synth.js`;
      removed `synth.startPad()` call from `src/main.js`. Grep confirms zero dangling
      references; check-imports OK; 43/43 tests green.
- [ ] Browser confirmation that the hum is gone (fold into next browser session).

### Phase 0 — Food/crystal render bug fix  [DONE]
- [x] `buildProps` axis-stride decode bug fixed via `idxX/idxY/idxZ`; round-trip verified.

### Phase 1 — Arena Option B (explicit threading)  [DONE]
- [x] `src/sim/arena.js`; sim + view + gl threaded; dead globals removed; 43 tests green.

### Phase 2 — Zones + food economy  [DONE]
- [x] `src/sim/zones.js`; zone-scoped spawning + per-zone stock; hashState covers zoneStock.
- [x] food-economy 7/7; regressions green; replay determinism verified in all 3 modes.
- [x] ENV NOTE: sandbox Job Object kills processes > ~1s cumulative CPU — autopilot/replay
      test files probe-verified; run outside sandbox for fully green CI.

### Phase 3 — Keys & doors (ID matching)  [DONE]
- [x] `PICKUP_TUNING.key` (score 20, grow 0, weight 0 — never auto-spawns).
- [x] `createWorld` accepts `options.doors`; `state.doors` + `state.openDoors` (all closed).
- [x] Collision: `closedDoorAt` — death (normal) / bump (sandbox); ring phase does NOT tunnel.
- [x] Eating a key opens matching `doorId` doors; `{type:'key', keyId}` event.
- [x] Spawn guards refuse closed-door cells; `hashState` includes door state.
- [x] View: closed doors = amber blocks, keys = amber octahedra; scene threads door state.
- [x] Tests (test/doors.test.js, 8/8): kill/bump, ring non-tunnel, key match + N-way,
      wrong-key no-op, no spawns inside closed doors (170-tick sweep), doors+items replay
      byte-identical.

### Phase 4a — Level framework + items in sim  [DONE]
- [x] `src/sim/levels.js`: LEVEL1 + LEVEL2 descriptors `{ id, name, arena, zones, doors,
      walls, keys, items, spawn, goal, outcomes }` (frozen); `LEVELS`, `levelById`,
      `worldOptionsFor(level, extra)`.
- [x] `createWorld` options: `walls` (flattened to a Set), `keys`, `items`, `goal`, `spawn`,
      `inventory` (starting charges). Explicit placements override random spawns.
- [x] Goal evaluation at end of step(): `evalGoal`/`goalMet` (eat/reach/anyOf); `state.won =
      { via }` + `{type:'goal', via}` event. anyOf's own `via` tag wins when set.
- [x] `item` pickup kind: `itemId` carried, `{type:'item-got', itemId, cell}` event;
      `useItem(state, itemId)` arms shield, decrements inventory, `{type:'item'}` event;
      refused when empty/dead/already armed/unknown id.
- [x] Shield absorbs one lethal hit (wall/self/crystal/door) via `consumeShield()`, converts
      to the non-lethal fallback (bump/pass-through/shatter).
- [x] `hashState` covers shieldActive, inventory, goalEaten, won (replay-safe).
- [x] Replay: `recordItem(t, item)` + `{t, item}` log entries.
- [x] Shell wiring (main.js): level descriptors via `worldOptionsFor`, `levelclear` phase,
      `goal` → win card, Tab → `useItem('shield')`, `?level=N` dev flag, attract = L1 goal-free.
- [x] Tests (test/levels.test.js 9/9 + test/items.test.js 8/8): descriptor sanity, L2
      topology (wall+door partition, spawn in room A), eat/reach/anyOf goals, goal replay
      safety, L2 closed-door block → open-door escape win, key opens gate, item pickup,
      inventory seed, arm/decrement/double-arm refusal, shield absorbs wall + crystal,
      inventory+shield replay byte-identical.
- Note: replay.test.js TICKS now env-configurable (`REPLAY_TICKS`, default 500) so the
  suite runs inside the sandbox CPU cap; default coverage unchanged.

### Phase 4b — Level 1 item + Level 2 content  [SIM+VIEW DONE, POLISH PENDING]
- [x] Level 1 carries one SHIELD item pickup at (3,5,12) as tutorial content.
- [x] Level 2: 21×13×21 arena; interior wall at x=10 (full cross-section, slate blocks);
      3×3 amber door gate (y 5..7, z 9..11); key in room A; spawn in room A.
- [x] Zones room A / room B, 6 stock + 3 concurrent each; goal: reach room B → 'escape'.
- [x] View: interior walls render (slate `wallBlock`), item pickups mint-green,
      win card overlay (`overlay-levelclear`) with Next Level / Main Menu buttons.
- [x] Outcome map: L1 clear → level2 (+100 credits), L2 escape → null (+250 credits)
      (credits applied by the store in Phase 5a).
- [x] HUD inventory chip (held charges) + shield-active indicator.
- [ ] Autopilot sanity: scripted path reaches key, opens door, clears goal
      (covered by tests at sim level; browser E2E in Phase 5c).

### Phase 5a — Progression store  [DONE]
- [x] `src/progress.js`: versioned schema, load/save/reset, safe no-op when storage
      unavailable; injectable storage for tests. Settings keys stay separate
      (invertV/slowMode) — migration folded into "later" (they already persist).
- [x] Win → `bankWin`: bank level score (best-max), credits always grow, linear unlock.
- [x] Death → nothing banked; retry same level (fresh world/seed).
- [x] `globalScore` derived from bests; `creditItem` / `spendCredits` for currency.
- [x] Tests (test/progress.test.js, 11/11): round-trip, corrupt/version fallback,
      reset, banking rules, derived total, unlocks, spending refusal, storage failure.

### Phase 5b — Menus & win card  [DONE]
- [x] `levelclear` phase + win card: score + credits + Next Level / Main Menu; world
      keeps animating behind (ticks stop, render continues).
- [x] Game-over card: Retry same level / Main Menu buttons (+ Enter retries).
- [x] Main menu: Play, Level Select (unlocked only, per-level best shown), credits +
      global best readout, Restart Progress (two-step confirm, no window.confirm).
- [x] HUD: LEVEL indicator; BEST shows derived global total; SHIELD / SHIELD ON chips.
- [x] Item pickups credit the global inventory on pickup (persisted immediately).
- [ ] Story field surfaced — placeholder until narrative lands.

### Phase 5c — E2E verification  [DONE]
- [x] Browser: menu renders (unlocked-only level list), PLAY starts the game, HUD level
      indicator + global best update; win flow fired live (goal → levelclear → card).
- [x] Credits bug found + fixed: descriptors nest credits under `reward`, bankWin now
      reads both shapes (12/12 tests). Verified live: +100 banked + persisted.
- [x] Next Level button → L2 loads (264 walls, gate closed, spawn (4,6,10), HUD "The Gate").
- [x] Persistence across reload (unlocks survive); Restart Progress two-step confirm wipes
      store + rebuilds menu; replay hook works; zero page errors after reload.
- [ ] Note: hidden-tab rAF throttling makes tick-driven play slow in this sandbox; full
      manual playthrough still worth doing in a visible window.

### Phase 6 — Shared item art, shard fix, encyclopedia polish  [DONE]
- [x] `src/view/item-art.js` — single source of truth: per-kind spec (color/glow/
      shape) + `drawItemIcon()` (2D, encyclopedia) + `buildItemMesh()` (3D:
      extrude / torus / sphere / spiky-ball — the 2D silhouettes extruded to 3D).
- [x] `src/view/arena.js` — buildProps now renders every pickup via buildItemMesh;
      dead octahedron/crystal/tri3 helpers removed; ARCH_COLORS shared for doors/walls;
      unknown kinds warn once + fruit fallback (no more silent red-octahedron shard).
- [x] Shard bug fixed: dedicated cyan/white beacon art (was falling back to fruit red).
- [x] `src/view/scene.js` — particle PICKUP_RGB derived from ITEM_ART (auto-covers new kinds).
- [x] `src/ui/encyclopedia.js` — object entries draw via shared drawItemIcon;
      dpr-aware canvas re-fit on open + window resize; no scrollable sections.
- [x] `styles.css` — ency-grid: fluid auto-fit columns, clamp() text, no max-height/overflow.
- [x] `tools/probe-itemart.mjs` — coverage/geometry/icon/unknown-kind probe. Caught a real
      bug (tri() arg misuse in torus/sphere → NaN vertices); fixed and green.
- [x] Verified: check-imports OK; probe-itemart / probe-ency / probe-arch / probe-camera all
      allOK; browser: encyclopedia fits viewport with zero scrollables across all 4 tabs,
      crisp canvases; L2 world spawns fruit/key/shard in 42×26×42 arena; zero console errors.
- [ ] Note: shard beacon + translucent walls + countdown visuals still want a real-hardware
      look (hidden-tab rAF suspension here).

### RC5 — Canonical orientation kernel (hardened)  [DONE]
- [x] `src/sim/constants.js` — the TURN table is now documented as THE canonical
      orientation kernel (world-up-anchored, per-heading, stateless). The sim's
      interchange format is absolute direction indices; TravelFrame is display-only.
- [x] `src/sim/world.js` — new `applyHeading(state, absDirIdx)`: the sim's real command
      interface. Fail-fast contract: non-integer/out-of-range throws RangeError;
      reversal/straight/dead/full-buffer returns false. `turnBuffer` now stores raw
      absolute indices — relative names can never enter sim state. `applyIntent` is a
      2-line parse-only wrapper (TURN[state.dir][INTENT_INDEX[intent]] → applyHeading).
- [x] `src/sim/replay.js` — dual-format input logs: canonical `{t, dir}` and legacy
      `{t, intent}` both parse at the door; `recordDir()` added. Old logs replay
      byte-identically forever (proved: dual-format test, hashes match).
- [x] `src/main.js` — shell feeds the sim ABSOLUTE headings directly (`applyHeading`);
      `intentFor`/`TURN`/`INTENT_INDEX` removed from the hot path; inputLog records
      `{t, dir}`; virtualDir re-sync reads integer buffer entries. Reversal/straight
      rejection moved to the sim's contract (single enforcement point).
- [x] `tools/check-imports.js` — TravelFrame import allowlist (camera/scene/snake-body/
      main only). Empirically verified: clean tree passes; planted sim-side violation
      caught with exit 1.
- [x] `src/gl/frame.js` — docblock demoted to explicit display-only boundary note.
- [x] Tests: world.test.js 10/10 (new: applyHeading contract + wrapper equivalence);
      replay.test.js 5/5 (new: dual-format equivalence); constants 6/6; doors 8/8;
      items 8/8; levels 10/10; food-economy 7/7; slowdown 8/8; bfs 4/4; progress 12/12;
      rng 4/4; loop 6/6. check-imports OK; probe-camera allOK.
- [x] Browser-verified: live steering queues `[3, 4]` (numbers, not strings) into
      turnBuffer via the canonical path; zero console errors.
- [x] Fixed stale world.test.js bounds (hardcoded 15×10 arena → arena-relative
      assertions) — sandbox-wall test now proves the bump at x=29 in the 30-wide arena.

### Snake body twist  [DONE — 2026-12-09]
- [x] `tools/probe-body.mjs` — headless repro (L-path horizontal + vertical turn, alpha
      sweep). Proved BOTH root causes: (1) `buildCenterline` prepended the interpolated
      head IN FRONT of pts[0] — the head lies on the pts[0]–pts[1] segment, so the spline
      ran to pts[0] and folded back through the head (cusp: collapsed segments ~1e-15,
      tangent reversal dot −1, frame twist 177–180°, self-approach knots 0.30 < tube
      radius); (2) `rotationMinimizingFrames` transported the normal with a single
      Householder REFLECTION (I − 2vvᵀ/v·v), which reverses orientation and flips the
      normal's in-plane component ~180° even for a 2.5° tangent change — adjacent tube
      rings counter-rotated (the visible twist).
- [x] `src/view/snake-body.js` — head point now REPLACES pts[0] as first control point
      (the turn lives at pts[1], which the spline still rounds); coincident points
      deduped (alpha=0 puts head exactly on pts[1]); centripetal CR + arc-length
      resampling at SEGMENTS_PER_CELL/cell keeps ring density and trail extent identical;
      frame transport rewritten as Rodrigues minimal-rotation (tPrev→tCur) with
      antiparallel fallback + Gram-Schmidt insurance; zero-tangent guard carries the
      previous tangent.
- [x] `src/gl/math3d.js` — new `catmullRom3D` (centripetal, chord-length α=0.5, Barry-
      Goldman pyramidal form). Scalar `catmullRom` export preserved (unused now).
- [x] Probe green: minSegLen 0.23+, minTangentDot 0.54+, maxTwist 47–57° (real corner
      curvature, not flips), minSelfApproach 1.5+ (tube diameter 0.84). Tube mesh finite
      at all alphas via real MeshBuilder. 108/108 tests, check-imports + check-shaders
      green, probe-camera allOK.

### Tutorial realm + realm-grouped level select  [DONE — 2026-12-09]
- [x] Realm grouping: `REALMS` (levels.js) groups levels — tutorial → the void
      → crystal. Level select is **paged by realm** (one realm per page, ‹ › +
      counter); a realm with nothing unlocked shows "??? — LOCKED". Label is
      **realm** (not "world") to avoid colliding with sim `createWorld`/`WorldState`.
- [x] 9 levels, linear chain: TUT1–TUT6 (tutorial), VOID1 (validation),
      LEVEL1–LEVEL2 (crystal). Fresh-store default unlock is `tut1`.
- [x] Save migration v1 → v2 (progress.js): pre-tutorial-realm stores unlock
      mid-chain (e.g. ['level1','level2']), which left the new front levels
      unreachable (whole realms rendered "??? — LOCKED"). loadProgress now
      prepends the chain head to old unlock lists; bests/credits/inventory
      carry over untouched. Regression-tested in test/progress.test.js.
- [x] Tutorial wall taxonomy (one idea per level): L1 empty box (eat fruit),
      L2 stop-wall ring (containment), L3 kill walls (detour), L4 crystal
      curtain (ring phase required), L5 stop-wall pillars (recovery under speed),
      L6 vault gate (key + door + shard).
- [x] Engine additions — all replay-safe (frozen descriptor data, hashState
      unchanged): `options.body` (explicit starting body — TUT2's looped snake),
      `options.crystals` (explicit placements — TUT3 cluster, TUT4 curtain, goal
      beacons), `options.pickups` (explicit `{kind,x,y,z}` — TUT4 ring, TUT5
      chill), `crystalSpawn: false` (suppresses auto crystal spawn; replay-safe
      since hashState never included nextCrystalTick), and the `reachCrystal`
      goal (head entering the goal crystal cell wins; the beacon crystal is safe
      pass-through — not food, not hazard).
- [x] Level helpers: `buildTutLoopBody` (connected rectangle chain),
      `buildStopRing` (4 planar groups), `buildTutCurtain` (full x-plane),
      `buildTutPillarWalls` (full-height x-axis panels), `buildVaultWall` /
      `buildVaultDoor`.
- [x] Playability verified: TUT4 straight-line win with ring (head reaches the
      beacon), death without it (curtain kills, cause=crystal); TUT5 constructs
      (70 wall cells, 1 crystal, chill placed, reachCrystal goal).
- [x] Tests: levels.test.js 15/15 (realm grouping, tutorial assertions, explicit
      body/crystals, reachCrystal goal). Full suite 142/142, check green.

### Realm-paged level select + per-realm backgrounds  [DONE — 2026-12-10]
- [x] Level select reworked from a flat realm-header list into encyclopedia-style
      **pagination**: one realm per page with ‹ › arrows + a page counter
      (`renderLevelsPage` in main.js). Opens on the Tutorial page (page 0),
      matching the encyclopedia's reset-to-page-0 behaviour.
- [x] Per-realm translucent background: `#overlay-levels[data-realm]` drives a
      single `--realm-tint` custom property per realm (styles.css) — placeholder
      tints (tutorial amber / void violet / crystal cyan) ready to be swapped for
      the real realm art. The overlay's `data-realm` attribute is set on each page
      render.
- [x] Build stamp on the title screen (`BUILD 2026.12.10 · realm-pages`) — a
      stale-cache debugging aid so it's obvious which build the browser runs.
- [x] Verified in-browser with a migrated v1 save: LEVELS opens on Tutorial with
      First Light playable; paging to The Void ("??? — LOCKED") and Crystal (both
      levels + BEST scores); end-clamp and back-navigation work; clicking First
      Light starts the run (phase countdown, levelId tut1).

### Procedural music system  [DONE — 2026-12-10]
- [x] `src/audio/music.js`: 12 seamless loops across 6 moods (drift, pulse,
      drive, void, crystal, neon — 2 tracks each), all oscillator-synthesized
      at runtime. Zero assets, zero dependencies, shell-side only.
- [x] Lookahead scheduler (25 ms timer, ~120 ms window against the
      AudioContext clock): gapless, drift-free loops; patterns resolve to the
      tonic at the loop point. Voices: pad, bass (6 styles), lead (5 styles),
      optional percussion (kick/hat).
- [x] Signal path: voices → trackGain (per-track fade = instant switching)
      → bus (music level + duck) → synth.master (global mute still works).
- [x] Settings: MUSIC row in Settings = native scrollable dropdown
      (OFF + SONG 1…12, literal labels until real names land) **plus ◀ ▶
      cycle buttons** (same selection path, wraps over all 13 states) —
      both navigation routes from the spec are implemented. Persisted as
      `serpentine.musicTrack`. Selecting a track unlocks audio immediately
      (the change/click event is a user gesture) — mouse-only players included.
- [x] Ducking: music ducks 0.22 → 0.085 while playing/countdown (frame
      callback hook, no-op when unchanged); full level in menus/pause/cards.
- [x] Diagnostics: `__serpentine.music` exposed (dev hook).
- [x] Tests: music.test.js 6/6 (track/mood table integrity, inert pre-gesture
      behavior, id validation). Full suite 148/148, check green.
- [x] Browser-verified: dropdown renders, selection persists + restores on
      reload, trusted-gesture unlock (ctx running), scheduler loops, duck
      ramp 0.22→0.085→0.22, mid-playback track switch. (Gameplay-duck hook
      not observable in hidden-tab testing — rAF throttled; hook line +
      phase transitions verified in code.)

### Zone-driven spawning (lottery burned)  [DONE — 2026-12-10]
- [x] **The global `pickKind` weighted lottery is GONE.** A pickup kind now appears in a
      level ONLY if that level declares a zone for it. Fruit-only zones can never contaminate
      with power-ups — the original complaint (power-ups leaking into the tutorial) is fixed
      at the source and regression-tested.
- [x] `src/sim/zones.js` generalized: `makeZone` accepts `kind` (validated against
      `PICKUP_KINDS`) + `weight` (>=1). `fruitCountIn` → `kindCountIn` (uses `zone.kind`).
      New `zoneAtKind(zones, kind, x, y, z)` finds the kind-matching zone for a cell.
- [x] `src/sim/world.js` `spawnPickup` rewritten rule-driven: eligible zones → weighted pick
      by `z.weight` → `findZoneCell` → `kind: zone.kind`. Eat path charges stock via
      `zoneAtKind` (kind-matching) and only increments `goalEaten` for `kind === 'fruit'`.
- [x] `src/sim/constants.js`: `PICKUP_TUNING` stripped of all `weight` fields (spawn rules
      now live exclusively on zones); only `{score, grow}` per kind remain.
- [x] LEVEL1 (classic crystal arena) now declares its power-ups explicitly: a fruit-dominant
      base zone (weight 6) + ring/chill/golden/prism zones (weight 1, bounded stock, one
      on-map each). Tune freely — remove a zone to drop that power-up.
- [x] Tests: food-economy.test.js rewritten (11 tests — no-lottery guarantee, kind-matched
      stock, fruit-zone ring neutrality, weighted selection, makeZone validation). New
      levels.test.js purity guard: every tutorial realm zone must be `kind: 'fruit'`.
      Full suite 155/155, check green.

### Later (agreed direction, not scheduled)
- Shop UI (spend credits on upgrades/items) — store + currency ready, UI deferred.
- Narrative/story content per level (field reserved now).
- RC4 — camera up-vector smoothing (user-hold).

### Roomed levels — every arena divided into connected rooms  [DONE — 2026-12-10]
- [x] Every level now has room structure. Added `buildRoomPartition(arena, x,
      holeY=5, holeZ=5)` (levels.js): a full x-plane stop-wall with a centred
      doorway hole, splitting the arena into two connected chambers linked by
      the opening. Stop-wall hazard = recoverable bump+pin, never death.
- [x] Applied: TUT1 (x=10), TUT2 (x=10, alongside the stop-ring), TUT3 (x=10),
      TUT5 (x=10, alongside the pillars), VOID1 (x=12), LEVEL1 (x=15). Levels
      that already had room architecture stay as-is: TUT4 (crystal curtain),
      TUT6 (vault wall + door), LEVEL2 (gate wall + door).
- [x] Block distance respected: partitions sit at the arena midpoint (far from
      the shell), so the SHELL_PROX=3 proximity grid never overlaps a wall.
- [x] Fruit-only tutorial purity preserved: partitions add walls, not zones;
      every tutorial zone stays `kind: 'fruit'` (regression test still green).
- [x] Verified: 155/155 tests pass, `npm run check` green, probe-itemart +
      probe-ency allOK. Encyclopedia and game both consume `item-art.js`, so
      the shared-source normal fix (59b069c) already makes them render
      identically — no encyclopedia.js change needed.

## Developer mode — 5-tap unlock in Settings [DONE — 2026-12-11]

Android build-number style: 5 quick taps/clicks/presses (≤1.5 s apart) on the
SETTINGS title in the Settings overlay toggles `progress.dev`. While on, every
level shows fully (name + playable, no "???" masking) in the realm-paged level
select and an amber **DEV** badge appears in the HUD telemetry strip. The flag
lives inside `serpentine.progress` (additive field, VERSION stays 2 — old saves
load with `dev:false`), so RESTART PROGRESS clears it for free. Keyboard: the
title is focusable; Enter/Space count as taps. Reserved as the home for future
dev-only features. 2 new progress tests (157/157 green, check green).

## Music track full names — picker generated from TRACKS [DONE — 2026-12-11]

Every track in `music.js` gained a `name` field (Slow Tide, Amber Drift, Clean
Run, Steady Signal, Tight Corridors, Combo Chain, The Blank, Nowhere To Go,
Light On Its Feet, Classic Arena, Cabinet Glow, High-Score Chase — drawn from
the existing mood comments). The MUSIC dropdown is now **generated from
`TRACKS` at boot** in `main.js` ("7 · THE BLANK"); the hardcoded SONG 1–12
options were removed from `index.html` — single source of truth, no label
drift. ◀ ▶ cycle buttons unchanged (same selection path, same 13 states).
New test: every track has a unique, non-empty full name (7/7 music green).


## Tutorial polish — asset folders + steering consistency  [DONE — 2026-12-15]

Finishes the tutorial-polish plan (items 0–5 landed earlier: TUT1–TUT6 geometry
defects, sealed/enclosed rooms, exit shards, `allOf` goal, `validateGoal`
fail-fast, `reachCrystal` removal, TUT6 vault east-face cap).

- [x] **Item 6 — per-entity asset folders (full isolation).** Each entity now
      lives in `src/defs/<entity>/` — `def.js` (metadata, `export const def`)
      plus optional `art.js` (`itemArt` / `archColor`). 15 entity folders.
      `tools/gen-registry.mjs` scans the folders and assembles `index.js`
      (`ENTITY_DEFS` + `ITEM_ART` + `ARCH_COLORS` + `ENCY_CATEGORIES`).
      `src/view/item-art.js` is now the drawing engine only — zero entity data,
      no `defs/` → `view/` inversion; shared canvas helpers moved to
      `src/defs/_primitives.js`. Browser-verified: encyclopedia renders every
      category (PICKUPS over 2 pages + live preview, PROGRESSION), 9/9 item
      kinds, no console errors.
- [x] **Item 7 — steering/turning consistency.** `applyHeading` / `applyIntent`
      now validate and resolve against the *projected* heading (the `turnBuffer`
      tail, else `state.dir`) instead of `state.dir` — fixes the dropped U-turn
      2nd quarter and chained S-curve turns. Buffer overflow now *replaces the
      last queued turn* (re-validated against the new tail) instead of dropping
      the press. `TURN_BUFFER_MAX` 2 → 3. Keyboard direction keys pass through
      OS auto-repeat; the touch d-pad gains hold-to-rotate (190 ms repeat while
      held). `turnBuffer` is already hashed in `hashState`, so all of it is
      replay-safe by construction. 5 new world tests (U-turn, S-curve,
      empty-buffer reversal, replace-last cap, applyIntent chaining). Full suite
      171/171, `npm run check` green.
- [x] **Playtest fixes 2026-12-15** (user feedback: "closed room around slow waters and
      the vault; walls aren't meant to be killing besides the pillars") — TUT5 (Slow
      Waters) and TUT6 (The Vault) now sit inside sealed `buildTutRoom` enclosures
      (floor + ceiling + 4 sides — no flying out, no accidental bounds deaths). Lethality
      rebalanced: room/vault walls are `hazard:'stop'` (bump+pin); closed doors bump+pin
      like stop walls in every mode and never spend the shield (`world.js` step: `hitsDoor`
      short-circuits before `consumeShield`); the only KILL walls left in the tutorial are
      TUT5's 8 pillars (trimmed to the room interior, y 1..12). TUT6's arena room (inset 0)
      caps the vault east side — sealed under wrap too, door the only way in; the separate
      east-face panel is gone. Geometry trimmed so every cell keeps exactly one owner
      (pillars/vault walls y 1..a.y-2; room floor/ceiling own the boundary planes). Spawn/
      key/shard/fruit-zone positions moved inside the new rooms; 4 door tests + LEVEL2 flow
      test updated to bump+pin semantics; new TUT5/TUT6 sealed-room + lethality test. Full
      suite 172/172, `npm run check` green.

## TUT7 crystal scatter + pause MAIN MENU + slowdown access removed  [DONE — 2026-12-20]
- [x] TUT7 Flatland: 18 kill-crystals scattered across all four regions (west field,
      corridors A–B / B–C, east field) — none on walls, gaps, spawn, body, or shard.
      Clear path is flood-tested: `bfs.isFree` blocks crystal cells, so the shard-
      reachability test proves a clean route with every crystal in place. Slalom gaps
      asserted fully open (14/14). Card copy: "mind the crystals".
- [x] Pause menu: MAIN MENU button (real `<button>`, touch-compatible) → `toAttract()`
      full teardown, same path as the game-over MENU button.
- [x] Slowdown input access removed: Space binding (controls.js keydown/keyup), SLOW
      touch button, and both SLOWDOWN settings rows gone. Mechanism (`applySlow`/
      `isSlowOn`/`slowMode` persistence/`setSnakeDiv`) stays dormant and unreachable;
      Space is now a plain confirm key (Enter/Space both confirm outside play).
      AGENTS.md golden rule 9 + decisions log updated.

## Open questions
(none — all resolved; caps deferred by design)