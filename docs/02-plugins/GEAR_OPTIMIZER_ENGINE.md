# The Gear Optimizer engine, as it actually decides

A checkable map of the recommendation logic: what is asked, in what order, and
where each answer comes from. Every claim names the file and function that
produces it, so a claim can be checked rather than trusted.

The point: **"what gear do I need" is one function**, not a judgement spread over
a matrix. Verify that function plus the cell resolver and you have verified the
engine.

Current state only. Numbers in this document are measured — regenerate them with
`scripts/gear-axis-profile.mjs` and `npm run audit:gear-parity` rather than
editing by hand. **§17** covers the retired Gear Logic Manager, which is a
separate system and not part of this engine.

---

## 0. Where the truth lives

| Layer | File | Role |
|---|---|---|
| **Spec** | `fixtures/gear-optimizer-engine.json5` | The declared contract: 8 temperature bands, activity vocabulary + aliases, coverage model, layer classifier, mode + shape policy, 16 weather/hazard triggers, gap-fill catalog, weight estimates. Read-only data. |
| **Engine** | `src/services/GearKit.mjs` | The executable mirror of the spec's coverage model, matcher, catalog and weather normalization. Also the sanctioned `window.GearKit` bridge for classic consumers. |
| **Presentation** | `src/panels/GearOptimizerPanel.mjs` | Renders the engine's answers. Holds **no** requirement logic of its own. |

`GearKit.tests.js` compares the mirrored lists against the fixture, so spec and
engine cannot drift silently.

- **§14** — which axes each category actually has, answered by two hand-kept
  lists in the presentation layer that both disagree with the engine. The table
  is derived, not typed; three defects are open.
- **§15** — the trip-shape axis: `day` drops the whole kitchen and the headlamp
  on every activity while keeping the water kit; `multi` is a real shape
  distinguished from `overnight` by length alone.
- **§16** — the strategy mode: which of the engine's three plans the pack shows,
  and what Apply is allowed to write.

---

## 1. The pipeline, in order

```
closet items ──(1) map to layers ──▶ layer × band × activity CELL
                                        │
     (2) band  = bandForTemp(temp)       │
     (3) activity = one of 4             │
                                        ▼
     (4) REQUIRED LAYERS ─────────── requiredLayersForMode(cat, band, weather, mode, shape)
                                      temperature ladder → weather → trip shape → mode
                                        ▼
     (5) what fills the cell ──────── _resolveCell()
                                      direct hit → wildcard → REUSE → catalog suggestion
                                        ▼
     (6) mode priority ───────────── Recommended: 1 best hit per layer
                                      Ultralight: 1 LIGHTEST pick per layer, one temperature band of reach
                                      Manual:     raw closet only, no reuse, no suggestions
                                        ▼
     (7) every surface reads that ONE verdict (cells, row badge, readiness
         score, hero line, compact card, category rail, pack summary)
```

**(4) is a ladder applied in that order.** Weather sits *on top of* temperature;
trip shape on top of weather; mode is last. Each layer only ADDS roles (or, for
mode, excludes ones it replaces).

Step (6) is the only step the USER picks, and §16 is its contract. The mode
reaches the pack as the `mode` argument and nowhere else.

---

## 2. Step 1 — the closet becomes layers

Each closet item carries `category`, `subcategory`, `bestForTemp`,
`bestForActivity`, `weight`. Two recognitions, in this order:

1. **Category** — `_catKeyFor()`: a backpack-ish item routes to `Backpack`
   first; otherwise substring match on category/subcategory text → `Clothing`,
   `Companion`, `Sleep`, `Shelter`, `Cook & Hydration`, `Essentials`, `Other`.
2. **Subcategory → layer (a "role")** — `GearKit.layerFor()`, the canonical
   classifier. The panel's column headers come from the same vocabulary
   (`LAYER_COLS`), so a column and a layer key cannot disagree.

Item facts are normalized once: multi-values split on `;` or `|`, temperature
tokens canonicalized (`range_gt18` → `gt18`, `hot` → `gt18`, unknown → `any`),
activity ids canonicalized through their aliases. **An item with no recognized
layer is dropped, not guessed.**

### The NAME beats the filing

`layerFor` resolves a garment's role **name-first, mutually exclusively**,
before the subcategory rules:

```
isInsulatingByName(name) && !isWeatherproofByName(name)  →  'static'
```

Without the name probe `shell` is a broad outerwear bucket: a down jacket filed
under `Clothing > Shell` classifies as a shell and **satisfies a rain
requirement**, so the pack offers a down bag where the optimizer names a Fleece /
Grid Layer for the same layer — while the same garment filed as
`> Insulation` is `static`. One garment, two answers, decided by the user's
filing.

Both halves read the classifier's own alias lists (`LAYER_CLASSIFIER.Clothing`),
so no new vocabulary is declared. The water/wind guard is load-bearing: without
it the rule reclassifies **"Softshell Pants"** and **"Camp Booties"**.
`isInsulatingGarment` is exported so the Gear Pack asks the engine rather than
keeping a second word list.

`phone` is its own role, not a `nav` alias — the classifier keeps
`phone | mobile | smartphone | iphone | cellphone` separate, because folding them
into `nav` would make the closet's own phone answer for navigation and the pack
would keep asking for a phone the user already carries.

---

## 3. Step 2 — temperature becomes a band

`GearKit.bandForTemp()` is a fixed ladder, and the matrix rows *are* these 8
bands:

| idx | key | label | ≤ °C | Clothing needs (before weather) |
|---|---|---|---|---|
| 0 | `lt0` | <0°C | — | base 5 **+ gloves + shell + static** |
| 1 | `range0_2` | 0–2°C | 2 | base 5 **+ gloves + shell + static** |
| 2 | `range2_5` | 2–5°C | 5 | base 5 **+ gloves + shell** |
| 3 | `range5_8` | 5–8°C | 8 | base 5 **+ gloves + shell** |
| 4 | `range8_12` | 8–12°C | 12 | base 5 **+ gloves + shell** |
| 5 | `range12_15` | 12–15°C | 15 | base 5 |
| 6 | `range15_18` | 15–18°C | 18 | base 5 |
| 7 | `gt18` | >18°C | — | base 5 |

**base 5** = `active`, `bottom`, `shoes`, `socks`, `acc` — always, at every band,
for every weather. Headwear is not optional: a sun cap when warm, a beanie or
buff when cold, but always *something*.

Per category the ladder is declarative (`LAYER_SETS`, tiers keyed by band index
— `at: N` means "at index N **or colder**"):

| Category | Always | Colder tiers |
|---|---|---|
| **Clothing** | `active` `bottom` `shoes` `socks` `acc` | +`gloves` `shell` from 8–12 °C down · +`static` from 0–2 °C down |
| **Sleep** | `pad` `bag` | +`top` `bottom` from 2–5 °C down · +`acc` below 0 °C |
| **Shelter** | `stakes` + **one of** `tent`/`tarp`/`bivy` | +`ground` from 0–2 °C down |
| **Cook & Hydration** | `stove` `cookware` `filter` `bottle` | +`winter-fuel` from 0–2 °C down |
| **Essentials** | `nav` `phone` `first` `light` `sun` `repair` (+ `poles` on a hike) | — (a day trip trims `light`, §15.2) |
| **Companion** | `dog` `dog-sleep` | — (a day trip trims `dog-sleep`, §15.2) |

Shelter/Cook/Essentials/Other are **kit categories**: they render as a single
checklist card, not a temperature matrix, so a tier crossing in one of them
changes a checklist row rather than a matrix band.

The `shell` tier is the ONE that was in the wrong place. It sat on 0–2 °C, so a
walk or hike at 5–12 °C met a rain or wind advisory with **no outer layer to
answer it**: the advisory fires at every band (§8) and promotes an existing
answer, but a band that required no shell had no answer to promote. Gloves
already crossed at 8–12 °C, and the shell is the same kind of decision — the
band where a windproof/proofed layer stops being optional — so the two now cross
together. What the ladder says changed; the *weather* rules did not: `rain` and
`wind` still add `shell` as an advisory at any band, and the critical
thresholds still only promote the catalog answer.

An unknown or unparseable temperature falls back to **5–8°C**, never to "any" —
and a *blank* one does too: `Number('')`, `Number('   ')` and `Number(null)` are
all `0` and all pass an `isNaN` test, so every spelling of "we don't know" must
agree on one answer or an empty field answers with a deep-winter kit. A *real*
0 °C is still sub-zero.

---

## 4. Step 3 — activity

Four activities — `hiking`, `walk`, `running`, `cycling` — plus `any`. Aliases
are canonicalized (`backpacking`→`hiking`, `day-hike`→`walk`,
`fastpacking`→`running`), so a closet item tagged any of them still matches.

An item matches a cell when **temperature AND activity** both match
(`matchForBandActivity`); `any` on either axis is a wildcard, and an `any` cell
(activity-independent categories: Sleep, Companion, Backpack) matches
everything.

**Activity never changes which layers are required.** It only changes which of
your items satisfy them — deliberate, so "5/5 layers" means the same thing on
every row.

---

## 5. Step 4 — the requirement ladder

`requiredLayersForMode(catKey, bandKey, weather, mode, shape)` composes four
things, in this order:

**a) Temperature** — the `LAYER_SETS` base + tiers (§3).

**b) Weather** — the only weather that can *add* a required layer:

| Weather token | Adds | Where |
|---|---|---|
| `rain` or `snow` | `shell` | every band |
| `rain` or `snow` | *ensures* `gloves` + `acc` | 2–5 °C and colder — both already required there, so this guard adds nothing |
| `wind` | `shell` | every band |

Above 10% rain counts as rain at a low of ≤8 °C — the drizzle you cannot dry out,
and the case where a shell matters most. That rule needs the *numeric low*, which
only `strategyPlan` holds, so **`strategyPlan` hands the ladder the resolved
token and the catalog the raw value** (the catalog needs the numbers for
`weatherSeverity`). Handing the ladder the raw value would leave it to
re-normalize with no low in hand, making the rule unreachable in every production
path. Both halves are pinned, boundaries included.

**c) Trip shape** — an `overnight` trip adds a declared set of roles; `day`
trims (§15). Never applies to Ultralight; never applies to a day trip.

**d) Mode** — Ultralight may *exclude* roles it replaces (Cook: no stove, no
winter fuel → cold-soak container) or *demote* them (§5b). It never adds.

**e) Non-Clothing categories are weather-independent** — the base spec only.

### 5a. The shape axis

`STRATEGY_SHAPE_POLICY` in the fixture, drift-pinned beside
`strategyCategoryPolicy` and behaviour-pinned in `GearKit.tests.js`:

| Shape | Category | Adds | Why |
|---|---|---|---|
| `overnight` | Clothing | `static` | the insulation you are not wearing while you walk |
| `overnight` | Sleep | `top`, `bottom`, `acc` | something clean to sleep in, and the mask every night out needs |
| `overnight` | Shelter | `ground` | a night out is on the ground — under *every* shelter system |

The band already tracks the *night*, because it derives from the trip's low
rather than its high — which is why `static` is right as written: a 20 °C day
trip needs no static layer, and a 20 °C night out gets the Light Fleece.

**`ground` is unconditional and deliberately NOT group-conditional.** The Shelter
`anyOf` group (tent / tarp / bivy) picks a *weather system*; `ground` is not a
member and no member can exempt it. A tarp and a bivy have no floor, and a
trekking-pole single-wall tent's floor passes cold soil straight through — so the
conductive chill `ground` answers exists under a tent exactly as under a tarp. A
pin of the form "required only under a tarp/bivy" would pass for the wrong
reason and fail the day the catalog grows a floored system. `GearKit.tests.js`
pins the real contract: `ground` is required at every band for an overnight
Shelter, is absent from the group's members, and does not leak into a day trip or
into Ultralight.

**Which system the `anyOf` group resolves to** — from band *and* mode, via
`shelterSystemForBand(tempKey, mode)`:

| Band | Recommended | Ultralight |
|---|---|---|
| ≤ 15 °C | Tent | Tent |
| 15–18 °C | **Tent** | **Tarp** |
| > 18 °C | Bivy | Bivy |

Only the contested cells are written down; every other band is answered by the
catalog itself, so the table cannot silently disagree with it. `GearKit.tests.js`
pins **all 8 bands × both modes** against `suggestFor`. The band decides first —
a mode deciding alone lets a warm band filter *every* shelter body out of both
lists, leaving a groundsheet, stakes and no body to sleep in.

The resolved system is what `selectStrategyItems` keeps out of both the owned-row
list and the gap-fill rows, and what the optimizer's kit cards filter with
(through the same seam, not a restated ternary).

