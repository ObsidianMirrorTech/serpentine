# Serpentine — Agent & Developer Guide

3D Snake in plain ESM JavaScript + WebGL2. **Zero runtime dependencies, no build
step** — modules are served as-is. This file is the onboarding manual: architecture,
invariants, commands, and the decisions log. If a section grows too large, split it
into `docs/<topic>.md` and leave a one-line pointer here (do not let this file bloat).

Work log / phase history lives in **`TODO.md`** — read it for current state.

## Architecture map

| Path | Owns | Must never |
|---|---|---|
| `src/sim/` | Pure game logic: `world.js` (state, collision, goals), `arena.js` (torus dims + idx helpers), `walls.js` (2D wall panels + safe/stop/kill resolution), `levels.js` (level descriptors + realm grouping), `zones.js`, `bfs.js`, `autopilot.js`, `replay.js`, `rng.js`, `constants.js`, `seams.js` | import anything from `view/`, `ui/`, `gl/`, DOM, or `localStorage` |
| `src/gl/` | WebGL plumbing: `frame.js` (TravelFrame), `camera.js` (PathCamera), `shaders.js`, `math3d.js`, `glutil.js` | mutate sim state |
| `src/view/` | Rendering: `scene.js` (frame driver target), `arena.js` (geometry builders), `snake-body.js`, `item-art.js` (item art ENGINE — draws from per-entity art data), `ghost.js` (occlusion ghosting kernel), `shell.js` (shell proximity wire-grid), `particles.js` | touch sim state (read-only ok) |
| `src/ui/` | DOM overlays: `main.js`-facing `overlays.js`, `hud.js`, `controls.js`, `encyclopedia.js`, `card.js` (modal card deck), `briefings.js` (registry + seen-state + triggers) | import sim internals beyond public API |
| `src/defs/` | Entity registry: **one folder per entity** (`<entity>/def.js` + optional `<entity>/art.js`) + shared `_preview.js`/`_primitives.js` helpers. `index.js` is **generated** (assembles `ENTITY_DEFS` + `ITEM_ART` + `ARCH_COLORS`) — never hand-edit | hand-edit `index.js` (run the generator instead); entity data outside the entity's folder |
| `src/audio/` | `synth.js` (WebAudio synth), `music.js` (procedural 12-track music engine + lookahead scheduler) | — |
| `src/progress.js` | Shell-side localStorage persistence (`serpentine.progress`) | be imported by sim |
| `src/main.js` | The **shell**: phases (attract/countdown/playing/paused/gameover/levelclear), menus, settings, HUD wiring | put game rules here |
| `src/loop.js` | Fixed-tick loop with injected time | — |
| `tools/` | Checks, probes, dev server, registry generator (all runnable with plain `node`) | — |
| `test/` | `node:test` suites, one file per concern | — |

Shell phases: `attract → countdown → playing ⇄ paused → gameover | levelclear`.
The shell owns everything cosmetic/mechanical *around* the sim: countdown, settings,
menus, scoring, persistence. The sim owns everything that must be replay-deterministic.

## Golden rules (breaking these breaks the game silently)

1. **Sim purity.** `src/sim/` imports nothing outside `src/sim/`. Enforced by
   `npm run check` (`tools/check-imports.js`). Violating this breaks replay
   determinism and headless tests.
2. **Replay determinism.** Same seed + same input log ⇒ byte-identical state.
   `hashState` (in `sim/rng.js`) includes `pinned` and `collected`. Any new sim
   state that affects behavior must join the hash. `runReplay` accepts legacy
   `{t, intent}` and canonical `{t, dir}` entries; it needs an explicit
   `maxTicks` for immortal/pinned worlds.
3. **Canonical orientation (RC5).** The sim's only turn language is an absolute
   direction index via `applyHeading(state, absIdx)` — fail-fast `RangeError` on
   bad input. Relative intent names never cross the sim boundary. `TravelFrame`
   is display-only: only `camera.js`, `scene.js`, `snake-body.js`, `main.js` may
   import `gl/frame.js`.
