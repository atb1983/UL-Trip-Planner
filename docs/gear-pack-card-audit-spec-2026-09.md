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

### 3.7 The distribution's new home — CORRECTED, it is already there

**Wrong in the first draft of this spec, and worth stating plainly:** §2 reading 3
concluded the card belonged in the modal's `summary` **segment**. It does not. The
Edit Pack modal already renders the Category Distribution as one of its companion
cards, through its own hooks:

- `GearPackWidget.mjs:1764` — `[data-gp-em-category]` -> `mountGearCategoryWidget(cEl)`
- `GearPackWidget.mjs:1761` — `[data-gp-em-weight]`, the weight sibling
- `_refreshEditModalCompanion(ov)` re-mounts both after every checklist change

So the card is **already in the Gear checklist -> pack summary modal.** What remains
is removing the *duplicate on the Active Trip canvas*, not relocating anything.

The canvas copy is the one declared at `ActiveTripView.mjs:1591`
(`#at-side-category-content`) and mounted at `:13719`. The removal:

| # | site | action |
|---|---|---|
| 3.7a | `ActiveTripView.mjs:1591` | drop the canvas host div (the weight sibling at `:1587` STAYS) |
| 3.7b | `ActiveTripView.mjs:13719` | drop the canvas mount |
| 3.7c | `ActiveTripView.html:7464` | drop the collapse rule with the card (`:7466`, the weight card, STAYS) |
| 3.7d | `GearPackWidget.mjs:2083-2088` | drop the `#at-side-category-content` repaint (the weight one above STAYS) |
| 3.7e | `GearWeightWidget.mjs:618-624` | same |
| 3.7f | `GearPackWidget.mjs:4640-4657` | drop the cross-panel highlight; its target only existed on the canvas |

**Do not add a pre-clear to `_refreshEditModalCompanion`.** Its own comment records
why: emptying the slot DESTROYS the live `.gc-card`, which disables the widget's
"same model -> return" and "same shape -> patch" paths and rebuilds the animated
node every refresh — the blink.

### 3.8 `GearAdviceWidget.mjs` — the card body

Mode-aware, per the mode's own semantics:

| mode | body | writes? |
|---|---|---|
| `manual` | swap list (`_strategyModeDelta` → `dropped` / `added` / `dwG`), per-swap **Swap** | yes, 2 named rows |
| `recommended` | "Show recommendations" — **must write nothing** | no |
| `ultralight` | "Add all to checklist" + names the rows it drops | yes, wholesale rebuild |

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
