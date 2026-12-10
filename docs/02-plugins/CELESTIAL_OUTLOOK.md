# Celestial Outlook — Data Sources, Proposals & Panel UX

**Canonical document** for the Celestial Outlook surface. Replaces three earlier
documents, now removed:

| Merged in | Was |
|---|---|
| Data sources + provider audit | `docs/02-plugins/CELESTIAL_DATA_SOURCES.md` |
| Improvement proposals PR-A…PR-Q | `docs/02-plugins/CELESTIAL_IMPROVEMENTS.md` |
| Panel UX audit | `docs/02-plugins/CELESTIAL_PANEL_UX_AUDIT.md` |

**Method:** every claim below was re-verified against source on **2026-10-04**. Items already
shipped were deleted rather than marked done. Line numbers are current; the previous audits'
citations had drifted by up to +1050 lines and were not trustworthy.

**Surfaces in scope**

| Layer | File | Owns |
|---|---|---|
| Panel | `src/panels/CelestialOutlookPanel.mjs` (3,337 ln) | Event collection, all 4 views, detail subpanel, Starlink/tonight cards, calendar export |
| Panel CSS | `src/panels/CelestialOutlookPanel.css` (1,316 ln) | Panel-scoped styles (inlined at `index-shell.html:1585`) |
| Dashboard card | `src/views/widgets/CelestialOutlookWidget.mjs` | Near-events hero + visibility bar |
| Observability math | `src/services/ObservationMath.mjs` (832 ln) | All local alt/az, altitude curves, visibility score, dark window |
| Object catalog | `src/services/ObservationCatalog.mjs` (491 ln) | Deep-sky + bright-star + planet entries |
| Constellation data | `src/services/CelestialCatalogue.mjs` (231 ln) | Widget-side constellation grades + sun-time resolution |
| Event provider | `src/services/AstroEventsService.mjs` | `enrichedSky` payload, NASA NeoWs, computed eclipses |
| Skyline read | `src/services/SkyDataService.mjs` (483 ln) | 5-level sun/moon precedence for Skyline surfaces |
| Satellite (server) | `server/services/StarlinkDataService.js` | Fleet stats, re-entries, SGP4 pass predictions |
| Satellite (browser) | `src/services/StarlinkDataService.mjs` | Cached client + `window.StarlinkDataService` |
| RPC | `server/rpc/astro.js` | Allowlist: `getLunarForecastData`, `getStarlinkData`, `getAstroEventsData` |

---

## 1. Blocking defects — CLOSED 2026-10-04

All seven are fixed. The root causes were different from what this section
originally claimed, so the corrections are recorded rather than the old text.
Every fix is locked by a regression guard, and each guard was proved by
re-introducing the bug and confirming the suite goes red.

**The correction that mattered:** B-1's original prescription — "publish
`window.AstroEventsService`" — is impossible. `AstroEventsService` imports Node
`child_process` and the bare specifier `astronomy-engine`; neither resolves in a
browser, so the module cannot load there at all. The payload had to be
*delivered* to the browser instead, which is what B-1 actually became.

### CLOSED

| # | Defect | Root cause | Fix |
|---|---|---|---|
| **B-1** | `window.AstroEventsService` never existed, so all 7 browser reads were silent no-ops and `enrichedSky` never reached the client | Two independent server-side discards: `fetchEvents` returned `enrichedSky` but cached `{events, lastUpdated}` only, so `getEnrichedSkyData()` returned null *everywhere*; and `AstroEventsPresenter.getForecast` dropped the field before the RPC projection | Cache `enrichedSky`; carry it through the presenter; add it to the `getAstroEventsData` projection. New single browser owner `src/services/AstroSkyPayload.mjs` (key `td_astro_enriched_sky_v1`) persists it via `fromRpcResult()`, adopted by **both** RPC callers. All 7 dead reads repointed. |
| **B-2** | camelCase producer / snake_case consumers → golden + blue hour durations permanently `0` | `computeHourDurations` read `golden_hour_begin`; the producer writes `goldenHourBegin` | Consumers read camelCase. `computeHourDurations` itself has no caller, so the live path is `AstroSkyPayload.hourDurations()`. Also added the `sunrise`/`sunset` fields the producer computed and dropped. |
| **B-3** | `CelestialOutlookPanel.tests.js` was red; two commits claimed "All tests pass" | Stale source-shape assertions | Fixed both, added ~35 guards, and deleted the dead `_persistEnrichedSkyToStorage` (early-returns on the server, superseded). |
| **B-4** | cold-cache auto-fetch unreachable — a first open never fetched | `events.length === 0` could never be true: the constellation push alone guarantees ≥3 entries on any date/latitude | `providerEventCount` captured immediately after `_celestialPanelReadEvents()`, before every synthetic push. Also repaired the branch that became reachable: wrong selector (`.cel-featured` → `.panel-featured`), duplicate `var SP`/`loadingHint`, `aria-hidden` + `aria-live` conflict, double emoji, unreachable `.catch`, and a failure path that stranded users on shimmer with the sort headers wiped. |
| **B-5** | `getCachedSnapshot` does not exist → Starlink pass/re-entry rows were dead UI and `data-target-idx` drifted | Wrong method name on `StarlinkDataService` | Call `getCached()`. Removed the both-branches-`null` ternary. |
| **B-6** | Google Calendar export labelled local wall-clock as UTC — every event off by the viewer's offset | Built the stamp from `getFullYear()`/`getHours()` then appended `'Z'` | Reuse the existing `_celICSStamp` UTC helper. Added `noopener` to the new tab. |
| **B-7** | `window.globalShowConfirm` is not an API anywhere — 12 dead lines | Guard always false | Deleted. `_planTripFromEvent` already routes through the canonical `globalConfirmTripCreation`, and a second dialog would have double-confirmed. |

