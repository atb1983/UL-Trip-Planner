# ADR 2026-10-20 — The pantry is the shopping list's only "have it" state

## Status
Accepted (implemented, tested).

## Context
`td_meal_library` (`src/stores/mealLibraryStore.mjs`) carried TWO per-trip item
maps for one question:

```js
pantry:   { [tripKey]: { [itemKey]: true } },
shopping: { [tripKey]: { [itemKey]: 'got' } },
```

`pantry` meant "I own this" and `shopping` meant "I ticked this off as bought".
The shopping tab rendered three groups from them (to buy, Bought, Already own),
and the shelf only listed `pantry` entries. So after a full shop the list said
"Everything on this list is bought." while the Pantry card said "Nothing here
yet — tap I own this". Two documents, one fact, two answers — and the bought
items never reached the pantry the plan rows read (`_mealPantry`), so a row kept
saying "2 to buy" after both ingredients had been ticked off.

The user's request was explicit: "remove the bought system, the bought is the new
pantry."

## Decision
One state. Ticking a row off the shopping list writes the PANTRY; the list is the
items the pantry does not name. Concretely:

- `setPantryItem(trip, item, true|false)` is the only item write. Its false
  direction is what "Put back" and "Start the list over" call.
- The retired `shopping` document is **migrated on read**, not dropped: every
  `'got'` mark in an existing document becomes a pantry entry for that trip
  (`readState`), because those marks are purchases the user already made. The
  field is not carried into the in-memory state, so the next write removes it.
- `getShopping`/`setShoppingItem` are deleted rather than kept as aliases: an API
  that writes a second state is how the two surfaces drifted apart again.
- Tab and card copy follow the single state: the tab is "Shopping list / Pantry",
  the bar counts what is in the pantry of what the trip needs, and the all-owned
  list says so with its one undo.

## Consequences
- No user action is lost: old bought marks appear on the shelf after the upgrade.
- The plan-row pantry chip, the shopping list and the shelf can no longer
  disagree — they read the same map.
- "Bought" survives only as an action word ("Mark all bought"), never as a stored
  state. A future per-purchase history (when it was bought) would need a new,
  additive field; the migration path is a version bump on the same document.
- Rollback: re-adding a `shopping` map would start empty (the old field is gone
  from rewritten documents), so the rollback story is "put the shelf back on the
  list", not "restore ticks".

## Tests
- `src/stores/mealLibraryStore.pantry.tests.js` — the write contract, the legacy
  `'got'` fold, the field being dropped by the next write, per-trip scoping, and
  `clearTrip`.
- `src/panels/HydrationAndNutritionTrackerPanel.tests.js` — the bought row lands
  in the shelf column, the bar counts pantry/total, the bulk reset writes only
  the false direction, and no `data-hnp-got` control remains.
- `e2e/hydration-panel-layout.spec.mjs` — a real browser: ticking the first row
  removes it from the list card and puts it in the pantry card; the pantry answer
  on the plan row follows.