4. **Walls are panels; default outcome is kill.** Walls are 2D *panels* —
   groups of cells sharing one fixed coordinate on a declared `axis`, joined to
   cells by `state.cellPanel` (built once at world creation from frozen
   descriptor data → replay-safe by construction; legacy axis-less descriptors
   get auto-detected panels via `sim/walls.js`). Per-cell outcome resolves
   **safe / stop / kill**: per-block zone > per-group flag (`hazard`, or legacy
   `lethal`) > per-level `hazardPolicy` (unlabeled groups only) > default
   'kill'. `safe` walls are pass-through (not solid); `stop` walls bump+pin in
   every mode (no shield spent). Doors are unaffected by wall flags.
5. **View-only features stay view-only.** Ghosting, countdown, camera smoothing,
   settings toggles must never touch sim state or the replay log.
   **Ghost rule (LOCKED + implemented 2026-12-09):** ghosting is whole-panel,
   gated on panel orientation — only panels whose plane is perpendicular to the
   front/back (travel) axis or the up/down axis may ghost; **side-axis panels
   never ghost, ever.** An eligible panel dissolves as a sheet once any cell
   enters the behind-and-above wedge (panel-level hysteresis); contact
   protection stays per-cell; the per-cell wedge remains the fallback for
   panel-less geometry. This kills the ragged per-cube cutouts on side walls.
6. **Registry mirrors tuning, never owns it.** `src/defs/*/def.js` read
   `PICKUP_TUNING`/`TUNING` for display stats; sim exports stay untouched. After
   adding an entity folder, run `node tools/gen-registry.mjs`.
7. **Entity art lives in the entity's folder.** Each entity's appearance data is
   `src/defs/<entity>/art.js` (`itemArt` for pickups, `archColor` for interior
   architecture); the generated `index.js` assembles `ITEM_ART`/`ARCH_COLORS`.
   `src/view/item-art.js` is the drawing ENGINE (`drawItemIcon`,
   `buildItemMesh`) and re-exports the tables — encyclopedia and 3D meshes both
   derive from it. Unknown pickup kinds warn once and fall back to fruit color.
8. **Split-pool currency.** Global score is the derived sum of per-level bests
   (never stored separately); credits are a separate pool. Score banks only on
   level completion (`state.won`) — dying discards the run's points. Credits are
   read from `outcome.reward.credits` (nested under `reward`).
9. **Slowdown is snake-local.** Per-entity tick divider (`SLOWDOWN_DIV`), never a
   global clock change. **Input access removed 2026-12-20:** no key or on-screen
   button triggers slow anymore — the mechanism (`applySlow`/`isSlowOn`/`slowMode`
   persistence) stays dormant and unreachable; re-enabling = re-add an input path.
10. **Arena options are frozen per world.** Rules (wall lethality, starvation,
    self-collision) are fixed at world creation — replay-safe by construction.
11. **Spawning is zone-driven; the global lottery is dead.** A pickup kind appears in a
    level only if that level declares a zone for it (`src/sim/zones.js`); each zone owns
    `kind`/`weight`/`concurrent`/`stock`. Never reintroduce a global `pickKind`-style
    lottery — tutorial levels must stay fruit-only (regression-tested in levels.test.js).

## Commands

```
npm test                 # node --test (all suites)
npm run check            # check-imports (sim purity) + check-shaders
npm start                # dev server on 0.0.0.0, prints LAN URL (tools/serve.js)
npm run play             # same, opens browser
npm run diag             # browser diagnostics helper

node test/<name>.test.js       # single suite (e.g. node test/ghost.test.js)
REPLAY_TICKS=15 node test/replay.test.js   # sandbox-friendly replay budget
node tools/gen-registry.mjs    # regenerate src/defs/index.js (validates defs)
node tools/probe-camera.mjs    # each probe prints JSON with allOK:true
node tools/probe-arch.mjs      # also: probe-ency, probe-itemart, probe-walls
```