### Collateral defects found while fixing the above

These were **introduced or exposed** by the fixes and had to be fixed in the same
change, or the fixes would have shipped new bugs:

- **Wrong Moon altitude.** Activating the payload made `enriched.moon.ra || 0`
  yield `{ra: 0, dec: 0}` — truthy — which suppressed the real ephemeris from
  `ObservationMath` and computed the Moon from RA 0h / Dec 0°. The payload's
  `moon` has no RA/Dec and there is no `sun` object at all. Removed; RA/Dec now
  comes only from `getSolarSystemPositions`.
- **Every sunrise off by the UTC offset.** The payload stores ISO instants, but
  `SkyDataService.parseTimeToHours` and `CelestialCatalogue.to24h` both regex for
  `HH:MM`, so they silently extracted the UTC digits; the panel pushed the raw
  ISO string into a text row. `AstroSkyPayload.sunTimes()` now converts to local
  `HH:MM` once, at the owner.
- **Moon angular size labelled arcseconds** when it is computed in degrees.
- **No staleness guard.** A payload describing one night at one place was served
  indefinitely. `read()` now returns null past `MAX_AGE_MS` (36 h).
- **Key missing from the logout mirror** in `src/auth/Login.html`.
- **AppCache version** bumped 3 → 4 so a cached response without `enrichedSky`
  is not served for a full 12 h TTL; `js/rpc-cache-policy.mjs` now documents the
  read path per AGENTS §9.4.
- Seven stale or wrong comments corrected, including three references to a
  `_buildEnrichedSky` that never existed (it is `_computeEnrichedSky`).

## 2. Panel UX — still open

Items already fixed were removed. Verdicts are 2026-10-04.

