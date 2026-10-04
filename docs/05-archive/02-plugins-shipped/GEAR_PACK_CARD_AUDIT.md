# Pack advice card + distribution relocation — AUDIT SPEC (2026-09)

**What this is:** the pre-implementation change list, written so a reviewer can
audit the work against something concrete rather than against a plan narrative.

**Status:** NOT IMPLEMENTED. No source file has been changed for this work. This
document describes what *will* change.

**Design + rationale:** [`gear-pack-card-relocation-plan-2026-09.md`](./gear-pack-card-relocation-plan-2026-09.md)
**Visual reference:** [`proposal/pack-advice-card.html`](../proposal/pack-advice-card.html)

**How to use this document:** §3 is the per-site change list — check each row
against the implementation. §4 is the invariant list; those are the things that
must still be true afterwards, and each has a verification. §5 is the i18n keys
that must exist in both locales. §6 is the gates to run. §7 is what I could not
decide and needs a human.

---

## 1. Scope

**In:** a new collapsible "Pack advice" card on the AT side stack; Category
Distribution leaving that stack for the Edit Pack modal's summary segment; the
weight share moving onto the pack's own category headers; deletion of the
cross-panel category highlight and the two coupled repaints that existed only to
service it.

**Out:** dead-weight advice (the modal's `deadweight` segment owns it); a fourth
"comfort" strategy mode (copy maps onto `recommended`); any change to the
requirement ladder, the catalog, or `strategyPlan`; the weather transport fix
(`weather-live-fetch-unreachable-2026-09.md`).

## 2. New files

| file | contents |
|---|---|
| `src/views/widgets/GearAdviceWidget.mjs` | the card: mode-aware body, collapsible head, all three states |
| `src/views/widgets/GearAdviceWidget.tests.js` | behavioural tests, mutation-proved |
| i18n keys | see §5 |

## 3. Per-site change list

### 3.1 `src/views/ActiveTripView.mjs` — mount

- **Site:** `atMountGearSideWidgets()`, the `at-side-category-content` block (`:13719`).
- **Now:** `document.getElementById('at-side-category-content')` → `window.mountGearCategoryWidget(gcSlot)`.
- **After:** mount `GearAdviceWidget` into the advice slot instead. The
  distribution mount is removed.
- **Invariant:** idempotent — the function runs on every reveal and must skip an
  already-populated slot, or rapid tab-switching resets card state (that is why
  the comment above it exists).

### 3.2 `src/views/ActiveTripView.html` — host + collapse rule

- **Site:** the `#at-side-category-content` host element, and the collapsed-state
  rule at **`:7464`**:
  `.at-side-collapsible.collapsed #at-side-category-content .gc-card > *:not(.gc-head)`
- **After:** host removed; rule removed **with the card**. The advice card gets
  its own collapse rule keyed on **its own** id.
- **Invariant:** `.at-side-collapsible` collapse behaviour is unchanged for the
  weight card next to it (`:7466`). Delete the wrong rule and the neighbouring
  card silently stops collapsing.
- **Caution:** this file has another session's uncommitted work. Touch only these
  two things; stage nothing else from it.

### 3.3 `src/views/widgets/GearPackWidget.mjs` — delete the highlight

- **Site:** `:4640-4657`, inside the `.gp-group-h` click handler.
- **Now:** after toggling the group, it resolves
  `#at-side-category-content [data-gc-cat="…"]` and adds `.gc-row-highlight` for
  1400 ms plus `scrollIntoView`.
- **After:** deleted. The category-header share (§3.6) replaces it permanently.
- **Invariant:** the group **collapse toggle itself stays.** Only the highlight
  goes. The handler is shared by the click and the keyboard path.

### 3.4 `src/views/widgets/GearPackWidget.mjs` — drop one coupled repaint

- **Site:** `_refreshSideWidgets()`, `:2083-2088` — the
  `#at-side-category-content` → `mountGearCategoryWidget` call.
- **After:** removed (its target no longer exists there).
- **Invariant:** the **weight** repaint immediately above it (`:2083`) stays. The
  pack must still repaint its weight card on every tick — it is what keeps the
  weight breakdown live after an Apply from the new card.

### 3.5 `src/views/widgets/GearWeightWidget.mjs` — same

- **Site:** `_refreshSideAndPack()`, `:618-624`.
- **After:** the category branch removed; the weight branch and the
  `slot-gearpack-at` branch stay.
- **Invariant:** `_refreshSideAndPack` is the path that repaints after a **weight
  edit, worn toggle and confirm**. Removing the wrong line here is the failure
  mode where a stale number survives an edit.

### 3.6 `src/views/widgets/GearPackWidget.mjs` — the replacement share

- **Site:** the `.gp-group-h` renderer (CSS at `:5832`).
- **After:** the header states the category's share, e.g. `Clothing · 1.2 kg · 34%`,
  in every mode.
- **Invariant:** the number comes from `gearRowWeight` / the distribution model
  the engine already computes — **never** a local total. `gearRowWeight` exists
  because a placeholder row once read `0 g` and took the card's whole total to
  zero, rendering `Cook & Hydration 3 0g 0%` on a fully packed trip.
- **Also:** this is the line that must survive the no-rebuild contract — a
  rebuilt header restarts the card's animation on every pack tick.

### 3.7 The distribution's new home — corrected TWICE; the summary owns it now

**This section has been wrong twice, which is the most useful thing in it.**

1. *Draft 1* concluded the card belonged in the modal's `summary` **segment**. It
does not: that segment is `GearPackWidget` rendered read-only, so the card would
have been a second mount seam beside the summary modal the user actually opens.
2. *Draft 2* concluded the card was **already in the Gear Checklist modal's side
column** (`[data-gp-em-category]`, mounted by `_refreshEditModalCompanion`), so
nothing had to move except the duplicate canvas copy. True when written, and false
by the end of this change: the card left that dock so the advice card could take
it, because a modal whose side column is a *report* is the wrong home for a card
whose numbers the user reads while packing, and the Packed Items Summary is
exactly the report they open to see them.

**What exists now (the third and shipped answer):** the distribution is one of the
Packed Items Summary's own sections. The shared builder
(`GearPackRender._buildPackSummaryModalHtml`) emits a dock —
`<div data-gp-summary-category></div>`, between the metrics ribbon and the
per-category sections, and only when there is a model to draw — and both live hosts
call the same pair:

| # | site | action |
|---|---|---|
| 3.7g | `GearPackRender.mjs` | emit the dock in the shared builder; add `_mountSummaryCategoryCard` / `_unmountSummaryCategoryCard` (idempotent, guarded on the bridge, never throwing); keep a `break-inside:avoid` copy in the print sheet |
| 3.7h | `GearPackWidget.mjs` (summary overlay) | mount on open, unmount before hiding on close |
| 3.7i | `GearWeightWidget.mjs` (`_openPackSummary` / `_closePackSummary`) | same, in the weight card's own host |
| 3.7j | `GearPackEditModal.mjs` | the side dock renamed `[data-gp-em-category]` → `[data-gp-em-advice]`; position unchanged (weight → advisory → advice) |

The optimizer's simulator summary is NOT this builder (it builds its own
`.pack-summary-modal`), so it gets no dock — the card's figures there would be the
simulator's, not the pack's.

The canvas copy is gone. It was declared at `ActiveTripView.mjs:1591`
(`#at-side-category-content`) and mounted at `:13719`; the removal, which shipped
with the earlier slice:

| # | site | action |
|---|---|---|
| 3.7a | `ActiveTripView.mjs:1591` | drop the canvas host div (the weight sibling at `:1587` STAYS) |
| 3.7b | `ActiveTripView.mjs:13719` | drop the canvas mount |
| 3.7c | `ActiveTripView.html:7464` | drop the collapse rule with the card (`:7466`, the weight card, STAYS) |
| 3.7d | `GearPackWidget.mjs:2083-2088` | drop the `#at-side-category-content` repaint (the weight one above STAYS) |
| 3.7e | `GearWeightWidget.mjs:618-624` | same |
| 3.7f | `GearPackWidget.mjs:4640-4657` | drop the cross-panel highlight; its target only existed on the canvas |

**Do not pre-clear the slot before mounting.** The rule the modal taught still
holds, and it is why the summary pair is written the way it is: emptying a host
DESTROYS the live `.gc-card`, which disables the widget's "same model → return" and
"same shape → patch" paths and rebuilds the animated node every refresh — the blink.
`_mountSummaryCategoryCard` therefore mounts only into a dock that is empty of a
`.gc-card`, and `_unmountSummaryCategoryCard` removes the card when the modal closes
rather than leaving it in a detached tree.

### 3.8 `GearAdviceWidget.mjs` — the card body (as shipped)

A **companion of the Gear Checklist modal**, not a widget: no
`td_widget_visibility` entry, no slot, no mini state, no registry registration. It
is painted into `[data-gp-em-advice]` by the modal adapter's companion refresh, and
**only in the Edit Pack segment** — Dead Weight and Summary are reports, and every
control on the card writes into the pack, so outside `edit` the dock is emptied.

It READS three owners and computes nothing: `_gearMode` (the mode),
`gearPackChecklistProgress` (packed/total), `_strategyModeDelta('ultralight')` (the
comparison) — plus `_hasPackPreApply` for whether a recovery exists.

| mode | body | writes? |
|---|---|---|
| `manual` | the engine's `dropped` / `added` rows + "you picked every item yourself" | only via the apply button below |
| `recommended` | the same rows + "showing recommendations does not change your pack" | **no** — no apply button is rendered outside Ultralight, so the standing "`recommended` writes nothing" rule cannot be broken by this card |
| `ultralight` | the same rows + the rebuild note + **Add all to checklist** | yes: `_setPackPreApply()` first, then `gearPackChecklistMutation('remove')` for the drops and `('add')` for the joins, then one-shot `_restorePackPreApply()` behind the card's Undo |

Deliberate differences from the first draft of this section, each with a reason:

- **Two lists, not paired swaps.** `_strategyModeDelta` returns what leaves and what
  joins; pairing them would be the card asserting an equivalence the engine never
  made. Each row states its own name and its own weight.
- **No weather-trigger rows.** That was a second feature wearing this card's name.
- **The empty states are their own copy** (`…emptyTitle` / `…setTitle`), so the card
  can never restate the hero's `1/16 packed`.
- **Apply is Ultralight-only**, because that is the only mode the plan it describes
  belongs to; the other two states say where the mode is set instead of offering a
  control that would contradict them.
- **Undo is persistent, not an acknowledgement**: it is shown whenever the owner
  says a snapshot exists, for as long as it exists.

## 4. Invariants that must survive

1. **The card reads; it never recomputes.** Every figure from an existing owner:
   `_strategyModeDelta`, `gearRowWeight`, `gearPackChecklistProgress`,
   `_recTier`, `gearTriggerBadges`. *Verify:* the card contains no arithmetic over
   packed items; no second total anywhere.
