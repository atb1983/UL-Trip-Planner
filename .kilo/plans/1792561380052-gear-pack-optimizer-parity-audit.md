# Gear Pack Checklist · Recommendation & Ultralight Engine — Deep Audit

**Date:** 2026-10-21
**Scope:** `GearPackCore.mjs`, `GearPackWidget.mjs`, `GearPackRender.mjs`, `GearPackEditModal.mjs`,
`GearWeightWidget.mjs`, `GearOptimizerPanel.mjs`, `GearClosetPanel.mjs`, `GearKit.mjs`,
`GearLogicCore.mjs`, `gearClosetStore.mjs`, `fixtures/gear-optimizer-engine.json5`,
`server/rpc/gear-*.js`, and the five gear gates.
**Method:** full source read of every surface + server handler, plus four independent deep passes.
Every finding below was re-verified against source before being recorded.

---

## 1. Verdict

**The core is good. The seams are not.**

`GearPackCore.mjs` (6,394 lines) is genuinely well-built: zero `innerHTML`, zero inline event
handlers, zero `eval`/`new Function`, zero `alert`/`confirm`, zero un-awaited promises, zero
TODO/FIXME/HACK, and 3,689 lines of tests that build a real `vm` sandbox with the actual
`GearTaxonomy` / `GearKit` sources injected — so engine drift is genuinely caught, not asserted.

The problem is one sentence long:

> **The same fact is computed in five to nine places, and the copies disagree.**

Dead weight has **6** implementations. Base weight has **9** definitions, **3** of them labelled
"base weight" in the UI. The weight resolution has **5** seams. The **condition vector** — the
weather and trip facts a recommendation is a function of — has **11 axes**; the simulator and the
checklist read **8 of them through different paths**, and **2 (duration, companions) the simulator
cannot express independently of the draft**. Recommendation parity between the optimizer's
simulator and the checklist is **documented as optional** in the parity gate itself.

And the server, which is the part most audits find worst, is the strongest part here: ownership
is enforced on every gear query, DTOs are explicit projections, a cross-user delete test exists,
and `seedCategoryServer` is hardened against Mongo operator injection.

### At a glance

| Area | State | Headline finding |
|---|---|---|
| **Recommendation parity** (simulator ↔ checklist) | ❌ broken | The two surfaces assemble **different condition vectors** — 8 of 11 axes are read through a different path on each side, and **duration + companions cannot be expressed by the simulator at all** (§4.4). The parity gate **exempts** every case where they diverge (§4.3) |
| **Dead weight** | ❌ broken | 6 implementations; the Active Trip pane reads the used-state map by **raw** key, so it can say "0 g" while the checklist says "480 g" (§5.1) |
| **"Tag Low Utilization"** | ❌ dead button | Normalises a lookup into a raw-keyed map — it can never tag anything (§5.1 D2) |
| **Base weight** | ❌ mislabelled | 9 definitions, 3 labelled "base weight"; achievements measure the designer's **kg goal**, not the packed weight (§5.2) |
| **Weight resolution** | ⚠️ 5 seams | The Weight Breakdown card ignores the user's own typed weight (§5.3) |
| **Accessibility** | ❌ broken | The pack checklist is **mouse-only**; 3 modals claim `aria-modal` with no trap; **zero** `aria-live` (§6) |
| **i18n** | ❌ broken | `GearWeightWidget` is English-only in 15 places; Spanish users see a **mixed-language card** (§7) |
| **Engine fixture** | ⚠️ 50 % inert | ~1,300 of 2,590 lines are read by nothing, and use a different key shape than the runtime (§8 G1) |
| **Gates** | ⚠️ leaky | 3 owned keys ungated; the "no window globals" test is a **tautology** (§8 G5, G6) |
| **Server** | ✅ good | Ownership enforced everywhere; only schema-bounding and rate-limit gaps (§9) |
| **Performance** | ⚠️ | ~1 M inner iterations per keystroke; unbounded listener growth (§10) |

**The single most important finding is §4 — the simulator and the checklist do not agree, and the
gate that could have caught it explicitly exempts the cases where they disagree.** The mock
forecast in non-active mode is *not* the bug and stays; the bug is that the two surfaces build
different condition vectors, and that the gate is written to tolerate exactly that.

---

## 2. What must not be broken

These are correct today and are load-bearing:

| Property | Where |
|---|---|
| Both recommendation surfaces call the same engine functions (`requiredLayersForMode`, `suggestFor`, `selectStrategyItems`) | `GearKit.mjs` |
| The pack's plan is built once per condition set and cached; a badge cannot come from a different plan than its row | `GearPackCore.mjs:2757-2802` |
| `GearLogicCore` documents the two UL targets correctly (5.0 kg total vs 4.5 kg base) | `GearLogicCore.mjs:178-194` |
| The gear-name key is normalised through one seam (`_normGearName` → `window.GearNameKey`) | `GearPackCore.mjs:1492` |
| `audit:gear-parity` mounts the real panel in a real harness and refuses to sweep if the harness shape changes | `scripts/audit-gear-parity.mjs` |
| Gear RPC ownership is `{ userId, name }` everywhere; the name is a scoped selector, never a scope | `server/rpc/gear-items.js` |

---

## 3. Root cause

`GearKit.strategyPlan(mode, opts)` is the documented **single entry point** for
mode × weather × activity × shape (`GearKit.mjs:2262-2269`).

- **The Gear Checklist calls it.** `GearPackCore._tripPlan` → `gk.strategyPlan(mode, {...})`
  (`GearPackCore.mjs:2785-2796`).
- **The Gear Optimizer never calls it.** It calls `GK.requiredLayersForMode(...)`
  (`GearOptimizerPanel.mjs:1087`), `GK.suggestFor(...)` (`:1690-1702`) and
  `GK.selectStrategyItems(...)` (`:3118`, `:5315`) **directly**, assembling its own arguments.

Same engine, two argument assemblies. Every divergence in §4 is a difference between those two
assemblies. `strategyPlan` already resolves band, weather token, severity, activity and shape
correctly (`GearKit.mjs:2287-2346`) — the optimizer simply does not go through it.

**The fix is to make the optimizer call `strategyPlan` too.** That removes the divergence class by
construction rather than by patching N argument lists.

### 3.1 The deeper root cause: each surface builds its own condition vector

This is the one that actually breaks the user's requirement, and it is upstream of every
divergence in §4.1.

| | Gear Checklist | Gear Optimizer |
|---|---|---|
| Reader | `GearPackCore._getWeather(draft)` (`:2423-2593`) | `GearOptimizerPanel._getTripWeather()` (`:352-369`) |
| Source | the **live forecast** via `window.__tdWeatherService` / `WeatherInteractor` / `WeatherService`, plus the trip **envelope** band (`:2440-2465`) | the **designer's draft text field** `td_shell_designer_draft` |
| Produces | `tempLow`, `tempHigh`, `rain` (%), `windKmh`, `uvi`, `precipMm`, `snowMm`, `hasLive` | `{ temp, weather: 'rain'\|'snow'\|'wind'\|'clear' }` — a **bare token** |

So the checklist answers with a **measured** trip (3 °C low, 65 % rain, 42 km/h wind, UV 7) and
the optimizer answers with a **typed** trip (3 °C, "rain"). Even after the user clicks
**"📍 Use Active Trip"** (`:4425`), the simulator receives a *token* while the checklist reasons
over *numbers* — and a token carries no magnitude, so the engine's severity ladder answers
"advisory" where the checklist's answers "critical" (`GearKit.weatherSeverity:1837-1849`).

The simulator's temperature is **already** semantically the trip's low — its pill is labelled
**"Coldest:"** (`panel.gearOptimizer.coldest`, `:4418`) and its picker says *"Set the coldest
forecast temperature"* (`:4420`). So the *vocabulary* is right; only the **source** is wrong.

**Fix:** export a read-only accessor from `GearPackCore` for the trip's weather context, and make
`_getTripWeather()` use it. The "Use Active Trip" button then loads **the checklist's own
condition**, and the two surfaces are literally answering the same question.

**To be precise about what is *not* wrong.** The mocked forecast in non-active mode is **correct
and should stay**: the checklist plans from `MockWeatherProvider` (`:2439`) and from the draft's
`intensity` (`:2553`/`:2559`), because there is nothing better to plan from. The simulator exists
precisely to give the user a real condition to reason about. The defect is **not** "the forecast
is mocked" and **not** "the surfaces use different sources" — it is that **the surfaces assemble
different condition vectors from those sources, and on two axes (duration, companions) only one
of them can express the condition at all.** §4.4 is the full statement.

---

## 4. Recommendation parity — the explicit requirement

> *the gear optimizer live simulator and the gear checklist will show the same recommendations
> under the same weather conditions*

### 4.1 The thirteen divergences

