# Gear pack card relocation + pack advice card — plan (2026-09)

**Status:** IMPLEMENTED (2026-09). The distribution has left the Active Trip side
stack, the pack advice card has shipped, and the placement this document argues
for below was corrected ONE MORE TIME during implementation. §0 states the shape
that exists and every divergence in this document; read it before trusting any
line after it. The rest is kept as the derivation that led there.

**Agreed in conversation, as finally implemented:** the Category Distribution card
leaves the Active Trip side stack for the **🎒 Packed Items Summary**, and the new
"pack advice" card takes its place in the **Edit Pack modal's side column** — the
dock the distribution used to hold inside that modal.

---

## 0. What shipped, and every place this plan was wrong

The plan's own §2 records three readings of the target; the implementation needed
a fourth. Stated plainly, because a stale plan is worse than no plan:

| this plan proposed | what shipped |
|---|---|
| the distribution moves into the modal's **`summary` segment** | it moves into the **🎒 Packed Items Summary** — `GearPackRender._buildPackSummaryModalHtml`'s dock `[data-gp-summary-category]`, mounted/unmounted with that modal by `_mountSummaryCategoryCard` / `_unmountSummaryCategoryCard`, keeping `GearCategoryWidget` itself |
| the advice card takes the distribution's place **on the Active Trip canvas** | it takes the dock the distribution held **inside the checklist modal** (`[data-gp-em-advice]`), in the **Edit Pack segment only** |
| the card offers **weather-triggered additions** (Needed / Suggested, per-item Add) | not shipped. The card lists the engine's own `_strategyModeDelta` `dropped` / `added`, one row per item with its own weight — a card that must not invent a second plan vocabulary |
| a per-swap **Swap** button, and "Tapping a swap APPLIES it" | not shipped. The engine returns two LISTS, not pairs; pairing them would assert an equivalence it never made. The one write is a bulk apply, offered in **Ultralight only**, behind a `_setPackPreApply` snapshot |
| the card offers "**Show recommendations**" as a CTA | not shipped. The `recommended` state reads as a caption + note and writes nothing (the standing rule is kept: nothing about `recommended` writes) |
| the **strategy chip moves into the card** (decision 9 below) | superseded by spec §9.1d, which the mockup and the card both implement: the card carries **no** selector, and the chip stays in the checklist canvas — which is the SAME modal, so the control is on screen anyway |
| step 6: a permanent share on the `.gp-group-h` category header | **not shipped.** The old cross-panel highlight is deleted; the inline share is still an open follow-up |
| the card is collapsible under `td_pack_advice_expanded` via the one shared toggle | shipped as decided (`js/card-toggle.mjs` → `wireCardToggle`), re-wired on every paint because the card is rebuilt from `innerHTML` |
| new i18n keys "in the per-card shape" | shipped as `widget.gearPack.advice.*` (EN + ES), reusing `widget.gearPack.delta.drops` / `.adds` for the row tags and `widget.gearpack.strategy.*` for the mode labels |

The two mistakes worth carrying forward: (1) a plan's "where it goes" line is the
least reliable part of it — both §2 and spec §3.7 were written from a code read
that was already stale, and the third correction was found only by writing the
mount code; (2) "promote, don't reinvent" was right about the DATA and wrong about
the PRESENTATION — promoting `_strategyModeDelta` does not license drawing swap
pairs or weather rows it never returned.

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

**Reading 4 — the shape that shipped, and the last correction.** Reading 3 is right
that `summary` is not a separate surface. It is still not where the distribution
belongs, for two reasons that only show up when writing the mount:

