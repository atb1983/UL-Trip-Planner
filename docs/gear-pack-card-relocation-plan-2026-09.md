# Gear pack card relocation + pack advice card — plan (2026-09)

**Status:** PLANNED, nothing implemented. No source file has been changed for
this work. This document exists so the next session starts from the verified
shape instead of re-deriving it — the shape changed twice while reading the code
(see §2), and both earlier readings were wrong.

**Agreed in conversation:** the Category Distribution card leaves the Active Trip
side stack for the **Edit Pack modal's Summary segment**, and a new "pack advice"
card takes its place on the canvas.

---

## 1. Why the card moves

The Category Distribution card (per-category weight share) is a *settled report*,
not a live planning surface. It also costs the user a whole card in the AT side
stack to say something the pack list can carry inline.

## 2. Three readings of the target, and why only the last is right

This is the part worth keeping. Each revision was driven by reading the actual
mount path.

**Reading 1 — "a different panel", so the highlight dies as invisible.**
`Pack Summary & Checklist` (`.scab-title`) is at
`src/panels/GearOptimizerPanel.mjs:4247`. It looks like the target and **it is
not.** `grep -c "gp-group-h" src/panels/GearOptimizerPanel.mjs` → `0`: that panel
never renders the pack list, so the `.gp-group-h` headers that carry the
highlight's click handler do not exist there.
**Do not move the card into the Gear Optimizer panel.** If the next reader greps
for "pack summary" and finds this card, that is the wrong destination.

**Reading 2 — "the modal", so the highlight becomes visible and worth keeping.**
`src/views/widgets/GearPackWidget.mjs:1687`:
`GP_EDIT_SEG_MODES = ['edit','deadweight','summary']`, with
`summary: ['widget.gearpack.seg.summary', 'Summary']` (`:1701`) and the header
comment calling the summary phase a *"read-only card"* (`:1636`).

**Reading 3 — correct: the Summary segment is not a separate surface.**
`GearPackWidget.mjs:2018`:

```js
var mountProps = Object.assign({}, props || {}, mode === 'summary'
  ? { forceEdit: false, mode: 'summary', readOnly: true, activeTripSummary: false }
  : { forceEdit: true,  mode: 'checklist', readOnly: false, ... });
try { mountCanvas(mainEl, mountProps); } catch (_) {}
```

The Summary segment **is `GearPackWidget`, rendered read-only.** So the card
becomes a *section inside the read-only summary render*, not a second widget
instance mounted into a host `<div>`.

## 3. The highlight is dropped — for the right reason

The bidirectional highlight (`GearPackWidget.mjs:4640-4657`): clicking a category
group header (`.gp-group-h`) also adds `.gc-row-highlight` for 1400 ms and calls
`scrollIntoView` on the matching row in `#at-side-category-content`.

- **Scroll:** drops because both cards are on the same screen. Scrolling a modal
  to reach a row already visible is a regression.
- **Highlight:** drops because the card now lives in a **different mode of the
  same widget**. The click fires from the *editing* list; the row does not exist
  in `summary` mode. The alternatives are "drop it" or "switch the user to
  Summary and flash a row", and the second is worse than the first.

Deleting it is a real loss of the "I clicked *Clothing* → what share is that?"
link, but the cross-surface flash was a poor answer anyway: transient, and aimed
at a surface the user often could not see. See §5 for the replacement.

## 4. Change list

Steps 1–5 are the move. Step 6 is the replacement and is deliberately separable
so a regression in either is attributable.

