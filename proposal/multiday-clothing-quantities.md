# Multi-day clothing quantities (NOT YET BUILT — agreed direction)

> **Status:** proposal. Nothing in this file ships. It exists so the decision
> ("we support multi-day but we do not recommend multiple units of clothing")
> is written down with its reasoning, its blockers and its boundaries, instead
> of living in someone's head as "we should do this some day".
>
> **Owner surfaces:** `src/services/GearKit.mjs` (the engine),
> `src/views/widgets/GearPackCore.mjs` + `GearPackRender.mjs` (the checklist),
> `src/panels/GearOptimizerPanel.mjs` (the simulator/table),
> `fixtures/gear-optimizer-engine.json5` (the declared contract).
>
> **Related:** `docs/gear-optimizer-engine.md` §5 (the shape axis) and §12
> (known gaps) — this file is the detail behind §12's open item.

---

## 1. The problem, in the app's own words

The trip model supports multi-day trips (the Gear Pack derives a night count, the
optimizer has a "Multi-Day Trek" style, the trip designer has `durationDays`).
The **requirement ladder does not**: every multi-day trip is the same shape as a
1-night overnighter, and the catalog has exactly one item per layer. So a
6-night walk and a Friday-night bivy are handed the same clothing list, and both
are told one pair of socks and one base layer.

That is not a bug — it is the deliberate 2-valued shape axis described in
`docs/gear-optimizer-engine.md` §5. It is a *gap in the advice*, and closing it
is a real change to the engine, not a copy tweak.

## 2. What ships today (the facts this proposal has to work with)

| Fact | Where | Consequence for this proposal |
|---|---|---|
| The shape axis is binary: `normTripShape` folds `overnight`, `multi`, `multi-day`, `night`, `camping`, `bivy`, `true`, any `> 0` number and `{nights: N}` all into `'overnight'` | `GearKit.mjs:737` | **The night count already reaches the engine and is thrown away.** A duration axis has to survive this gate, or it cannot exist. |
| `strategyShapePolicy(shape, catKey)` reads only that one word | `GearKit.mjs:748` | A tier table keyed on nights needs either a new argument or a `nights` field carried alongside the shape. |
| The catalog holds **one pick per layer** (`socks` → Merino Wool Hiking Socks cold / Ankle Liner Socks warm; `active` → Merino Base Layer / Windshirt / Sun Hoody / Cycling Jersey). There is no `qty`, no `spare` layer, no second unit | `GearKit.mjs` `SUGGEST`, `LAYER_SETS.socks` (`:498`) | "2 pairs of socks" is not expressible in the model today. It needs a multiplicity concept, or it stays copy. |
| `suggestFor` returns one pick per layer; coverage counts **satisfied layers**, not units | `GearKit.mjs:926`, `_coverageParts` | A second unit adds zero coverage. A requirement expressed as a second unit would show as a permanent 0 % gap unless coverage counts units. |
| **The `active` layer has one pick per band, and at warm bands it is the Sun Hoody** — a sun layer, not a base layer you would rotate | `SUGGEST.Clothing` | "A second active layer" has **no answer to recommend** above 8 °C, and the concept itself is wrong there. See §5. |
| **There is no tee in the catalog at any band** | `SUGGEST.Clothing` | A tee is the missing catalog entry this feature is blocked on at the warm end. |
| Checklist rows are keyed by the item's **own name** (`_checklistKeyFor` / `_packedKeySet`), and so are the weight overrides | `GearPackCore.mjs:528,549` | A second identical unit of anything has the same key: one row, one toggle, one packed state. This is the same class of hazard that made a decorated key (`Puffy Jacket 🧥`) report a packed item as unpacked. |
| The night count is ALREADY derived and already displayed | `GearPackCore._nightsTxt` (from `d.nights`, else `ceil(durationDays) - 1`, with `durationSource: 'overnight'` → 1) and passed to the trigger strip as `nightsText` | **The plumbing exists at the display edge.** The number is computed and formatted; nothing hands it to the requirement path. |
| `_kitRecReason` already branches on the trip's length | `GearPackCore.mjs:2254+` (backpack capacity hint) | There is precedent for a nights-aware recommendation line, and an owner for new copy. |

