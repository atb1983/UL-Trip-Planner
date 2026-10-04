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
> **Related:** `docs/02-plugins/GEAR_OPTIMIZER_ENGINE.md` §5a (the shape axis),
> §12b (consumables scaled by trip length — the one axis length already moves),
> §13 (known gaps; the shape-axis entry is the detail behind this file) and §15.1
> (why `multi` is a real shape).
>
> **Facts below were re-measured against the current tree** by
> `.freebuff/probe-active-band.cjs`, which asks the real `GearKit.suggestFor`
> for the `active` and `socks` pick per band per activity and prints
> `normTripShape`'s own answers. Line citations are current as of that pass; a
> stale one is a bug in this file, not a reason to re-derive the claim.

---

## 1. The problem, in the app's own words

The trip model supports multi-day trips: the Gear Pack derives a night count,
the optimizer has a `multi` shape, the trip designer has `durationDays`, and the
simulator's consumables already scale by trip length (`consumableModel.minDaysByShape`
— `GearKit.mjs:1365` — floors a multi-day trek at three days of food and water).
The **clothing requirement ladder does not**: the catalog holds exactly one pick
per layer, so a 6-night walk and a Friday-night bivy are handed the same clothing
list, and both are told one pair of socks and one base layer.

That is not a bug — it is the declared 2-valued shape axis described in
`docs/02-plugins/GEAR_OPTIMIZER_ENGINE.md` §5a. It is a *gap in the advice*,
and closing it is a real change to the engine, not a copy tweak.

## 2. What ships today (the facts this proposal has to work with)

| Fact | Where | Consequence for this proposal |
|---|---|---|
| **`multi` is now a REAL shape, not a fold.** `normTripShape` returns `'day' \| 'overnight' \| 'multi'`, and `strategyShapePolicy.multi` is declared as `$inherits: "overnight"` so the two cannot drift on gear while length differs | `GearKit.mjs:1451` (`normTripShape`), `:1328` (`STRATEGY_SHAPE_POLICY`), fixture `strategyShapePolicy.multi` | **Good news, and it changes the plan.** The old worry — "a duration axis has to survive this gate, or it cannot exist" — is half-answered: a nights tier can hang off the existing `multi` shape rather than reopening the axis. |
| **…but a night COUNT still collapses.** `normTripShape` reads `raw.nights` and returns `'overnight'` for any value `> 0`. Measured: `3 → overnight`, `6 → overnight`, `{nights: 4} → overnight` | `GearKit.mjs:1457-1428` | **This is the blocker that remains.** 2 nights and 6 nights are the same shape, and `{nights: N}` never even reaches `multi`. A tier keyed on nights needs `nights` carried *alongside* the shape, not folded into it. |
| `requiredLayersForMode(catKey, tempKey, weather, mode, shape, activity)` takes a `shape` word and no night count — the activity argument is already threaded through the ladder's signature and cache key | `GearKit.mjs:1667` | The ladder has somewhere to put a duration argument; it does not have one today. |
| The catalog holds **one pick per layer** (`socks` → Merino Wool Hiking Socks 60 g cold / Ankle Liner Socks 30 g warm; `active` → Merino Base Layer 150 g / Windshirt 56 g / Sun Hoody 180 g). There is no `qty`, no `spare` layer, no second unit — `GearKit.mjs` contains no `qty`, `multiplicity` or `spare` token at all | `GearKit.mjs` `SUGGEST.Clothing` (`:2286-2288`, `:2335-2336`) | "2 pairs of socks" is not expressible in the model today. It needs a multiplicity concept, or it stays copy. |
| `suggestFor` returns one pick per layer, and the ladder counts **satisfied layers**, not units | `GearKit.mjs:1855` (`suggestFor`), `:1667` (`requiredLayersForMode`) | A second unit adds zero coverage. A requirement expressed as a second unit would show as a permanent 0 % gap unless coverage counts units. |
| **Measured, per band × activity** — the warm half is the blocker, and it is narrower than "no tee exists": `active` resolves to `Running Tee` for `running` and `Cycling Jersey` for `cycling` across `range8_12`–`gt18`, but **`hiking` gets `Sun Hoody` at every warm band** | `.freebuff/probe-active-band.cjs`; catalog rows `GearKit.mjs:2335` (Sun Hoody), `:2294` (Running Tee), `:2295` (Cycling Jersey) | The gap is **"no walking/hiking tee"**, not "no tee". A warm hiking tee is one catalog row, and it is what lets the active-layer tier *name* an item instead of describing one. |
| `socks` has an answer at **every band for every activity**, and the picks are already activity-specific (`Merino Wool Hiking Socks` / `Ankle Liner Socks` for foot, `Running Socks`, `Cycling Socks`) | `.freebuff/probe-active-band.cjs`; rows `GearKit.mjs:2335`, `:2341`, `:2342` | Confirms socks as the honest first mover — and means the cycling question in §6 is answerable rather than blocking (see §6). |
| Checklist rows are keyed by the item's **own name** (`_checklistKeyFor` normalizes and returns the first matching key; `_packedKeySet` mirrors it), and so are the weight overrides | `GearPackCore.mjs:1148` (`_checklistKeyFor`), `:1114` (`_packedKeySet`) | A second identical unit has the same key: one row, one toggle, one packed state, one ghost. This is the same class of hazard that made a decorated key (`Puffy Jacket 🧥`) report a packed item as unpacked, and the same key a bulk Pack All writes a ghost against. |
| The night count is ALREADY derived and already displayed | `GearPackCore._nightsTxt` (`:3605`) — `d.nights`, else `ceil(durationDays) - 1`, `durationSource: 'overnight'` → 1 — and passed to the trigger strip as `nightsText` | **The plumbing exists at the display edge.** The number is computed and formatted; nothing hands it to the requirement path. |
| `_kitRecReason` already branches on the trip's length | `GearPackCore.mjs:3807` (backpack capacity hint) | There is precedent for a nights-aware recommendation line, and an owner for new copy. |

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
`active` layer and a second pair of `socks` — two layers that already exist in the
vocabulary, already have catalog picks at every band, and already have rows. That
answer matters more than it looks: it means step B is a **multiplicity on existing
layers**, not a new role, so nothing has to be added to `strategyShapePolicy`,
nothing has to be added to the required-answer gate's vocabulary, and the
overnight shape's existing `static` + sleep `top`/`bottom`/`acc` + `ground` set is
untouched. It also keeps the tier honest about what actually gets wet: the active
layer and the socks, not the whole kit.