**The MATRIX applies it per band row** (`_resolveCell`'s one-system gate). Shelter
renders as a band matrix as soon as its rows carry band ratings, and there the
three columns are three members of one `anyOf` group rather than three roles — so
without the gate every band row drew a bivy beside a tarp beside a tent and
Recommended/Ultralight read as "pack all three" (user report 2026-12-10). Only the
row's own system may draw a chip, count in the column badge, or credit coverage;
a tarp the user owns does not cover the band that asks for a tent. Two exemptions,
both deliberate: the pinned **Any-temperature** row (a wildcard's rating is not a
band question) and **Manual** (that mode is the closet itself, so nothing may be
hidden from it). `GearOptimizerPanel.shelter-system.tests.js` pins all three.

The body is displayed **in its canonical category** — a bivy is a Shelter item,
and the pack, closet and optimizer all say so. `_displayCategory` remains for the
one case that needs it (a sleep-mask / earplug wild-card accessory,
`GearPackWidget.mjs`).

Two exclusions, both deliberate:

- **Never Ultralight.** The mode is weight-first and trades on purpose. An
  Ultralight bivy tripper who sleeps in their base layer answers the same
  question well, and the app offers that answer *explicitly* (Sleep → Clothing
  cross-category reuse). Requiring a sleep top would contradict a feature the
  product ships on purpose.
- **Never a day trip.** A day trip is a different question, not a smaller one.

`GearKit.tests.js` carries a standing gate: **every role an overnight requires at
every band must have a catalog answer.** The requirement set and the catalog
advice must never disagree about the same trip.

**On headlamps:** `light` is a base `Essentials` role at *every* band, not gated
on darkness, so there is no night trigger for it and none is needed. A `day` trip
trims it (§15.2).

### 5b. Every requirement carries its tier and its trigger

`requiredLayers*` returns `tiers` and `reasons` keyed by layer. `reasons[layer]`
is the trigger that produced it — `base`, `temp`, `weather` or `shape` — and
`tierForReason(reason)` is the ONLY place that becomes a user-facing tier:
**`base`/`temp`/`weather` → `recommended`; `shape` → `optional`.** A reason is
dropped for a layer the mode removed, so there is never a tier without a
requirement.

`GearKit.TIER = { RECOMMENDED: 'recommended', OPTIONAL: 'optional' }`. Both
surfaces read it (`_recTierValue` / `_tierRec` / `_tierOpt`) and neither holds a
literal — a surface-local copy of either word is how two surfaces would drift
apart.

- **recommended** — the base kit, the temperature ladder, and the weather. Badge
  reads *RECOMMENDED — essential*, ⚠ treatment.
- **optional** — offered, not required. Badge reads *OPTIONAL — suggested*, ✦
  treatment.

**`optional` has two live sources, and they are not the same thing.** The tier is a
property of a REQUIREMENT, so anything that puts a role on the `optional` list
rather than the `req` list lands here:

| source | seam | scope | meaning |
|---|---|---|---|
| the shape | the ladder's `optional` output | a role the *trip* adds just-in-case | "a night out brings this" |
| the mode, ADD | `STRATEGY_CATEGORY_POLICY.recommended.addOptionalLayers` + `addOptionalBands` | Recommended only, at the named bands | "real advice at these bands, not a hard requirement" |

The mode's one live route:

- **`addOptionalLayers: ['shell']` + `addOptionalBands: ['range15_18','gt18']`** —
  gives the wind-scoped `Packable Windbreaker` row a home in the ladder at the two
  hot bands; the bands keep it from leaking into cold advice where a shell is
  already required. Recommended-only *by construction*, so Ultralight's plan does
  not contain the layer at all — which keeps "ultralight is the floor" true.

**`demoteLayers` is still a supported mechanism, and no mode declares one.** It
used to carry `['phone']` on Ultralight, on the theory that a role lowered to
`optional` is "offered, not required". In practice **no surface paints an OFFER
inside a required column**, so an Ultralight plan showed no phone at all (user
report: "I don't see recommended a mobile phone"). A phone is navigation and
emergency contact on every trip, so `phone` is now REQUIRED in every mode.
`excludeLayers` was never the answer — it deletes the role outright — and a
per-mode catalogue `recommended` flag would put the mode vocabulary inside the
catalogue, which is what the shared `TIER` table exists to prevent. The demotion
CODE path in `requiredLayersForMode` is untouched; there is simply no declarer.
Pinned in `GearKit.tests.js` and `GearPackWidget.tests.js`: the phone is Essential
in every mode, and a role is never both `req` and `optional`.

The catalogue carries a **separate** flag, `recommended: true`, meaning "this is
THE pick for this band" (the Down Jacket is the only `static` row the catalogue
offers below 0 °C, and the only one Recommended offers at 0–2 °C — Ultralight
adds its lighter `UL Down Jacket` there, which is what makes the two modes name
different garments at those two bands) — not "this is required". A UL row is
lighter *and* less warm, so its band window stops where the ordinary row's
starts; the modes differ by warmth, not only by grams. `_recTier` has two
branches and both are pinned.

Consumers read the tier, never re-derive it: the Gear Pack stamps
`_badge = tier` on every row it adds; the Optimizer paints it on the cell's
requirement chip.

### 5c. One vocabulary, and one shape gate

**Layer names are the engine's, not each surface's.** `LAYER_LABELS` (+ per
category overrides in `CATEGORY_LAYER_LABELS`) is the vocabulary a surface
*renders*, through `layerLabel(key, catKey, fallback)`: `static` reads **Static**,
`bottom` reads *Sleep Bottom* inside Sleep and *Bottoms* elsewhere. Both surfaces
read that ONE function, so the matrix header and the checklist row caption cannot
drift.

A groundsheet and a footprint are **one role** (`ground`) — `layerFor` folds a
footprint into `ground` BY NAME, and the catalogue publishes ONE row for it
(`Groundsheet`). The `Tent Footprint` row was removed: two plain rows for one job
let a surface advise the same need twice (the same shape as the retired
`Pack Liner`), and the taxonomy had already declared them one job when it retired
the `Footprint` subcategory — saved values migrate to `Groundsheet`, so an owned
footprint still files and renders. The layer key is derived at render time and
never persisted.

**The Essentials phone sub is `Mobile`.** The sub for the engine's `phone` role
is named `Mobile` (user request: "add a mobile sub category") — one sub, one
matrix column, one ladder role. There is deliberately NO second Essentials sub
for the same role: the matrix keys a column by layer, so a `Phone` beside a
`Mobile` would draw the same `phone` requirement twice. The engine is
untouched — the layer key `phone`, `layerFor`'s `phone` tokens
(`phone`/`mobile`/`smartphone`/`iphone`/`cellphone`) and the `Mobile Phone`
catalog row all keep their names. The sub RENAME is a migration:
`SUBCATEGORY_ALIASES` maps `phone` → `Mobile`, so an item saved while the sub
was published as `Essentials 🧭>Phone` reads as `Mobile` on every display seam
and is rewritten in place by both one-pass migrations (below).

**`Nutrition` retired into `Food`.** Both named one job — the closet's Food
column, `layerFor`'s `food` role, the pack's Food Rations row — so the Cook &
Hydration row published two filing targets for one role and the edit dialog drew
both pills. The sub is gone from `GearTaxonomy.CATEGORIES`; the retirement is a
**migration, not a caption edit**, because the value is DATA written onto every
equipped item: `SUBCATEGORY_ALIASES` reads `Cook & Hydration 🍳>Nutrition` as
`Food` on every display seam, and both one-pass migrations (below) rewrite it.
`layerFor` keeps its `nutrition` token so a row the heal has not reached yet
still classifies as `food` instead of stranding the item on a sub no surface
renders.

**`Static` is the canonical sub; `camp` / `camp layer` are live aliases.** Both
spellings are accepted everywhere:

| Concern | Owner |
|---|---|
| The alias | `GearTaxonomy.SUBCATEGORY_ALIASES` — read by every display seam, the edit dialog, and BOTH migration halves |
| The canonical sub | the Clothing `subs` list (`Static`) — what every surface renders |
| One-pass store migration (local) | `src/stores/appDataStore.mjs` `healGearSubcategories`, inside `getGearList()`'s existing heal (dirty-detecting, so a clean load never rewrites storage) |
| One-pass store migration (server) | `scripts/migrate-gear-vocabulary.mjs` (`npm run migrate:gear-vocabulary`) — dry run by default, `--apply` writes; rewrites `gear_items` AND the `sheets` Master Gear CELLS (an item add/edit writes both) |
| A backpack's category | `GearTaxonomy.BACKPACK` — the one owner of key/label/icon/color/storage-id, deliberately outside `ORDER` (§12a). `isBackpackSubcategory` + `resolveCategory` relocate the legacy `Essentials 🧭>Pack` home; `GearPackCore._isCarryItem` asks the taxonomy so a canonically-stored pack IS a carry item |
| Either spelling still reads right | the display seams normalize through the alias map: the pack's `_subCaption`, `GearClosetPanel._subLabel`, the edit dialog's pill preselect |
| Either spelling still CLASSIFIES | `GearKit.layerFor`'s `static` tokens keep `camp` beside `static` (mirrored in the fixture), and the pack's `_layer()` keeps `sub.indexOf('camp')` |

A half-migrated store is a supported state: both spellings resolve to the same
sub, layer and caption, which is why neither migration blocks the other.

**The shape gate lives in `suggestFor`, not in its callers.**
`suggestFor(catKey, bandKey, actKey, mode, shape, weather, opts)` returns `[]`
for any category the shape leaves out (`categoryInShape`), so no surface can
recommend a shelter on a day trip by forgetting a local `if`. The ONE opt-out is
`opts.completeCatalog: true`, for a projection that is a catalog checklist rather
than trip advice — the optimizer with the simulator off, which lists every tab
its matrix still draws. It is an exemption from the CATEGORY gate only: the
shape's per-role trim still applies (`shapeTrimmedLayers`), which is what keeps a
parked DAY style from carrying the stove and the pot.

**The simulator is the only filter on a kit card (2026-12-02).** `suggestFor`
answers ONE band × ONE activity, and it reads band `'any'` as the literal
any-temperature axis — so a card with no scenario to project lost every
band-rated row, and the hiking default lost the activity-specific ones. With the
Active Trip Simulator OFF the optimizer's kit cards therefore call
`suggestForComplete(catKey, actKey, mode, shape, weather, opts)`: the union of
`suggestFor` over all eight bands and every activity the catalogue's own rows
name, deduped by name, with `selectStrategyItems`' one-pick-per-role cardinality
left to the live scenario only (user report: "if live simulator is disabled, we
need to show ALL the recommendations. the live simulator is just a filter" —
the Pack row answered `Daypack 20–25 L` with the drawer closed while its 5 °C
running scenario answered `Running Belt 1 L`). It is a union, not a second
policy: mode strategies, weather/severity, the sun gate and the TRIP SHAPE's
trims all still apply, so a day fastpack's complete answer still has no stove.
`src/panels/GearOptimizerPanel.sim-off-catalog.tests.js` pins the rendered rows
in both simulator states (plus the day-shape kitchen trim).