- Diagnostics hook: `globalThis.__serpentine` in the browser (phase, state, scene,
  inputLog, levelId, progress, replay(), level()). Dev-only URL flag `?level=N`
  bypasses the unlock chain. In-game dev mode: 5 quick taps on the SETTINGS
  title toggles `progress.dev` (unlocks every level in the menu + HUD DEV
  badge); RESTART PROGRESS clears it.
- Settings persistence keys: `serpentine.invertV`, `serpentine.slowMode`,
  `serpentine.ghostMode`, `serpentine.floorGrid`, `serpentine.musicTrack`,
  plus `serpentine.progress` (progress store).
- Known environment quirks: autopilot/replay suites can exceed sandbox CPU caps
  (use `REPLAY_TICKS=15`); run them on real hardware for full budgets.

## Decisions log (do not re-litigate without new evidence)

**Camera & framing**
- Aspect-aware FOV is a *continuous formula* (`H_MIN=33°`, `MAX_V_HALF=46°` policy
  bounds in `gl/camera.js`), not per-device presets. Desktop stays bit-identical.
- Camera is deterministic and grid-snapped with constant motion. **Rejected:**
  camera pull-in (motion sickness, blocks map); half-height walls (choppy, visual
  stress); x-ray snake (rooms too small to see inside anyway).

**Occlusion ghosting** (`src/view/ghost.js`, view-only)
- **Travel-axis wedge rule** (locked 2026-12-09, supersedes the 2026-12-08
  camera-axis plane): a cell ghosts iff it is BOTH behind the head along the
  direction of travel AND above it along the carried `TravelFrame` up axis —
  the behind-and-above wedge. That wedge is exactly where the follow camera
  (behind-and-above, `eye = head − fwd·dist + up·height`) can be occluded, so
  ghosting it un-hides the snake without ever touching a wall ahead. Travel-
  relative (not camera-axis) ⇒ the cut is grid-aligned and lag-free, and vertical
  motion is identical to horizontal ("behind" is always −fwd, "above" always +up).
  **Rejected:** camera-axis plane (delayed + angled cut, camera lags the head);
  behind-OR-above (ghosts forward-above walls, breaks forward opacity).
- **Whole-panel ghosting, orientation-gated** (locked + implemented 2026-12-09):
  a panel ghosts as a sheet only if its plane is perpendicular to the travel or
  up axis; **side-axis panels never ghost** (kills the ragged per-cube cutouts).
  Panel-level hysteresis (any cell in wedge → sheet; none past deadband → solid);
  contact protection stays per-cell; the per-cell wedge remains the fallback for
  panel-less geometry. The 5×5 door opening in Level 2 stays readable (hole
  cells are absent from the wall set — regression-tested in `test/ghost.test.js`).
- Contact protection: head cell + 26 neighbours never ghost. Hysteresis
  (`GHOST_BEHIND=0.5` / `GHOST_ABOVE=0.5` enter, `GHOST_EXIT=0.10` exit) +
  easing (`GHOST_TAU=0.08s`, small because nothing chases a lagging camera)
  prevent flicker. Two render modes: `wire` lattice (default) and `alpha`,
  toggled in Settings, persisted.
- **Shell is an invisible mechanism** (done): the arena box is pure collision/wrap
  topology — no panels, no lattice. The *visible* boundary is wall cells ("line it
  with walls"), and a proximity wire-grid (`src/view/shell.js`, fades in within 3
  cells, never full opacity) is the boundary cue. A boundary hit is a distinct
  `'bounds'` death cause that shields do NOT absorb (unavoidable); sandbox is
  stop+pin, wrapped has no boundary.
- **Level design: oversize the shell.** When designing a level, keep the shell
  sufficiently OUTSIDE the furthest wall dimensions so a snake hugging the visible
  wall boundary never accidentally triggers the boundary grid/death. The visible
  walls are the real edge; the shell is a safety-net backstop.