| # | file | change |
|---|---|---|
| 1 | `src/views/widgets/GearPackRender.mjs` | add the distribution section to the read-only summary render, reading the numbers the list already computed. **Summary mode only** (confirmed) — never show a distribution computed from a half-ticked checklist. |
| 2 | `src/views/widgets/GearPackWidget.mjs:4640-4657` | delete the highlight block |
| 3 | `src/views/widgets/GearPackWidget.mjs:2083-2088` | drop the `#at-side-category-content` repaint from `_refreshSideWidgets` |
| 4 | `src/views/widgets/GearWeightWidget.mjs:618-624` | same, in `_refreshSideAndPack` |
| 5 | `src/views/ActiveTripView.mjs:13710-13722` + `src/views/ActiveTripView.html` | remove the `at-side-category-content` host, its mount, and the collapse rule at `ActiveTripView.html:7464` |
| 6 | `src/views/widgets/GearPackWidget.mjs` (`.gp-group-h`, style at `:5832`) | **replacement:** put the share on the category header, e.g. `Clothing · 1.2 kg · 34%` — always visible, every mode, no second card |
| 7 | tests | `GearPackWidget.tests.js` (976 assertions), `ActiveTripView.tests.js` (2531) — both assert the current slot structure |

Note on 3 and 4: today **two other widgets** repaint the distribution card on
every pack tick, weight edit, worn toggle and confirm. That coupled-repaint
contract moves with the card. Whichever host it lands in, the repaint must keep
working — a card whose numbers go stale on the next pack tick is the failure mode
to test for.

Note on the no-rebuild contract: `GearCategoryWidget` is the reference
implementation for patch-don't-rebuild (`GearCategoryWidget.norerefresh.tests.js`
counts `innerHTML` writes; the `.gc-card` `::after` sheen restarts on a fresh
node). Relocating must not reintroduce a from-scratch rebuild.

## 5. The new card: promote, don't reinvent

The user's feature — *"if you swap X for Y you can save …"* — **already exists**:

- `_strategyModeDelta(mode, wxCtx, draft)` — `src/views/widgets/GearPackCore.mjs:1699`,
  already **exported** (see the export list at `:4520`), returning
  `{ identical, dropped, added, dwG }`.
- already rendered at `src/views/widgets/GearPackRender.mjs:834`.

So the advice card is a **promotion** of a comparison most users never notice (it
is currently a chip), not new logic. The strategy chip (Manual / Recommended /
Ultralight) is the natural control: "what would change if you chose differently?"

Design decisions taken:
- The card **reads, it never computes.** Every number comes from an existing
  owner (`_strategyModeDelta`, `gearRowWeight`, `gearPackChecklistProgress`).
  Two bugs this session were exactly this mistake: the Gear Performance card
  describing the **closet** instead of the **pack**, and a raw used-state read
  that found zero deadweight because that store is keyed *normalised*.
- **The empty state is designed first.** "Nothing packed yet" and "nothing worth
  swapping" are different states; both must be honest. An advice card is where
  invention creeps in — this session removed a fabricated "High winds — gust
  risk" severity chip built from the trip's *activity*.
- **It must not restate the count.** The hero already owns `1/16 packed`. The
  card's headline is the *decision* ("Ultralight would save 180 g").
- **It is advice, not a gate** — pre-deploy, the gear stack is where people go to
  pack, so keep an obvious route into the pack.

Open questions still unanswered:

1. **Does tapping a swap apply it, or only name it?** Default: **name it only.**
   Auto-applying rewrites someone's checklist and needs explicit consent.
2. **Is "prioritizing comfort" just `recommended`?** Default: **yes** — map the
   copy onto the three real modes rather than inventing a fourth. A real comfort
   mode is a much larger change: it flows through `LAYER_SETS`, the tier ladders,
   the catalog's `strategies` axis, and the gear-parity gate that checks 5,184
   plans. Not in this change.
3. **Where does the strategy chip live?** It is currently in the pack widget. Two
   controls for one setting is the nested-control / dual-owner problem — either
   the card becomes the chip's home and the pack's reads from it, or the card
   proposes a mode rather than owning it.

## 6. Working notes

- `src/views/ActiveTripView.html` sits next to another session's uncommitted
  work in the shared checkout. Touch only the `at-side-category-content` host and
  its collapse rule; stage nothing else from that file.
- Pre-existing baseline: `src/panels/panel-content.tests.js` has 3 known
  failures unrelated to gear.
- Related finding, same area, documented separately:
  [`weather-live-fetch-unreachable-2026-09.md`](./weather-live-fetch-unreachable-2026-09.md)
  — live weather never leaves the browser, which also means the gear engine's
  weather context is currently the fallback, not real weather.
