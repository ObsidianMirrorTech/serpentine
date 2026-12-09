/**
 * Live HUD: score, best (localStorage), TEMPO readout, PHASE/SLOW/PRISM
 * countdown chips, combo bar, mode badge. DOM-only; no sim logic.
 * @module ui/hud
 */

const BEST_KEY = 'serpentine.best';

export class Hud {
  /** @param {Document} doc */
  constructor(doc) {
    this.doc = doc;
    this.elScore = doc.getElementById('hud-score');
    this.elBest = doc.getElementById('hud-best');
    this.elTempo = doc.getElementById('hud-tempo');
    this.elCombo = doc.getElementById('hud-combo');
    this.elComboFill = doc.getElementById('hud-combo-fill');
    this.elChips = doc.getElementById('hud-chips');
    this.elMode = doc.getElementById('hud-mode');
    this.best = this._loadBest();
    if (this.elBest) this.elBest.textContent = String(this.best);
    this._chipSig = '';
  }

  _loadBest() {
    try {
      const v = Number(globalThis.localStorage?.getItem(BEST_KEY));
      return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
    } catch {
      return 0;
    }
  }

  saveBest(score) {
    if (score > this.best) {
      this.best = Math.floor(score);
      try {
        globalThis.localStorage?.setItem(BEST_KEY, String(this.best));
      } catch { /* storage unavailable */ }
    }
    if (this.elBest) this.elBest.textContent = String(this.best);
  }

  /** Set the BEST readout directly (progression store owns the value now). */
  setBest(value) {
    this.best = Math.max(0, Math.floor(value));
    if (this.elBest) this.elBest.textContent = String(this.best);
  }

  /**
   * Refresh from world state.
   * @param {import('../sim/world.js').WorldState} state
   * @param {number} tickMs current tick duration
   * @param {number} comboWindowTicks
   * @param {boolean} [invertOn] invert-vertical steering is active (V)
   * @param {boolean} [slowOn] spacebar slowdown is engaged (space)
   */
  update(state, tickMs, comboWindowTicks, invertOn = false, slowOn = false) {
    if (this.elScore) this.elScore.textContent = String(state.score);
    if (this.elTempo) this.elTempo.textContent = `${Math.round(1000 / tickMs)}t/s`;
    if (this.elMode) this.elMode.textContent = state.mode.toUpperCase();

    // Combo bar.
    const frac = state.combo > 0
      ? Math.max(0, Math.min(1, state.comboTicks / comboWindowTicks))
      : 0;
    if (this.elCombo) this.elCombo.classList.toggle('active', state.combo > 1);
    if (this.elComboFill) this.elComboFill.style.width = `${(frac * 100).toFixed(1)}%`;

    // Effect chips (INV is a persistent toggle, no countdown).
    const chips = [];
    if (state.shieldActive) chips.push(['SHIELD ON', '']);
    else if ((state.inventory.shield ?? 0) > 0) chips.push(['SHIELD', state.inventory.shield]);
    if (invertOn) chips.push(['INV', '']);
    if (slowOn) chips.push(['½ SPEED', '']);
    if (state.phaseTicks > 0) chips.push(['PHASE', state.phaseTicks]);
    if (state.slowTicks > 0) chips.push(['SLOW', state.slowTicks]);
    if (state.prismTicks > 0) chips.push(['×2', state.prismTicks]);
    if (state.starveTicks > 0) chips.push(['STARVE', state.starveTicks]);
    const sig = chips.map((c) => c.join('')).join('|');
    if (sig !== this._chipSig && this.elChips) {
      this._chipSig = sig;
      this.elChips.textContent = '';
      for (const [label, ticks] of chips) {
        const span = this.doc.createElement('span');
        span.className = 'chip';
        span.dataset.label = label;
        span.textContent = ticks === '' ? label : `${label} ${ticks}`;
        this.elChips.appendChild(span);
      }
    } else if (this.elChips && chips.length) {
      // Update tick counts in place.
      const spans = this.elChips.children;
      for (let i = 0; i < chips.length && i < spans.length; i++) {
        spans[i].textContent = `${chips[i][0]} ${chips[i][1]}`;
      }
    }
  }
}