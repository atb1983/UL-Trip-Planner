# ADR 2026-10-21 — A day's water and food check-ins are entries, and a stale journal save merges them

## Status
Accepted (implemented, tested).

## Context
The Trip Dialer's on-trail cards needed to answer "how much have I drunk today
against today's target, and when did I last eat?" Neither fact existed anywhere
the app could read:

- the journal's `waterConsumed` is an **editable slider** (a number a user can
  type), so a reminder computed from it would be a reminder about a form field;
- food lived only in free-text moments, which carry no amount and no kind;
- the meal plan holds what was *planned*, never what was *done*.

The user's decision (plan decision 5) was that the log lives on the journal day
but is its own list. Folding it into `dayData.moments` was rejected: a moment is
the trip's story ("the pass opened at dawn"), an intake line is a measurement
with a kind and an amount, and putting a structured number into a free-text list
means every reader has to parse prose.

The risk that shaped the implementation: the journal editor holds a whole
document in memory and saves it back on every edit. A check-in written by the
dialer while the editor is open would be silently deleted by the editor's next
save — the same lost-update the legacy quick-notes rehoming had already fixed
once.

## Decision
One additive list per day, one writer, one reader, and a merge on save.

- **Shape.** `dayData.intake: Array<{ id, time, kind?, amountMl?, label? }>`,
  bounded in `_normalizeIntake`: 200 entries per day, `amountMl` clamped to
  5000 and integers only, `label` whitespace-collapsed and cut at 120 chars,
  `kind` one of `water|food` (anything else is dropped, not coerced). The field
  is **optional and additive** — a document written before this ADR reads as an
  empty list, and no migration runs.
- **Writer.** `JournalService.appendIntake(entry)` is the only way an entry
  appears. It stamps the id and the time (`HH:MM`, now when the caller did not
  state one), pushes onto the day, and saves through the normal path. A water
  entry also adds its litres to that day's `waterConsumed`, so the journal's own
  hydration tile follows the check-ins.
- **Reader.** `JournalService.readIntake(dayKey)` returns the day's entries
  oldest-first through the same migration every other journal read uses, so no
  caller knows the storage shape. The dialer's cards read **events**, never the
  slider — which is why a hand-typed figure can never fabricate or suppress a
  reminder.
- **Merge, not replace.** `saveJournalState` calls `_mergeIntakeFromStored`
  before writing: any stored entry whose `id` the incoming state does not name is
  carried forward and the list is re-sorted by time. Consequences that are
  deliberate: a stale editor cannot drop a check-in, and a check-in cannot be
  edited through the editor (there is no per-entry edit UI; removing one is a
  future action with its own decision about what it means for `waterConsumed`).
- **No invented calories.** A food entry carries a label and a time, never an
  energy estimate — the app does not know what a snack weighed or what was in
  it. The dialer's food card therefore measures **time since the last entry**
  against a derived gap, not kcal.
- **Free tier.** `JournalService` loads unconditionally and the journal's
  `hydration` section is ungated (`gate: null`); the log is not behind
  `plugin_journal`.

## Consequences
- **The journal does not render the log yet.** The entries are written, read and
  counted by the Trip Dialer's cards, and the journal's hydration tile follows
  them through `waterConsumed`, but no journal surface lists the check-ins
  themselves (`grep intake` in the journal widgets and panel is empty). A user
  who wants to see or correct what they logged needs that list; it is a small
  additive render over `readIntake` and it does not change this shape.
- The two on-trail cards have a real substrate: `water_refill` compares today's
  logged ml against the **per-day** target (`waterPerDay` on the scenario
  result — a trip total would report "behind" every day of a multi-day trip),
  and `food_checkin` compares the last food entry's age against a derived gap.
- The slider and the log can still disagree in one direction (a user hand-edits
  `waterConsumed` up); the dialer ignores the slider, so the disagreement is
  visible only in the journal tile. A future "recompute the tile from the log"
  is a one-way read, not a second state.
- Rollback: `intake` can be dropped from `_normalizeIntake` and the field simply
  stops being read; the documents keep the data, so the story reverses cleanly.
  A future version bump on the journal document is the place for a destructive
  change, not here.
- The list is per **day** (`dayData`), not per trip, which is what the cards
  need; a trip-level roll-up would be a derived read over the days.

## Tests
- `src/services/JournalService.tests.js` — `appendIntake` round-trips and stamps
  an id + time; `readIntake` returns the day's entries oldest-first;
  **`saveJournalState` merges by id** (an entry written while a stale state was
  in memory survives the save — the lost-update regression); a water entry bumps
  `waterConsumed`; an entry with no `kind` renders like any moment; the bounds
  hold (amount clamped, label cut, 200-entry cap).
- `src/views/widgets/TripDialerWidget.tests.js` — `water_refill` measures the
  logged amount against the per-day target and goes quiet on pace; its "Log
  250 ml" action appends and the card's number rises; `food_checkin` fires on a
  stale gap and goes quiet after a food entry.
- `src/services/HydrationScenario.tests.js` — `waterPerDay` / `foodPerDay` are
  the trip total divided by the days, and neither equals the total.