| # | Issue | Verdict | Evidence |
|---|---|---|---|
| **UX-1** | **Stale-index after table sort.** `_sortEventsBy` now does `events = events.slice().sort(…)` (`:2833`), which does **not** fix the reported symptom: `events` is the mount-scope binding (`:2376`), so grid/flow indices computed against the original date order (`:1817, 1828, 1829, 1846, 1861`) are now stale against a *sorted copy*. `_setActiveView` (`:2769-2784`) only toggles `display`. Sort the table by Name → switch to Grid → click card 3 → **wrong event's detail opens.** The audit's second option (re-render grid/flow on view switch) was the correct fix. | OPEN | `:2833`, `:2769-2784` |
| **UX-2** | **Reduced-motion rule is inert.** A rule was added at `CelestialOutlookPanel.css:705` (`.cel-full-root .cel-hero::after { animation: none; }`) but the declaration it cancels — identical selector, identical specificity — sits **180 lines later** at `:875-887` (`animation: celStarsDrift 60s linear infinite;` at `:885`). The later rule wins; `:705` is dead. It only *appears* to work because `src/styles/styles/_mobile-shell.css:96-101` has a global `animation-duration: 0.001ms !important` reset in a stylesheet loading 1,264 lines earlier. The new `cel-skeleton-shimmer` (`:1038, 1061, 1068, 1075`) has no reduced-motion rule at all and relies on the same accident. | OPEN | `css:705` vs `css:885` |
| **UX-3** | **Trip date never reaches the visibility maths.** `:1462` reads `missionCtx.tripStart \|\| new Date()`, but `_resolveMissionContext()` (`:516-542`) returns only `{ name, lat, lon, elevation }` and **never sets `tripStart`**. So `refDate` is always `new Date()`. Same at `:1201`; `_celestialPanelDeepSky` hardcodes `new Date()` at `:1125`. This is what broke the two tests in B-3 — commit `87b1b476`'s claim "uses trip date via `missionCtx.tripStart`" is false. | OPEN | `:516-542`, `:1462` |
| **UX-4** | **Two planet-altitude algorithms disagree about the same night.** `_celestialVisiblePlanets` (`:1040-1053`) still uses a static J2000 table (`Mercury ra 0.5/dec 8` … `Neptune 23.5/-3`); the commit only added a comment. Meanwhile `getSolarSystemPositions` (`:1079-1084`) is **already called and its 7 real planet positions discarded**. Its results are promoted into the shared event list with `altitude` (`:1501-1511`, gate instantaneous ≥ 10° at `:1100`), while `_celestialPanelTonightTargets` (`:1192-1219`) uses `getPlanetAltitudeCurve` with a peak-over-night ≥ 20° gate. Different algorithm, gate, and date source. | OPEN | `:1040-1053` vs `:1192-1219` |
| **UX-5** | **God function grew.** `_celestialPanelBuildBodyHtml` is `:1425-1914` = **490 lines** (was 345). It still does event reads, cache provenance, sun times, mission context, 5 synthetic event promotions, chip counts, and 4 view builders. Unmentioned by the old audit: `celestialPanelMount` is `:2353-3069` = **717 lines** and is now the largest function in the file. Also: the JSDoc at `:1032-1038` documenting `_celestialPanelBuildBodyHtml` is orphaned ~390 lines above its function, directly above `_celestialVisiblePlanets`, so it now reads as that function's docs. | OPEN | `:1425-1914`, `:2353-3069` |
| **UX-6** | **No-results state does not cover search or the default view.** Grid (`#cel-grid-empty`, `:1868`) and table (`:1904`) blocks exist with `panel.celestial.noResults` i18n. But (a) the search handler (`:2619-2627`) never toggles them; (b) the **Cards view — the default — has no empty state at all**, since `_setActiveView` sets those containers to `display:none` when inactive (`:2775`); (c) the `.cel-featured-empty` fallback at `:2667` is dead because `.cel-grid-empty` always exists in the markup. | PARTIAL | `:2619-2627`, `:2775` |
| **UX-7** | **RPC failure is invisible.** `_fetchCelestialEvents` (`:739-767`) swallows failures at two levels and **never rejects**, so the Refresh error toast at `:2485-2487` is unreachable and `:2483` remounts unconditionally against the same stale cache. No error text, no toast, no retry. The only signal is the provenance line (`:1587-1591`) reading "Showing locally computed sky objects — live sky data has not loaded yet", which is not styled or announced as an error. The toast string is also hardcoded English. | OPEN | `:739-767`, `:2485-2487` |
| **UX-8** | **Skeleton branch is unreachable and internally broken.** Blocked by B-4. Even if reached: `var SP` and `var loadingHint` are declared **twice** in the same scope (`:2388-2389` and `:2413-2414`); `loadingHint` #1 is captured before `:2410` detaches it; `loadingHint` #2 lands on `.cel-featured-empty-name` (`:1834`) inside the hidden `#cel-view-cards-container`. The skeleton cards also carry `aria-hidden="true"` **and** `aria-live="polite"` **and** `aria-busy="true"` (`:2394, 2398, 2402, 2406`) — `aria-hidden` removes the subtree from the a11y tree, so the live region can never announce. `.mjs:2412` also wipes `#cel-view-table`, silently no-oping sort wiring. | OPEN | `:2388-2414` |
| **UX-9** | **Filter chips have no initial `aria-pressed`.** Set on click (`:2642`) but absent from the rendered markup (`:1791`, `:1800`). On first paint every chip reports no pressed state. | PARTIAL | `:1791`, `:1800` |
| **UX-10** | **Resource-link labels still hardcoded.** `'Wikipedia'`, `'NASA'`, `'Time & Date'`, `'Heavens-Above'` (`:2064-2069`), plus `'NASA Eyes'` (`:2071`) and `'Sky Map'` (`:2076`). The dark-sky recommendation *is* i18n'd (`:2002-2003`). Brand names are arguably locale-invariant; `'Sky Map'` is not. | PARTIAL | `:2064-2076` |
| **UX-11** | **Group-by and Range still remount the whole panel** (`:2523`, `:2539`), losing scroll and rebuilding timers/popover listeners. Filter chips, view switching, and hero-stat filtering were fixed (`:2637-2678`, `:2769-2799`, `:2684-2691`). | PARTIAL | `:2523`, `:2539` |
| **UX-12** | **`.cel-solar-context` renders unconditionally** (`:1742-1762`) with no `if (targets.length)` guard, and `_celestialPanelTonightHtml` returns `''` when targets are empty (`:1275`) — so a zero-target night shows only "Tonight · 0 objects visible tonight", a fact rather than guidance. The `.cel-deepsky-empty` note is gated on `totalTonight > 0` (`:2663`) and can therefore never fire when there are genuinely zero targets. | OPEN | `:1742-1762`, `:2663` |
| **UX-14** | **Timezone is never shown to the user.** Labels are local (`:263-268`, `:277-284`) and ICS is UTC (`:3126-3134`), correctly; the `'~HH:00 local time'` peak label (`:2058`) names no zone. See B-6 for the actual bug next to it. | OPEN | `:2058` |
| **UX-15** | **Disabled "Add all events" uses forbidden inline styles.** `:2496-2502` sets `style.opacity` / `style.cursor` because `.panel-overflow-action` (`_panel-primitives.css:1483-1508`) has no `:disabled` rule. AGENTS §10 forbids new inline styles. | OPEN | `:2496-2502` |

