# Hydration & Nutrition Engine — calculation reference

**Owner:** `src/services/HydrationScenario.mjs` (`calculateScenario`)
**Constants:** `fixtures/nutrition-config.json5` (validated by `fixtures/nutrition-config.schema.json`)
**Companions:** `src/services/NutritionService.mjs` (legacy parallel calculator), `js/packing-math.mjs` (packed weight + fuel), `js/route-ui-helpers.mjs` (pace/ETA), `src/views/ActiveTripView.mjs` (`atRouteFeasibility` — window fit)
**Why this file exists:** the constants live in a config with 150 lines of comments and the formulas live in a 1,900-line module. Neither alone can be audited. This is the one place that states what the engine computes, from which constant, and where the remaining gaps are.

> Every number below is read from the fixture or the source at the time of the last edit. If a constant changes here without the config changing, this document is wrong — treat that as a defect.

---

## 1. Inputs and what each one drives

| Input | Read from | Drives | Bound / default |
|---|---|---|---|
| Activity | draft `activity` | rate profile + pace band | `walk` (low) / `hike` (standard) / `run` (aerobic) / `cycle`; default `hike` |
| Effort grade | `effortGrade(draft)` (`src/services/EffortGrade.mjs`), **not** the stored `intensity` mirror | active-term multiplier | `low` 0.78 · `mod` 1.0 · `high` 1.1 · `veryHigh` 1.2 |
| Person weight | `td_user_profile.weight`, else draft | linear in water and kcal | 35–200 kg, default 68 |
| Height / age / sex | profile (optional) | **resting kcal rate only** (Mifflin-St Jeor) | height 50–250 cm, age 1–120, adult ≥ 18 to refine; rate clamped 0.5–1.6 kcal/kg/h, else flat 1.0 |
| Temperature | live weather, else band | **water only** | >25 °C 1.1 · ≥28 °C 1.3 · ≥35 °C 1.5 · else 1.0 |
| Mean elevation | draft `altitudeM` / `meanElevationM` / `elevationM` | **water only** | 2,500 m 1.10 · 4,000 m 1.25 · absent 1.0 |
| Pet companion | `participants[type=pet].selected`, filled from the crew roster when one is recorded | own water/kcal rows | weight 1–300 kg (the crew dog's own kg), default 25 only when the roster has no animal; energy allometric `70·kg^0.75`; life stage ×1.5 / 1.0 / 0.85 on the resting kcal |
| Duration | draft hours/days | active + rest split | 0.5–24 h, 0.5 h steps |
| Route | distance/ascent | active hours (overrides the split), distance-priced kcal | — |

Sex and age have **no** effect on water. Only the optional Mifflin refinement of the resting calorie rate uses them; without all three of height, age and sex the flat `1.0 kcal/kg/h` stands.

---

## 2. Duration, active time and the night

Single outing (`durationDays < 2`) uses the window; a trip of two or more days uses the day model, then two bounds apply to it — in this order:

1. **A known route states the effort, on any number of days.** A draft with a distance (and/or a resolved route) is priced from the route's moving hours; on a multi-day trip those hours replace the day model's walking estimate and may only LOWER the active hours. The difference becomes rest, so the body is still fed for the whole trip.
2. **A stated start → end bounds the hours priced.** `tripWindowHours` (the draft's real span, via `draftWindowHours`) scales a multi-day split that would otherwise charge `days × 24 h`: a 24.6 h window is priced as 24.6 h, not as two 48 h clocks. No stated end ⇒ no bound (and no `tripWindowHours`), so a draft that only says "2 days" keeps the day model.

| Case | Active hours | Rest hours |
|---|---|---|
| Window ≤ 6 h | `max(1, window − 1)` | 0 |
| Window 6–18 h | `min(window, 10)` | `window − active` |
| Route priced (distance known, no stated duration, any day count) | route ETA hours, 0.5 h steps — capped by the day model | the day model's rest + the hours the route does not walk |
| ≥ 2 days | `8×2 + 10×(days − 2)` | `(14+2)×2 + 14×(days − 2)` |
| ≥ 2 days with a stated window | the above, scaled to `tripWindowHours` | `tripWindowHours − active` |

**A window longer than an awake day contains a night.** `singleDayAwakeMaxHrs: 16`, `singleDaySleepHrs: 8`: the night comes out of the window before the remainder is priced as rest, and rest never exceeds the awake day. A 24 h window with 2 h of walking is therefore ~14 h of awake rest, not 22 h — sleep is not resting intake. A normal day out (window ≤ 16 h) is unchanged.

**Breaks** are not part of this split; they belong to the *window fit* check (§7) and to the trip's own window. The window is what the person occupies; the split is what the body does inside it.

---

## 3. Hydration

| Who | Formula (litres) |
|---|---|
| Human | `(hWR · intensityMult · kg · activeH) + (human.restWater · kg · restH)`, × tempMult × altMult ÷ 1000 |
| Pet | `(RER/24 · activeFactor · activeH + RER/24 · stage · restH) · waterMlPerKcal`, × tempMult × altMult ÷ 1000, where `RER = 70 · kg^0.75`; the linear `dWR` formula is the fallback only for a config without `dog.rer` |
| Totals | `human + pet`, rounded to 0.1 L |

| Constant | Value | Note |
|---|---|---|
| `hWR` (low / standard / aerobic) | 3.5 / 5 / 8 ml/kg/h | active term |
| `human.restWater` | 0.6 ml/kg/h | insensible loss; **no** intensity multiplier, but temperature and altitude apply |
| `dog.rer` | `70 · kg^0.75` kcal/day | canine resting energy, NRC allometric scaling |
| `dog.activeFactor` (low / standard / aerobic) | 2.0 / 2.6 / 3.5 | moving costs this multiple of RER per hour |
| `dog.waterMlPerKcal` | 1.0 ml/kcal | dog water tracks the allometric energy figure |
| `dWR` fallback (low / standard / aerobic) | 5 / 9 / 12 ml/kg/h | used only when `dog.rer` is absent |
| `human.minAwakeDayWaterL` | 1.5 L per person per day, **scaled** | a long day out (≥ `minAwakeDayHours` awake) floors each person's share at the base × heat (`environment.tiers`) × altitude (`altitude.tiers`) × the un-resupplied stretch (`+10 %` per day beyond the first, max 1.3 per `minAwakeDayNoResupplyPerDay` / `..MaxMult`). Measured per day, applied to every day of the trip, never a reduction. The result states `waterFloorPerDayL` / `waterFloorMult` / `waterFloorApplied`. |
| `dog.restWater` | 1.5 ml/kg/h (≈36 ml/kg/day) | under the 50–60 ml/kg/day maintenance figure on purpose: the trip is not the dog's whole day |
| `dog.minAwakeDayMlPerKg` | 45 ml/kg on a single day of ≥ `dog.minAwakeDayHours` (6) awake | the dog's version of the human floor, stated per **kilogram** because the human one is litres per person; it follows each animal's own weight, rounds **up** to 0.1 L, and never lowers a figure |
| Rate shown | `humanWater / people / rateHours` | `rateHours` = the window (multi-day: active + rest); a warning string appears above 1 L/h |
| Temperature | `environment.tiers` — 25 / 28 / 35 °C → ×1.1 / ×1.3 / ×1.5, **heat only** | a cool or cold trip is ×1.0. There are no cold tiers: 12 °C is priced as a no-op, and the result states `temperatureC` + `temperatureMultiplier` so the dev basis can show that instead of implying a contribution |

---

## 4. Nutrition

| Quantity | Formula | Constants |
|---|---|---|
| Human kcal, route known | `kcalPerKgKm · kg · km + 0.9 · kg · (ascent/100) + restKcal · kg · restH` | hike 0.6 · walk 0.5 · run 1.0 · cycle 0.35 · fallback 0.55 kcal/kg/km |
| Human kcal, no route | `hCR · intensityMult · kg · activeH + restKcal · kg · restH` | hCR 3.5 / 5.5 / 10 kcal/kg/h |
| Resting kcal rate | flat `1.0`, or Mifflin `(10·kg + 6.25·cm − 5·age + sexOffset)/24/kg` | male +5, female −161; only when height+age+sex are stated, adult, and inside 0.5–1.6 |
| Pet kcal | `RER/24 · activeFactor · activeH + RER/24 · stage · restH` | `RER = 70 · kg^0.75`; stage 1.5 / 1.0 / 0.85 on the rest term; linear `dCR` only as the fallback |
| Protein | `humanCalories · 0.15 / 4`, rounded to 5 g | — |
| Food carried | `resupply.foodToCarryKg` = the picked meals' real dry weight (`foodKgCarried` input) when stated, else `foodKg` | the food cap and every leg measure THIS; `foodKg` stays the calorie requirement, so a heavy low-energy meal cannot hide behind a density estimate |

`stressCal.bonus` is deliberately **1.0**: heat already slows the pace, so a bonus on top would double-count. Altitude is not applied to calories for the same reason (see §8).

---

## 5. Electrolytes

| Quantity | Formula | Constants |
|---|---|---|
| Tabs | `ceil(humanWater × tabsPerL)` | 1.5 tabs/L normal; 2.0 when tempMult ≥ 1.4 (the 35 °C tier only) |
| Packed weight | `tabs × 0.005 kg` | — |

Tabs are tied to **water volume**, never to hours: a stationary hour adds no sweat and no tab.

---

## 6. Food weight

| Model | Constant | 1,000 kcal weighs |
|---|---|---|
| Checklist "Food to pack" | `consumables.kcalPerKg: 4000` | 0.25 kg |
| Packing estimate (`js/packing-math.mjs`) | `packingMath.kcalPer100g: 400`, `gramsPerKcal: 0.25` | 0.25 kg |

Both now sit at ~4 kcal/g. The packing constant used to be 125 kcal/100 g (a wet/canned density), which packed a 3,000 kcal day as 2.4 kg; that was corrected in this pass, and `js/packing-math.tests.js` pins the fallback to the fixture.

Fuel is sized as `ceil(days) × boilsPerDay × 4 g` with 10 % headroom, and the smallest canister that holds it.

---

## 7. Window fit and breaks (Active Trip)

| Quantity | Rule |
|---|---|
| Base speed | hike 4.5 · walk 5 · run 9 · cycle 15 km/h |
| Ascent | +1 min per 10 m (when the route has no elevation profile; a profile uses `PaceEngine.etaForProfile`) |
| Breaks | 10 min per moving hour — **day plans only**; a sub-day outing is compared on walking time alone |
| Moving time | `km / pace + ascent/10 min` |
| Nights | 8 h sleep + 45 min pitch per night removed from the window |
| Day budget | 10 usable hours, capped by daylight and by the chosen window |
| Verdict | `needed / available` > 1 infeasible · > 0.85 tight · otherwise fits |
| Pace bands | walk 4.0–5.0 · hike 3.0–4.5 · run 8–12 · cycle 15–25 km/h; the grade sits at 25 / 50 / 75 % of the band |

---

## 8. Known gaps (deliberately not closed here)

1. **Altitude has no source on most paths.** The tiers are wired, but only an explicit `altitudeM` / `meanElevationM` / `elevationM` on the draft feeds them. Routes carry ascent, not mean elevation, so until a route or the designer supplies an elevation the multiplier stays 1.0.
2. **Altitude is not applied to calories.** `stressCal.bonus` is 1.0 for the same reason: the model avoids stacking corrections on an already-estimated effort. Revisit as one decision, not two.
3. **Sex is only an offset**, so a small-framed person and a tall one differ only through weight and the optional Mifflin rate. Water has no body-composition term at all.
4. **Pet weight is allometric now** (`70·kg^0.75` plus an activity factor, water at ~1 ml/kcal), read from the dog's own crew record. The remaining approximation is the activity factor band, not the size scaling. A dog's water is not sized by body surface area separately — it follows energy.
5. **Legacy twin.** `src/services/NutritionService.mjs` still carries its own copy of the formulas for its callers. It reads the same fixture, so the constants cannot diverge, but the arithmetic can.

## 9. One plan, one answer — who reads what

The engine is only half the contract. The other half is that every surface asks the **same question**: *what does this trip's plan state?* That question has exactly one answer function, `tripPlanResult(draft)` in `src/services/HydrationScenario.mjs` (published as `window.HydrationScenarioCalculator.tripPlanResult`):

| Order | Source | When |
|---|---|---|
| 1 | `frozenTripResult()` | the trip is deployed — the plan it STARTED with (`td_hnp_frozen_plan`, anchored to `mission_deployed_at`; shape `v: 6` stores the WHOLE plan — v1 stored only the four pack amounts with no calories, and v2 could hold a snapshot a pre-gate build froze from the dashboard simulation, so both are ignored and the trip re-freezes from its own draft) |
| 2 | `calculateScenario(tripDraftScenario(draft))` | no deploy stamp — the engine on the trip draft |

Readers of the trip plan (all through that function or the bridge member of the same name):

| Surface | Reads | Note |
|---|---|---|
| Hydration & Nutrition panel | `tripPlanResult` / `frozenTripResult` + `resultFromRows` | the only WRITER of a frozen plan and of stepped amounts |
| Hydration card (compact widget) | `tripPlanResult` → dashboard scenario (`dashboardScenario()`) → draft | a deployed trip's plan wins on the dashboard too; with no trip running the card answers the dialled scenario, per day |
| Gear Pack (derived Water Carry / Food / Tabs rows) | announced `td:hydration-changed` result **+ `applyPlanAdjust`** → frozen `tripPlanResult` → **only with no trip running**, `sandboxPlanResult` (the dialled dashboard scenario through the engine; it refuses while a trip runs) → `tripPlanResult` / `calculateScenario(readTripDraftScenario())` (+ `applyPlanAdjust` on every one of those paths, including the last-word row fallback) | the announcement is the panel's own result for this trip, AND the stepped amounts are applied on top of it: a bare announcement is the engine's requirement, which is how the checklist quoted 4.4 L beside the card's 1.1 L. Its rows render in ONE plan section above the gear groups |
| Active Trip companion (status chips + per-member) | `tripPlanResult` | was a live recomputation; could disagree mid-trip |
| Trip Dialer live row / water cell | `tripPlanResult` (via `readHydrationResult` / `readHydrationTargetL`) | same |
| Water Radar (nearby trails) | `frozenTripResult` → engine with `weatherPrimary: true` | live branch needs the radar's own temperature choice |
| Journal day prefill | `tripPlanResult` | entries created after deploy must not open on a different plan |

Two things are deliberately NOT the plan's answer, and neither may become one:

- **A checklist spelling** (`Water Carry 0.9L`), which is a step the planner itself recorded — the user's figure, replacing the plan's row amount. Names and amounts outside the checklist are not sources.
- **A stored `totalList` / closet row.** The Gear Pack's old fallback here is how a `Water Carry 0.3L` could sit in the pack while the card and planner stated `0.9 L + 0.2 L`.

The freeze is not a lock. A trip already running can pick up corrected engine numbers through ONE explicit act — `recalculateTripPlan(draft)` in the same service, published on the bridge, no longer offered by any visible control — the Hydration & Nutrition plan card's "Recalculate plan" button was hidden on request (2026-11-23), so the act survives for code but the UI does not carry it (its confirmation still states the numbers it replaces). It re-derives the plan from the trip's current details, rewrites this trip's snapshot (the deploy stamp is untouched), and announces `td:hydration-changed` so the Gear Pack and every other listener repaint from the new answer. Nothing else may write the snapshot: readers ask, the owner and this one action write.

Rule for new work: a surface that displays water, food, tabs or the resupply plan calls `tripPlanResult` (or the bridge member). It does not call `calculateScenario(tripDraftScenario(...))` itself — that is the second answer this section exists to prevent.

## 10. How to audit this

```bash
node src/services/HydrationScenario.tests.js   # engine math, pinning the constants' effects
node js/packing-math.tests.js                  # packed food + fuel
npm run audit:hydration-plan-readers           # every surface asks tripPlanResult (see §9)
node scripts/audit-hydration-plan-readers.tests.js   # the gate still catches a recomputation
npm run validate-config -- --validate-only     # fixture against its schema
```

Any change to a constant must come with an assertion that fails at the old value — the tests name the constant they pin, so a silent retune shows up as a red test rather than a quiet planning change.

## 11. Change log

| Date | Change |
|---|---|
| 2026-12-10 | **The route's claim and the priced hours are two facts** (user report: "10 h active inside a 12.3 h window" — the basis printed "Route · 10 h active", which was the day model's `dayWindowActiveMaxHrs` ceiling, and a route whose estimate ran past the window had been discarded entirely, distance included). `tripDraftScenario` now carries `routeEstimateHours` / `routeEstimateKm` / `routePriced` on the scenario and `calculateScenario` echoes them on the result, so the dev basis states the route's own estimate (with its length) beside the active hours actually charged and why — `from the route`, or `day model (route estimate N h ≥ window W h)`. The calorie row names the model and the reason: `distance (per kg·km)`, `rate (route runs past the window)`, `rate (route distance unavailable)`, `rate (no route)`. Pricing is unchanged: a route longer than the stated window still does not price the effort. |
| 2026-12-10 | **Auto-fill spreads its top-up servings** (user report: "add variety … 13 servings of one granola bar is a bit boring"). The floor pass restarted at the heaviest serving that fit the deficit every round, so every extra portion landed on the same meal. Among the servings that fit, the one with the fewest so far wins (heaviest as the tie-break), so the extras are distributed across the meals the day already carries; the total still reaches 100% with the same overshoot rule. |
| 2026-12-09 | **A multi-day trip is priced as the trip it is** (user report: an 11.5 km two-day trip, 24.6 h — 07:00 → 07:36 — read "16 h active" and 9,175 kcal). Two defects: (a) route pricing was skipped entirely for `days >= 2`, so the day model's `8×2` walking hours priced an 11.5 km outing as 16 h of hiking; a known route now states the active hours on any day count (capped by the day model, may only lower it). (b) the split charged `days × 24 h` regardless of the stated span; a multi-day draft with a real start → end now passes `tripWindowHours` and the split is scaled to it, so 24.6 h is priced as 24.6 h (`active + rest = window`). A draft with no end states no window and keeps the old figures — `durationDays` alone is still "days × the day model". A scenario-level `activeHours` is honoured for multi-day trips too (the route's hours, or a caller's own). |
| 2026-12-09 | The dev basis states the multipliers it used instead of leaving them implied: the temperature row ends `· ×1 (no heat adjustment)` (the heat tiers start at 25 °C), and the water-floor row names the un-resupplied stretch (`(no resupply ×1.1)`) — the `×1.1` a reader could mistake for the pets. `calculateScenario` now publishes `temperatureC`, `temperatureMultiplier` and `waterFloorNoResupplyMult`. |
| 2026-11-22 | `tripPlanResult` added as the ONE plan answer; Active Trip, Trip Dialer, Water Radar and journal prefill moved onto it. Gear Pack's trip-list/closet amount fallback removed. |
| 2026-11-22 | The dashboard hydration card states a deployed trip's frozen plan instead of the dialled dashboard scenario, so the card and the trip share one scenario. |
| 2026-11-22 | The card's trip branch and the planner's hero both ask `tripPlanResult` — one temperature resolution of one draft. They used to answer `tripDraftScenario(draft, { weatherPrimary: true })` and `readTripDraftScenario()` respectively, so the same day out read 1.1 L beside 0.4 L. |
| 2026-11-22 | A deployed trip can recalculate its frozen plan (`recalculateTripPlan` + the plan card's "Recalculate plan" action), so a corrected engine reaches a trip already running; the deploy stamp is kept and the new plan is announced on `td:hydration-changed`. |
| 2026-11-23 | A single day out prices its WHOLE WINDOW, not just the walking: the route prices the effort and `windowHours` prices the span, so the hours not walked are rest at the resting rate (a 1 h walk inside an 11 h day now plans 0.7 L for the person instead of 0.3 L). On top of that, a day of ≥ `human.minAwakeDayHours` awake plans at least `human.minAwakeDayWaterL` per person (config floor, 1.5 L / 6 h; never lowers a figure, trip days and quick outings untouched). The floor is a planning figure, not a prescription — the estimate note still says drink to thirst and carry a reserve. |
| 2026-11-23 | The floor is no longer flat (user request): it scales with the day's heat (`environment.tiers`), its altitude (`altitude.tiers`) and the longest un-resupplied stretch of the trip (+10 % per day beyond the first, capped at 1.3). It is now measured per day and applies to every day of a trip — still only upward, and the result states the per-day floor, its multiplier and whether it bound. |
| 2026-11-23 | The same floor for the dog, stated **per kilogram** (`dog.minAwakeDayMlPerKg: 45`, ≥ `dog.minAwakeDayHours: 6` awake, single day): the human floor is litres per person, so giving it to an animal would plan 1.5 L for a terrier. Each animal's share is floored at 45 ml × its own kg, rounded up to the printed 0.1 L; a trip day or a quick outing is untouched, and the floor never lowers a computed figure. |
| 2026-11-23 | The animals' water share is STATED, not inferred (user report: "missing pet water" — the checklist drew Pet Food and no Pet Water). `splitConsumables` honours `petWater` when the result carries it (the remainder still wins when an explicit human step leaves more), at 0.01 L so tens of millilitres cannot round away; `resultFromRows` publishes `petWater` in the frozen snapshot; `FROZEN_PLAN_VERSION` moved 3 → 4 so snapshots that never stated it are discarded and re-derived. |
| 2026-11-23 | The animals' shares are read from the plan that STATES them (user report: "still not showing the pet water separated row" — the pack drew Pet Food 0.02kg and no Pet Water). A snapshot whose AGGREGATE lost the pets' litres still carries `pets: [{ weight, waterL }]`, the per-animal figures the engine priced at 0.01 L; `splitConsumables` reads them when the aggregate states no pets' share, so the separated row survives the rounding. `FROZEN_PLAN_VERSION` moved 4 → 5: a snapshot frozen from rows that had already lost the row has no per-animal figures to read, so it is discarded and re-derived. |
| 2026-12-11 | **A plan that does not know the meals' water is never recorded** (user report: "water for cooking disappeared after I packed"). `tripPlanResult` prices `opts.cookWaterL` only when the caller states it, and it returned a frozen plan AS IS — so a first answer taken by a caller that had no meal picks (`tripPlanResult()` bare) froze `cookWaterL: 0` into the trip, and `deriveHydrationRows` then emitted no `Cook & soak water` row: the share line under Water Carry vanished for the rest of the trip, with no later caller able to put the figure back. The freeze now requires the option to be PRESENT (`cookWaterL: 0` stated by a trip with no cooked meals still records); the planner panel's `_freezePackRows` hands over `cookWaterL` + `foodKgCarried` like every other caller; `FROZEN_PLAN_VERSION` moved 5 → 6 so snapshots taken while a bare call could record are discarded and re-derived. |
| 2026-11-23 | The plan card no longer renders that button (user request: hide it). `recalculateTripPlan`, the panel's `_recalculatePlan` and its confirmation copy stay, so the act is reachable for code; no surface offers it, and its `recalculatePlan` / `recalculateHint` i18n keys were removed with the button. |
| 2026-11-22 | **The dashboard simulation never reaches a trip** (user instruction). The dialled scenario has ONE home, `sandboxPlanResult` / `sandboxScenario`, which refuse while `tripRunning()` and mark what they answer so `freezeTripResult` refuses it. The Gear Pack, the planner's confirm, the card and the meal-coverage bar all resolve through it or through `tripPlanResult`; `td:hydration-changed` announcements that carry a trip plan say so (`detail.trip`) and the pack ignores an unmarked one mid-trip. `audit:hydration-plan-readers` fails any surface that builds `calculateScenario(dashboardScenario(…))` itself. |
| 2026-11-22 | A one-day draft's `durationHours` is its WINDOW, not the `durationDays: 1` placeholder × 8 h: 08:00 → 17:34 (9.57 h) planned 8 h, losing the rest hours inside the outing. |
| 2026-11-22 | Pet `restWater` 0.9 → 1.5, standard `dWR` 8 → 9 (under-watered dogs). |
| 2026-11-22 | Altitude tiers applied to water (`altitudeM` on the scenario). |
| 2026-11-22 | Single-day rest no longer charges sleep (awake day 16 h, night 8 h). |
| 2026-11-22 | Packing density 125 → 400 kcal/100 g (wet/canned → packed). |