## 3. The tiers we agreed

Boundaries are stated in **NIGHTS**, not days. "2 days / 3 days / 4 days" is
where this feature would grow an off-by-one (a 2-day trip is 1 night; a 4-day
trip is 3), and the night count is what the app already computes.

| Nights | Trip length | Behaviour |
|---|---|---|
| 0 | day trip | unchanged (a day trip is a different question, not a smaller one — §5) |
| **1** | 2 days | **unchanged.** One set of clothing, as today. One night does not create a laundry problem. |
| **2** | 3 days | **suggest rotating the `socks` and `active` layers** — a second pair of socks and a second active layer. These are the two layers that get wet and smell first, and the two the user is most likely to already own a spare of. **Sleep clothing is left exactly as it is** (decided): the overnight shape already asks for sleep `top`/`bottom`/`acc`, so "something clean to sleep in" is already the answer and a second unit of it would be solving a problem the engine does not have. |
| **3+** | 4+ days | **advise rotating the same two layers** — the `active` layer and `socks` — with a laundry/wash plan, or accept carrying a second/third pair. Beyond three nights, "how many units" stops being a countable answer and becomes a plan. |

## 4. My assessment of the tiers (asked for, and the answer is "yes, with one change of shape")

**The 2-night tier is right and 3+ is right — but 3+ should be *advisory copy*,
not a requirement, and 2 nights should start as a *quantity hint on the existing
row* rather than a second row.**

**The spare-top question, settled: no new layer.** The 2-night unit is a second
`active` layer and a second pair of `socks` — two layers that already exist in
the vocabulary, already have catalog picks, and already have rows. That answer
matters more than it looks: it means step B is a **multiplicity on existing
layers**, not a new role, so nothing has to be added to `strategyShapePolicy`,
nothing has to be added to the required-answer gate's vocabulary, and the
overnight shape's existing `static` + sleep `top`/`bottom`/`acc` + `ground` set
is untouched. It also keeps the tier honest about what actually gets wet: the
active layer and the socks, not the whole kit.

- **3+ rotation is not countable, so it cannot be a requirement.** The ladder
  answers "is this role covered?" and coverage is per layer. "Rotate your
  clothing" has no satisfaction test; the moment it becomes a `req` entry it
  either sits permanently at 0 % (a permanent false alarm) or needs the
  coverage model reworked first. It belongs on the advisory surfaces, which
  already exist: the Gear Pack advisory card, `_kitRecReason`, and the trigger
  strip. This is the same decision the engine already made for UV and insects —
  declared `advisory`, never promoted to a required layer.
- **2 nights as a second ROW is a storage change, not a render change.** The
  checklist keys rows by name, so a duplicate needs a distinct identity
  (an instance/slot key) plus a migration for existing packs, plus weight
  overrides keyed the same way, plus summary/pack-all handling of a row that is
  "the same item, second unit". That is real work and it is the thing to
  schedule, not the thing to fake with copy.
- **The honest middle for 2 nights: a quantity on the existing row.** Both rows
  already exist and already know their weight (`socks` 60 g merino / 30 g
  liner; `active` 150 g merino base / 56 g windshirt / 180 g sun hoody). Showing
  "2 recommended" as a `qty` hint on those rows — and doubling their
  contribution to the pack-weight estimate — teaches the right thing, moves no
  storage keys, and leaves the instance-key work as a later, separately-scoped
  step. The Gear Pack already has an advisory-card and a `must`-reason vocabulary
  for exactly this kind of note.
- **Do not make it weather-dependent.** The app has no laundry, dryer or
  "I own 4 pairs" knowledge, so a humidity-driven branch would be a guess with
  no inputs. Shape-only, and say so in the declaration, the way UV/insects are.

## 5. The blocker that decides the sequencing

`GearKit.tests.js` has a standing gate: *every required role must have a catalog
answer at every band* (it is the gate that caught the missing `top`/`bottom`
sleep entries). Run against the warm half of the bands today:

