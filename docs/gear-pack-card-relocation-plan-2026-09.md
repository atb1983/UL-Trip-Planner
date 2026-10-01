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
- **Weather additions carry TWO tiers, and must.** The gear engine has two
  distinct verdicts: the requirement ladder (`_detectMissingMandatory` /
  `_mustReason`) and the advisory-only triggers. Per the engine doc only the
  rain and wind advisories are actually wired into the ladder; most triggers stay
  advisory. So the card labels them **Needed** vs **Suggested** rather than
  presenting every trigger as a requirement — collapsing the two would overstate
  the plan. The per-item *reason* text is the engine's own (`_kitRecReason`), read
  rather than re-derived.
- **Weather advice must announce when it is a guess.** Live weather is currently
  unreachable from the browser (`b011ad8c`), so these triggers are being computed
  from the fallback. The card states that, or it presents invented conditions as
  fact.- **Dead-weight advice is deliberately NOT in this card.** The Edit Pack modal
  already owns it as a dedicated segment (`GP_EDIT_SEG_MODES` →
  `'deadweight'`, "used/unused audit"), so surfacing it here as well would put the
  same finding in two places with two different tones. The card is for what you
  can *change now*; the audit is for reviewing what happened.
### Decisions (answered by the user)

1. **Tapping a swap APPLIES it.** Resolved against a naive reading, below.
2. **"Comfort" stays `recommended`** — no fourth mode. The three real modes keep
   their names; the copy maps onto them.
3. **The card SUGGESTS A MODE, not only item swaps** — "Switching to Ultralight
   would save 180 g" is a first-class suggestion, alongside the swaps it implies.
4. **Weather-triggered additions ARE in scope.** The card proposes items the
   trip's conditions imply: overnight → headlamp + shell, rain → rain shell, and
   so on.
5. **Apply writes immediately.** No confirm step, per the user's decision. Worth
   re-testing on a real 16-item checklist: an accidental tap is one undo away at
   best, and the shared confirmation dialog exists if that proves wrong.
6. **The card is MODE-AWARE, and the mode decides what it says.** Manual means
   the user chose every item, so the only useful help is swaps. Recommended is a
   *list* that deliberately writes nothing, so the help is "show me". Ultralight
   rebuilds the pack, so the help is "accept it". The card mirrors the chip's
   existing semantics — it must not invent a second set of rules, and `recommended`
   must keep writing nothing (§5a).
7. **The card offers the chip's own two CTAs** — "Show recommendations" (list
   only) and "Add all to checklist" for Ultralight, identical to what tapping the
   chip does. One behaviour, surfaced twice; not two behaviours.
8. **The card is COLLAPSIBLE.** State persists under its own
   `td_pack_advice_expanded` key, wired with the ONE shared toggle
   (`js/card-toggle.mjs` → `.br-card-toggle`, styled by the single rule set in
   `src/styles/styles/_panel-primitives.css`). A **missing key means expanded**, per
   that contract, so the card earns its place on first sight. Wire on every build;
   do not re-wire over a patched card. A second owner or a local CSS copy fails
   `src/styles/styles.tests.js` rule 10.
9. **The strategy chip LIVES IN THE NEW CARD** (and stays in the pack too — both
   write through the single owner `_gearMode()`). It moves out of the pack widget.
   See the consequences in §5b.

### 5b. Two consequences that have to be designed, not discovered

**(a) "Apply" must mean the SWAP, not the mode — or it breaks a standing rule.**
There is an existing user rule: `recommended` is a LIST action that **writes
nothing** (no checklist row, no ghost, no worn state), and `ultralight` is the one
mode that still rebuilds the pack. So a single "Apply" button on the advice card
would, in two of three modes, promise a mutation the app is contractually forbidden
to perform.

The resolution is to keep the two ideas apart:

- **Per-swap apply (always explicit, always writes):** add `Y`, uncheck `X` —
  two visible rows, via the single owner `gearPackChecklistMutation`. Available in
  every mode, because it is the user naming two specific items.
- **Mode apply (Ultralight only):** the existing wholesale rebuild, unchanged. No
  new behaviour.

An "Apply" affordance that silently does nothing in two modes is worse than no
button, so the card must not offer one that does.

**(b) Moving the chip out of the pack costs the pack its strategy control.**
The chip (`.gp-strat-chip` / `#gp-strat-trigger`) is currently inside the pack
widget, which is where strategies are chosen. If its home becomes the advice card,
then anyone inside the pack who wants to switch strategy has to leave the pack.
The advice card sits in the AT side stack, so this is a real discoverability
regression unless the two stay adjacent or the card is also reachable from the
pack. One control, one home — but the home has to be where the decision is made.

Also carry over the known fragility: the strategy popover's outside-click
dismissal previously sat *between* the trigger and its own contents' handlers, so
every control inside it was swallowed (`Apply/Undo never reached their handlers`).
Any move of this chip must keep that containment ordering, and the "real ancestor
chain" test (`GearPackWidget.tests.js`) is the one that catches it — a
one-selector `closest` mock cannot.

## 5c. The two tiers already exist — do NOT invent them

Verified in source while starting the implementation:

- `GearPackCore.mjs:1819` `_recTier()` carries the engine's own contract:
  *"ONE vocabulary, owned by GearKit: `recommended` | `optional`. A present pick
  carries `recommended: true` only when it is the definitive answer for that band,
  so a pick without the flag IS the engine's suggestion for that layer."*
- `GearPackCore.mjs:3063` `gearTriggerBadges(r, opts)` delegates straight to
  `GearKit.triggerBadges`, so the **weather trigger words are owned too** and are
  already rendered by the pack.

So the card must **read `_recTier` and `gearTriggerBadges`**, and must not compose
its own severity or its own trigger wording. The mockup's "Needed" / "Suggested"
labels were invented before this was checked.

**They should stay, for a real reason:** the engine's tier name `recommended`
**collides with the strategy mode named `recommended`**. A card showing
`recommended` beside a chip reading `Recommended` is genuinely ambiguous. So:

| engine (`_recTier`) | card copy | why |
|---|---|---|
| `recommended` | **Needed** | the definitive answer for this band |
| `optional` | **Suggested** | the engine's suggestion for that layer |

Both labels need EN + ES i18n keys, and the mapping belongs in one place so the
card, the pack badges and the optimizer cannot drift.

## 6. Working notes

- `src/views/ActiveTripView.html` sits next to another session's uncommitted work
  in the shared checkout. Touch only the `at-side-category-content` host and its
  collapse rule; stage nothing else from that file.
- Pre-existing baseline: `src/panels/panel-content.tests.js` has 3 known
  failures unrelated to gear.
- Related finding, same area, documented separately:
  [`weather-live-fetch-unreachable-2026-09.md`](./weather-live-fetch-unreachable-2026-09.md)
  — live weather never leaves the browser, which also means the gear engine's
  weather context is currently the fallback, not real weather.
