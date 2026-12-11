/**
 * Progression store (shell-side, ClusterTruck-inspired split pool).
 *
 * localStorage schema (`serpentine.progress`):
 *   { version, unlocked: string[], bests: {levelId: score},
 *     credits: number, upgrades: string[], inventory: {itemId: count},
 *     dev: boolean }
 *
 * Rules (LOCKED in TODO.md):
 *  - Per-level score banks ONLY on completion; dying discards the run.
 *  - Global score is DERIVED (sum of bests), never stored separately.
 *  - Credits grow on every completion, even when the best doesn't improve.
 *  - Unlocks are linear: completing a level unlocks its outcome's nextLevel.
 *  - Migrations: v1 → v2 prepends the tutorial-realm chain head to old
 *    unlock lists (v1 stores unlock mid-chain, e.g. ['level1']).
 *
 * Pure logic: storage is injected (defaults to globalThis.localStorage) so
 * unit tests can pass a fake. The sim never touches this module.
 * @module progress
 */

import { LEVELS } from './sim/levels.js';

const KEY = 'serpentine.progress';
const VERSION = 2;

/** @returns fresh default progression: only the first level unlocked. */
export function defaultProgress() {
  return {
    version: VERSION,
    unlocked: ['tut1'],
    bests: {},
    credits: 0,
    upgrades: [],
    inventory: {},
    dev: false,
  };
}

/**
 * Load progression, or defaults when storage is unavailable/corrupt.
 * v1 stores migrate forward (chain head unlocked); unknown versions fall
 * back to defaults (forward-compat: wipe + rebuild).
 * @param {Storage} [storage]
 */
export function loadProgress(storage) {
  const store = storage ?? globalThis.localStorage;
  let raw = null;
  try { raw = store?.getItem(KEY) ?? null; } catch { raw = null; }
  if (!raw) return defaultProgress();
  try {
    const p = JSON.parse(raw);
    if (!p || !Array.isArray(p.unlocked)) return defaultProgress();
    // Shape guard: fill anything missing so callers can rely on the schema.
    let unlocked = p.unlocked.filter((x) => typeof x === 'string');
    if (p.version === 1) {
      // v1 → v2: pre-tutorial-realm stores unlock mid-chain, which would
      // leave the new front levels unreachable. Ensure the chain head is
      // unlocked; bests/credits/inventory carry over untouched.
      if (!unlocked.includes(LEVELS[0].id)) unlocked = [LEVELS[0].id, ...unlocked];
    } else if (p.version !== VERSION) {
      return defaultProgress();
    }
    return {
      version: VERSION,
      unlocked,
      bests: (p.bests && typeof p.bests === 'object') ? { ...p.bests } : {},
      credits: Number.isFinite(p.credits) ? p.credits : 0,
      upgrades: Array.isArray(p.upgrades) ? p.upgrades : [],
      inventory: (p.inventory && typeof p.inventory === 'object') ? { ...p.inventory } : {},
      dev: p.dev === true,
    };
  } catch {
    return defaultProgress();
  }
}

/**
 * Persist progression. Returns true when written (false if storage failed —
 * progression then lives in memory for this session only).
 * @param {Object} progress
 * @param {Storage} [storage]
 */
export function saveProgress(progress, storage) {
  const store = storage ?? globalThis.localStorage;
  try {
    store?.setItem(KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

/** Wipe progression back to defaults and persist. @param {Storage} [storage] */
export function resetProgress(storage) {
  const p = defaultProgress();
  saveProgress(p, storage);
  return p;
}

/** Derived global score: sum of per-level bests. Never stored. */
export function globalScore(progress) {
  let total = 0;
  for (const v of Object.values(progress.bests)) {
    if (Number.isFinite(v)) total += v;
  }
  return total;
}

/** True when the level is unlocked. */
export function isUnlocked(progress, levelId) {
  return progress.unlocked.includes(levelId);
}

/**
 * Bank a level completion.
 *  - bests[levelId] = max(old, score)
 *  - credits += reward?.credits (always, even without a new best)
 *  - unlocks outcome.nextLevel when present
 *  - inventory picks are credited via creditItem() separately
 * @param {Object} progress mutated + returned
 * @param {string} levelId
 * @param {number} score
 * @param {{credits?: number, reward?: {credits?: number}, nextLevel?: string|null}} [outcome]
 *        Credits may sit directly on the outcome or nested under `reward`
 *        (the level-descriptor shape).
 * @returns {{progress: Object, improved: boolean, best: number}}
 */
export function bankWin(progress, levelId, score, outcome = {}) {
  const prev = Number.isFinite(progress.bests[levelId]) ? progress.bests[levelId] : 0;
  const s = Math.max(0, Math.floor(score));
  const improved = s > prev;
  if (improved) progress.bests[levelId] = s;
  const credits = Number.isFinite(outcome.credits)
    ? outcome.credits
    : (Number.isFinite(outcome.reward?.credits) ? outcome.reward.credits : 0);
  if (credits > 0) progress.credits += credits;
  if (outcome.nextLevel && !progress.unlocked.includes(outcome.nextLevel)) {
    progress.unlocked.push(outcome.nextLevel);
  }
  return { progress, improved, best: Math.max(prev, s) };
}

/** Credit one consumable to the global inventory. Mutates + returns progress. */
export function creditItem(progress, itemId, n = 1) {
  progress.inventory[itemId] = (progress.inventory[itemId] ?? 0) + n;
  return progress;
}

/**
 * Spend credits. Refuses when the balance is insufficient (spending never
 * touches the global score). Mutates + returns progress.
 * @returns {boolean} true when the spend succeeded
 */
export function spendCredits(progress, amount) {
  if (!Number.isFinite(amount) || amount <= 0) return false;
  if (progress.credits < amount) return false;
  progress.credits -= amount;
  return true;
}