| # | Input | Gear Checklist | Optimizer simulator | Effect under the same weather |
|---|---|---|---|---|
| **P0** | **Weather source** | the **live forecast** (`GearPackCore._getWeather`, `:2423-2593`) | the **draft's text field**, reduced to a token (`GearOptimizerPanel._getTripWeather`, `:352-369`) | **The surfaces are not looking at the same weather at all.** See §3.1. |
| **P1** | Band | `bandForTemp(tempLow)` — the trip's **coldest**, from the live forecast (`GearPackCore.mjs:2760, 2786`) | `bandForTemp(_simTemp)` — the draft's `lowTemp`, or the slider (`:2036`, `:7458`) | The **vocabulary already matches** (the pill says "Coldest:", `:4418`) but the **source does not**: a draft `lowTemp` of 5 °C against a live trip low of −3 °C plans two different bands. |
| **P2** | Weather token | `normWeather(raw, tempLow)` — **tempLow passed** (`GearKit.mjs:2301`) | `GK.normWeather(input)` — **tempLow NOT passed** (`GearOptimizerPanel.mjs:119`) | The **cold + light-rain rule cannot fire in the simulator** (`GearKit.mjs:1831`). See §4.2. |
| **P3** | Weather magnitude | Always structured: `{rainPercent, windKmh, uvi, precipMm, snowMm}` (`GearPackCore.mjs:2793`) | Bare token for classic keys; `{rainPercent:65, windKmh:45}` only for `downpour`/`gale`/`storm` (`:94-113`) | The simulator's `rain` is **advisory** (no magnitude); the checklist's 65 % rain is **critical**. Same word, different gear. |
| **P4** | Shape | `_tripShape(draft)` — can be `'multi'` | `_simShape()` returns `'day'` or `'overnight'` — **never `'multi'`** (`:1014-1017`) | A 3-day trip: the checklist plans `'multi'` (3 days of food), the simulator plans `'overnight'` (2 days). `GearKit.normTripShape` explicitly keeps `'multi'` its own answer (`GearKit.mjs:1672-1685`) — the panel's caller never passes it. |
| **P5** | Activity | `normActivityId(draft.activity)`, `'any'` → `'hiking'` (`:2778-2779`) | `_activeAct`, `'all'` → `'any'` (`:1083`) | Different catalog row set for the same trip. |
| **P6** | UV index | `wxCtx.uvi` from the forecast | `_simUvi`, `null` by default (`:106`) | The `eyewear` role fires for the checklist and not for the simulator. |
| **P7** | Mode | `_gearMode()` — the stored strategy (`:2781`) | `_mode` — the panel dropdown | The two can answer different strategies for the same trip. |
| **P8** | Per-layer pick | The detector's own rule + promotion of the user's own closet item | `GK.selectStrategyItems` | The gate reports this as `packPickDiffs` and **never fails on it** (`audit-gear-parity.mjs:453-454`). |
| **P9** | Worn/carried bucket | `GearPackCore._countsAs` (`:4146-4178`) | `GearOptimizerPanel._simRole` (`:3787-3802`) | The simulator's "skin-out" total and the checklist's Weight Breakdown disagree — and a shell in rain counts as *worn* in one and *packed* in the other, so the total **drops when the weather worsens**. |
| **P10** | Activity default | `normActivityId(draft.activity)`, `'any'` → **`'hiking'`** (`:2778-2779`) | the **ladder** uses `'any'` (`:1083`); the panel's **own pack projection** uses `'hiking'` (`:3893`, `:4822`, `:5357`) | **The optimizer's ladder violates the rule the checklist's ladder enforces.** With `actKey='any'`, `matchAxes` (`GearKit.mjs:2421`) matches every row on the activity axis, so the catalog mixes cycling + trail picks — exactly what `GearPackCore.mjs:4993-4997` says must not happen: *"the catalog can't mix cycling + trail picks on a generic trip."* **One panel, two activity defaults.** |
| **P11** | Shape — **inside one file** | `_tripShape(draft)` → can be `'multi'` | `_simShape()` (`:1014-1017`) **collapses `'multi'`→`'overnight'`**; `_tripStyle()` (`:1030-1032`) **preserves it** | The optimizer uses **two different shapes**: `_simShape()` for the ladder (`:1088`), catalog (`:1693`), per-role trim (`:3089`) and kit cards (`:3105`); `_tripStyle()` for the consumable load (`:3858`), the pack-summary label (`:5706`) and the clipboard export (`:7876`); and the raw `_simTripStyle` for `_catInShape` (`:2641`). So on "Multi-Day Trek" the panel's **gear** is planned as `overnight` while its **food** is loaded as `multi` (3 days). The engine keeps `'multi'` distinct **on purpose** (`GearKit.mjs:1633-1636`). |
| **P12** | **Duration** | `draft.durationDays` / `nights` / `durationHours` → the shape's `minDaysByShape` | **no simulator control.** `_simConsumables` reads `td_shell_designer_draft.durationDays` **directly** (`:3850-3853`) | The simulator's Trip Style control does not control its own consumables. A 3-day draft with the simulator on "Day Fastpack" loads `consumableLoad({shape:'day', days:3})` → **3 days of food on a day fastpack**. The duration is invisible to the user while driving the number. |
| **P13** | **Companions** | `_hasCompanionPet(draft)` (`:1234-1270`) + `_tripPartyPets` (`:1203-1224`) vs the `crew_partners_list` roster → the **Companion (dog gear) category is hidden unless the trip has a pet** | **no control, and the engine has no companion input at all** — `strategyPlan` takes no party/pet argument, and `SUGGEST['Companion']` (`GearKit.mjs:2885-2891`) is planned unconditionally | The checklist says "no dog gear, no pet on this trip"; the optimizer's Companion column always answers with `Dog Booties` / `Dog Pack` / `Dog Sleeping Pad`. **The two surfaces can never agree on companion gear.** The engine's `COVERAGE_MODEL['Companion']` (`:1350`) and `STRATEGY_SHAPE_POLICY.day.Companion` (`:1585`) already trim `dog-sleep` for a day trip — but nothing trims the category itself for a petless trip. |

### 4.2 The cold + light-rain rule is unreachable

`GearKit.normWeather(raw, tempLow)` carries the pack's conservative refinement:

```js
// GearKit.mjs:1831
if (n > 10 && tempLow != null && Number(tempLow) <= 8) return 'rain';
```

It lives **only in the numeric-string branch** (`:1828-1833`). The structured-object branch
(`:1799-1816`) uses the fixture's `rain.advisoryMinPercent` (20 %) and **never consults `tempLow`**.

Both surfaces pass structured input — the checklist always
(`GearPackCore.mjs:2793`), the optimizer for severity picks. So:

- **15 % rain at a 3 °C low → `'clear'` → no shell required, on both surfaces.**
- `fixtures/gear-optimizer-engine.json5:589` declares the rule is *"folded into
  `GearKit.normWeather`"* — for structured input it is not.
- `GearKit.mjs:2326-2333` states the token is *"the ONLY carrier"* of that rule — it is carried by
  a branch no caller reaches.
- `GearPackCore._detectMissingMandatory:4976` still computes the cold rule (`isWet`) but only
  consumes it in the **degrade** branch (`:5018`), i.e. when the engine is absent.

This must be fixed in the engine, once, and both surfaces inherit it.

### 4.3 The gate exempts exactly the cases that diverge

`scripts/audit-gear-parity.mjs:940-941`:

```js
const siblingExempt = scenario.mode !== 'recommended'
  || (planNames.join('|') !== packPlanNames.join('|') && !scenario.weather.structured);
```

- **Every Ultralight scenario is exempt** — the sibling (surface-vs-surface) comparison never runs.
- **Every classic-token weather whose plans differ is exempt** — i.e. the token-vs-magnitude
  split in P3 is a permanent exemption.
- The pack's mode is **forced** to `'recommended'` in the fixture (`:791`), so UL is never compared.
- `packPickDiffs` (P8) is reported, never failed.
- The comparison is **containment in one direction** (`packOwned ⊆ panelAnswerNames`), not equality.

The gate's own header says it *"is the only check that mounts BOTH surfaces over the same
conditions"* — but it exempts the conditions where they disagree. **Satisfying the user's
requirement means removing those exemptions**, which is the acceptance criterion for §4.

### 4.4 The condition vector — the whole of it, and where each axis is read

The invariant is stated over a condition vector. This is every axis of it, and where each side
reads that axis. **Eleven axes. Eight are read through a different path on each surface. Two of
them — duration and companions — the simulator cannot express independently of the draft, and one
of those (companions) the engine cannot express at all.**

| Axis | Gear Checklist reads it from | Optimizer reads it from | State |
|---|---|---|---|
| `tempLow` | `wxCtx.tempLow` — the live/mock forecast, else the draft's `lowTemp`, else an `intensity` default (`:2559`) | the `_simTemp` slider (`:83`) | same meaning ("coldest"), different source |
| `tempHigh` | `wxCtx.tempHigh` (`:2552-2555`) | — | not on the ladder |
| `rainPercent` | `wxCtx.rain` — the live `c.rain` (`:2490`), else the draft's `precipChance` (`:2569`) | a **weather key** (`:92-98`) | **magnitude lost** |
| `windKmh` | `wxCtx.windKmh` (`:2488`), else the draft's `windMax` (`:2565`) | a **weather key** | **magnitude lost** |
| `uvi` | `wxCtx.uvi` — the live `c.uvi` (`:2497`) | `_simUvi` (`:106`) | both settable |
| `precipMm` / `snowMm` | `wxCtx.precipMm` / `snowMm` (`:2491-2492`) | — | **absent from the simulator** |
| `activity` | `draft.activity` → `normActivityId` (`:2778`) | `_activeAct` → `'any'` in the ladder (`:1083`), `'hiking'` in the pack projection (`:3893`, `:4822`, `:5357`) | **two defaults inside one panel** |
| `shape` | `_tripShape(draft)` (`:2747`) | `_simShape()` (`:1014-1017`) vs `_tripStyle()` (`:1030-1032`) | **two shapes inside one panel** |
| `durationDays` | `draft.durationDays` / `nights` / `durationHours` → the shape's `minDaysByShape` | `td_shell_designer_draft.durationDays`, read **directly** (`:3850-3853`) | **no simulator control** |
| `companions` | `draft.dogComing`/`hasDog`/`petCount`/`crew` + `crew_partners_list` + `lastApiResult` + the `dog-coming` checkbox (`:1234-1270`) | **nothing** | **no simulator control, and no engine input** |
| `mode` | `_gearMode()` — the stored strategy (`:2781`) | `_mode` — the panel dropdown | two sources of the same three values |

**The engine's own seam is narrower than the condition vector.** `GearKit.strategyPlan(mode, opts)`
accepts `tempLow`, `tempHigh`, `activity`, `weather`, `uvi`, `shape` — and **nothing else**
(`GearKit.mjs:2279-2308`). `GearKit.consumableLoad(opts)` accepts `tempKey`, `shape`, `days`. So:

- **duration** reaches the engine only as `days` on the consumable load — never as a plan input.
- **companions** reach the engine **not at all**: `strategyPlan` has no party argument, so the
  Companion category is planned for every trip, and only the **checklist** filters it on the pet
  state (`_hasCompanionPet`). The optimizer's Companion column is unconditional.

This is why §4.1 needs P10–P13 as well: the divergence is not only "the two surfaces read the
same axis differently" — on two axes **one surface can express the condition and the other
cannot**.

---

## 5. Correctness findings

### 5.1 Dead weight