- **2 nights → "a second pair of socks" has an answer** (the same pick, second
  unit, at every band), which is precisely why socks is the honest first mover.
- **2 nights → "a second active layer" has an answer only below 8 °C.** Walking
  `active` picks are Merino Base Layer (`lt0`–`range2_5`), Windshirt
  (`lt0`–`range5_8`) and then **Sun Hoody** for `range8_12` through `gt18`. So:
  - cold and mild bands: a second active layer is a real item (a second merino
    base or a second windshirt) and the tier can name it;
  - **warm bands: the only `active` pick is the Sun Hoody** — a layer you wear
    *for* the sun, which is not the layer that gets soaked. Recommending "2 ×
    Sun Hoody" would be nonsense, and "a second base layer at 20 °C" has no
    catalog entry to point at, because there is **no tee at any band**. The
    concept itself is wrong at that temperature, not just unfilled.
  So the warm half of the bands ships as **copy only** ("bring a second top"),
  and the missing `tee` entry is what would let it become a named recommendation.

So the order that actually works:

1. **A (shippable, no storage change):** advisory copy keyed on nights — 2
   nights: rotate `socks` and the `active` layer; 3+ nights: a rotation/wash
   plan for the same two layers. Declared in the fixture beside
   `strategyShapePolicy`, with the same drift gate the shape axis already has,
   so it is a declared rule and not a copy change.
2. **B (needs a declared multiplicity):** a `qty` hint on the `socks` and
   `active` rows + doubled weight in the estimate, **below 8 °C only** until the
   `tee` entry exists. Requires the `suggestFor`/coverage contract to be able to
   say "two of this", and requires the gate to acknowledge it.
3. **C (the real thing, separately scoped):** second units as distinct
   checklist instances — new row identity, migration, pack-all, weight
   overrides, summary grouping, and the packing-role logic that today splits
   by role alone.
4. **D (blocked on the catalog):** a `tee` entry for the warm bands, which is
   what lets the active-layer tier name an item instead of describing one.
   Until then the warm end is advisory copy at most, and the required-answer
   gate must keep saying so.

## 6. Open questions to settle before step B

- **Settled:** the spare top is the **`active` layer**, not a new layer and not
  the sleep clothing. Sleep `top`/`bottom`/`acc` stay as the overnight shape
  already defines them.
- **What is the second active layer in the warm bands?** The `tee` entry (name,
  weight, `temp` bands, `must`) does not exist yet, and the Sun Hoody is not a
  substitute. Until it does, the warm end is copy — which is a decision to make
  explicitly, not a hole to fall into.
- **Does the second unit apply to cycling?** The layer vocabulary splits
  walk/hike from cycling, and a spare cycling jersey is a different item from a
  spare hiking layer. Nothing may silently invent a second cycling answer.
- **Ultralight?** The existing rule is that Ultralight makes its trades on
  purpose and a shape only adds what the ladder left out. Candidate answer: one
  spare pair of socks yes (hygiene), a second active layer no. Needs to be
  declared, not assumed.
- **Does the trip's own laundry field exist anywhere?** If a future trip model
  gains "I have a dryer", this whole axis becomes conditional and should be
  re-argued from the fixture rather than extended.

## 7. What "done" would mean for whichever step ships

- The tier table is **declared in `fixtures/gear-optimizer-engine.json5`** (the
  same treatment `strategyShapePolicy` and `triggerDispositions` got), and
  `GearKit.tests.js` drift-pins the runtime against it — including the
  *boundaries*: 1 night = no change, 2 nights = the second-unit advice, 3+ = the
  rotation advice, 0 = day.
- The night count reaches the engine rather than being re-derived at the display
  edge; one source for the number (`_nightsTxt` and the engine agree).
- English + Spanish copy for every new string (AGENTS.md §5.5), and the
  user-facing surfaces audited (`audit:uikit`, `audit:dashboard-ux`).
- A mutation per boundary — 2 nights behaving like 1, 3+ behaving like 2, and a
  day trip leaking the overnight tier — all caught.
