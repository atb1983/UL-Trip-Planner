# The Gear Optimizer engine, as it actually decides

A checkable map of the recommendation logic: what is asked, in what order,
and where each answer comes from. Every claim below names the file and
function that produces it, so a claim can be checked rather than trusted.

The point of this document is that **"what gear do I need" is one function**,
not a judgement spread over a matrix. If you can verify that function plus the
cell resolver, you have verified the engine.

---

## 0. Where the truth lives (three layers, one logic)

| Layer | File | Role |
|---|---|---|
| **Spec** | `fixtures/gear-optimizer-engine.json5` | The declared contract: 8 temperature bands, activity vocabulary + aliases, coverage model, layer classifier, mode policy, **17 weather/hazard triggers**, gap-fill catalog, weight estimates. Read-only data. |
| **Engine** | `src/services/GearKit.mjs` | The executable mirror of the spec's coverage model, matcher, catalog and weather normalization. Also the sanctioned `window.GearKit` bridge for classic consumers. |
| **Presentation** | `src/panels/GearOptimizerPanel.mjs` | Renders the engine's answers. Holds **no** requirement logic of its own. |

`GearKit.tests.js` compares the mirrored lists against the fixture, so spec and
engine cannot drift silently. The panel is downstream of both.

**§14 covers a case where "downstream" has drifted:** which axes each
category actually has is answered by two hand-kept lists in the presentation
layer, and both disagree with the engine. Its table is derived
(`scripts/gear-axis-profile.mjs`) rather than typed, and three of its four
defects are still open — **D1 was withdrawn**, because it did not survive
measurement (§14.3).
**§15** is the trip-shape axis, and it is **shipped**: `day` now drops the
whole kitchen — stove, winter fuel and cookware — on every activity, keeping
only the water kit, and the third shape the UI has always offered — Multi-Day
Trek — is now a real answer instead of a relabelled `overnight` (§15.5).

**§16** is the strategy mode — which of the engine's three plans the pack
shows, and what its Apply action is allowed to write. Read it before changing
the mode control, the missing-item scan, or anything that calls
`strategyPlan`.

---

## 1. The pipeline, in order

```
closet items ──(1) map to layers ──▶ layer × band × activity CELL
                                        │
     (2) band  = bandForTemp(temp)       │
     (3) activity = one of 4             │
                                        ▼
     (4) REQUIRED LAYERS for this cell ──── requiredLayersForMode(cat, band, weather, mode, shape, activity)
                                        │      temperature ladder  →  weather  →  trip shape  →  mode
                                        ▼
     (5) what fills the cell ──────────── _resolveCell()
                                        │      direct hit → wildcard → REUSE → catalog suggestion
                                        ▼
     (6) mode priority ────────────────── Recommended: 1 best hit per layer
                                        │   Ultralight: 1 LIGHTEST pick per layer, band-agnostic
                                        │   Manual:     raw closet only, no reuse, no suggestions
                                        ▼
     (7) every surface reads that ONE verdict (cells, row badge, readiness
         score, hero line, compact card, category rail, pack summary)
```

The one thing worth internalising: **(4) is a ladder applied in that order.**
Weather sits *on top of* temperature, not after activity; trip shape sits on
top of weather; mode is last. Each layer only ever ADDS roles (or, for mode,
excludes ones it replaces).

Step (6) is the only step the USER picks, and §16 is its contract: which of the
three plans the pack shows, what each one changes on the checklist, and what
the pack is allowed to write when the user asks for a recommendation to be
applied. The mode reaches the pack as the `mode` argument and nowhere else.

---

## 2. Step 1 — the closet becomes layers

Each closet item carries `category`, `subcategory`, `bestForTemp`,
`bestForActivity`, `weight`. Two recognitions happen, in this order:

1. **Category** — `_catKeyFor()`: a backpack-ish item routes to `Backpack`
   first; otherwise a substring match on the category/subcategory text →
   `Clothing`, `Companion`, `Sleep`, `Shelter`, `Cook & Hydration`,
   `Essentials`, `Other`.
2. **Subcategory → layer (a "role")** — `GearKit.layerFor()`, the canonical
   classifier. A `Socks` subcategory is the socks layer. The panel's column
   headers come from the same vocabulary (`LAYER_COLS`), so a column and a
   layer key can never disagree.

The three Clothing roles beyond the base five are `gloves` (Gloves),
`static` (Static) and `shell` (Shell) — note **Static is the `static`
role**, which is why an overnight pack carries a Static column.

Item facts are then normalized once: multi-values split on `;` or `|`
(`a;b;c`), temperature tokens canonicalized (`range_gt18` → `gt18`,
`hot` → `gt18`, unknown → `any`), activity ids canonicalized through their
aliases. **An item with no recognized layer is dropped, not guessed.**

---

## 3. Step 2 — temperature becomes a band

`GearKit.bandForTemp()` is a fixed ladder, and the matrix rows *are* these 8
bands:

| idx | key | label | ≤ °C | Clothing needs (before weather) |
|---|---|---|---|---|
| 0 | `lt0` | <0°C | — | base 5 **+ gloves + shell + static** |
| 1 | `range0_2` | 0–2°C | 2 | base 5 **+ gloves + shell + static** |
| 2 | `range2_5` | 2–5°C | 5 | base 5 **+ gloves** |
| 3 | `range5_8` | 5–8°C | 8 | base 5 **+ gloves** |
| 4 | `range8_12` | 8–12°C | 12 | base 5 **+ gloves** |
| 5 | `range12_15` | 12–15°C | 15 | base 5 |
| 6 | `range15_18` | 15–18°C | 18 | base 5 |
| 7 | `gt18` | >18°C | — | base 5 |

**base 5** = `active`, `bottom`, `shoes`, `socks`, `acc` — always, at every
band, for every weather. Headwear is not optional: a sun cap when warm, a
beanie or buff when cold, but always *something*.

Per category the ladder is declarative (`LAYER_SETS`, tiers keyed by band
index — `at: N` means "at index N **or colder**"):

| Category | Always | Colder tiers |
|---|---|---|
| **Clothing** | `active` `bottom` `shoes` `socks` `acc` | +`gloves` from 8–12 °C down · +`shell` `static` from 0–2 °C down |
| **Sleep** | `pad` `bag` | +`top` `bottom` from 2–5 °C down · +`acc` below 0 °C |
| **Shelter** | `stakes` + **one of** `tent`/`tarp`/`bivy` | +`ground` from 0–2 °C down |
| **Cook & Hydration** | `stove` `cookware` `filter` `bottle` | +`winter-fuel` from 0–2 °C down |
| **Essentials** | `nav` `first` `light` `sun` `repair` | — (a day trip trims `light`, §15.2) |
| **Companion** | `dog` | +`dog-sleep` from 0–2 °C down |

Shelter/Cook/Essentials/Other are **kit categories**: they render as a
single checklist card, not as a temperature matrix, so a tier crossing in one
of them changes a checklist row rather than a matrix band.

An unknown or unparseable temperature falls back to **5–8°C**, never to "any".

---

## 4. Step 3 — activity

Four activities — `hiking`, `walk`, `running`, `cycling` — plus `any`.
Aliases are canonicalized (`backpacking`→`hiking`, `day-hike`→`walk`,
`fastpacking`→`running`, …), so a closet item tagged any of them still matches.

An item matches a cell when **temperature AND activity** both match
(`matchForBandActivity`); `any` on either axis is a wildcard, and an `any`
cell (activity-independent categories: Sleep, Companion, Backpack) matches
everything.

**Activity never changes which layers are required.** It only changes which of
your items satisfy them. That is deliberate: the layer ladder is a thermal
argument, and mixing an activity into it would make "5/5 layers" mean
different things per row.

---

## 5. Step 4 — the requirement ladder (the answer to "what does this trip need")

`requiredLayersForMode(catKey, bandKey, weather, mode, shape)` composes four
things, in this order:

**a) Temperature** — the `LAYER_SETS` base + tiers (section 3).

**b) Weather** — the only weather that can *add* a required layer:| Weather token | Adds | Where |
|---|---|---|
| `rain` or `snow` | `shell` | every band |
| `rain` or `snow` | *ensures* `gloves` + `acc` | 2–5 °C and colder — both are already required at those bands, so today this guard adds nothing new |
| `wind` | `shell` | every band |

Verified against the engine for every band: rain, snow and wind each add
exactly `shell`, and nothing else, at 2–5 °C and warmer.

**c) Trip shape** — an `overnight` trip adds a declared set of roles. Never
applies to Ultralight; never applies to a day trip. See §5a for the table and
`_simShape`/`_tripStyle`: with the simulator OFF the effective shape is `day`,
whatever the stored preference says.

**d) Mode** — Ultralight may *exclude* roles it replaces (Cook: no stove, no
winter fuel → cold-soak container instead). It never adds.

**e) Non-Clothing categories are weather-independent** — the base spec only.

### 5a. The shape axis, in full

The third strategy axis, and the one that shipped for years as a single
hardcoded line with no spec behind it. It now has a declared table —
`strategyShapePolicy` in the fixture — drift-pinned beside
`strategyCategoryPolicy` and behaviour-pinned in `GearKit.tests.js`, which is
the same treatment the weather triggers got (and needed).

| Shape | Category | Adds | Why |
|---|---|---|---|
| `overnight` | Clothing | `static` | the insulation you are not wearing while you walk |
| `overnight` | Sleep | `top`, `bottom`, `acc` | something clean to sleep in, and the mask every night out needs |
| `overnight` | Shelter | `ground` | a night out is on the ground — under *every* shelter system |

All three are the same idea: **the night is colder, longer and closer to the
ground than the day** — and the band already tracks the *night*, because it is
derived from the trip's low rather than its high. That is why `static` is right
as written: a 20 °C day trip needs no static layer, and a 20 °C night out gets
the Light Fleece, because the band is the night's band.

**`ground` is unconditional, and it is deliberately NOT a group-conditional
rule.** The Shelter `anyOf` group (tent / tarp / bivy) picks a *weather system*;
the ground role is not a member of it, and no member of it can exempt it. A
tarp and a bivy have no floor at all, and a trekking-pole single-wall tent's
floor is a thin silnylon bathtub that stops wind and rain but passes cold soil
straight through — so the conductive chill `ground` answers exists under a tent
exactly as it does under a tarp. A pin of the form "required only under a
tarp/bivy" would therefore be the *wrong* test: it would pass for the wrong
reason and fail the day the catalog grows a floored system. `GearKit.tests.js`
pins the real contract instead — `ground` is required at **every** band for an
overnight Shelter, is absent from the group's members, and does not leak into a
day trip or into Ultralight.

**Which system the `anyOf` group resolves to.** The band **and** the mode, from
one table — `shelterSystemForBand(tempKey, mode)`:

| Band | Recommended | Ultralight |
|---|---|---|
| ≤ 12 °C | Tent | Tent |
| 12–15 °C | Tent | Tent |
| 15–18 °C | **Tent** | **Tarp** |
| > 18 °C | Bivy | Bivy |

Recommended stays on the conventional Tent wherever the band admits one and
only drops to a Bivy when the night is warm enough that a tent is the wrong
answer; Ultralight takes the lightest system the band admits, which is the Tarp
at 15–18 °C. Only the contested cells are written down; every other band is
answered by the catalog itself (the most capable system whose entry admits the
band), so the table cannot silently disagree with it — and
`GearKit.tests.js` pins **all 8 bands × both modes** against `suggestFor`, so
narrowing a catalog entry below what its strategy needs fails the test rather
than emptying the Shelter card.

The resolved system is what `selectStrategyItems` keeps out of both the
owned-row list and the gap-fill rows, and what the optimizer's simulator kit
cards filter with (through the same seam, not a restated ternary).

