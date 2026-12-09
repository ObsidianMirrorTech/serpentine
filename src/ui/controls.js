/**
 * Input: keyboard (WASD / arrows / Q-E roll / R-F pitch), touch swipe,
 * and pause/mute/camera/restart hotkeys. Emits heading-relative intents
 * ('left'|'right'|'up'|'down') plus control events.
 * @module ui/controls
 */

const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  // Secondary aliases: the sim turn table is relative and covers all six
  // headings with the same four intents.
  KeyQ: 'left', KeyE: 'right',
  KeyR: 'up', KeyF: 'down',
};

const SWIPE_MIN = 24; // px

/**
 * Attach all listeners. `handlers`:
 *  - onIntent(intent) — turn intent
 *  - onAction(name) — 'pause'|'mute'|'camera'|'restart'|'start'|'confirm'
 *    |'slow-press'|'slow-release'|'item'
 *  - onAnyInput() — any key/touch (for attract-mode dismissal)
 * @param {HTMLElement} surface element receiving touch events
 * @param {{onIntent:(i:string)=>void, onAction:(n:string)=>void, onAnyInput:()=>void}} handlers
 * @returns {() => void} detach
 */
export function attachControls(surface, handlers) {
  const held = new Set();
  let spaceHeld = false;

  function keydown(ev) {
    handlers.onAnyInput();
    const code = ev.code;
    if (KEYMAP[code] || code === 'Space' || code === 'Tab' || code.startsWith('Arrow')) ev.preventDefault();
    if (ev.repeat) return;
    switch (code) {
      case 'Escape':
      case 'KeyP':
        handlers.onAction('pause');
        return;
      case 'KeyM':
        handlers.onAction('mute');
        return;
      case 'KeyC':
        handlers.onAction('camera');
        return;
      case 'KeyX':
        handlers.onAction('sandbox-toggle');
        return;
      case 'KeyV':
        handlers.onAction('invert');
        return;
      case 'Tab':
        handlers.onAction('item'); // use a consumable from the inventory
        return;
      case 'Enter':
        handlers.onAction('confirm');
        return;
      case 'Space':
        // Space is the slowdown key while playing; main.js falls back to
        // confirm behaviour outside play. Release is signalled on keyup.
        spaceHeld = true;
        handlers.onAction('slow-press');
        return;
      default:
        break;
    }
    const dir = KEYMAP[code];
    if (!dir) return;
    held.add(code);
    handlers.onIntent(dir);
  }

  function keyup(ev) {
    held.delete(ev.code);
    if (ev.code === 'Space' && spaceHeld) {
      spaceHeld = false;
      handlers.onAction('slow-release');
    }
  }

  function blur() {
    held.clear(); // clear held keys on window blur
    if (spaceHeld) {
      spaceHeld = false;
      handlers.onAction('slow-release'); // don't leave slowdown latched
    }
  }

  // --- Touch: swipe = turn, tap = confirm ---
  let touchStart = null;
  function touchStartHandler(ev) {
    handlers.onAnyInput();
    const t = ev.changedTouches[0];
    touchStart = { x: t.clientX, y: t.clientY, time: performance.now() };
  }
  function touchMoveHandler(ev) {
    ev.preventDefault(); // block scroll/pull-to-refresh during play
  }
  function touchEndHandler(ev) {
    if (!touchStart) return;
    const t = ev.changedTouches[0];
    const dx = t.clientX - touchStart.x;
    const dy = t.clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(dx) < SWIPE_MIN && Math.abs(dy) < SWIPE_MIN) {
      handlers.onAction('confirm');
      return;
    }
    if (Math.abs(dx) > Math.abs(dy)) {
      handlers.onIntent(dx > 0 ? 'right' : 'left');
    } else {
      handlers.onIntent(dy > 0 ? 'down' : 'up');
    }
  }

  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  surface.addEventListener('touchstart', touchStartHandler, { passive: true });
  surface.addEventListener('touchmove', touchMoveHandler, { passive: false });
  surface.addEventListener('touchend', touchEndHandler, { passive: true });

  return function detach() {
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
    window.removeEventListener('blur', blur);
    surface.removeEventListener('touchstart', touchStartHandler);
    surface.removeEventListener('touchmove', touchMoveHandler);
    surface.removeEventListener('touchend', touchEndHandler);
  };
}

/** Virtual d-pad for touch devices: returns handlers bound to buttons.
 *  pointerdown fires onAction(action); pointerup/pointercancel fire
 *  onAction(action + '-release') so held actions (e.g. SLOW) un-latch. */
export function attachTouchButtons(root, onIntent, onAction) {
  const buttons = root.querySelectorAll('[data-intent], [data-action]');
  const cleanups = [];
  for (const btn of buttons) {
    const h = (ev) => {
      ev.preventDefault();
      if (btn.dataset.intent) onIntent(btn.dataset.intent);
      else if (btn.dataset.action) onAction(btn.dataset.action);
    };
    const hUp = () => {
      if (btn.dataset.action) onAction(`${btn.dataset.action}-release`);
    };
    btn.addEventListener('pointerdown', h);
    btn.addEventListener('pointerup', hUp);
    btn.addEventListener('pointercancel', hUp);
    cleanups.push(() => {
      btn.removeEventListener('pointerdown', h);
      btn.removeEventListener('pointerup', hUp);
      btn.removeEventListener('pointercancel', hUp);
    });
  }
  return () => cleanups.forEach((c) => c());
}