**Canonical rule** (documented at `GearPackRender.mjs:196-200`): *packed **and** the used-state
entry is **strictly `false`**. `true` = used. **No entry = undecided**, not dead weight.*

| Site | file:line | Key handling | Weight source | Correct? |
|---|---|---|---|---|
| Pack summary | `GearPackRender.mjs:243-246` | normalised | override-aware | ✅ |
| Edit Pack → dead weight tab | `GearPackEditModal.mjs:343`, `:652` | normalised | `ctx.rowWeight` | ✅ |
| Trip Summary card | `SummaryFullWidget.mjs:911-914` | normalised | `_sfRowWeight` | ✅ |
| Active Trip snapshot | `ActiveTripView.mjs:11608` | normalised | `_atRowWeight` | ✅ |
| **AT gear pane (4 sites)** | **`ActiveTripFullWidget.mjs:3911`, `:4009`, `:5006`, `:5109`** | **RAW** | **raw `adiItem.wt`** | ❌ |
| **Tag-low-utilization tagging** | **`GearPackCore.mjs:5830`** | **normalised lookup into a raw-keyed map** | — | ❌ |

- **D1 (High).** The AT gear pane reads `td_gear_used_state` by raw name while five other surfaces
  normalise. With a decorated key (`'Puffy Jacket 🧥'` vs `'Puffy Jacket'`) the AT hero says
  *"0 g · No dead weight"* (`ActiveTripFullWidget.mjs:3927-3929`) while the Gear Pack tab and the
  Trip Summary say *"480 g · 1 unused"* — for the same pack.
- **D2 (High).** `gearTagLowUtilization` counts correctly (normalises the map key, `:5814`) but
  **tags** with `used[_normGearName(name)]` (`:5830`) against a raw-keyed map. The lookup is always
  `undefined`, so the loop always `continue`s — **the "🏷️ Tag Low Utilization" button never tags
  anything.** Two opposite idioms coexist 15 lines apart in one function.
- **D3 (Medium).** `_toggleUsedState` writes a **raw** key (`GearPackCore.mjs:4012`), so toggling
  `'Puffy Jacket'` while the map holds `'Puffy Jacket 🧥'` creates two entries for one item and the
  normalised readers become **property-order dependent**.
- **D4 (Medium).** `_syncUsedControls` writes `used[name] = true` for every packed row on **every
  Gear Pack mount** (`GearPackWidget.mjs:376`). This destroys the "absence = undecided" invariant
  that the dead-weight readers depend on, and creates the duplicate-key ambiguity in D3.
- **D5 (Low/Med).** `_getUsedState` lacks the `!Array.isArray` guard its sibling `_getWornState`
  has (`GearPackCore.mjs:3973-3979` vs `:3932-3941`). An array-shaped map silently drops
  string-keyed properties on `JSON.stringify` — the exact failure the worn map was fixed for.
- **D6 (Low/Med).** `atDeadWeightSnapshot().deadWeight` is in **kg** (`ActiveTripView.mjs:11621`)
  while every other dead-weight figure is in grams. It is persisted to
  `td_active_trip_dead_weight_audit` (`:14724`) and currently never displayed — a live unit trap.
- **D7 (Low).** `ActiveTripView.mjs:15916` — `uid && usedState[uid] ? usedState[uid] : null`
  means `false` (unused) resolves to `null`, so the PDF/report payload can never report "unused".

### 5.2 Base weight — 9 definitions, 3 mislabelled

`GearLogicCore.mjs:178-194` documents the two targets correctly:
**UL base pack weight = carry only (4.5 kg)**; **total = carry + worn + consumables (5.0 kg)**.

| # | Definition | file:line | User-visible? |
|---|---|---|---|
| A | carry only — **correct** | `GearLogicCore.mjs:286-328` | — |
| B | `!isWorn && !isConsumable` | `GlobalCore.html:1114-1128` | legacy |
| C | whole-closet base | `GearClosetPanel.mjs:1292-1304` | labelled "Carry" ✅ |
| D | closet list base | `AllGearManagerComponent.mjs:19-22` | legacy |
| E | packed base | `GearPackWidget.mjs:1585-1611` | tile "Base Wt" ✅ |
| F | packed base | `ActiveTripFullWidget.mjs:232, 371` | tile "Base" ✅ |
| **G** | **`= totalWt`** | **`PackWeightSummaryWidget.mjs:154`** | **labelled "base weight"** ❌ |
| **H** | **`= totalWt`** | **`PackWeightSummaryFullWidget.mjs:283`** | **labelled "Base weight"** ❌ |
| **H′** | **`= totalWt`** | **`GearWeightFullWidget.mjs:183`** | unlabelled hero ❌ |
| **I** | trip-log field | `AchievementRepository.mjs:302`, `UserStatsRepository.mjs:118` | achievements/stats |

- **B1 (High).** `PackWeightSummaryWidget.mjs:154` sets `baseWt = _summary.totalWt` and renders it
  as **"base weight"** at `:169` — one row below its own **"Carry: 4.1 kg"** at `:166`. A UL user
  checking a 4.5 kg base-weight goal reads **6.2 kg**.
- **B2 (High).** **Achievements and stats measure the designer's kg *goal*, not the packed
  weight.** `atComposeArchiveEntry` (`ActiveTripView.mjs:14252-14335`) writes **no `baseWeight`
  field at all** — `baseWeight` appears zero times in that file except in comments — so
  `_extractBaseWeight` falls through to `log.missionParams.packWeight`, which is
  `draft.packWeight`: the number the user typed in the Trip Designer, in **kg**.
  `gear_minimalist` (≤ 3.0 kg) and `ul_pioneer` (≤ 4.5 kg) are therefore awarded against a form
  field. The archived `totalList` **is** present — the real base weight is derivable and simply
  never written.
- **B3 (Medium).** `StatsPanel.mjs:446-447` reads only `lg.baseWeight ‖ lg.packWeight` (no
  `missionParams` fallback) → **permanently 0**, while `UserStatsRepository` reads the goal. Two
  panels, same label, one always zero.
- **B4 (Medium).** `GearWeightFullWidget` and `GearWeightWidget` are two heroes for one pack:
  total vs BPW, on the same card family.
- **B5 (Medium).** The closet applies the **9.0 kg total-start-weight** line to a **base** weight
  (`GearClosetPanel.mjs:1305-1312`) → a 9 kg base pack + 5 kg worn/consumables reads
  *"🟡 Lightweight"*.

### 5.3 Weight resolution — 5 seams

| # | Site | file:line | Override? | Engine estimate? |
|---|---|---|---|---|
| 1 | `GearPackCore.gearResolvedWeight` | `:3962-3971` | ✅ | ✅ |
| 2 | `GearPackRender._packSummaryModel` — inlines a 3rd copy | `:224-226` | ✅ | ✅ |
| 3 | Edit modal via `ctx.rowWeight` | `GearPackWidget.mjs:2508` | ✅ | ✅ |
| 4 | `SummaryFullWidget._sfRowWeight` | `:293` | ✅ | ✅ |
| **5** | **`GearWeightWidget`** | **`:527`** | ❌ | ❌ |
| **6** | **`ActiveTripFullWidget`** | **`:335`** | ❌ | ❌ |

- **W1 (Medium).** The **Weight Breakdown card** — the card that computes the carry/worn/
  consumable split and the UL target comparison — reads the raw closet weight and **ignores the
  user's own typed override**. The pack's rule (`GearPackCore.mjs:3958-3961`) is *"a typed
  override wins because it is something the user entered for this row"*; this card breaks it, and
  breaks the engine estimate too, so it can print 0 g where the modal prints 450 g.
- **W2 (Medium).** `gearResolvedWeight` lacks the `> 0` guard its siblings have (`:3968`), so a
  negative override yields a negative pack weight. The write path
  (`GearPackWidget.mjs:330`) is unguarded too.
- **W3 (Medium).** `_mergeGhostRows` (`:817`) and the Edit modal's ghost builder
  (`GearPackWidget.mjs:2454`) read the **raw** stored `wt`, while `_ghostRow` (`:730`) resolves it
  — the same placeholder reads **0 g** in the pack list and **350 g** in the Trip Summary.
- **W4 (Medium).** The closet-drift subsystem is raw-name keyed end to end
  (`GearPackCore.mjs:1833-1842, 1862-1898, 1990, 2018, 2037`) → drift detection and ghost cleanup
  **silently no-op** for any decorated checklist key.

### 5.4 Other correctness

