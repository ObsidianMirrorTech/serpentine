/**
 * Serpentine entry point: wires sim, loop, renderer, audio and UI together.
 * States: attract (autopilot demo) → playing → paused / gameover / levelclear.
 * URL params: ?wrapped and ?sandbox are bare flags; ?seed=N fixes the RNG;
 * ?level=N (dev-only) picks the level descriptor directly.
 * @module main
 */

import { createWorld, step, applyIntent, applyHeading, currentTickMs, levelOf, setSnakeDiv, useItem } from './sim/world.js';
import { TUNING, DIRS } from './sim/constants.js';
import { LEVELS, REALMS, levelById, worldOptionsFor } from './sim/levels.js';
import {
  loadProgress, saveProgress, resetProgress, globalScore, isUnlocked,
  bankWin, creditItem,
} from './progress.js';
import { autopilotIntent } from './sim/autopilot.js';
import { runReplay } from './sim/replay.js';
import { createLoop } from './loop.js';
import { Scene } from './view/scene.js';
import { TravelFrame } from './gl/frame.js';
import { Synth } from './audio/synth.js';
import { MusicEngine, TRACKS } from './audio/music.js';
import { Hud } from './ui/hud.js';
import { Overlays, DEATH_TEXT } from './ui/overlays.js';
import { attachControls, attachTouchButtons } from './ui/controls.js';
import { Encyclopedia } from './ui/encyclopedia.js';
import { CardDeck } from './ui/card.js';
import { BarDeck } from './ui/bars.js';
import {
  briefingFor, isSeen, markSeen, resetSeen, resetScope, loadSeen,
  resolveTrigger, registerTrigger, TRIGGERS,
} from './ui/briefings.js';

const CAM_MODES = ['follow', 'world', 'body'];

// Tongue-flicker clock value used while the sim is frozen: (600 % 1100)/1100
// ≈ 0.55 — past the 0.22 flicker window, so the tongue stays sheathed.
const FROZEN_HEAD_MS = 600;

function readFlags() {
  const q = new URLSearchParams(globalThis.location?.search ?? '');
  const seedParam = Number(q.get('seed'));
  return {
    wrapped: q.has('wrapped'),
    sandbox: q.has('sandbox'),
    seed: Number.isFinite(seedParam) ? (seedParam >>> 0) : undefined,
    level: Number.isInteger(Number(q.get('level'))) ? Number(q.get('level')) : undefined,
  };
}

