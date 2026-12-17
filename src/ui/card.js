/**
 * Universal modal card (docs/cards.md): a title, body lines, and data
 * descriptors for buttons with arbitrary callbacks. One component covers
 * briefings, dialogue sequences, confirmations, and trigger cards — the
 * death screen is NOT special-cased anywhere; death is just another event
 * the trigger system can hook. Shell-side only — never touches sim state
 * or the replay log (golden rule 5).
 *
 * Spec shape:
 *   { id?, title?, lines?: string[], tint?: string, dismissible?: boolean,
 *     buttons?: [{ label?, action?, primary? }] }
 *
 * Input contract (keyboard + touch only — controls.js has no gamepad):
 *   Enter/Space = activate the highlighted button (default: the primary)
 *   ←/→         = cycle the highlight when there is more than one button
 *   Esc / P     = swallowed while open (modal exclusion); dismisses only
 *                 when the spec sets `dismissible: true`
 * The deck listens in the CAPTURE phase and stops propagation, so these
 * keys never reach the global attachControls handlers while a card is open
 * (card > pause menu > gameover/levelclear). Touch: real DOM buttons.
 *
 * Queue: showCard() while open enqueues (dialogue sequences); the next card
 * renders as soon as the current one closes. flush() discards the queue and
 * closes — call it on hard phase transitions (startGame, toAttract).
 *
 * @module ui/card
 */

export class CardDeck {
  /**
   * @param {Document} doc
   * @param {{onAnyInput?: () => void}} [hooks] onAnyInput fires on any card
   *        interaction (audio-unlock parity with the global controls).
   */
  constructor(doc, hooks = {}) {
    this.doc = doc;
    this.onAnyInput = hooks.onAnyInput ?? (() => {});
    this.el = doc.getElementById('overlay-card');
    this.elTitle = doc.getElementById('card-title');
    this.elLines = doc.getElementById('card-lines');
    this.elButtons = doc.getElementById('card-buttons');
    /** @type {object|null} the active spec (null = deck closed) */
    this.current = null;
    /** @type {object[]} queued specs — discarded by flush() */
    this.queue = [];
    this._focus = 0;
    this._onKey = (ev) => this._keydown(ev);
    // Capture phase: beats the bubble-phase window listeners in controls.js.
    globalThis.addEventListener?.('keydown', this._onKey, true);
  }

  /** True while a card is on screen (queued cards alone do not count). */
  isOpen() { return this.current !== null; }

  /**
   * Show a card spec; enqueues when one is already open.
   * @param {{id?:string, title?:string, lines?:string[], tint?:string,
   *          dismissible?:boolean,
   *          buttons?:Array<{label?:string, action?:Function, primary?:boolean}>}} spec
   */
  showCard(spec) {
    if (!spec) return;
    if (this.current) { this.queue.push(spec); return; }
    this._render(spec);
  }

  /** Discard queued cards and close the current one (phase transitions). */
  flush() {
    this.queue = [];
    this.current = null;
    if (this.el) this.el.hidden = true;
  }

  /** The effective button list: spec buttons, or a single inert OK. */
  _buttonsOf(spec) {
    return spec.buttons?.length ? spec.buttons : [{ label: 'OK', primary: true }];
  }

  _render(spec) {
    this.current = spec;
    const buttons = this._buttonsOf(spec);
    const primaryAt = buttons.findIndex((b) => b.primary);
    this._focus = primaryAt >= 0 ? primaryAt : 0;
    if (!this.el) return; // headless: state stays consistent, DOM inert
    if (this.elTitle) this.elTitle.textContent = spec.title ?? '';
    if (this.elLines) {
      this.elLines.textContent = '';
      for (const line of spec.lines ?? []) {
        const p = this.doc.createElement('p');
        p.textContent = line;
        this.elLines.appendChild(p);
      }
    }
    if (this.elButtons) {
      this.elButtons.textContent = '';
      buttons.forEach((b, i) => {
        const btn = this.doc.createElement('button');
        btn.type = 'button';
        btn.className = `toggle card-btn${i === this._focus ? ' card-btn-focused' : ''}`;
        btn.textContent = b.label ?? 'OK';
        btn.addEventListener('click', () => this._activate(i));
        this.elButtons.appendChild(btn);
      });
    }
    // Optional per-card backdrop tint (CSS background shorthand).
    this.el.style.background = spec.tint ?? '';
    this.el.hidden = false;
  }

  /** Move the keyboard highlight (←/→ cycling). */
  _highlight(i) {
    this._focus = i;
    const kids = this.elButtons?.children;
    if (!kids) return;
    for (let k = 0; k < kids.length; k++) {
      kids[k].classList.toggle('card-btn-focused', k === i);
    }
  }

  _activate(i) {
    const spec = this.current;
    if (!spec) return;
    const buttons = this._buttonsOf(spec);
    const btn = buttons[Math.max(0, Math.min(i, buttons.length - 1))];
    this.onAnyInput();
    try {
      btn.action?.();
    } finally {
      // The action may have replaced or flushed the deck (e.g. a retry
      // button restarting the level); only close when THIS card is still
      // the one on screen.
      if (this.current === spec) this._close();
    }
  }

  _close() {
    this.current = null;
    if (this.el) this.el.hidden = true;
    const next = this.queue.shift();
    if (next) this._render(next);
  }

  _keydown(ev) {
    const spec = this.current;
    if (!spec) return;
    const buttons = this._buttonsOf(spec);
    const code = ev.code;
    if (code === 'Enter' || code === 'Space') {
      ev.preventDefault();
      ev.stopPropagation();
      this._activate(this._focus);
      return;
    }
    if (buttons.length > 1 && (code === 'ArrowLeft' || code === 'ArrowRight')) {
      ev.preventDefault();
      ev.stopPropagation();
      const n = buttons.length;
      this._highlight((this._focus + (code === 'ArrowRight' ? 1 : n - 1)) % n);
      return;
    }
    if (code === 'Escape' || code === 'KeyP') {
      // Modal exclusion: pause/menu keys are swallowed while a card is open;
      // they only dismiss cards that explicitly allow it.
      ev.preventDefault();
      ev.stopPropagation();
      if (spec.dismissible === true) this._close();
    }
  }
}