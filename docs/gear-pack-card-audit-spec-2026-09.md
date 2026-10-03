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
