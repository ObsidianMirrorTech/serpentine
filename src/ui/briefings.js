/**
 * Briefing registry, generic scoped seen-state API, and the universal trigger
 * matcher (docs/cards.md). Pure shell-side logic — no DOM; imports only the
 * public sim API (levelById) for realm lookup, which keeps node unit tests
 * exercising the real behaviour.
 *
 * Seen-state keys are scoped strings ("level:tut3", "area:vault:dialogue-1",
 * …). Menus, game mechanics, and trigger scripts are all EQUAL consumers:
 * nothing here is privileged, and no single home owns rewatch/repeat control
 * (locked decision Q3).
 *
 * Persistence: `serpentine.briefingsSeen` (JSON array of keys) with an
 * in-memory fallback when storage throws (same pattern as progress.js).
 *
 * @module ui/briefings
 */

import { levelById } from '../sim/levels.js';

const KEY = 'serpentine.briefingsSeen';

/**
 * levelId → card spec registry. Ships with real TUT1–TUT7 copy (locked
 * 2026-12-20): fun-but-direct voice, exact level-name titles, 2–3 lines,
 * single OK button (card.js default), repeat:'always' (the placeholder
 * policy). Shard objectives always say EXIT SHARD (the registry name in
 * defs/shard/def.js). Levels without an entry fall back to PLACEHOLDER;
 * validation-realm levels get no card at all (briefingFor). Dev-time
 * override point: globalThis.__serpentine.cards.
 */
export const BRIEFINGS = {
  tut1: Object.freeze({
    id: 'tut1',
    title: 'FIRST LIGHT',
    lines: Object.freeze([
      'Five fruit stand between you and the exit.',
      'Eat them all to clear the level.',
      'FRUIT LEFT keeps count.',
    ]),
    repeat: 'always',
  }),
  tut2: Object.freeze({
    id: 'tut2',
    title: 'THE LONG SNAKE',
    lines: Object.freeze([
      'You start longer than before.',
      'Every fruit you eat makes you longer.',
      "Don't accidentally eat yourself — give your tail room.",
    ]),
    repeat: 'always',
  }),
  tut3: Object.freeze({
    id: 'tut3',
    title: 'DANGEROUS CRYSTALS',
    lines: Object.freeze([
      'Crystals kill on touch.',
      'The partition has one gap — thread it.',
      'Three fruit in each room — FRUIT LEFT tracks both.',
    ]),
    repeat: 'always',
  }),
  tut4: Object.freeze({
    id: 'tut4',
    title: 'THE RING',
    lines: Object.freeze([
      'The crystal curtain is lethal.',
      'Eat the RING first — its shield lets you pass through.',
      'Then claim the EXIT SHARD beyond the curtain.',
    ]),
    repeat: 'always',
  }),
  tut5: Object.freeze({
    id: 'tut5',
    title: 'SLOW WATERS',
    lines: Object.freeze([
      'The pillars are the only thing that kills here.',
      'Eat the chill berry to slow down.',
      'Weave through and reach the EXIT SHARD.',
    ]),
    repeat: 'always',
  }),
  tut6: Object.freeze({
    id: 'tut6',
    title: 'THE VAULT',
    lines: Object.freeze([
      'The vault door is locked.',
      'Find the key in the far corner.',
      'Nothing in this level can kill you.',
    ]),
    repeat: 'always',
  }),
  tut7: Object.freeze({
    id: 'tut7',
    title: 'FLATLAND',
    lines: Object.freeze([
      'This world is flat: no up, no down.',
      'Turns stay in your plane.',
      'Slalom the walls — mind the crystals in the gaps. The EXIT SHARD waits on the far side.',
    ]),
    repeat: 'always',
  }),
};

/**
 * Placeholder card shown at the start of every level that has no registered
 * briefing — a tutorial-purpose stand-in (user decision 2026-12-17): title
 * only, the default OK button (card.js) is the only button, and
 * repeat:'always' means every level start shows the full card. Excluded:
 * `validation`-realm levels play as-is (straight to the countdown).
 */
export const PLACEHOLDER = Object.freeze({
  id: 'placeholder',
  title: 'Tutorial',
  repeat: 'always',
});

/**
 * The card spec for a level: a registered entry wins; otherwise the
 * placeholder for every known non-validation level; null when the level is
 * unknown or validation-realm (skip straight to the countdown).
 */
export function briefingFor(levelId) {
  if (Object.prototype.hasOwnProperty.call(BRIEFINGS, levelId)) return BRIEFINGS[levelId];
  const def = levelById(levelId);
  if (!def || def.realm === 'validation') return null;
  return PLACEHOLDER;
}

// ---------------------------------------------------------------------------
// Generic seen/repeat state (Q3: everyone is a consumer)
// ---------------------------------------------------------------------------

