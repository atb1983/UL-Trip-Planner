# Trip Dialed Recommendations — Duplicates & "Things to Sell" flagging

**Purpose:** the reference for how the app decides that two gear items are duplicates /
redundant and flags the "sell this" candidates. This is part of the **Trip Dialed
Recommendations** digest — a shared read-only summary of the Gear Closet (snapshot,
coverage, gaps, duplicates) that the **Gear Closet** and the **Gear Optimizer** both
open (one implementation, no duplicated engine).

**Canonical code:** `src/panels/GearClosetPanel.mjs`
(`_recoCompute`, `_recoDuplicates`, `_recoSubKey`, `_recoTypeSig`,
`_recoGroupFromIdxs`, `_openRecommendations`, `_recoModalHtml`).
Coverage/layer primitives reuse `src/services/GearKit.mjs`
(`requiredLayersForBand`, `matchForBandActivity`, `layerFor`, `TEMPS`).

---

## 1. Where the digest appears

| Surface | Entry point |
|---|---|
| Gear Closet (full) — hero | **📊 Recommendations** chip in `gc-hero-stats` |
| Gear Closet (full) — ⋯ overflow menu | **📊 Trip Dialer Recommendations** (`gc-ov-reco`) |
| Gear Optimizer — ⋯ overflow menu | **📊 Closet Recommendations** (`gop-reco-action` → `window.GearClosetPanel.openRecommendations(null, null)`) |

The digest has four sections:

1. **Closet at a glance** — item count, total/base/worn/consumable weights, the
   capacity-aware backpack (capacity + comfort load), and the load verdict
   (ultralight / fits / over the pack's comfort, else generic 4.5/9.0 kg bands).
2. **Layer coverage** — Clothing band × activity matrix (8 temperature bands × the 4
   canonical activities), each cell `✓ covered / ◐ partial / ✗ gap`, with a
   `✓ / ◐ / ✗` tally in the modal. The Gear Closet's hero chip surfaces the single
   coverage score `(covered + partial·0.5) / total` computed from the same cells.
3. **Top gaps** — one line per uncovered band naming the specific missing role
   (e.g. `add: Socks · Headwear`).
4. **Duplicates & things to sell** — the flagging described below; each group offers
   **✓ Select in closet**, which checks the sell candidates' row checkboxes and opens
   the bulk-actions bar (Gear Closet context only).

Coverage/gaps are **not** a parallel engine: they call the same GearKit
`requiredLayersForBand('Clothing', band, 'clear')` + `matchForBandActivity` +
`layerFor` primitives the Gear Optimizer matrix uses, so the digest and the optimizer
always agree.

---

## 2. The flagging rules (what counts as "duplicate / to sell")

`_recoDuplicates(items, GK)` produces groups; within each group the **lightest item is
kept** and the rest are the **sell candidates** (with the weight you'd shed).

### Group 1 — Exact-name duplicates

Two items are exact duplicates when they share:

- the **same category** (the canonical KEY — `_itemCatKey`, i.e.
  `GearTaxonomy.normalizeCategory`, so `Clothing`/`Ropa`/`Clothing 🧥` are one
  category; never the localized display label), **and**
- the **same normalized name** (`_normItemName`: case/whitespace/punctuation folded).

Example: `Rain Shell` + `Rain Shell` → keep one, sell the other.

This is the only group that fires for items we otherwise cannot "recognize" — a literal
repeat is a repeat regardless of detection.

### Group 2 — Same-role redundant (the "detection" path)

Two items are same-role redundant only when **all** of these hold:

1. **Same category** (normalized).
2. **Same recognizable subcategory** — `_recoSubKey(item)`: the item's subcategory
   token set, normalized (parent prefix + emoji stripped, lowercased, sorted, joined).
   Both items must have a non-empty subcategory.
3. **Same detectable type** — `_recoTypeSig(item)`: a type signature from the name,
   combining the garment kind (top / bottom) with the material-weather family.
   Both items must have a non-empty signature.
4. **Overlapping best-for temperature** AND **overlapping best-for activity**
   (either side `any` matches) — i.e. they genuinely cover the same conditions.

When all four hold, the pair is clustered (union-find over the item indices); each
cluster keeps the lightest item and flags the rest.

### The type signature (`_recoTypeSig`)

| Signal | Keywords in the name | Token |
|---|---|---|
| Garment kind — top | `jacket, shell, hoody, hoodie, top, shirt, pullover, parka, coat, puffy, windbreaker, windshirt, poncho, vest, jersey, baselayer, base layer, midlayer, mid layer` | `top` |
| Garment kind — bottom | `pants, trousers, tights, bottoms, shorts` | `bottom` |
| Weather family | `rain, hardshell, hard shell, waterproof` | `rain` |
| Weather family | `softshell, soft shell, soft` | `soft` |
| Weather family | `wind*` | `wind` |
| Insulation family | `down, puffy, insulated, parka` | `insulated` |
| Insulation family | `fleece` | `fleece` |
| Base layer family | `merino, wool, base layer` | `base` |

The signature is the sorted union of matching tokens (`Rain Shell` → `rain|top`,
`Softshell` → `soft|top`, `Trail Pants` → `bottom`). A name with **no** recognized
type word returns `''` — and `''` is never grouped.

---

## 3. Why the rules are strict (user-driven history)

The rules were tightened after two classes of false positives:

| Report | Before | After |
|---|---|---|
| Companion gear — a Dog Bowl, Dog Booties, Dog Fleece Jacket and Dog Pack all flagged "same role" | grouped by `GearKit.layerFor`, which collapses **every** Companion item to the single layer `dog` | must share the **same subcategory** (`_recoSubKey`) |
| Softshell vs Rain Shell flagged "same role, covers the same temps/activity" | grouped by subcategory alone (`gear-detection.mjs` maps both to Clothing `Shell`) | must share the **same detectable type** (`_recoTypeSig`) |
| Spanish UI: the whole report reported every gap (all 8 bands `0/8 capas`, `Refugio 0/3`, `Sueño 0/2`) while the closet held a tent, groundsheet, stakes, base layer, trousers, boots, socks, hat, gloves, shell and puffy | every matcher compared against `_itemCategory`, the **display** label, which is translated (`Ropa` / `Refugio` / `Sueño`) against GearKit's canonical keys | match on `_itemCatKey` (`GearTaxonomy.normalizeCategory`) — coverage cells, kit rows, gap filter and duplicate grouping all read the KEY |

Product rule (from the user): *"to sell would be having 2 rain shells covering the
same temperatures and activities."* Different subcategories or different types are
**different items**, never sell candidates.

### Conservative by design

- An item with **no subcategory** is never same-role grouped.
- A name with **no type word** is never same-role grouped.
- Exact-name duplicates are the only guarantee for unrecognizable items.
- **0g items are ignored.** A missing weight is not weightlessness: such an item
  can neither be the keeper (a 0g twin would make the real, weighed item look
  heavier) nor a sell candidate (there is no weight to shed).

Rationale: **a miss beats a false "sell this"** — flagging a genuinely different piece
of gear as redundant is worse than not flagging a true duplicate, because the user can
still see and review exact repeats.

---

## 4. Known limitations (deliberate)

- **Brand-only names** — two different rain shells with brand names that carry no type
  word (e.g. `Arc'teryx Beta LT` vs `Outdoor Research Foray`) are **not** flagged,
  even though both are rain shells. Extending detection to infer type from brand →
  subcategory/known-model tables is the natural follow-up.
- **Different names, same type** — unless the name carries the type word, a
  differently-named same-type pair is missed (conservative).
- **Exact-name group** requires the normalized names to match; `Rain Shell` + `Rain
  Shell V2` fall through to the same-role group (same subcategory + same type) rather
  than the exact-name group.

---

## 5. "Select in closet" (the action)

Each duplicate group renders **✓ Select in closet** (`data-gcr-select` = the sell
candidates' item indices). Clicking it:

1. Checks the matching `.gc-item-checkbox[data-idx]` boxes in the Gear Closet panel,
2. refreshes the bulk-actions bar (`updateCount` — the bind-scoped selection
   refresher), and
3. closes the modal and scrolls the closet into view, so the user can bulk-delete or
   export the flagged items.

In the **Gear Optimizer** context no checkbox grid exists, so the action simply closes
the modal (no-op select) — the digest stays read-only there.

---

## 6. Tests

`src/panels/panel-content.tests.js` covers the contract:

- **Trip Dialer Recommendations** group — coverage matrix shape (8×4), gap detection,
  snapshot weights + backpack verdict, duplicate clustering (exact + same-role),
  modal sections, `data-gcr-select` targets, ⋯ menu wiring, and the behavioral
  select-in-closet flow.
- **Duplicate detection requires same category + subcategory** group — the Companion
  false-positive regression, the Softshell vs Rain Shell regression, the two-Rain-Shell
  sell case, the same-subcategory same-type positive case, and the unrecognized-item
  exclusion.
- **Gear Optimizer ⋯ opens the shared modal** group — the optimizer's `gop-reco-action`
  routes to `window.GearClosetPanel.openRecommendations(null, null)`.
- **Full hero shows gear insights + Recommendations shortcut** group — the hero chips
  (`coverage %`, `gaps`, `dupes · shed`) and the hero shortcut opening the modal.