- The `summary` segment renders through `GearPackWidget`'s own mode branch, so a
distribution "section inside that render" would be a second mount seam living
beside the summary modal the user actually opens — `GearPackRender`'s
`_buildPackSummaryModalHtml`, ONE builder with two live hosts (the widget's
`[data-gp-summary-overlay]` and the weight card's `.gw-summary-overlay`). The
distribution goes there: one dock, mounted and unmounted with that modal, keeping
the existing `GearCategoryWidget` module instead of a second rendering of the same
figures.
- The advice card belongs to the **checklist modal** (`.gp-em`), not to the Active
  Trip canvas. Docking it where the distribution used to sit in that modal's side
  column puts "the pack" and "the advice about the pack" on one screen, with the
  strategy chip already rendering in that same modal's checklist canvas — which is
  what makes spec §9.1d's "one control, one owner" a single screen rather than two
  surfaces that have to link to each other.

## 3. The highlight is dropped — for the right reason

The bidirectional highlight (`GearPackWidget.mjs:4640-4657`): clicking a category
group header (`.gp-group-h`) also adds `.gc-row-highlight` for 1400 ms and calls
`scrollIntoView` on the matching row in `#at-side-category-content`.

- **Scroll:** drops because it was scrolling a modal to reach a row that another
  card was showing on the canvas — and after Reading 4 the two are in different
  overlays entirely, so there is no shared scroll container to reach across.
- **Highlight:** drops because the card now lives in a **different surface**. The
  click fires from the *editing* list; the distribution renders in the Packed
  Items Summary, where that row does not exist at all. The alternatives are "drop
  it" or "open the summary and flash a row", and the second is worse than the
  first — it would move the user out of the list they were editing.

Deleting it is a real loss of the "I clicked *Clothing* → what share is that?"
link, but the cross-surface flash was a poor answer anyway: transient, and aimed
at a surface the user often could not see. See §5 for the replacement.

## 4. Change list

Steps 1–5 are the move. Step 6 is the replacement and is deliberately separable
so a regression in either is attributable.

**Against the shipped tree:** 1 landed in `GearPackRender`'s shared summary builder
rather than in the modal's `summary` segment (Reading 4) — the dock, the mount pair
and the print-sheet rule are there; 2–5 shipped as written (no
`at-side-category-content` reference survives in `src/` outside test fixtures); 6
did **not** ship and is still open; 7's tests were updated, and the assertions that
named the modal-side category host now assert the advice dock that replaced it. The
two coupled repaints (3, 4) were dropped with the canvas host, and the card's
numbers now arrive with the summary modal itself, which is built fresh on every open.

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

**As shipped, this concern is dissolved rather than answered:** decision 9 below
was reversed by spec §9.1d, so the chip never moved. The card states the mode it is
answering as a caption and owns no selector, and because the card docks inside the
CHECKLIST MODAL, the chip that does own the mode renders in the checklist canvas of
that same modal. The user can read the advice, reach the control, and see the rows
it acts on without leaving the surface — one control, one owner, one screen.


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

## 6. The card moved to the modal dock — and what that made visible

The advice card lives in the Edit Pack modal's side column, so it is a **caption
for the modal's list**, and that framing changed two contracts this plan did not
anticipate:

- **One notify seam, not a refresh per mutation.** The modal footer counts the
  rows the canvas renders, but a canvas-side list change (a strategy switch, a
  row tick, a quick add) re-mounts the canvas alone. `controller.refresh()` was
  reached from the footer's own buttons and the card's repaint and from nowhere
  else, so the footer kept captioning the list as it was when the modal opened —
  the reported "No items in your checklist yet" + disabled bulk actions + 0 badge
  under seventeen rows. The fix is `_gpNotifyEditPackModalListChanged(slotEl)` in
  the canvas re-mount, guarded by `_gpInEditPackModalRender` so the controller's
  own render cannot re-enter it (one open = one companion pass).
- **The card had to earn its place in the dock.** Two additions, both from the
  same report: while nothing is packed the empty copy is replaced by category
  starter chips (see spec §9.1e), and the note that punted Ultralight to the
  Strategy chip is replaced by a real shortcut that delegates through the host
  (§9.1d-amended). Both are *actions*; a companion card that can only describe is
  the reason it read as filler next to the weight card.

## 7. Working notes

- `src/views/ActiveTripView.html` sits next to another session's uncommitted work
  in the shared checkout. Touch only the `at-side-category-content` host and its
  collapse rule; stage nothing else from that file.
- Pre-existing baseline: `src/panels/panel-content.tests.js` has 3 known
  failures unrelated to gear.
- Related finding, same area, documented separately:
  [`weather-live-fetch-unreachable-2026-09.md`](./weather-live-fetch-unreachable-2026-09.md)
  — live weather never leaves the browser, which also means the gear engine's
  weather context is currently the fallback, not real weather.
