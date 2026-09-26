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

---

## 1. The pipeline, in order

```
closet items ──(1) map to layers ──▶ layer × band × activity CELL
                                        │
     (2) band  = bandForTemp(temp)       │
     (3) activity = one of 4             │
                                        ▼
     (4) REQUIRED LAYERS for this cell ──── requiredLayersForMode(cat, band, weather, mode, shape)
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
`static` (Camp Layer) and `shell` (Shell) — note **Camp Layer is the `static`
role**, which is why an overnight pack carries a "Static/Carry" column.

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
| **Essentials** | `nav` `first` `light` `sun` `repair` | — |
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
  checklist, so an auto-added row arrives with its badge — REQUIRED for
  `must`, RECOMMENDED for `auto` (`_recTier`, `GearPackRender`'s badge chain);
- the **Gear Optimizer** paints the same tier on the cell's requirement chip
  (`_resolveCell`: `spec.tiers[layer] === 'auto'` → the auto treatment).

Measured over 4 bands × 3 weathers × 2 shapes: **524 auto-added rows, 0
unbadged** (`.freebuff/gear-badge-grid.cjs`); the cross-surface grid in
`GearPackCore.tests.js` pins the same contract per row.

### 5c. One vocabulary, and one shape gate

**Layer names are the engine's, not each surface's.** `LAYER_LABELS` (+ per
category overrides in `CATEGORY_LAYER_LABELS`) is the vocabulary a surface
*renders*, through `layerLabel(key, catKey, fallback)`: `static` reads
**Static / Carry**, `bottom` reads *Sleep Bottom* inside Sleep and *Bottoms*
anywhere else, and a caller may pass the stored taxonomy name (`Camp Layer`) and
get the key back. Both surfaces read that ONE function (the optimizer's
`LAYER_COLS['Camp Layer'].label`, the pack's `LAYERS.insulation.label`), so the
matrix header and the checklist row caption cannot drift.

`Camp Layer` deliberately survives as **data**: it is the subcategory a gear
item stores, what a closet add-pre-fills, and what row bucketing matches on
(`GP_LAYER_SUB` / `LAYER_CLS_SUB`). Renaming that value would be a migration,
not a caption change — the contract is "stored taxonomy value, rendered engine
label".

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
| Cross-activity borrow | never | **yes**, if temperature-compatible |
| Per layer | 1 best hit, else the reuse chip | **1 lightest pick**, weight is the ranking |
| Sleep layer filled by Clothing | no | **yes** (sleep in your hiking clothes) |
| Off-band pick | offered as the reuse chip for a required gap | shown with a ⚠ risk badge and a red cell wash |
| Overnight `static` | added | **exempt** (the warm answer stays the day one) |
| Cook | as required | no stove, no winter fuel → cold-soak container |

The risk flag is the honesty mechanism: Ultralight never hides that its pick
is rated for warmer temperatures.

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
| Spec ↔ engine drift | `GearKit.tests.js` |
| Tier + trigger per requirement (`must`/`auto`, §5b) | `tierForReason` + `reasons`/`tiers` in `GearKit.mjs`; pins in `GearKit.tests.js` |
| A layer NAME a surface shows (§5c) | `LAYER_LABELS` / `layerLabel` — never a hand-rolled caption |
| Whether a category belongs to this trip's shape (§5c) | `categoryInShape` + the first line of `suggestFor`; `opts.completeCatalog` is the only opt-out |
| Pack ⇄ optimizer drift under the SAME conditions | `GearPackCore.tests.js` (band × weather × shape × mode grid: every pack row is a plan entry, every required layer gets a row) and the mounted-panel group in `panel-content.tests.js` |
| The requirement scope, the weather exception, ultralight's exemption, the empty optional column | `10c-3` / `10c-4` in `panel-content.tests.js` |
| The scope reaching the CATALOG chip (optional column offers no purchase) | `10c-6` — one cell (17 °C cycling), clear vs wind, one catalog entry |
| Any surface naming something the engine does not recommend — the CLASS, not an instance | `npm run audit:gear-parity` (`scripts/audit-gear-parity.mjs`; in `check:all`/`check:gates`, self-test `scripts/audit-gear-parity.tests.js`, CI through `npm test` discovery). It mounts the real panel and the pack's own detector over 7 categories × 2 shapes × every band × clear/rain/wind + the simulator's three severity picks (downpour/gale/storm) × recommended/ultralight — 924 scenarios, and the severity picks are compared against the plan for the STRUCTURED input the simulator hands the catalog while the layer half reads the token the ladder keeps — fails on a name outside `strategyPlan` for that surface's OWN input; the layer half splits by category: MATRIX categories (Clothing, Companion, Sleep) against the requirement spec (`layerAdmitted`), KIT categories (Shelter, Cook & Hydration, Essentials, Other) against the engine's strategy projection (`kitProjectionFor` → `selectStrategyItems`, so a footprint/groundsheet/food chip is proven recommended), and the pack's rows stay name-compared (`_layer.cls` is a presentation mapping): §13 |
| Sleep clothing: ladder from 2–5 °C down, all three at every band overnight | `6` / `6b` in `panel-content.tests.js`; `STRATEGY_SHAPE_POLICY` in `GearKit.mjs` |
| The category rail's counter + weight (what "everything on the table" totals) | `_railViewItems` / `_catRailHtml` in the panel; `2c` in `panel-content.tests.js` — pinned as RELATIONS against the test's own closet (Manual = that closet exactly; each wider mode grows it; Ultralight stays lighter; a RAIN requirement grows it again; a live switch re-projects and switching back restores), never as a hardcoded total, which is a number that outlives the rule it describes |
| Water/food rates, the length floor, the no-double-count rule, the derived pack | `GearKit.consumableLoad`; `7c` / `7d` in `panel-content.tests.js`; §12 |

Every behavioural pin in `10c-3`/`10c-4` is **mutation-tested** — each one has
a known mutation that must turn it red. A new rule should arrive the same way:
a fixture the engine mirrors, a test that fails without it, and a mutation that
proves the test noticed.

---

## 12. Water, food and the pack: what the engine does NOT plan, and does state

### 12a. `Backpack` is not a planned category — deliberately

`strategyPlan` plans seven categories and **Backpack is not one of them**, so a
30 L and a 65 L pack produce byte-identical gear recommendations. That is a
decision, not an oversight: which gear you carry is a different question from
how big the bag is, and silently swapping your kit because your pack is small
would be a worse answer than no answer.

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
| Length | the trip DRAFT's `durationDays`, floored at 1; an `overnight`/`multi` shape floors it at **2**, because a night out is two days of carrying |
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

Still open, and deliberately so:

- **The shape axis has no duration.** The app supports multi-day trips and
  already derives a night count (`GearPackCore._nightsTxt` feeds the trigger
  strip's `nightsText`), but `normTripShape` folds every multi-day trip into
  `overnight`, so a 1-night and a 6-night trip get the same clothing list. The
  agreed direction — 1 night unchanged, 2 nights rotate the `socks` and
  `active` layers, 3+ nights a rotation/wash plan for the same two (sleep
  clothing untouched) — is written up, with the blockers and the sequencing, in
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
  defect, and it stays visible as a count (63 today).
- ~~**The parity gate does not layer-check kit roles.**~~ — **closed.** A kit
  card is a SYSTEM projection, and the gate now checks it as one: every kit
  chip must be a pair (`name`, `layer`) that `selectStrategyItems` actually
  picks for that input — one item per layer, the shelter-system condition, the
  winter-fuel band rule — re-run through the engine's own two calls
  (`kitProjectionFor`: the plan's suggestions → `selectStrategyItems`), never
  a copy of the panel's policy. That is exactly the half the ladder could not
  answer: `Tent Footprint [foot]` and `Groundsheet [ground]` are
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
- **`_shapeOk` still has a no-GearKit mirror** (the `shapes` field on a
  suggestion), for the same structural reason and deliberately left alone: it
  mirrors a FIELD the catalog already carries rather than re-deriving a policy
  table, so the two answers cannot diverge in the way the requirement mirror
  could.
- **The rail/column badge counts what the mode can display**, so a wide fill
  inflates it; that is intended ("everything on the table under this mode") —
  with the requirement scope as the one limit on "wide": an optional column
  contributes neither a reuse nor a catalog chip, so the badge totals the
  required-layer fills only. It is still a union across every band (the sides
  of the matrix a wide fill can actually reach), never the raw closet.