### 2.1 Smaller defects found during verification

- **`hasEvents` is computed before the synthetic pushes** (`:1492`), so the condensed "Next Up"
  (`:1610`) and the Cards view (`:1809`) disagree on emptiness. With zero provider events the
  condensed view says "No upcoming celestial events" while Cards renders a Milky Way card.
- **`nextEv = events[0]` can be an undated synthetic entry** (`:1646`). If every provider event
  is undated (all sorted to `Infinity`, `:376-377`), the hero spotlight and countdown advertise
  a permanent object with an empty countdown.
- **`mainShown` counts Starlink rows** (`:2649`), which carry `cel-item-clickable` (`:1351`,
  `:1363`) but no `data-cat`. They hide under every non-"All" chip while inflating the count
  that gates the no-results note.
- **Fresh untranslated English** reachable by `es` users: `"— visible tonight"` (`:2993`),
  `"— Starlink pass visible tonight"` (`:3025`), `"— Starlink re-entry event"` (`:3054`) — all
  passed as `description`, which `_celDetailBodyHtml` renders verbatim (`:1947-1951`). Also ICS
  `DESCRIPTION` (`:3108`), Google Calendar `details=` (`:3162`), the Refresh error toast
  (`:2486`), and the on-trip warning toast (`:3176`).
- **Duplicate i18n home:** `panel.celestial.groupAll` appears twice in EN
  (`js/i18n-dict.mjs:3133`, `:3219`) and twice in ES (`:9358`, `:9449`). Identical values, so
  nothing breaks, but AGENTS §9.7 names a duplicate-home rule that
  `audit-i18n-dict-parse.mjs` does not yet implement.
- **Dead local:** `var starlinkData = starlinkSnap || (… ? null : null);` (`:3002`) — both
  ternary branches are `null`; never read.

### 2.2 Standing a11y/design state

**One switch per concept.** The inspector config panel (`CelestialOutlookConfigPanel.mjs`)
renders a concept the card and the panel both show — Planets, the Moon, meteors, eclipses,
NEOs, Starlink — as ONE row. The row's catalog entry declares both ids (`ne_cat_<key>` for the
card, `cel_visibility_v1` for the panel) and the switch writes both, so there is no second
"Planets" toggle under another head. Rows the panel alone filters (the tonight object classes,
the tracked satellites) write only `cel_visibility_v1`.

**Three groups, one head each.** The sheet renders *Major Solar System*, *Satellites* and
*Sky & events*. Panel-only rows cannot open a section of their own: they declare
`mergeInto` in `_NECFG_PANEL_VIS_GROUPS` and render inside that widget group's disclosure — the
tracked objects (ISS, CSS, HST, BlueWalker 3, ACS 3) inside *Satellites*, the tonight object
classes (stars, galaxies, nebulae, clusters, constellations, Milky Way) inside *Sky & events*.
The group master switch and its "n of m on" count include the merged rows, so one switch still
means all of them. There is deliberately no "All tracked satellites" row: the group master says
it.