| ID | Sev | Finding | Location |
|---|---|---|---|
| S1 | Med | `gearPackChecklistMutation('remove')` deletes `used[name]` **raw** while state/worn use `_checklistKeyFor` → dead weight survives a removed row | `GearPackCore.mjs:6278` |
| S2 | Med | `'swap'` deletes `overrides[source]` / `ghosts[source]` **raw** → a stale ghost re-renders forever as NOT-IN-CLOSET. **No test covers `swap` at all** | `GearPackCore.mjs:6310-6311` |
| S3 | Med | `ActiveTripView.mjs:10156-10184` **writes** `td_gear_checklist` / `td_gear_used_state` / `td_gear_packed_missing` directly, bypassing Core's seams — no invalidation, no announcement | `ActiveTripView.mjs` |
| S4 | Med | `_gearMode()` validates on **write** but not on **read** (`:2714-2721`) → an unknown stored mode silently flips the pack from MANUAL to AUTO | `GearPackCore.mjs` |
| S5 | Low/Med | `_packListDeliver` clears `_packListReasons` **after** clearing `_packListPending` → a write during delivery loses its reason and forces a second full pass | `GearPackCore.mjs:1058-1068` |
| S6 | Low | `GearPackWidget.mjs:3668-3674` applies weight overrides by **exact** name while `gearResolvedWeight` normalises → two answers for one row | `GearPackWidget.mjs` |
| S7 | Low | `_getPackedState()` is a **read** that writes to localStorage when healing a legacy array, and does not announce the change | `GearPackCore.mjs:2107-2121` |
| S8 | Low | The gear-pack **template feature** (7 functions, 2 localStorage keys, `GearPackCore.mjs:2635-2712`) is exported and **imported by nothing** — dead code with live key names | `GearPackCore.mjs` |
| S9 | Low | `gearResolvedWeight`'s docstring says the engine estimate is deliberately excluded "for the Weight Breakdown card" — but that card is exactly the one that breaks | `GearPackCore.mjs:1699-1701` |
| S10 | Low | `GearOptimizerPanel.mjs:7616-7634` reads the **raw global** instead of `gearClosetStore.read()` → a 1-item write can overwrite a populated persisted closet | `GearOptimizerPanel.mjs` |
| **S11** | **High** | **The optimizer uses two different trip SHAPES in one file.** `_simShape()` (`:1014-1017`) collapses `'multi'` → `'overnight'`; `_tripStyle()` (`:1030-1032`) preserves it. The **gear** is planned with `_simShape()` (ladder `:1088`, catalog `:1693`, trim `:3089`, kit `:3105`) and the **food** is loaded with `_tripStyle()` (`:3858`), so on "Multi-Day Trek" the panel's gear is planned as an overnight while its food is loaded for three days | `GearOptimizerPanel.mjs` |
| **S12** | **High** | **The optimizer uses two different ACTIVITY defaults in one file.** The ladder passes `'any'` (`:1083`); the panel's own pack projection, weight totals, strategy comparison and clipboard export pass `'hiking'` (`:3893`, `:4822`, `:5357`, `:7878`). With `'any'`, `matchAxes` (`GearKit.mjs:2421`) matches every catalog row on the activity axis, so the matrix mixes cycling + trail picks | `GearOptimizerPanel.mjs` |
| **S13** | Med | The simulator's **duration is invisible**: `_simConsumables` reads the draft's `durationDays` directly (`:3850-3853`), so the panel's own Trip Style control does not control the panel's own food — a 3-day draft with "Day Fastpack" selected loads 3 days of food | `GearOptimizerPanel.mjs` |
| **S14** | Med | The **Companion (dog gear) category is unconditional in the engine and in the optimizer**, and conditional only on the checklist side (`_hasCompanionPet`). `strategyPlan` has no party input, so there is no single place that decides it | `GearKit.mjs:1350`, `:1585`, `:2885-2891`; `GearPackCore.mjs:1234-1270` |

---

## 6. UI/UX & accessibility

### 6.1 The pack checklist is mouse-only — **P0**

`GearPackWidget.mjs:6353-6371` is the **only** keydown handler on the card, and it covers three
selectors. Everything else in a row is unreachable by keyboard:

| Control | Markup | Keyboard |
|---|---|---|
| Item row (brand, temp range, tier reason, Swap/Edit/Remove) | `GearPackRender.mjs:1572` — `<div class="gp-item">`, no role, no tabindex | ❌ |
| Counts-As pill (Carry→Worn→Consumable) | `:1556` — `<span class="gp-worn-toggle">` | ❌ |
| Weight cell | `:1599` — `<span class="gp-weight">` | ❌ |
| "Pack all" per category | `:1258` — `<span class="gp-pack-btn">` | ❌ |
| "+" add item | `:1259` — `role="button"` **without `tabindex`** | ❌ (announced as a button, unreachable) |
| Category group collapse | `:1254` — no role, no tabindex, no `aria-expanded` | ❌ |
| Category filter tabs | `:737-744` — `<button class="cat-tab active">`, no `aria-pressed` | focusable, state is **colour-only** |

**`GearPackEditModal.mjs` is the reference implementation in this codebase** — real `FocusTrap`
(`:1556`), document-level Escape (`:1579`), focus restoration (`:1619`), roving `tabindex`
(`:1387`), `aria-disabled` with an announced reason (`:124-129`), 44 px minimums. None of it exists
in the pack widget, the weight card or the closet.

### 6.2 Modal accessibility — **P0**

Three overlays claim `aria-modal="true"` with **no focus trap, no Escape, no focus restoration**:

| Modal | file:line | Trap? | Esc? | Restore? |
|---|---|---|---|---|
| Packed Items Summary | `GearPackRender.mjs:513-516` | ❌ | ❌ | ❌ |
| Pack vs. Closet | `GearPackWidget.mjs:4594` | ❌ | ❌ | ❌ |
| Item Weight popover | `GearPackWidget.mjs:4576` | ❌ | ❌ | ❌ |

**The same `.pack-summary-modal` IS trapped and Escape-dismissed when opened from the optimizer**
(`GearOptimizerPanel.mjs:7837`, `:7967`). Identical modal, two accessibility contracts depending
on which surface opened it.

### 6.3 Other a11y gaps

| ID | Sev | Finding | Location |
|---|---|---|---|
| **A1** | **P0** | **Zero `aria-live`** across all six gear surfaces. The closet's bulk count, the weight card's progress row, the pack's category counter and the dead-weight total all change silently | all surfaces |
| **A2** | **P0** | **Unnamed checkboxes and edit buttons on every closet item** — `aria-label` absent, the accessible name is the emoji glyph | `GearClosetPanel.mjs:719`, `:734`, `:754`, `:771` |
| **A3** | P0 | **20×20 px pack checkbox** — the most-tapped control in the product. The 44 px expander covers 4 of 8 offender families; `.gp-cb`, `.gp-worn-toggle`, `.gp-pack-btn`, `.gp-add-icon` are not covered | `GearPackWidget.mjs:7288`, `:6945-6956` |
| A4 | Med | **Zero `aria-current`**; category tabs convey state by colour only | `GearPackRender.mjs:737`, `GearOptimizerPanel.mjs:2710` |
| A5 | Med | **No headings at all** in the closet or optimizer panels; the pack widget's only `<h3>` sits inside a `display:none` block | `GearClosetPanel.mjs`, `GearPackWidget.mjs:4536`+`:6578` |
| A6 | Med | **Closet has no loading state and swallows fetch failures** — `.catch(function () { })`; an in-flight fetch renders an empty matrix indistinguishable from an empty closet | `GearClosetPanel.mjs:2361`, `:2426-2429` |
| A7 | Med | No `prefers-reduced-motion` in the Edit modal; the weight card's celebration animation (`scaleCelebrate`) is unguarded | `GearPackEditModal.mjs:94`, `GearWeightWidget.mjs:954` |
| A8 | Med | **Unpack All is unguarded and un-undoable** while single-item removal *is* guarded (`:1277-1287`). Undo exists only for strategy apply (`:855-929`) | `GearPackWidget.mjs:2976-2980` |
| A9 | Med | 32 px touch targets on the matrix's most-tapped controls (`.gop-chip`, `.gop-cell-add`); the `pointer: coarse` block raises 6 others, not these | `GearOptimizerPanel.css:806-840`, `:2129-2135` |
| A10 | Low | Matrix `<th>` carries no `scope="col"` (the compare table in the same file does) | `GearOptimizerPanel.mjs:2871` |
| A11 | Low | No `aria-live` on search results | `GearOptimizerPanel.mjs:5965` |

### 6.4 Design-system and information-architecture drift

| ID | Sev | Finding | Location |
|---|---|---|---|
| **D-1** | Med | **Two accent cyans.** `--accent: #06b6d4` vs `--text-accent: #22d3ee`. The Pack Summary "Total" box mixes them **in one element** (background `#22d3ee`, text `var(--accent)`) | `GearPackRender.mjs:504`; `GearOptimizerPanel.css` (66× `var(--accent, #22d3ee)` — the fallback is the wrong token value) |
| D-2 | Med | **Three names for the three weight buckets** — "In Bag / Worn / Consumed" vs "Packable Base / Worn & Carried / Consumables Food/Water" vs "Carry / Worn" | `GearPackRender.mjs:479-481`, `GearWeightWidget.mjs:731-733`, `GearClosetPanel.mjs:1928` |
| D-3 | Med | **Units inconsistent** — `1.25 kg` / `1.5kg` / `4.5kg` / `4.5 kg`. The same 4.5 kg target is written both ways **on the same card** | `GearKit.mjs:601`, `GearClosetPanel.mjs:344`, `GearWeightWidget.mjs:633` vs `:649` |
| D-4 | Med | **The closet is the only surface honouring the user's oz/lb preference** (`pref_unit`); every other gear surface is grams-only | `GearClosetPanel.mjs:320-346` |
| D-5 | Med | **~1,225 lines of CSS live inside JS strings** — invisible to every CSS gate, and an AGENTS.md §1.3 "do not expand" violation | `GearPackWidget.mjs:6555-7558`, `GearPackEditModal.mjs:87-295` |
| D-6 | Med | **~20 `margin: 0 !important`** in `GearClosetPanel.css` — directly against AGENTS.md §5.1 (*"ONLY place that zeroes them"*). `audit:important` exists but is **not in `check:gates`** | `GearClosetPanel.css:229, 247, 327, 453, 463, 488, 498, 540, 785, 860, 1001, 1008, 1077, 1119, 1230, 1315, 1318, 2254, 1809` |
| D-7 | Low | The weight card shows one number three ways (hero 1.20 kg, bar 1,200 g, note "320g over 4.5kg") | `GearWeightWidget.mjs:725`, `:731`, `:633` |
| D-8 | Low | The weight card's bars are scaled to `max(carry, worn, cons)`, not to a total — no absolute scale, no axis | `GearWeightWidget.mjs:602-605` |

### 6.5 Dead weight — the prose (the good part)

`GearPackEditModal.mjs:498-523` is the best copy in the subsystem: *"Dead weight: 640 g · 3 items
unused · (12% of pack)"*, *"540 g of it is in Clothing, carried for nothing"*, *"Nothing unused —
every packed item earned its weight."* It names the worst category and gives one next action.

Two inconsistencies: three different names for the same box (**Dead weight** / **Dead Weight
Breakdown** / **Dead Weight Audit**), and the summary shows the box only once the reader has
decided something (`GearPackRender.mjs:486-503`) — *"0 g" on every undecided pack would read as a
finding rather than as an untouched default."* Good reasoning; keep it.

---

## 7. i18n

`audit:i18n-parity` checks that **registered** keys have both locales. It cannot see a string that
was never registered — and ~35 gear strings are hardcoded English.

