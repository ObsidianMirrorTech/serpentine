/**
 * Overlay cards: title/attract, pause, game-over, level-clear. DOM-only.
 * @module ui/overlays
 */

export class Overlays {
  /** @param {Document} doc */
  constructor(doc) {
    this.doc = doc;
    this.elTitle = doc.getElementById('overlay-title');
    this.elPause = doc.getElementById('overlay-pause');
    this.elOver = doc.getElementById('overlay-gameover');
    this.elClear = doc.getElementById('overlay-levelclear');
    this.elLevels = doc.getElementById('overlay-levels');
    this.elEncy = doc.getElementById('overlay-encyclopedia');
    this.elShop = doc.getElementById('overlay-shop');
    this.elSettings = doc.getElementById('overlay-settings');
    this.elFinalScore = doc.getElementById('final-score');
    this.elFinalBest = doc.getElementById('final-best');
    this.elOverReason = doc.getElementById('over-reason');
    this.elClearScore = doc.getElementById('clear-score');
    this.elClearCredits = doc.getElementById('clear-credits');
    this.elClearNext = doc.getElementById('clear-next');
    this.elBtnNext = doc.getElementById('btn-next');
    this.elHudLevel = doc.getElementById('hud-level');
    this.elCountdown = doc.getElementById('countdown');
    this.elCountDigit = doc.getElementById('countdown-digit');
  }

  show(name) {
    if (this.elTitle) this.elTitle.hidden = name !== 'title';
    if (this.elPause) this.elPause.hidden = name !== 'pause';
    if (this.elOver) this.elOver.hidden = name !== 'gameover';
    if (this.elClear) this.elClear.hidden = name !== 'levelclear';
    if (this.elLevels) this.elLevels.hidden = name !== 'levels';
    if (this.elEncy) this.elEncy.hidden = name !== 'encyclopedia';
    if (this.elShop) this.elShop.hidden = name !== 'shop';
    if (this.elSettings) this.elSettings.hidden = name !== 'settings';
  }

  hideAll() {
    this.show('');
  }

  /**
   * @param {number} score
   * @param {number} best
   * @param {string} reason human-readable death cause
   */
  showGameOver(score, best, reason) {
    if (this.elFinalScore) this.elFinalScore.textContent = String(score);
    if (this.elFinalBest) this.elFinalBest.textContent = String(best);
    if (this.elOverReason) this.elOverReason.textContent = reason;
    this.show('gameover');
  }

  /**
   * Level-clear win card. `nextName` empty = no further level (menu only).
   * @param {number} score
   * @param {string} nextName
   * @param {number} [credits] current credit balance
   */
  showLevelClear(score, nextName, credits = 0) {
    if (this.elClearScore) this.elClearScore.textContent = String(score);
    if (this.elClearCredits) this.elClearCredits.textContent = String(credits);
    if (this.elClearNext) this.elClearNext.textContent = nextName ? `Next: ${nextName}` : '';
    if (this.elBtnNext) this.elBtnNext.hidden = !nextName;
    this.show('levelclear');
  }

  /** Show the active level's name in the HUD. */
  setLevel(name) {
    if (this.elHudLevel) this.elHudLevel.textContent = name || '—';
  }

  /**
   * Big level-start countdown digit (3/2/1/GO). Empty text hides it.
   * The pop animation restarts on every digit change.
   * @param {string} text
   */
  showCountdown(text) {
    if (!this.elCountdown || !this.elCountDigit) return;
    if (!text) {
      this.elCountdown.hidden = true;
      return;
    }
    this.elCountDigit.textContent = text;
    // Restart the CSS pop animation for the new digit.
    this.elCountDigit.style.animation = 'none';
    void this.elCountDigit.offsetWidth; // reflow
    this.elCountDigit.style.animation = '';
    this.elCountdown.hidden = false;
  }
}

/** DEATH_REASONS from sim → human text. */
export const DEATH_TEXT = {
  wall: 'You hit the wall.',
  bounds: 'You flew off the edge of the world.',
  self: 'You ate yourself.',
  crystal: 'A crystal got you.',
  starve: 'You starved in the void.',
  door: 'You slammed into a door.',
};