The panel's ⋯ → *Categories & visibility* action opens that same config panel through
`openSubPanel('celestial-outlook-config')`, so it stacks above the Celestial Outlook panel and
closing it returns there (`mountPanel` would unmount the panel the reader came from). It used to
call a non-existent `openPanel` and fall back to a `celestial-visibility` sub-panel that was never
registered, so the action did nothing. That bespoke dialog (and its `.cel-vis-*` CSS) is gone: one
settings surface, and it is the only writer of `ne_cat_*`.

Keyboard operation, focus visibility, accessible names, heading hierarchy, tokens, typography,
spacing, radii, shadows and breakpoints are all sound. The outstanding a11y items are UX-2
(reduced motion), UX-6 (no-results announcement), UX-8 (skeleton a11y conflict), UX-9
(`aria-pressed`), and UX-7 (no error announcement). Touch targets: table inspect buttons are
44 px; grid/flow card buttons are `min-height:36px` (`css:222-223`).

---

## 3. Feature proposals — not shipped

Proposals that shipped were deleted; §6 records them as a one-line dedup ledger. Six proposals
(C, E, F, G, I, M) named `src/views/widgets/NearEventsFullWidget.mjs` as their integration
surface; **that file was retired** and work that landed was re-homed onto the panel.

### Still worth building

| # | Proposal | Effort | Note |
|---|---|---|---|
| **PR-C** | **Tonight's observing-window card.** Best dark-sky window derived from twilight + moon: "Best dark sky 21:30 – 04:25 (6h 55m)", moon-up/down status, Bortle badge, and a polar-region "no twilight tonight" branch. | Small | `ObservationMath.getNextDarkWindow()` **already exists** (`ObservationMath.mjs:149`, exported `:800`, bridged `:821`) and has **zero consumers**. This is a pure render job. |
| **PR-B** | **Twilight timeline bar.** Horizontal colour-coded day/night strip (night → astro → nautical → civil → golden → day → …) with a current-position marker. | Medium | Nothing equivalent exists. Depends on B-2 (the timestamps must be readable) and B-1. |
| **PR-H** | **Dark-sky quality score as a night card.** The computation already shipped but only as a per-target bar on the *dashboard* widget, absent from the panel. Needs a twilight term, dark-window duration, Bortle badge text, and a hardcoded `altDeg: 60` removed (`CelestialOutlookWidget.mjs:1228`). Its `"Visibility"` label has no i18n key. | Small | Blocked by B-1 (its weather/moon inputs come from the dead `window.AstroEventsService` read and default to `cloudCoverPct: 0, bortleClass: 5`). |
| **PR-K** | **Milky Way core season + tonight's window.** Today only a single pre-computed night event exists (`AstroEventsService.mjs:229-237`). Needs the season span, an "N more nights" countdown, tonight's core altitude, and the best dark-sky viewing window. | Small | |
| **PR-L** | **Zodiac positions** ("Sun in Virgo · Moon in Scorpius"). `CONSTELLATION_BY_RA` and `lookupConstellation` exist but are **module-private** (`ObservationCatalog.mjs:176, 192` — absent from both the export list `:456-470` and the bridge `:476-490`). Needs exporting + a render. The panel's existing zodiac table (`:570-590, 630-639, 661-667`) answers a different question ("which constellations are up"). | Small | |
| **PR-P** | **Limiting-magnitude calculator.** `MAGNITUDE_PRESETS` (`ObservationCatalog.mjs:128-132`) are static optics limits, not Bortle/moon derived. Needs the Bortle table + moon penalty + a "which catalog objects are reachable" readout. | Small | Pairs naturally with PR-H. |
| **PR-I** | **Blue hour as a first-class event.** Golden hour ships as Sunrise + "Golden Hour (morning/evening)" via a local ±30-min heuristic (`CelestialOutlookWidget.mjs:394-453`) — **not** the `enrichedSky` timestamps PR-I specified. Blue hour is not an event at all. | Small | Blocked by B-1 + B-2. |

### Not started — larger surface, lower priority

| # | Proposal | Effort | Note |
|---|---|---|---|
| **PR-G / PR-Q** | **ISS and other bright satellites.** The service loads only `GROUP=starlink` (`StarlinkDataService.js:33`); `GROUP=stations`, Tiangong, Hubble, Iridium appear **nowhere** in the repo. The RPC is a single constellation-agnostic `getStarlinkData`, so the schema needs a group parameter. All user-facing labels are literally "Starlink". | Small once SGP4 exists | Highest wow-factor per effort in this table. |
| **PR-M** | **Aurora forecast** (NOAA SWPC KP index, free, no auth). No `AuroraDataService` exists; no `swpc`/`ovation`/KP reference anywhere. All `aurora` hits are the unrelated ColorTint backdrop. | Medium | Gated on latitude to be worth building. |
| **PR-N** | **Comet tracker** (JPL Small-Body Database + quarterly curation). Only an emoji classifier regex exists (`:212`). | Medium | |
| **PR-O** | **Seeing forecast** (arcsec). No provider integrated. Every current "arcsecond" reference is Sun/Moon angular *size*, not seeing. | Medium | Narrow audience. |