- **3+ rotation is not countable, so it cannot be a requirement.** The ladder
  answers "is this role covered?" and coverage is per layer. "Rotate your
  clothing" has no satisfaction test; the moment it becomes a `req` entry it
  either sits permanently at 0 % (a permanent false alarm) or needs the
  coverage model reworked first. It belongs on the advisory surfaces, which
  already exist: the Gear Pack advisory card, `_kitRecReason`, and the trigger
  strip. This is the same decision the engine already made for UV and insects —
  declared `advisory` in `weatherTriggers.triggerDispositions`, never promoted
  to a required layer.
- **2 nights as a second ROW is a storage change, not a render change.** The
  checklist keys rows by name, so a duplicate needs a distinct identity (an
  instance/slot key) plus a migration for existing packs, plus weight overrides
  keyed the same way, plus summary/pack-all handling of a row that is "the same
  item, second unit". That is real work and it is the thing to schedule, not the
  thing to fake with copy.
- **The honest middle for 2 nights: a quantity on the existing row.** Both rows
  already exist and already know their weight (`socks` 60 g merino / 30 g
  liner; `active` 150 g merino base / 56 g windshirt / 180 g sun hoody). Showing
  "2 recommended" as a `qty` hint on those rows — and doubling their
  contribution to the pack-weight estimate — teaches the right thing and leaves
  the instance-key work as a later, separately-scoped step. The Gear Pack
  already has an advisory-card and a `must`-reason vocabulary for exactly this
  kind of note.
- **Do not make it weather-dependent.** The app has no laundry, dryer or
  "I own 4 pairs" knowledge, so a humidity-driven branch would be a guess with
  no inputs. Shape-only, and say so in the declaration, the way UV/insects are.

## 5. The blocker that decides the sequencing

`GearKit.tests.js` has a standing gate: *every required role must have a catalog
answer at every band* (`GearKit.tests.js:2129`, and the whole-grid variant at
`:2171` — "a role the plan asks for and the catalog cannot suggest is a hole").
Walked against the warm half of the bands (`active`, measured):

- **2 nights → "a second pair of socks" has an answer** at every band for every
  activity, which is precisely why socks is the honest first mover.
- **2 nights → "a second active layer" has an answer below 8 °C.** Walking `active`
  picks are Merino Base Layer (`lt0`–`range2_5`), Windshirt (`lt0`–`range5_8`) and
  then **Sun Hoody** for `range8_12` through `gt18`. So:
  - cold and mild bands: a second active layer is a real item (a second merino
    base or a second windshirt) and the tier can name it;
  - **warm bands: a hiker's only `active` pick is the Sun Hoody** — a layer you
    wear *for* the sun, which is not the layer that gets soaked. Recommending
    "2 × Sun Hoody" would be nonsense, and "a second base layer at 20 °C" has no
    catalog entry to point at, because **there is no walking/hiking tee at any
    band**. (Running and cycling do have warm rows — `Running Tee`,
    `Cycling Jersey` — so the concept is not wrong at that temperature, only
    unfilled for foot activities.) The concept itself is wrong for a hiker at
    that temperature, not just unfilled.
  So the warm half of the bands ships as **copy only** ("bring a second top"),
  and a **walking/hiking tee** is what would let it become a named recommendation.