2. **Tiers come from `_recTier` (`GearPackCore.mjs:1819`), words from
   `gearTriggerBadges` (`:3063` → `GearKit.triggerBadges`).** `recommended`
   → "Needed", `optional` → "Suggested". *Verify:* mutation — hardcode one tier
   in the card and the parity/self-test must fail.
3. **`recommended` still writes nothing.** No checklist row, no ghost, no worn
   state. *Verify:* a test that taps "Show recommendations" and asserts the
   checklist is byte-identical afterwards.
4. **Ultralight's rebuild is unchanged.** *Verify:* the existing pack-mode tests
   still pass untouched.
5. **One undo slot.** See §7.1 — this is the highest-risk item.
6. **Every write goes through `gearPackChecklistMutation`.** No raw
   `_getPackedState()` / `_setGhostPacked()` pair, no `_packedKeyHas` against a
   raw map. *Why:* the pack list is keyed by the item's **own name**, so a raw
   `map[name] === true` read reports a ticked item as unpacked whenever the
   stored key is decorated or case-variant. Two surfaces carried that bug.
   Enforced by `npm run audit:gear-storage-ownership`.
7. **One strategy control, in the pack only.** The card **states** the active mode
   ("Showing Recommended") and never offers a selector; it reads `_gearMode()` and
   never writes it. The pack's chip is the only control. *Verify:* no
   `role="radio"` / `aria-checked` / mode-setter anywhere in the card, and the card
   repaints when the mode changes in the pack.
8. **Collapse is the shared toggle.** `wireCardToggle` + `.br-card-toggle`, own
   key `td_pack_advice_expanded`, **missing key = expanded**, wired on every
   build, never re-wired over a patched card. A second owner or local CSS copy
   fails `src/styles/styles.tests.js` rule 10.
9. **Weather-derived advice announces fallback.** Until the transport is fixed,
   `_weatherContext` is the fallback; the card must say so. *Verify:* force
   `isDemo`/fallback and assert the banner.
10. **Accessibility:** 44×44 targets, `aria-expanded` on the head, accessible
    names on icon-only controls, `prefers-reduced-motion`. Emoji presentation
    gate clean (`audit:emoji-presentation`).
11. **No new `window.*` writer.** A new global needs an owner and a
    `window-namespace` baseline entry, or `audit:global-ownership` fails.

## 5. i18n keys (EN + ES, both required)

- Card title; the three mode sub-labels.
- Tier labels: "Needed" / "Suggested".
- Actions: "Apply these N swaps", "Swap", "Show recommendations",
  "Add all to checklist", "Preview first", "Dismiss".
- Empty states: "Nothing packed yet", "Nothing worth swapping" + their bodies.
- Weather fallback banner + "Why am I seeing fallback data?".
- The trigger reason words come from `GearKit.triggerBadges`; confirm those are
  translated, since the card will print them beside an already-localised label.

## 6. Gates to run

```bash
npm run lint
npm test                                    # GearPackWidget + ActiveTripView + new suite
npm run audit:uikit
npm run audit:gear-parity
npm run audit:gear-storage-ownership
npm run audit:emoji-presentation
npm run audit:global-ownership
npm run check:include-names
npm run build && npm run check:public-freshness
```

Known unrelated baseline: `src/panels/panel-content.tests.js` has 3 pre-existing
failures. Do not attribute them to this work.

## 7. Needs a decision before implementation

**7.1 One undo slot, two mutation sources — RESOLVED by §9.2, with a
consequence that must be implemented. See §9.4.**

<details><summary>superseded analysis</summary>

**7.1 One undo slot, two mutation sources — the real blocker.**
`_capturePackSnapshot()` (`GearPackCore.mjs:1104`) runs on every mutation, and the
strategy row pairs `_setPackPreApply()` / `_hasPackPreApply()` /
`_restorePackPreApply()` with an **"↩ Undo last apply"** button
(`GearPackWidget.mjs:888-892`). So:

- An immediate Apply from the card **must** call `_setPackPreApply()` before its
  write, or the user gets an un-undoable mutation and the existing Undo restores
  the wrong thing.
- Worse: **one slot, two writers.** The card and the strategy row would compete
  for it, and the last write wins.

*Options:* (a) a single undo stack keyed by source; (b) the card's actions route
through the strategy row's apply path so there is exactly one undo; (c) the card's
destructive action (Ultralight rebuild) reuses the existing undo, and the
low-stakes per-swap apply does not offer undo at all. **(b) is the smallest and
keeps one owner — recommend it.**


</details>

**7.2 Confirm-on-apply — DECIDED: no.** The card's actions write immediately. The
recovery is the one-shot Undo (§9.4), which is what makes immediate acceptable.
Worth re-testing on a real 16-item checklist; if it proves twitchy, the confirm
dialog already exists.