### PR-A — now genuinely shipped

B-1 and B-2 are closed, so the payload finally reaches the browser: it is cached,
projected on the RPC, persisted under `td_astro_enriched_sky_v1`, and read back
through `AstroSkyPayload`. The panel's Tonight's Sky block now renders real
sunrise/sunset, golden hour, blue-hour durations, day length, sun distance, moon
phase/illumination and angular size.

Still worth doing on top of it:

- The twilight `Begin`/`End` pairs are crossing **instants**, not windows — both
  hold the same value. PR-B's timeline needs that resolved first.
- `sunStatus`, `moonStatus`, `midnight`, `night.*` and `moon.distance` are parsed
  and still unrendered.
- Two consumers read a payload shape that does not exist: `CelestialOutlookConfigPanel`
  wanted `data.sun.*` (repointed to the top-level `sunrise`/`sunset` when the
  payload gained them). Worth a sweep for more of the same.

---

## 4. Data sources — current state

### IPGeolocation: removed

The `/astronomy` call is gone; sun/moon/twilight are computed locally from `astronomy-engine`
(`AstroEventsService.mjs:776-782`). `fetchEvents()` (`:650-837`) now calls only NASA NeoWs
(`:701`) plus astronomy-engine eclipse searches (`:756-774`). `api.ipgeolocation.io` has **zero**
hits in source. Regression-locked at `js/api.service.tests.js:626-633`.

Residue, documented out of scope: `Utils/EnvKey.mjs:38` still maps `'IPGEOLOCATION_KEY'`, and
`.env.example:106` still carries the commented key. Neither is a call site. See
`docs/05-archive/legacy/pr-ipg-remove-ipgeolocation-dependency.md`.

### `enrichedSky` field audit (the 44-field IPGeolocation table is obsolete)

With IPGeolocation gone there is no external 44-field response to audit against; the payload is
now built locally. What survives is the *shape* the old table documented, and it is parsed
(`AstroEventsService.mjs:598-637`) but — per B-1/B-2 — **not rendered**. Fields currently
computed and unread: `sunStatus`, `moonStatus`, `midnight`, `night.start/end/isNight`,
`moon.distance`, and all 20 morning/evening twilight + golden-hour + blue-hour timestamps.

The only reachable reads are the panel's `localStorage` fallback (`:437-447`), which covers just
`sunrise/sunset/goldenHour/moonPhase/moonIllum`. Fix B-1 before re-auditing this.

### Tracked satellites (ISS, CSS, HST, BlueWalker 3, ACS 3) — as built

Server `server/services/TrackedSatellitesService.js`, RPC `getTrackedSatellites(lat, lon)`,
browser client `src/services/TrackedSatellitesService.mjs` (snapshot `td_tracked_satellites_v1`,
30 min client TTL, 30 min per-cell server pass cache). Passes are ≥10° elevation in the next
24 h; the panel promotes them into the event list as `tracked-satellite` (chip, rows) and the
tracked block, and the config panel's per-object toggles (`cel_visibility_v1` ids such as
`tracked-sat:25544`) hide them.

This surface was dead until 2026-12-10: the CelesTrak query asked for several catalog numbers
in one `CATNR` (rejected: *"Invalid query … is not an integer"*) and for `FORMAT=JSON`, whose
current projection carries GP fields but **no TLE lines**; and the SGP4 calls used the
`satellite.js` spellings (`twoline2satrec`, `propagate(satrec, date)`, `topocentric().elevation`)
that this `sgp4` build does not have. Every row became `null`, `passes` was always `[]`, and the
panel rendered no tracked block at all. Correct idioms: one `FORMAT=TLE` request per object,
`twoline2rv(l1, l2, wgs84())`, `propogate(satrec, y, m, d, h, min, sec)`, and look angles from
`topocentricToLookAngles()` with `gstimeFromDate(...)` (never `gstime(date)` — that takes a
Julian date). Locked by `server/services/TrackedSatellitesService.tests.js`.

### Tile detail — an up-now object is not "upcoming"

