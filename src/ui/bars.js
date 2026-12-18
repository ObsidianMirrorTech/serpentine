/**
 * Display-only progress-bar deck (mirror, not mechanic). Each bar reads sim
 * state read-only via `source` (or is driven shell-side via set/nudge) and
 * renders as a labelled fill + optional number at the top of the screen.
 *
 * Bars are MIRRORS: they reflect state that already exists, and nothing here
 * triggers anything. What drives a bar is what triggers things — a future
 * `barCrossed` trigger matcher (docs/cards.md) would observe these values, but
 * v1 ships no bar-driven triggers. View/shell-only (golden rule 5): never
 * mutates sim state or the replay log; `source` receives the world state and
 * must treat it as read-only.
 *
 * Spec shape:
 *   { id: string,                 // unique key
 *     label?: string,             // display label (e.g. 'FRUIT LEFT')
 *     source?: (state) => number, // current value, re-derived every update()
 *     max?: number | ((state) => number), // fill denominator; omit to capture
 *                                          // the first observed value (a
 *                                          // counting-down bar starts full)
 *     color?: string,             // fill colour (defaults to the CSS gradient)
 *     showNumber?: boolean }      // render the numeric value beside the fill
 *
 * Value binding:
 *   - source-driven bars re-derive their value from state on every update();
 *     set()/nudge() are ignored for them (the source wins on the next update).
 *   - non-source bars are driven shell-side via set(id, v) / nudge(id, d).
 *
 * The deck is headless-safe: construct without a `doc` and it runs as pure
 * logic (this is how test/bars.test.js exercises it).
 *
 * @module ui/bars
 */

export class BarDeck {
  /**
   * @param {Document} [doc] — document to render into; omit for headless
   *   (logic-only) operation.
   */
  constructor(doc = null) {
    this.doc = doc;
    this.root = doc?.getElementById?.('overlay-bars') ?? null;
    /** @type {Map<string, {spec: object, value: number, max: number, maxSet: boolean, el: HTMLElement|null, fillEl: HTMLElement|null, numEl: HTMLElement|null}>} */
    this.bars = new Map();
  }

  /**
   * Add a bar. Re-adding an existing id replaces it in place.
   * @param {object} spec bar spec (see module docs)
   * @returns {object|null} the internal bar record, or null if the spec is unusable
   */
  add(spec) {
    if (!spec?.id) return null;
    const bar = { spec, value: 0, max: 0, maxSet: false, el: null, fillEl: null, numEl: null };
    this.bars.set(spec.id, bar);
    this._buildEl(bar);
    return bar;
  }

  /** Remove a bar by id (no-op if absent). */
  remove(id) {
    const bar = this.bars.get(id);
    if (!bar) return;
    bar.el?.remove();
    this.bars.delete(id);
  }

  /**
   * Shell-side value set. Ignored for source-driven bars (the source wins on
   * the next update).
   * @param {string} id
   * @param {number} value
   */
  set(id, value) {
    const bar = this.bars.get(id);
    if (!bar || bar.spec.source) return;
    bar.value = this._num(value);
    this._resolveMax(bar, null);
    this._refreshEl(bar);
  }

  /**
   * Shell-side value nudge. Ignored for source-driven bars.
   * @param {string} id
   * @param {number} delta
   */
  nudge(id, delta) {
    const bar = this.bars.get(id);
    if (!bar || bar.spec.source) return;
    this.set(id, bar.value + this._num(delta));
  }

  /**
   * Re-evaluate every source-driven bar against the current state and refresh
   * the DOM. Call each render/tick with the live sim state (read-only).
   * @param {object} state
   */
  update(state) {
    for (const bar of this.bars.values()) {
      if (bar.spec.source) bar.value = this._num(bar.spec.source(state));
      this._resolveMax(bar, state);
      this._refreshEl(bar);
    }
  }

  /** Remove every bar (phase transitions). */
  clear() {
    for (const bar of this.bars.values()) bar.el?.remove();
    this.bars.clear();
  }

  /**
   * Fill fraction in [0, 1] for a bar (clamped). 0 for an unknown id or a
   * non-positive max.
   * @param {string} id
   * @returns {number}
   */
  frac(id) {
    const bar = this.bars.get(id);
    if (!bar || !(bar.max > 0)) return 0;
    return Math.max(0, Math.min(1, bar.value / bar.max));
  }

  // --- internals -----------------------------------------------------------

  _num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  _resolveMax(bar, state) {
    const m = bar.spec.max;
    if (typeof m === 'number') { bar.max = m; return; }
    if (typeof m === 'function' && state) { bar.max = this._num(m(state)); return; }
    if (!bar.maxSet) { bar.max = Math.max(bar.value, 1); bar.maxSet = true; }
  }

  _buildEl(bar) {
    if (!this.doc || !this.root) return; // headless (tests)
    const el = this.doc.createElement('div');
    el.className = 'bar';
    el.dataset.id = bar.spec.id;
    if (bar.spec.label) {
      const label = this.doc.createElement('span');
      label.className = 'bar-label';
      label.textContent = bar.spec.label;
      el.appendChild(label);
    }
    const track = this.doc.createElement('div');
    track.className = 'bar-track';
    const fill = this.doc.createElement('div');
    fill.className = 'bar-fill';
    if (bar.spec.color) fill.style.background = bar.spec.color;
    track.appendChild(fill);
    el.appendChild(track);
    if (bar.spec.showNumber) {
      const num = this.doc.createElement('span');
      num.className = 'bar-num';
      el.appendChild(num);
      bar.numEl = num;
    }
    bar.el = el;
    bar.fillEl = fill;
    this.root.appendChild(el);
  }

  _refreshEl(bar) {
    if (!bar.el) return;
    if (bar.fillEl) bar.fillEl.style.width = `${(this.frac(bar.spec.id) * 100).toFixed(1)}%`;
    if (bar.numEl) bar.numEl.textContent = String(Math.max(0, Math.round(bar.value)));
  }
}