| ID | Sev | Finding | Location |
|---|---|---|---|
| **I1** | **P0** | **`GearWeightWidget.mjs` is English-only in 15 places** while its *sibling branches* are translated — the pattern is "when a string has a translated sibling, the populated branch was left in English". A Spanish user sees a **mixed-language card**: `⚖️Weight Breakdown`, `Base Pack Weight (BPW)`, `🎒 3 of 5 Packed (60%)`, `Pack All 12`, `Unpack All 3`, `Confirm gear packed (3/5)` | `GearWeightWidget.mjs:562-564, 633-634, 648-655, 684, 710, 722, 731-733, 746-748, 755` |
| **I2** | **P0** | The pack card's **"Confirm Gear Packed" CTA + hint are English** — the weight card's identical twin was fixed; this one was not (the code comment at `GearWeightWidget.mjs:667-671` says exactly that) | `GearPackWidget.mjs:4519-4527` |
| **I3** | Med | **Concatenated counters** — `"3 packed · 2 left"`, `"N item(s)"`, `"Delete N Items?"` — word-order-breaking by construction (AGENTS.md §5.5) | `GearPackRender.mjs:1256`, `:282`; `GearClosetPanel.mjs:3222` |
| **I4** | Med | **Closet offline/error toasts are English** — the most important strings to translate (a user whose edit silently didn't save must understand the warning). The dict **already has** `panel.gearCloset.deleteGaveUpTitle/Body` — used on one path, not the other five | `GearClosetPanel.mjs:3209, 3645, 4288, 4819, 4853, 4960` |
| **I5** | Med | `STATE_LABEL` — the **only** textual explanation of the ✓/~/✗/✳ coverage marks in three surfaces — is hardcoded English and has **no dictionary key** | `GearOptimizerPanel.mjs:991` (used `:3005`, `:3282`, `:3490`) |
| I6 | Low | 7 more hardcoded English leaks in a panel that otherwise makes 369 `_t()` calls | `GearOptimizerPanel.mjs:2354, 2358, 2946, 2953, 5737, 6917, 6918, 7175, 6998` |
| I7 | Low | "Pack all" / "Unpack all" have **no key** (the existing `widget.gearpack.advice.packAll` is a different string for a different control) | `GearPackRender.mjs:1258` |

---

## 8. Architecture, dead code & gates

| ID | Sev | Finding | Location |
|---|---|---|---|
| **G1** | **High** | **~50 % of the engine fixture is inert.** `rules.clothingAndActivities` (450 lines), `rules.sleepSystem`, `fallbackGapFillCatalog`, `weightEstimates`, `weatherTriggers.keywords` are read by **nothing**. The live sections use a **different key shape** than the runtime catalog (`tempBands`/`activities`/`isMust`/`weightGrams` vs `temp`/`act`/`recommended`/`wt`) — the fixture's catalog **cannot be loaded by the runtime even if someone tried** | fixture `:829-2589` |
| **G2** | High | **`docs/02-plugins/GEAR_OPTIMIZER_ENGINE.md:22` claims the fixture owns the gap-fill catalog and weight estimates. It does not.** Four code/test comments cite `docs/gear-optimizer-engine.md`, which **does not exist** | `GearKit.mjs:2926`, `scripts/audit-gear-parity.mjs:83`, +2 |
| **G3** | Med | The schema is **enforced but near-vacuous** — 4 sections are bare `type: object`, no `additionalProperties: false` anywhere; the real enforcement is a drift gate covering **5 of 15** sections | `fixtures/gear-optimizer-engine.schema.json:67-86` |
| **G4** | Med | **`gearClosetStore.announce()` emits `closet:changed` on a bus with ZERO subscribers.** The header claims it is *"sufficient for the surfaces that mirror the closet (the Gear Optimizer, the Gear Pack)"* — nothing is on that bus. Cross-surface sync runs entirely on the *checklist* event | `gearClosetStore.mjs:125-126`, `:151-159` |
| **G5** | Med | **3 Core-owned keys are not in the gate's `OWNED_GEAR_KEYS`** — `td_gear_pack_snapshot`, `td_gear_pack_template`, `td_gear_pack_template_autoload`. Plus `td_active_trip_confirm_state` is dual-written and ungated | `audit-gear-storage-ownership.mjs:63-71` |
| **G6** | Med | **The "core attaches NO window globals" test is a tautology** — the second regex `/^\s*window\./` has **no `m` flag**, so `^` anchors to the start of the whole file and the assertion can never fail. The module *does* write `window.__tdTripShapeFacts`, contradicting its own header | `GearPackCore.tests.js:145-147` + `GearPackCore.mjs:6391` |
| **G7** | Med | `GearLogicCore`'s documented "Gear Logic Manager" half is **entirely dead** (6 exports, 0 consumers) while its live half (pack aggregation) is undocumented in the header | `GearLogicCore.mjs:1-23, 33-159` |
| **G8** | Med | **Three temperature-band tables** — `GearKit.TEMPS` (8 bands), `Config.UNIFIED_TEMP_RANGES` (9, with `any`), `GearLogicCore._initTempRanges` (fallback copy). The two non-canonical ones disagree structurally | `GearKit.mjs:58-67`; `Config.mjs:361-371`; `GearLogicCore.mjs:49-61` |
| **G9** | Med | **7 copies of the gear-name key**; copies 4 (`ActiveTripFullWidget.mjs:174`) and 6 (`GearLogicCore.mjs:208`) are unjustified private copies **in ESM modules that could import the canonical one** | `services/gearNameKey.mjs:40` + 6 |
| **G10** | Low/Med | `GearOptimizerPanel` hardcodes `td_shell_designer_draft` in 3 places instead of the `tdDraftKey()` seam | `GearOptimizerPanel.mjs:356, 3850, 5728` |
| G11 | Low | The gear-storage-ownership gate's docstring mis-describes two owned keys (`td_gear_packed_missing` is the ghost map, not a "gear confirmed" latch) | `audit-gear-storage-ownership.mjs:50-56` |
| G12 | Low | `GearKit.wtLabel` composes the **gram** number with the user's *display* unit → an item saved under the ounce preference renders **"450 oz"** (a 12.7 kg reading) in the optimizer — the only consumer of `wtLabel` in the repo | `GearKit.mjs:593-598`; `GearEditDialog.html:3375-3379` |
| G13 | Low | Dead code: `_emptyCell` (`:2383`), `filtered` (`:5808`, `:3446`), `_simWasOn` (`:82`) | `GearOptimizerPanel.mjs` |
| G14 | Low | 54 % of `GearOptimizerPanel.mjs` is present-tense bug-history commentary — AGENTS.md §2 forbids "historical phase diaries". Same in `GearPackCore.mjs:4039-4057` (a revert narrative) | both files |

### 8.1 Test coverage gaps

`GearPackCore.tests.js` (53 groups) does **not** cover: `_gearMode`/`_setGearMode` validation,
`_untickedKeySet`, `onPackListChanged`/`_emitPackListChanged` (the whole list-change channel),
`_clearTripScopedPackState`, the template feature, **`action:'swap'`**, `_recChecklistName`,
`_writeHydrationPackMode`, corrupt-JSON for `td_gear_pack_weight_overrides`, the array-shaped
`td_gear_used_state`, and negative/zero weight overrides.

`GearOptimizerPanel` does **not** cover: the savings banner's **delta value or sign**, the
Ultralight→Recommended projection path (the only path the banner uses), `_simRole` vs
`_countsAs`, the weight arithmetic (`unit:'oz'`, kg-denominated weights), the loading/error
states, listener cleanup on unmount, and any closet with more than 2 items.

---

## 9. Server (the strongest part — minor findings only)

| ID | Sev | Finding | Location |
|---|---|---|---|
| SV1 | Med | Gear schemas use `looseObj` (passthrough = any key, any value, unbounded) for `addGearItemServer`, `editGearItemServer`, `importGearItemsBulk`, `updateGearOverride`; `setGearWeightTypeServer` / `bulkModifyGearLibraryCsvServer` take unbounded strings | `server/rpc-schemas.js:34, 81, 175-187` |
| SV2 | Med | Gear `weight` is stored **type-unvalidated** (`weight: item.weight != null ? item.weight : 0`) while `capacityL`/`comfortWeightG` are `Number()`-coerced and range-checked → `weight: "1e309"` poisons every downstream sum. `description`/`brand` have no length cap, and `getGearItems` returns up to 5,000 documents with no response-size bound | `gear-items.js:479`, `:596` |
| SV3 | Med | **One 300 req/min bucket for the whole `/api/rpc` surface** — a bulk import of 100,000 rows is one request, and `getGearData` (a provider-key method) can force-refetch 300×/min. No per-method or expensive-RPC limiter | `server/bootstrap/middleware.mjs:45` |
| SV4 | Low | Raw Mongo errors (collection + index names) reach the client in `error` for gear RPCs | `server/server.js:2778-2779` |
| SV5 | Low | `getGearLibraryFull` / `hasUserGearData` / `getCategoryValuesServer` swallow errors and return `[]`/`false` → "the read failed" and "you own nothing" are the same answer | `gear-items.js:544, 567, 587` |

**Verified good:** ownership on every query; a cross-user delete test
(`gear-items.tests.js:155-157`); an ownership-override test (`:141-151`); explicit DTO projections
(`toGearItemDto`, `toRuleDto`) that never leak `userId`/`_id` (`:339`, `:354`); `seedCategoryServer`
hardened against Mongo operator and dotted-key injection (`:1035`, `:1049-1050`, tested `:262-265`);
`getGearData` is on the provider-key list but needs no key.

---

## 10. Performance

`GearOptimizerPanel.mjs` is **O(categories × bands × activities × columns × items) per keystroke**,
with both views always computed (`:6071-6074`).

- `_countFilled` (`:2147-2162`) is a **4-deep nest**: 8 bands × 5 activities × 30 columns ×
  100 items × 8 categories ≈ **1 M iterations per render**, purely to fill a percentage bar.
- `_resolveCell` is called **~1,600×** per matrix render — twice per cell (`:2908` for the badge,
  `:2398` to render) — and `_layerCoverage` (`:1791`) calls it **without a pool**, re-running
  `_searchFiltered` (a fresh array allocation) each time.
- `_bindEvents` is **784 lines**; the `error` capture listener (`:7184`) is re-added on every soft
  refresh with **no `removeEventListener` anywhere in the file** → unbounded listener accumulation.
- No debounce on the search input (`:7258`).

---

## 11. The plan

Ordered by dependency. **Phase 0 is the acceptance criterion for the user's stated requirement.**

### Phase 0 — Recommendation parity (the explicit requirement)

**The invariant.** For one condition vector —
`(tempLow, tempHigh, rainPercent, windKmh, uvi, precipMm, snowMm, activity, shape, durationDays,
companions, mode)` —
the Gear Optimizer's live simulator and the Gear Checklist's recommendation rows must be the
**same set of items**.

**The forecast's provenance is NOT part of the contract.** In non-active mode the checklist plans
from a **mocked** forecast — `GearPackCore._getWeather` falls back to `MockWeatherProvider`
(`:2439`) and then to the draft's `intensity` (21/10/15 °C by intensity, `:2553`/`:2559`); in
active mode it plans from the live forecast. **Both are correct.** The simulator exists precisely
to supply conditions the app does not have. The contract is only that **once the same conditions
are set, the same elements are recommended.**

So the simulator keeps its what-if sliders; the invariant binds them the moment they describe the
same condition as the trip. The trip-sync button (**"📍 Use Active Trip"**,
`GearOptimizerPanel.mjs:4425`) is the user's way to reach that state, so **it must land exactly on
it** — and "landing on it" is what 0.1 fixes.

**0.1 — One weather source.** Export a read-only accessor from `GearPackCore` for the trip's
weather context (`gearTripWeatherContext(draft)` → the same `wxCtx` `_getWeather` builds,
`:2423-2593`) and make `GearOptimizerPanel._getTripWeather()` (`:352-369`) use it. The simulator's
condition then carries `tempLow`, `tempHigh`, `rainPercent`, `windKmh`, `uvi`, `precipMm`,
`snowMm` — **not** a bare weather token reduced from a draft text field. The sync button's `label`
(`:364`) keeps working.

**0.2 — Make the optimizer go through `strategyPlan`.**
Replace the optimizer's direct `GK.requiredLayersForMode` / `GK.suggestFor` calls
(`GearOptimizerPanel.mjs:1087`, `:1690-1702`) with a single `GK.strategyPlan(mode, condition)`
call, and read `plan.categories[cat].required` / `.suggestions` from it. The pack already does this
(`GearPackCore.mjs:2785`). Keep `_requiredLayers` only as the no-engine degrade path.

**0.3 — One condition normalizer in the engine.**
Add `GearKit.resolveCondition({tempLow, tempHigh, rainPercent, windKmh, uvi, precipMm, snowMm,
activity, shape, days, companions, mode})` → `{tempKey, actKey, shapeKey, days, companions,
weatherToken, weatherSeverity, rawWeather, uvi, mode}` and have `strategyPlan` call it.
**Widen the engine seam to carry the two axes it currently cannot** — `days` and `companions` —
as **optional** inputs whose defaults reproduce today's behaviour (no `days` ⇒ the shape's
`minDaysByShape`; no `companions` ⇒ no Companion rows), so every existing caller is unaffected.
Both surfaces then build the same condition object from their own source and get the same
resolution. The simulator's **free** weather keys (the what-if sliders, which have no forecast
behind them) gain a canonical structured magnitude — put that mapping in the engine
(`GearKit.simulatorWeatherInput`), not the panel, so the panel does not own a weather table:
`clear → {0,0}`, `rain → {20,0}` (advisory), `downpour → {65,0}` (critical),
`wind → {0,15}`, `gale → {0,45}`, `snow → {snowMm:1}`, `storm → {65,45}`. A **synced** condition
(0.1) carries the real forecast numbers and overrides the mapping.