`_celTonightTileEvent(t, S)` builds the object a Visible Tonight tile opens: no date (it
is observable now), `visibleTonight: true`, and a localized description
(`panel.celestial.visibleTonightDesc`, type localized through `_celTypeOne`).
`_openCelestialEventDetail` keys its header on that flag, so the date line reads
**Visible Tonight** instead of **UPCOMING** — an undated event is only "upcoming"
when it is genuinely a future appointment.

When the hero's day stepper is on a future night the helper records
`visibleNight` ("Dec 11"), and both the header and the description follow it:
**Visible that night · Dec 11** and `{name} ({type}) — visible on {date}`
(`panel.celestial.visibleThatNight` / `…ThatNightDesc`). A tile always names the
same night the card above it does.

### Hero day stepper — one focus for the card

The hero carries the Sky panel's inline stepper (`_celDayNavHtml`, the shared
`.lunar-nav-inline .sky-nav-inline` classes, ids `cel-day-prev` / `cel-day-next`,
rendered through `buildHeroBanner`'s `bodyExtra` slot) and `_celDayOffset` is the
single focus: `0` = today, reset on unmount, clamped to today…+14. Everything in
the card renders for that day — the events count (`_celIsSameDay`), Next Up
(`_celNextUpEvent(events, since)`), Visible Tonight (`_celestialPanelTonightTargets(…,
atDate)`), and the card title (`Tonight`, else `Night of {date}`). The satellites
row belongs to today only: pass predictions cover the next 24 h, so a future
night must not borrow tonight's list.

### Tonight card — one satellites row, Next Up by soonest

`_celestialPanelSatellitesHtml` renders ONE `Satellites` row for both satellite kinds
(`data-cel-satellites-open`) carrying `{s} Starlink · {t} tracked · {n} in orbit` plus the
soonest pass of EITHER kind (`_celSatNextPass`). `_openSatellitesDetail` opens one
`satellites-detail` sheet — tracked objects, then fleet stats, Starlink passes, re-entries —
from the `window._celSatellitesDetailData` bundle the row published, so the sheet cannot
contradict the row. The placeholder ships `hidden` until a snapshot can fill it, and `mount()`
runs ONE async pass over whichever snapshot is missing, then refreshes once
(`_celSatellitesPromoted`); the clients write their caches before resolving, so the refresh
renders from the snapshot instead of fetching again.

`Next Up` is `_celNextUpEvent(events)` — the soonest event still ahead, never `events[0]`. The
event list is grouped for reading (provider events, locally derived objects, satellite
passes), so its head could be hours away while an ISS pass left sooner (2026-12-10).
`Visible Tonight` likewise covers tracked passes (`tracked-satellite`, 3 max) beside Starlink
passes, deep-sky objects and solar-system bodies.

### Starlink — as built

Server `server/services/StarlinkDataService.js`, all fetches through `server/external-http.js`:

| Card | Source | Cache |
|---|---|---|
| Fleet stats | CelesTrak SATCAT `records.php?NAME=STARLINK&FORMAT=JSON&MAX=20000` | 12 h |
| Re-entries | CelesTrak `gp.php?SPECIAL=DECAYING&FORMAT=JSON`, filtered `STARLINK*`, top 8 | 12 h |
| Pass predictions | CelesTrak TLE `gp.php?GROUP=starlink&FORMAT=TLE` + `sgp4@1.0.10` | TLE 2 h; passes 6 h per 0.5° cell |

Pass scan is two-phase to bound cost: 5-min coarse grid over 24 h for ~10.7 k sats gated on
elevation > 3°, then 20 s refinement inside candidate windows, tracking peak elevation /
azimuth / time above 10°. Filtered on peak ≥ 10°, observer sun < −6°, and satellite sunlit
(Earth-shadow cylinder test). ~3–4 s cold.

**Two documented traps for whoever extends this:** `FORMAT=JSON` on `gp.php` returns no data for
this group — use TLE + parse; and the SATCAT name feed includes decayed objects, which
`GROUP=starlink` excludes.

Browser client `src/services/StarlinkDataService.mjs` persists a local snapshot
(`td_starlink_data_v1`) for instant paint + offline degradation. **Note B-5:** the panel calls a
method name that does not exist, so its own Starlink wiring is dead despite the service being
correct.

Deferred by choice: train tracking by launch date (needs a `LAUNCH_DATE` cross-reference plus a
brightness model); catalog refresh cadence (SATCAT 12 h / TLE 2 h matches CelesTrak's own
cadence; real-time TLEs are available on a shorter poll).

### `astronomy-engine`