So the order that actually works — **note that D has moved up**: it is one
catalog row, and it gates B's warm half rather than following it:

1. **D (do first — one catalog row):** a walking/hiking tee for the warm bands
   (`range8_12`–`gt18`), so a hiker's `active` pick is a garment you would rotate.
   Without it step B's warm half stays copy-only *forever*, because D was listed
   last and it is actually the cheapest thing on the list.
2. **A (shippable, no storage change):** advisory copy keyed on nights — 2
   nights: rotate `socks` and the `active` layer; 3+ nights: a rotation/wash
   plan for the same two layers. Declared in the fixture beside
   `strategyShapePolicy`, with the same drift gate the shape axis already has,
   so it is a declared rule and not a copy change.
3. **B (needs a declared multiplicity):** a `qty` hint on the `socks` and
   `active` rows + doubled weight in the estimate, **below 8 °C only** until D
   exists. Requires the `suggestFor`/coverage contract to be able to say "two of
   this", and requires the required-answer gate to acknowledge it.
4. **C (the real thing, separately scoped):** second units as distinct
   checklist instances — new row identity, migration, pack-all, weight
   overrides, summary grouping, and the packing-role logic that today splits
   by role alone.

## 6. Open questions to settle before step B

- **Settled:** the spare top is the **`active` layer**, not a new layer and not
  the sleep clothing. Sleep `top`/`bottom`/`acc` stay as the overnight shape
  already defines them.
- **What is the second active layer in the warm bands?** A walking/hiking `tee`
  entry (name, weight, `temp` bands, `must`) does not exist yet, and the Sun Hoody
  is not a substitute. Until it does, the warm end is copy — which is a decision
  to make explicitly, not a hole to fall into. Now step **D**.
- **Cycling — answerable, and it is a hazard, not an open question.** The catalog
  answers it: `Cycling Socks` at every band and `Cycling Jersey` warm /
  `Merino Cycling Base` cold. So a nights tier must resolve the second unit
  **through the activity's own rows**, never through the hiking pick — otherwise
  step B emits "2 × Merino Base Layer" to a cyclist, which is the wrong garment
  for the sport. `Running Socks` / `Running Tee` need the same care. Nothing may
  silently reuse another activity's answer.
- **Ultralight?** The existing rule is that Ultralight makes its trades on
  purpose and a shape only adds what the ladder left out (so an `addLayers` row
  is skipped in Ultralight — `strategyShapePolicy`'s `addLayers` is the spelling
  that would be dropped). Candidate answer: one spare pair of socks yes
  (hygiene), a second active layer no. Needs to be declared, not assumed.
- **Does the trip's own laundry field exist anywhere?** If a future trip model
  gains "I have a dryer", this whole axis becomes conditional and should be
  re-argued from the fixture rather than extended.
- **Does a `qty` double the GHOSTS too?** Not asked, and it is the same file:
  `gearPackChecklistMutation` writes a `td_gear_packed_missing` ghost for a
  rendered not-in-closet row, keyed by name. A `qty: 2` row must not become two
  ghosts, nor lose the one it already has — otherwise the Load Map and the pack
  total disagree with the checklist. Name this seam when B is specified.

## 7. What "done" would mean for whichever step ships

- The tier table is **declared in `fixtures/gear-optimizer-engine.json5`** (the
  same treatment `strategyShapePolicy` and `triggerDispositions` got), and
  `GearKit.tests.js` drift-pins the runtime against it — including the
  *boundaries*: 1 night = no change, 2 nights = the second-unit advice, 3+ = the
  rotation advice, 0 = day.
- **The night count reaches the engine rather than being re-derived at the
  display edge**, and it survives the shape gate: `normTripShape` currently turns
  `{nights: 4}` into `'overnight'`, so the count has to travel beside the shape,
  not inside it. One source for the number (`_nightsTxt` and the engine agree).
- English + Spanish copy for every new string (AGENTS.md §5.5), and the
  user-facing surfaces audited (`audit:uikit`, `audit:dashboard-ux`).
- A mutation per boundary — 2 nights behaving like 1, 3+ behaving like 2, and a
  day trip leaking the overnight tier — all caught.