function boot() {
  const doc = globalThis.document;
  const canvas = doc.getElementById('gl');
  const flags = readFlags();
  const mode = flags.sandbox ? 'sandbox' : flags.wrapped ? 'wrapped' : 'normal';

  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  if (!gl) {
    const err = doc.getElementById('nogl');
    if (err) err.hidden = false;
    return;
  }

  const scene = new Scene(gl);
  const synth = new Synth();
  const music = new MusicEngine(synth);
  const hud = new Hud(doc);
  const bars = new BarDeck(doc);
  const overlays = new Overlays(doc);
  const ency = new Encyclopedia(doc);
  // Universal modal card deck (docs/cards.md): briefings, dialogue, triggers.
  const cards = new CardDeck(doc, { onAnyInput: () => { synth.ensure(); music.resume(); } });
  // Steering frame + virtual heading: tracks state.dir PLUS any turns still
  // sitting in the sim's turnBuffer, so rapid successive presses resolve
  // against the heading they will actually be applied to and compose into
  // chained rotations instead of duplicating a stale relative intent.
  const steerFrame = new TravelFrame();
  let virtualDir = 0;

  // Align the steering frame + virtual heading to the world's CURRENT heading.
  // createWorld can spawn on any heading (TUT3 spawns facing -z, away from the
  // lethal crystal column), and a frame hard-coded to +x would resolve
  // screen-relative arrows against the wrong heading — so every world creation
  // re-syncs here. reset() first keeps the rotation-transport deterministic
  // regardless of any prior roll state.
  function syncSteerFrame() {
    const d = DIRS[state.dir];
    steerFrame.reset();
    steerFrame.setForward(d.dx, d.dy, d.dz);
    virtualDir = state.dir;
  }

  /** @type {'attract'|'briefing'|'countdown'|'playing'|'paused'|'gameover'|'levelclear'} */
  let phase = 'attract';
  // Level-start countdown (shell-side only: the sim never ticks during it,
  // so replays and tick schedules are untouched).
  let countdownStart = 0;
  let countdownShown = '';
  // Progression store (localStorage). The sim never touches it.
  let progress = loadProgress();
  loadSeen(); // briefings seen-state (serpentine.briefingsSeen)
  // Active level descriptor. ?level=N is a dev-only bypass of the unlock
  // chain; by default play the highest unlocked level.
  const flagLevel = flags.level && flags.level >= 1 && flags.level <= LEVELS.length
    ? LEVELS[flags.level - 1]
    : null;
  const lastUnlocked = [...LEVELS].reverse().find((l) => isUnlocked(progress, l.id)) ?? LEVELS[0];
  let levelDef = flagLevel ?? lastUnlocked;
  let nextLevelId = null; // outcome of the just-completed level (levelclear)
  let state = createWorld(worldOptionsFor(levelDef, { seed: flags.seed ?? ((Date.now() & 0x7fffffff) || 1), mode }));
  syncSteerFrame();
  let inputLog = []; // {t, dir|intent|div|item} — replayable (dir = canonical)
  let camIdx = 0;
  let muted = false;
  let deathAt = 0;
  let levelsPage = 0; // realm page shown in the level select (one realm per page)

  const loop = createLoop({
    now: () => performance.now(),
    tickMs: TUNING.BASE_TICK_MS,
    maxCatchUp: 5,
    maxFrameMs: 250,
    onTick() {
      // levelclear freezes the world (render continues behind the card);
      // gameover is already dead so stepping would be a no-op anyway;
      // countdown holds the sim until 3·2·1·GO finishes.
      if (phase === 'levelclear' || phase === 'gameover' || phase === 'countdown' || phase === 'briefing') return;
      if (phase === 'attract') {
        const intent = autopilotIntent(state);
        if (intent) applyIntent(state, intent);
      }
      const events = step(state);
      // Re-sync the virtual heading with the world after consumption.
      // turnBuffer holds ABSOLUTE direction indices (canonical interchange
      // format): the last queued entry is the virtual heading.
      virtualDir = state.dir;
      for (const d of state.turnBuffer) virtualDir = d;
      // Universal trigger chokepoint (docs/cards.md): the whole event batch
      // is offered to the card/trigger system BEFORE any default handling.
      // 'replace' verdicts suppress the defaults (a card's buttons decide);
      // 'before' verdicts show the card and let handling proceed beneath it.
      const verdict = cardIntercept({ events, state, phase, levelId: levelDef.id });
      if (!verdict.replace) {
        for (const ev of events) {
          scene.onEvent(ev);
          routeEvent(ev);
        }
        loop.setTickMs(currentTickMs(state));
        if (state.dead) {
          if (phase === 'attract') {
            // Attract demo restarts itself shortly after dying.
            deathAt = performance.now();
          } else if (phase === 'playing') {
            endGame();
          }
        } else if (phase === 'playing' && state.won) {
          levelClear();
        }
        if (phase === 'playing') {
          hud.update(state, loop.getTickMs(), TUNING.COMBO_WINDOW, invertV, isSlowOn());
          bars.update(state);
        }
      }
    },
    onRender(alpha) {
      // Drive the level-start countdown from the render clock: 3·2·1·GO.
      if (phase === 'countdown') {
        const elapsed = performance.now() - countdownStart;
        const digit = elapsed < 800 ? '3'
          : elapsed < 1600 ? '2'
          : elapsed < 2400 ? '1'
          : elapsed < 2900 ? 'GO' : '';
        if (digit !== countdownShown) {
          countdownShown = digit;
          overlays.showCountdown(digit);
          if (digit === 'GO') synth.golden();
          else if (digit) synth.click();
        }
        if (!digit) {
          phase = 'playing';
          loop.reset(); // first sim tick fires immediately after GO
        }
      }
      resize();
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      // Snake-local interpolation: while slowed (snakeDiv > 1) the snake
      // moves every N ticks. Map the global alpha onto the snake's own
      // motion phase so the head glides continuously at the slower rate
      // instead of snapping forward on move ticks and freezing between.
      // Sim-frozen phases (countdown/paused/levelclear/gameover): pin the
      // snake at its cell centre and freeze the tongue clock — the phantom
      // tick alpha must not make the body bounce while the world waits.
      // Props keep animating (nowMs untouched).
      const simFrozen = phase === 'countdown' || phase === 'paused' || phase === 'briefing'
        || phase === 'levelclear' || phase === 'gameover';
      const div = state.snakeVisDiv;
      let snakeAlpha = alpha;
      if (simFrozen) {
        snakeAlpha = 1;
      } else if (div > 1) {
        snakeAlpha = state.snakeMoved ? alpha / div : (state.snakeAcc + alpha) / div;
      }
      // Duck the music while the player is steering (playing/countdown);
      // full level in menus, pause, and end cards.
      music.duck(phase === 'playing' || phase === 'countdown' || phase === 'briefing');
      // scene.render expects CSS pixels + dpr (it converts internally).
      // Passing canvas.width/height here would double-apply dpr in the
      // viewport — on HiDPI phones that crops the frame to a quarter and
      // glues the snake to the screen edge.
      scene.render(state, snakeAlpha, lastDt, performance.now(),
        canvas.clientWidth, canvas.clientHeight, dpr,
        simFrozen ? FROZEN_HEAD_MS : undefined);
      scene.particles.update(lastDt);
    },
  });

  /**
   * Universal trigger chokepoint (docs/cards.md): offer a context to the
   * trigger registry; the first matching spec shows its card(s). Returns
   * { replace } — true means default handling is suppressed (interceptor
   * pattern: death is just another event, never special-cased).
   * @param {{events: object[], state: object|null, phase: string, levelId: string}} ctx
   */
  function cardIntercept(ctx) {
    const spec = resolveTrigger(ctx);
    if (!spec) return { replace: false };
    const specs = Array.isArray(spec.card) ? spec.card : [spec.card];
    for (const s of specs) cards.showCard(s);
    return { replace: spec.intercept === 'replace' };
  }

  /**
   * Phase-change notification into the same chokepoint. Informational only:
   * the default handling already ran, so verdicts on phase events are ignored.
   */
  function notifyPhase(newPhase) {
    cardIntercept({
      events: [{ type: 'phase', phase: newPhase }],
      state, phase: newPhase, levelId: levelDef.id,
    });
  }

  function routeEvent(ev) {
    switch (ev.type) {
      case 'pickup':
        if (ev.kind === 'golden') synth.golden();
        else if (ev.kind === 'fruit') synth.eat(ev.combo ?? 0);
        else synth.power(ev.kind);
        break;
      case 'death':
        synth.die();
        break;
      case 'bump':
        synth.bump();
        break;
      case 'crystal':
        synth.crystalSpawn();
        break;
      case 'crystal-feed':
        synth.golden(); // ring phase: a crystal eaten like fruit
        break;
      case 'level':
        synth.click();
        break;
      case 'key':
        synth.golden(); // key acquired — doors unlocked
        break;
      case 'item-got':
        // Consumables are credited to the GLOBAL inventory on pickup.
        creditItem(progress, ev.itemId);
        saveProgress(progress);
        synth.power('prism');
        break;
      case 'shield':
        synth.power('ring'); // shield absorbed a lethal hit
        break;
      default:
        break;
    }
  }

  function endGame() {
    phase = 'gameover';
    bars.clear(); // level over: the display-only mirrors go with it
    deathAt = performance.now();
    // Death discards the run's score — nothing is banked. BEST shows the
    // derived global total (sum of per-level bests).
    overlays.showGameOver(state.score, globalScore(progress), DEATH_TEXT[state.deathCause] ?? 'You died.');
    notifyPhase('gameover');
  }

  /** Goal completed: bank the run via the store, freeze the world, show the
   * win card. The outcome's credits + unlock are applied by bankWin. */
  function levelClear() {
    phase = 'levelclear';
    bars.clear();
    const outcome = levelDef.outcomes?.[state.won.via] ?? null;
    nextLevelId = outcome?.nextLevel ?? null;
    bankWin(progress, levelDef.id, state.score, outcome ?? {});
    saveProgress(progress);
    hud.setBest(globalScore(progress));
    const nextName = nextLevelId ? (levelById(nextLevelId)?.name ?? '') : '';
    overlays.showLevelClear(state.score, nextName, progress.credits);
    synth.golden();
    notifyPhase('levelclear');
  }

  /** Continue from the win card: next level, or back to the menu. */
  function continueFromClear() {
    const next = nextLevelId ? levelById(nextLevelId) : null;
    if (next) {
      levelDef = next;
      startGame();
    } else {
      toAttract();
    }
  }

  function startGame() {
    cards.flush(); // hard phase transition: discard any queued cards
    const seed = flags.seed ?? ((Date.now() & 0x7fffffff) || 1);
    // Global inventory (purchased/found items) seeds the level; the level's
    // own descriptor placements are separate pickups in the world.
    state = createWorld(worldOptionsFor(levelDef, { seed, mode, inventory: { ...progress.inventory } }));
    inputLog = [];
    syncSteerFrame();
    // Progress-bar mirrors (src/ui/bars.js): display-only, re-added per level.
    bars.clear();
    for (const spec of levelDef.bars ?? []) bars.add(spec);
    bars.update(state);
    slowHeld = false;
    slowToggled = false;
    overlays.hideAll();
    ency.close();
    scene.reset();
    scene.particles.reset();
    loop.setTickMs(TUNING.BASE_TICK_MS);
    loop.reset();
    overlays.setLevel(levelDef.name);
    hud.update(state, loop.getTickMs(), TUNING.COMBO_WINDOW, invertV, isSlowOn());
    synth.ensure();
    synth.click();
    // Universal briefing card (docs/cards.md): a registered spec shows the
    // card over the frozen world and its buttons run beginCountdown; levels
    // without a card (the default — the registry ships empty-ready) skip
    // straight to the countdown. repeat:'once' gates on the seen key.
    const brief = briefingFor(levelDef.id);
    const seenKey = `level:${levelDef.id}`;
    if (brief && (brief.repeat !== 'once' || !isSeen(seenKey))) {
      if (brief.repeat === 'once') markSeen(seenKey);
      phase = 'briefing';
      cards.showCard({
        ...brief,
        buttons: brief.buttons?.length
          ? brief.buttons
          : [{ label: 'OK', primary: true, action: () => beginCountdown() }],
      });
    } else {
      beginCountdown();
    }
    notifyPhase(phase);
  }

  /** Start (or resume after a briefing card) the 3·2·1·GO countdown. */
  function beginCountdown() {
    phase = 'countdown';
    countdownStart = performance.now();
    countdownShown = '';
    loop.setTickMs(TUNING.BASE_TICK_MS);
    loop.reset();
  }

  function toAttract() {
    cards.flush(); // hard phase transition: discard any queued cards
    phase = 'attract';
    bars.clear();
    // The attract demo always runs the classic Level-1 arena (the original
    // crystal arena), goal-free — a fixed showcase independent of progression.
    const demo = levelById('level1') ?? LEVELS[0];
    state = createWorld(worldOptionsFor(demo, { seed: (Date.now() & 0x7fffffff) || 7, mode, goal: null }));
    inputLog = [];
    syncSteerFrame();
    slowHeld = false;
    slowToggled = false;
    refreshMenu();
    overlays.show('title');
    ency.close();
    scene.reset();
    scene.particles.reset();
    loop.setTickMs(TUNING.BASE_TICK_MS);
    loop.reset();
    notifyPhase('attract');
  }

  /** Rebuild the level-select submenu + credit readout from the store. */
  function refreshMenu() {
    const elCredits = doc.getElementById('menu-credits');
    if (elCredits) {
      elCredits.textContent = progress.credits > 0
        ? `CREDITS ${progress.credits} · GLOBAL BEST ${globalScore(progress)}`
        : '';
    }
    renderLevelsPage();
  }

  /**
   * Level availability: dev mode (Settings → 5 taps on the title) unlocks
   * every level in the menu. RESTART PROGRESS clears the flag via defaults.
   */
  function devUnlocked(id) {
    return progress.dev === true || isUnlocked(progress, id);
  }

  /** Sync the HUD DEV badge with the dev flag. */
  function syncDevBadge() {
    const el = doc.getElementById('hud-dev');
    if (el) el.hidden = progress.dev !== true;
  }

  /**
   * Render the current realm page of the level select — encyclopedia-style
   * pagination: one realm per page, ‹ › arrows + page counter. A realm shows
   * "??? — LOCKED" only when NONE of its levels is unlocked; lock state is
   * per level, never per realm head. The overlay's data-realm attribute
   * drives the per-realm translucent background (styles.css).
   */
  function renderLevelsPage() {
    const elLevels = doc.getElementById('menu-levels');
    if (!elLevels) return;
    const page = Math.max(0, Math.min(levelsPage, REALMS.length - 1));
    levelsPage = page;
    const realm = REALMS[page];
    const realmLevels = realm.levels.map((id) => levelById(id)).filter(Boolean);
    const anyUnlocked = realmLevels.some((l) => devUnlocked(l.id));
    const elOverlay = doc.getElementById('overlay-levels');
    if (elOverlay) elOverlay.dataset.realm = realm.id;
    const elName = doc.getElementById('levels-realm-name');
    if (elName) elName.textContent = anyUnlocked ? realm.name.toUpperCase() : '??? — LOCKED';
    const elCounter = doc.getElementById('levels-counter');
    if (elCounter) elCounter.textContent = `${page + 1} / ${REALMS.length}`;
    const elPrev = doc.getElementById('levels-prev');
    if (elPrev) elPrev.disabled = page === 0;
    const elNext = doc.getElementById('levels-next');
    if (elNext) elNext.disabled = page === REALMS.length - 1;
    elLevels.textContent = '';
    for (const lvl of realmLevels) {
      const unlocked = devUnlocked(lvl.id);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'toggle level-btn';
      if (unlocked) {
        const best = progress.bests[lvl.id];
        btn.textContent = `${lvl.name}${Number.isFinite(best) ? ` — BEST ${best}` : ''}`;
        btn.addEventListener('click', () => {
          if (phase !== 'attract') return;
          levelDef = lvl;
          startGame();
        });
      } else {
        btn.textContent = '??? — LOCKED';
        btn.disabled = true;
        btn.classList.add('locked');
      }
      elLevels.appendChild(btn);
    }
  }

  /** Refresh the shop overlay's credit readout (framework: no items yet). */
  function refreshShop() {
    const el = doc.getElementById('shop-credits');
    if (el) el.textContent = `CREDITS ${progress.credits}`;
  }

  function togglePause() {
    if (phase === 'playing') {
      phase = 'paused';
      overlays.show('pause');
      refreshSettingsUI();
      synth.click();
    } else if (phase === 'paused') {
      phase = 'playing';
      overlays.hideAll();
      loop.reset(); // discard the paused wall-time
      synth.click();
    }
  }

  function cycleCamera() {
    camIdx = (camIdx + 1) % CAM_MODES.length;
    scene.camera.setMode(CAM_MODES[camIdx]);
    synth.click();
  }

  // Invert-vertical steering (V): default off, persisted across sessions.
  const INVERT_KEY = 'serpentine.invertV';
  let invertV = false;
  try { invertV = globalThis.localStorage?.getItem(INVERT_KEY) === '1'; } catch { /* storage unavailable */ }

  // Spacebar slowdown: snake-local half-rate motion (see sim/world.js).
  // 'hold' (default) engages while Space is held; 'toggle' latches until
  // Space is pressed again. Mode is persisted across sessions.
  const SLOW_MODE_KEY = 'serpentine.slowMode';
  let slowMode = 'hold';
  try { slowMode = globalThis.localStorage?.getItem(SLOW_MODE_KEY) === 'toggle' ? 'toggle' : 'hold'; } catch { /* storage unavailable */ }
  let slowHeld = false;
  let slowToggled = false;

  // Ghost-wall rendering mode: 'wire' (lattice, default) | 'alpha'
  // (translucent). View-only; persisted across sessions. See view/ghost.js.
  const GHOST_KEY = 'serpentine.ghostMode';
  let ghostMode = 'wire';
  try { ghostMode = globalThis.localStorage?.getItem(GHOST_KEY) === 'alpha' ? 'alpha' : 'wire'; } catch { /* storage unavailable */ }
  scene.ghostMode = ghostMode;

  // Floor-grid visibility: faint per-cell floor lines (spatial reference).
  // View-only; on by default, persisted across sessions. See view/arena.js.
  const FLOOR_GRID_KEY = 'serpentine.floorGrid';
  let floorGrid = true;
  try { floorGrid = globalThis.localStorage?.getItem(FLOOR_GRID_KEY) !== '0'; } catch { /* storage unavailable */ }
  scene.floorGrid = floorGrid;

  // Background music track: 0 = off, 1..12. Persisted across sessions;
  // shell-side only (audio/music.js never touches sim state).
  const MUSIC_KEY = 'serpentine.musicTrack';
  let musicTrack = 0;
  try {
    const v = parseInt(globalThis.localStorage?.getItem(MUSIC_KEY) ?? '0', 10);
    musicTrack = Number.isInteger(v) && v >= 0 && v <= 12 ? v : 0;
  } catch { /* storage unavailable */ }

  const elSetInvert = doc.getElementById('set-invert');
  const elSetSlow = doc.getElementById('set-slowmode');
  const elSetInvertMenu = doc.getElementById('set-invert-menu');
  const elSetSlowMenu = doc.getElementById('set-slowmode-menu');
  const elSetGhost = doc.getElementById('set-ghost');
  const elSetFloorGrid = doc.getElementById('set-floorgrid');
  const elSetMusic = doc.getElementById('set-music');
  // Populate the MUSIC dropdown from TRACKS — single source of truth:
  // music.js owns ids + full names; the HTML keeps only the OFF option.
  if (elSetMusic) {
    elSetMusic.textContent = '';
    const offOpt = doc.createElement('option');
    offOpt.value = '0';
    offOpt.textContent = 'OFF';
    elSetMusic.appendChild(offOpt);
    for (const t of TRACKS) {
      const opt = doc.createElement('option');
      opt.value = String(t.id);
      opt.textContent = `${t.id} · ${t.name.toUpperCase()}`;
      elSetMusic.appendChild(opt);
    }
  }
  const elSetMusicPrev = doc.getElementById('set-music-prev');
  const elSetMusicNext = doc.getElementById('set-music-next');

  function isSlowOn() {
    return slowMode === 'toggle' ? slowToggled : slowHeld;
  }

  /** Push the current slow intent into the sim and the replay log. */
  function applySlow() {
    const div = isSlowOn() ? TUNING.SLOWDOWN_DIV : 1;
    if (state.snakeDiv !== div && setSnakeDiv(state, div)) {
      inputLog.push({ t: state.tick, div });
    }
  }

  function refreshSettingsUI() {
    const inv = invertV ? 'ON' : 'OFF';
    const slow = slowMode === 'toggle' ? 'TOGGLE' : 'HOLD';
    const ghost = ghostMode === 'alpha' ? 'TRANSPARENT' : 'WIREFRAME';
    const grid = floorGrid ? 'ON' : 'OFF';
    if (elSetInvert) elSetInvert.textContent = inv;
    if (elSetSlow) elSetSlow.textContent = slow;
    if (elSetInvertMenu) elSetInvertMenu.textContent = inv;
    if (elSetSlowMenu) elSetSlowMenu.textContent = slow;
    if (elSetGhost) elSetGhost.textContent = ghost;
    if (elSetFloorGrid) elSetFloorGrid.textContent = grid;
    if (elSetMusic) elSetMusic.value = String(musicTrack);
  }

  function setInvert(v) {
    invertV = v;
    try { globalThis.localStorage?.setItem(INVERT_KEY, invertV ? '1' : '0'); } catch { /* storage unavailable */ }
    synth.click();
    hud.update(state, loop.getTickMs(), TUNING.COMBO_WINDOW, invertV, isSlowOn());
    refreshSettingsUI();
  }

  function setSlowMode(m) {
    slowMode = m === 'toggle' ? 'toggle' : 'hold';
    try { globalThis.localStorage?.setItem(SLOW_MODE_KEY, slowMode); } catch { /* storage unavailable */ }
    slowToggled = false; // never carry a latch across a mode switch
    applySlow();
    synth.click();
    refreshSettingsUI();
  }

  function setGhostMode(m) {
    ghostMode = m === 'alpha' ? 'alpha' : 'wire';
    try { globalThis.localStorage?.setItem(GHOST_KEY, ghostMode); } catch { /* storage unavailable */ }
    scene.ghostMode = ghostMode;
    synth.click();
    refreshSettingsUI();
  }

  function setFloorGrid(v) {
    floorGrid = v;
    try { globalThis.localStorage?.setItem(FLOOR_GRID_KEY, floorGrid ? '1' : '0'); } catch { /* storage unavailable */ }
    scene.floorGrid = floorGrid;
    synth.click();
    refreshSettingsUI();
  }

  function setMusicTrack(v) {
    musicTrack = v;
    try { globalThis.localStorage?.setItem(MUSIC_KEY, String(musicTrack)); } catch { /* storage unavailable */ }
    music.setTrack(musicTrack);
    // The select's change event IS a user gesture — unlock audio now so the
    // chosen track starts immediately, even for mouse-only players.
    music.resume();
    synth.click();
    refreshSettingsUI();
  }

  if (elSetInvert) elSetInvert.addEventListener('click', () => setInvert(!invertV));
  if (elSetSlow) elSetSlow.addEventListener('click', () => setSlowMode(slowMode === 'hold' ? 'toggle' : 'hold'));
  if (elSetInvertMenu) elSetInvertMenu.addEventListener('click', () => setInvert(!invertV));
  if (elSetSlowMenu) elSetSlowMenu.addEventListener('click', () => setSlowMode(slowMode === 'hold' ? 'toggle' : 'hold'));
  if (elSetGhost) elSetGhost.addEventListener('click', () => setGhostMode(ghostMode === 'wire' ? 'alpha' : 'wire'));
  if (elSetFloorGrid) elSetFloorGrid.addEventListener('click', () => setFloorGrid(!floorGrid));
  if (elSetMusic) elSetMusic.addEventListener('change', () => setMusicTrack(parseInt(elSetMusic.value, 10) || 0));
  // ◀ ▶ cycle buttons: same selection path as the dropdown (wrap over
  // OFF + SONG 1…12). Keyboard/controller-friendly alternative to the list.
  if (elSetMusicPrev) elSetMusicPrev.addEventListener('click', () => setMusicTrack((musicTrack + 12) % 13));
  if (elSetMusicNext) elSetMusicNext.addEventListener('click', () => setMusicTrack((musicTrack + 1) % 13));

  /** True when an attract-mode submenu overlay is showing — Enter/Space
   *  must not start the game from inside a submenu. */
  function submenuOpen() {
    for (const id of ['overlay-levels', 'overlay-encyclopedia', 'overlay-shop', 'overlay-settings']) {
      const el = doc.getElementById(id);
      if (el && !el.hidden) return true;
    }
    return false;
  }

  /**
   * Screen-relative steering on the virtual carried frame: 'up' always
   * means toward the top of the screen regardless of heading or roll.
   * Resolution happens against the VIRTUAL heading (state.dir plus the
   * sim's un-consumed turnBuffer) using steerFrame, which is advanced on
   * every accepted press — so two rapid 'down' presses chain into two
   * rotations away from a corner instead of buffering the same stale
   * relative intent twice. The frame basis is axis-aligned (rotation
   * transport through 90° turns), so snapping to the dominant grid axis is
   * exact. Reversal/straight rejection is the sim's job (applyHeading's
   * fail-fast contract), not the bridge's.
   */
  function resolveCameraIntent(raw) {
    const u = steerFrame.up;
    const r = steerFrame.right();
    let vec;
    if (raw === 'left') vec = [-r[0], -r[1], -r[2]];
    else if (raw === 'right') vec = [r[0], r[1], r[2]];
    else if (raw === 'up') vec = invertV ? [-u[0], -u[1], -u[2]] : [u[0], u[1], u[2]];
    else vec = invertV ? [u[0], u[1], u[2]] : [-u[0], -u[1], -u[2]];
    let bi = 0;
    if (Math.abs(vec[1]) > Math.abs(vec[bi])) bi = 1;
    if (Math.abs(vec[2]) > Math.abs(vec[bi])) bi = 2;
    const sign = vec[bi] >= 0 ? 1 : -1;
    let absIdx = -1;
    for (let i = 0; i < DIRS.length; i++) {
      const d = DIRS[i];
      const c = bi === 0 ? d.dx : bi === 1 ? d.dy : d.dz;
      if (c === sign) { absIdx = i; break; }
    }
    if (absIdx < 0) return null;
    return { absIdx };
  }

  const inputHandlers = {
    onIntent(raw) {
      // Turns are accepted during the countdown too (pre-steering): they are
      // logged at tick 0 and applied before the first step — replay-safe.
      if (phase !== 'playing' && phase !== 'countdown') return;
      const target = resolveCameraIntent(raw);
      if (!target || target.absIdx < 0) return;
      // Canonical path: the shell feeds the sim ABSOLUTE headings; relative
      // intent names never cross the boundary (RC5 hardening).
      if (!applyHeading(state, target.absIdx)) return; // rejected: don't advance
      inputLog.push({ t: state.tick, dir: target.absIdx });
      // Advance the virtual heading + steering frame so the next press
      // composes a further rotation from the heading this one will yield.
      virtualDir = target.absIdx;
      const d = DIRS[target.absIdx];
      steerFrame.setForward(d.dx, d.dy, d.dz);
    },
    onAction(name) {
      switch (name) {
        case 'pause':
          if (phase === 'playing' || phase === 'paused') togglePause();
          else if (phase === 'attract' && submenuOpen()) {
            // Esc/P closes an open submenu (encyclopedia rAF loop included).
            overlays.show('title');
            ency.close();
          }
          break;
        case 'mute':
          muted = !muted;
          synth.setMuted(muted);
          break;
        case 'camera':
          cycleCamera();
          break;
        case 'invert':
          setInvert(!invertV);
          break;
        case 'slow-press':
          if (phase === 'playing') {
            if (slowMode === 'toggle') slowToggled = !slowToggled;
            else slowHeld = true;
            applySlow();
          } else if (phase === 'attract') {
            if (!submenuOpen()) startGame(); // Space doubles as confirm outside play
          } else if (phase === 'gameover' && performance.now() - deathAt > 800) {
            startGame();
          } else if (phase === 'paused') {
            togglePause();
          }
          break;
        case 'slow-release':
          if (slowHeld) {
            slowHeld = false;
            applySlow();
          }
          break;
        case 'item':
          // Tab: use a consumable from the inventory (shield for now).
          if (phase === 'playing') {
            const ev = useItem(state, 'shield');
            if (ev) {
              inputLog.push({ t: state.tick, item: ev.itemId });
              synth.power('ring');
              hud.update(state, loop.getTickMs(), TUNING.COMBO_WINDOW, invertV, isSlowOn());
            }
          }
          break;
        case 'confirm':
          if (phase === 'attract') {
            if (!submenuOpen()) startGame();
          } else if (phase === 'gameover' && performance.now() - deathAt > 800) startGame();
          else if (phase === 'paused') togglePause();
          else if (phase === 'levelclear') continueFromClear();
          break;
        default:
          break;
      }
    },
    onAnyInput() {
      synth.ensure(); // unlock audio on first gesture
      music.resume(); // start/continue background music once unlocked
    },
  };

  const detach = attachControls(canvas, inputHandlers);

  // Touch d-pad: shown on coarse-pointer / touch-capable devices only.
  const elTouch = doc.getElementById('touch-controls');
  const isTouch = (globalThis.matchMedia?.('(pointer: coarse)')?.matches ?? false)
    || (globalThis.navigator?.maxTouchPoints ?? 0) > 0
    || 'ontouchstart' in globalThis;
  if (elTouch && isTouch) {
    elTouch.hidden = false;
    attachTouchButtons(
      elTouch,
      (intent) => inputHandlers.onIntent(intent),
      (action) => inputHandlers.onAction(action),
    );
  }

  // --- Canvas sizing (HiDPI-aware) ---
  function resize() {
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }
  resize();

  overlays.show('title');
  hud.setBest(globalScore(progress));
  refreshMenu();
  music.setTrack(musicTrack); // restore saved track (starts on first gesture)
  hud.update(state, loop.getTickMs(), TUNING.COMBO_WINDOW, invertV, isSlowOn());

  // Win-card buttons (next level / main menu).
  const elBtnNext = doc.getElementById('btn-next');
  const elBtnMenu = doc.getElementById('btn-menu');
  if (elBtnNext) elBtnNext.addEventListener('click', () => { if (phase === 'levelclear') continueFromClear(); });
  if (elBtnMenu) elBtnMenu.addEventListener('click', () => { if (phase === 'levelclear') toAttract(); });

  // Main-menu buttons. There is no PLAY button: the LEVELS submenu is the
  // primary action (Space/Enter "confirm" still starts the highest unlocked
  // level for keyboard/controller users).
  const elBtnLevels = doc.getElementById('btn-levels');
  if (elBtnLevels) elBtnLevels.addEventListener('click', () => {
    if (phase !== 'attract') return;
    // Always open on the first realm page (Tutorial) — the game's front door,
    // matching the encyclopedia's reset-to-page-0 behaviour. Page forward with ›.
    levelsPage = 0;
    renderLevelsPage();
    overlays.show('levels');
    synth.click();
  });
  const elLevelsPrev = doc.getElementById('levels-prev');
  const elLevelsNext = doc.getElementById('levels-next');
  if (elLevelsPrev) elLevelsPrev.addEventListener('click', () => { levelsPage--; renderLevelsPage(); synth.click(); });
  if (elLevelsNext) elLevelsNext.addEventListener('click', () => { levelsPage++; renderLevelsPage(); synth.click(); });
  // Build stamp: proves at a glance which build the browser is running
  // (stale-cache debugging aid).
  const elBuildStamp = doc.getElementById('build-stamp');
  if (elBuildStamp) elBuildStamp.textContent = 'BUILD 2026.12.11 · dev-mode';
  const elLevelsBack = doc.getElementById('levels-back');
  if (elLevelsBack) elLevelsBack.addEventListener('click', () => {
    overlays.show('title');
    synth.click();
  });

  const elBtnEncy = doc.getElementById('btn-encyclopedia');
  if (elBtnEncy) elBtnEncy.addEventListener('click', () => {
    if (phase !== 'attract') return;
    overlays.show('encyclopedia');
    ency.open();
    synth.click();
  });
  const elEncyBack = doc.getElementById('ency-back');
  if (elEncyBack) elEncyBack.addEventListener('click', () => {
    overlays.show('title');
    ency.close();
    synth.click();
  });

  const elBtnShop = doc.getElementById('btn-shop');
  if (elBtnShop) elBtnShop.addEventListener('click', () => {
    if (phase !== 'attract') return;
    refreshShop();
    overlays.show('shop');
    synth.click();
  });
  const elShopBack = doc.getElementById('shop-back');
  if (elShopBack) elShopBack.addEventListener('click', () => {
    overlays.show('title');
    synth.click();
  });

  const elBtnSettings = doc.getElementById('btn-settings');
  if (elBtnSettings) elBtnSettings.addEventListener('click', () => {
    if (phase !== 'attract') return;
    refreshSettingsUI();
    overlays.show('settings');
    synth.click();
  });
  const elSettingsBack = doc.getElementById('settings-back');
  if (elSettingsBack) elSettingsBack.addEventListener('click', () => {
    overlays.show('title');
    synth.click();
  });

  // Developer mode: 5 quick taps/clicks/presses on the SETTINGS title
  // (Android build-number style) toggles progress.dev, which unlocks every
  // level in the menu and shows the HUD DEV badge. RESTART PROGRESS clears
  // it for free (resetProgress writes defaults). Reserves room for future
  // dev-only features.
  const elSettingsTitle = doc.getElementById('settings-title');
  let devTaps = 0;
  let devTapTimer = 0;
  function devTap() {
    const now = performance.now();
    devTaps = now - devTapTimer < 1500 ? devTaps + 1 : 1;
    devTapTimer = now;
    if (devTaps < 5) return;
    devTaps = 0;
    progress.dev = progress.dev !== true;
    saveProgress(progress);
    if (elSettingsTitle) {
      elSettingsTitle.textContent = progress.dev ? 'DEV MODE ON' : 'DEV MODE OFF';
      setTimeout(() => { elSettingsTitle.textContent = 'SETTINGS'; }, 1000);
    }
    syncDevBadge();
    renderLevelsPage();
    synth.click();
  }
  if (elSettingsTitle) {
    elSettingsTitle.addEventListener('click', devTap);
    elSettingsTitle.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); devTap(); }
    });
    syncDevBadge();
  }

  // Game-over card buttons (retry / menu).
  const elBtnRetry = doc.getElementById('btn-retry');
  const elBtnOverMenu = doc.getElementById('btn-over-menu');
  if (elBtnRetry) elBtnRetry.addEventListener('click', () => { if (phase === 'gameover') startGame(); });
  if (elBtnOverMenu) elBtnOverMenu.addEventListener('click', () => { if (phase === 'gameover') toAttract(); });

  // Restart Progress: two-step confirm (no window.confirm dependency).
  const elBtnReset = doc.getElementById('btn-reset');
  let resetArmed = false;
  let resetTimer = 0;
  if (elBtnReset) elBtnReset.addEventListener('click', () => {
    if (phase !== 'attract') return;
    if (!resetArmed) {
      resetArmed = true;
      elBtnReset.textContent = 'SURE? CLICK AGAIN';
      resetTimer = setTimeout(() => {
        resetArmed = false;
        elBtnReset.textContent = 'RESTART PROGRESS';
      }, 3000);
      return;
    }
    clearTimeout(resetTimer);
    resetArmed = false;
    elBtnReset.textContent = 'RESTART PROGRESS';
    progress = resetProgress(); resetSeen(); // RESTART PROGRESS also clears briefings seen-state (wired here; progress.js stays storage-pure)
    syncDevBadge();
    hud.setBest(0);
    levelDef = LEVELS[0];
    refreshMenu();
    synth.click();
  });

  // --- Frame driver (rAF; loop time is injected) ---
  let lastFrame = performance.now();
  let lastDt = 1 / 60;
  function frame(t) {
    const rawDt = (t - lastFrame) / 1000;
    lastFrame = t;
    lastDt = Math.min(0.05, Math.max(0, rawDt)); // clamp dt for physics safety
    if (phase === 'attract' && state.dead && t - deathAt > 1200) {
      toAttract(); // demo loop: fresh snake after the autopilot dies
    }
    // A paused world — or an open modal card — keeps its loop anchor fresh
    // so tab catch-up can never step the sim behind a card; everything
    // else advances normally. Exception: the `briefing` phase keeps
    // advancing so the loaded level renders BEHIND the card (the sim is
    // still frozen by onTick's phase guard — only rendering resumes).
    if (phase === 'paused' || (cards.isOpen() && phase !== 'briefing')) loop.reset();
    else loop.advance(t);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // --- Diagnostics hook for tools/diag.js and tests ---
  globalThis.__serpentine = {
    get phase() { return phase; },
    get state() { return state; },
    get scene() { return scene; },
    get inputLog() { return inputLog; },
    get levelId() { return levelDef.id; },
    get progress() { return progress; },
    get music() { return music; },
    replay() {
      return runReplay(flags.seed ?? 1, { ...worldOptionsFor(levelDef), mode }, inputLog);
    },
    level: () => levelOf(state),
    detachControls: detach,
    // Card/trigger system surface (docs/cards.md): dev + test hook-up point.
    cards: {
      show: (spec) => cards.showCard(spec),
      flush: () => cards.flush(),
      isOpen: () => cards.isOpen(),
      isSeen, markSeen, resetSeen, resetScope,
      registerTrigger, triggers: TRIGGERS,
      emit: (ev) => cardIntercept({ events: [ev], state, phase, levelId: levelDef.id }),
    },
    // Progress-bar deck (src/ui/bars.js): display-only mirrors, dev hook.
    bars: {
      add: (spec) => bars.add(spec),
      remove: (id) => bars.remove(id),
      set: (id, v) => bars.set(id, v),
      nudge: (id, d) => bars.nudge(id, d),
      update: () => bars.update(state),
      clear: () => bars.clear(),
      frac: (id) => bars.frac(id),
      list: () => [...bars.bars.keys()],
    },
  };
}

if (globalThis.document?.addEventListener) {
  if (globalThis.document.readyState === 'loading') {
    globalThis.document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}

export { boot };