- **Flat levels sit ON their floor (locked 2026-12-20).** The floor panel is the
  arena bottom boundary (y=0); a planar level's snake plane is one cell above it
  (y=1, rim at the same plane) — never an empty air row under the snake. Camera
  clearance (`PLANAR_ARENA_CLEARANCE`, levels.js) is measured above the snake's
  plane, not above the floor.
- **Floor grid is a spatial reference, not the shell.** Faint per-cell lines
  (alpha 0.09), toggle-able in Settings (`scene.floorGrid`, persisted as
  `serpentine.floorGrid`).

**Game rules & progression**
- Hybrid win detection: sim detects completion, shell executes the outcome.
- Declarative goals: `eat` / `reach` / `collect` / `reachCrystal` / `anyOf`.
- Starvation OFF: hunger clock keeps running (score-modifier hook reserved) but
  tail shedding is disabled — the body never unnaturally disappears.
- Self-collision ON by default: the snake dies on its own body; disable with
  `rules.selfCollision: false` for pass-through (ring/sandbox behavior).
- Shield fix is a "pinned" latch in sim state (deterministic, replay-safe).
- Countdown is shell-side only (800ms per digit, GO at 2400ms); it accepts
  pre-steering, logged at tick 0.
- **Spawning is zone-driven** (lottery burned 2026-12-10): a kind appears only if a zone
  declares it; stock is charged to the kind-matching zone (`zoneAtKind`); the tutorial
  realm is fruit-only. `PICKUP_TUNING` holds `{score, grow}` only — spawn rules live on zones.
- **Walls bump, doors gate; only pillars kill** (locked 2026-12-15 playtest directive):
  room/vault walls are `hazard:'stop'` (bump+pin, never kill); closed doors bump+pin like
  stop walls in every mode and never spend the shield. The only KILL walls in the tutorial
  are TUT5's pillars. TUT5/TUT6 are sealed `buildTutRoom` enclosures (floor+ceiling — no
  flying out, no bounds deaths); TUT6's arena room (inset 0) caps the vault east side, so
  the door is the only way in under every mode, wrap included.
- **Slowdown input access removed** (2026-12-20): Space binding, SLOW touch button,
  and SLOWDOWN settings rows are gone — slow is unreachable by any input. The
  mechanism (`applySlow`/`isSlowOn`/`slowMode` persistence/`setSnakeDiv`) stays
  dormant for a future re-bind; Space is now a plain confirm key (Enter/Space both
  confirm outside play, as before). Pause menu gained a MAIN MENU button.

**UI/UX**
- Main menu is a vertical stack, controller/keyboard-friendly, **no PLAY button**
  (LEVELS is the primary action; Enter/Space confirms the highest unlocked level,
  but never while a submenu is open).
- RESTART PROGRESS lives inside Settings (two-step confirm, not `window.confirm`).
- Encyclopedia: grouped by display fit, live-animated previews, arrow pagination
  (‹ ›), never scrolls (auto-fits viewport).
- Entity registry: one folder per entity in `src/defs/` (def.js + optional art.js) + generator script
  (zero-touch automation). Registry mirrors tuning (safer, smaller blast radius).
- Level select is **paged by realm** (`REALMS` in `levels.js`), encyclopedia-style:
  one realm per page with ‹ › arrows + a page counter, opening on the Tutorial
  page. A realm with nothing unlocked shows "??? — LOCKED". Each page carries a
  translucent per-realm background tint (`#overlay-levels[data-realm]` →
  `--realm-tint` in `styles.css`). Label is **realm** (not "world") to avoid sim
  `createWorld`/`WorldState` terminology collision.
- **Touch compatibility is mandatory (locked 2026-12-17):** every edit,
  control, and interface must be touch-compatible — all cards ship with
  built-in tappable button(s) (real DOM `<button>`s; tap fires click natively),
  and keyboard-only interaction is never acceptable. Keyboard is an additional
  path, not the only one.