/** @type {Set<string>} */
let seen = new Set();
/** Storage captured by loadSeen (browser: localStorage; tests: a fake). */
let store = null;

function resolveStore(explicit) {
  if (explicit !== undefined) return explicit;
  if (store) return store;
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/**
 * Load seen keys from storage (defaults to localStorage) and capture that
 * store for later saves. Absent or corrupt data falls back to an empty set;
 * a throwing store keeps an in-memory set.
 */
export function loadSeen(storage) {
  store = resolveStore(storage);
  let raw = null;
  try { raw = store?.getItem(KEY) ?? null; } catch { raw = null; }
  seen = new Set();
  if (raw) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) for (const k of arr) if (typeof k === 'string') seen.add(k);
    } catch { /* corrupt → empty */ }
  }
  return seen;
}

/** Persist seen keys. Returns false when storage failed (memory-only session). */
export function saveSeen(storage) {
  const s = resolveStore(storage);
  try {
    s?.setItem(KEY, JSON.stringify([...seen]));
    return true;
  } catch {
    return false;
  }
}

/** True when the scoped key has been seen. */
export function isSeen(key) { return seen.has(key); }

/** Mark a scoped key as seen and persist. */
export function markSeen(key) { seen.add(key); saveSeen(); }

/**
 * Clear seen keys. filter: predicate (drops keys it accepts), string prefix,
 * or omitted (clears everything). Persisted.
 */
export function resetSeen(filter) {
  if (typeof filter === 'function') seen = new Set([...seen].filter((k) => !filter(k)));
  else if (typeof filter === 'string') seen = new Set([...seen].filter((k) => !k.startsWith(filter)));
  else seen = new Set();
  saveSeen();
}

/** Sugar: clear every key under a scope prefix ("level:", "area:vault:"). */
export function resetScope(prefix) { resetSeen(prefix); }

// ---------------------------------------------------------------------------
// Universal trigger registry (Q2: interceptor pattern — data, not code paths)
// ---------------------------------------------------------------------------

/**
 * Trigger spec shape (all fields are data; a new hook = a new matcher field,
 * never new plumbing):
 *   { id?, when: { event?: 'death'|'phase'|'pickup'|..., ...matchers },
 *     unless?: { seen: key }, repeat?: 'once'|'always'|'scoped', scope?: string,
 *     card: spec | spec[], intercept?: 'before'|'replace' }
 *
 * `when.event` matches any event in the context batch; every other `when`
 * field matches against the event objects OR the context (phase, levelId…).
 * `intercept: 'before'` shows the card and lets default handling proceed;
 * `'replace'` suppresses default handling entirely (the buttons decide).
 */
export const TRIGGERS = [];

/** Register a trigger spec (dev/test hook-up point). Returns the spec. */
export function registerTrigger(spec) { TRIGGERS.push(spec); return spec; }

/**
 * Evaluate a `when` block against a context { events, state, phase, levelId }.
 * Pure — no state mutation.
 */
export function triggerMatches(when, ctx) {
  if (!when) return true;
  for (const [k, v] of Object.entries(when)) {
    if (k === 'seen') continue; // unless.seen is handled by resolveTrigger
    if (k === 'event') {
      if (!ctx.events?.some((e) => e?.type === v)) return false;
      continue;
    }
    const hit = ctx.events?.some((e) => e?.[k] === v) || ctx[k] === v;
    if (!hit) return false;
  }
  return true;
}

/** The seen key a trigger's repeat policy tracks (null → untrackable). */
export function seenKeyFor(spec) {
  if (spec.unless?.seen) return spec.unless.seen;
  if (spec.scope && spec.id) return `${spec.scope}:${spec.id}`;
  return spec.id ?? null;
}

/**
 * First trigger matching the context, honoring unless.seen + repeat policy.
 * 'once'/'scoped' gate on the seen key and mark it when fired; 'always'
 * (default) fires every time. A non-'always' trigger without a trackable key
 * behaves like 'always' (you cannot gate what you cannot remember).
 * Marks seen as a side effect (persisted).
 * @param {{events?: object[], state?: object, phase?: string, levelId?: string}} ctx
 * @returns {object|null} the matching spec
 */
export function resolveTrigger(ctx) {
  for (const spec of TRIGGERS) {
    // unless.seen suppresses regardless of repeat policy (it is a veto, not
    // a repeat gate — e.g. "never show again once the player has done X").
    if (spec.unless?.seen && isSeen(spec.unless.seen)) continue;
    if (!triggerMatches(spec.when, ctx)) continue;
    const repeat = spec.repeat ?? 'always';
    const key = seenKeyFor(spec);
    if (repeat !== 'always' && key) {
      if (isSeen(key)) continue;
      markSeen(key);
    }
    return spec;
  }
  return null;
}