`^2.1.19` in `dependencies` (`package.json:130`), installed 2.1.19. Two importers:
`AstroEventsService.mjs:49` (guarded by `ASTRONOMY_ENGINE_AVAILABLE` at `:123`, `:159`) and
`server/services/StarlinkDataService.js:30`. Deliberately **not** used by `ObservationMath.mjs`
or `ObservationCatalog.mjs`, which use local J2000/Standish math.

---

## 5. Open decisions

1. **PR-B timeline orientation** — horizontal strip or vertical stacked blocks?
2. **PR-F/PR-G presentation** — individual satellites or grouped "trains"?
3. **PR-H placement** — badge on the existing sky-info block, or its own card in the panel?
4. **PR-L scope** — visible planets only, or all planets including those below the horizon?
5. **PR-P output** — the magnitude value alone, or with a naked-eye star-count estimate?
6. **UX-3 seam** — should `_resolveMissionContext()` gain `tripStart` (so the panel honours the
   trip date), or should the panel stay explicitly a *tonight* surface? Today the code claims
   the former and implements the latter, and the tests encode the latter.
7. **UX-4** — promote the shared planet list onto `getPlanetAltitudeCurve`, or drop the static
   J2000 table and let the ephemeris feed both surfaces?

---

## 6. Shipped — no action

Kept only so these are not re-proposed. Each is verified present in source.

| Item | Where it lives |
|---|---|
| PR-D Starlink fleet stats | `server/services/StarlinkDataService.js:152-227`; panel `:1320-1369` |
| PR-E Starlink re-entries | `StarlinkDataService.js:201-223`; panel `:1359-1366`, promoted `:1558-1566` |
| PR-F Starlink pass predictions | `StarlinkDataService.js:252-436`; panel `:1342-1358`; Insights insight `:523-556` |
| PR-J deep-sky visibility tonight | `ObservationCatalog.buildDeepSkyEntries:429-454` + `ObservationMath.computeDeepSkyVisibility:752-793` → panel `_celestialPanelTonightHtml:1274-1313`. Shipped as a fixed alt/airmass/moon gate (`ObservationMath.mjs:768-781`), not the proposed Bortle-derived limiting magnitude — that gap is PR-P. |
| IPGeolocation removal | §4 above |
| Taxonomy single-sourced in `CEL_TYPES` | `CelestialOutlookPanel.mjs:159-173`; every chip/avatar/accent derives from it |
| `NearEventsFullWidget` retired | Deleted; entry points re-pointed onto the Celestial panel |
| `.cel-solar-context` consolidated to one tonight surface | `:1274-1313` + `:1716-1762` (the zero-target case is UX-12) |
| Starlink card folded as a `<details>` disclosure | `:1716-1762` |
| Celestial gate for the Insights Starlink tip | `isPluginEnabled('celestial')` via `js/plugin-enabled.mjs`; gate is `npm run audit:plugin-domain-gate` |
| Constellation catalogue single-sourced | `src/services/CelestialCatalogue.mjs` |
| Widget sun times prefer real sky data | `CelestialCatalogue.resolveSunTimes:210-219` |

### UX items closed (removed from §2, listed for the regression tests owed in B-3)

`_celDesc` duplicate `planet` branch (the `—°` fallback remains open as part of UX-4's family) ·
avatar classes for planet/constellation/milky-way/sun · double overflow divider · inline
`onclick` in the detail subpanel · grid-card inspect buttons · Undated bucket for undated events
+ documented past-date drop · `_celSunRaHrs` documented as ±15° · `typeOrder` derived from
`CEL_TYPES` with `conjunction` removed · Plan Trip confirmation (via the pre-existing
`globalConfirmTripCreation`, see B-7) · "Add all events" disabled with no dated events (but see
UX-15) · NEO filter chip + count · locale-aware flow-card timing badge and month headers.

---

## 7. Verification

```bash
node src/services/AstroSkyPayload.tests.js       # new owner module
node src/panels/CelestialOutlookPanel.tests.js
node src/services/CelestialCatalogue.tests.js
node src/views/widgets/CelestialOutlookWidget.tests.js
node server/rpc/astro.tests.js
node src/services/ObservationMath.tests.js
node server/services/StarlinkDataService.tests.js
npx eslint src/panels/CelestialOutlookPanel.mjs src/services/{AstroEventsService,ObservationMath,ObservationCatalog,CelestialCatalogue}.mjs
npm run audit:i18n-parity                            # 2 pre-existing findings, unrelated (panel.weather.source.*)
node scripts/audit-i18n-dict-parse.mjs
npm run audit:plugin-domain-gate
npm run audit:window-namespace                        # if B-1 adds a bridge
npm run audit:uikit && npm run audit:attr-escaping
```