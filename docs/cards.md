# Cards, briefings & the universal trigger system

The shell's one modal surface and the one place "something should happen and
show a card" gets decided. It covers level briefings, dialogue sequences,
confirmations, and data-driven trigger cards. **The death screen is not
special-cased anywhere** — death is just another event the trigger system can
hook (locked decision Q2).

Three files, clean layering:

| Path | Owns |
|---|---|
| `src/ui/card.js` | `CardDeck` — the modal component (render, input, queue) |
| `src/ui/briefings.js` | `BRIEFINGS` registry, generic seen/repeat state, trigger matcher |
| `src/main.js` | wiring: the event chokepoint, the `briefing` phase, dev hooks |

Everything here is **view/shell-only** (golden rule 5): no card, trigger, or
seen-key ever touches sim state or the replay log. `briefings.js` is pure
(no DOM, no sim imports) so `node:test` exercises the real logic.

---

## CardDeck (`src/ui/card.js`)

```js
const cards = new CardDeck(doc, { onAnyInput: () => { synth.ensure(); music.resume(); } });
cards.showCard({
  id: 'tut7-brief',          // optional
  title: 'FLATLAND',
  lines: ['This arena is flat.', 'Find the exit shard.'],
  tint: '#123456',           // optional CSS background shorthand for the backdrop
  dismissible: false,        // Esc/P only closes when true
  buttons: [                 // data descriptors with arbitrary callbacks
    { label: 'OK', primary: true, action: () => beginCountdown() },
  ],
});
```

- `showCard(spec)` — renders immediately, or **enqueues** when a card is already
  open (dialogue sequences). The next card renders as the current one closes.
- `isOpen()` — true while a card is on screen (queued-only does not count).
- `flush()` — discard the queue and close. Call on **hard phase transitions**
  (`startGame`, `toAttract`) so a stale card can never leak into a new level.