**…and the shape axis is a filter too, for the ROW gate only (2026-12-02).**
The union walked bands and activities but not shapes, so a catalogue row whose
`shapes` gate names the trip that needs it was missing from the complete answer
whenever the closed drawer's default (`day`) was not that trip — the Pack row
lost `Backpack 45–65 L` (`shapes: ['overnight']`) while the live hiking scenario
showed it (user report: "here it shows a PACK (hiking) that it is not shown when
the live simulator is disabled. we do need to show alllllll the recommendations
if the live simulator is off, for any category and subcategory").
`suggestForEveryShape(catKey, tempKey, actKey, mode, shape, weather, opts)` is
that walk on its own — one band × one activity, unioned over every declared
shape, keeping only rows whose LAYER the primary shape does not trim: the row
gate answers "which trip needs this row", which a surface with no trip has not
answered, while the role trim answers "what this trip can carry" and must not be
bought back — that is the day-fastpack stove. `suggestForComplete` is
`suggestForEveryShape` over all eight bands and every catalogue activity, and the
optimizer's MATRIX cells call `suggestForEveryShape` per cell when the simulator
is off, so a table lists its shape-gated rows too (`Light Fleece / Grid Layer`
on the warm Clothing bands, the overnight pack in the Pack row). **One weather role still gets ONE answer (2026-12-02).** The union is not a
permission to recommend two products for one requirement: the per-cell
one-pick-per-weather-role collapse runs in BOTH simulator states, because a
parked cell is still a table of answers. The complete answer listed `Down Quilt`
beside `Synthetic Quilt` for the same 5–15 °C night (user report: "down quilt and
syntethic quilt shouldn't be shown recommended at the same time … as this are
recommended items generated by the gear engine"). The role key is the severity
flags, the accessory filing sub, and the row's own `shapes` gate — the last one
is what keeps the shape walk intact: a DAY row and an OVERNIGHT row for one layer
answer two different trips (daypack beside the 45–65 L pack) and must not
collapse, while two ungated quilts answer the same one and must. Which row wins
is the mode's own projection — Recommended keeps the flagged row, Ultralight the
lightest (that is how `UL Sleeping Bag` stays the 0–5 °C answer and
`UL Sleeping Pad` the 0–2 °C one), and the loser is never lost: the chip's
dialog still lists every row for the layer. Ultralight keeps LISTING the rows
that survive rather than one pick per layer, so with no live trip the mode reads
as a focus on the catalogue. Owned gear keeps the one-pick behaviour in both
cases.

**Camp Booties are a foot layer (2026-12-02).** Declared `acc`, they filed by
NAME through the accessory split into Head, so a sock rendered as a headwear chip
beside the beanie (user report: "Camp Booties shows in the HEAD subcategories").
The `acc` role is headwear, neckwear and eyewear; the row is now `layer: 'socks'`
with `shapes: ['overnight']`, so it answers the Socks column on the trip that has
a camp to wear it in. `suggestFor` itself is unchanged (one band × one
activity × one shape), and `scripts/gear-axis-profile.tests.js` still pins that
`completeCatalog` reaches the category gate and nothing else there.
`GearKit.tests.js` and the sim-off panel test pin the overnight pack, the
overnight-only fleece, and the kitchen that stays out.

---

## 6. Step 5 — hazard triggers

The spec declares **16** triggers, and
`weatherTriggers.triggerDispositions` declares per threshold whether it feeds the
**ladder**, the **catalog**, or the **advisory** surface only. `GearKit.tests.js`
enforces that every threshold and every recommendation trigger is declared, then
verifies the declared effect against the engine — an `advisory` declaration is
verified *negatively*, by proving an extreme forecast changes neither the
required layers nor the catalog at any band.

| Threshold | `feeds` | Effect |
|---|---|---|
| `rain.advisoryMinPercent` (20%) | ladder | adds `shell` at any band |
| `wind.advisoryMinKmh` (15) | ladder | adds `shell` at any band, hot ones included |
| `rain.criticalMinPercent` (40%) | **catalog** | promotes the shell answer to the **Full Technical Shell**, and the `bottom` / `shoes` answers to their storm rows; required roles unchanged |
| `wind.criticalMinKmh` (30) | **catalog** | same promotion (`wind.advisory.shell`'s `pickNameBy`, and the storm bottom/footwear rows, which carry both tokens) |
| `thermal.hotTempC` (30 °C) | advisory | nothing — heat is already covered by the band |
| `thermal.advisoryLowFeelC` (10 °C) | advisory | lighter end of the cold advice; the ladder bands the RAW temperature |
| `thermal.criticalLowFeelC` (0 °C) | advisory | heavier end (Down over Fleece); no required role moves |
| `uv.sunscreenMinUvi` (6) | advisory | sunscreen advice; the sunscreen ROLE is unconditional |
| `insects.bugs.tempMinC` / `ticks.tempMinC` | advisory | seasonal repellent / tick advice |

`highlight.*` (5 rules) mark gear you already own; they change no requirement.

`weatherSeverity(raw)` answers *how bad*, where `normWeather` answers *what* —
separate questions on purpose, because the token (`rain`/`wind`/`snow`/`clear`)
is a shared vocabulary every catalogue `weather` array and both surfaces already
speak. In `suggestFor` it drives two flags: `severeOnly` (the Full Technical
Shell, offered once critical) and `replaceOnSevere` (the Rain Shell and the
Windbreaker, retired once critical). The deep-cold **Softshell carries neither**:
it is its own bands' must-have, and a storm must not trade a wrong pick for no
pick.

**Critical severity re-answers `bottom` and `shoes` too.** A storm used to change
one answer — the jacket — while a wet trip kept its mild-band trousers and its
trail shoes, because `rain` forces the shell through the *ladder* (advisory rain
already does) and nothing reached the other two roles. They now carry the same
pair of flags as the shell: `replaceOnSevere` on the ordinary rows of the foot
sports (`Insulated Pants`, `Softshell Pants`, `Trail Pants / Shorts`, the two
running pairs, `Insulated Boots` below zero, `Walking Shoes` / `Hiking Shoes` /
`Trail Running Shoes` from 0–2 °C up, `Light Running Shoes`, `Trail Sandals`),
and `severeOnly` storm rows to replace them — `Storm Pants` / `Storm Boots`, with
lighter `UL Storm Pants` / `UL Storm Boots` for Ultralight. Three properties of
that pair are decisions, not accidents:

- **Both weather tokens.** `replaceOnSevere` is keyed on the SEVERITY, not on the
token, so it retires the ordinary row on critical rain *and* critical wind. A
storm row scoped to `['rain']` would therefore empty `bottom` and `shoes` — both
REQUIRED at every band — in a dry gale. That is why the rows carry
`weather: ['rain', 'wind']`, exactly as `Full Technical Shell` does.
- **`temp: ['any']`.** `severeOnly` already scopes the row to one severity, and at
a 30 °C downpour the ordinary shorts are retired just as the 5 °C softshell is, so
a band list would be a second, invisible gate that empties the hot bands.
- **No `replaceOnSevere` on the cycling rows.** There is no cycling storm garment
to answer with, so retiring one would leave a required role with no pick at all —
the hole `activityCoverageHoles` in `scripts/audit-gear-parity.mjs` sweeps for. A
wet or windy ride keeps the shoes that fit the pedals; the cycling rain answer is
its shell row.

The storm rows also avoid the words the fixture's `keywords.rainy` / `keywords.windy`
sets match on (rain / waterproof / shell, wind / shell). Those sets drive
`missingAllOf` against the NAMES in a pack, so a row called *Rain Pants* would let
a pair of trousers satisfy the rain-gear rule and silently retire the
`rain.critical.shell` advice. The heavy row is deliberately un-gated by mode (a
`strategies` list is an equality filter on the mode string, so gating the only
answer a required role has would empty the column for a mode-less caller); the UL
row is `strategies: ['ultralight']`, and Ultralight's pick policy then prefers it
because it is the lighter of the two.

**A bare token carries no magnitude**, so the simulator's `rain` is always
`advisory` — severe gear is offered, never forced. The simulator's severity picks
— 🌧️ Downpour, 💨 Gale, ⛈️ Storm — hand `suggestFor` the same
`{rainPercent: 65}` / `{windKmh: 45}` a real forecast supplies, so the promotion
is reachable there too, while `requiredLayersForMode` keeps reading the token
`normWeather` resolves from that input (`_simWeatherInput` / `_simWeatherToken`).
**Severity changes what is RECOMMENDED, never what is REQUIRED.** The pack passes
`{rainPercent, windKmh}`; the two agree completely at equal information (the
cross-surface parity assertion compares the pack at the *advisory* number for
exactly this reason).

Also note `normWeather` accepts a **structured forecast** as well as the
simulator's token: `{condition, rainPercent, windKmh}` resolves to
`clear`/`rain`/`snow`/`wind` through the fixture thresholds, and a bare number is
read as a rain percentage.

### Why heat needs no rule

At 30 °C clear the optimizer requires the same five roles as at 15–18 °C, and
that is correct: the roles are not items. `sun` is an **unconditional**
`Essentials` base role at every band, the `active` role resolves to the Sun Hoody
(band-rated `range8_12`–`gt18`) and the `acc` role to a sun hat. A heat
"requirement" could only ever be a second copy of what the band already asks
for. The same reasoning covers feels-like: the ladder bands the raw temperature,
and the feel-like thresholds choose between Down and Fleece in the advice while
the band already asks for every cold role it will get.

If you ever *do* want a "very hot" or feel-like override in the ladder, that is a
spec change in `weatherTriggers` + `requiredLayersForBand` **and** a matching
`feeds:` flip in `triggerDispositions` — the pin test refuses the code change
until the declaration moves with it.

---

## 7. Step 6 — what fills a cell (the resolver)

`_resolveCell(catKey, layer, bandKey, activityKey)` answers one question for one
cell, and every surface reads that answer. Its precedence:

1. **Direct hit** — your own item matching band × activity. One best per layer:
   exact band+activity beats exact band beats wildcard, weight breaks ties
   (`_rankScore` + `_bestItem`).
2. **Wildcard** — an `any`-temperature item IS a hit at every band and counts as
   coverage everywhere. It is *drawn* only in the pinned "Any temperature" row,
   with one exception (a lighter wildcard sock is promoted into the band cell so
   the two never compete).
3. **Reuse** — see §9.
4. **Catalog suggestion** — the expert gap-fill, only when the closet has nothing
   for that layer. Filtered by mode (`strategies`), trip shape (`shapes` — an
   overnight-only entry stays out of a day projection), weather
   (`weather`/`preferWind`) and **owned-name** (never recommend back something
   you already own — matched case- and punctuation-insensitively).

Two deliberate separations:

- **Drawing ≠ covering.** A wildcard that is not redrawn still counts as
  coverage, so a cell can look empty while the row badge says "covered".
- **Risk ≠ blocking, but risk is Ultralight-only.** Ultralight's one-band or
  cross-activity pick still covers but is flagged ⚠️. Recommended is strict:
  an owned item answers only when it matches the trip's band and activity (the
  `carry` layer is the capacity exception), so there is no risky Recommended
  reuse. Any owned reuse (Recommended in-band, or Ultralight safe/risky)
  suppresses the catalogue placeholder — a filled slot does not also show a
  NOT-IN-CLOSET suggestion.

---

## 8. Ultralight priority

Ultralight answers a different question — *"what is the lightest defensible
kit?"* — so it deliberately breaks two Recommended rules:

| | Recommended | Ultralight |
|---|---|---|
| Band matching | required (exact band, or `any`; no off-band owned reuse) | **at most one band away** on a required layer (a one-band stretch is allowed, then flagged; a farther pick is excluded and the band answer wins) |
| Cross-activity borrow | never | **yes**, if temperature-compatible (and flagged) |
| Per layer | 1 best hit, else the reuse chip | **1 lightest pick**, weight is the ranking |
| Sleep layer filled by Clothing | no | **yes** (sleep in your hiking clothes) |
| Off-band pick | never (Suggested catalog gap-fill instead) | one-band pick shown with a ⚠ risk badge and a red cell wash; farther-off picks are never chosen |
| Overnight `static` | added | **exempt** (the warm answer stays the day one) |
| Cook | as required | no stove, no winter fuel → cold-soak container |

The temperature stretch is bounded: Ultralight may reuse an item rated for the
NEXT band colder or warmer (one step, still flagged as risky), but an item
rated several bands away (a 13–16 / 17–20 / 21 °C+ garment on a ≤−5 °C trip) is
refused as the wrong gear. The rule lives in `GearKit.withinBandReach` and is
read by both the optimizer cells and `GearKit.ownedSlotAnswer`, so the matrix
and the pack cannot disagree (user request 2026-12-16).

The risk flag is the honesty mechanism: Ultralight never hides that its pick is
off-condition, and **it always says *which* way it is off**.
`GearKit.matchAxes(item, tempKey, actKey)` returns the two verdicts separately
(`{ temp, act, covers }`), and `matchForBandActivity` is exactly
`matchAxes(...).covers`, so the filter and the explanation cannot disagree. A
pick from another *activity* within one temperature band (a Cycling Cap
standing in for a hiking layer) is a routine answer, announced as an activity
mismatch rather than a temperature one.

Every surface that states the reason reads the one decomposition and interpolates
a single per-axis phrase (`_riskAxes` → `_riskWhy`): the ultralight cell, the ⚠
badge, the chip's inline suffix, the Recommended reuse cell, its required-layer
badge, and the compact card's row title. The two warning MARKERS are distinct
(user request 2026-12-16): a risky item's per-chip badge keeps ⚠️ inline on the
chip, while the required-layer indicator for a risky reuse uses ♻ and anchors
bottom-right, so the two warnings never share a symbol or a corner. Adding a seventh is a new call into
`_riskWhy`, not a seventh hardcoded sentence. The Spanish states the reason as its
own clause (`porque su clasificación es…`) because the same `{why}` lands after a
subject that is "opción" in one tooltip and "equipo" in another.

Note what is *not* claimed: `'both'` is currently unreachable from any caller,
and that is checked rather than assumed — `cellCands` admits on the activity,
Ultralight `reuse` and cross-category `xReuse` admit on the temperature, and
`reuse`/`sugs` in Recommended admit on a match that already covers. Every item
handed to the decomposition has passed at least one axis. The branch stays
because a decomposition that cannot say "both" names whichever axis it checks
first.

**The risk is only taken where the trip asks a question.** Both the one-band
pick and the reuse chip are scoped to a layer the scenario REQUIRES (weather and
trip shape already folded into the requirement spec); an optional column shows
only what is rated for that band, so a 30 °C clear day leaves Gloves / Static /
Shell honestly empty instead of filling them with cold gear. The same scope
governs the catalog chip.

---

## 9. The off-closet answers — reuse and the purchase suggestion

"Reuse" means *you already own this; it is off-condition, not a purchase.* The
catalogue chip beside it is the other half: *you do not own it, here is what to
get.*

**One scope rule, both answers, both modes:** an off-closet answer is a **gap
filler for a layer the scenario requires** — or for a member of a required
any-of group — and nothing else. An optional column is inventory: a
band-appropriate item still shows, but neither an off-band stretch nor a
catalogue chip is painted into it. `_resolveCell` computes this once as
`scopeAdmits`, and every consumer reads it — the matrix cell, the compact card,
the coverage count, the column badges, the category rail and the pack projection.
There is **no preference and no toggle** for it.

A catalogue chip is not inventory — it is the offer to go and buy the role, so it
may not decorate a column the trip never asked about. The scope is the SCENARIO's,
so weather admits a layer too: cycling at 15–18 °C shows no shell chip in clear
weather and the very same `Cycling Windbreaker` the moment wind makes the shell
required (pinned by `10c-6`).

Recommended and Ultralight then ask different questions *within* that scope:

- **Recommended** — *"do I already own gear rated for this exact trip?"* Only
  an item matching the trip's band and activity (either may be `any`). An
  off-band owned item is not reused: the cell shows the band-appropriate
  catalogue suggestion instead. Never a cross-activity borrow — a cycling shell
  is not a hiking layer. The pack layer is excluded: a backpack is chosen by
  capacity, not by temperature (`carry` may reuse an owned off-band bag of the
  same activity).
- **Ultralight** — *"what is the lightest thing I own that works here?"* A
  temperature-compatible item from **another activity** (or `any`), plus the
  lightest pick on a required layer within **one band** of the trip band; Sleep
  layers may borrow Clothing (`active`/`static` → top, `bottom` → bottom, `acc` →
  accessories).

Because weather is part of the requirement spec, 30 °C **in the wind or rain**
still requires a shell and gets its in-band reuse chip or catalogue suggestion;
30 °C clear does not.

Any owned reuse — Recommended in-band, or Ultralight safe/risky — **suppresses**
the catalogue suggestion for that layer (user request 2026-12-16: an owned
reusable neck warmer means the Buff / Neck Gaiter placeholder must not also
appear). A risky Ultralight reuse still shows the ⚠ warning and red wash, but it
is the cell's answer and the placeholder is not drawn beside it. Both gates stay
read AFTER the scope: the scope asks *"does this trip ask for the layer?"*, the
suppression asks *"does my own gear already answer it?"*.

**The projection consumers read the same pick the cell draws.** `_cellHtml`
suppresses the suggestion beside an owned reuse and, in Recommended, does not
substitute off-band owned gear; `_tablePackItems` is the ONE projection the
category rail's badge + weight, the Pack Summary and the Ultralight ⇄
Recommended compare column all read, and it must not re-ask that question. **A
surface that disagrees with the cell is the bug, not the engine**; pinned and
mutation-proved by `src/panels/GearOptimizerPanel.recommended-reuse.tests.js`.

---

## 10. A worked trace — a 30 °C day

Inputs: Recommended, clear, day (a live Day Fastpack), Walk, 30 °C.

> With the simulator OFF the panel plans the trip it simulates — an OVERNIGHT
trip with the companion coming (`_resetSimScenario`, user request 2026-12-02:
"when the live simulator is off we simulate overnight and companion coming").
That is why `_tripStyle()` no longer folds the parked state to `day`: the
parked tables list the overnight roles (the 45–65 L pack, the headlamp, the
kitchen, Sleep/Shelter and the pet's bed) instead of hiding them.

```
band            bandForTemp(30)              → gt18
required        base 5, no weather override, shape=day, mode≠ultralight
                 → active, bottom, shoes, socks, acc        (5 layers)
cell: gloves    not required → no reuse, no suggestion → empty
cell: static    not required → no reuse, no suggestion → empty
cell: shell     not required → no reuse, no suggestion → empty
cell: acc       required → Sun Hat / Cap is a direct hit        ✓
row badge       5/5 layers (active, bottom, shoes, socks, acc)  ✓
```

The three empty cells are the requirement scope doing its job: an off-band Light
Glove (rated 5–15 °C), a Fleece (2–12 °C) and a Softshell (below 5 °C) are honest
reuse answers **to a question this trip never asked**, so neither they nor a
catalogue chip may appear. Pinned by `10c-3` (reuse) and `10c-6` (the chip, with
the wind A/B that proves the scope is alive) in `src/panels/panel-content.tests.js`.

---

## 11. How to verify or change a rule

| To check/change | Look at |
|---|---|
| Bands, tiers, anyOf groups, mode + shape policy | `LAYER_SETS` / `STRATEGY_CATEGORY_POLICY` / `STRATEGY_SHAPE_POLICY` in `GearKit.mjs`, mirrored by `coverageModel` in the fixture |
| A hazard trigger's threshold or wiring | `weatherTriggers` in the fixture; the disposition table in §6 |
| What fills a cell | `_resolveCell` + `_reuseInfo` in the panel |
| Anything a surface displays | surfaces read the resolver; if a display disagrees, the bug is in that surface |
| What the rail badge/weight, Pack Summary and compare column PROJECT (vs. what a cell draws) | `_tablePackItems` — it must keep the recommended pick `_cellHtml` draws (Recommended: in-band hit > catalogue chip; Ultralight: lightest closet/one-band pick > catalogue chip; any owned reuse suppresses the chip) |
| The pack's role vocabulary (`_layer`) | it mirrors `GearKit.layerFor`: keywords match the SUB half of the stored `Category>Sub`; `GearPackCore.tests.js` pins 31 canonical cases + 2 declared divergences |
| Spec ↔ engine drift | `GearKit.tests.js` |
| Tier + trigger per requirement | `GearKit.TIER` + `tierForReason` + `reasons`/`tiers`; pins in `GearKit.tests.js` and `GearPackCore.tests.js` |
| A layer NAME a surface shows | `LAYER_LABELS` / `layerLabel` — never a hand-rolled caption |
| Whether a category belongs to this trip's shape | `categoryInShape` + the first line of `suggestFor`; `opts.completeCatalog` is the only opt-out |
| Pack ⇄ optimizer drift under the SAME conditions | `GearPackCore.tests.js` (band × weather × shape × mode grid) and the mounted-panel group in `panel-content.tests.js` |
| The requirement scope, weather exception, ultralight's exemption, empty optional column | `10c-3` / `10c-4` in `panel-content.tests.js` |
| The scope reaching the CATALOGUE chip | `10c-6` — one cell (17 °C cycling), clear vs wind, one catalogue entry |
| **Any surface naming something the engine does not recommend — the CLASS, not an instance** | `npm run audit:gear-parity`. It mounts the real panel and the pack's own detector over 8 categories × 3 shapes × every band × clear/rain/wind + three severity picks × recommended/ultralight — 2880 scenarios. The layer half splits by category: MATRIX categories (Clothing, Companion, Sleep) against the requirement spec (`layerAdmitted`), KIT categories against the engine's strategy projection (`kitProjectionFor` → `selectStrategyItems`), and the pack's rows stay name-compared (`_layer.cls` is a presentation mapping). Self-test `scripts/audit-gear-parity.tests.js`. |
| **The two surfaces naming the SAME item for the same weather** | the SIBLING half of `audit:gear-parity`: every row the pack PACKS because the user OWNS it (`_recChecklistName`) must be named by the simulator's own summary for the same input. Compared per mode (the pack detector reads `td_gear_pack_strategy`): Recommended exact band × activity, Ultralight one-band/cross-activity plus Sleep cross-category reuse, and kit picks ranked by the engine's mode projection. It fails on the OWNED class only — a catalogue-pick difference is REPORTED (`pickDiffs`); unrecorded pick sections fail the gate. |
| Sleep clothing: ladder from 2–5 °C down, all three at every band overnight | `6` / `6b` in `panel-content.tests.js`; `STRATEGY_SHAPE_POLICY` |
| The category rail's counter + weight | `_railViewItems` / `_catRailHtml`; `2c` in `panel-content.tests.js` — pinned as RELATIONS against the test's own closet, never as a hardcoded total |
| Water/food rates, length floor, no-double-count, derived pack | `GearKit.consumableLoad`; `7c` / `7d`; §12 |

Every behavioural pin in `10c-3`/`10c-4` is **mutation-tested**. A new rule should
arrive the same way: a fixture the engine mirrors, a test that fails without it,
and a mutation that proves the test noticed.

---

## 12. Water, food and the pack

### 12a. `Backpack` is not a planned *category* — but the pack IS recommended

Two questions, deliberately kept apart:

1. *Should a day trip's gear change with the size of your pack?* **No.**
   `strategyPlan` plans seven categories and **Backpack is not one of them**, so a
   30 L and a 65 L pack produce byte-identical gear recommendations. Which gear
   you carry is a different question from how big the bag is, and silently
   swapping your kit because your pack is small would be a worse answer than no
   answer.
2. *Does a day trip need a bag at all?* **Yes** — a day trip still needs
   somewhere to put its water, shell and lunch.

So the carry layer is catalogued with a **size** gate carrying an answer per
shape. Two entries on the same `carry` layer in `SUGGEST`:

| Shape | Entry | Weight |
|---|---|---|
| `day` | `Daypack 20–25 L` | 450 g |
| `overnight` (and `multi`, which inherits it) | `Backpack 45–65 L` | 1100 g |

The pack's **one-row-per-layer dedupe** then admits exactly one of them, so this
needs no new gating code and cannot produce two pack rows. The capacity band in
the row's reason follows the trip length (20–40 L for a night, 40–70 L for a
week, 20–25 L for a day) and the wording is shape-aware, because a daypack row
labelled "Overnight" would be copy contradicting the row it describes.

Two seams this depends on:

- **`carry` needs its own `TYPICAL_LAYER_WEIGHTS` entry**, or a recommended pack
  renders at **0 g**. The recommendation row carries the catalogue's own grams;
  that table is the fallback only where it has no entry.
- **`_isCarryItem` must recognise a pack stored under the canonical Backpack
  category.** A backpack the app itself filed away stores `category: 'Backpack 🎒'`
  and is named for its model (`Kestrel 28`), so a name heuristic
  (`pack`/`backpack`) or a sub heuristic will not match it. It asks the
  **taxonomy** instead, so the capacity advisory sees the pack the user owns, the
  missing-scan stops claiming NOT-IN-CLOSET for it, and a `Dog Pack` or
  `Pack Liner` is not stolen.

The derived load is still **stated against a pack**, because a number with nothing
to check it against is not actionable. `_simRecommendedPack(loadG, estVolL)` picks
from the closet's backpacks that declare *both* bounds: the **smallest pack that
FITS** (least overkill is the recommendation), or when nothing fits the
**least-over** one, measured in grams on both axes (volume at the documented
100 g/L), so the warning names the mildest true thing rather than the worst bag in
the closet. It is **derived** — no key to read or write, and closet order cannot
change the answer. With no pack in the closet there is no line at all: the answer
would be about the closet, not the trip.

### 12b. Consumables are a REQUIREMENT, scaled by trip length

`GearKit.consumableLoad({ tempC | tempKey, shape, days })` is the one owner of the
water and food figures, mirrored by `consumableModel` in the fixture:

| Axis | Rule |
|---|---|
| Water | 2 L/day below 2 °C, 2.5 L at 2–5 °C, 3 L at 5–12 °C, 3.5 L at 12–18 °C, 4 L above 18 °C; unknown band falls back to 3 L |
| Food | 800 g/day, flat — heat does not raise calories |
| Length | the trip DRAFT's `durationDays`, floored at 1; an `overnight` shape floors it at **2** and `multi` at **3** |
| Volume | the raw litres, so the panel can show "3.5 L of water" rather than only grams |

### 12c. The no-double-count rule

The consumer (`_simConsumables`) applies three rules that make a double count
structurally impossible:

- **Water is always the requirement.** No closet item provides water mass.
- **Food is the GREATER of the requirement and the food you own.** Taking the max
  keeps the honest case: a 3 kg ration is 3 kg on your back whatever the
  arithmetic prefers.
- **A bottle is a vessel, not a consumable.** It is carried as gear at its own
  weight, and the water it would hold is the requirement above. Its layer
  (`Cook & Hydration > bottle`) stays in the packed bucket, and the catalogue's
  own `Collapsible Bottle` suggestion is displaced when you own one.

Pins: `7c` in `panel-content.tests.js` and the consumables group in
`GearKit.tests.js`. With no `GearKit` loaded the panel falls back to the same
rates and `console.warn`s **once** — a zero-consumable pack total would look like
a precise answer.

---

## 13. Open questions and deliberate non-behaviour

Decisions that are settled but still surprise a reader, and behaviour that is
deliberate rather than missing. This is a property of the engine **as it stands**;
nothing here is a roadmap item.

### Settled by decision (these look like gaps; they are answers)

1. **Heat adds no requirement** (§6).
2. **Critical rain/wind change the answer, not the roles** (§6).
3. **Feels-like never reaches the ladder**, on purpose (§6).
4. **UV and insect triggers never add layers** — by design, declared, pinned.
5. **A group member speaks only when the WHOLE group is unsatisfied**, and then
   one row names every alternative (`_altGroupState`). Shelter's tent/tarp/bivy is
   the only group in the model and it is a kit category, so the contract is pinned
   for the first non-kit category that grows one.
6. **Every trigger is declared and behaviour-verified** (§6).
7. **There is exactly one implementation of the requirement spec.**
   `_requiredLayers` delegates the WHOLE spec to
   `GK.requiredLayersForMode(catKey, tempKey, weather, mode, shape)`. With no
   engine at all the panel returns an EMPTY spec and warns once — ignorance rather
   than an unverifiable ladder, and every caller already renders an empty spec as
   "no requirement". A broken `GearKit` load is not a supported mode: the panel
   still loads (no module-scope throw, pinned via the harness's `__omitGearKit`
   opt-out) but the taxonomy it renders *is* GearKit, so the contract is enforced
   statically rather than by a render.
8. **A day trip has no kitchen and no headlamp** (§15).
9. **The pack's strategy mode is a state chip plus a `⋯` popover** (§16).

### Open, and stated as open

- **The shape axis has no per-night duration.** `multi` earns its own number
  through `minDaysByShape.multi`, and the app derives a night count
  (`GearPackCore._nightsTxt`) — but the CLOTHING list is the same for a 1-night
  and a 6-night trip. The agreed direction — 1 night unchanged, 2 nights rotate
  the `socks` and `active` layers, 3+ nights a rotation/wash plan for the same two
  (sleep clothing untouched) — is written up in
  `proposal/multiday-clothing-quantities.md`. The binding constraints: the
  catalogue has one pick per layer (and the warm `active` pick is a Sun Hoody, not
  something you rotate) and the checklist keys rows by item name, so a second unit
  is a storage change, not a copy change.
- **A per-layer pick the pack's detector would pack and the simulator names
  differently is REPORTED, never failed — and the OWNED class beside it is
  failed.** The detector picks one item per layer from `SUGGEST` for the trip it
  was handed, while the widget projects its rows through `selectStrategyItems`
  before painting, so a raw detector row and a simulated cell can legitimately name
  different catalogue items; the detector now ranks same-layer kit alternatives
  with `_pickFromGroup` (mode projection), which closed the Ultralight pick drift.
  What may NOT differ is an item the user OWNS. The owned half is a hard failure
  (`_recChecklistName`) in BOTH modes: the detector obeys the mode's own policy
  (Recommended exact band × activity; Ultralight one-band or cross-activity plus
  Sleep cross-category reuse), the same rule `GearKit.ownedSlotAnswer` gives the
  optimizer.
- **The pack's projections take the trip's SHAPE and the trip's ACTIVITY, and
  nothing wider.** `selectStrategyItems` accepts `shape` and skips a role the
  trip's shape removes (`shapeTrimmedLayers`), so a day trip's owned stove and
  cookware are not re-selected as recommendations the ladder and the catalogue both
  dropped; an ABSENT shape stays NO TRIP, not a day trip, so a caller with nothing
  to project is unchanged. The stand-in a missing row attaches to an owned item is
  gated by the same mode policy as the optimizer: Recommended requires both band
  and activity (`matchAxes.covers`), Ultralight admits one-band/cross-activity
  reach. Under strict Recommended the sweep compares 72 owned rows today (the rest
  are the documented token-vs-forecast magnitude exemptions), and the anti-no-op
  floor is 48.
- **`_shapeOk` still has a no-GearKit mirror** (the `shapes` field on a
  suggestion), deliberately: it mirrors a FIELD the catalogue already carries
  rather than re-deriving a policy table, so the two answers cannot diverge in the
  way a requirement mirror could.
- **Two categories hide a real requirement, one hides a real axis, and `all` is
  labelled two ways on one screen** (§14).
- **The rail/column badge counts what the mode can display**, so a wide fill
  inflates it; that is intended ("everything on the table under this mode") — with
  the requirement scope as the one limit on "wide": an optional column contributes
  neither a reuse nor a catalogue chip, so the badge totals the required-layer
  fills only. It is still a union across every band, never the raw closet.

---

## 14. The per-category axis profile

> **Status: shipped, with the matrix's own row emitter left in place.**
> `GearKit.categoryAxisProfile(catKey)` is the ONE declaration of "which axes
> does this category have" (§14.4) — the panel's activity gate reads it, the rail
> states it (§14.5), and `scripts/gear-axis-profile.mjs` renders the table below
> from it, so the panel and the table cannot describe different category shapes.
> Both defects are fixed: D1 (the activity axis) and D2 (§14.3's two-labels
> defect, numbered D3 in `gear-axis-profile.tests.js`). §14.5's row treatment and
> rail marker are also shipped; what §14.5 records as still open is the MATRIX's
> separate `<tr>` emitter. §14.6's first and second decisions are answered, the
> third is answered *not in scope*; the gate widening came with the D1 fix and is
> counted in §14.5.

### 14.1 Why: two hand-kept lists, and both are wrong

"Which axes does this category have?" is answered **twice**, by two different
lists, and neither matches the engine:

- `GearKit.isKit` → `Shelter`, `Cook & Hydration`, `Essentials`, `Other` are
  "kit", and the panel renders them as cards with no coverage cells.
- the panel's own `_categoryHasActivities` → `Companion` and `Sleep` have no
  activity axis, so their picker is removed.

They are neither the same list nor complementary, and each hides something real.
The fix is not a third list. It is **one profile, derived from the engine**.

### 14.2 The measured profile

`node scripts/gear-axis-profile.mjs --markdown` — derived from `LAYER_SETS`,
`SUGGEST` and the engine's own `requiredLayersForMode`, so it needs **no new
authored data** for any category:

| Category | `isKit` today | Base roles | Temp tiers | alt group | Plan changes with temp | Plan changes with weather | Suggestions change with activity |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Clothing | matrix | 5 | ≤ 4 °C → gloves + shell; ≤ 1 °C → static | — | **yes** | **yes** | **yes** |
| Sleep | matrix | 2 | ≤ 2 °C → top + bottom; ≤ 0 °C → acc | — | **yes** | no | no |
| Shelter | kit | 1 | ≤ 1 °C → ground | 1 | **yes** | no | no |
| Cook & Hydration | kit | 4 | ≤ 1 °C → winter-fuel | — | **yes** | no | no |
| Essentials | kit | 6 | — | — | no | no | **yes** |
| Companion | matrix | 2 | — | — | no | no | **yes** |
| Other | kit | 0 | — | — | no | no | no |

**The static/dynamic agreement is the contract.** `--check` derives every axis
twice — read off the declared tables, and measured by calling the engine — and
exits 1 if they disagree. That is what makes this table checkable rather than a
claim.

### 14.3 The defects, with evidence (D2 fixed)

**D1 — the activity picker removed is the one that mattered. FIXED.** Measured:
Companion has **3 of 6** catalogue rows pinned to specific activities and its
suggestions *do* vary (`actVaries: yes`); Sleep's do not. Essentials used not to
either, which is why its picker served a dead axis; trekking poles — a role the
HIKE asks for (see `requiredLayersForBand`) — made it live, and the category now
declares the axis. So the old gate removed a live axis and preserved
a dead one. Both halves are now the engine's answer: Companion renders the full
activity axis (per-activity columns and rows, exactly as Clothing does) and every
category whose catalogue is uniformly `act: ["any"]` — Sleep, Essentials,
Shelter, Cook & Hydration and Other — collapses to the single 'any'
pseudo-activity. Backpack is no longer in that list: its waterproof kit (pack
liner, pack cover, ultralight trash-bag liner) is activity-pinned to
hiking/walking, so the category now measures a live activity axis. `_categoryHasActivities` is DELETED, not corrected: its
replacement, `_catHasActivityAxis(catKey)`, reads
`GearKit.categoryAxisProfile(catKey).actVaries` and keeps no list.

**D2 — one state, two labels, same screen. FIXED.** `actLabel` was computed
twice from the same `_activeAct`: the simulator pill said "All Activities" for
`all` while the pack summary badge beside it said "Hiking". One of those is a lie
about the user's own filter, and it was the concrete-looking one — `all` means
every activity. One `_activeActLabel()` now owns the label and both consumers
read it, so `all` reads "All Activities" on both surfaces; a build with the
activities plugin off reads "Any Activity", the same pseudo-activity
`_activityAxis` answers with. Pinned in `scripts/gear-axis-profile.tests.js` (the
`D3 fixed:` assertions — that file numbers the two-label defect D3 while this doc
numbers it D2). `panel.gearOptimizer.hiking` is no longer read by any site.

**D3 — `day` is the no-information default, not a user assertion.**
`_simShape()` returns `day` whenever the simulator is **off**, and `_tripStyle()`
agrees. So `day` means both "the user picked Day Fastpack" and "we know nothing".
Any rule bound to `day` changes the default projection for everyone. Recorded
because the profile work invites exactly that mistake.

**Note on what is NOT a defect:** a category that *has* tiers can still render
them. A card renders one box per COLUMN, and both `Groundsheet` → `ground` and
`Winter Fuel` → `winter-fuel` exist — a 0 °C overnight produces the Shelter cards
*Tent, Ground, Stakes* and the Cook cards *Stove, Winter Fuel, Cookware, Filter,
Bottle, Food* (`panel-content.tests.js` 10e). Tier count and renderability are
unrelated questions. What actually makes a required role invisible is the CATALOGUE
having no row for it — §15.6.

### 14.4 What the profile replaces — SHIPPED

One declaration, owned by the engine, replacing `isKit`'s rendering role and
`_categoryHasActivities`:

```js
GearKit.categoryAxisProfile(catKey) // → { catKey, isKit, baseRoles, baseLayers,
                                      //     tempTiers, tierTriggers, tierAdds,
                                      //     anyOf, anyOfGroups, rows, actVariedRows,
                                      //     declaresActivityAxis,   // declared
                                      //     suggestionsVaryByActivity,
                                      //     planVariesByTemp, weatherVaries,
                                      //     actVaries }             // the gate
```

It is derived, never authored: the roles, tiers and alternative group are read
from `LAYER_SETS`, the declared activity axis from the catalog's own `act`
arrays, and the rest by calling `requiredLayersForMode` / `suggestFor`. A
category the ladder does not know answers `null` (the caller keeps its own
default) and the result is cached per category.

**The measured half is lazy.** A full measurement is a sweep (2 shapes × 7
activities × 8 bands × 4 weathers), which the CLI wants and a panel rebuild does
not; `planVariesByTemp`, `weatherVaries` and `suggestionsVaryByActivity` are
computed on first read, and `actVaries` — the one the panel reads — costs only
the catalogue sample. `actVaries` is the OR of the declared and measured halves
on purpose: in a `--check`-clean tree they agree, and when they do not the
declared half wins for the UI, because hiding an axis the catalogue really has
is the defect this section exists to fix.

`isKit` stays — it is the parity gate's projection contract (§13) and the kit
half's name-comparison depends on it. What retires is its use as a *rendering*
switch, and `_categoryHasActivities` is deleted outright. The gate is therefore
**not** derived from `isKit`, and `scripts/gear-axis-profile.tests.js` forbids
that spelling: a matrix category can have no activity axis (Sleep) and a kit
category can gain one the day its catalogue gains an activity-pinned row.

`scripts/gear-axis-profile.mjs` no longer derives any of this — it renders the
engine's profile and keeps the §15 shape machinery, which has no engine-owned
home yet.

### 14.5 What the panel does with it

- **Rows everywhere, honest content. SHIPPED for the kit categories.** They
  rendered a CARD per column while the matrix rendered rows, so the same category
  answered "what is this role" in two shapes. One builder (`_roleRowHtml`) emits
  the row now, and a row that carries no coverage cells states WHY it has none —
  which is the point, because a silent empty cell is what a flattened category
  looks like:
  - a TIER adds the role → the tier's own trigger is its line (`≤ 1 °C`), so
    Shelter's `ground` and Cook's `winter-fuel` keep their tier line instead of
    being flattened into "always carried";
  - it is a member of an `anyOf` group → `one of 3 systems`;
  - it is a BASE role → `always carried`;
  - the ladder never requires it here → the engine's own second tier word,
    `optional` (`TIER.OPTIONAL`), never a fourth label the panel invented.
  All four readings come from `categoryAxisProfile`'s static half, so the profile
  now carries `anyOfGroups` as well as the `anyOf` COUNT: "some member of this
  group" is a fact about a role, and a count cannot state it.
  `panel-content.tests.js` cross-checks every rendered row's reason against the
  profile, per kit category — a second classification kept in the panel would
  have to agree with the engine on every row, which is the same work as asking it.
  **Still open:** the MATRIX keeps its own `<tr>` emitter. Its rows carry the band
  cells a kit row has none of, so "one row component for all seven categories" is
  met in SHAPE (all seven are row-shaped, and a matrix row's cells are the cells a
  kit row says it does not have) but not in code — the two emitters are not one
  function, and unifying them means extracting the matrix's resolver-driven cell
  renderer (§13), not changing how anything renders.
- **The rail states the profile** — **SHIPPED as a `2 tiers` / `1 tier` /
  `any temp` marker** on every category tab, with the tier text (`≤ 4 °C →
  gloves + shell; ≤ 1 °C → static`) and the activity axis in its title, so the
  simplification is a declared property rather than a surprise found after
  clicking (§14.6's second decision was taken as *ship it*). The marker reads
  only the profile's STATIC half plus `actVaries`, the gate the panel already
  asks; it deliberately does not read `planVariesByTemp` / `weatherVaries`,
  whose first read runs the §14.4 sweep and would charge a rail that is rebuilt
  on every filter change for a full measurement it never displays.
- **The simulator stops lying**: one `actLabel` for one `_activeAct` —
  **shipped (§14.3 D2)**. The pill no longer *contradicts* the axis either: for a
  category with no axis it reads "All Activities" (or "Any Activity" with the
  plugin off), which is now true rather than a second answer. An explicit
  "this category has no activity axis" statement on the pill is still open — it
  is presentation, and the chips row is already hidden for those categories.
- **Companion gets its activity picker back** — **shipped (D1)**; Sleep keeps
  the flat treatment, and so does every category whose catalogue has no activity
  axis at all.
- **The gate widening is deliberate and counted.** Four of the five newly
  collapsed categories are kit checklists (Shelter, Cook & Hydration,
  Essentials, Other, plus Backpack) whose catalogues are uniformly
  `act: ["any"]`, so their picks cannot change — what changes is that their
  activity chips row is hidden and `_activeAct` is forced back to `all` while
  they are on screen, which is the treatment Sleep and Companion already had.
  `audit:gear-parity`'s kit half is the check that this stayed true: it compares
  every kit chip against the engine's own projection and reports 0 outside it.

### 14.6 Open decisions on the profile work

1. ~~**Where does the no-cook rule live?**~~ — **answered, and shipped (§15.3).**
   It lives on the *shape* axis as a plain trim, not bound by activity and not left
   on the mode axis. `filter` and `bottle` are kept — water is not what a
   fastpacker drops — and food is a consumable (§12b), not a layer.
2. ~~**Does the rail marker ship, or only the row treatment?**~~ — **answered:
   both ship, and both have (§14.5).** The marker is the difference between a
   stated property and a discovered one.
3. **Is the rain→tarp rule in scope here?** It is not a profile question:
   `shelterSystemForBand(tempKey, mode)` takes no weather, so no weather→shelter
   rule exists at all. The valuable form is *"a rainy night prefers the tarp over
   the tent"* (an **overnight** gap). A day-fastpack tarp is a rest-stop
   contingency, cannot live in Shelter (excluded for `day`; and it would collide
   with the `shelter-system` max-1 group), and its low-risk home is already there —
   a weather-scoped `SUGGEST` entry via `suggestMatchesWeather`. Recommend keeping
   it out of this change.

### 14.7 Consequence for the parity gate

`audit:gear-parity` is built on the current split: the ladder half is matrix-only,
the kit half is a name-compared `kitProjectionFor` re-run through
`selectStrategyItems`. That split is sufficient, because the kit half checks a
*pair* (`name`, `layer`): a role the panel cannot render is a role the panel never
names, so it would be reported as a leak rather than pass quietly.

The real gap is narrower: the kit half proves a chip is *inside* the projection,
never that the projection is *complete*. A required layer with no catalogue row and
no owned item would be a requirement no surface can fill. That is a completeness
question, not a containment one, and it belongs to a gate that asks it.

---

## 15. The trip-shape axis

The day shape trims the whole kitchen — stove, winter fuel and cookware — on every
activity, so a day fastpack carries no kitchen at all while keeping its water kit
(§15.3). Every table below is measured by `node scripts/gear-axis-profile.mjs
--shapes` and pinned verbatim by `scripts/gear-axis-profile.tests.js`, so a change
to the engine that moved these answers fails the spec rather than leaving it lying.

### 15.1 Three shapes, one of which is length

`normTripShape` returns one of `day`, `overnight` or `multi`. Every unknown or
absent value folds to `day`, so **"not overnight" already *is* the day fastpack**,
and the drawer's own copy says so (`styleDescDay`: *"No sleep/shelter or kitchen —
water kit included"*).

What `day` excludes is whole **categories** — Sleep and Shelter — via
`STRATEGY_SHAPE_POLICY.day`, and it also drops **roles inside a category it keeps**:
the whole kitchen and the headlamp (§15.3).

`multi` is separated from `overnight` by exactly one thing, **length**, because
that is the only thing genuinely different about it:

| | gear | length floor |
|---|---|---|
| `day` | the fastpack (no Sleep, no Shelter, no kitchen, no headlamp) | 1 day |
| `overnight` | + `static`, sleep `top`/`bottom`/`acc`, `ground` | 2 days |
| `multi` | **inherits** `overnight`'s rows, declared as `multi: { $inherits: 'overnight' }` | 3 days |

The inheritance is the point. Copying the rows would make `multi` a second answer
to a question `overnight` already answers, free to drift from it. With
`$inherits`, every **gear** question — the ladder, the category gate, the
catalogue shape filter — resolves through `baseTripShape()` and cannot tell the two
apart, while `consumableLoad` reads the *exact* shape and is the single place
`multi` earns its own number. That resolution is also what keeps the catalogue
honest: two entries declare `shapes: ['overnight']` (the carry layer and the static
layer), and a `multi` that stopped at `normTripShape` would silently lose both.

### 15.2 The measured shape table

`node scripts/gear-axis-profile.mjs --shapes`, 15 °C dry, Recommended:

| Category | day: in shape? | overnight: in shape? | day: required (Recommended) | overnight: required (Recommended) |
| --- | --- | --- | --- | --- |
| Clothing | yes | yes | active, bottom, shoes, socks, acc | active, bottom, shoes, socks, acc, static |
| Companion | yes | yes | dog | dog, dog-sleep |
| Sleep | **no** | yes | — | pad, bag, top, bottom, acc |
| Shelter | **no** | yes | — | stakes, ground |
| Cook & Hydration | yes | yes | filter, bottle | stove, cookware, filter, bottle |
| Essentials | yes | yes | nav, phone, first, sun, repair | nav, phone, first, light, sun, repair |
| Other | yes | yes | Other | Other |

**The day kitchen is a trim, not a mode rule.** A day trip does not require a
stove: the no-cook rule belongs on the axis of "what kind of trip is this", not
"how light do I want to go", where Ultralight's `stove` + `winter-fuel` exclusion
puts it. `filter` and `bottle` are untouched — water is not what a fastpacker drops
— and `food` is a consumable (§12b) rather than a layer.

**`light` (Headlamp) is the day shape's fourth trim**, because a day trip comes
home before dark and has no night to light. It is a TRIM
(`day: { Essentials: { excludeLayers: ['light'] } }`) rather than an
`overnight: { addLayers: ['light'] }` on purpose: **an `addLayers` entry is skipped
in Ultralight**, so the add spelling would remove the headlamp from an Ultralight
night out, which is not what a 60 g safety item is worth. The trim runs on every
mode, so the only trip that loses it is the one with no night in it (asserted per
mode in `GearKit.tests.js`). Three consequences:

- **The catalogue row carries the same gate** (`shapes: ['overnight']`) — a
  ladder-only change still leaves the DAY projection's suggestions naming one.
  Ladder and catalogue, one shape policy.
- **The kit card follows the plan, not the closet.** Cards sit inside the same
  requirement scope the matrix cells use (`req` + required any-of groups, with
  `suggestFor` supplying the gap-fill half), so an owned headlamp does not keep a
  day card the engine stopped asking for — and only WITH the simulator on, because
  with it off there is no trip to project and that view is a whole-catalogue
  checklist by name.
- **The day trip now SAYS it.** `Essentials: Headlamp` is one of the pills the
  readiness card's "not planned for a Day Fastpack" line draws (§15.7), so the
  removal is stated on the surface that reads the plan rather than discovered by
  absence.

**What Ultralight still adds over Recommended**, on the kitchen axis:

```
day       recommended  cookware, filter, bottle
day       ultralight          cookware, filter, bottle
overnight recommended  stove, cookware, filter, bottle
overnight ultralight          cookware, filter, bottle
```

The shape already decided the day row, so the mode has nothing left to remove
there; the overnight rows differ only because Ultralight drops the kitchen
entirely for a cold-soak container.

### 15.3 The trade, and why the trim is the shape's alone

**A TRIM cannot demote — it can only delete.** The shape table's vocabulary is
`exclude` (the category) and `excludeLayers` (roles inside a kept category), and
both are removals. So on the SHAPE axis a trim cannot say "don't recommend a
kitchen, but offer one if you want it".

The engine *does* have a way to lower a role's tier without removing it — the MODE
axis's `demoteLayers` / `addOptionalLayers` (§5b). **Neither is available to a
shape**, and that is the reason the kitchen decision is a deletion rather than a
demotion: a demotion is a statement about *how you want to travel*, while "a day
trip has no kitchen" is a statement about *what kind of trip this is*, and a
just-in-case stove on a day hike is a contradiction rather than a lighter pack.

A trim that reaches every activity flips `day` to **unreachable**, and that is
correct rather than a loss: the capability survives on `overnight`, which declares
no trim and is exactly the trip that carries a kitchen. The trip that cannot be
expressed any more — a day trip with a hot lunch — is an overnight with a short
first night, which the app already models.

The trim, as declared:

```
STRATEGY_SHAPE_POLICY.day['Cook & Hydration'] = {
  excludeLayers: ['stove', 'winter-fuel', 'cookware']
}
```

`cookware` is in the list because a pot is only carried to cook with. Water is
not: `filter` and `bottle` are base roles at every shape, and `food` is a
consumable. **"No cook" must not read as "no water"** — those are exactly the roles
a fastpacker keeps.

**The trim takes no activity, and that is the decision rather than an omission.**
An activity exception would put a statement about the app's *taxonomy* where a
statement about the *trip* belongs — and `any` ("All Activities") would deliberately
not be in the list, so narrowing a day trip's activity made the plan **heavier**
than leaving it unnarrowed. The activity is not an input to this question: a day
trip leaves out the same three roles whatever the user is doing today (§15.7).

`shapeTrimmedLayers` reads no activity key, and `gear-axis-profile`'s
activity-axis detector therefore pins that Cook & Hydration declares **no**
activity axis at all — a detector for a table key nothing declares matches
nothing, and a check that silently stops detecting is indistinguishable from a
clean result.

Reachability per activity — the number that tells a trim from a deletion, and
uniform across every activity, which is what "the shape decides" looks like:

day:
  kitchen by activity (stove / winter fuel):
    any      —      —            —         filter  bottle
    hiking   —      —            —         filter  bottle
    walk     —      —            —         filter  bottle
    running  —      —            —         filter  bottle
    cycling  —      —            —         filter  bottle
    camping  —      —            —         filter  bottle
    climbing —      —            —         filter  bottle
  stove reachable on this shape: NO
  cookware reachable: NO
  catalog/requirement disagreements: 0
overnight:
  Ultralight drops [Clothing] → active,bottom,shoes,socks,acc
  Ultralight drops [Sleep] → pad,bag
  Ultralight drops [Cook & Hydration] → cookware,filter,bottle
  kitchen by activity (stove / winter fuel):
    any      stove  winter fuel  cookware  filter  bottle
    hiking   stove  winter fuel  cookware  filter  bottle
    walk     stove  winter fuel  cookware  filter  bottle
    running  stove  winter fuel  cookware  filter  bottle
    cycling  stove  winter fuel  cookware  filter  bottle
    camping  stove  winter fuel  cookware  filter  bottle
    climbing stove  winter fuel  cookware  filter  bottle
  stove reachable on this shape: yes
  cookware reachable: yes
  catalog/requirement disagreements: 0

**One shape add Ultralight keeps: the ground.** A shape ADD is the night's comfort
gear — a static layer, something to sleep in — and Ultralight declines them,
because it sleeps in what it wore. The `ground` role is not comfort gear: it
answers cold soil, which is true under every shelter and *especially* under the
tarp this mode resolves to at 15–18 °C, which is why the fixture makes it
unconditional rather than a member of the shelter anyOf group. Skipping it for the
whole mode left an Ultralight tarp trip requiring the tarp and the stakes and no
floor at all (measured, before the fix: Recommended required `stakes,ground`
overnight from 2–5 °C up, Ultralight required `stakes`). That is why the drop list
above has no Shelter row: the mode no longer differs from Recommended there.

The exception is declared as DATA, not as a branch on the mode's name:
`strategyCategoryPolicy.ultralight.Shelter.keepShapeLayers = ['ground']`. A mode
states its own exceptions where the mode is declared, so a future mode can name
its own without teaching the ladder a new `if`. The catalog and the ladder still
agree about it (`0 disagreements`, measured above).

The shape-level roll-up ("can a day trip have a stove at all?") answers **NO** for
`day` and **yes** for `overnight` — the honest reading of a per-shape decision, and
the reason the table is still rendered per activity: a uniform column is a claim
the sweep can make about *every* activity.

**Two lookups, one trim.** `requiredLayersForMode` (the ladder) and `suggestFor`
(the catalogue) are separate reads, and a trim applied to only one of them is how a
surface ends up naming a role the plan does not have. Both read
`shapeTrimmedLayers`, and `shapeProfile` measures the agreement over every
(activity × band × weather × mode) on both shapes: **0 disagreements**. That is
the check a half-applied trim would break, and `audit:gear-parity` cannot — its kit
half compares the panel against `kitProjectionFor`, which is the catalogue lookup.

**`completeCatalog` is the category gate and nothing else.** It exists so a surface
with no trip to project can keep every *category* listed. It must NOT reach the
role trim either: a checklist labelled "Day Fastpack" carrying a stove and a pot
the ladder already dropped would be one trip with two answers. The simulator-off
view is still a day fastpack in every other respect — `_tripStyle()` says so and the
weight rollup plans one.

**The role trim has to reach OWNED gear, or the card comes back anyway.** The
catalogue lookup refuses to *suggest* a role the shape drops, but a suggestion is
only a purchase: the moment the user owns a stove it reappears, because the kit
cards build their owned rows straight off the closet pool with no shape question
asked. The headlamp is the proof — `light` is not a catalogue suggestion at all, so
no amount of catalogue trimming could remove that card. `_kitLayerPicks` asks
`shapeTrimmedLayers` about the owned rows too, which also keeps the card's item
count and weight total honest about the trip being planned.

**How the trim is written matters, and the obvious spelling is a no-op.**
`excludeLayers` is a `STRATEGY_CATEGORY_POLICY` (MODE-table) key, so writing it on
the SHAPE table does nothing at all unless `requiredLayersForMode` reads the shape
table — a real code change, not just a table entry. Pinned.

**A shape that was not supplied is not a day trip, it is no trip.** The trim
requires an explicit shape, unlike `categoryInShape`, whose absent→`day` fold is a
separate contract with its own tests. The whole-catalogue checklist (simulator
OFF) keeps every CATEGORY listed, so it passes `completeCatalog`; that opt-out does
not extend to the per-role trim.

### 15.4 The defaulting note

`day` is both "the user picked Day Fastpack" and "we know nothing": `_simShape()`
returns `day` whenever the simulator is **off**, and `_tripStyle()` agrees. A
`day`-bound trim therefore also changes the default projection for every user who
never opens the simulator.

That is a **stated decision**, not a side effect: a no-trip planning default of
"day hike, no kitchen" beats "day hike with a stove", and it is what the
`_tripStyle()` comment commits to. Keep it honest by asserting what the
simulator-off default resolves to, so a future edit to `_simShape()` cannot quietly
move it.

### 15.5 Why the shape axis is shaped this way

1. **The no-cook rule lives on the SHAPE axis, as a plain trim.** The stove stays
   reachable for a trip that cooks — because that trip is an **overnight** one, so
   the capability survives on the shape that needs it rather than on an activity
   exception. An activity exception is wrong twice over: it puts a statement about
   the *taxonomy* where a statement about the *trip* belongs, and it makes
   narrowing a day trip's activity **heavier** than leaving it unnarrowed.
2. **The day copy states the kitchen trim and the water retention**, in both
   locales. "No cook" reads as "no water" to a reader who has not read §15.3, and
   `filter`/`bottle` are exactly the roles a fastpacker keeps.
3. **Rain→tarp is out of scope.** It is a *weather* rule and `shelterSystemForBand`
   takes no weather, so no weather→shelter rule exists at all. The valuable form is
   the overnight one (a rainy NIGHT prefers a tarp), and it needs its own declared
   trigger.
4. **Where each half of the shape contract is asserted.** The day trim needs no
   parity-gate extension: the kit half is keyed on `kitProjectionFor` — the
   catalogue lookup — so the trim is inside what it already compares. The
   ladder-vs-catalogue agreement is `shapeProfile(...).trimDisagreements`, pinned in
   that script's self-test. `multi` is in the parity sweep (`SHAPES` is
   `['day', 'overnight', 'multi']`) with its draft reporting
   `isOvernight: true, durationDays: 3` — a shape the sweep omitted would pass that
   gate trivially, because producing no gear difference is indistinguishable from
   being correct.
5. **`multi` inherits its gear rather than declaring its own.** `$inherits` makes
   the "same kit, longer trip" claim structural, so a future layer added to
   `overnight` reaches `multi` for free — and a test asserts they are identical for
   every category × band × mode, so the inheritance cannot be broken silently in
   either direction.

### 15.6 The one residual gap

A required role is only invisible if the **catalogue** has no row for it and the
user owns nothing for it. `kitProjectionFor` proves a chip is *inside* the
projection, never that the projection is *complete*, so nothing today reports a
role that no surface can fill. That is a completeness question for a gate that asks
it, not a reason to extend the containment half (§14.7).

### 15.7 A shape's removals are STATABLE

`exclude` / `excludeLayers` answer two different questions, and a surface that only
reads the answer cannot tell them apart from "nothing happened":

| question | seam | where the answer shows |
|---|---|---|
| does this trip have the category at all? | `categoryInShape(cat, shape)` | the optimizer's category rail drops the tab (Sleep, Shelter for `day`) |
| which roles leave a category the trip KEEPS? | `shapeTrimmedLayers(shape, cat, activity)` | nothing — the tab stays (Cook & Hydration for `day`) |

The second row is why the Gear Optimizer's readiness card states the whole verdict
in words, in the same block that already explains what a **scenario ADDS**
(`_scenarioExtraTriggers`): `_scenarioShapeExclusions` reads both seams, renders
one muted pill per removed thing (category, or `Category: role, role`), and quotes
the STYLE's own description (`styleDescDay` …) as the why — the same sentence the
style picker shows, from `_styleMeta`, so the control that shows the trip and the
card that explains it cannot describe it two ways. The line is a statement, not a
control: nothing here opens a dialog, because there is nothing to do about a
category the style does not carry.

Its three states are contract, not styling: `null` (no line) when nothing is
removed (Overnight, Multi-Day), `null` with the simulator **off** (that view is a
whole-catalogue checklist — there is no trip whose removals could be stated), and
the line itself for a `day` trip. `Companion` is deliberately NOT on the line: it
is in shape at every shape (the pack's pet gate, `_hasCompanionPet`, is a
different question about the same category).

The line is a function of the SHAPE alone — the activity is not an input to the
question (§15.3). Pinned by the panel suite group *"the readiness card says what
the trip STYLE leaves out, and why"*, including a mutant that replaces
`GK.categoryInShape` and requires the line to follow it.

### 15.4 Trekking poles — the one Essentials role an ACTIVITY asks for

Essentials used to be band- and shape-independent: the same seven roles at every
temperature, on every activity. Trekking poles are the exception (user request
2026-12-10: *"mobile should be recommended, and poles too (if hiking and if we
use recommended mode, in ultralight we can put them as optional)"*), and they are
stated the same way every other role is — as data, in one place:

- **The trigger is the ACTIVITY, not the band.** `requiredLayersForBand` pushes
  `poles` when `actForCatalog(activity) === 'hiking'`, with `reason: 'base'` (it is
  a requirement of that trip, not an offer). A stated activity of `walk`, `run`,
  `cycle` or no activity at all gets none, so the Essentials kit pin and every
  non-hiking plan are unchanged.
- **Ultralight demotes it, it does not delete it.**
  `STRATEGY_CATEGORY_POLICY.ultralight.Essentials.demoteLayers: ['poles']` moves
  the role from `req` into `optional`, so the plan still names a pair without
  counting it as coverage — the same mechanism "a phone must never be demoted
  into invisibility" left in place for a role that genuinely is droppable.
- **The catalogue answers it twice**, `Trekking Poles` (recommended, 480 g) and
  `UL Carbon Trekking Poles` (Ultralight, 360 g), both `act: ['hiking']`. That is
  what makes Essentials' axis profile report `actVaries: yes` (§14.2): the
  category's suggestions now change with the activity.

The phone was already a base role in every mode (that is why it is not demoted),
and `Sleep`'s `bottom` is already part of the overnight add — both were re-checked
with this change and left alone.

---

## 16. The strategy mode: which plan the pack shows, and what Apply writes

> **§16.7 (auto-apply) is NOT BUILT** — no key, reader or writer exists anywhere in
> `src/`, `js/` or `fixtures/`. Everything else in this section is how the pack
> behaves today.

`td_gear_pack_strategy` (`manual` / `recommended` / `ultralight`) is the pack's
MODE, and it is engine **input**: the `mode` argument to
`GearKit.strategyPlan(mode, opts)`, selecting which of the engine's three plans the
checklist projects. It is not a display filter.

An ABSENT key resolves to `recommended` (user request 2026-11: "show
recommendations by default"), so a first visit lands on the trip's suggested
list. The no-forecast card still falls back to `manual`: the suggested list is
derived from the forecast, so there is nothing to recommend without one. Every
STORED value is read as itself (`balanced` still means `recommended`).

### 16.1 One read, one plan, many consumers

`GearPackCore._gearMode()` reads the key (`'balanced'` is the legacy spelling of
`recommended`) and its only consumer is `_tripPlan(wxCtx, draft, modeOverride)`,
memoized on `[tempLow, tempHigh, rain, wind, act, shape, mode]`. Every pack-side
statement of the engine's answer reads that ONE plan, so a row badge can never come
from a different plan than the row it sits on:

| pack statement | seam | reads |
|---|---|---|
| a row's tier (REQUIRED / RECOMMENDED) | `_recTier` | `_tripPlan(...)` for the active mode |
| what the trip is missing | `_detectMissingMandatory` | the same plan — **and is not called at all in `manual`** |
| what Ultralight changes vs Recommended | `_strategyModeDelta` | two plans, one call, different `mode` |
| the collapsed card's "n recommended" | `gpMiniPreviewHtml` | the caller passes `0` in `manual` rather than letting a manual list borrow the word |

What each mode answers was fixed by §5 (the ladder), §7 (the resolver) and §8
(ultralight priority): `recommended` is the ladder's full requirement with one best
hit per layer; `ultralight` is one LIGHTEST pick per layer, within one band;
`manual` is the raw closet with no reuse and no catalogue suggestions.

### 16.2 What the mode changes on the checklist

Three consequences, all in the pack's render, none in GearKit:

| what moves | seam |
|---|---|
| the list UNIVERSE | `recommended` / `ultralight` narrow the list to the plan's picks; `manual` starts EMPTY and holds only what the user added |
| the missing rows | `missingItems = currentStrategy === 'manual' ? [] : _detectMissingMandatory(allItems, wxCtx, draft)` — manual suppresses the scan entirely |
| the row tiers | REQUIRED vs RECOMMENDED, from that same plan |

A day-1 consequence worth stating because it is easy to mistake for a bug: a
manual pack legitimately shows NO missing rows and NO suggestion rows. That is the
mode working, not the scan failing.

### 16.2a A removal is a statement about ONE row on ONE list

`td_gear_pack_excluded` holds the rows a user ✕'d and is applied where a list is
handed to the renderer (`_gpDropExcluded`, `_publishMissing`). It now carries a
companion record, `td_gear_pack_excluded_basis` — the scan's universe plus the
conditions — written at mount by `gearPackSyncPackExclusions`. When the basis has
moved (closet edited, forecast changed) the record is dropped: that is a different
list, and a veto from the old one must not narrow it. Without the pair a removal
outlived the closet it was made in and the pack could only draw rows it had never
removed — an empty closet showing four suggestions beside a sheet offering
nineteen (2026-12-01). **"Remove all items" writes no veto at all**: it switches
the pack to `manual`, and that mode is what keeps an empty list empty.

**A removal is DRAWN, not an absence.** `_gpExcludedRows` splits the rows this
trip removed out of the recommendation list before `_gpDropExcluded` takes them
away, and `_buildItems` draws each one in its own subcategory as a stated
decision — `gp-item-removed`, "Removed from this trip · <Sub>", with an Undo
(`data-gp-restore-rec` → `_includePackRow`). It is not a pack row: no checkbox,
no grams, invisible to Pack All and to every counter. Before this, a removed
sleep bottom left the Sleep group with an empty "✚ Bottoms" chip, which reads
as a requirement the engine never made rather than a choice the user made
(2026-12-10, overnight at 0 °C).

### 16.2b Every filter between the engine's answer and the drawn row

One question — "what does this trip recommend?" — is answered by the engine, and
then narrowed by seven seams. Each exists because of a real report, and each is a
candidate for removal once the condition it guards disappears:

| # | filter (seam) | what it drops | why it exists | removal target |
|---|---|---|---|---|
| 1 | mode gate (`currentStrategy === 'manual'`) | every suggestion | `manual` is "my list only" (§16.2) | never — that is the definition |
| 2 | `_gpDropOnList` | a gap row whose name is already on the checklist | drew the same slot twice: an applied row plus its ✨ twin (2026-12-01) | when rows carry an identity the renderer can compare instead of names |
| 3 | `gearPackVisibleRecommendations` | all of them while the pack is CONFIRMED | a signed-off pack must not gain ✨ rows after a forecast refresh (2026-11-23) | when confirmation stops being a snapshot of the conditions |
| 4 | `_gpRecScope` | rows the closet cannot answer, when "Recommend gear outside my closet" is OFF | the user's own preference (2026-12-01) | never — it is a setting |
| 5 | `selectStrategyItems` projection (`_missingPicks`) | every candidate but one per category+layer (per category+layer+**filing sub** for accessories — see below) | the simulator's own pick policy (§7, §8) — **the optimizer's kit cards and matrix cells apply it only while the simulator is ON**, because a closed simulator is an inventory view, not one condition to pick for | never — that is one source of truth |
| 6 | `gearPackOnePerSub` | a second row for a rendered subcategory section | duplicated subcategory rows (2026-12-01) | when a section can carry an explicit "recommended alternative" row |
| 7 | `_gpDropExcluded` | rows the user ✕'d, while the basis matches | "allow me to remove recommendations" (2026-11-30) | never — a user statement, now basis-scoped (§16.2a) |

**The applied list is a different question from the gap rows.** `_gpStrategyRows`
(`strategyPickRows` + the ownership mapping + the closet-limit preference) is what
the Autofill rows count and what their press writes; the drawn gap rows are the
gap SCAN's answer ("what does this closet lack for these conditions"). They
legitimately differ — the scan covers every required layer, the pick list only the
plan's slots — so they are not asserted equal. What IS asserted, by
`npm run audit:gear-pack-offer-parity` (blocking gate), is that **each Apply row
adds exactly the rows it names**, measured by pressing it in a VM. Before that
seam the count came from the weight model (`_strategyModeWeights().items`) while
the press wrote `strategyPickRows`, and the two could differ by the whole list.

**A written row the card cannot draw is not an added row.** The press writes
checklist entries; the card draws a row only from the closet, the plan, or a ghost
— so an unowned pick with no placeholder was written and never seen (user report
2026-12-02: the sheet promised 19 rows, the press wrote them, the card still drew
its 3 mandatory gaps). `listApply` now writes a LIST PLACEHOLDER for every row the
closet cannot answer (`_ghostPayload` + `list: true`), and `_mergeGhostRows` draws
a `list` ghost even when the checklist says `false`, taking its `packed` flag from
the checklist. An untick keeps that placeholder (`_isListPlaceholder`), so the row
stays on the list unticked; a packed ghost's untick still drops it. The offer also
excludes categories the card refuses to render (Companion without a pet), so the
count, the weight line and the drawn rows name one list. `npm run
audit:gear-pack-offer-parity` now presses each Apply row, re-mounts on the
resulting storage, and requires every added name to appear on the card.

The gap rows obey the same one-answer-per-role rule: a `list` placeholder whose
**category + layer** (the pack's own role key, `_uncoveredRoles`) is what the
trip holds drops the catalogue gap for that role. That is what stops the scan's
"Daypack 20–25 L" from rendering beside the "Running Belt 1 L" the list answered
`carry` with (user report 2026-12-02) — the same layer, so one row. Only a row
the press wrote counts: a user's own closet row on the checklist never silences
a gap, because that row may not meet this trip's rating and the gap is exactly
that warning.

**Head and neck are two roles, and both are answered at 5–8 °C.** The engine has
one `acc` layer, but the taxonomy files it under two subs (Head, Neck) and the
pack and the optimizer both draw two columns. Grouping the layer once therefore
answered "accessories" with one item and left the other column empty, and the
beanie's catalogue rating stopped at 2–5 °C, so a 5–8 °C trip got a buff and no
hat. Both were fixed at the owner (user direction 2026-12-02: "in recommendation
mode (gear optimizer and gear engine) should recommend neck and head gear items
for under 5-8º degrees (including that range too)"): `Warm Beanie` / `Cycling
Beanie` now rate `range5_8`, and every projection groups `acc` by the taxonomy's
`accessorySubForName` (`selectStrategyItems`, `strategyPickRows`, the pack's
`listApply` slot guard and its held-role key). 9–12 °C keeps the neck answer and
drops the beanie — the ask is 5–8, not 8–12. Cycling carries its own pair, and
`Cycling Buff` now covers every band its beanie does (`lt0` → 8–12), so the
coldest cycling rows no longer draw a hat with no neck answer.
`src/panels/GearOptimizerPanel.head-neck.tests.js` renders the matrix in both
modes and pins the drawn chips: a 5–8 °C row has a Head chip AND a Neck chip,
9–12 °C only the Neck one.

**A recommended pack states what it holds.** `isBackpack` / `capacityL` /
`comfortWeightG` are the closet's pack columns, so the catalogue's carry rows
(`Daypack 20–25 L`, `Running Belt 1 L`, `Backpack 45–65 L`) carry them the same
way they carry `wt` (user request 2026-12-02: "make sure that those suggestions
got filled in the liters and capacity and confort weight … applicable to any PACK
item recommended by the engine"). `GearKit.packSpecFor(rowOrName)` is the one
reader: it takes the row, or just the NAME a rebuilt row (a ghost, a plan row)
still carries, and returns `{ isBackpack, capacityL, comfortWeightG }` — `null`
for a non-pack, so a caller merges it unconditionally and nothing is invented.
Every create-dialog prefill built from a recommendation merges it (the
optimizer's chip popover via `_suggestPrefill` → `_openNewItemFlow`, and the
pack's `+ Add to Closet` plus its duplicate-confirm path), which is what makes
the Add Gear dialog open on the Backpack Specs drawer with both figures filled
instead of two empty boxes. A new pack row only has to state its own numbers.
`src/panels/GearOptimizerPanel.pack-spec-prefill.tests.js` presses the chip's Add
to Closet and pins the prefill, and`GearKit.tests.js` pins every carry row.

The same figures are shown where the pack is READ, not only where it is created:
the shared item-details dialog (`GearItemDetail.render`) gained a `specHtml`
block under the weight row, and `GearPackRender._packSpecHtml` fills it from
`packSpecFor` — so the pack card's row popover, the recommendation rows, the
quick-add results and the optimizer's chip popover all state Capacity (L) and
Comfort weight (kg) for a pack, and nothing for a non-pack. The block is a
wrapping two-cell grid (`.gid-spec`) rather than another sentence, and the
dialog's action row is now separated from the facts by a hairline, so "what this
item is" and "what I can do with it" read as two bands. A ghost pack (packed,
never added to the closet) resolves the same numbers from the catalogue row it
was recommended from — the figures it would be created with.
`GearPackWidget.tests.js` mounts a pack row and a ghost pack and pins both, and
the optimizer test pins its own popover.

**The press reads the weather WITH the trip.** The sheet is drawn from
`_getWeather(draft)`, but the press's `strategyPickRows` read `_getWeather()` with
no draft — and a weather context without the draft has `tripTempKnown === false`,
so `_tripPlan` fell back to its default band. A 6 °C trip's press planned the
default 12–15 °C list (Sun Hoody, Sun Hat) while the card's gap scan, which does
pass the draft, asked for the beanie and the buff. `strategyPickRows` now reads
the draft first and resolves the weather with it, so the list the button counted
is the list it writes.

**The marks state two independent facts.** ✨ means the AUTOFILL wrote the row
(the pick record, `td_gear_pack_picks`, or the ghost's `list` marker); the
OPTIONAL chip means the catalogue tier is optional. A row can wear both, and an
autofill row always wears ✨ whatever its tier (user direction 2026-12-02: "the
rule is that if something is added by the autofill option, it should have the
recommendation badge … if optional we need a new optional badge. but it is
independent from the recommendation badge"). The list's re-badge pass used to
overwrite a ghost's stored tier with `_tagItem`'s "no tier for a placeholder"
answer, which is why the OPTIONAL picks (Sunscreen, Repair Kit / Tape) drew bare
while the RECOMMENDED ones kept their mark; a ghost now keeps its stored tier
unless the live matcher has an answer, and manual mode still clears engine
tiers. The Autofill control itself carries ✨ rather than a layers glyph, so the
button and the rows it writes state the same thing.

**Applying a list is one path.** The Autofill Apply row and the advice card's
"Switch to Ultralight" CTA both call `_gpSwitchModeWithList` — read the mode
being left, `_setGearMode(mode, { keepTicks: true })`, write the list through
`gearPackChecklistMutation('listApply')`, then let `_applyPackStrategy` toast and
repaint. The shortcut used to write the MODE alone, so the CTA promised a saving
while the pack still held the previous list and no row wore ✨ (user direction
2026-12-02). Neither control can now switch a mode without writing its rows.

### 16.3 Switching the mode UNPACKS the pack, and writes nothing else

`_applyPackStrategy` (`GearPackWidget.mjs`) does the same three things for all
three modes — toast, `_capturePackSnapshot`, re-mount. The mode write itself is
`GearPackCore._setGearMode`, the key's only writer, and when the stored value
genuinely changes it runs the pack's own Unpack All
(`gearPackChecklistMutation('unpackAll')`) before announcing the new list. The modes
list DIFFERENT rows, so a tick that survived a switch described a row the new list
no longer carried — the footer counted packed gear the list did not show and the
confirmation gate could be reached from a stale set (user request: "when switching
modes we need to unpack all"). The unpack also clears the ghost map and the
used-state audit, the other two statements of packed-ness. Recommended and
ultralight still never PACK anything: the only packers are the row checkbox and a
missing row's Pack CTA. Re-writing the mode already stored is not a switch and
leaves the ticks alone.

### 16.4 The control costs, measured on the built widget

Measured on the built widget (weather on, so the widest variant renders) with
`.freebuff/strategy-row-measure.cjs` at 320/375/420/480/560/700/1100px. The row
carrying the strategy control needs **543.5px** to stay on one line. Two facts
constrain the design, and both are properties of the row rather than of the mode
control:

- **The mode is stated once already**, in row 2 (`gp-pc-chip`). A second, larger
  statement of the same fact is pure overhead.
- **With no weather the `recommended`/`ultralight` options are `disabled`** at 0.4
  opacity — two of three options inert in exactly the state a first-run user meets.

The accessible pattern to copy is the Edit Pack modal's own pack-flow strip
(`gp-em-journey`: a `<nav>` + list of stages, `aria-current="step"`, locked stages
focusable with their reason in a live region).

### 16.5 The surface: a state chip and a card-local popover

Row 1 is `Strategy [Manual] [⋯]`:

- **the state is never hidden.** The chip always names the active mode, and row
  2's duplicate mode chip is gone. Burying the mode behind an overflow would leave
  the user unable to explain why the list looks the way it does — the mode changes
  the list's universe (§16.2), so it is a fact about the screen, not a setting.
- **the choices sit behind a `⋯`** that opens a CARD-LOCAL popover, reusing the
  pack's existing `.gp-detail-pop` / `popover-open` pattern (`_detailPopover`),
  never the widget's chrome `⋯` — that one belongs to `WidgetRegistry` (expand /
  mini / close) and is the shell's.
- **the modes are a radiogroup**, `role="radiogroup"` + `role="radio"` with
  `aria-checked`, one line of "what this does to your list" per mode. The trigger
  carries `aria-haspopup` + `aria-expanded`; the popover traps focus and restores
  it; ESC closes.

This is a layout and accessibility contract. **No engine behaviour depends on it.**

### 16.6 What `Apply` writes: membership only, never a tick

§16.3's rule governs a mode SWITCH. It does not forbid an ACTION, and the popover
carries an explicit verb:

- **`Apply to my checklist`** adds the plan's items to the checklist **UNPACKED**.
  It is a bulk version of a writer that already exists per item:
  `gearPackChecklistMutation('add', { …, unpacked: true })` through `GearPackCore`
  (the owner), one mount, one summary toast.
- **the set comes from the engine**, never a local filter:
  `_detectMissingMandatory` + the plan. A second list built here is what
  `audit:gear-parity` exists to catch.
- **it never ticks.** The tick stays the user's, everywhere.
- **it is revertible.** `_capturePackSnapshot` / `GP_SNAPSHOT_KEY` already run on
  every mutation, so `Undo last apply` is a read of a seam that exists.

### 16.7 Auto-apply — SPEC, NOT BUILT

The agreed contract for a change nobody has made: **off** by default under its own
key (`td_gear_pack_auto_apply`, never overloaded onto `htfp_pack_mode`, which is the
hydration tracker's unrelated AUTO/MANUAL and is `GearPackCore`-owned); triggered by
the plan's own inputs changing (`_tripPlan`'s cache key is the computable event, not
a re-render); ADD membership only, never a tick, never removing what the user added
by hand; visible on the chip whenever it is on; undoable through the snapshot seam;
inert in manual mode. A mode whose consequence is invisible is the failure this
whole section is about; an automatic one that is invisible is that failure with a
timer.

### 16.8 What this section does not decide

- **Where the popover lives if it outgrows a popover.** The documented escape
  hatch is to promote the WHOLE strategy surface into the Edit Pack modal as a
  fourth segment beside `Edit Pack` / `Dead Weight` / `Summary`, leaving the card a
  chip that opens it. It moves **wholly** there — one owner, never two surfaces
  stating the mode.
- **The default is `manual`.** `_gearMode()` falls back to `manual`
  (`GearPackCore.mjs:2279`) and the widget's mount read follows, so a first-run
  user sees their own empty list rather than a recommendation. No key was renamed.
- **Whether the mode is per-trip or per-device.** Today it is per-device (never
  cleared by a trip teardown). Consistent with a mode, and recorded so a future
  trip-scoped reset does not adopt it by accident.

### 16.9 How to verify

- `audit:gear-parity` is the gate that matters: it requires every row the pack
  surfaces to be named by `strategyPlan` for the same input, so a hand-rolled apply
  set fails there rather than shipping.
- `GearPackWidget.tests.js` (1951 assertions locally) owns the mode matrix; a
  change to the scan, the tiers or the universe belongs in it.

---

## 17. The legacy Gear Logic Manager

> **A RETIRED subsystem, documented so it is not rediscovered as if it were live.**
> What remains is a narrow Mongo-backed rule store with exactly one live browser
> consumer. There is no rule-table UI: the three files that rendered one are
> deleted, all 13 of its `global*` action functions have no definition anywhere, and
> the RPC that served pre-rendered HTML (`getGearLogicHtml`) has no allowlist entry
> and no schema.

### 17.1 It is NOT part of the engine

| question | answer |
|---|---|
| Does the engine read `gear_logic_rules`? | **No.** `GearKit.mjs` has no imports at all (`:37`, "intentionally self-contained"). |
| Does the logic path read `GearKit` / the fixture? | **No.** Zero references in `GearLogicService`, `GearLogicCore`, `GearRepository`, `server/rpc/gear-logic.js`, `server/rpc/logic-rules.js`. |
| Do they share the 8 band keys? | **Yes, by history only** — in `GearKit.TEMPS`, the fixture's `temperatureBands`, and `GearLogicCore._initTempRanges()`. |
| Do they share the LAYER vocabulary? | **No.** See 17.4. |
| What is the only coupling? | A **count**: `getUserLogicRules` totals surface as `engineRulesCount` in `server/rpc/user.js:66`. |

Note that "the fixture is the spec" (§0) is true *for the engine* and is not a
statement about this subsystem: `GearKit` hardcodes `TEMPS` rather than reading the
fixture at runtime.

### 17.2 What does not exist, and the tripwires that keep it that way

| Absent | Pinned absent by |
|---|---|
| `src/components/GearLogicManagerComponent.mjs` (the ~2,800-line `render()` template literal) | `js/api.service.tests.js:1018-1022`, `:1327-1331` |
| `src/components/gearLogicActions.mjs` (13 `global*` CRUD/selection functions) | nothing references it |
| `src/components/logicTuner/logicTuner.html` | `js/api.service.tests.js:1104-1105` |
| RPC `getGearLogicHtml` + schema + cache-policy entry | `js/api.service.tests.js:1085-1106`; `server/rpc/render.tests.js:49-54` |
| the `logic-tuner` fragment and the `smc-pack-optimizer` modal | `scripts/audit-legacy-manifest.tests.js:65` |

Two of the 13 are still *called* behind `typeof` guards by code that is itself
unreachable — `window.globalEditLogicRule` at `js/gear-preview.mjs:1147-1148` and
`window.globalSoftInsertRuleRow` at `src/components/gearDialogs.mjs:354-355`, which
falls through to an equally undefined `loadGearLogicManager` (`:365`). **`window.ln`,
named in one comment at `src/shell/shell.tests.js:5303`, has no definition anywhere
in the tree** — that comment is wrong.

### 17.3 What still lives, and who calls it

- **`src/components/gearDialogs.mjs`** (665 lines) — three functions bridged to
  `window` at `:662-664`, with **zero callers**: `globalDeleteGearItemFromRule`
  (`:22`), `globalAddNewLogicRulePrompt` (`:247`), `globalShowRowPreview` (`:441`).
  Shipped but unreachable. Only writer of `window.cachedLogicRules` /
  `cachedSleepRules`.
- **`js/gear-preview.mjs`** — the clothing/sleep SVG overlay. Its only entry point
  is `gearDialogs.mjs`, so it is unreachable too.
- **`src/services/GearLogicCore.mjs`** — genuinely live, but **not for rules**. Its
  consumed exports are the pack-weight ones (`computePackWeightSummary`,
  `gearNameKey`, `UL_TARGET_GRAMS`, `UL_BASE_TARGET_GRAMS`). Its rule-shaped exports
  have **no references outside the file**. `getTempValueFromLabel` and
  `getTempIconFromLabel` (`:60-86`) are byte-identical bodies.
- **`_openLogicRules()`** (`src/views/widgets/TripDialerFullWidget.mjs:1541-1560`) —
  the one live browser consumer. Its three call sites all open `gear-optimizer`:
  **the Gear Optimizer is the gear-logic surface.** The seam survives deliberately,
  so a genuinely missing opener still reports itself instead of reading as
  "nothing happened".

### 17.4 The layer vocabularies do NOT match

| old rule column | in the engine? | note |
|---|---|---|
| `active`, `static`, `shell`, `bottom`, `socks`, `shoes`, `gloves`, `dog`, `pad`, `tent`, `bag` | yes | — |
| `accessories` | **no** | the engine's key is `acc` |
| `base` | **no** | in the engine `base` is a *tier reason* string, not a layer; the Clothing `active` layer absorbs base layers via an alias token |
| — | engine-only | `carry`, `top`, `tarp`, `bivy`, `ground`, `stakes`, `stove`, `winter-fuel`, `cookware`, `filter`, `bottle`, `food`, `nav`, `phone`, `first`, `light`, `repair`, `sun`, `dog-sleep` |

`bottom` is the one genuine collision that is *not* a mismatch: dual-meaning in the
engine (Clothing Bottoms vs Sleep Bottom), disambiguated by category. The logic
manager's flat 13-column table has no category axis at all — the structural
difference, since the engine's `LAYER_SETS` is category-scoped.

### 17.5 The RPC surface that survives

`server/rpc/legacy.tests.js:60-80` asserts every allowlisted method is claimed by
exactly one handler, with no duplicates and no orphans.

**`server/rpc/gear-logic.js`** — 8 methods (`GEAR_LOGIC_METHODS`, `:11-20`):

| Method | Args | Returns |
|---|---|---|
| `getClothingLogicData` | `(clientOverrides = {})` | `Rule[]`, delegating to `GearLogicService` (`:128-130`) |
| `getSleepLogicData` | `(clientOverrides = {}, activity = 'hiking')` | `Rule[]` (`:132-135`); a `null` activity is coerced, not rejected |
| `importDefaultRules` | `(section)` | `{success, persisted, count}`; seeds `gear_logic_rules` from the sheet rows (`:137-152`) |
| `updateGearOverride` | `(section, key, updatedGear)` | `{success, persisted}`; `$set` of `RULE_FIELDS` only (`:154-164`) |
| `resetGearOverride` | `(section, key)` | `{success, persisted}`; all 12 `RESET_FIELDS` → `'-'` (`:166-173`) |
| `getUserLogicRules` | `()` | `{clothing: RuleDto[], sleep: RuleDto[]}`, 2000-row cap each, DTO drops `userId`/`_id`/timestamps (`:175-182`) |
| `importCSVRules` | `(section, rows)` | `{success, persisted, count}`; `ordered:false`, duplicate-tolerant (`:184-190`) |
| `exportLogicRules` | `(section?)` | **a 2-D array — header row + rows — NOT a CSV string** (`:192-204`) |

**`server/rpc/logic-rules.js`** — 4 methods (`LOGIC_RULE_METHODS`, `:11-16`), all
Mongo writes to `gear_logic_rules`, all `{userId, section, key}`-scoped:

| Method | Args | Returns |
|---|---|---|
| `addLogicRule` | `(section, payload)` | `{success, persisted, key}`; `key` server-built. `11000` → `{…, note:'already exists'}` |
| `deleteLogicRule` | `(section, key)` | `{success, persisted}` |
| `copyLogicRule` | `(section, key)` | `{success, persisted, newKey}`, or `{persisted:false, note:'original rule not found'}` |
| `duplicateLogicRule` | `(section, key)` | literal `true`; new key = `` `${key}_${createdAt.getTime()}` `` |

`addLogicRule` assigns `userId`/`section`/`key` **after** the payload spread
(`:63-72`), so identity cannot be overridden by the caller. `RULE_FIELDS` is 17
fields (`:22-26`), `RESET_FIELDS` is 12 — the same minus
`activity`/`temp`/`loadout`/`dog`. All schemas are in `server/rpc-schemas.js:36-53`,
`:67-70`.

**Two Mongo collections, not one.** Reads go through `GearLogicService` →
`GearRepositoryInstance.getClothingValues()` → `findOne({category, userId})` on the
**`sheets`** collection (`src/repositories/GearRepository.mjs:55`, `:152`, TTL-cached
1h). Every mutation writes **`gear_logic_rules`**. The names are vestigial, so the
header comment in `gear-logic.js:8` claiming *"Google-Sheets-backed rule reads
remain in the legacy service path"* is **wrong**: the reads are Mongo-backed too.
Indexes: `sheets` unique `(userId, category)` (`server/mongo-indexes.js:99-104`),
`gear_logic_rules` unique `(userId, section, key)` (`:31-36`) — the latter is what
`addLogicRule`'s `11000` path depends on.

### 17.6 Two source comments that lie about where overrides live

1. **`GearLogicService.updateOverride` / `resetOverride` are `return true` no-ops**
   (`:59-65`), and their comments claim *"persistence moved to browser localStorage"*
   (`:40-42`, `:55-58`) — as does `server/server.js:1351-1362` (*"There's no
   canonical MongoDB-backed per-user logic-rules collection yet"*). **Both comments
   are false**: `gear_logic_rules` exists, is indexed and is written by both
   handlers. The stubs have no callers at all, and `server/server.js:1377-1384`
   installs a *second* layer of `_noOpLogicRuleRPC` `persisted:false` shims onto
   `context`/`globalThis` for the same methods — dead weight since PR-A8 retired the
   `context[method]` bridge. Do not trust either comment: read the collection.
2. **Overrides are persisted to Mongo**, via `updateGearOverride` /
   `resetGearOverride`. The localStorage write in `gearDialogs.mjs:192-200` is a
   parallel copy the source itself marks retired (`:201`).

Also note `getClothingLogicData` genuinely does merge `clientOverrides` onto the
rows (`:125`), so the *read* path still honours a localStorage blob even though the
*write* path is Mongo.

### 17.7 Two key algorithms coexist

`GearLogicService` builds a key as
`` `${activity}_${temp}_${loadout}`.toLowerCase().replace(/\s+/g,'') ``
(`:109`, `:172`) — **strip whitespace only, so emoji survive**.

`server/rpc/logic-rules.js:18-22` builds one as `.replace(/[^a-z0-9_]/g,'_')` —
**strip everything non-alphanumeric**, so emoji and `º` become `_`.

Different functions producing different keys from the same inputs, and the unique
index spans both. Anything that looks up a rule by key must know which side
produced it.

### 17.8 Coverage, and what has none

- `server/rpc/gear-logic.tests.js` (140 lines) — the real coverage, including
  **prototype-pollution rejection** on `updateGearOverride` (`:76-92`), a
  **section-override attempt** inside `importCSVRules` rows (`:98-104`), cross-user
  isolation (`:109`), DTO redaction (`:110-116`), and a blanket assertion that every
  `updateOne`/`find` was user-scoped (`:126-127`).
- `server/rpc/logic-rules.tests.js` — all 4 methods, cross-user `copyLogicRule`
  miss (`:65`), the `duplicateLogicRule` boolean (`:76-77`), empty-userId rejection
  (`:87`).
- `js/rpc-cache-policy.tests.js:121` — `getUserLogicRules` must be user-owned.

**There is NO test for `GearLogicService.mjs` itself**, and `GearLogicCore`'s
rule/temp/sort exports have no tests because nothing calls them. If you touch those,
you are adding coverage, not changing it.

### 17.9 If you are about to delete the rest

Genuinely load-bearing is small: 12 RPC methods with real cross-user tests behind
them, one profile counter (`engineRulesCount`), and `GearLogicCore`'s pack-weight
maths (unrelated, and should be **renamed or moved**, not deleted — it is the only
live thing in a file named "Gear Logic"). Dead: `gearDialogs.mjs`,
`js/gear-preview.mjs`, the `GearLogicService` override stubs, the `server.js` no-op
shims, and the six window-namespace probes in
`scripts/window-namespace-repo-baseline.json:378-384` that measure globals only
those dead files write.

Deleting the RPC surface would retire `engineRulesCount` from the profile stats UI
(`src/components/component_stats.html`, which mirrors it to a `glm_rules_count`
localStorage key so offline re-opens keep the last count) and the Trip Dialer rules
box — that is a **product** decision, not a cleanup, and it is the one thing worth
asking a user about first.

### 17.10 There is no `GearLogicManagerPanel`, and will not be one

The rules CRUD surface was superseded by the Gear Optimizer panel, registered as
`gear-optimizer` (`src/views/index-shell.html:1798`). A future panel over these RPCs
would be a fourth thing answering "what gear do I need" — see §0 for why that
question is one function.