**7.3 Strategy control — DECIDED: the pack only, no pill in the card.** An earlier
answer had two controls (chip in the pack, chip in the card) writing one value;
that is now reversed. The card states the mode and never sets it. A card that both
reports the mode and offers a selector is two sources of truth in one surface, and
the mode's answer is already the card's own body — a selector inside it duplicates
what the content says. Suggestions point at the pack instead ("Ultralight would save
180 g" links to the pack's control). See invariant 7.

## 8. Reviewer sign-off

- [ ] §3 — every row implemented as written, no extra sites touched
- [ ] §4 — all 11 invariants verified (not asserted in prose)
- [ ] §5 — EN **and** ES present
- [ ] §6 — gates green, panel-content baseline unchanged
- [ ] §7.1 resolved before any write path ships
- [ ] `GearCategoryWidget.norerefresh.tests.js` extended to the summary path
- [ ] nothing in `public/` hand-edited; build re-run

## 9. Strategy popover revision (supersedes §3.8's popover assumptions)

Decided after reviewing the live markup. The popover becomes a **pure view
selector**: no writes, no undo.

### 9.1 Renames + toggles

| was | becomes | notes |
|---|---|---|
| Manual | **Your pack** | label only; stored value stays `manual` |
| Recommended | **Show Recommendations** | now a toggle |
| Ultralight | **Show Ultralight** | now a toggle |

**Mutually exclusive:** at most one of the two toggles is on. Both off = Manual.
Because the state space is still one-of-three, the persisted value stays
`manual | recommended | ultralight` — **no new storage key and no migration.**
`_gearMode()` already reads `td_gear_pack_strategy` and already contains a rename
alias (`stored === 'balanced' ? 'recommended' : stored`, `:1615`), which is the
pattern to copy if the persisted *values* ever need renaming.

**Persistence is already implemented** (`:1611` read, `:1626` write with
validation against the three values). No work needed.

### 9.1b "Your pack" is the BASE state, not a peer

The popover is **a base state plus at most one overlay**, not three equal options.
So "Your pack" carries **no switch pill** — a switch means "this overlay is
showing", and its absence means "nothing is overlaid". It stays a `role="radio"`
with `aria-checked`, so its selected state is announced identically to the other
two; only the visual affordance differs. Without the pill the panel reads clearly:
both switches off plus the plain row highlighted is Your pack.

**Label only — no migration.** `td_gear_pack_strategy` keeps
`manual | recommended | ultralight`. Renaming a *display* string is not a reason to
rename a user data key (§4.3), and the read-side alias at `:1615`
(`balanced -> recommended`) already shows how a real value rename is done when one
is genuinely needed.

**i18n keys whose EN + ES values change** — amend the existing keys, do not add
new ones: `widget.gearpack.strategy.manual` (EN `js/i18n-dict.mjs:1260`),
`.recommended` (`:1262`), `.ultralight` (`:1264`), and the `.manualHint` wording.
The ES block is at `:7392-7397`.

### 9.1c Found in passing — PRE-EXISTING, not introduced here

`GearPackWidget.mjs:3190-3194` builds the strategy chip's **user-facing** label and
icon from hardcoded literals, with no `_tGp`:

```js
var pcModeLbl = currentStrategy === 'manual' ? 'Manual'
  : (currentStrategy === 'ultralight' ? 'Ultralight' : 'Recommended');
var pcModeIco = currentStrategy === 'manual' ? '\uD83D\uDCCB' : ...
```

Two consequences: the label renders **untranslated on a Spanish boot** (§5.5), and
the icons are hand-inlined emoji where the standing rule asks for `UL_ICONS` SVG
(`\uD83C\uDF24\uFE0F` is U+1F324, inside the already-migrated U+1F321-U+1F32C
family). It is the same row this work restyles, so folding it in is cheap — but it
is **pre-existing debt**, recorded here rather than silently absorbed into the
card's diff.

### 9.1d No strategy pill in the card

The card carries **no** strategy selector. It states which mode it is answering
("Showing Recommended") as a plain caption and links out to the pack for changes.

This supersedes the earlier "the chip lives in the new card" decision. What tipped
it: the mode's answer is already the card's body, so a selector inside the card
repeats its own content, and a control that both reports and sets is two sources of
truth in one surface. The card remains the only **writer** of pack changes; it just
does not own the strategy control.

#### 9.1d-amended Still no selector — but ONE shortcut, and the empty state must act

**No strategy pill/selector on the card** stands as written. What shipped instead
is a single action to the OTHER mode, replacing a note that punted:

```
<p class="gpa-note">Ultralight itself is set with the Strategy chip above the checklist.</p>
```

That note told the user where the control was and gave them nothing to click, so
the card that argues for Ultralight on every render could not offer it (user
request: "here we need a shortcut that enables the ultralight"). The replacement is
`data-gpa-mode="ultralight"` — a `.gpa-btn--ghost` "Switch to Ultralight" plus a
hint that says what it does (**re-lists the pack, packs nothing**), rendered in
the delta block in every mode except Ultralight itself (that block already offers
the destructive "Add all to checklist" there, which is the write that needs the
snapshot).

Two boundaries are load-bearing, and both are asserted:

- **It is a delegation, not a writer.** The card never calls `_setGearMode`; it
  calls the host's `ctx.onSetMode(...)`, which is the chip's own pair
  (`_gpApplyStrategyFromAdvice` = `_setGearMode(mode)` +
  `_applyPackStrategy(main, props, mode)`). A second writer for the mode is how
  the chip and the card would disagree. The test greps the card's
  comment-stripped source for `_setGearMode(`.
- **It lives inside the delta block, not in the head.** With nothing packed there
  is no delta, so the empty state is where the OTHER half of this change lives.
- **Switching to Ultralight updates the card, and the copy follows the mode.**
  Measured: pressing the shortcut already re-mounted the card (its caption became
  "Showing Show Ultralight", the shortcut became Ultralight's own "Add all to
  checklist", and the footer followed through the same seam) — but the delta
  headline still read "**Switching to** Ultralight would save 180 g", describing a
  switch that had already happened. Re-rendering is not the same as updating: the
  headline is now mode-relative (`…deltaSaves` / `…deltaAdds` outside Ultralight,
  `…deltaSavesHere` / `…deltaAddsHere` in it — EN + ES), and the regression test
  drives the real button through the modal and asserts both modes.

#### 9.1e The empty pack's content is a STARTER, not a hint

The empty state used to read "Once you tick items off, this card will suggest
swaps that save weight" — a promise about a future, on the one screen where the
user has nothing to do (user request: "if nothing is packed, based on the weather
conditions and the recommendations we could suggest some subcategories and
categories so the user could start with — i.e. your backpack"). The card now
renders one `✚ <Category>` chip per category the engine's recommendations ask
for, grouped by the host's own rows (`_groupStarters`, `_catOrder`), each carrying
its row count and the accessible name "Add {n} {cat} for this trip".

The chips answer the closet's own empty-row chips, deliberately — same question,
same place, same glyph; what a chip here does is add that category's rows in one
click. Properties that must survive a later edit:

- **Index-addressed.** `data-gpa-starter="0"` is an index into THIS render's
  model, never a category name, so no user-shaped string is interpolated into an
  attribute and a taxonomy rename cannot leave the chip pointing at rows that no
  longer exist.
- **`'add'` only, behind a snapshot.** A starter never drops anything, and it
  takes `_setPackPreApply()` first, so the card's persistent Undo covers it on the
  same terms as the Ultralight rebuild.
- **Empty-pack only.** `packed <= 0` renders starters INSTEAD of the old copy (a
  hint joined to starters is the dead end again); `packed > 0` renders neither.
  With no recommendation rows to group there is no honest starter, and the plain
  empty copy stays.

#### 9.1f A chip PREVIEWS its items, because a count is not a decision

A badge reading `3` is a number where the user is being asked to make a choice:
one of those three may be the 1.4 kg shelter they already own, and the press adds
it (user request: *"add a starter-chip preview so the pack advice card shows which
items a category chip would add"*). Each chip now carries a list of the item
**names** and **grams** its press would add.

- **The preview and the press read ONE array.** `_starterPreviewHtml` and
  `applyGearPackAdviceStarters` both read `group.items`, so a preview cannot name
  an item the press does not add. Asserted through the real mount: the names
  parsed out of the PAINTED markup of chip 1 are compared against the names the
  press actually WROTE, in order. Mutation-proved — reversing the preview's order
  fails both that assertion and the per-chip one, and the file is restored
  sha-verified.
- **It is a list, not a second control.** The chip remains the only thing in a
  starter that writes; the preview is a sibling `<ul>` with no handler and no tab
  stop. Its id is the chip's `aria-describedby`, so the answer reaches AT as the
  control's *description* — the chip keeps the verb-and-count name ("Add 8
  Clothing for this trip") and the names are what follows it. Every `describedby`
  is asserted to resolve to a real `<ul>`; a dangling id is silence.
- **The overflow is STATED, and the cap is a measurement.** `_detectMissingMandatory`
  on a cold, wet night answers **17 rows with Clothing holding 8** (probe:
  `.freebuff/probe-starter-counts.mjs`), so `PREVIEW_ITEM_CAP = 4` keeps the
  empty pack's card from becoming a 17-line list in the modal's narrow side column.
  The count badge and the `…and {n} more` line are both derived from the same
  `items` array, so a preview that stops at four can never imply the press adds
  four — the badge always states the true total.
- **The type tier was measured, not chosen by eye.** The first version reused
  `.gpa-note`'s `--text-tertiary`, which reads fine in the source because that
  rule's `#94a3b8` FALLBACK is lighter than the token it actually resolves to.
  Composited against the card's real background (its gradient over the scrim,
  taking the gradient's lighter stop so the number is a floor): `#64748b` is
  **3.71:1** — under the 4.5:1 floor for 11px body text — and `#94a3b8` is
  **6.88:1**. The preview therefore takes `--text-secondary`. `.gpa-note` and
  `.gpa-undo-lbl` are still on tertiary and still measure 3.71:1; that is
  pre-existing, it is a card-wide type-scale decision, and it is deliberately not
  changed while adding a list.
- **Names are escaped** at this boundary like every other (a closet holds whatever
  the user typed), and a zero or absent weight shows the name alone rather than a
  `0 g` claim.

Measured in Chromium at 320px and 1200px (`.freebuff/probe-starter-preview.mjs`
renders the real markup with the real card CSS and the real resolved tokens):
no page or card horizontal overflow, chip target 116×44, no name clipped at the
narrowest width, and all three `describedby` ids resolving. A screenshot could
not be captured in that environment, so the layout claims are geometry, not a
seen render.

#### 9.1g The no-forecast state — the card names the GATE, never the mode

User report: *"gear checklist, when using show recommendations or ultralight. we
are missing the recommendations badge in the rows we used to have".*

The rows are correctly absent, and the cause is the pack's **one** gate: the mount
forces `currentStrategy = 'manual'` whenever `hasWeather` is false, and
`hasWeather` needs the weather plugin **and** an API key
(`PluginKeyAvailability.computeStatus('weather')` answering `available: true`,
`demo: false`). With the gate closed neither auto list runs, so no row can carry
the ✨ tier badge. Measured in Chromium against the built app
(`.freebuff/gp-rec-badge-key.cjs`, 21 checks): keyless → **0 of 4 rows badged** in
both modes; key present → every recommended/ultralight row badged, 26×18.3 px,
`U+2728`, visible. The badge itself was never broken.

What WAS broken is the card's half of it. It captioned the **stored** strategy, so
it read `Showing Show Recommendations` over a list holding no recommendation rows,
and it offered a shortcut that could not change anything. A ✨ row cannot appear
in a mode the pack is not running, so the honest fix is not to fabricate one: the
card states the gate.

The contract, as shipped:

- **`_gpWeatherState()`** in `GearPackWidget.mjs` is the gate's ONE owner. The
  mount (which forces `manual`) and the modal's side column (which explains it)
  both read it, so they cannot disagree. It is deliberately **not** a per-mount
  published flag: the Edit Pack modal can be opened for a slot that was never
  mounted — it renders the checklist from its own draft and closet reads — and a
  mount-only flag is missing exactly there.
- `mountGearPackAdvice(host, { …, needsForecast })` carries the one fact the card
  cannot read for itself. `needsForecast` folds into the model as
  `mode: 'manual'` (the mode really running), `delta: null` (a comparison between
  two auto lists, neither of which is on screen), and `canSwitchMode: false`
  (a writer cannot re-enable a shortcut that cannot work).
- **The mode is NOT passed in.** The card reads `_gearMode()` itself, because a
  host-published mode is only as fresh as the host's publish — a stale one left
  the caption arguing for the mode the user had just left (caught by the
  mode-switch group in `GearPackWidget.tests.js` before it shipped).
- The caption (`_captionText`, one owner for the two paint paths) and the body's
  replacement block (`_forecastNeededHtml`) both use the chip's own existing
  `widget.gearpack.strategy.needsForecast` wording, so the two surfaces state one
  condition in one vocabulary. The body adds
  `widget.gearPack.advice.needsForecastHint` (EN + ES).
- A gated **empty** pack keeps its starter categories: those chips write through
  the checklist, and "what this trip is missing" is a fact the pack computed with
  no forecast involved.

Pinned by `GearAdviceWidget.norerefresh.tests.js` (2 new groups) and
`GearPackWidget.tests.js` (1 new group, whose second half flips the plugin flag
only — the same stored strategy captions itself and the badge comes back, so the
flag is what decides). Mutation-proved both ways: forcing `_captionText` ungated
fails 2 assertions, publishing the gate as `false` fails 4 with the user's exact
symptom.

#### 9.1h A packed row the app cannot weigh is SHOWN, never dropped

User report, verbatim from the Active Trip gear tab: `100% / 15 of 15 items
packed / 0 g pack weight` sitting directly above **“No items packed yet”**.

Reproduced exactly in Chromium against the built app
(`.freebuff/gp-at-empty2.cjs`, scenario `orphans`): the checklist holds 15
names, the closet is empty, the ghost map is empty, so the universe is **0**
rows while `gearPackChecklistProgress()` reports **15/15**.

The cause is that in MANUAL the two halves of the v2 card read **different
seams**. The fraction comes from `gearPackChecklistProgress()`, whose
`_gearUniverse` in manual *is* the checklist. The rows come from `allItems`
(plan ∪ closet ∪ ghosts) narrowed to the checklist. A checklist name the app
holds no record of is counted by one half and rendered by neither. The
realistic source is an OWNED item later deleted from the closet: its name stays
in `td_gear_checklist` and no ghost is written, because ghosts are only written
for not-owned recommendations.

A count without the rows is not a summary of a pack. It is two surfaces
disagreeing, which is the exact thing the count was moved ONTO the checklist to
prevent (§4, “both halves of the same list, or the count lies about the list it
sits next to”).

The contract, as shipped:

- `buildGearPackSummaryV2Model` sweeps `o.packed` after the `o.progress`
  fallback and pushes `{ name, icon, wt: 0, tag: '', unresolved: true }` for
  every packed name that produced no row. **The sweep runs after the fallback on
  purpose**: the fallback is where we learn which seam supplied the counts, and
  `progress` already counted these names. Running it first would print 15/30.
  Both facts are pinned structurally (the ORDER, not just the outcome).
- **A dash, never `0 g`.** A zero is a measurement; an unresolved row is the
  absence of one, so it prints `—` in `.wt--unknown`.
- **The total becomes a FLOOR and says so**:
  `widget.gearpack.v2.totalFloor` → “(15 with no recorded weight)”, EN + ES.
  A total that silently covered rows it could not weigh is the lie this pass
  exists to remove.
- `noPackNeeded` (the day-trip state) is gated on `packedCount === 0` as well as
  `baseG === 0`. Found while measuring the fix: on a day trip the orphan case
  still lied one level up, printing “No pack needed for this day trip” — a dash,
  no fraction, no floor — directly above the 15 rows the user had packed. The
  day-trip state is a claim about the list, so it has to be answered by the
  list's own count.

What this deliberately does **not** do is guess a weight. Auto-matching an
orphan name to a closet row by normalized key would invent a number the user
never entered; the honest outcome is a visible row, a dash, and a stated floor.

Measured: `.freebuff/gp-at-empty2.cjs` (three scenarios, EN) — `owned` and
`ghosts` unchanged at 2.55 kg / 1.80 kg with no dash and no floor sentence;
`orphans` → 15 rows, 15 dashes, floor text present, empty state gone. Then at
the **mount** level, not just the builder: `.freebuff/gp-at-orphan-core.cjs`
mounts the real `mountGearPackWidget` into `slot-gearpack-at` in both
locales, 14/14.

Pinned by two new groups in `GearPackWidget.tests.js` (1873/0), each with a
**healthy-path anti-no-op floor** — a fully resolved pack must produce zero
phantom rows, zero dashes and no floor sentence, since a sweep that fired on
every row would satisfy every other assertion. Mutation-proved both ways:
disabling the sweep fails 9 assertions and returns the user's exact symptom
(`empty: true`, 0 rows); restoring the `baseG`-only day-trip gate fails 3.

#### 9.1i Rain and wind are the TRIP window, not the instant

User report, with the card's own strip attached: Min Temp / Activity / Max Temp
/ UV / Not overnight / Quick Trip — and **no Rainy pill** — on a trip whose
Active Trip conditions card was carrying "Rain 0%" for the day while its own
hourly strip read 100% / 34% / 100% / 100% and a hazard row announced
"Heavy rain — up to 100% · 14:00".

`GearPackCore._getWeather` scanned the trip window for **temperature only** —
the coldest night and the warmest noon, which is why Min Temp and Max Temp were
right — and read `rain` and `wind` from `w.current`, the reading *at this
instant*. So a trip that is dry at departure and pouring at 14:00 packed as a
dry one. The consequence was not a missing pill: `rain` is the input to
`GearKit.triggerBadges`, to the requirement ladder's wet override and to the
strategy plan's rain rule, so the whole ladder was reasoning about a forecast
nobody else in the app believed.

The contract, as shipped:

- **One trip window, four readings.** `_scanTripTemps` is now a thin call into
  `_scanTripDays(dayArr, draft, pick)`, which owns the forecast-day limit, the
  actionable lead-day cap and the per-day lead lookup. Rain and wind are
  combined by **max**, for the same reason the band takes min/max: a trip is
  packed for its worst hour, not its average one. A second copy of that loop
  would be a second answer to "which days is this trip".
- `_dayConditions(day)` reads **every** slot a day row states its conditions in
  — top level, `start`, `peak`, `cold`, and each `hourly[].slot`. A day that is
  dry at 09:00 and pouring at 14:00 carries 0 in `start` and 100 in the
  afternoon hours, and the pack must answer for the pouring one. `pop` is
  deliberately **not** read: it is a 0..1 fraction in the daily list while `rain`
  is a percent everywhere in this codebase, and a second scale on one key is a
  number nothing could interpret.
- **Widening only.** `current` and `draft.precipChance` / `draft.windMax` remain
  the floor, so a payload with no hour rows — or a wetter *now* than any hour in
  the window — never loses its reading.
- **The display strings are written once**, from the widened values, so `wind` /
  `precip` can never state a different number than `windKmh` / `rain`. The live
  branch stashes its readings instead of formatting them, which is what makes
  that possible; the trigger badges read the numeric field and the pills and the
  required-layer reasons read the string.

Measured against the built app (`.freebuff/gp-rain-trigger.cjs`), on the user's
own trip shape: strip `Min Temp | Activity | Max Temp | UV | **Rainy** | Not
overnight | Quick Trip`, context `rain=100 precip=100% wind=14 km/h band=18..23`.

Pinned by a new group in `GearPackCore.tests.js` (416/0), which also pins the
two things that make this an honest widening rather than a replacement — a day
row that states nothing leaves `current` in charge, and a wetter instant is never
lost to a calmer day row — plus the trip-window scoping (a 1-day trip is not
packed for day 3's storm; a 3-day trip is). The pre-existing assertion
"wind/precip still come from current" was reworded, because `current` is now the
floor and not the ceiling; its fixture states no rain or wind of its own, so it
still passes unchanged.

Mutation-proved at both layers: disabling the window scan fails 7 assertions,
and rebuilding with it disabled reproduces the reported strip exactly
(`rain=0`, no Rainy pill).

#### 9.1j A Worn row stays Worn when it is packed

User report, verbatim: *"as soon as I pack an item that it is 'worn' it becomes
carried"*. The attached card is the gear checklist with an **empty closet**, so
every row is an unowned recommendation: Sun Hat / Cap, Sun Hoody, Packable
Windbreaker, Trail Pants / Shorts and Trail Sandals all read `👕 Worn`, and
Ankle Liner Socks reads `🎒 Carry`.

An unowned recommendation has no closet item to carry a `weightType`, so its only
default is the **layer heuristic** — a hat, a shell or a base layer is worn on
the body (`WORN_LAYER_CLS`). That default was applied in the renderer alone:

```js
var mIsWorn = mCountsAs === 'worn' || (mCountsAs === 'carry' && !match && mWornCls);
```

so the pill said Worn while `_countsAs` said carry **for the very same row**, and
the two were never reconciled. Packing is when the heuristic died: the row became
a ghost, the ghost is rebuilt from `td_gear_packed_missing` alone, and the layer
is not in that payload — so the pack recorded `carry` and the row flipped to
Carried the instant it was packed. A state change is not a change of opinion,
and the ghost could not disagree with the row the reader had just looked at.

The same blind spot bit the **pill's own cycle** from the other end: it started
from `_countsAs`, so on a heuristic-Worn row the first click computed
`carry → worn` and stored a no-op — the row looked stuck and needed two clicks
to leave Worn.

The contract, as shipped:

- **`_rowCountsAs(name, item, opts)`** in `GearPackCore.mjs` is the ONE answer,
  and three callers ask it: the renderer's pill, the pill's cycle, and the
  checkbox's pack-time capture. The renderer's private `mIsWorn` spelling is
  gone; a second copy is exactly what let the row and the pack disagree, and
  nothing in the output can see that — both halves were self-consistent.
- **A stored choice is never overruled, including a stored `carry`.** The
  presence test cannot be folded into `_countsAs`, because that resolver
  deliberately collapses "stored carry" and "no choice at all" into the same
  `'carry'` answer — it has to, its callers only ever wanted the type. Here the
  difference is the whole point, so `_rowCountsAs` consults `td_gear_worn_state`
  for **presence** and only its absence opens the heuristic. This one was a real
  hole in the first cut of the fix: asking `_countsAs` alone let the heuristic
  snap a row the reader had deliberately set to Carry straight back to Worn, and
  the test caught it.
- The heuristic applies only when the row is **unowned** and unchosen; a closet
  match is answered by the owned item's own `weightType`.
- The checkbox now hands the pack `countsAs: _rowCountsAs(...)`, so the ghost
  payload carries the value the row was **painting**. Materialising the default
  is not inventing a choice: it is the one click the reader can still make.

Measured end to end against the built app (`.freebuff/gp-worn-pack.cjs`), a real
pointer press on the row's own checkbox: `Sun Hat / Cap` reads Worn before,
**Worn after packing, Worn after a full remount** rebuilt from storage, ghost
`weightType: "worn"`, packed — while `Ankle Liner Socks` stays
`Carried in pack` on both sides (7/7). Mutation-proved: dropping the captured
value rebuilds and reproduces the report exactly (`before: Worn` →
`after: Carried in pack`, ghost `carry`).

Pinned by a new group in `GearPackCore.tests.js` (the seam's contract, including
the stored-carry hole above) and a new group in `GearPackWidget.tests.js` (the
OWNERSHIP — exactly one `_rowCountsAs` call site in the renderer, no private
spelling beside it, and both the cycle and the capture routed through it). The
ownership pin is the one that matters: the defect was invisible in markup, so
what can be asserted is that there is only one answer to ask.

#### 9.1k Socks are worn — the worn-layer table was a second answer

User report, with the row attached: *"this item should be 'worn' instead of
carried (catalogue/recommendations)"*. The row is `Ankle Liner Socks`,
`data-gp-layer="socks"`, tooltip *"Carried in pack"*, pill `🎒 Carry`.

`GearPackCore.WORN_LAYER_CLS` listed **every layer class except `socks`**:

```js
{ active: 1, bottom: 1, shoes: 1, gloves: 1, insulation: 1, shell: 1, accessory: 1 }
```

That omission is not random. `socks` is missing precisely because it is one of
the three roles a NAME can state and a FILING can get wrong — which is the whole
reason `GearKit.wornRoleByName` exists:

> These three are the roles a name can state unambiguously and a filing can get
> wrong: they are whole garments, not layer types, so "Ankle Liner Socks" filed
> under `Clothing > Active` says Active when the item plainly says Socks.

So the widget's table was a **second answer to a question the engine already
answers**, and the two disagreed on exactly the garment the engine had been
added to stop that class of slip. `_layer` already asked the engine for this
reason, one line above in spirit: *"the engine owns the words … this stays a
question, not a second list, and the two classifiers cannot drift."*

The contract, as shipped:

- **`_isWornLayer(layerCls, name)`** is the one answer. It asks
  `GearKit.wornRoleByName(name)` **first**, and keeps `WORN_LAYER_CLS` only for
  the layer classes a name cannot state (a shell, a puffy, a hat). So a row wears
  or carries because the engine says its name is a worn garment, or because its
  layer class has always been on the body — never because a widget kept its own
  word list.
- **Three callers, and the third was the same bug one transition over.** The
  renderer (pill *and* tooltip — "Worn on body" beside a Carry pill would be the
  next version of the same disagreement) and the pack-time capture were already
  routed through `_rowCountsAs` by §9.1j. The **swap** path still held its own
  `WORN_LAYER_CLS[...] === 1`: swap REPLACES the row, so a worn-layer ghost it
  did not carry the choice across lost it — the identical defect, one transition
  over. All three now ask `_isWornLayer`, and neither `GearPackRender.mjs` nor
  `GearPackWidget.mjs` imports the table at all.

Measured against the built app (`.freebuff/gp-socks-worn.cjs`, 8/8): socks read
`Worn`, the tooltip reads `Worn on body`, the ghost stores `worn`, it survives a
remount, and the swap seam carries it. The probe's main assertion is a **sweep**,
not a hand-picked pair: every rendered recommendation row must agree with
`_isWornLayer` for that row, and it reports **0 mismatches across 18 rows** — so
the check cannot rot into checking two names that a temperature change deletes.
(Derived hydration rows — Water / Food / Electrolyte — are excluded: they are
plan-computed and fixed Consumed by design.)

Mutation-proved at both layers: making `_isWornLayer` table-only rebuilds the
report exactly (`socks: "Carried in pack"`, tooltip `Carried in pack`) and fails
5 of the 8 checks; the unit suite fails 3.

**A note on my own test.** The §9.1j group I wrote an hour ago asserted that a
`socks` row reads `carry` — with the message "the heuristic is per layer, not a
blanket". It was a plausible-looking assertion that **encoded this bug**, which
is the failure mode §9.1h warns about: a plausible invented claim about the
code, written from a reasonable-looking reading of a table. It is corrected here
and the correction says *why*, and the sweep above is added precisely because a
hand-written expectation is what went wrong.

#### 9.1l A meal is Consumable — the third role, from the engine

User report, with the row attached: *"this should be consumable"*. The row is
`Freeze-Dried Meal` — `data-gp-layer="food"`, `Cook · Food`, "Kit Recommended ·
Cooking & hydration for the trip" — rendering `🎒 Carry`.

Same shape as §9.1k, one role over. §9.1k removed a hand-written table that
answered worn-vs-carry while the engine answered it too. **Consumed had no
second answer at all**: it came only from a stored choice or an item's own
`weightType`, so an unowned recommendation had no default that could ever be
"eaten" — the whole third of the pill's vocabulary was unreachable from a
recommendation.

The engine already declares it, and says so in its own comment: *"`food` is a
**consumable** scaled by trip length rather than a layer"*, with
`LAYER_CLASSIFIER['Cook & Hydration'].food` carrying the words.

The contract, as shipped:

- **`GearKit.consumedRoleByName(name)`** is the sibling of the existing
  `wornRoleByName`, and both now delegate to one shared `_roleByName` helper — so
  "what counts as a name stating a role" cannot come to mean two things, which is
  how the worn answer and the consumed answer could each be right about their own
  list while disagreeing about a meal. It reads the **same** `LAYER_CLASSIFIER`
  lists `classifierLayer` reads: no new vocabulary, and the fixture stays the only
  place the words are declared. Every category declaring a `food` list is
  scanned, not only Cook & Hydration, because a filing can put a meal anywhere
  and this is a question about the **name**.
- **What is deliberately not in it.** `filter`, `bottle`, `stove` and `cookware`
  are Cook & Hydration **base roles** because you *carry* them — a filter is not
  eaten. Water is consumed but is not gear, and the engine already owns it as
  `CONSUMABLE_MODEL` (the trip's requirement, scaled by length), which is a
  different question from what one row counts as.
- **`_isConsumedLayer(name)`** asks the engine and has **no table fallback** — an
  asymmetry with `_isWornLayer` that is deliberate and commented. Worn has a
  floor because a layer class is genuine evidence (a shell is on the body).
  Consumed has none: `food` is the only consumed role and it is not in
  `WORN_LAYER_CLS`, so any floor here would have to be a **new invented list** —
  the mistake itself. With the engine absent the answer is "not consumed", which
  is what every row read before.
- Consumed is checked **before** worn (a name cannot be both, and `food` is the
  more specific claim), and a stored choice still wins in either direction.

**The trap this had to avoid.** Simple mode — an unowned recommendation — cycles
a hard `Worn ↔ Carry` pair, commented as *"since there is no real closet item to
carry a consumable weightType"*. That stopped being true in §9.1j, when the ghost
payload began carrying the Counts-As. Left alone, the new Consumable default would
have been a **dead end**: a row the engine says is food, reading Consumable, with
no single click able to change it. So a consumed row now cycles `Consumed ↔
Carried` — and Worn is deliberately not offered for food, because it is not a
state a meal has.

**And the tooltip was the third copy.** It carried its own boolean "is this a
worn-layer row" with no third state at all, so it said "Carried in pack" about a
meal the pill was about to call something else. It now states **the role the
pill shows**, from the same one answer — including wording for the third state
("Eaten on the trip") that previously did not exist.

Measured against the built app (`.freebuff/gp-food-consumable.cjs`, 10/10):
the meal reads `Consumable`, its tooltip reads `Eaten on the trip`, one click
takes it to `Carried in pack` and a second brings it back. The probe asserts two
sweeps rather than hand-picked names: every rendered row must agree with the
engine's own answer (**0 mismatches**), and **no row the engine does not call
consumed may be Consumable** (**0 false positives**) — the second is what stops
"Cook & Hydration" quietly becoming a synonym for "eaten", which is the failure
this seam could most easily have introduced. A bottle and a water filter are
checked by name as well, since both are Cook & Hydration base roles you carry.

Pinned by a new group in `GearPackCore.tests.js` (444/0) covering the engine
seam's own scope, the reported row, consumed-before-worn, a stored `carry` still
winning, and both pill cycles. `wornRoleByName`'s existing answers are asserted
there too, because `_roleByName` is a refactor of shared behaviour and the
socks-before-shoes order is load-bearing ("Wool Socks for Trail Shoes").

Mutation-proved: disabling the consumed branch rebuilds the report exactly
(`meal: "Carried in pack"`, tooltip `Carried in pack`) and fails 5 of the 10
browser checks and 2 unit assertions.

#### 9.1m A derived row is filed, not guessed — the section and the caption are ONE answer

User report, with three rows attached: *"here we got some items that got the
wrong category. it says accesory->detail, but those should be cook & hidratation
items, with subsection as nutrition or as hidratation"*. The rows are the
plan-derived AUTO ones — `Water Carry 0.7L`, `Food Rations 0.19kg`,
`Electrolyte Tabs x2` — and two of the three rendered `Accessory · Detail`.

The row was not mis-filed. It was **not filed at all**, and something else was
pinned over the hole:

- `HydrationScenario.deriveHydrationRows` builds the three rows with
  `category: 'Cook & Hydration'` and **no `subcategory` and no `_layer`**. The
  caption (`_subCaption`) reads the subcategory and nothing else, so with none
  the row fell through to the accessory layer's own label — the pack's
  everything-else-is-an-accessory default, rendered inside the kitchen.
- `GearPackWidget` then forced `hr._layer = LAYERS.food` on **every** derived
  row, purely so all three would share one section (the comment records the
  reason: an earlier version let them fall to the flat tail and the user asked
  for one indentation). That force reaches `_rowSub` — the **section** bucket —
  and cannot reach the caption. So the two answers were structurally unable to
  agree, and for two of three rows they did not: pinned to the Food section,
  captioned as an accessory. **A single forced field was answering a question
  about the section while the caption was answered by a field nobody set.**

The contract, as shipped:

- **The rows carry real taxonomy subs.** `Hydration` and `Nutrition` are new
  members of `GearTaxonomy`'s frozen `Cook & Hydration.subs` (with matching
  pills in the edit dialog — `mainCats[mc].subs` is rebuilt as
  `canonSubs.map(id => subById[id]).filter(Boolean)`, so a canonical sub with no
  pill is silently DROPPED from the picker, and a new sub that rendered nowhere
  would have been worse than the bug).
- **The forcing is gone.** The row's own sub now drives both: `_rowSub` matches
  the caption token against the category's subs FIRST, and `_layer` classifies
  the same sub for the strip. Section and caption are one answer, so they cannot
  disagree — and deleting the force is safe rather than tidy, which M2 below
  measures rather than assumes.
- **Both subs classify into EXISTING roles**: `Hydration → bottle`,
  `Nutrition → food`, in `GearPackCore._layer` and in `GearKit.layerFor`. This
  is why the Gear Optimizer's matrix is deliberately **not** extended — its
  `CATEGORIES` list is the COLUMN vocabulary, one column per engine layer key,
  and a second column on `bottle` / `food` would double-list every item filed
  under it and dilute the coverage denominator (`total = bands × acts × cols`).
  That divergence is commented at the mirror, which previously claimed to mirror
  `GearTaxonomy` "exactly".
- `Hydration` moved off the pack's old water rule, which answered `LAYERS.filter`
  — carried water is a **bottle**, not a water-*treatment* role. The two
  classifiers were changed together and are held together by the existing
  pack↔engine drift sweep, which now carries both new subs as cases.

Measured against the built app (`.freebuff/gp-hydration-sub.cjs`, 10/10):
`Water Carry` and `Electrolyte Tabs` sit in the **Hydration** section captioned
`Hydration` on a `bottle` strip; `Food Rations` sits in **Nutrition**; no
derived row reads `Accessory · Detail`; and the assertions are a **sweep**, not
three hand-picked names — *every* derived row's caption must equal the section
it is rendered in, and the same three rows must survive a real remount (a
render-time fix would not).

Mutation-proved in both directions, because the fix has two halves:
**M1** (drop the rows' `subcategory`) rebuilds the report exactly — both rows
`(flat — no section)` / `Accessory · Detail` — and fails 6 of the 10 browser
checks. **M2** (restore `hr._layer = LAYERS.food` *with* the subs in place)
leaves all 10 passing, which is the measurement that says the old force never
contributed the caption and that removing it changes nothing else.

Pinned by new assertions in `GearPackWidget.tests.js` (1885/0 — the rewritten
derived-row group now states the Hydration/Nutrition sections, the strip class
and the captions) and `HydrationScenario.tests.js` (42/0), plus two cases added
to the pack↔engine drift sweep in `GearPackCore.tests.js` (454/0).

#### 9.1n Sun is a CONDITION of the trip, not a proxy for its high temperature

User report, with the pill attached: `🕶️ UV · Sun protection` on *“a trip that
is cloudy and rainy and 23º degrees max temp”*. §9.1i had already made rain and
wind the **trip window**, so that same strip was saying **Rainy** and **UV** about
the same day at once.

`GearKit.triggerBadges` fired the sun badge on `tHigh >= 20 °C` and nothing else
— no cloud, no rain, and no UV reading, because the app takes none at the badge.
It was a claim about a measurement that was never made. Two facts made it worse
rather than better:

- The fixture's own sunscreen rule is a **UV INDEX** (`weatherTriggers.thresholds.uv.sunscreenMinUvi: 6`),
  and the payload has carried `uvi` all along — on the very slots the pack
  already reads for rain and wind (`start` / `peak` / `cold` / `hourly[].slot`),
  which the Active Trip conditions card has been reading all along.
- The badge is a `cond`, so it also suppressed `Conditions Nominal`: an
  overcast 23 °C day claimed the one trigger that was not true.

**What the user asked for is the rule, and it is the right one:** the pills are a
**set**, not a competition — *“if sunny during the trip we could have the uv sun
protection pill but if its rains we also have the rain or snow or windy pills.
during the trip we could have multiple conditions”*. So UV is widened over the
trip exactly like rain and wind, on the trip's **worst** UVI:

- **`ctx.uvi`** is the trip's max UVI, read from the same slots by the same
  `_dayConditions`, with `current` as the floor and **widening only** — a UVI can
  add the badge, never remove one. A sunny hour inside a wet trip therefore
  states UV *and* Rainy, and an all-rain trip states Rainy alone.
- **`triggerBadges`** answers `uvi >= sunUvi` when a UVI is stated, and falls
  back to the 20 °C proxy **only** when the payload states none — the same
  “never narrow” rule §9.1i shipped, so a forecast without UV keeps the sun hat
  it has always shown rather than silently losing one.
- `sunUvi` is read from the fixture, not restated, and `sunC` is now documented
  as the fallback rather than the rule.
- **The pill states the reading it claims** (`UVI 8`), because unlike wind and
  precip it has no display string — and a badge that says “UV” without a number
  is the same unmeasured claim one level down.

**The trap this nearly shipped into, and the unit test that caught it.**
`_scanTripDays` — the ONE trip-windowing rule §9.1i created — combined the
readings its picker returned by **hand-listing two field names**:

```js
if (typeof picked.rain === 'number' && …) out.rain = picked.rain;
if (typeof picked.wind === 'number' && …) out.wind = picked.wind;
```

`_dayConditions` began returning `uvi`, and it was dropped **right there**. The
widening read as done in both places and was not: the unit group asserting
`ctx.uvi === 2` for the reported payload came back `1`. A short list of names is
not a short list, it is a place the next reading is silently forgotten, so the
loop now combines **every** numeric reading the picker returns, whatever it is
called. The next reading the trip window cares about needs no edit there at all.

Measured in the built app (`.freebuff/gp-uv-window.cjs`, 8/8): the reported trip
reads `Min Temp · Max Temp · Windy · Rainy · Not overnight` with **no** sun pill;
the same trip with one sunny hour reads `Min Temp · Max Temp · UV · Windy · Rainy
· Not overnight` — all three conditions together, which is the behaviour asked
for; a hot dry 23→31 °C trip still states UV; and a warm trip whose payload
states no UVI still does.

Mutation-proved both halves: restoring the temperature-only rule brings the
report straight back (probe fails), and re-hand-listing the scan loop's field
names fails the `_getWeather` group.

Pinned by a new `triggerBadges` group in `GearKit.tests.js` (the report itself,
the no-UVI fallback, a stated low UVI suppressing it below 20 °C, all three
conditions coexisting, and the badge stating its reading) and by new cases in
the existing `_getWeather` trip-window group in `GearPackCore.tests.js`
(458/0), which is where the dropped reading was caught.

**Not done, deliberately:** the strip has no **snow** trigger. The user named it
as a member of the pill family, and it would be a new badge key, threshold
fixture entry, disposition row and both locales — a separate change, not a
quiet addition to this one.

#### 9.1o The starters write wore the neutral base, which reads as disabled

User report, with the button attached: *“improve the color of this, it is grey
so it looks like it is not enabled”* — `Add these 3 items`, the write of the
empty-pack STARTERS block.

The block rendered with the **bare** `class="gpa-btn"`. The base treatment is
`rgba(255,255,255,0.05)` on a `0.14` white border — neutral grey, and on a dark
card that is very nearly the disabled-control treatment. Measured in the built
app before the change: fill `#ffffff @0.05`, border `@0.14`.

**The card already declared the vocabulary it was not using.** The stylesheet
comments `.gpa-btn--primary` as *“this is the write”* and `.gpa-btn--ghost` as
*“a SECONDARY action beside the card's primary one … without the filled treatment
that means ‘this is the write’”*. The starters button **is** the write in that
state, and no second primary can ever be on screen with it: `_gpaBodyHtml` picks
the starters block on `packed <= 0` and the delta block (which owns the other
`--primary`) only in the `else` branches, so the two are mutually exclusive. The
button was the only forward write in the card rendering with no treatment at
all — a styling omission, not a design decision, and the neutral base is exactly
the treatment that reads as “cannot be pressed”.

Shipped: one class, `gpa-btn gpa-btn--primary`. Measured after: fill
`#a78bfa @0.20`, border `@0.55`, **label contrast 13.47:1**, and a real
`disabled` control on the same surface for the comparison the report was making.

`.freebuff/gp-starters-btn.cjs` (9/9) asserts the rendered result rather than the
class: the fill is a real tint and not the disabled control's colour, the border
is materially stronger than that control's, the label clears 4.5:1 against its
own composited fill, the target stays 44px, and the click still writes. The
compositing helper had to be fixed first — it read `.a` off an RGB **array**, so
it returned `NaN` for every contrast and the second half of the probe could not
have detected anything. A measurement that cannot fail is not a measurement.

Pinned in CI by two assertions in the starters group of
`GearPackWidget.tests.js` (1887/0) — the class, and that the bare fallback is
absent — because a colour fix pinned only by a gitignored probe is pinned by
nothing. Mutation-proved: restoring the bare class fails **both** the unit suite
and the browser probe.

**Deliberately not changed:** `Undo` also rendered on the bare `gpa-btn` — see
§9.1p, which gives it its own treatment.

### 9.1p The card has an ACTION VOCABULARY, and a control may not join it bare

The follow-up to §9.1o, and the reason that fix was a one-liner: `Undo` was the
last control still rendering on the bare `.gpa-btn`, and it was there by the same
omission the starters write was. Two controls in a row had no treatment, which is
what makes it a **vocabulary** problem rather than two bugs.

**Why Undo cannot simply take `--primary`.** The starters and delta blocks are
mutually exclusive (`packed <= 0` vs the `else` branches), so the write has the
card to itself. Undo cannot: `canUndo` renders it *after* the body whenever a
snapshot exists, so it co-exists with the write — and with the delta block's
`--primary` in Ultralight mode. Promoting it would put two primaries on one card
and destroy the one thing `--primary` means.

So it gets a **third hue**, which is what makes the hierarchy legible without
counting fills:

| treatment | meaning | fill | hue |
| --- | --- | --- | --- |
| `gpa-btn--primary` | **the write** | `rgba(167,139,250,0.20)` | purple |
| `gpa-btn--ghost` | a secondary *forward* action | `rgba(167,139,250,0.10)` | purple |
| `gpa-btn--undo` | a **reverse** action | `rgba(251,191,36,0.14)` | amber |

Amber is the app's reversal/caution hue, and the fill sits **below** the
primary's 0.20 on purpose: present enough to be unmistakably pressable, quiet
enough never to compete. The disabled reading it replaces was
`rgba(255,255,255,0.05)` on a `0.14` white border.

Measured in the built app (`.freebuff/gp-undo-btn.cjs`, 11/11): Undo renders
`#fbbf24 @0.14` (amber) with an **11.78:1** label contrast, against a real
`disabled` control on the same surface for the comparison the report was making;
the card holds **exactly one** `--primary`; Undo is not it, is a different hue
from it, is a lighter fill than it, and keeps its 44px target and accessible
name.

Two measurements in that probe had to be corrected before they could mean
anything, and both are worth recording because each looked like a passing
instrument:

- the seed wrote a snapshot that `_readPackSnapshot` **rejects** (it requires
  `items`), so `canUndo` was false, the button never rendered, and six of the
  eleven checks were failing on `undefined` — a probe that cannot see its
  subject;
- the purple band in the hue classifier was `250°–300°`, and the primary
  measures **244°** — a range that would have reported “different hue” for a
  genuinely identical fill. A tolerance never shown to catch its own failure is
  not a tolerance.

Pinned in CI by three assertions in `GearPackWidget.tests.js` (1890/0): Undo
carries `--undo`, the bare fallback is absent, and — the one about the vocabulary
rather than the button — **no control in the card renders on `class="gpa-btn"`
at all**, so the next action cannot arrive wearing nothing.

Mutation-proved in both directions, because the ask has two halves: restoring
the bare class fails both the unit suite and the probe; **promoting** Undo to
`--primary` also fails both — which is the measurement that the “one clear
primary write” half is real and not just prose.

#### 9.1q The card had never been MEASURED for contrast or touch targets

Not a user report — an audit, requested directly. And it started from a gap:
`audit:dashboard-ux` checks touch targets by **grepping CSS** for
`.rail-tab { min-width: 44px }`, i.e. it checks a *declaration*. Nothing
measured the Gear Pack card's rendered result, so nothing could know that 18 of
its checkboxes had no accessible name.

`.freebuff/gp-a11y-audit.cjs` mounts the card in Chromium across four real states
(expanded, detail popover open, strategy popover, empty/starter), enumerates
every interactive control (`button`, `role=checkbox|switch|tab|radio`, `a[href]`,
form controls, `[tabindex]`), and measures the **composited** result: every
ancestor background is resolved to the colour a control is actually seen against,
then WCAG 1.4.3 (text), 1.4.11 (boundary) and the AGENTS.md §5.2 44×44 target
are applied. 300 controls discovered, 80 visible, 68 measurable.

**Two real defects, both one-liners, both with a sibling that had the answer:**

- **18 nameless checkboxes.** The owned-row pack checkbox (`data-gp-cb`)
  shipped with no `aria-label` at all. Its sibling two blocks up — the
  recommendation row's `data-gp-cb-pack` — has carried one the whole time. Same
  control, two rows, one of them silent. `aria-checked` carries the state, so the
  name now states the thing being checked.
- **The detail popover's ✕ at 3.00:1.** `.gid-pop .dh-close` painted in
  `--text-tertiary`, below the 4.5:1 its size needs; `--text-secondary` — the
  token the same stylesheet already uses a line away — clears it at **5.24:1**,
  and the box was lightened so the control does not shout over the detail it
  closes.

After both: **text contrast 0 violations, unnamed controls 0.**

**Two instrument corrections, because a green run from a broken instrument is
worse than a red one.** The first pass reported **68 of 68** measurable controls
"failing" the 3:1 boundary rule — the signature of a metric applied where it does
not apply, not of 68 defects. WCAG 1.4.11 is about the boundary of a control that
*needs* one to be identified: a checkbox, an input, a bordered button. A text-only
tab is identified **by its label**, which is measured separately at 1.4.3 (the
category tabs measure 16:1). The metric now splits boxed from text-only
controls, and **both numbers stay in the JSON** so the split cannot quietly soften
the finding. Separately, the target check resolves the nearest enclosing row and
reports the AGENTS.md §5.2 exception as its own line rather than folding it into
"pass".

**What is left is a design language, not 58 bugs.** All 58 boxed controls use the
card's 0.05–0.20 alpha fills and hairline borders on a dark surface, so every one
of them measures between 1.4:1 and 1.8:1 at its boundary. Raising that is one
decision about the card's visual weight, not 58 fixes. Similarly, **28 controls
are under 44px with no enclosing row** — the category tabs (26px), the
"+ Add gear" sub-section chips (19px), the strategy chip (28px) and the weather
rules disclosure (28px) — and raising them is a density decision. Both are left
for the user to rule on rather than changed inside an audit.

The audit's stated limits: 12 controls sit behind a gradient/image backdrop,
which cannot be composited to a single colour, so they are reported as
**unmeasured and excluded** rather than guessed at; and it covers the card's four
reachable states, not every dialog it can open.

##### 9.1q-1 What the user decided, and what it cost to measure honestly

Two decisions came back on the two open questions in §9.1q, and both were the
narrow one: **worst offenders only**, and **extend the tap area, keep the look**.

**Boundary contrast — the two affordances with nothing behind them.** All 58
boxed controls share the card's 0.05–0.20 alpha fills and hairline borders, so
they measure 1.4–1.8:1 as a family; changing that is one decision about the
card's visual weight, not 58 fixes. But two controls are different in kind:
an **unchecked checkbox has no other affordance** — no icon, no underline, its
edge *is* the control — and an **input's border is its affordance** for the same
reason. So `.gp-cb` went `rgba(255,255,255,0.16)` → `0.42` (4.07:1), and
`.search-input-canonical` went from `var(--border-strong, …)` (1.42:1 measured)
to `rgba(255,255,255,0.34)`. The second is on **that rule**, not on the token:
`--border-strong` is also read by toasts and widgets, which are not part of this
fix. Boxed-control boundary failures: **58 → 18**, text 0, unnamed 0.

**Tap targets — a hit expander, and the two bugs that hid it.** A transparent,
absolutely positioned `::after` 44px tall extends the target without taking
layout space or painting a pixel, so the card's density is untouched. It is
**vertical only on purpose**: these sit in horizontal rows with ~6px gaps, so a
vertical hit area spills into the gap and cannot reach a neighbour, while a
square 44×44 box around a 19px chip would overlap the chips beside it and steal
their taps. The fix would have caused the bug it was meant to remove.

Two things then made the fix look present and not be there, and both are worth
recording because neither raises an error:

- **The category tab strip is a scroll container, and overflow clips hit
  testing.** `.gp-category-tabs` scrolls (`overflow-x:auto`, whose computed
  `overflow-y` is also `auto`), and `overflow-x:auto` cannot be paired with
  `overflow-y:visible` — the spec computes a `visible` axis to `auto`. The
  expander was therefore cut back to the scroll port. The port is the border box
  minus the borders minus the horizontal scrollbar (measured at ~20px in
  Chromium), so the strip now carries asymmetric padding (20px above, 30px below)
  and an equal negative vertical margin: the port grows, while the border box's
  **layout height is unchanged at 36px**. Measured after: `102×44` tappable on a
  `103×28` drawn tab.
- **The rationale itself deleted the rule.** The comment explaining that was
  emitted as a *string operand* of the stylesheet concatenation, so literal
  `// …` text landed inside the CSS. CSS has no line comments: the parser hit an
  invalid selector, recovered by skipping to the next `;`/`}`, and swallowed
  `.gp-category-tabs` whole. The rule was in the file, absent from the CSSOM,
  and `getComputedStyle` reported `display:block` on a `display:flex` rule. The
  text is now a JS comment between operands.

**The instrument had to change too, or the fix was unfalsifiable.** A pseudo-element
takes no layout space, so `getBoundingClientRect()` — what the target check used
— is structurally blind to the expander: the audit would have reported the same
28 violations whether or not the rule existed. It now measures the **true** target
by hit-testing (`document.elementFromPoint`) over the control and its
surroundings, and reports the largest all-hit rectangle of at least 44×44 that
still overlaps what is drawn. Ancestor clipping counts, because a clipped
expander is not hit-testable either — that is the second reason geometry is the
wrong instrument here.

Three honesty rules came out of that, each from the run misbehaving:

- The probe **refuses** to answer unless the control's own centre hit-tests to
  the control, and records the refusal instead of guessing. An off-viewport
  control is scrolled into view first and only then refused.
- The harness paints a full-viewport `#smc-server-error.shared-modal-overlay`, so
  **every** hit test landed on the modal and the first run refused all 71 of 71
  candidates. A view like that cannot distinguish a clean card from a broken
  probe, so the overlay is removed and **a floor was added: if no candidate can
  be judged at all, the run exits non-zero** rather than reporting.
- The four buckets in section 3 were overlapping (the row exception counted
  controls that also had an expander), so "43 solved" was not a partition of 71.
  They are now assigned in priority order — refused, measured hit, enclosing row,
  neither — and the report prints `a+b+c+d = small.length`, which fails the run
  if it ever drifts.

**Falsified, not asserted.** `GP_AUDIT_NO_TAPAREA=1` deletes the rules at runtime
and the same script re-runs: bucket **b collapses 22 → 0** and **c rises 0 → 22**,
naming exactly the four families. The first attempt at that run printed
`> MUTATION RUN` and mutated *nothing* — the page read a flag Node never set — so
the flag is now passed into the page and a run that deletes zero rules is a
hard failure. Seven CI pins in `GearPackWidget.tests.js` and two in
`styles.tests.js` cover the mechanism, the vertical-only constraint, the
scroll-port geometry and the raised borders; each was mutation-proved to fail
(3/3 mutants detected).

**Result:** under the 44×44 target, 71 controls — **0** with no 44×44 target,
**22** reaching it through a measured hit area, **41** through the enclosing-row
exception, and **8 the probe declined to judge** (6 category tabs scrolled out of
the horizontal strip, 2 checkboxes), stated as this audit's coverage limit rather
than counted either way. The 41 row-solved controls are a 20px checkbox in a
50px row — the AGENTS.md §5.2 exception — and the 18 remaining boundary
failures are the family's visual weight, still the user's call.

### 9.2 Removed controls

- **"Apply to my checklist"** — removed. The popover no longer writes.
- **"Undo last apply"** — removed **from the popover**. See §9.4; it must not be
  removed from the product.

This is what resolves the §7.1 conflict: with the popover write-free there is one
writer (the advice card), not two competing for one undo slot.

### 9.3 ARIA — DECIDED: keep the radiogroup, style the rows as switches

The controls *look* like toggles but the state is one-of-N, and two mutually
exclusive `aria-pressed` switches are a lie to assistive tech: a screen reader
announces two independent switches, and turning one on silently turning the other
off is not expressible. It also breaks the roving tabindex the popover already
uses (`tabindex="0"` on the checked radio, `-1` on the rest).

**Confirmed.** `role="radiogroup"` + `role="radio"` + `aria-checked` + roving tabindex,
and render the rows with a switch-style on/off indicator in CSS. ARIA describes
the interaction model; CSS describes the look. Manual remains a real third radio
rather than "both toggles off", which is what makes the state honest.

**Naming — the visible heading IS the group's name.** "Which list" was written
three times (the popover heading, the dialog's `aria-label`, the group's
`aria-label`) with the on-screen copy as a plain `div` that assistive tech cannot
see. The heading is now the dialog-title element the app already uses (`<h2>`,
like `gop-score-modal-title`) carrying the id the `role="radiogroup"` points at
with `aria-labelledby`, so the announced name cannot drift from what is on screen.
A real `<h2>` brings UA block margins and the global reset covers form controls
only, so the rule states `margin:0` — that is a real margin being neutralized, not
a defensive one (§5.1).

**A row's hint is its DESCRIPTION, not part of its name — and that needs TWO
attributes, which is the measured part.** Nested as plain markup the hint joined
the name, so each row announced as "Show Recommendations The trip's own list for
this forecast, one best pick per layer." — 80 characters before the role, the
checked state or the position in the group.

`aria-describedby` alone does **not** fix that. `role="radio"` takes its name
from CONTENTS, so adding the description left the hint in the name *and* added it
as the description: the browser's own accessibility tree (Chromium, read over CDP
by `.freebuff/gp-strat-a11y.cjs`) returned `name = "Your packStarts empty, no
suggestions — weather is advisory only."` **and** `description = "Starts empty,
no suggestions — weather is advisory only."` — the hint announced twice. The name
needs its own source: every row now carries `aria-labelledby` pointing at its
title span and `aria-describedby` pointing at its hint (plus the "Needs a
forecast" note's id when the row is `aria-disabled`), so the tree returns
`name = "Your pack"` with the hint as the description. An idref that resolves to
nothing is silent, so the test asserts BOTH halves — the reference and the
element it points at. The probe also removes each attribute in turn and shows the
hint collapsing back into the name, so the check is falsifiable rather than
decorative.

The manual hint dropped the opener its own title already says ("Your own pack." —
the description is read straight after the name now, so the repetition was
audible), and `aria-orientation="vertical"` states the layout the rows have.
Two measured browser facts worth keeping: `text-transform` is part of the
announced text (the heading's name comes back `"WHICH LIST"` and the note
`"NEEDS A FORECAST"`, so the probe compares case-insensitively), and the
`aria-disabled` row is exposed with `disabled: true` — dimming alone is not what
a screen reader reports.

Any change to these handlers must preserve the popover's containment ordering —
a click inside a popover is never an outside click, so the popover's own controls
are handled first and the dismissal goes below them. `GearPackWidget.tests.js`
("real ancestor chain") is the test that catches a regression; a one-selector
`closest` mock passes against the broken version.

### 9.4 DECIDED — Undo moves to the card (it does not disappear)

`_setPackPreApply` / `_hasPackPreApply` / `_restorePackPreApply`
(`GearPackCore.mjs:1143-1175`) exist for exactly one purpose: putting the
checklist back after a bulk write. The restore is **one-shot** (it deletes
`snap.preApply` so a second Undo cannot replay a stale map) and goes through the
one writer `_writeChecklist`.

The popover's Undo was reachable *because* the popover had an Apply. Remove Apply
and the only remaining bulk write is the card's **"Add all to checklist"** — the
Ultralight rebuild, which **drops items**. If the Undo affordance is deleted
rather than moved, that rebuild becomes **irreversible**, and one mis-tap destroys
a hand-built pack.

Settled: the card's destructive action captures `preApply` before writing and offers
the same one-shot restore. Deleting the *button* was fine; deleting the *recovery*
was not.

Accepted as-is: the Undo sits on the card **persistently**, not only after a write.
Leaving that visible rather than hiding it until something has been written is a
deliberate choice — do not "tidy" it into a conditional later.

### 9.5 Icons — inline SVG only, never glyphs

Add `class="ul-ico-svg"` inline SVG (`1em`, `stroke="currentColor"`) from
`UL_ICONS`, per the standing chrome-icon rule. A hand-inlined pictograph fails
`audit:emoji-presentation` when it sits alone between `>` and `<`, and no font
stack can be trusted not to substitute a box.

Available today (24 in `src/utils/UiKit.html`) — suggested mapping:

| row | icon |
|---|---|
| Manual | `svgPencil` — you maintain it |
| Show Recommendations | `svgLayers` — one best pick per layer |
| Show Ultralight | `svgScale` — it is a weight trade |

The two removed actions need no icons. If Undo moves to the card, reuse the
existing `↩` treatment rather than inventing a glyph.

Icons are decorative next to a visible label, so they take `aria-hidden="true"` —
no accessible-name duplication.

## 10. Hydration + nutrition reminder (PROPOSED — separate slice)

The card should remind the user of the water and nutrition the trip implies, and
offer to add them, because reaching them today means navigating to the hydration
widget and tapping "Add to gear checklist" by hand.

### 10.1 Most of this already exists, in BOTH directions

`GearPackCore.mjs:100-114` documents the sync mode (`htfp_pack_mode`), owned in
`GearPackCore` *beside the pack state it gates* because both sides read it:

- **AUTO** (default) — the plan owns the rows. Water Carry / Food Rations /
  Electrolyte Tabs are checklist entries kept in sync with the plan's amounts.
- **MANUAL** — the user owns the list; rows enter only via "Add to gear checklist".

And the reverse direction is already wired
(`HydrationTrackerFullWidget.mjs:317-323`):

> Reverse direction (pack -> planner): every pack mutation goes through
> `GearPackCore._writeChecklist`, which dispatches `td:gear-closet-changed`; this
> widget listens and re-reads the checklist, so packing a row in the pack
> immediately updates the strip's packed count.

**So the "the hydration widget must know" requirement is already met by an
event.** The card adds no notification channel; it writes through the existing
path and the listener does the rest. Building a second channel would create the
second-writer problem this feature exists to avoid.

What is genuinely new is a **second entry point**, not a new capability.

### 10.2 The load-bearing detail: the checklist key IS the row name, amount included

`HydrationScenario.deriveHydrationRows(result, t)` (`:356`) builds each row as:

```js
name: t('...waterCarry', 'Water Carry') + ' ' + result.totalWater.toFixed(1) + 'L',
item: ..., weight: Math.round(result.totalWater * 1000),
category: 'Cook & Hydration', weightType: 'consumable',
_derivedHydration: true, _hydKey: 'water', _badge: 'auto'
```

The **amount is part of the row's identity**, and the checklist is keyed by row
name. The planner then prunes stale plan-amount names when the plan changes, and
recognises a row the user has taken ownership of, via a derived-row name pattern
built from the same labels the rows are *written* with.

Consequences the card must respect:

- It must consume `deriveHydrationRows` output **verbatim**. A hand-built
  "Water Carry 2.5L" that differs in spacing, locale or rounding is not
  recognised as plan-derived, so it will not prune on a plan change and will not
  reconcile under AUTO.
- The number the card *displays* can go stale against the plan, because the plan
  owns it. After any plan change the card re-reads; it never caches the figure.

### 10.3 The card's action is conditional on `htfp_pack_mode`

| mode | what the card says | action |
|---|---|---|
| AUTO | rows are already checklist entries, kept in sync | **none** |
| MANUAL | "2.5 L water · 3 nutrition per day" | **Add to checklist** |

Offering the add under AUTO would inject rows the user did not ask for; the
"already included" copy under MANUAL would hide work the user still owns. The card
**reads** `htfp_pack_mode` and never writes it — the planner's chip owns the write.

### 10.4 Read the amounts; never compute them

Sources, all owned elsewhere: `HydrationScenario.calculateScenario` /
`tripDraftScenario` for the figures and `deriveHydrationRows` for the rows, then
`GearPackCore.gearPackChecklistMutation` for the write. Amounts also scale with
**effort grade**, which is a sanctioned seam (`EffortGrade`) — the card must not
re-derive the grade either. Two surfaces computing liters for one trip is the
failure this session has produced repeatedly.

### 10.5 Same degraded-input banner

Hydration scales with effort grade *and* weather, and both are currently
degraded: live weather never leaves the browser (`b011ad8c`), and effort grade was
the source of the fabricated wind advisory. These numbers are therefore built on
fallback conditions today and need the same banner as the gear picks — not a
second, differently-worded one.

### 10.6 Scope

One card spanning gear + hydration + nutrition, and the first cross-domain write
path in this feature. Ship it **after** the gear advice card so a regression in the
cross-domain write is attributable to it (§0.10, small tested vertical slice).
Gate on: `src/services/HydrationScenario.tests.js`,
`HydrationTrackerFullWidget` coverage for the added-row path, and the gear-parity
gate if any ladder input changes (it should not).

## 11. Load Map markup pass — SHIPPED (remove duplicated data, combine elements)

Reported as: the Pack Load Map modal wastes too much height. Owned entirely by
`src/views/widgets/GearLoadMapWidget.mjs`; measured in Chromium with
`.freebuff/glm-height-probe.cjs` against the built `public/`.

### 11.1 Measured result

| Card | Before | After |
|---|---|---|
| Inside the bag | 1381px | **659px** |
| Column 2 (total height) | 1598px | **876px** |
| How hikers pack it (guidance) | 1451px | **493px** |
| Tallest column | col 3, 1451px | col 2, 876px |

Modal body is now 638px with `bodyScrollH === bodyH` — the dialog no longer
scrolls at all on the measured viewport, because every tall region caps itself
instead of pushing the body past the fold.

### 11.2 The cap that was structurally unreachable

`.glm-rows` carried `max-height:44vh` but `rowHtml` wrapped **every row in its own
div** — 28 wrappers, one row each — so no single group could ever reach 44vh and
the cap was decoration. Two defects fixed together, because either alone is
inert:

- `rowHtml` no longer self-wraps. One `.glm-rows` per **zone group** (4 wrappers,
  ≤9 rows each).
- The cap moved **up** to a new `.glm-list` region that wraps all the groups.

`.glm-rows` has NO cap of its own, and that is pinned: a per-group cap inside a
scrolling list gives the list a second, nested scroller.

The `sort === 'weight'` path and the zone-group loop are two different HTML
builders, so **both** must close the region. The pin asserts 2 matches plus a
negative check, because "one of the two paths closes it" is exactly the state
that looks correct in a spot check.

The **worn group** moved inside the region — it was 195px of rows living outside
the thing that scrolls.

### 11.3 Slabs: 6 elements → 3

Three zones drew near **and** far faces as two `.glmpack-slab` elements that were
byte-identical apart from `data-face`. One element per band now; the far face is
its `::after`, moved by the near→far **offset** (`-pd + 2`) rather than restating
both planes, so the pair cannot drift. Verified in-browser: near `z = +58`, far
`z = -116` relative (= `-58` absolute), and `.42` nested in `.62` compositing to
the `.26` the far face used to paint on its own.

`[data-overflow]::after` mirrors the dashed overflow treatment, or a dashed band
would show a solid face behind it.

### 11.4 Merging the pseudo moved a NEW failure mode with it

A pseudo with `content:none` does not render — the far face vanishes and one
translucent sheet is left where a band was drawn. Every existing slab assertion
reads the **opacity and the plane**, so the mutation that set `content:none`
satisfied all of them. Found by `.freebuff/mutate-glm-height-pins.cjs`, which
reported that mutant NOT DETECTED. The pin added in response is
`.glmpack-slab::after{content:""` — a box must be generated.

### 11.5 NOT done: folding the item's top/bottom walls into `::before`/`::after`

The obvious next tidy-up, measured, and **reverted**: 48 nodes saved, **0px** of
height, and the render **changed** — pixel diff of angled captures = 3589
differing px (1.59%, max delta 238) confined to exactly the top face of each of
the four items, because a `preserve-3d` parent does not sort its children by
paint order. Four real `<span class="glmpack-side glmpack-side-*">` children stay,
and a CI pin asserts exactly 4 so this is not re-attempted from memory. The
band-face test ("each of the three body bands is drawn on BOTH faces") was
**restated** against the new mechanism (3 slabs, near plane + offset, no
`data-face`) rather than deleted.

### 11.6 Coverage

`src/views/widgets/GearLoadMapWidget.tests.js` 290/290. Nine pin mutants, all
DETECTED: the `.glm-list` region, the row no longer self-wrapping, the cap on
`.glm-list`, a per-group cap re-added, the worn group outside the region (both
HTML paths), the guidance cap, the slab far face, `data-face` reinstated, the
four side walls.

## 12. Load Map figure — SHIPPED (worn clothes on a body, pill beside the pack)

User request, verbatim: *"lets move the worm clothing and and pill next to
backpack, maybe we could use a human (and or companion if clothing for the
companion is shown)"*. Owned by `src/views/widgets/GearLoadMapWidget.mjs`.
Measured in a real browser with `.freebuff/glm-preview.cjs`, which renders the
widget's own markup and its own injected sheet to a standalone page.

### 12.1 What replaced the body ring

The worn rails are gone. `wornRingHtml` drew a dashed box around the pack with a
70px rail of chips on **each side**; the same chips are now drawn on a figure of
a person, grouped by the part of the body each is worn on and read head-to-feet,
with a leader line from each chip back to the body. The worn count/weight pill
moved out of the dialog's sub-header and sits immediately right of the pack,
above the person it counts — the sub-header copy was the one of its three
statements that could not be read against the thing it was counting.

### 12.2 The binding edge changed sides, and that is why the ring was removed early

The pack's axis is `left:46%`, so the gutter **right** of it is `0.54*W - bw/2`
and the one **left** of it is `0.46*W - bw/2`. The ring needed a rail on both
sides and was therefore bound by the narrow side, which is why it had to be
deleted below 450px of stage. A single figure needs one gutter, so it hangs on
the wide side and survives to **460px** (`56 + 46 + 6 = 108` of figure against
`0.54*460 - 138 = 110`). Below that the layer is `display:none` rather than
clipped, and the worn group in the list still carries every row.

### 12.3 The scene grows to hold the figures

Measured: nine worn chips need **434px**, and the band beside a 300px pack is
376px — **six of the nine sat below the stage**, boots included, with nothing on
screen saying so. A scrollable chip column is not an answer to "where are my
clothes", so the stage's height became `max(bag + 190, figures + hudband)`. The
figures' need is computed in JS from the same chip constants that lay the chips
out and published into `--glm-figne`; `--glm-hudband:116px` is declared once, on
the stage, and read by both the stage that must clear it and the band inside it.
The cap follows the figures too (`min(70vh, max(620px, need + band + 8))`), or
the scene would grow and then be clipped at a ceiling that never heard of them.
`max-height:100%` plus the scrollable chip column remain as the safety net for a
font that outgrows the estimate, so an over-estimate costs pixels and an
under-estimate cannot clip.

### 12.4 The dog is paid for in height, not width

The companion figure appears when the KIT carries a companion LAYER
(`dog`/`dog-sleep`) — not when a pet is on the crew, and not on a name grep. It
is stacked **under** the person in the same column, so it costs no width and
there is therefore no width at which it has to be hidden. Its chips are BAG rows
(the engine files dog gear in `base`), so they are described by the zone pair
and never as "worn" — that distinction is a pin.

### 12.5 Coverage

`GearLoadMapWidget.tests.js` 332/332 (322 before, plus a new group for the body
regions and the companion). Five mutants, all DETECTED, by
`.freebuff/mutate-glm-figures.cjs`: the region table collapsed to one region, the
companion key swapped for a name grep, `figuresNeed` forced to 0, the sub-header
pill restored, and the companion chip described as worn.

One pin was found WEAK by that prover and restated: the first "a name that
mentions a dog is not companion gear" fixture used a **worn** item, which never
reaches `m.rows` at all — so a name grep would have missed it for a reason that
had nothing to do with the rule, and the mutant reported 0 failures. The fixture
now carries a PACKED non-companion row with "Dogwood" in its name, which a grep
really does catch.

The visual proportions are asserted only as structure (a head, a torso, arms,
legs and feet; a viewBox that matches the box's aspect), because the suite has no
pixels: the box is `56 x height` and a 300px-tall person is 56px across at the
shoulders. The first attempt used a 40-wide viewBox and produced a head twice the
width of its shoulders.