**0.4 — Fix the cold + light-rain rule in the engine.**
Move the `tempLow <= 8` refinement from the numeric-string branch into the **structured** branch
of `normWeather` (`GearKit.mjs:1799-1816`), so the rule the fixture declares
(`gear-optimizer-engine.json5:589`) actually fires for the structured input both surfaces pass. One
implementation, both surfaces.

**0.5 — One temperature reading.**
The checklist answers for the trip's **coldest** temp from the **live forecast**; the simulator
answers for the draft's `lowTemp` or a slider value. With 0.1 in place both read `wxCtx.tempLow`,
and the simulator's existing "Coldest:" label (`:4418`) becomes true rather than aspirational. The
trip-sync control (`:7473-7483`) must set `_simTemp` from `wxCtx.tempLow`.

**0.6 — One shape, one function.** `_simShape()` (`:1014-1017`) collapses `'multi'` → `'overnight'`;
`_tripStyle()` (`:1030-1032`) preserves it. The panel currently uses **both**, so on "Multi-Day
Trek" its **gear** is planned as `overnight` while its **food** is loaded as `multi` (3 days) —
and `_catInShape` uses the raw `_simTripStyle` a third time (`:2641`). `GearKit.normTripShape`
keeps `'multi'` its own answer **on purpose** (`GearKit.mjs:1633-1636`: *"it is what makes 'multi'
a distinct answer instead of a relabelled overnight"*). Delete `_simShape()`; make `_tripStyle()`
the single shape accessor and route the ladder (`:1088`), catalog (`:1693`), per-role trim
(`:3089`), kit cards (`:3105`), `_shapeOk` (`:1039`) and `_extraShapeMeta` (`:1155`) through it —
with the simulator-off case still answering `'day'`.

**0.7 — One activity default.** Both surfaces: `normActivityId(activity)` with the **same**
fallback (`'any'` → `'hiking'`, the pack's documented default at `GearPackCore.mjs:2778-2779`).
This also fixes a live bug **inside** the optimizer: the ladder passes `'any'` (`:1083`) while the
panel's own pack projection passes `'hiking'` (`:3893`, `:4822`, `:5357`), so the optimizer's own
requirement spec mixes cycling + trail catalog rows that the checklist's ladder deliberately
excludes (`GearPackCore.mjs:4993-4997`: *"the catalog can't mix cycling + trail picks on a generic
trip"*).

**0.8 — Duration becomes a condition, not a draft read.** The simulator has no duration control;
`_simConsumables` reads `td_shell_designer_draft.durationDays` **directly** (`:3850-3853`), so the
panel's Trip Style control does not control the panel's own food — a 3-day draft with the
simulator on "Day Fastpack" loads `consumableLoad({shape:'day', days:3})`, i.e. 3 days of food on
a day fastpack. Add a duration control to the simulator (defaulting to the draft), and carry
`days` in the condition vector so both sides call `consumableLoad` with the same days.

**0.9 — Companions become a condition, in the engine.** The checklist hides the Companion (dog
gear) category unless the trip has a pet (`_hasCompanionPet`, `:1234-1270`); the optimizer offers
it unconditionally; and `strategyPlan` has **no party input at all**, so the engine plans the
category for every trip. Add a `companions` input to the engine seam and a companion control to
the simulator, so the category is conditioned in **one** place instead of only on the checklist
side. *(If the engine takes no companion input, the optimizer must at least apply the same gate —
but then the gate lives in two places, which is the failure mode this whole phase exists to
remove.)*

**0.10 — One pick policy.** Route the pack's per-layer pick through `GK.selectStrategyItems`
(`GearKit.mjs:2494`), which the optimizer already uses (`:3118`, `:5315`). Keep the promotion of
the user's **own** closet item — but put that rule in **one** place shared by both surfaces.

**0.11 — One worn/carried classifier.** Move `GearPackCore._countsAs` into the engine
(`GearKit.countsAs(item, storedWornState)`), with the worn map **injected** by the caller — the
pack injects its stored map, the optimizer injects it via a **read-only accessor exported from
`GearPackCore`** (so `audit:gear-storage-ownership` still passes — the accessor does not name the
key). Delete `GearOptimizerPanel._simRole`. `GearLogicCore.itemCountsAs` already has this shape
(`GearLogicCore.mjs:226-263`); extend it rather than adding a third.

**0.12 — Fix the savings banner's reuse policy.** `_reuseInfo` must take the **mode as an
argument** instead of reading the live `_mode` (`GearOptimizerPanel.mjs:1431`, `:1437`), so the
Recommended projection gets Recommended reuse semantics and the delta is a true policy comparison.
Currently `_tablePackItems:5278` drops reuse entirely when projecting a different mode.

**0.13 — Rewrite the parity gate so the requirement is actually enforced.**
In `scripts/audit-gear-parity.mjs`:
- Delete the `siblingExempt` mode condition (`:940`) — sweep **both** modes with **both** surfaces
  at the same mode (stop forcing the pack to `'recommended'` at `:791`).
- Delete the token-vs-forecast exemption — 0.1 and 0.3 give both sides the same input class.
- Make `packPickDiffs` **fail**, not report (`:453-454`), once 0.10 unifies the pick policy.
- Add an **equality** half: the two surfaces' recommended item sets must be **equal**, not merely
  contain the pack's owned rows in the optimizer's answers.
- Add a **UV** half, a **multi-shape** half (the shape must reach the ladder as `'multi'`, not
  `'overnight'`), a **duration** half (the same `days` on both sides), a **companion** half (a
  petless trip must not offer dog gear on either side) and an **activity** half (a generic trip
  must not mix cycling + trail rows on either side).
- Add a **trip-sync** half: mount both surfaces with the **same** condition object and require
  identical item sets — this is the user's scenario end to end.
- Keep the anti-no-op floors (`MIN_OWNED_ROWS`, `MIN_PLANNED_CATEGORIES`) and raise them if the
  sweep starts comparing more rows.

**Acceptance:** `node scripts/audit-gear-parity.mjs` exits 0 with **no sibling exemption in
force**; and `scripts/audit-gear-parity.tests.js` asserts the exemptions are gone, that a
deliberately divergent surface **fails** the gate, and that the sweep compares **both** modes.

### Phase 1 — Correctness (dead weight + weights)

1. Fix `ActiveTripFullWidget.mjs:3911`, `:4009`, `:5006`, `:5109` to read the used-state map
   through the normalised key set (the same seam the other five surfaces use).
2. Fix `gearTagLowUtilization` (`GearPackCore.mjs:5830`) to look up the **raw** map key (or
   normalise the map first) so the button actually tags.
3. Make `_toggleUsedState` (`:4012`) and `_syncUsedControls` (`GearPackWidget.mjs:376`) write
   through the normalised key, so one item is one map entry and "absence = undecided" survives.
4. Add the `!Array.isArray` guard to `_getUsedState` (`:3977`).
5. Normalise the `remove` and `swap` deletes (`GearPackCore.mjs:6278`, `:6310-6311`).
6. Fix `ActiveTripView.mjs:15916` (`false` must not resolve to `null`) and the kg/gram split at
   `:11621` (store grams, or store kg and name the key `…_kg`).
7. Route `GearWeightWidget.mjs:527` and `ActiveTripFullWidget.mjs:335` through
   `GearPackCore.gearResolvedWeight` — **one** weight seam for every surface.
8. Add the `> 0` guard to `gearResolvedWeight` (`:3968`) and to the override write path
   (`GearPackWidget.mjs:330`).
9. Route the two ghost-row builders (`GearPackCore.mjs:817`, `GearPackWidget.mjs:2454`) through
   `_ghostWeight` so a placeholder never reads 0 g in one place and 350 g in another.
10. Normalise the closet-drift subsystem (`GearPackCore.mjs:1833-1898`, `:1990`, `:2018`, `:2037`).
11. Fix `_gearMode()` to validate on **read** (`:2714`).
12. Persist the **actual packed base weight** into the archive entry
    (`ActiveTripView.mjs:14252-14335`) and make `AchievementRepository._extractBaseWeight` and
    `UserStatsRepository._extractBaseWeight` read it. Fix `StatsPanel.mjs:446` to use the same
    chain. Keep `missionParams.packWeight` as a documented fallback for legacy entries.
13. Relabel the mislabelled base-weight surfaces (G/H/H′) and rename the three weight buckets to
    one vocabulary.
14. Remove `ActiveTripView.mjs:10156-10184`'s direct writes — route them through Core's seams.

### Phase 2 — Accessibility

15. Retro-fit `GearPackEditModal.mjs`'s pattern onto the pack checklist: `role`/`tabindex` on the
    six `<span>` controls, `aria-expanded` on the group headers, `aria-pressed`/`aria-selected` on
    the category tabs, and an `aria-live` region for the counters.
16. Add focus trap + Escape + focus restoration to the three modals in §6.2 — the optimizer's
    version of the same modal (`:7837`, `:7967`) is the template.
17. Add `aria-live` to the closet bulk bar, the weight card progress row and the dead-weight total.
18. Name every closet checkbox and edit button.
19. Raise the touch targets: 44 px for `.gp-cb`, `.gp-worn-toggle`, `.gp-pack-btn`, `.gp-add-icon`,
    `.gop-chip`, `.gop-cell-add`.
20. Add headings to the closet and optimizer panels; un-hide or remove the pack's dead `<h3>`.
21. Add a loading skeleton + a visible error state + retry to the closet's fetch
    (`GearClosetPanel.mjs:2361`, `:2426-2429`) and to the optimizer's (`:8107-8131`).
22. Guard the Edit modal and the weight card's celebration animation with `prefers-reduced-motion`.
23. Guard **Unpack All** with a confirmation, and wire the existing snapshot to an undo.

### Phase 3 — i18n

24. Move all of `GearWeightWidget.mjs`'s strings into the dictionary (§7 I1) — both locales.
25. Move the pack card's CTA + hint into the dictionary (I2) — reuse the weight card's keys.
26. Replace the concatenated counters with interpolation keys (I3).
27. Translate the closet's offline/error toasts, reusing the dict keys that already exist (I4).
28. Add dictionary keys for `STATE_LABEL` and the remaining optimizer leaks (I5, I6, I7).
29. Add a gate that catches **unregistered hardcoded English** in the gear surfaces — the current
    `audit:pack-mode-copy` only catches mode wording.

### Phase 4 — Architecture, gates, dead code

30. Delete the inert fixture sections (G1) or wire them — **prefer deleting**: the runtime catalog
    is `GearKit.SUGGEST`, and the fixture's copy uses a different key shape.
31. Fix `docs/02-plugins/GEAR_OPTIMIZER_ENGINE.md:22` and the four dangling
    `docs/gear-optimizer-engine.md` references (G2).
32. Strengthen the schema: type the four bare `type: object` sections, add
    `additionalProperties: false` (G3).
33. Either subscribe the closet surfaces to `closet:changed` or delete `announce()` and correct
    the header (G4).
34. Add the 3 missing keys to `OWNED_GEAR_KEYS` and add `td_active_trip_confirm_state` (G5).
35. Fix the tautological window-globals test: add the `m` flag, then either remove
    `window.__tdTripShapeFacts` or amend the header (G6).
36. Delete `GearLogicCore`'s 6 dead exports and correct its header (G7). Collapse the 3
    temperature-band tables onto `GearKit.TEMPS` (G8). Route copies 4 and 6 of the gear-name key
    to `services/gearNameKey.mjs` (G9).
37. Route `GearOptimizerPanel`'s draft reads through `tdDraftKey()` (G10).
38. Fix the gate docstring (G11); fix `GearKit.wtLabel`'s unit composition (G12).
39. Delete the dead code: the gear-pack template feature, `_emptyCell`, `filtered`, `_simWasOn`,
    the unreferenced `onPackListChanged` unsubscribe handle (G13).
40. Replace the history-diary comments with current-contract comments (G14).
41. Move the ~1,225 lines of CSS out of the JS strings into real CSS files, so the CSS gates can
    see them (D-5).
42. Remove the ~20 `margin: 0 !important` and add `audit:important` to `check:gates` (D-6).

### Phase 5 — Server (minor)

43. Replace `looseObj` with bounded object schemas for the four gear write methods (SV1).
44. Validate `weight` as a finite non-negative number and cap `description`/`brand`/`url`/`price`
    lengths; bound the `getGearItems` response (SV2).
45. Add a per-method rate limit for the bulk-import and provider-key gear methods (SV3).
46. Map gear RPC errors to stable codes without leaking collection/index names (SV4).
47. Return an explicit error for the three read methods that currently swallow failures (SV5).

---

## 12. Validation

```bash
npm test
npm run lint
npm run audit:gear-parity        # Phase 0 acceptance
npm run audit:gear-vocab-drift
npm run audit:gear-storage-ownership
npm run audit:pack-mode-copy
npm run audit:i18n-parity
npm run audit:attr-escaping
npm run audit:important
npm run audit:uikit
npm run audit:dashboard-ux
npm run validate-config -- --validate-only
npm run build && npm run check:public-freshness
```

New tests required (each is currently uncovered):

- **`scripts/audit-gear-parity.tests.js` — the load-bearing ones.** Assert the sibling exemptions
  are **gone**; that the sweep compares **both** modes; that the two surfaces' item sets are
  compared for **equality**; that a deliberately divergent surface **fails** the gate (a mutation
  proof — otherwise the new half is a rubber stamp); and that the trip-sync scenario passes.
- `GearPackCore.tests.js` — the exported weather-context accessor returns the **same** `wxCtx` the
  checklist plans from (tempLow/tempHigh/rain/windKmh/uvi), and the normalised used-state round-trip
  with a decorated key; the `gearTagLowUtilization` tagging path; the `remove`/`swap` deletes; the
  array-shaped used map; the `_gearMode` read validation; `onPackListChanged` reason delivery.
- `GearPackCore.tests.js` — the window-globals contract test, with the `m` flag fixed.
- `GearOptimizerPanel` — the savings banner's **delta value and sign**; the
  Ultralight→Recommended projection path; `_countsAs` parity with the pack; the trip-sync button
  landing on the checklist's condition.
- `GearOptimizerPanel` — **the panel agrees with itself**: the requirement ladder and the pack
  projection resolve the **same shape** and the **same activity default** for one trip (S11, S12);
  and the Trip Style control changes the consumables it is supposed to change (S13).
- `GearKit.tests.js` — the cold + light-rain rule firing on **structured** input;
  `strategyPlan` and the optimizer's condition producing the same plan for the same condition
  vector; and `strategyPlan` honouring a `companions` input so the Companion category is
  conditioned in the engine (S14).
- **The condition-vector round-trip** — build the checklist's condition object and the simulator's
  condition object for one trip, assert they are **equal**, then assert the two surfaces produce
  **identical item sets**. This is the test that states the user's requirement in code.

---

## 13. Risks

| Risk | Mitigation |
|---|---|
| Phase 0 changes the optimizer's rendered output, so `panel-content.tests.js` (~39 groups) and the parity gate will fail on first run | Expected — those failures are the measurement of the change. Fix the surfaces, not the assertions, unless the assertion encodes the old divergence |
| Making the simulator's weather structured changes severity behaviour for every classic token | Do it in one step with the parity gate as the witness; the gate already sweeps structured and classic inputs |
| `audit:gear-storage-ownership` is a **growth** gate — Phase 0/1 changes will trip it | Add the missing keys (G5) **first**, then make the changes; new non-owner access must route through Core's seams |
| Shared checkout: `public/` is build output and peers may be writing | Run `npm run build` last; never edit `public/` by hand; use `node scripts/ai-validate.mjs <path>` for narrow checks |
| `GearPackCore.mjs` is 6,394 lines and `GearOptimizerPanel.mjs` is 8,195 — god files | Do **not** grow them. Phase 0 should move logic *out* of the panel (to `GearKit`), not in |
| The optimizer's render is ~1 M iterations per keystroke | Phase 0 touches the render path; measure the panel mount time before and after |
| Adding a `companions` input to `strategyPlan` changes the engine's public seam | It is an **optional** input with a default that reproduces today's behaviour (petless ⇒ no Companion rows), so every existing caller keeps working. Pin the default in `GearKit.tests.js` before the change |
| Adding a duration + companion control to the simulator grows the drawer | The drawer already has five pills (`:4418-4494`); duration and companion are two more. If the drawer is too dense, put them behind the existing conditions popover rather than adding pills |
| Fixing the activity default (`'any'` → `'hiking'`) **removes** rows the optimizer currently shows | That is the point — those rows are the cycling/trail mix the checklist already refuses. Expect `panel-content.tests.js` failures that encode the old behaviour; fix the surface, and update the assertion only where it was asserting the mix |

---

## 14. Out of scope (explicitly)

- The ~1 M-iteration render loop (§10) — it needs its own perf slice: memoisation, not a rewrite.
  Phase 0 touches the render path, so measure the panel mount time before and after, but do not
  attempt the rewrite here.
- Splitting `GearPackCore.mjs` / `GearOptimizerPanel.mjs` / `GearClosetPanel.mjs` into modules
  (`docs/god-file-decomposition-plan.md` already tracks this). Phase 0 moves logic **out** of the
  panel into `GearKit`, which moves *with* the god-file plan.
- The `desktop/` and `mobile/` shells.
- The other ~50 % of the fixture's inert sections, if Phase 4 elects to wire rather than delete
  them.

---

## 15. Implementation progress

Tracks what this document has actually caused to land. A row is DONE only when the behaviour is
pinned by a test that fails on the old code; "partial" rows name what is still missing.

### Done

| Item | Change | Witness |
|---|---|---|
| **0.4** | `GearKit.normWeather`'s structured branch now applies the cold + light-rain refinement (`rainPct > 10 && tempLow <= 8 ⇒ 'rain'`), so the rule the fixture declares fires for the forecast both surfaces pass | `GearKit.tests.js`: 4 new assertions (structured 15 % @ 3 °C ⇒ rain; @ 20 °C ⇒ clear; the >10 % floor; rain winning over a wind token) |
| **0.7** | One activity default: the requirement ladder, the kit cards and the simulator label all answer `'hiking'` for a generic trip (`'all'`), the pack's documented default — no surface answers `'any'` | `panel-content.tests.js` asserts the literal `'hiking'` **and** asserts `_activeAct === 'all' ? 'any'` appears nowhere in the panel |
| **1.1** | `ActiveTripFullWidget` reads the used-state map through Core's new normalised seam (`_usedKeyMap` / `_usedKeyValue`) at all four sites — the active dead-weight pre-compute, the completed summary, the row repaint, and the post-toggle re-derivation | `ActiveTripFullWidget.tests.js`: a decision stored under `'Puffy Jacket 🧥'` reaches the tile as 450 g (raw lookup read 0 g); a non-boolean value is undecided, not dead weight |
| **1.2** | `gearTagLowUtilization` looks the decisions up in a normalised view, so the button can tag | `GearPackCore.tests.js` — the tagging group, plus the new seam group below |
| **1.3** | `_toggleUsedState` writes the key the map **already holds** for the item (no second spelling), and the new `_usedKeyMap` filters to booleans so "absence = undecided" survives | `GearPackCore.tests.js`: "a decision written by _toggleUsedState is readable by display name" + "the toggle did not create a second spelling beside it" |
| **1.4** | `_getUsedState` rejects an array-shaped document (its sibling `_getWornState` already did) | `GearPackCore.tests.js` |
| **1.5** | `remove` / `swap` delete the used, worn, override and ghost entries by the key the map holds (`_checklistKeyFor`), not by the raw name | `GearPackCore.tests.js` |
| **1.6** | `atDeadWeightSnapshot` names its unit (`deadWeightKg`); the legacy `deadWeight` field is still **read** (same number) so stored documents survive; the exported report no longer collapses a stored `false` to `null` | `ActiveTripView.tests.js` writes the legacy spelling on purpose and the clean-audit fixture uses the new one |
| **1.7** | The Weight Breakdown card and the Active Trip gear rows route through `GearPackCore.gearResolvedWeight` — one weight seam | `GearWeightWidget.tests.js`: a typed 900 g override moves the carry bar **and** the BPW hero, and a 0 override falls through to the row weight; `ActiveTripFullWidget.tests.js`: the row's `data-weight` carries the override and the superseded 1,800 g reading is gone |
| **1.8** | The override **write** path applies the same `> 0` rule the read applies — a cleared/zero entry is deleted rather than stored as 0 — and a cleared override no longer offers the closet-sync prompt | `GearWeightWidget.tests.js` (0 falls through); `GearPackWidget.tests.js` |
| **1.9** | Both ghost-row builders (`_mergeGhostRows`, the Edit modal's) resolve weight through `_ghostWeight`, so a placeholder stored without `wt` cannot read 0 g on one surface and the engine's estimate on the next | `GearPackCore.tests.js`, `GearPackWidget.tests.js` |
| **1.10 (W4)** | The closet-drift subsystem looks the closet up through a normalised index (`_closetByKey` / `_closetItemFor`), and the "lighter alternative" exclusion set is the checklist's own normalised key set — so a decorated checklist key (`'Puffy Jacket 🧥'` vs closet `'Puffy Jacket'`) no longer hides a weight edit, leaves a ghost uncleared forever, or lets the scan name a packed row as its own replacement | `GearPackCore.tests.js`: the baseline records 450 g under the decorated key, the edit to 380 g is reported with both readings, and a ghost whose item is now in the closet is reported **and** dropped from the store |
| **1.11** | `_gearMode()` validates on **read** (unknown value → `manual`, legacy `balanced` → `recommended`), matching `_setGearMode` | `GearPackCore.tests.js` |
| **1.13 (G, H, H′)** | The three surfaces that rendered `totalWt` under a "base weight" name now say **"Total packed"** (mini preview, summary row, inspector hero + stat row), and the full card's hero carries a visible `widget.gearWeightFull.totalPacked` label (EN + ES) | `PackWeightSummaryWidget.tests.js`: "Total packed" present, `base weight` absent from the rendered card |
| **1.12 (B2/B3)** | The archive records the **packed** base weight (`baseWeightG`, grams, carry only — the same `atComputeBpwG()` the hero BPW chip uses) before teardown wipes the pack state; both `_extractBaseWeight` readers prefer it (÷1000) and fall back to the documented legacy chain; `StatsPanel` reads the same chain through one helper instead of its own two-field read | `ActiveTripView.tests.js` 36a2b: the entry is `baseWeightG: 1200` for a 1,200 g carry row beside 400 g worn + 300 g consumable, with no kg field invented; `AchievementRepository.tests.js` 14b: a 4.2 kg pack earns `ul_pioneer` but **not** `gear_minimalist` even though the typed goal says 5.2 kg, and a 2.0 kg goal cannot win a badge for a 6.1 kg pack; `UserStatsRepository.tests.js` 3b + `panel-content.tests.js`: the average is 3.9 from `baseWeightG` + a legacy `packWeight`, not 0.0 |
| **G5** | `td_gear_pack_snapshot`, `td_gear_pack_template`, `td_gear_pack_template_autoload` are in the gate's `OWNED_GEAR_KEYS` — owner-only access, so the growth gate now measures them | `npm run audit:gear-storage-ownership` exits 0; `audit-gear-storage-ownership.tests.js` 14/14 |
| **G6** | The "no window globals" test is a real assertion: it enumerates every `window.*` write and pins the allowlist to the one documented seam (`__tdTripShapeFacts`). Mutation-proved: injecting a second write fails the new assertion, and the old regex (no `m` flag, `||` short-circuit) reported "clean" for the same input | `GearPackCore.tests.js` — "the only window global core publishes is the documented __tdTripShapeFacts seam" |

### Deliberately not done here

- **`td_active_trip_confirm_state` in `OWNED_GEAR_KEYS`** (the other half of G5). Its owner is
  `ActiveTripView` (`AT_CONFIRM_STATE_KEY`), not `GearPackCore`, and the gate has exactly one
  OWNER — adding the key would either fail on nine legitimate readers or require a second owner
  concept in the gate. That is a gate redesign, not a baseline entry; `GearPackCore._persistConfirm`
  writing it stays documented as the one dual-writer.
- **Phase 0's engine consolidation (0.1–0.3, 0.5, 0.6, 0.8–0.13).** These are one slice: the
  parity gate has to be rewritten *with* them or the change cannot be measured. `npm run
  audit:gear-parity` still exits 0 with the sibling exemption in force, and still reports the 210
  divergent detector picks and 120 severity splits it explicitly does not fail on — i.e. the
  requirement is still not enforced. Start at 0.13's gate rewrite and let it drive the rest.
### Verification status (this slice)

Green: `GearKit.tests.js` (79 exports), `panel-content.tests.js` (4,694), `GearPackCore.tests.js`
(642), `GearPackWidget.tests.js` (2,219), `GearWeightWidget.tests.js` (215),
`GearWeightFullWidget.tests.js` (14), `ActiveTripFullWidget.tests.js` (701),
`PackWeightSummaryWidget.tests.js` (24), `PackWeightSummaryFullWidget.tests.js` (52);
`audit:gear-storage-ownership` (+ its 14 tests), `audit:gear-parity`, `audit:i18n-parity`,
`audit:attr-escaping`, `audit:console`, `audit:uikit`, `audit:dashboard-ux`, `audit:pack-mode-copy`;
`eslint` on every edited file.

`npm test`: 1,060 of 1,063 test files pass; the 3 failing files are pre-existing and outside this change
(measured on the tree after `npm run build`, and unchanged from the run before it):
`src/views/ActiveTripView.tests.js` (25 clock/weather-hazard assertions; measured identical at
`HEAD` with the working changes removed), `src/components/TripRangePicker.tests.js`
("setValue seeds duration (got 2.042)" — a real-clock duration) and
`src/views/widgets/CalendarWidget.tests.js` ("the next trip reads its start as a phrase" — a
real-date phrase). None of the three files is in this slice's diff.

`check:public-freshness` reports the tree stale: peers hold uncommitted hydration edits whose
served copies are not rebuilt. `npm run build` is deliberately left to the last change on the
tree, so it is not run here.

**1.12 data contract (migration + rollback).** `mission_history_logs[].baseWeightG` is a new
optional field, **grams, carry only, absent when nothing was packed**. Readers: `baseWeightG` → the
pre-existing `baseWeight` / `packWeight` chain, in kg — so every entry archived before this change
keeps resolving exactly as it did, and no stored number is reinterpreted. Rollback is deleting the
writer: the field is additive and no reader requires it. Because the fallback IS the typed designer
goal, a badge earned on a pre-`baseWeightG` entry keeps its goal-based basis; only new entries are
measured on the pack. No backfill is attempted (the pack state is gone by design at teardown).

- **Phase 1.14; Phases 2–5.** Untouched.