**Cards, briefings & triggers** (`src/ui/card.js` + `src/ui/briefings.js` — deep-dive `docs/cards.md`)
- Universal modal card system (locked 2026-12-17): one `CardDeck` for briefings,
  dialogue, confirmations, and data-driven trigger cards. **Death is not
  special-cased** — the whole event batch is offered to a trigger registry at a
  single chokepoint in `main.js` before default handling; `intercept:'replace'`
  suppresses defaults, `'before'` shows the card beneath them.
- Triggers are **data, never code paths**: `{when:{event?,…matchers}, repeat,
  unless:{seen}, scope, card, intercept}`. A new hook = a new matcher field in
  `triggerMatches`, never new plumbing. `repeat:'once'|'always'|'scoped'` +
  generic scoped seen-keys (`isSeen`/`markSeen`/`resetSeen`/`resetScope`,
  `serpentine.briefingsSeen`) — menus, mechanics, and scripts are equal consumers.
- `BRIEFINGS` ships **empty-ready** (mechanism only, no copy): a level without a
  card skips to the countdown. The `briefing` phase freezes the sim (joins
  `simFrozen` + frame guard + music duck). CardDeck listens in the **capture**
  phase so `stopPropagation` beats `controls.js`'s bubble-phase window listener —
  modal exclusion (card > pause > gameover/levelclear) is airtight for real input.
  View/shell-only (golden rule 5).

**Audio** (`src/audio/`, shell-side)
- Music is fully procedural (`music.js`): 12 loops / 6 moods (drift, pulse,
  drive, void, crystal, neon), lookahead scheduler against the AudioContext
  clock (gapless, drift-free), routed under `synth.master` so global mute
  still works. Selection persists as `serpentine.musicTrack`; gameplay ducking
  (0.22 → 0.085 while playing/countdown). Pickable two ways: scrollable
  dropdown **and** ◀ ▶ cycle buttons (same selection path, wraps over all 13
  states). Track labels are generated from `TRACKS[].name` in main.js (single
  source of truth) — e.g. "7 · THE BLANK"; no hardcoded SONG N text.

## Current state & open work

Read **`TODO.md`** for the authoritative running log. As of this writing:
- Done: Phases 0–6, RC1–RC5, Phases A–E, camera aspect fix, ghosting (kernel +
  render + settings toggle + persistence), settings submenu wiring, shell-rendering
  removal (invisible shell + proximity wire-grid + floor-grid toggle), snake body
  twist fix, **panel walls** (`sim/walls.js` + three-way safe/stop/kill hierarchy
  + whole-panel ghost rule), **tutorial realm** (realm-grouped level select,
  TUT1–TUT6 + VOID1 + LEVEL1–LEVEL2, explicit body/crystals/pickups, `reachCrystal`
  goal, `crystalSpawn` suppression), **procedural music** (`audio/music.js` —
  12 tracks / 6 moods, lookahead scheduler, MUSIC dropdown, gameplay ducking),
  **per-level geometry** (`levels.js` — every level now has a distinct layout
  over varied arena dimensions: open box, stop-ring, pillar cluster, crystal
  curtain, pillar maze, vault room, cross-partition rooms — via `buildStopRing`
  / `buildTutPillarWalls` / `buildTutCurtain` / `buildVault*` /
  `buildRoomPartition*` helpers — replacing the shared arena + repeated
  single-partition template that made every level look identical),
  **universal card system** (`ui/card.js` + `ui/briefings.js`: modal deck +
  interceptor trigger registry + scoped seen-state + `briefing` phase; deep-dive
  `docs/cards.md`), **planar 2D level** (TUT7 Flatland: `rules.planar` frozen per
  world, pitch dropped in `applyHeading` + `bfs.eachNeighbor`, replay
  byte-identical).
- Open: Shop UI (credits have no sink yet), narrative/story field, real-device
  mobile camera testing.

## Maintaining this file

- Keep it under ~250 lines. New deep-dives go to `docs/<topic>.md` with a pointer
  here.
- Every settled decision worth remembering gets one line in the decisions log.
- Update `TODO.md` as work lands; update this file when an invariant or command
  changes.