A mode must not decide it alone. It used to: Recommended was pinned to `'tent'`
at *every* band while the catalog's Tent entry stopped at 12 °C, so every warm
band filtered **every** shelter body out of both lists — the pack offered a
groundsheet, a footprint and stakes and no body to sleep in (user report:
*"it is not recommending me a bivy, tarp or tent"*).

**Where the chosen body is displayed.** In its canonical category. A bivy is a
Shelter item, and the pack, the closet and the optimizer all say so — the row
used to be re-homed into the Sleep card and captioned `Bag` (an earlier request
that predated the catalog sharing one taxonomy), which meant a hot night's only
body recommendation was filed away from the Shelter card that was asking for
it. `_displayCategory` remains for the one case that still needs it (a
sleep-mask / earplug wild-card accessory, `GearPackWidget.mjs`).

Two exclusions, both deliberate:

- **Never Ultralight.** The mode is weight-first and makes its trades on
  purpose. An Ultralight bivy tripper who sleeps in their base layer is
  answering the same question well, and the app already offers that answer
  *explicitly* — the Sleep → Clothing cross-category reuse ("sleep in your
  hiking clothes"). Requiring a sleep top in Ultralight would contradict a
  feature the product ships on purpose.
- **Never a day trip.** A day trip is a different question, not a smaller one.

**What the rule fixed.** Before it, an overnight at 12 °C required `pad, bag`
and nothing else — *while the catalog simultaneously recommended a Light Sleep
Tee, Sleep Shorts and a Sleep Mask.* The required set and the advice were
disagreeing about the same trip, which is the same class of bug the compact
card's `anyOf` gap line had.

**What it exposed.** Requiring the sleep roles revealed that the catalog could
not answer them: `top` had no entry at 2–5 °C — a hole the model *already*
had, since it required `top` there with nothing to suggest — and `bottom` had
none at 2–12 °C. Both are now filled (Thermal Sleep Top, Thermal Sleep
Leggings), and `GearKit.tests.js` carries a standing gate: **every role an
overnight requires at every band must have a catalog answer.** That gate is
why the holes could not ship.

**On headlamps**, since it is a natural question: `light` is in
`Essentials.baseRequiredLayers` at *every* band, day or night. It was never
gated on darkness, so there is no night trigger for it and none is needed.

### 5b. Every requirement carries its tier and its trigger

`requiredLayers*` answers with more than a list: alongside `req`/`anyOf` it
returns `tiers` and `reasons`, keyed by layer. `reasons[layer]` is the trigger
that produced it — `base`, `temp`, `weather` or `shape` — and
`tierForReason(reason)` is the ONLY place that becomes a user-facing tier:
**`base`/`temp`/`weather` → `must`; `shape` → `auto`** (a shape adds what the
night wants, not what the trip cannot start without). A reason is dropped for a
layer the mode removed, so there is never a tier without a requirement.

Consumers read the tier, never re-derive it (`tierForReason` is exported for
that reason):

- the **Gear Pack** stamps `_badge = tier` on every row it adds to the
  checklist, so a trigger-added row arrives with its badge (`_recTier`,
  `GearPackRender`'s badge chain);
- the **Gear Optimizer** paints the same tier on the cell's requirement chip
  (`_resolveCell`).

### The NAME beats the filing, for a warm garment in the shell bucket

`layerFor` resolves a garment's role from its SUBCATEGORY, with the name only as
a fallback. That made `shell` a broad outerwear bucket: a down jacket filed
under `Clothing > Shell` classified as a shell and then **satisfied a rain
requirement**, so the Gear Pack offered a down bag where the Gear Optimizer
named a Fleece / Grid Layer for the same layer. The same item filed as
`> Insulation` was already `static` — one garment, two answers, decided by the
user's filing.

The fix is a **name-first, mutually exclusive** rule in `layerFor`, before the
subcategory rules:

```
isInsulatingByName(name) && !isWeatherproofByName(name)  →  'static'
```

Both halves read the classifier's own alias lists (`LAYER_CLASSIFIER.Clothing`),
so no new vocabulary is declared and the fixture stays the single source of the
words. The water/wind guard is not optional: without it the same rule
reclassifies **"Softshell Pants"** (bottom → static) and **"Camp Booties"**
(acc → static, via the `camp` token, which is why the role words `static` /
`camp` / `insulation` are excluded from the name probe — they are
subcategory values, not garment words). `isInsulatingGarment` is exported so the
Gear Pack asks the engine rather than keeping a second word list; its classifier
is held to the engine's by the drift corpus in `GearPackCore.tests.js`, which
now carries the parka rows.

### `foot` is retired: a groundsheet and a footprint are one role

`foot` was in **no** requirement ladder — `LAYER_SETS.Shelter` requires
`stakes` + `anyOf(tent|tarp|bivy)` + `ground` — while the engine's `layerFor`
had already folded a footprint into `ground`. It was a dead key that still
produced a SECOND matrix column and a SECOND checklist row for one job. The
`Tent Footprint` catalogue entry is retagged to `ground` (both products remain
candidates for the one role, as with tent/tarp/bivy) and `foot` is deleted from
the classifier, the panel's column table, and the pack's `LAYERS`. The
requirement ladder is unchanged, which is what makes the deletion safe; the
layer key is derived at render time and never persisted, so no data migration
is involved.

### The tier vocabulary is two words, and they are declared once

`GearKit.TIER = { RECOMMENDED: 'recommended', OPTIONAL: 'optional' }`. Both
surfaces read it (`_recTierValue` / `_tierRec` / `_tierOpt`) and neither holds a
literal: the old `must` / `auto` pair is retired, and a surface-local copy of
either word is how the two drifted apart in the first place.

- **recommended** — the base kit, the temperature ladder, and the weather. The
  badge reads *RECOMMENDED — essential* and takes the ⚠ treatment.
- **optional** — the layer a night out adds "just in case". The badge reads
  *OPTIONAL — suggested* and takes the ✦ treatment.

The catalogue carries a **separate** flag on each entry, `recommended: true`,
meaning "this is THE pick for this band" (the Down Jacket is the only `static`
below 3 °C) — not "this is required". The rename preserved that distinction
rather than flattening it, so the pack can still say which pick is the
definitive one. `_recTier` has two branches and both are pinned: a catalogue
pick answers from the flag, a bare requirement from the spec's own tier.

Measured over 4 bands × 3 weathers × 2 shapes: **524 auto-added rows, 0
unbadged** (`.freebuff/gear-badge-grid.cjs`); the cross-surface grid in
`GearPackCore.tests.js` pins the same contract per row.

### 5c. One vocabulary, and one shape gate

**Layer names are the engine's, not each surface's.** `LAYER_LABELS` (+ per
category overrides in `CATEGORY_LAYER_LABELS`) is the vocabulary a surface
*renders*, through `layerLabel(key, catKey, fallback)`: `static` reads
**Static**, `bottom` reads *Sleep Bottom* inside Sleep and *Bottoms*
anywhere else, and a caller may pass a stored taxonomy subcategory name and get
the key back. Both surfaces read that ONE function (the optimizer's
`LAYER_COLS['Static'].label`, the pack's `LAYERS.insulation.label`), so the
matrix header and the checklist row caption cannot drift.

**`Camp Layer` was the stored value and is now `Static`** (user request: "this
should be renamed to 'Static' layer. we need to rename it anywhere else we
still show Camp Layer"). It is DATA — the subcategory on every gear item — so
the rename is a migration and the vocabulary is unchanged in shape:

| Concern | Owner |
|---|---|
| The alias (`'camp layer'`/`'camp'` → `Static`) | `GearTaxonomy.SUBCATEGORY_ALIASES` — read by every display seam, the edit dialog, and BOTH migration halves, so the browser and the server cannot disagree |
| The canonical sub | the Clothing `subs` list (`Static`) — what the optimizer's sub pills, the edit dialog's pills, the closet chips and the pack's empty-sub chips all render |
| One-pass store migration (local) | `src/stores/appDataStore.mjs` `healGearSubcategories`, run inside `getGearList()`'s existing heal (dirty-detecting, shape-preserving, so a clean load never rewrites storage) |
| One-pass store migration (server) | `scripts/migrate-gear-vocabulary.mjs` (`npm run migrate:gear-vocabulary`) — dry run by default, `--apply` writes; rewrites `gear_items` fields AND the `sheets` Master Gear `category`/`subcategory` CELLS (an item add/edit writes both, so migrating one would drift the mirror) |
| A backpack's category (it is NOT an `Essentials > Pack` sub) | `GearTaxonomy.BACKPACK` — the one owner of key/label/icon/color/storage-id (`Backpack 🎒`), deliberately outside `ORDER` (§12a: the engine does not plan a Backpack *category*, though it now recommends the pack itself at every shape, sized to the trip). `isBackpackSubcategory` + `resolveCategory` relocate the legacy `Essentials 🧭>Pack` home (anchored, so a `Dog Pack` and a `Pack Liner` are not stolen), `GearPackCore._isCarryItem` asks the taxonomy so a pack stored under the canonical category IS a carry item, the pack files its carry row under Backpack rather than the catalog's Essentials entry, and the migration command above rewrites stored rows |
| The pre-rename item still reads right | the display seams normalize through the alias map: the pack's `_subCaption` (row captions, sub-section bucketing, the detail popover), `GearClosetPanel._subLabel`, the edit dialog's pill preselect |
| The pre-rename value still CLASSIFIES | `GearKit.layerFor`'s `static` tokens keep `camp` beside `static` (mirrored in `fixtures/gear-optimizer-engine.json5`), and the pack's `_layer()` keeps `sub.indexOf('camp')`, so an unmigrated item lands on the same layer it always did |

A half-migrated store is a supported state: both values resolve to the same
sub, the same layer and the same caption, which is why neither migration has to
block the app on the other.

**The shape gate lives in `suggestFor`, not in its callers.**
`suggestFor(catKey, bandKey, actKey, mode, shape, weather, opts)` returns `[]`
for any category the shape leaves out (`categoryInShape`), so no surface can
recommend a shelter on a day trip or a sleep system on a day hike by forgetting
a local `if`. The ONE opt-out is `opts.completeCatalog: true`, for a projection
that is not a trip at all — the optimizer's catalog browser with the simulator
off (`_catalogOpts()` returns it exactly then), which must keep listing the
whole catalog. A surface that passes it is stating "this is not trip advice".

---

## 6. Step 5 — hazard triggers: which ones are actually wired

The spec declares **17** triggers, and the question "which of these can change
what the optimizer tells you" now has a machine-checkable answer:
`weatherTriggers.triggerDispositions` in the fixture declares, per threshold,
whether it feeds the **ladder** (a required layer), the **catalog** (which
suggestion is offered), or the **advisory** surface only. `GearKit.tests.js`
enforces that every threshold and every recommendation trigger is declared,
and then verifies the declared effect against the engine — an `advisory`
declaration is verified *negatively*, by proving an extreme forecast changes
neither the required layers nor the catalog at any band.

| Threshold | `feeds` | Effect |
|---|---|---|
| `rain.advisoryMinPercent` (20%) | ladder | adds `shell` at any band |
| `wind.advisoryMinKmh` (15) | ladder | adds `shell` at any band, hot ones included |
| `rain.criticalMinPercent` (40%) | **catalog** | promotes the shell answer to the **Full Technical Shell**; required roles unchanged |
| `wind.criticalMinKmh` (30) | **catalog** | same promotion (`wind.advisory.shell`'s `pickNameBy`) |
| `thermal.hotTempC` (30 °C) | advisory | nothing — heat is already covered by the band (see below) |
| `thermal.advisoryLowFeelC` (10 °C) | advisory | picks the lighter end of the cold advice; the ladder is banded on the RAW temperature |
| `thermal.criticalLowFeelC` (0 °C) | advisory | picks the heavier end (Down over Fleece); no required role moves |
| `uv.sunscreenMinUvi` (6) | advisory | sunscreen advice; the sunscreen ROLE is unconditional |
| `insects.bugs.tempMinC` / `ticks.tempMinC` | advisory | seasonal repellent / tick advice |

`highlight.*` (5 rules) mark gear you already own; they change no requirement.

### The catalog promotion, in one paragraph

`weatherSeverity(raw)` answers *how bad*, where `normWeather` answers *what* —
a separate question on purpose, because the token (`rain`/`wind`/`snow`/
`clear`) is a shared vocabulary that every catalog `weather` array and both
surfaces already speak, and a `rain!` spelling would leak into all of them. It
reads the SAME fixture numbers (`rain.criticalMinPercent`,
`wind.criticalMinKmh`) and returns `clear` / `advisory` / `critical`. In
`suggestFor` it drives two flags: `severeOnly` (the Full Technical Shell — only
offered once critical) and `replaceOnSevere` (the Rain Shell and the
Windbreaker — retired once critical). The deep-cold **Softshell carries
neither**: it is its own bands' must-have, and a storm must not trade a wrong
pick for no pick.

Three consequences worth knowing:

- **A bare token carries no magnitude**, so the optimizer simulator's `rain`
  is always `advisory` — severe gear is offered, never forced, and only where
  a real forecast supplied a number. **The simulator can still say how bad the
  weather is** (user decision: "we already have the weather … so you are free
  to expand it"): its severity picks — 🌧️ Downpour, 💨 Gale, ⛈️ Storm — hand
  `suggestFor` the same `{rainPercent: 65}` / `{windKmh: 45}` a real forecast
  supplies, so the promotion is reachable there too, while
  `requiredLayersForMode` keeps reading the token `normWeather` resolves from
  that input (`_simWeatherInput` / `_simWeatherToken` in
  `GearOptimizerPanel.mjs`) — severity changes what is RECOMMENDED, never what
  is REQUIRED. The pack passes `{rainPercent, windKmh}`; the two agree
  completely at equal information (the cross-surface parity assertion in
  `GearKit.tests.js` compares the pack at the *advisory* number for exactly
  this reason).
- **Wind inherits its own rule at every band**: only the wind-specific answer
  is offered, so at critical wind the storm shell stands alone. Unchanged
  behaviour — the promotion took the slot the Windbreaker already held.
- **The compact card now asks `GK.suggestFor` too.** It used to walk the raw
  `SUGGEST` array with a private band/activity/shape filter and no weather
  filter at all, so a clear 30 °C day was offered a wind-only Windbreaker.

### Why heat needs no rule

At 30 °C clear the optimizer requires the same five roles as at 15–18 °C, and
that is correct: the roles are not items. `sun` is an **unconditional**
`Essentials` base role at *every* band, the `active` role resolves to the Sun
Hoody (band-rated `range8_12`–`gt18`) and the `acc` role to a sun hat. A heat
"requirement" could only ever be a second copy of what the band already asks
for. The same reasoning covers feels-like: the ladder bands the raw
temperature, and a wind-chilled afternoon is still an afternoon — the feel-like
thresholds choose between Down and Fleece in the advice, and the band already
asks for every cold role it is going to get.

If you ever *do* want "very hot" or a feel-like override in the ladder, that is
a spec change in `weatherTriggers` + `requiredLayersForBand` **and** a matching
`feeds:` flip in `triggerDispositions` — the pin test will refuse the code
change until the declaration moves with it.

Also note `normWeather` accepts a **structured forecast** as well as the
simulator's token: `{condition, rainPercent, windKmh}` resolves to
`clear`/`rain`/`snow`/`wind` through the fixture thresholds, and a bare
number is read as a rain percentage.

**The cold + light-rain rule, and why the token has to be handed down.**
Above 10% rain counts as rain at a low of ≤8 °C — the drizzle you cannot dry
out, and the case where a shell matters most. That rule needs the *numeric
low*, which only `strategyPlan` holds, so **`strategyPlan` hands the
requirement ladder the resolved token and the suggestion catalog the raw
value** (the catalog needs the raw numbers for `weatherSeverity`). Handing the
ladder the raw value instead made it re-normalize with no low in hand, and the
rule was then unreachable in *every* production path: a 15% rain at 3 °C
produced a requirement set byte-identical to a dry trip — no shell — while the
token printed beside it said `rain`. The dead window was 11–19% at ≤8 °C.
Both halves are now pinned, boundaries included (10% does not count, 11% does;
8 °C counts, 9 °C does not).

**A blank temperature is a missing reading.** `Number('')`, `Number('   ')` and
`Number(null)` are all `0` and all pass an `isNaN` test, so an empty
temperature field fell through to the coldest band and answered with a full
deep-winter kit — gloves, shell *and* static — for a trip nobody had entered a
temperature for. `undefined` and a non-numeric string already resolved to the
`range5_8` fallback, so every spelling of "we don't know" now agrees on that
one answer, and `strategyPlan` treats an empty low exactly like a missing one
(so a touched-and-cleared field is the same question as an untouched one). A
*real* 0 °C is still sub-zero; the fix is not "treat everything as unknown".

---

## 7. Step 6 — what fills a cell (the resolver)

`_resolveCell(catKey, layer, bandKey, activityKey)` answers one question for
one cell, and every surface reads that answer. Its precedence:

1. **Direct hit** — your own item matching band × activity. One best per
   layer: exact band+activity beats exact band beats wildcard, weight breaks
   ties (`_rankScore` + `_bestItem`).
2. **Wildcard** — an `any`-temperature item IS a hit at every band (that is
   what `any` means), and it counts as coverage everywhere. It is *drawn* only
   in the pinned "Any temperature" row, with one exception (a lighter wildcard
   sock is promoted into the band cell so the two never compete).
3. **Reuse** — see §9.
4. **Catalog suggestion** — the expert gap-fill, only when the closet has
   nothing for that layer. Filtered by mode (`strategies`), trip shape
   (`shapes` — an overnight-only entry stays out of a day projection), weather
   (`weather`/`preferWind` — in wind you get the windbreaker, not also a rain
   shell) and **owned-name** (never recommend back something you already own —
   matched case- and punctuation-insensitively).

Two deliberate separations:

- **Drawing ≠ covering.** A wildcard that is not redrawn still counts as
  coverage, so a cell can look empty while the row badge says "covered".
- **Risk ≠ blocking.** A warm-rated reuse still covers but is flagged ⚠️ and
  does NOT suppress the better suggestion beside it; only a *safe* reuse does.

---

## 8. Ultralight priority

Ultralight answers a different question — *"what is the lightest defensible
kit?"* — so it deliberately breaks two Recommended rules:

| | Recommended | Ultralight |
|---|---|---|
| Band matching | required, except a required-gap reuse | **band-agnostic** on a required layer (a warm-rated pick is allowed, then flagged) |
| Cross-activity borrow | never | **yes**, if temperature-compatible (and flagged as such — see below) |
| Per layer | 1 best hit, else the reuse chip | **1 lightest pick**, weight is the ranking |
| Sleep layer filled by Clothing | no | **yes** (sleep in your hiking clothes) |
| Off-band pick | offered as the reuse chip for a required gap | shown with a ⚠ risk badge and a red cell wash |
| Overnight `static` | added | **exempt** (the warm answer stays the day one) |
| Cook | as required | no stove, no winter fuel → cold-soak container |

The risk flag is the honesty mechanism: Ultralight never hides that its pick is
off-condition. **It also never says *which* way it is off** — that was a real
defect, and it is fixed at the engine rather than in the six tooltips that
repeated it. `GearKit.matchAxes(item, tempKey, actKey)` returns the two
verdicts separately (`{ temp, act, covers }`), and `matchForBandActivity` is
now exactly `matchAxes(...).covers`, so the filter and the explanation cannot
disagree. A band-agnostic pick from another *activity* (a Cycling Cap standing
in for a hiking layer) is a real, routine Ultralight answer — the table above
calls it "Cross-activity borrow: yes" — and it used to be announced with the
sentence *"the lightest option is rated for warmer temperatures"*, naming a
problem the item did not have while staying silent about the one it did.

Every surface that states the reason now reads the one decomposition and
interpolates a single per-axis phrase (`_riskAxes` → `_riskWhy` in
`GearOptimizerPanel.mjs`): the ultralight cell, the ⚠ badge, the chip's inline
suffix, the Recommended reuse cell, its required-layer badge, and the compact
card's row title. Adding a seventh is a new call into `_riskWhy`, not a seventh
hardcoded sentence. The Spanish states the reason as its own clause (`porque su
clasificación es…`) rather than a participle, because the same `{why}` lands
after a subject that is "opción" in one tooltip and "equipo" in another.

Note what is *not* claimed: `'both'` is currently unreachable from any caller,
and that is checked rather than assumed — `cellCands` admits on the activity,
Ultralight `reuse` and cross-category `xReuse` admit on the temperature, and
`reuse`/`sugs` in Recommended admit on a match that already covers. Every item
handed to the decomposition has passed at least one axis today. The branch
stays because a decomposition that cannot say "both" names whichever axis it
checks first — which is exactly how the wrong-axis tooltip shipped.

**The risk is only taken where the trip asks a question.** Both the band-
agnostic pick and the reuse chip are scoped to a layer the scenario REQUIRES
(weather and trip shape already folded into the requirement spec); an optional
column shows only what is rated for that band, so a 30 °C clear day leaves
Gloves / Static / Shell honestly empty instead of filling them with cold gear
(inventory that is band-appropriate still shows — that is the closet's answer,
not a recommendation). The same scope governs the catalog chip (§9): an
optional column is not offered a purchase either.

---

## 9. The off-closet answers — reuse and the purchase suggestion

"Reuse" means *you already own this; it is off-condition, not a purchase.*
The catalog chip beside it is the other half of the same offer: *you do not
own it, here is what to get.*

**One scope rule, both answers, both modes:** an off-closet answer is a **gap
filler for a layer the scenario requires** — or for a member of a required
any-of group — and nothing else. An optional column is inventory: a
band-appropriate item still shows, but neither an off-band stretch nor a
catalog chip is painted into it (user rules: *"reusable items can be only used
if the user has a required gap cell"*, and *"an optional layer offers neither
reuse nor a purchase suggestion"*). `_resolveCell` computes this once as
`scopeAdmits`, and every consumer reads it — the matrix cell, the compact card,
the coverage count, the column badges, the category rail and the pack
projection. There is **no preference and no toggle**: the retired `⋯` *"Reuse
items where possible"* switch is neither read nor written.

A catalog chip is not inventory. It is the offer to go and buy the role, so it
may not decorate a column the trip never asked about — that is exactly how an
optional column refilled itself the moment the reuse fill was scoped (the chip
the optional gloves column fell through to was counted by the category rail as
one more item on the table). The scope is the SCENARIO's, so weather admits a
layer too: cycling at 15–18 °C shows no shell chip in clear weather and the very
same `Cycling Windbreaker` the moment wind makes the shell required (pinned by
`10c-6`).

The one thing that is NOT a hole: the sleep clothing a warm band no longer
advises. `top` / `bottom` / `acc` are required from 2–5 °C down by the ladder
AND at every band by an OVERNIGHT trip's shape policy, so a night out is still
advised the warm Light Sleep Tee / Sleep Shorts / Sleep Mask — while a
day-shaped checklist, which plans no night, is not told to buy them (`6` / `6b`
in `panel-content.tests.js`).

Recommended and Ultralight then ask different questions *within* that scope:

- **Recommended** — *"do I own this layer at all, even off-band?"* An item of
  the **same activity** whose band rating misses this cell. Never a
  cross-activity borrow (that is how a cycling shell came to read as a hiking
  layer). The pack layer is excluded: a backpack is chosen by capacity, not by
  temperature.
- **Ultralight** — *"what is the lightest thing I own that works here?"* A
  temperature-compatible item from **another activity** (or `any`), plus the
  band-agnostic lightest pick on a required layer.

Because weather is part of the requirement spec, 30 °C **in the wind or rain**
still requires a shell and still gets its reuse chip; 30 °C clear does not.

A safe reuse **suppresses** the catalog suggestion for that layer (your gear is
the better answer); a risky one does not, and both are read AFTER the scope
above — so the two gates stay separate on purpose: the scope asks *"does this
trip ask for the layer?"*, the suppression asks *"is my own gear already the
better answer to it?"*. Collapsing them is how a warm-rated shell used to hide
the windbreaker advice.

**The projection consumers read the same pick the cell draws.** `_cellHtml` keeps
its recommended reuse (the dashed chip) and lets a safe one suppress the chip
beside it; `_tablePackItems` is the ONE projection the category rail's badge +
weight, the Pack Summary and the Ultralight ⇄ Recommended compare column all
read, and it must not re-ask that question — a required layer with no in-band
hit is answered by the owned off-band item, and only a RISKY reuse leaves room
for the catalog chip. It did re-ask it once (recommended dropped `reuse`
outright), so for an overnight trip at 14 °C the Camp layer the user's own Down
Parka covers was reported by the simulator as the NOT-IN-CLOSET
"Light Fleece / Grid Layer" — 4.35 kg with *and* without the parka — while the
Gear Pack listed the owned item: one weather, two answers (user report, *"we
need 1 source of truth"*). A surface that disagrees is the bug, not the engine;
this one is pinned and mutation-proved by
`src/panels/GearOptimizerPanel.recommended-reuse.tests.js`.

---

## 10. A worked trace — your 30 °C case

Inputs: Recommended, clear, day (simulator off), Walk, 30 °C.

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

Before the requirement scope, the same three cells were "filled" with
Light Gloves (rated 5–15 °C), a Fleece (2–12 °C) and a Softshell (below 5 °C)
— honest reuse answers to a question nobody asked — and the catalog chips were
never gated at all, so an optional column could refill with a purple
NOT-IN-CLOSET suggestion instead. The pins for this are `10c-3` (reuse) and
`10c-6` (the chip, with the wind A/B that proves the scope is alive) in
`src/panels/panel-content.tests.js`.

---

## 11. How to verify or change a rule

| To check/change | Look at |
|---|---|
| Bands, tiers, anyOf groups, mode policy | `LAYER_SETS` / `STRATEGY_CATEGORY_POLICY` / `STRATEGY_SHAPE_POLICY` in `GearKit.mjs`, mirrored by `fixtures/gear-optimizer-engine.json5` (`coverageModel`) |
| A hazard trigger's threshold or wiring | `weatherTriggers` in the fixture; who reads it (table in §6) |
| What fills a cell | `_resolveCell` + `_reuseInfo` in the panel |
| Anything a surface displays | surfaces read the resolver; if a display disagrees, the bug is in that surface, not the engine |
| What the rail badge/weight, the Pack Summary and the compare column PROJECT (as opposed to what a cell draws) | `_tablePackItems` — it must keep the recommended pick `_cellHtml` draws (hit > owned off-band reuse > catalog chip, and a SAFE reuse suppresses the chip); `GearOptimizerPanel.recommended-reuse.tests.js` pins it two-sided and is mutation-proved with `node .freebuff/gop-recommended-reuse.mjs --mutant <out>` |
| The pack's role vocabulary (`_layer`) | it mirrors `GearKit.layerFor`: keywords match the SUB half of the stored `Category>Sub` (the whole token let the *category* decide the role, so every kitchen item read as `cookware` and a sleep tee as `bag`); `GearPackCore.tests.js` pins 31 canonical cases + the 2 declared divergences |
| Spec ↔ engine drift | `GearKit.tests.js` |
| Tier + trigger per requirement (`recommended`/`optional`, §5b) | `GearKit.TIER` + `tierForReason` + `reasons`/`tiers` in `GearKit.mjs`; pins in `GearKit.tests.js` and `GearPackCore.tests.js` |
| A layer NAME a surface shows (§5c) | `LAYER_LABELS` / `layerLabel` — never a hand-rolled caption |
| Whether a category belongs to this trip's shape (§5c) | `categoryInShape` + the first line of `suggestFor`; `opts.completeCatalog` is the only opt-out |
| Pack ⇄ optimizer drift under the SAME conditions | `GearPackCore.tests.js` (band × weather × shape × mode grid: every pack row is a plan entry, every required layer gets a row) and the mounted-panel group in `panel-content.tests.js` |
| The requirement scope, the weather exception, ultralight's exemption, the empty optional column | `10c-3` / `10c-4` in `panel-content.tests.js` |
| The scope reaching the CATALOG chip (optional column offers no purchase) | `10c-6` — one cell (17 °C cycling), clear vs wind, one catalog entry |
| Any surface naming something the engine does not recommend — the CLASS, not an instance | `npm run audit:gear-parity` (`scripts/audit-gear-parity.mjs`; in `check:all`/`check:gates`, self-test `scripts/audit-gear-parity.tests.js`, CI through `npm test` discovery). It mounts the real panel and the pack's own detector over 7 categories × 2 shapes × every band × clear/rain/wind + the simulator's three severity picks (downpour/gale/storm) × recommended/ultralight — 1386 scenarios, and the severity picks are compared against the plan for the STRUCTURED input the simulator hands the catalog while the layer half reads the token the ladder keeps — fails on a name outside `strategyPlan` for that surface's OWN input; the layer half splits by category: MATRIX categories (Clothing, Companion, Sleep) against the requirement spec (`layerAdmitted`), KIT categories (Shelter, Cook & Hydration, Essentials, Other) against the engine's strategy projection (`kitProjectionFor` → `selectStrategyItems`, so a footprint/groundsheet/food chip is proven recommended), and the pack's rows stay name-compared (`_layer.cls` is a presentation mapping): §13 |
| The two surfaces naming the SAME item for the same weather — one source of truth, not two inhabitants of it | the SIBLING half of `npm run audit:gear-parity`: each scenario mounts the pack's own mandatory detector beside the mounted panel and requires every row the pack PACKS because the user OWNS it (`_recChecklistName`) to be named by the simulator's own summary for that same input. Recommended-only (the pack's detector has no mode input) and it fails on the OWNED class only — a catalog-pick difference is reported (`pickDiffs`), because the detector picks one item per layer by its own rule and the widget then projects its rows through `selectStrategyItems` (§13). Mutation-proved: with the retired projection restored it misses 12 of the 18 owned rows. The user report that produced it: a Recommended pack listed the user's own Down Parka at 14 °C overnight while the simulator named the catalog pick `Light Fleece / Grid Layer` for the same weather |
| Sleep clothing: ladder from 2–5 °C down, all three at every band overnight | `6` / `6b` in `panel-content.tests.js`; `STRATEGY_SHAPE_POLICY` in `GearKit.mjs` |
| The category rail's counter + weight (what "everything on the table" totals) | `_railViewItems` / `_catRailHtml` in the panel; `2c` in `panel-content.tests.js` — pinned as RELATIONS against the test's own closet (Manual = that closet exactly; each wider mode grows it; Ultralight stays lighter; a RAIN requirement grows it again; a live switch re-projects and switching back restores), never as a hardcoded total, which is a number that outlives the rule it describes |
| Water/food rates, the length floor, the no-double-count rule, the derived pack | `GearKit.consumableLoad`; `7c` / `7d` in `panel-content.tests.js`; §12 |

Every behavioural pin in `10c-3`/`10c-4` is **mutation-tested** — each one has
a known mutation that must turn it red. A new rule should arrive the same way:
a fixture the engine mirrors, a test that fails without it, and a mutation that
proves the test noticed.

---

## 12. Water, food and the pack: what the engine does NOT plan, and does state

### 12a. `Backpack` is not a planned *category* — but the pack IS recommended, sized to the trip

**This decision was overturned on 2026-09-30. The original reasoning is kept below
because the part that was right is still load-bearing, and the part that was wrong
is the useful part to remember.**

`strategyPlan` plans seven categories and **Backpack is not one of them**, so a
30 L and a 65 L pack produce byte-identical gear recommendations. That part is
still true and still deliberate: which gear you carry is a different question
from how big the bag is, and silently swapping your kit because your pack is
small would be a worse answer than no answer. **The pack's size still changes no
gear recommendation.**

What was wrong was the other half. The carry layer was catalogued as ONE entry
gated `shapes: ['overnight']`, so the question "how big is the bag" was answered
by removing the bag from a day trip's list *entirely* — and a day trip still
needs somewhere to put its water, shell and lunch. The pack's Backpack group
rendered `0 items` with a bare `✚ Add gear` and no reason why
(user: *"we should have a backpack recommended, at the very least a small
one"*). The original reasoning answered a question nobody asked — *should a day
trip's gear change with its pack?* — by declining to answer the one it was asked:
*does a day trip need a bag?*

So the gate is now a **size** gate with an answer per shape. Two entries on the
same `carry` layer in `SUGGEST`:

| Shape | Entry | Weight |
|---|---|---|
| `day` | `Daypack 20–25 L` | 450 g |
| `overnight` (and `multi`, which inherits it) | `Backpack 45–65 L` | 1100 g |

Both live in the catalog, beside the other shape gates, because that is where the
codebase deliberately put this one (the Gear Pack used to re-decide it by hand
while the optimizer decided nothing). The pack's existing **one-row-per-layer
dedupe** then admits exactly one of them, so this needs no new gating code and
cannot produce two pack rows. The capacity band in the row's reason follows the
trip length as it always did: 20–40 L for a night, 40–70 L for a week, and a
20–25 L daypack for a day — the wording is shape-aware too, because the reason
was hardcoded `Overnight …` and a daypack row labelled "Overnight" is copy
contradicting the row it describes.

Two seams the change exposed, both fixed here:

- **`carry` was the one layer with no `TYPICAL_LAYER_WEIGHTS` entry**, so a
  recommended pack rendered at **0 g** — reachable before only on an overnight
  trip, and a visible lie on every day trip once the row existed. The
  recommendation row now carries the catalog's own grams and that table is the
  fallback only where it has no entry, so the daypack reads 450 g and the
  overnight pack 1100 g.
- **`_isCarryItem` did not recognise a pack stored under the canonical Backpack
  category.** A backpack the app itself filed away stores
  `category: 'Backpack 🎒'` and is named for its model (`Kestrel 28`), so it
  matched neither the name heuristic (`pack`/`backpack`) nor a sub heuristic —
  it was not a carry item at all. The capacity advisory ignored the pack the
  user owns, and the missing-scan claimed NOT-IN-CLOSET for it; the second
  became routine the moment a pack was recommended at every shape. It now asks
  the **taxonomy** (the one owner of the Backpack key) rather than the name, so
  a `Dog Pack` and a `Pack Liner` are still not stolen.

The load the panel derives is still **stated against a pack**, because a
number with nothing to check it against is not actionable. `_simRecommendedPack(loadG, estVolL)`
picks, from the closet's backpacks that declare *both* bounds:

- the **smallest pack that FITS** (least overkill is the recommendation), and
- when nothing fits, the **least-over** one, measured in grams on both axes
  (volume at the documented 100 g/L), so the warning names the mildest true
  thing rather than the worst bag in the closet.

It is **derived** — there is no `td_gop_pack` key to read or write, and closet
order cannot change the answer. With no pack in the closet there is no line at
all: the answer would be about the closet, not the trip. The good case is the
green `sim-cap-ok` line, `🎒 Pack for this trip: <name> — X kg · ~Y L of N L`,
and the overflow case keeps the existing `sim-cap-warn`.

### 12b. Consumables are a REQUIREMENT, scaled by trip length

`GearKit.consumableLoad({ tempC | tempKey, shape, days })` is the one owner of
the water and food figures, mirrored by `consumableModel` in
`fixtures/gear-optimizer-engine.json5` and drift-pinned by `GearKit.tests.js`:

| Axis | Rule |
|---|---|
| Water | 2 L/day below 2 °C, 2.5 L at 2–5 °C, 3 L at 5–12 °C, 3.5 L at 12–18 °C, 4 L above 18 °C; unknown band falls back to 3 L |
| Food | 800 g/day, flat — heat does not raise calories |
| Length | the trip DRAFT's `durationDays`, floored at 1; an `overnight` shape floors it at **2** (a night out is two days of carrying) and `multi` at **3** |
| Volume | the raw litres, so the panel can show "3.5 L of water" rather than only grams |

This replaced a flat 500 g (day) / 1200 g (overnight) lump that ignored length
for two of the three shapes.

### 12c. The no-double-count rule, and why a bottle is not a consumable

The consumer (`_simConsumables` in the panel) applies the rule that made the old
model wrong, and the double count was real: a flat lump was added **on top of**
the closet's own food weights, so one 120 g meal was counted twice and every
pack total, capacity warning and Ultralight comparison was inflated by it.

- **Water is always the requirement.** No closet item provides water mass.
- **Food is the GREATER of the requirement and the food you own.** Taking the
  max makes the double count structurally impossible rather than merely
  avoided, and it keeps the honest case: a 3 kg ration is 3 kg on your back
  whatever the arithmetic prefers.
- **A bottle is a vessel, not a consumable.** It is carried as gear at its own
  weight, and the water it would hold is the requirement above. Its layer
  (`Cook & Hydration > bottle`) therefore stays in the packed bucket, and the
  catalog's own `Collapsible Bottle` suggestion is simply displaced when you own
  one.

Pins: `7c` in `panel-content.tests.js` (length moves the figure, a second meal
adds nothing, a heavy ration does, two bottles differ by exactly their weight
difference and never by the water figure) and the consumables group in
`GearKit.tests.js`.

With no `GearKit` loaded the panel falls back to the same rates (3 L + 800 g a
day, 2 days for a night out) and `console.warn`s **once** — a zero-consumable
pack total would look like a precise answer.

---

## 13. Known gaps (so they are decisions, not surprises)

Everything on the original list of this section is now closed or pinned:

1. ~~**No heat requirement**~~ — **closed as a decision.** 30 °C needs the
   same five *roles* as 16 °C because sun protection is an unconditional
   `Essentials` role and the band already rates the sun hoody and sun hat;
   `hotTempC` is declared `advisory` and `GearKit.tests.js` proves an extreme
   heat forecast changes neither the ladder nor the catalog (§6).
2. ~~**Critical rain/wind unused**~~ — **closed.** 40% / 30 km/h now promote
   the shell *answer* to the Full Technical Shell (`weatherSeverity`), with the
   required roles deliberately unchanged.
3. ~~**Feels-like never reaches the ladder**~~ — **closed as a decision**: the
   ladder bands the raw temperature on purpose, declared `advisory` and
   verified inert.
4. **UV and insect triggers never add layers** — by design, declared, pinned.
5. ~~**The compact card ignored `anyOf` alternatives**~~ — **closed.** A group
   member speaks only when the WHOLE group is unsatisfied, and then one row
   names every alternative (`_altGroupState`). Shelter's tent/tarp/bivy is the
   only group in the model today and it is a kit category, so the contract is
   pinned for the first non-kit category that grows one.
6. ~~**No pin that every trigger is wired or declared**~~ — **closed**:
   `weatherTriggers.triggerDispositions` + the `GearKit.tests.js` gate, in both
   directions, behaviourally for `ladder`/`catalog` and negatively for
   `advisory`.
7. ~~**The shape axis's degraded mirror is unpinned**~~ — **closed.** The
   fallback is deleted, not documented. `_requiredLayers` delegates the WHOLE
   spec to `GK.requiredLayersForMode(catKey, tempKey, weather, mode, shape)`,
   which already carries the base ladder, the weather overrides and the
   trip-shape adds; the panel's local copies of the weather and shape tables
   (`SHAPE_FALLBACK`, the `req.push('shell'|'gloves'|…)` block) are gone, so
   there is no second implementation left to drift. With no engine at all the
   panel now returns an EMPTY spec and warns once — ignorance rather than an
   unverifiable ladder, and every caller already renders an empty spec as “no
   requirement”. A broken `GearKit` load is not a supported mode: the panel
   still loads (no module-scope throw, pinned by `panel-content.tests.js` via
   the harness’s `__omitGearKit` opt-out) but the taxonomy it renders *is*
   GearKit, so the contract is enforced statically rather than by a render.

8. ~~**The pack's strategy mode wore an action's label.**~~ — **closed**
   (§16). The segment said `✨ Recommended` while performing a filter, and
   the pack's own row 2 already stated the mode once. The state is now stated
   once, the choices moved behind a card-local `⋯` popover, and the apply
   verb the user was reaching for became a real, revertible action. Nothing
   about `strategyPlan` or the three plans changed — the defect was the
   surface, not the engine.

Still open, and deliberately so:

- ~~**A day fastpack still required a stove.**~~ — **closed** (§15). The
  no-cook rule existed only on the MODE axis, so a day hiker in Recommended was
  told to carry a stove. `day` now trims `stove` + `winter-fuel` + `cookware`
  and keeps `filter`/`bottle`, on every activity — the trip that cooks is a
  night out, and `overnight` declares no trim, so nothing is deleted.
  The engine had no way to express a per-role shape trim at all (`excludeLayers`
  was a mode-table key, so writing it on the shape table was a silent no-op —
  found by mutation), so `requiredLayersForMode` learned to read the shape table
  and `suggestFor` reads the same declared rule through one helper, which is
  what keeps the requirement and the catalog from disagreeing about the same
  trip. The one gap this leaves is in §15.6: nothing reports a required role
  that the CATALOG has no row for, which is a completeness question, not the
  containment question `audit:gear-parity` asks.
- **The shape axis has no per-night duration.** `multi` is now a real shape and
  it IS longer (`minDaysByShape.multi` floors the consumables at three days, so
  the simulator's Pack Weight card answers a Multi-Day Trek differently from an
  Overnight), and the app already derives a night count
  (`GearPackCore._nightsTxt` feeds the trigger strip's `nightsText`) — but the
  CLOTHING list is still the same for a 1-night and a 6-night trip. The agreed
  direction — 1 night unchanged, 2 nights rotate the `socks` and `active`
  layers, 3+ nights a rotation/wash plan for the same two (sleep clothing
  untouched) — is written up, with the blockers and the sequencing, in
  `proposal/multiday-clothing-quantities.md`. Nothing ships from it yet; the
  binding constraints are that the catalog has one pick per layer (and the warm
  `active` pick is a Sun Hoody, not something you rotate) and the checklist
  keys rows by item name, so a second unit is a storage change, not a copy
  change.
- ~~**The optimizer simulator cannot express severity.**~~ — **closed** (user
  decision, above). The weather control now offers the three severity picks
  beside the classic tokens; the persisted `td_gop_weather` key is part of the
  contract (an unknown value is dropped at load and renders Clear rather than
  an option-less label). The parity gate sweeps them as first-class scenarios:
  the panel axis hands the catalog the STRUCTURED input and the layer half
  reads the token the ladder kept, so a severity pick that escalated a
  requirement would fail, not just look different. What the gate still
  REPORTS (never fails, scoped to the classic picks) is the scenarios where a
  bare token's advisory answer differs from the pack's forecast magnitude —
  that is the documented engine contract at the top of §5c, not a surface
  defect, and it stays visible as a count (95 today).
- ~~**The parity gate does not layer-check kit roles.**~~ — **closed.** A kit
  card is a SYSTEM projection, and the gate now checks it as one: every kit
  chip must be a pair (`name`, `layer`) that `selectStrategyItems` actually
  picks for that input — one item per layer, the shelter-system condition, the
  winter-fuel band rule — re-run through the engine's own two calls
  (`kitProjectionFor`: the plan's suggestions → `selectStrategyItems`), never
  a copy of the panel's policy. That is exactly the half the ladder could not
  answer: `Tent Footprint [ground]` and `Groundsheet [ground]` are
  recommendations (Shelter's spec requires `stakes`/`ground` plus an anyOf
  shelter system), `food` is a CONSUMABLE the plan states through
  `consumableLoad`, and failing those chips against `layerAdmitted` would fail
  the engine's own answer — so the ladder half stays matrix-only (Clothing,
  Companion, Sleep) and the pack's kit rows stay name-compared (its `_layer.cls`
  is a presentation mapping, pinned by `GearPackCore.tests.js`).
  Mutation-proved (`.freebuff/kit-projection-mutation.cjs`): with the panel's
  `selectStrategyItems` filter removed, **96 of 528 kit scenarios report — and
  the name-half reports zero on that same mutant**, because every one of those
  chips IS in the plan by name (the `Multi-tool` that rides beside the selected
  `Pack Liner` is the example). The anti-no-op floor now also refuses a sweep
  whose kit half never ran.
- **A per-layer pick the pack's detector would pack and the simulator names
  differently is REPORTED, never failed — and the OWNED class beside it is
  failed.** The distinction is the detector's own selection rule: it picks one
  item per layer from `SUGGEST` for the trip it was handed, while the widget
  projects its rows through `selectStrategyItems` before it paints, so a raw
  detector row and a simulated cell can legitimately name different catalog
  items (252 such picks today; `acc` is the clearest — the detector reaches for
  `Warm Beanie` where the engine's projection answers `Buff`). What may NOT
  differ is an item the user OWNS, because that is the reported bug class: a
  Recommended pack listed the user's own **Down Parka** at 14 °C overnight
  while the simulator's own summary named the catalog pick `Light Fleece /
  Grid Layer` — one weather, two answers. The owned half is a hard failure
  (`_recChecklistName` — the name a recommendation row actually packs under),
  and it is Recommended-only because the pack's detector has no mode input. Do
  not close the reported count by teaching the pack the engine's pick policy:
  the detector's rule is the pack's own subject, and the pack's rows being
  owned-first is what the parity half now protects.
- **The pack's projections take the trip's SHAPE and the trip's ACTIVITY, and
  nothing wider.** `selectStrategyItems` accepts `shape` and skips a role the
  trip's shape removes (`shapeTrimmedLayers`), so a day trip's owned stove and
  cookware are not re-selected as recommendations the ladder (`requiredLayersForMode`)
  and the catalog (`suggestFor`) both dropped; an ABSENT shape stays NO TRIP,
  not a day trip, so a caller with nothing to project is unchanged. The stand-in
  a missing row attaches to an owned item is gated by the ACTIVITY axis alone
  (`matchForActivity`, new beside `matchForBandActivity`): an item rated for
  another activity is never this trip's answer (a cold, cycling-rated bottom was
  offered as a walking day trip's bottom layer — user report), while an off-BAND
  item of the right activity is the optimizer's own risky reuse and stays the
  stand-in — the owned half above compares the two surfaces on exactly those
  rows, so widening this gate to band × activity shrinks the sweep's sample
  (72 → 24 owned rows) and fails its anti-no-op floor.
- **`_shapeOk` still has a no-GearKit mirror** (the `shapes` field on a
  suggestion), for the same structural reason and deliberately left alone: it
  mirrors a FIELD the catalog already carries rather than re-deriving a policy
  table, so the two answers cannot diverge in the way the requirement mirror
  could.
- **Two categories hide a real requirement, one hides a real axis, and `all` is
  labelled two ways on one screen.** `isKit` sends Shelter and Cook &
  Hydration to card rendering although both carry a ≤ 1 °C tier (`ground`,
  `winter-fuel`); `_categoryHasActivities` removes Companion's activity picker
  although its suggestions do vary by activity; and `actLabel` reads
  `_activeAct === 'all'` as "All Activities" in the simulator pill (`:3437`) and
  as "Hiking" in the pack summary (`:4586`). The fix is one engine-owned axis
  profile, written up with the measured table and the open decisions in **§14**.
- **A day fastpack still carries a stove, and the rule that would drop it lives
  on the wrong axis.** `day` excludes the Sleep and Shelter *categories* but
  cannot drop a role inside a category it keeps, so Cook & Hydration still
  requires `stove` on a day trip. The no-cook rule already exists —
  `STRATEGY_CATEGORY_POLICY.ultralight` drops `stove` + `winter-fuel` for both
  shapes — so it is attached to *how light you want to go* rather than to *what
  kind of trip this is*. The engine has no optional-role concept, so a trim is
  a deletion, not a demotion: measured, dropping `stove` on `day` makes it
  unreachable for every day trip. The measured shape tables and the three
  options are in **§15**.
- **The rail/column badge counts what the mode can display**, so a wide fill
  inflates it; that is intended ("everything on the table under this mode") —
  with the requirement scope as the one limit on "wide": an optional column
  contributes neither a reuse nor a catalog chip, so the badge totals the
  required-layer fills only. It is still a union across every band (the sides
  of the matrix a wide fill can actually reach), never the raw closet.

---

## 14. The per-category axis profile (spec — not yet implemented)

> **Status: awaiting sign-off.** Nothing in this section ships as written. The
> table is measured (`node scripts/gear-axis-profile.mjs`), every defect below
> is read out of the source, and the open decisions in §14.6 need answers
> before the panel is touched.

### 14.1 Why: two hand-kept lists, and both are wrong

"Which axes does this category have?" is answered **twice**, by two different
lists, and neither matches the engine:

- `GearKit.isKit` → `Shelter`, `Cook & Hydration`, `Essentials`, `Other` are
  "kit", and the panel renders them as cards with no coverage cells
  (`_fullHtml`, `_coverageParts`, `_matrixDigest`).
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
| Clothing | matrix | 5 | ≤ 4 °C → gloves; ≤ 1 °C → shell + static | — | **yes** | **yes** | **yes** |
| Sleep | matrix | 2 | ≤ 2 °C → top + bottom; ≤ 0 °C → acc | — | **yes** | no | no |
| Shelter | kit | 1 | ≤ 1 °C → ground | 1 | **yes** | no | no |
| Cook & Hydration | kit | 4 | ≤ 1 °C → winter-fuel | — | **yes** | no | no |
| Essentials | kit | 5 | — | — | no | no | no |
| Companion | matrix | 1 | ≤ 1 °C → dog-sleep | — | **yes** | no | **yes** |
| Other | kit | 1 | — | — | no | no | no |

**The static/dynamic agreement is the contract.** `--check` derives every axis
twice — read off the declared tables, and measured by calling the engine — and
exits 1 if they ever disagree. That is what makes this table checkable rather
than a claim: a category whose tier is edited into meaninglessness fails here
instead of leaving a stale row in a document.

### 14.3 The four defects, with evidence

**D1 — WITHDRAWN. Not a defect.** This said `isKit` sends Shelter and Cook &
Hydration to card rendering while both carry a **≤ 1 °C tier** (`ground`,
`winter-fuel`), so a cold trip required two roles the card list "has no row to
show them in". It was reasoned from the tables, not measured, and it is false:
both roles render. A 0 °C overnight trip produces the Shelter cards *Tent,
Ground, Stakes* and the Cook cards *Stove, Winter Fuel, Cookware,
Filter, Bottle, Food*, and a 20 °C one correctly drops Winter Fuel — the band
condition the tier declares, and the only thing the claim was really about.
`panel-content.tests.js` 10e now pins all of it against the real rendered
panel.

The mistake is worth keeping: the claim read `isKit` against the tier count and
concluded that a category which *has* tiers *cannot show* them. Those are
unrelated — a card renders one box per COLUMN, and both columns exist
(`Groundsheet` → `ground`, `Winter Fuel` → `winter-fuel`). The engine's own
projection and the panel were never in conflict, which is also why the
gear-parity gate, which checks exactly that projection, never reported it.

What survives is real but smaller, and it is now §15.6: a required role is
"invisible" only if the CATALOG has no row for it, and the parity audit is the
place that would say so.

**D2 — the activity picker removed is the one that mattered.** Measured:
Companion has **3 of 6** catalog rows pinned to specific activities and its
suggestions *do* vary (`actVaries: yes`); Sleep's do not, and Essentials' do not
despite the picker being kept. So the current gate removes a live axis and
preserves a dead one.

**D3 — one state, two labels, same screen.** `actLabel` is computed twice from
the same `_activeAct`:
- the simulator pill (`:3437`) → `_activeAct === 'all' ? 'All Activities' : …`
- the pack summary / coverage bar (`:4586`) → `_activeAct === 'all' ? 'Hiking' : …`

With `all` selected — the default, and what a category change leaves behind —
the pill reads "All Activities" while the summary beside it reads "Hiking". One
of those is a lie about the user's own filter, and it is the honest-looking one
that is wrong (`all` means every activity).

**D4 — `day` is the no-information default, not a user assertion.**
`_simShape()` returns `day` whenever the simulator is **off**, and `_tripStyle()`
agrees. So `day` means both "the user picked Day Fastpack" and "we know
nothing". Any rule bound to `day` changes the default projection for everyone.
This is recorded here because the profile work invites exactly that mistake.

### 14.4 What the profile replaces

One declaration, owned by the engine, replacing `isKit`'s rendering role and
`_categoryHasActivities`:

```js
GearKit.categoryAxisProfile(catKey) // → { baseRoles, tempTiers, tierTriggers,
                                      //     anyOf, actVaries, weatherVaries }
```

`isKit` stays — it is the parity gate's projection contract (§13) and the kit
half's name-comparison depends on it. What retires is its use as a *rendering*
switch, and the deletion of `_categoryHasActivities`.

### 14.5 What the panel does with it

- **Rows everywhere, honest content.** One row component for all seven
  categories. A row may carry no coverage cells; it then states why ("always
  carried"). Shelter and Cook keep their tier line ("adds a groundsheet below
  1 °C") instead of being flattened. No cards-vs-rows fork.
- **The rail states the profile** (a `2 tiers` / `1 tier` / `any` marker) so the
  simplification is a declared property, not a surprise found after clicking.
- **The simulator stops lying**: one `actLabel` for one `_activeAct`, and for a
  category with no activity axis the pill *says* so rather than showing a label
  that disagrees with the summary.
- **Companion gets its activity picker back**; Sleep keeps the flat treatment.

### 14.6 Open decisions (need an answer before implementation)

1. **Where does the no-cook rule live?** `STRATEGY_CATEGORY_POLICY.ultralight`
   already excludes `stove` + `winter-fuel` for Cook & Hydration and
   substitutes a cold-soak jar. A Day Fastpack wants the same trim on the
   *shape* axis. Binding it to `day` is cheapest and is **wrong** (D4). Options:
   a distinct shape, or point users at Ultralight. Separately: `filter` and
   `bottle` must be kept — water is not what a fastpacker drops — and food is
   already a consumable (§12b), not a layer.
2. **Does the rail marker ship, or only the row treatment?** The marker is the
   difference between a stated property and a discovered one.
3. **Is the rain→tarp rule in scope here?** It is not a profile question:
   `shelterSystemForBand(tempKey, mode)` takes no weather, so no weather→shelter
   rule exists at all. The valuable form is *"a rainy night prefers the tarp over
   the tent"* (an **overnight** gap). A day-fastpack tarp is a rest-stop
   contingency, cannot live in Shelter (excluded for `day`; and it would
   collide with the `shelter-system` max-1 group), and its low-risk home is
   already there — a weather-scoped `SUGGEST` entry via `suggestMatchesWeather`.
   Recommend keeping it out of this change.

### 14.7 Consequence for the parity gate

`audit:gear-parity` is built on the current split: the ladder half is
matrix-only, the kit half is a name-compared `kitProjectionFor` re-run through
`selectStrategyItems`. The argument for extending it was D1 — a Shelter
groundsheet is in the plan by name, so the kit half would pass while the UI
could not show it.

**D1 did not survive measurement (§14.3), so the extension is not justified
yet.** The half is not blind in the way the argument claimed: it checks a
*pair* (`name\u0000layer`), and a role the panel cannot render is a role the
panel never names, so it would be reported as a leak rather than pass quietly.

The gap that is real is narrower and worth stating so it is not rediscovered as
a blind spot: the kit half proves a chip is *inside* the projection, never that
the projection is *complete*. A required layer with no catalog row and no owned
item would be a requirement no surface can fill, and nothing reports it. That is
a completeness question, not a containment one, and it belongs to a gate that
asks it — not to this one, which is about two surfaces disagreeing.

---

## 15. The trip-shape axis (shipped)

> **Status: shipped.** The day shape trims the whole kitchen — stove, winter fuel
> and cookware — on every activity, so a day fastpack carries no kitchen at all
> while keeping its water kit (§15.3). Every table below is measured by
> `node scripts/gear-axis-profile.mjs --shapes` and pinned verbatim by
> `scripts/gear-axis-profile.tests.js`, so a change to the engine that moved
> these answers would fail the spec rather than leave it lying. §15.5 records
> the five decisions that produced it and §15.6 the one gap that is left.

### 15.1 Two shapes, and a third that used not to be one

`normTripShape` returns one of `day`, `overnight` or `multi`. Every unknown or
absent value folds to `day`, so **"not overnight" already *is* the day
fastpack**, and the drawer's own copy says so (`styleDescDay`: *"No sleep/
shelter or kitchen — water kit included"*). A `fastpack` shape would be a third
name for a value the engine already computes; the thing that is actually
missing is a **per-layer trim**, which is a different change.

What `day` excludes is whole **categories** — Sleep and Shelter — via
`STRATEGY_SHAPE_POLICY.day`, and it now also drops a **role inside a category it
keeps**: the stove (§15.3). Before this section shipped, the shape axis could
only do the first, and that is why "day fastpack" still meant "day fastpack with
a stove" for anyone not already in Ultralight.

`multi` is the third answer, and it was **not one** until this was found from
the UI: the picker has always offered *Multi-Day Trek* and describes it as
*"Extra food & fuel for longer routes"*, but `normTripShape` folded `multi` into
`overnight` at the top of the function. So the two shared every layer, every
`minDaysByShape` row, and every gram of food, and the simulator's **Pack Weight &
Breakdown** card answered a multi-day trek with a total byte-identical to a
night out — at *every* temperature, not just one. The fixture had declared
`minDaysByShape.multi` since it was written: a key the normaliser could never
produce.

It is now separated by exactly one thing, **length**, because that is the only
thing that is genuinely different about it:

| | gear | length floor |
|---|---|---|
| `day` | the fastpack (no Sleep, no Shelter, no stove) | 1 day |
| `overnight` | + `static`, sleep `top`/`bottom`/`acc`, `ground` | 2 days |
| `multi` | **inherits** `overnight`'s rows, declared as `multi: { $inherits: 'overnight' }` | 3 days |

The inheritance is the point. Copying the rows would have made `multi` a second
answer to a question `overnight` already answers, free to drift from it. With
`$inherits`, every **gear** question — the ladder, the category gate, the
catalog shape filter — resolves through `baseTripShape()` and cannot tell the
two apart, while `consumableLoad` reads the *exact* shape and is the single
place `multi` earns its own number.

That resolution is also what keeps the catalog honest. Two entries declare
`shapes: ['overnight']` (the carry layer and the static layer); had `multi`
stopped at `normTripShape`, a multi-day trek would have silently lost both.

### 15.2 The measured shape table

`node scripts/gear-axis-profile.mjs --shapes`, 15 °C dry, Recommended:

| Category | day: in shape? | overnight: in shape? | day: required (Recommended) | overnight: required (Recommended) |
| --- | --- | --- | --- | --- |
| Clothing | yes | yes | active, bottom, shoes, socks, acc | active, bottom, shoes, socks, acc, static |
| Companion | yes | yes | dog | dog |
| Sleep | **no** | yes | — | pad, bag, top, bottom, acc |
| Shelter | **no** | yes | — | stakes, ground |
| Cook & Hydration | yes | yes | filter, bottle | stove, cookware, filter, bottle |
| Essentials | yes | yes | nav, first, sun, repair | nav, first, light, sun, repair |
| Other | yes | yes | Other | Other |

**The day kitchen is the row that changed.** A day trip no longer requires a
stove. The no-cook rule used to exist only on the MODE axis — Ultralight dropped
`stove` + `winter-fuel` and nothing else did — so a day hiker in Recommended was
told to carry a stove, and the rule sat on the axis of "how light do I want to
go" rather than "what kind of trip is this". `cookware`, `filter` and `bottle`
are untouched: a pot is small and a day out uses it for hot water, water is not
what a fastpacker drops, and food was already a consumable scaled by trip length
(§12b) rather than a layer.

**The Essentials row changed too, one column over.** `light` (Headlamp) was
required at every shape and every band, including a day fastpack (user: "this is
added (as a recommendation) only if its an overnight trip"), and it is now the
day shape's fourth trim beside the kitchen's two roles.

It is a TRIM (`day: { Essentials: { excludeLayers: ['light'] } }`) rather than
an `overnight: { Essentials: { addLayers: ['light'] } }` on purpose, and the
reason is the trap in the shape table: **an `addLayers` entry is skipped in
Ultralight** (the exemption above), so the add spelling says "a night out adds
the headlamp" and delivers "a night out adds the headlamp UNLESS you picked
Ultralight" — it would have removed the headlamp from an Ultralight night out,
which is not what was asked for and not what a 60 g safety item is worth. The
trim runs on every mode, so the only trip that loses it is the one with no night
in it (asserted per mode in `GearKit.tests.js`). Three consequences:

- **The catalog row carries the same gate** (`shapes: ['overnight']`), because
the ladder alone still left the DAY projection's suggestions naming one — the
leak the Backpack row is gated against. Ladder and catalog, one shape policy.
- **The kit card follows the plan, not the closet.** The kit's card list walks
the category's LAYER COLUMNS and showed a card whenever the closet had an item
in one, so an owned headlamp kept its day card after the engine stopped asking
for it. Cards are now inside the same requirement scope the matrix cells use
(`req` + required any-of groups, with `suggestFor` supplying the gap-fill half),
and only WITH the simulator on — with it off there is no trip to project and
this view is a whole-catalog checklist by name.
- **The day trip now SAYS it.** `Essentials: Headlamp` is one of the pills the
readiness card's "not planned for a Day Fastpack" line draws (§15.7), so the
removal is stated on the surface that reads the plan rather than discovered by
absence.

**What Ultralight still adds over Recommended**, unchanged and now redundant on
one axis:

```
day       recommended  cookware, filter, bottle
day       ultralight          cookware, filter, bottle
overnight recommended  stove, cookware, filter, bottle
overnight ultralight          cookware, filter, bottle
```

### 15.3 The trade, and why the trim is the shape's alone

The engine has **no optional-role concept.** "Optional" in the panel is
*derived* from the requirement set — a column is optional when the current
scenario does not require it — not a per-role flag. So a trim cannot say "don't
recommend a kitchen, but offer one if you want it"; it can only delete the role.

Measured before the change (`stoveReachable` sweeps 3 modes × 8 bands × 4
weather tokens):

```
day        stove reachable: yes   cookware reachable: yes
overnight  stove reachable: yes   cookware reachable: yes
```

A trim that reached every activity would have flipped `day` to **unreachable** —
and that is fine, because it is a *different* deletion from the one it looks
like. The capability is not lost from the app: `overnight` is the shape that
cooks, it declares no trim, and a night out is exactly the trip that carries a
kitchen. The trip that was left unexpressible was the "day trip with a hot
lunch", and the answer to it is a shape, not an exception: that is an overnight
with a short first night, which the app already models.

The trim, as shipped:

```
STRATEGY_SHAPE_POLICY.day['Cook & Hydration'] = {
  excludeLayers: ['stove', 'winter-fuel', 'cookware']
}
```

`cookware` is in the list because a pot is only carried to cook with. Water is
not: `filter` and `bottle` are base roles at every shape, and `food` is a
consumable scaled by trip length rather than a layer. "No cook" must not read
as "no water" (user: *"if its a day fastpac we don't really need to cook"*).

**The trim takes no activity, and that is the decision rather than an omission.**
It used to: a `cookActivities: ['hiking', 'walk', 'camping']` exception on the
same row restored the kitchen for a day hike, walk or camp, on the argument that
a hiker may boil water at the trailhead. That was worse than the straight trim
it replaced, in a way the per-activity table below makes visible. `any` — the
"All Activities" filter — was deliberately **not** in the list, so narrowing a
day trip's activity made the plan *heavier* than leaving it unnarrowed: an
unnarrowed day trip carried no stove, and the same day trip narrowed to "hiking"
carried a stove and a pot. The activity axis was answering a question about the
app's taxonomy rather than about the trip.

The exception is retired rather than left declared by nobody.
`shapeTrimmedLayers` had no other user for `cookActivities`, so the reader went
with it, and `gear-axis-profile`'s activity-axis detector lost the shape half of
its union for the same reason — a detector for a table key nothing declares
matches nothing, and a check that silently stops detecting is indistinguishable
from a clean result. The real profile now pins that Cook & Hydration declares
**no** activity axis at all.

Reachability after, per activity (the number that tells a trim from a deletion —
and now a uniform one, which is what "the shape decides" looks like):

```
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
  Ultralight drops [Shelter] → stakes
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
```

The capability survives, on the shape that has it. The shape-level roll-up ("can a
day trip have a stove at all?") now answers **NO** for `day` and **yes** for
`overnight` — which is the honest reading of a per-shape decision, and the
reason the table is still rendered per activity: a uniform column is a claim the
sweep can now make about *every* activity rather than about the three it
happened to sample.

**Two lookups, one trim.** `requiredLayersForMode` (the ladder) and
`suggestFor` (the catalog) are separate reads, and a trim applied to only one of
them is how a surface ends up naming a role the plan does not have. Both read
`shapeTrimmedLayers`, and `shapeProfile` measures the agreement over every
(activity × band × weather × mode) on both shapes: **0 disagreements**. That is
the check that would have caught a half-applied trim, and `audit:gear-parity`
cannot — its kit half compares the panel against `kitProjectionFor`, which is
the catalog lookup, so the ladder drifting alone would have passed it.

**`completeCatalog` is the category gate and nothing else.** It exists so a
surface with no trip to project can keep every *category* listed — the Gear
Optimizer's rail must not hide a category its own matrix still renders. It used
to exempt the role trim as well, and that is what produced a checklist labelled
"Day Fastpack" (and a style card reading *"No sleep/shelter or kitchen"*)
carrying a stove and a pot the ladder had already dropped: one trip, two answers.
The simulator-off view is still a day fastpack in every other respect —
`_tripStyle()` says so and the weight rollup plans one — so "there is no trip"
was only ever true of the category list.

**The role trim has to reach OWNED gear, or the card comes back anyway.** The
catalog lookup refuses to *suggest* a role the shape drops, but a suggestion is
only a purchase: the moment the user owns a stove it reappears, because the kit
cards build their owned rows straight off the closet pool with no shape question
asked. The headlamp is the proof — `light` is not a catalog suggestion at all, so
no amount of catalog trimming could ever have removed that card. `_kitLayerPicks`
asks `shapeTrimmedLayers` about the owned rows too, which is also what keeps the
card's item count and weight total honest about the trip being planned.

**How the trim would be written matters, and the obvious spelling is a no-op.**
`excludeLayers` is a `STRATEGY_CATEGORY_POLICY` (MODE-table) key;
`requiredLayersForMode` read only `addLayers` off the SHAPE table, so putting
`{ 'Cook & Hydration': { excludeLayers: ['stove'] } }` in
`STRATEGY_SHAPE_POLICY.day` changed nothing at all — no error, no requirement,
the stove still required. Found by mutation, not by reading. A shape-level trim
is a real code change in `requiredLayersForMode`, not just a table entry.

**A shape that was not supplied is not a day trip, it is no trip.** The trim
requires an explicit shape, unlike `categoryInShape`, whose absent→`day` fold is
a separate contract with its own tests. The whole-catalog checklist (the Gear
Optimizer with its Live Simulator OFF) keeps every CATEGORY listed, so it passes
`completeCatalog`; that opt-out does not extend to the per-role trim, because the
simulator-off trip is still a day fastpack in every other respect (§15.3).

**The trim runs on every mode.** A day trip has no kitchen whether you asked for
Recommended or Ultralight, and no activity buys it back in either — a mode is a
ranking strategy, and it cannot add back a role the trip does not have.


### 15.4 The defaulting note (why not to bind to `day` blindly)

`day` is both "the user picked Day Fastpack" and "we know nothing": `_simShape()`
returns `day` whenever the simulator is **off**, and `_tripStyle()` agrees. A
`day`-bound trim therefore also changes the default projection for every user
who never opens the simulator.

That is defensible here — a no-trip planning default of "day hike, no kitchen"
is a better default than "day hike with a stove", and it is what the
`_tripStyle()` comment already commits to. But it should be a **stated
decision**, not a side effect, which is why it is written down rather than
assumed. The way to keep it honest: after the change, assert what the
simulator-off default resolves to, so a future edit to `_simShape()` cannot
quietly move it.

### 15.5 Resolved decisions

All five were put to the user and answered. They are recorded with the answers
because a spec whose decisions are not written down is a spec that gets
re-litigated in the next change.

1. **A, B or C → B, then re-decided to a plain trim.** The day shape is trimmed
   and the stove is still reachable for a trip that cooks — because that trip is
   an **overnight** one, so the capability survives on the shape that needs it
   rather than on an activity exception. A was rejected because it deletes a
   capability; C was rejected because it leaves the no-cook rule on the mode
   axis, which is not where the knowledge is. B's own activity exception was
   later dropped: it made narrowing a day trip's activity *heavier* than leaving
   it unnarrowed, and the trip that cooks was expressible as a shape all along.
2. **The day copy changes.** The style's own description now states the kitchen
   trim and the water retention, in both locales. "No cook" reads as "no water"
   to a reader who has not read §15.3, and `filter`/`bottle` are exactly the
   roles a fastpacker keeps.
3. **Rain→tarp stays out of scope.** Unchanged from §14.6: it is a *weather*
   rule and `shelterSystemForBand` takes no weather. The valuable form is the
   overnight one (a rainy NIGHT prefers a tarp), and it is a separate change
   with its own declared trigger.
4. **The parity gate needed no extension for the day trim — but it DID for
   `multi`.** The argument was §14.7, which rested on D1, and D1 did not survive
   measurement. The kit half is keyed on `kitProjectionFor` — the catalog
   lookup — so the day trim is inside what it already compares. What is
   genuinely new is asserted where it belongs instead: the ladder-vs-catalog
   agreement is `shapeProfile(...).trimDisagreements` in
   `scripts/gear-axis-profile.mjs`, and it is pinned in that script's self-test.

   The second half of this decision was **wrong** and is the reason the
   Multi-Day filter could stay inert: `SHAPES` in `scripts/audit-gear-parity.mjs`
   was `['day', 'overnight']`. The gate was asking the catalog-versus-ladder
   question for the two shapes the engine had answers for, and never for the
   third the UI offers — so a shape that produced no gear difference at all
   passed it trivially. `multi` is now in the sweep (1386 scenarios, up from
   924) with its draft reporting `isOvernight: true, durationDays: 3`.
5. **`multi` inherits its gear rather than declaring its own.** Copying
   `overnight`'s three category rows would have been simpler to write and worse
   to maintain: two declarations of one answer, free to drift. `$inherits` makes
   the "same kit, longer trip" claim structural, so a future layer added to
   `overnight` reaches `multi` for free — and a test asserts they are identical
   for every category × band × mode, so the inheritance cannot be broken
   silently in either direction.

### 15.6 The one residual gap, stated so it is not rediscovered

A required role is only invisible if the **catalog** has no row for it and the
user owns nothing for it. `kitProjectionFor` proves a chip is *inside* the
projection, never that the projection is *complete*, so nothing today reports a
role that no surface can fill. That is a completeness question for a gate that
asks it, and it is the honest successor to the D1 argument — not a reason to
extend the containment half, which is about two surfaces disagreeing.

### 15.7 A shape's removals are STATABLE on the surface that reads the shape

`exclude` / `excludeLayers` above answer two different questions, and a surface
that only reads the answer cannot tell them apart from "nothing happened":

| question | seam | where the answer shows |
|---|---|---|
| does this trip have the category at all? | `categoryInShape(cat, shape)` | the optimizer's category rail drops the tab (Sleep, Shelter for `day`) |
| which roles leave a category the trip KEEPS? | `shapeTrimmedLayers(shape, cat, activity)` | nothing — the tab stays (Cook & Hydration for `day`: stove + winter-fuel) |

The second row is why the Gear Optimizer's readiness card states the whole
verdict in words, in the same block that already explains what a **scenario
ADDS** (`_scenarioExtraTriggers`): `_scenarioShapeExclusions` reads both seams,
renders one muted pill per removed thing (category, or `Category: role, role`),
and quotes the STYLE's own description (`styleDescDay` …) as the why — the same
sentence the style picker shows, from `_styleMeta`, so the control that shows
the trip and the card that explains it cannot describe it two ways. The line is
a statement, not a control: nothing here opens a dialog, because there is
nothing to do about a category the style does not carry.

Its three states are contract, not styling: `null` (no line) when nothing is
removed (Overnight, Multi-Day), `null` with the simulator **off** (that view is
a whole-catalog checklist — there is no trip whose removals could be stated),
and the line itself for a `day` trip. Measured over the taxonomy, the day
removals are `Sleep`, `Shelter`, the kitchen's `stove` + `winter-fuel` +
`cookware` and the headlamp (§15.2). One thing a reader might expect is NOT on
the line, for a stated reason: `Companion` is in shape at every shape (the
pack's pet gate, `_hasCompanionPet`, is a different question about the same
category, not a shape removal).

The line is a function of the SHAPE alone. That was not free: while the kitchen
trim was activity-shaped, a resolver that named the day removals had to be told
the activity too, and the line would have to follow the activity picker. Now
that the trim takes no activity, the activity is not an input to the question —
a `day` trip leaves out the same three roles whatever the user is doing today
(§15.3).

Pinned by the panel suite group *"the readiness card says what the trip STYLE
leaves out, and why"* — including a mutant that replaces
`GK.categoryInShape` and requires the line to follow it, so a panel-side
"day = no sleep or shelter" list fails rather than passing.

---

## 16. The strategy mode: which plan the pack shows, and what Apply writes

`td_gear_pack_strategy` (`manual` / `recommended` / `ultralight`) is the pack's
MODE, and it is engine **input**: it is the `mode` argument to
`GearKit.strategyPlan(mode, opts)`, and it selects which of the engine's three
plans the checklist projects. It is not a display filter — and a surface that
treats it as one ends up asking the user to read an action where the code
performs a filter, which is the defect §16.3 records.

### 16.1 One read, one plan, many consumers

`GearPackCore._gearMode()` reads the key (`'balanced'` is the legacy spelling of
`recommended`) and its only consumer is `_tripPlan(wxCtx, draft, modeOverride)`,
memoized on `[tempLow, tempHigh, rain, wind, act, shape, mode]`. Every pack-side
statement of the engine's answer reads that ONE plan, so a row badge can never
come from a different plan than the row it sits on:

| pack statement | seam | reads |
|---|---|---|
| a row's tier (REQUIRED / RECOMMENDED) | `_recTier` | `_tripPlan(...)` for the active mode |
| what the trip is missing | `_detectMissingMandatory` | the same plan — **and is not called at all in `manual`** |
| what Ultralight changes vs Recommended | `_strategyModeDelta` | two plans, one call, different `mode` |
| the collapsed card's "n recommended" | `gpMiniPreviewHtml` | the caller passes `0` in `manual` rather than letting a manual list borrow the word |

What each mode answers was already fixed by §5 (the ladder), §7 (the resolver)
and §8 (ultralight priority): `recommended` is the ladder's full requirement
with one best hit per layer; `ultralight` is one LIGHTEST pick per layer,
band-agnostic; `manual` is the raw closet with no reuse and no catalog
suggestions.

### 16.2 What the mode changes on the checklist

Three consequences, all of them in the pack's render, none of them in GearKit:

| what moves | seam |
|---|---|
| the list UNIVERSE | `recommended` / `ultralight` narrow the list to the plan's picks; `manual` starts EMPTY and holds only what the user added |
| the missing rows | `missingItems = currentStrategy === 'manual' ? [] : _detectMissingMandatory(allItems, wxCtx, draft)` — manual suppresses the scan entirely |
| the row tiers | REQUIRED vs RECOMMENDED, from that same plan |

A day-1 consequence worth stating because it is easy to mistake for a bug: a
manual pack legitimately shows NO missing rows and NO suggestion rows. That is
the mode working, not the scan failing.

### 16.3 Switching the mode writes nothing, and that stays

`_applyPackStrategy` (`GearPackWidget.mjs` ~:823) does the same three things for
all three modes — toast, `_capturePackSnapshot`, re-mount — and says why:
recommended and ultralight are **LIST** actions, and "a strategy switch must not
turn a recommendation into a packed item behind the user's back". The only
writers are the row checkbox and a missing row's Pack CTA. That rule is not
negotiable by this section; §16.5 extends it rather than replacing it.

### 16.4 The label was the defect, and the control paid for it

The control was a three-segment bar reading `📋 Manual` · `✨ Recommended` ·
`🪂 Ultralight`, and everything about it said ACTION while the code performed a
FILTER. Measured on the built widget (weather on, so the widest variant
renders), the row carrying it needs **543.5px** to stay on one line — strategy
group 339.6 (`Manual` 74.5 / `Recommended` 113.4 / `Ultralight` 84.7; segment
282.6) + gap 8 + shortcuts-and-disclosure 171.9 + padding 24:

| card width | three segments | state chip + `⋯` |
|---|---|---|
| 320px | 117px, 2 lines | 91px |
| 375–520px | **96px, 2 lines** | **55px, 1 line** |
| ≥560px | 55px, 1 line | 55px |

So the control cost 41px of card height on every narrow card — and two details
made that pure overhead: the mode is **already** stated once in row 2
(`gp-pc-chip`), and with no weather the `recommended`/`ultralight` segments are
`disabled` at 0.4 opacity, i.e. two-thirds of the control was inert in exactly
the state a first-run user meets. The same control also had **no accessible
state at all**: `.strategy-segment` is a bare `div` and the buttons are plain
`<button class="strat-btn active">` with no `role`, `aria-checked` or
`aria-pressed`, so a screen reader heard three modes with no indication which
was on. (The Edit Pack modal's own `gp-em-seg` in the same widget already ships
the correct pattern: `role="tablist"` + `aria-selected`.)

### 16.5 The decided surface: a state chip and a card-local popover

Decided 2026-09-29. Row 1 becomes `Strategy [Manual] [⋯]`:

- **the state is never hidden.** The chip always names the active mode, and row
  2's duplicate mode chip goes. Burying the mode behind an overflow would leave
  the user unable to explain why the list looks the way it does — the mode
  changes the list's universe (§16.2), so it is a fact about the screen, not a
  setting.
- **the choices move behind a `⋯`** that opens a CARD-LOCAL popover, reusing the
  pack's existing `.gp-detail-pop` / `popover-open` pattern (`_detailPopover`),
  never the widget's chrome `⋯` — that one belongs to `WidgetRegistry`
  (expand / mini / close) and is the shell's.
- **the modes are a radiogroup**, `role="radiogroup"` + `role="radio"` with
  `aria-checked`, one line of "what this does to your list" per mode. The
  trigger carries `aria-haspopup` + `aria-expanded`; the popover traps focus and
  restores it; ESC closes. This fixes §16.4's a11y gap rather than relocating it.

This is a layout change and an accessibility fix. **No engine behaviour
changes.**

### 16.6 What `Apply` writes: membership only, never a tick

§16.3's rule governs a mode SWITCH. It does not forbid an ACTION, and the user
was reaching for one — which is why the popover carries an explicit verb:

- **`Apply to my checklist`** adds the plan's items to the checklist
  **UNPACKED**. It is a bulk version of a writer that already exists per item:
  `gearPackChecklistMutation('add', { …, unpacked: true })` through
  `GearPackCore` (the owner), one mount, one summary toast. `_addItemToPack`
  already supports `opts.unpacked`.
- **the set comes from the engine**, never a local filter:
  `_detectMissingMandatory` + the plan. A second list built here is what
  `audit:gear-parity` exists to catch.
- **it never ticks.** The tick stays the user's, everywhere, for the reason
  §16.3 gives.
- **it is revertible.** `_capturePackSnapshot` / `GP_SNAPSHOT_KEY` already run on
  every mutation, so `Undo last apply` is a read of a seam that exists.

### 16.7 Auto-apply: off by default, one trigger, a stated boundary

An automatic re-apply is allowed, and its boundary is the point:

| property | contract |
|---|---|
| default | **off**, under its own key (`td_gear_pack_auto_apply`) — never overloaded onto `htfp_pack_mode`, which is the hydration tracker's unrelated AUTO/MANUAL and is `GearPackCore`-owned |
| trigger | the plan's own inputs changing — `_tripPlan`'s cache key `[tempLow, tempHigh, rain, wind, act, shape, mode]` is the computable event, not a re-render |
| scope | ADD membership only. Never tick. Never remove what the user added by hand |
| visibility | the chip states it whenever it is on (`Recommended · auto`) |
| reversibility | undoable through the snapshot seam |
| manual mode | inert — manual is by definition the user's own list |

A mode whose consequence is invisible is the failure this whole section is
about; an automatic one that is invisible is that failure with a timer.

### 16.8 What this section does not decide

- **Where the popover lives if it outgrows a popover.** The documented escape
  hatch is to promote the WHOLE strategy surface into the Edit Pack modal as a
  fourth segment beside `Edit Pack` / `Dead Weight` / `Summary` (the `gp-em-seg`
  tab machinery already exists), leaving the card a chip that opens it. It moves
  **wholly** there — one owner, never two surfaces stating the mode.
- **The default.** `manual` (rather than the current `recommended` fallback) is
  the decided direction and is its own change, because it changes what a
  first-run user sees. It is a fallback flip in `_gearMode()` and the widget's
  mount read; no key is renamed.
- **Whether the mode is per-trip or per-device.** Today it is per-device (it is
  never cleared by a trip teardown). That is consistent with a mode, and it is
  recorded here so a future trip-scoped reset does not adopt it by accident.

### 16.9 How to verify

- `audit:gear-parity` is the gate that matters: it mounts the real panel and
  requires every row the pack surfaces to be named by `strategyPlan` for the
  same input, so a hand-rolled apply set fails there rather than shipping.
- `GearPackWidget.tests.js` (1521 assertions locally) owns the mode matrix; a
  change to the scan, the tiers or the universe belongs in it.
- `.freebuff/strategy-row-measure.cjs` measures the row against the BUILT widget
  at 320/375/420/480/560/700/1100px, which is how §16.4's numbers were taken
  and how the chip + popover shape is meant to be re-checked.