- `_buttonsOf(spec)` — the spec's buttons, or a single inert `{label:'OK',
  primary:true}` when none are given.

### Input contract (keyboard + touch only — `controls.js` has no gamepad)

| Key | Action |
|---|---|
| Enter / Space | activate the highlighted button (default: the primary) |
| ← / → | cycle the highlight when there is more than one button |
| Esc / P | **swallowed** while open (modal exclusion); dismisses only when `dismissible: true` |
| touch | real DOM buttons (click) |

**Touch compatibility is mandatory (locked 2026-12-17):** every card ships with
at least the default OK button, and buttons are real DOM `<button>`s with
`click` listeners — a tap fires `click` natively, so every card is fully
operable by touch with zero extra wiring. Keyboard Enter/Space/←→ is an
*additional* path, never the only one. The same rule applies to all UI:
never gate an action behind a key press alone.

### Why the exclusion is airtight

CardDeck listens on `window` in the **capture** phase; `controls.js` listens on
`window` in the **bubble** phase. A real keydown targets the focused element, so
the capture pass hits CardDeck first; on any handled key it calls
`stopPropagation()`, and the event never reaches the bubble-phase game handlers.
Precedence while open: **card > pause menu > gameover/levelclear**. (The only
case where both fire is an event dispatched directly on `window` — a test
artifact, never real input.)

`_render` is headless-safe (`if (!this.el) return`): state stays consistent and
the DOM stays inert, so the deck can be driven in node tests.

---

## Briefings registry + seen state (`src/ui/briefings.js`)

### Registry

```js
export const BRIEFINGS = {};                 // levelId → card spec
export const PLACEHOLDER = Object.freeze({   // fallback card (below)
  id: 'placeholder', title: 'Tutorial', repeat: 'always',
});
export function briefingFor(levelId) { ... } // spec, or null
```

Resolution order: a registered `BRIEFINGS` entry wins; otherwise the
**PLACEHOLDER** — a title-only card with the default OK button — shows at the
start of every known non-validation level (`repeat: 'always'`: every level
start, replays included; user decision 2026-12-17). `validation`-realm levels
(VOID1) and unknown ids return `null` → straight to the countdown. Replace the
placeholder with real copy by adding a `BRIEFINGS` entry.

### Generic scoped seen/repeat API (locked decision Q3)

Seen keys are **scoped strings** — `"level:tut3"`, `"area:vault:dialogue-1"`.
Menus, game mechanics, and trigger scripts are all **equal** consumers; nothing
is privileged and no single home owns rewatch/repeat control.

```js
loadSeen(storage?)        // load + capture the store (browser: localStorage; tests: a fake)
saveSeen(storage?)        // persist; returns false when storage failed (memory-only session)
isSeen(key)               // true when the scoped key has been seen
markSeen(key)             // mark + persist
resetSeen(filter?)        // filter: predicate | string prefix | omitted (clears everything)
resetScope(prefix)        // sugar: clear every key under a scope prefix
```

Persistence: `serpentine.briefingsSeen` (JSON array of keys) with an in-memory
fallback when storage throws (same pattern as `progress.js`). The store is
captured at `loadSeen` time so `markSeen`/`resetSeen` persist without each call
needing the storage handle. `RESTART PROGRESS` clears it (wired in `main.js`, so
`progress.js` stays storage-pure with no `ui/` dependency).

---

## Universal trigger system (locked decision Q2 — interceptor pattern)

A trigger is **data**, never a new code path. Adding a new hook = adding a new
matcher field, never new plumbing.

```js
{
  id?: string,
  when: { event?: 'death'|'phase'|'pickup'|…, ...matchers },
  unless?: { seen: key },                 // veto: suppress once this key is seen
  repeat?: 'once' | 'always' | 'scoped',  // default 'always'
  scope?: string,                         // namespaces the seen key for repeat:'scoped'
  card: spec | spec[],                    // what to show
  intercept?: 'before' | 'replace',       // default 'before'
}
```

### Matcher semantics (`triggerMatches(when, ctx)`)

`ctx` is `{ events, state, phase, levelId }`.

- `when.event` matches when **any** event in the batch has that `type`.
- Every other `when` field matches against the event objects **or** the context
  (`phase`, `levelId`, …) — e.g. `{ event: 'death', cause: 'wall' }` needs a
  death event whose `cause` is `'wall'`.
- `seen` is skipped here (handled by `resolveTrigger`).
- An empty/absent `when` matches everything.

### Resolution (`resolveTrigger(ctx)`)

First matching spec wins, honoring:

1. `unless.seen` — a **veto** (suppresses regardless of repeat policy).
2. `repeat` — `'once'`/`'scoped'` gate on the seen key and **mark it when
   fired**; `'always'` (default) fires every time. A non-`'always'` trigger
   without a trackable key behaves like `'always'` (you cannot gate what you
   cannot remember).

`seenKeyFor(spec)` resolves the tracked key: `unless.seen` > `` `${scope}:${id}` ``
> `id` > `null`.

### `intercept`

- `'before'` (default) — show the card and let default handling proceed beneath it.
- `'replace'` — suppress default handling entirely; the card's buttons decide
  (e.g. a death card whose buttons offer retry/quit instead of the gameover screen).

---

## Integration (`src/main.js`)

### The chokepoint

The whole event batch from `step(state)` is offered to the trigger system
**before** any default handling:

```js
const verdict = cardIntercept({ events, state, phase, levelId: levelDef.id });
if (!verdict.replace) {
  for (const ev of events) { scene.onEvent(ev); routeEvent(ev); }
  // …death/win/hud handling…
}
```

`cardIntercept` resolves a trigger, shows its card(s), and returns
`{ replace }`. Phase changes notify the same chokepoint via `notifyPhase`
(informational — verdicts on phase events are ignored because default handling
already ran).

### The `briefing` phase

`startGame()` checks `briefingFor(levelId)`; a registered spec (that passes its
`repeat` gate) shows the card over the **frozen** world and sets
`phase = 'briefing'`. The card's buttons run `beginCountdown()`. Levels without
a card skip straight to the countdown. `'briefing'` joins `simFrozen`, the
frame guard, and the music-duck set, and is excluded from pause/menu input.

### Dev / test hooks

`globalThis.__serpentine.cards` exposes `{ show, flush, isOpen, isSeen,
markSeen, resetSeen, resetScope, registerTrigger, triggers, emit }` — the
hook-up point for dev and tests without touching the registry by hand.

---

## Recipes

**Add a level briefing** — put a spec in the registry:

```js
// src/ui/briefings.js
BRIEFINGS.tut8 = {
  title: 'THE VAULT',
  lines: ['Doors only open from the inside.'],
  repeat: 'once',                 // show only the first time
};
```

**Add a trigger card** (dev console or a module):

```js
registerTrigger({
  id: 'first-death',
  when: { event: 'death' },
  repeat: 'once',
  intercept: 'before',
  card: { title: 'Walls bump — only pillars kill.', buttons: [{ label: 'OK', primary: true }] },
});
```

**Add a new matcher field** — extend `triggerMatches` with one `if`, and the
field is available to every `when` block. No new trigger type, no new code path.