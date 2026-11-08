# Journal Surface — Consistency, Persistence & Question Review

**Status:** Audit — 2026-09-13. Describes what ships today; where this document and the code disagree, the code wins.

**Scope:** the Trip Journal family — the dashboard/right-inspector widget, the Full right panel, the Active Trip journal step, the archive that a finished trip writes, the export paths, and the legacy `JournalView` / `GlobalJournal` surfaces still included in the shell.

**Why this document exists:** the journal is the one feature that holds the user's own writing about a trip, and it is spread across **three stores, four i18n mechanisms and three completeness models**. Nothing documented which surface owns what, so the drift was invisible. This is the map.

> **The one-sentence summary:** the journal writes reliably *within* a session and *within* localStorage, but it can silently destroy a user's legacy quick notes (J1), it reports days as "logged" using values it invented from the forecast (J2), it counts completeness three different ways (J3), it renders English for every user (J4), and a finished trip is **never persisted to the server** (J7) despite a full Mongo repository existing for exactly that.

---

## 1. Surfaces and source-of-truth files

| Surface | File | Mounted by | Mode |
|---|---|---|---|
| Journal widget (dashboard card + right inspector) | `src/views/widgets/JournalWidget.mjs` (2597) | widget registry | editor, or read-only summary outside a trip |
| Journal Full right panel | `src/views/widgets/JournalFullWidget.mjs` (2699) | `slot-journal-full` | editor / summary (+ Trip Details tabs for a history entry) |
| Active Trip journal step | `src/views/ActiveTripView.mjs` (journal step + hero chip) | AT canvas | read + quick notes |
| Edit-Journal modal | `JournalFullWidget._openJournalEditModal` | full panel action | editor modal, teleported to `<body>` |
| Legacy journal wizard | `src/views/JournalView.html` (2799, include `index-shell.html:587`) | dashboard "mission accomplished" path | its own wizard |
| Legacy history repo | `src/utils/GlobalJournal.html` (`localStorage.js`) | `index-shell.html:459` | `window.journalRepo` over `mission_history_logs` |
| Shared state service | `src/services/JournalService.mjs` (675) | `index-shell.html:332` as the `JournalService` bridge | schema, migration, prefill, completeness, share card |
| Server journal RPCs | `server/rpc/journal.js` (84) | `/api/rpc` domain handler | narrative + **stubbed** PDF exports |
| Mongo trip logs | `src/repositories/TripLogsRepository.mjs` (206) | server-only, uninstantiated | `trip_logs` collection |

Both widgets delegate storage to the `JournalService` bridge when present (`JournalWidget._readState`/`_saveState` at `:215`/`:245`; `JournalFullWidget._readState`/`_saveState` at `:34`/`:59`) and fall back to a direct `localStorage` read/write when the bridge is absent. **`JournalService` is the canonical schema owner** — the fallbacks are a pre-load race guard, not a second schema.

---

## 2. Data model

`JournalService` owns one storage key with this shape:

```js
{
  version: 1,
  tripName: '', tripDesc: '', tripPhotoUrl: '',
  activeDay: 'D0',
  days: { D0: { /* ~39 fields */ }, D1: { ... } }
}
```

The per-day object (`createEmptyDay`, `JournalService.mjs:35`) is the union of every section: rating/mood/sleep/energy, crew morale + notes, distance/elevation/movingTime/avgPace/terrain, hydration (water/electrolytes/springs/notes), nutrition (calories/protein/foodKg), gear (plannedWeight/actualWeight/gearDelta/gearNotes), weather (predicted* + actual* + notes), `links[]`, `notes`, `tags[]`, `moments[]`, `sectionsCollapsed[]`, and the five pitch fields.

Day keys are zero-based (`D0` = the trip's first day). Every user-facing surface renders them 1-based (`JournalWidget._dayLabel:166` → "Day 1"), and the storage keys stay zero-based. **This is correct but is a trap** — the archive keeps the raw `days` object, so any new reader must remember the offset.

Trip-level identity (`tripName`, `tripDesc`, `tripPhotoUrl`) lives on the journal, not the draft, and the archive promotes the journal's `tripName` over the draft-derived title (`ActiveTripView.mjs:12219`).

---

## 3. Storage map

| Key | Owner | Writers | Readers | Shape |
|---|---|---|---|---|
| `td_active_trip_journal` | `JournalService` | `JournalService.saveJournalState`, `ActiveTripFullWidget.mjs:2630` | both widgets, `ActiveTripFullWidget`, `ActiveTripView`, `DashboardView` | **structured object** (but historically also a bare array — see J1) |
| `td_active_trip_journal_notes` | `ActiveTripView` (`atReadJournalNotes`/`atWriteJournalNotes`) | `ActiveTripView` | `ActiveTripView` | array of `{text, createdAt}` |
| `mission_history_logs` | `GlobalJournal.html` `LocalJournalRepository` | `ActiveTripView.atArchiveCompletedTrip`, `journalRepo.save` | 6 panels/repos + `CommandPalette` + `GlobalPdf` | array of archived trip entries |
| `trip_dialed_pastLogs_cache` | shell history widgets | `ActiveTripView.atArchiveCompletedTrip` (+ 10 more) | `HistoryPanel`, rail badge, `StatsPanel`, **22 total** | array of archived trip entries (capped 100) |
| `journal_draft` | `JournalView.html` | legacy wizard (+ `TripCommonCard`, `DashboardController`) | legacy wizard, `DashboardController` | **flat draft object** — a different model |
| `td_trips`, `td_trip_logs`, `td_past_trips` | — | *nothing in production* | 5 consumers as fallback | never populated (J11) |

### 3.1 Two keys carry every archived trip, with the same content

`atArchiveCompletedTrip` (`ActiveTripView.mjs:12445`) deliberately writes the **same** composed `logEntry` into both `mission_history_logs` and `trip_dialed_pastLogs_cache`, and documents why (two different UI generations read two different keys). It is correct today, but it is a **duplicated store with no reconciliation** — the two can diverge the moment any other writer touches one of them, and 11 writers do. A single `TripArchive` module that owns both would remove the class.

The legacy dual-write is also what makes the 5-key fallback lists necessary (`HistoryPanel:370`, `AchievementsPanel:88`, `StatsPanel:374`, `AchievementRepository:601`, `UserStatsRepository:326`) — archaeology rather than a contract.

---

## 4. Persistence round-trip — what actually survives

### 4.1 Sound

- Every editor save funnels through `_saveState`, which stamps `version` and writes the whole object (`JournalService.saveJournalState:392`).
- `migrateJournalState` fills every missing field from `createEmptyDay`, so a partial or old object never produces `undefined` field access.
- Malformed JSON is caught and degrades to an empty journal (`readJournalState:371`).
- The archive embeds the live journal (`days` + the raw `journal` object), the quick notes, the hazard/advisory snapshot, the lunar phase and the pitch marker into one `logEntry` before teardown (`ActiveTripView.mjs:12205-12270`), so a finished trip keeps its journal even though the live key is then wiped (`atClearActiveTripState`).
- `atClearActiveTripState` removes exactly `AT_ACTIVE_TRIP_KEYS` and deliberately leaves the two archive keys alone — so finishing a trip cannot delete trip history.
- The archive cache is capped at 100 entries.

### 4.2 Not sound — J1: a legacy quick-notes array is destroyed (verified)

`td_active_trip_journal` has held two incompatible shapes:

- **legacy:** a bare array of `{ text, createdAt }` AT quick notes
- **current:** the structured `{ version, tripName, days }` object

`ActiveTripView.atReadJournalNotes` (`:4596`) handles the split correctly — if the shared key holds an array it copies it to `td_active_trip_journal_notes` and removes the shared key. **But it only wins the race if it runs first.** `JournalService.migrateJournalState` sees an array as `typeof raw === 'object'`, skips its empty-state guard, finds `raw.days === undefined`, and builds an empty `D0`. The notes are gone. The next `saveJournalState` writes the structured object over the key, after which the AT's `Array.isArray(parsedShared)` branch can never fire again.

Verified against the real module:

```
legacy value in storage before : [{"text":"Legacy note","createdAt":"2026-08-01T09:00:00.000Z"}]
legacy notes preserved?        : false
storage after a save           : {"version":1,"tripName":"","tripDesc":"","tripPhotoUrl":"","activeDay":"D0","days":{"D0":{...
array-shape readers can still migrate? false
```

The loss is order-dependent — whichever surface mounts first decides the outcome — and it is masked, because an array flattened to an empty `D0` counts as *pristine* (`_isJournalPristine:186`), so `hydrateJournalFromTrip` then refills it from the draft and the journal looks like a normal new one.

Both code comments (`ActiveTripView.mjs:38-43`, `JournalService` header) claim this failure mode was fixed. It was fixed in one direction only.

### 4.3 Not sound — J2: prefill marks post-trip fields as logged

`hydrateJournalFromTrip` (`JournalService.mjs:249`) seeds a pristine journal from the trip draft. Two of those seeds write **planned** values into **actual** fields:

- `day.waterConsumed` ← the hydration plan's per-day total (`:352`)
- `day.actualCondition` / `actualMinTemp` / `actualMaxTemp` ← the **forecast**, with an explicit comment saying so (`:369-376`)

Both completeness models treat those as evidence the user logged something:

- `countSectionsNeedingAttention:474` — `if (!dayData.actualCondition && !dayData.weatherNotes) pending++`
- `_evaluateSectionsStatus:179` — `dW = !!(dayData.actualCondition || ...)`, `dH = !!(_formatNumber(dayData.waterConsumed) != null || ...)`

So a brand-new journal opens with Weather and Hydration already ticked, and the archived trip records the forecast as the observed weather. Prefill should either write to the `predicted*` fields only, or mark the day as pre-filled so completeness can distinguish "I typed this" from "the app guessed".

### 4.4 Lost-update risk (mitigated, not eliminated)

Two surfaces can hold the same journal open at once — the dashboard widget renders a summary card while the Full panel holds the editor, and the Edit modal adds a third. Each keeps an in-memory `state` loaded at mount and `_saveState(state)` writes the **whole object**, so last-writer-wins is possible. The mitigation is the `journal:saved` event: `JournalWidget._saveState` dispatches it on every save (`:261`, plus a manual second dispatch at `:692`) and the AT subscribes (`ActiveTripView.mjs:10079`) to re-hydrate the hero chip and wrap hub. `JournalFullWidget._saveState` does **not** dispatch — only its two explicit save sites do — so a full-panel save that goes through a path other than those two would not notify anyone. Reading before writing, or a per-field merge, would close it properly.

---

## 5. The questions the journal asks

### 5.1 Inventory and order

Ten sections, identical set in the widget and the full panel, rendered in this order:

| # | Section (`data-sec-key`) | DOM id | Gate | Asked fields |
|---|---|---|---|---|
| 1 | `moments` | `sec-1` | — | timeline moments (icon + time + text) |
| 2 | `vibe` | `sec-2` | — | rating 0-5, mood, sleep (hidden on a day trip), energy |
| 3 | `activity` | `sec-3` | — | distance, elevation, moving time, avg pace, terrain |
| 4 | `crew` | `sec-4` | `adventureTeam` | crew morale, crew notes |
| 5 | `links` | `sec-5` | — | external links (provider + URL), photos/GPX |
| 6 | `story` | `sec-6` | — | notes, tags |
| 7 | `weather` | `sec-7` | `weather` | actual condition/min/max, weather notes (vs the predicted rows) |
| 8 | `gear` | `sec-8` | `gearManager` | planned vs actual weight, delta, gear notes |
| 9 | `hydration` | `sec-9` | — | water, electrolytes, springs found, nutrition (kcal/protein/food kg), hydration notes |
| 10 | `pitch` | `sec-10` | `pitch` | ground, wind shelter, quiet, slept well (+ notes) |

**Gating is correct**: the plugin ids are the canonical ones (`adventureTeam` from `fixtures/plugin-surfaces.json5:735`, plus `weather`, `gearManager`, `pitch`), and both surfaces resolve them through `globalIsPluginEnabled` with the same fallback. The widget passes the plugin result through an option named `crew` (`JournalWidget.mjs:936` → `_journalApplyEditorTweaks`), which is a naming smell rather than a defect — the *value* is `adventureTeam`.

### 5.2 Is the order right?

**Yes, for a post-trip log, and the visible numbering is internally consistent.** The TOC order, the body order and the displayed `1…10` all agree, and the sequence tells a sensible story: what happened (moments) → how it felt (vibe) → what you did (activity) → who with (crew) → evidence (links) → reflection (story) → environment (weather) → equipment (gear) → sustainment (hydration) → shelter (pitch).

Two order observations worth acting on, both additive:

- **"Weather: Forecast vs Actual" is the only section that compares a prediction to reality, and it sits at #7** — after crew, links and story. The trip's own numbers (distance/elevation/time, #3) and the weather (#7) are the two things a user opens the journal to record in the field, and they are separated by four sections. Consider promoting Weather next to Activity.
- **"Story Narrative & Tags" (#6) is last of the free-text sections but is the section a user is most likely to want to write while the day is fresh.** Today it sits after Links.

Neither is a bug; both are product calls, so they are listed as recommendations (§8), not fixes.

### 5.3 Naming vs the rest of the app

The journal's vocabulary is its own. Against the established terminology:

| Journal says | Rest of the app says | Verdict |
|---|---|---|
| "Adventure Crew" / "Crew" | "Crew" | fine |
| "Pitch & Camp Comfort" | "Campsite Pitch" (Trip Dialer) | align |
| "Gear: Plan vs Actual Delta" | "Gear Closet" is the canonical *library* name (PR-R4.4) | fine — different concept |
| "Sustainment" (legacy `JOURNAL_SECTIONS_CONFIG`) | "Hydration & Springs" (current) | legacy label only, in `JournalView.html` |
| "Vibe" | — | journal-only, acceptable as a log-writing mood term |

### 5.4 Are the questions *correct*?

Correct where it matters, with three concrete problems:

- **J1** — the legacy notes question's answers can be destroyed (above).
- **J2** — the Weather and Hydration questions are pre-answered by the app, so the user is confirming rather than recording (above).
- **J6/J4** — the questions are English-only in practice (§6).
- The **"Adventure Title is required"** rule lives only in the legacy wizard (`JournalView.html:207`) and blocks **phase navigation** rather than save — the modern editor has no title requirement at all, so the same constraint is enforced in one surface and not the others.
- The **day-trip sleep removal** is a genuinely good touch (`_tripIsDayTrip`, `_journalApplyEditorTweaks`), and it correctly falls back to keeping the sleep question when there is no draft.

---

## 6. i18n — four mechanisms, one of which cannot work

| Surface | Mechanism | Locale source | State |
|---|---|---|---|
| `js/i18n-dict.mjs` | canonical flat dict (`TD_ATTR_BRIDGE_DICT`) | `localStorage.td_locale` via `tdGetLocale()` | **correct** |
| `window.i18nDict` | bridge keys merged in by `index-shell.html:1263` | same | correct |
| `JournalWidget.mjs` | private `I18N_DICT` (`:44`) + `_getDict()` / `_tt()` | `window.currentLang` | **broken — see J4** |
| `JournalFullWidget.mjs` | `_jfTT(en, es)` → `window.globalT(en)` | `globalT` | **partly broken — see J5** |

### J4 — `window.currentLang` is written nowhere

`JournalWidget._getDict` (`:147`) and `_tt` (`:437`) both read `window.currentLang`. A repo-wide search finds those two reads and **no writer**: the only other hits are the "current language" concept in unrelated auth pages. The app's locale lives in `localStorage.td_locale` and is resolved by `tdGetLocale()` / `window.globalT`.

Consequence: `_getDict()` always returns `I18N_DICT.en`, so the entire journal edit screen — all ten section titles, the TOC, the 1-tap chips, the gear-delta copy, the pitch labels — renders **English for every user in every locale**. `I18N_DICT.es` (~90 strings) is dead code. No test covers it: `JournalWidget.tests.js` never mentions a locale.

### J5 — `_jfTT(en, es)` never uses `es`

```js
function _jfTT(en, es) {
  if (globalT) return window.globalT(en) || en;   // globalT returns the key when unknown → 'You'
  if (window.i18nDict['jf.crew.you']) { ... }     // 0 'jf.*' keys exist in any dictionary
  return en;
}
```

The `es` parameter is unreachable on every path. Its one call site is `_jfTT('You', 'Tú')` (`:497`), so a Spanish user sees "You" in the crew chips. A helper whose signature promises a translation it cannot deliver is worse than no helper.

### J6 — a third private dictionary

`JournalWidget.mjs`'s `I18N_DICT` (~90 keys) exists in no canonical dictionary; `widgetTitle`, `sec1Title`, `sec3Title`, `pitchGroundLbl` all return 0 hits in `js/i18n-dict.mjs` and `DashboardView.html`. So the journal's labels are invisible to the i18n audit tooling, unreusable by the full panel, and duplicated by hand between the two locales.

---

## 7. Export

| Path | Covers | Content | Verdict |
|---|---|---|---|
| `JournalWidget._exportJournalText:860` | **active day only** | mood, rating, distance, elevation, moving time, sleep, energy, actual weight, notes, moments, tags, **hazards** | incomplete |
| `JournalFullWidget._exportJournalTextFull:2412` | **active day only** | same minus **hazards** | incomplete + drops data |
| `_jfJournalPdfPayload:2135` → `PrintExport.openJournalPdf` | **all days** | per-day rows for every populated field | the real export |
| `_jfExportTripPackPdf:2356` → `PrintExport.openTripPackPdf` | all days + gear + pitch pages | plugin-gated per page | the real pack export |
| `generateSocialShareHtml` (RPC, live) | trip summary | share card fragment | works |
| `exportJournalOnlyPdf` / `exportMissionPdf` (RPC) | — | `{url:null, skipped:true}` (`server/rpc/journal.js:72`) | **dead surface** (J10) |

### J8-fixed — ONE export, ONE subject (2026-09-21)

**The bug.** `globalDownloadTripSummary` (`src/utils/GlobalPdf.html`) composed two halves that could describe two different trips. The first page came from `atBuildExportReport()` — always the LIVE draft — while the journal/gear/pitch pages were handed `atReadLatestArchivedTrip()`, the **newest ARCHIVED** entry, unconditionally. So exporting the active trip printed the active trip's report over the last *finished* trip's journey. User report: *"active trip -> export PDF it is showing data and a trip from older trips! instead of the active trip."*

**The rule now.** The subject of the document is the trip the caller is exporting, resolved in this order:

1. the **report** (`atBuildExportReport`) when it carries trip identity (an origin / tripName / title) — that is the Active Trip's own trip;
2. `atResolveTripSummaryDraft()` — the live draft while a trip is in flight, the newest archived entry once the draft key has been cleared at finish;
3. `atReadLatestArchivedTrip()` — only for a caller with no trip of its own (the history gallery), so that path is unchanged.

**The same subject rule was leaking in four more places**, all of which asked the archive FIRST while a live trip was on screen — `atOpenWrapSummaryDetails` (the wrap-up "View Summary" / PDF Report drawer), the summary step's journal slot, the GPX export's file name and the Social Card's file name. All four now go through `atResolveTripSummaryDraft()`. Pinned in `src/views/ActiveTripView.tests.js` (details + GPX + card) and `src/views/ActiveTripExport.tests.js` (the PDF seam); reproduced end to end by `.freebuff/at-export-subject.cjs`, which drives the real built app with a live draft *and* an unrelated archived trip and reads what each export seam was handed (14/14 with the fix, 7/14 with it reverted).

**Also fixed on the way:** `opened` was an **implicit global** in `globalDownloadTripSummary` (only created by the assignment inside the `_jfExportTripPackPdf` branch), so with that bridge absent the next `if (!opened && …)` threw `ReferenceError: opened is not defined` and Export PDF died silently instead of falling through to the plain report. It is now declared (`let opened = false;`).

### J9 — the two text exports disagree

Both write only the **active day** and title the file with the raw day key (`':: ' + activeDayKey` → ":: D0"), so a five-day trip exported as text silently contains one day and a zero-based key the user has never seen. They also disagree on content: the widget's includes a Hazards block, the full panel's does not. Since the full panel is the surface that also owns the PDF export, the two text paths should collapse into one shared serializer — the PDF payload already proves the data is available for all days.

**Fixed** (2026-10-10) in `JournalFullWidget`, the surface that owns both text downloads (the editor and the Edit Journal modal): one all-days serializer renders every day the journal holds, humanized day headings plus the `Sat 19` date pill, hazards included, and every day's notes/moments/tags. It reads the same day source, name and start resolver as the PDF payload (`_jfJournalDaySource`), so text and PDF cannot disagree about which days exist. The download is named from the trip's own name and its day date range (`journal-sierra-high-route-2026-07-14-to-2026-07-16.txt`) through the new `JournalService.dayDateISO`; an unnamed trip gets `journal.txt` and an empty journal says so instead of downloading an empty shell.

`JournalWidget._exportJournalText` (the inline per-day Edit Log card) still writes its own single-day body; it is a different, deliberately narrow affordance, and it keeps the Hazards block the full panel's old copy lacked.

### J10 — the PDF RPCs are stubs presented as a feature

`exportJournalOnlyPdf` and `exportMissionPdf` are in the RPC allowlist and schemas (`server/rpc-schemas.js:276`) with precise tuple validation, and the domain handler returns a Phase-32 no-op envelope. **No caller remains** — `PrintExport` replaced them — so the allowlist entry, the schema and the handler branch are three places that describe a capability the product does not have.

---

## 8. Active Trip / Trip Designer consistency

### Consistent

- Key ownership: the journal owns `td_active_trip_journal`; AT owns `td_active_trip_journal_notes`; the split is deliberate and documented.
- The AT's hero chip reads the journal through the canonical service: ONE read (`_atJournalRead` → `JournalService.readJournalState`) supplies both the entry count and the completion % (`journalCompletion`), so its two halves can never describe different records (2026-10-10).
- The archived title agrees with the hero: `atComposeArchiveEntry` prefers the live draft's own `tripName` and treats the journal's `tripName` as a fallback, so a trip the user named is never renamed by the journal snapshot (2026-10-10).
- Trip identity comes from the canonical draft key `td_shell_designer_draft` (`_readTripDraftForJournal:214`), the same key the designer and AT write.
- The archive is composed before teardown and embeds `days`, `quickNotes`, hazards/advisories, lunar phase and the pitch snapshot, so Trip History / Trip Details / the PDF always have the journal.
- `atBuildExportReport` hands the plain-report fallback the FULL structured journal through the journal widget's own payload bridge (`_jfJournalPdfPayload`), with the quick notes alongside, so the fallback carries the same days (moments, notes, ratings) the composed pack does.
- Freshness: `JournalService` fetches the forecast **once** per hydration and indexes per day (`_journalDailyForecast`), so mapping N days never fires N provider calls.

### Not consistent

**J3 — three section-completeness models.**

| Surface | Function | Denominator | Includes |
|---|---|---|---|
| Dashboard widget TOC | inline `done` per section at each render site (`:1021-1029`, `:1529`) | 10 (gated sections removed from the DOM) | per-site ad-hoc predicates — the widget renders its own per-section state from the same `JOURNAL_SECTIONS` model |
| Full panel | `_evaluateSectionsStatus:170` | **7–10** (plugin-filtered) | delegates to `JournalService.sectionStatusForDay` |
| Active Trip hero chip | **fixed** — `atJournalCompletionPct` | plugin-filtered | delegates to `JournalService.journalCompletion` |

The two visible consequences are **fixed** (2026-10-10): the AT hero chip now calls the canonical `JournalService.journalCompletion` with the same plugin predicate the panel uses, so the chip and the panel badge agree; and because the denominator is the plugin-filtered section list rather than a literal 10, a trip with the pitch plugin off can reach 100% in the chip exactly as the panel does.

The count half of the chip was a second, separate source — the quick-notes list under `td_active_trip_journal_notes` — so the chip could read "3 moments · 5%": three entries the completion model had never seen (audit class C1). Both halves now come from ONE read of the structured journal (`_atJournalRead`), and the % is withheld when the count had to fall back to the day-less quick notes, so the chip never claims a completion number for a record those notes are not part of.

The AT's own comment called `countSectionsNeedingAttention` a "mirror" of the panel's count. It was not — that was a different rule set with a fixed denominator, which is what the fix above removed.

**J7 — a finished trip is never persisted to the server.**

Four browser call sites read `TripLogsRepository.getAll()` off the global object:

- `src/panels/HistoryPanel.mjs:358`
- `src/panels/AchievementsPanel.mjs:86`
- `src/panels/StatsPanel.mjs:372`
- `src/repositories/AchievementRepository.mjs:596`

That symbol is never registered in any browser bundle — `server/server.js:902` maps it into the legacy VM context, which PR-A8 retired — and `getAll()` is `async`, so even if it were present the call returns a Promise, `Array.isArray(promise)` is false, and every branch falls through to the localStorage keys.

Net effect: the `trip_logs` collection is now written by the archive and read at boot. `saveTripLog` (`server/rpc/user.js`) upserts a finished trip keyed by its `archiveId`, and `atArchiveCompletedTrip` calls it right after the localStorage mirrors, so the account holds the record before sign-out wipes the device copies. `getTripLogs` refills both mirrors at boot (`Onboarding_Handler`) and after login (`PluginsManager`). The earlier state — a repository, a collection and a `tripsCount` that nothing wrote, leaving trip history in localStorage only, so signing out (or a new device) lost it — is what the user reported as "I logged out and in and the trip is gone".

The four dead reads also make the fallback lists look load-bearing when they are not.

**J11 — three history keys nothing writes.**

`td_trips`, `td_trip_logs`, `td_past_trips` are read as fallbacks by five consumers and listed for reset in `js/trip-dialed-storage.mjs:113-115`, but the only `setItem` calls for them anywhere are in tests. `mission_history_logs` and `trip_dialed_pastLogs_cache` are the only two keys that ever hold a trip.

---

## 9. Legacy surfaces still in the build

**J8** — `src/views/JournalView.html` (2799 lines, included at `index-shell.html:587`) is a **second complete journal** on a different key (`journal_draft`) with a different data model (a flat draft with `missionTimestamp`, `photoUrl`, `terrainRating`, `dogBehaviorRating`, …), its own 12-section config (`JOURNAL_SECTIONS_CONFIG`), its own wizard phases, its own progress bar and its own required-field rule. It cannot read `td_active_trip_journal` and nothing migrates between them, so a user who journals through the legacy "mission accomplished" path and one who journals through the modern panel produce two unrelated records of the same trip.

`src/utils/GlobalJournal.html` adds a third store (`mission_history_logs` via `journalRepo`) that the modern archive writes into but the modern UI never reads directly.

Neither is a live regression — both are reachable, and the legacy wizard still enforces a title rule the modern editor dropped. But the remediation direction (AGENTS.md §4.6) is one model, and this is the largest remaining fork in the journal.

---

## 10. Defect summary

| ID | Defect | Class | Status |
|---|---|---|---|
| **J1** | A legacy quick-notes array in `td_active_trip_journal` is flattened to an empty `D0` and then overwritten — user writing destroyed | **Data loss** | **Fixed** |
| **J13** | All five Pitch & Camp fields (`pitchGround/Wind/Noise/Sleep/Notes`) are missing from `migrateJournalState`'s copy list, so every read reset them to `''` and the next save persisted the blanks | **Data loss** | **Fixed** |
| **J2** | Forecast + hydration-plan values are written into *actual* fields and count as "logged" | Truthfulness | **Fixed** |
| **J3** | Three section-completeness models; AT divides by a hardcoded 10 | Inconsistency | **Fixed** |
| **J4** | `window.currentLang` is read but never written → journal editor is English-only, `I18N_DICT.es` dead | i18n | **Fixed** |
| **J5** | `_jfTT(en, es)` never returns `es`; the crew-chip dictionary key exists in no dictionary | i18n | **Fixed** |
| **J6** | A third private i18n dictionary, invisible to the canonical dict and tooling | i18n | Open — J4 made it *work*; unifying it into the canonical dict is follow-up |
| **J7** | `trip_logs` had no live writer, so trip history was localStorage-only and vanished at sign-out | **Persistence gap** | Fixed — `saveTripLog` RPC (`server/rpc/user.js`) is the writer; `atArchiveCompletedTrip` persists every finished trip through it, and an offline finish queues `trip.archive` in the outbox (idempotent on `archiveId`) |
| **J8** | `JournalView.html` is a parallel journal on a different key and model; `journalRepo` a third store | Legacy fork | Open — deferred |
| **J9** | Both text exports cover only the active day and disagree on hazards; titles use raw `D0` keys | Export | **Fixed** — one all-days serializer in the full panel, hazards included, trip+range filename; see §13 |
| **J10** | `exportJournalOnlyPdf` / `exportMissionPdf` are allowlisted RPC stubs with no caller | Dead surface | **Fixed** — the three descriptions were removed together, see §13 |
| **J11** | `td_trips` / `td_trip_logs` / `td_past_trips` are read by five consumers and written by nothing | Dead keys | Open — blocked on J8 |
| **J12** | `sec1Toc…sec10Toc` key names contradict render order (`sec3Toc` renders first); a second hardcoded `keyMap` in `_journalApplyEditorTweaks` | Naming hazard | Partly fixed — the TOC now derives order from the model; the dict key names and the `_journalApplyEditorTweaks` map remain |

### Fixed in this pass — how

- **J13** — the five pitch fields are copied in `migrateJournalState` like every other field. A probe over all 23 writable fields confirmed nothing else is dropped.
- **J1** — `readJournalState` detects a top-level array before migrating and calls a new `_rehomeLegacyQuickNotes`, which appends the entries to `td_active_trip_journal_notes` (de-duplicated by `createdAt`+`text` so a re-run cannot duplicate them) and only then frees its own key. `ActiveTripView.atReadJournalNotes` keeps its own copy of the migration, so the move is now lossless in **either** mount order.
- **J2** — `hydrateJournalFromTrip` records every value it seeds in `day.prefilled`, and a new `_isLoggedField` treats a value equal to its seeded one as *not* logged. `prefilled` is carried through `migrateJournalState` so the distinction survives a reload. The values still prefill the form, so the requested behaviour is unchanged; only the completeness signal is corrected.
- **J3** — `JOURNAL_SECTIONS` + `sectionDone` + `sectionStatusForDay` + `journalCompletion` are now the only completeness model. `JournalFullWidget._evaluateSectionsStatus`, the widget's TOC renderer and `ActiveTripView.atJournalCompletionPct` all call it, and the denominator comes from the plugin predicate rather than a literal 10. `countSectionsNeedingAttention` remains as a thin delegating wrapper for existing callers.
- **J4** — a `_locale()` helper resolves `localStorage.td_locale` (the key `tdGetLocale`/`globalT` read), with `window.currentLang` kept only as a late legacy override. The Spanish dictionary — already written, never reachable — is now live.
- **J5** — `_jfTT` resolves the locale itself and returns the caller's Spanish string; the dead dictionary lookup and the `globalT(en)` round-trip are gone.

### J12 in detail (naming only — no user-visible defect)

The internal keys are off by the rendered position:

```js
sec1Toc: '2. Vibe & Rating',     // renders 2nd
sec2Toc: '3. Activity',          // renders 3rd
sec3Toc: '1. Moments',           // renders 1st
```

The rendered numbers are hardcoded correctly at each site (`sec-num` 1…10 in DOM order) and the TOC links line up with the body, so **the user sees a correct, ordered list**. But renumbering a section means editing a key named after a different number, and `_journalApplyEditorTweaks:533` carries a second hardcoded `{1:'moments', 2:'vibe', …}` map that must be updated in lockstep. That is exactly the trap that produced the ordering questions in the first place.

---

## 11. Recommendations, in priority order

1. **J1 — stop the loss.** Make `JournalService.migrateJournalState` recognise the legacy array shape and hand it to the quick-notes key (mirroring `atReadJournalNotes`) instead of flattening it. Then the migration is lossless in *both* orders. Add a regression test that seeds the array and asserts the notes survive a read **and** a save.
2. **J2 — separate planned from observed.** Prefill only the `predicted*` fields, and let the hydration prefill carry a `prefilled` marker the completeness models can ignore. An untouched day should report 0 sections logged.
3. **J3 — one completeness model.** Move a single `sectionStatus(dayData, enabledPlugins)` into `JournalService` (the module that already owns `countSectionsNeedingAttention`) and have the widget, the full panel and the AT chip all call it. The denominator must come from the plugin set, never a literal 10.
4. **J4/J5/J6 — one i18n path.** Delete `I18N_DICT` from the widget and resolve through `window.globalT` / the canonical dict; fix `_getDict` to read `td_locale` (or delegate to `globalT`); make `_jfTT` either honour `es` or be replaced by real dict keys. Add both locales to the journal test suites.
5. **J7 — trip history is a server feature now (resolved).** The archive writes the finished trip through `saveTripLog` (`server/rpc/user.js`, user-scoped from the request context, operator/reserved keys stripped, 64 KB ceiling, upsert keyed by the entry's `archiveId`), and `atArchiveCompletedTrip` calls it after the local mirrors so the account has the record before sign-out wipes the device copies. An offline finish queues the same entry as `trip.archive` (`js/offline-outbox.mjs`) — replay upserts the one row instead of archiving the trip twice. The read half was already in place: `getTripLogs` refills both history mirrors at boot (`Onboarding_Handler`) and after login (`PluginsManager`). The four legacy `TripLogsRepository` sync reads remain inert (the localStorage fallback still wins); they are dead-source cleanup, not a persistence gap.
6. **J9/J10 — one export path.** Collapse the two text serializers into one all-days serializer that includes hazards, and either implement or remove the PDF RPC stubs.
7. **J8 — retire the legacy journal.** Migrate `journal_draft` into the structured model (or explicitly document it as unreachable) and drop `GlobalJournal.html` once `journalRepo`'s last reader is ported.
8. **J11 — trim the fallback lists** to the two keys that are actually written, once J8 lands.
9. **J12 — rename the section keys** to match render order while touching the file, and replace the two hardcoded maps with one ordered section table.

### Product questions worth deciding (not defects)

- Should **Weather** move next to **Activity** so the field-logging numbers sit together?
- Should **Story & Tags** move ahead of Links, so the free-text recall prompt comes first?
- Should the modern editor enforce a **title** like the legacy wizard does, or should the legacy requirement be dropped?

---

## 12. Verified sound (so the next reader knows what was checked)

- Section set, render order and visible numbering agree between the TOC and the body.
- Plugin gates use the canonical ids and the same `globalIsPluginEnabled` resolution in both widgets.
- i18n **parity** in the canonical dict is intact — the problem in J4/J5/J6 is which dictionary gets consulted, not missing translations.
- The archive composes before teardown, writes both history keys, copies the journal + quick notes + hazards + advisories + lunar + pitch, and caps the cache.
- `atClearActiveTripState` leaves the archive keys intact; a finished trip cannot be deleted by a teardown.
- The forecast is fetched once per hydration, not per day.
- Cover-photo URLs are protocol-checked (`http`/`https`/`data:image/`) before being stored.
- Only `http(s)` links render in the Trip Details journal tab (AGENTS.md §3.6).
- `migrateJournalState` fills every field, so no old or partial object can produce an `undefined` field access.

---

## 13. J10 closed (2026-09-13) — the PDF RPC stubs are gone

`exportJournalOnlyPdf` / `exportMissionPdf` were allowlisted, schema-validated
and answered by a handler branch that returned
`{ url: null, filename, skipped: true, note: 'Phase 32 no-op stub' }`, with no
caller anywhere (the PDF is built client-side by `js/print-export.mjs` through
`PrintExport`). Three descriptions of a capability the product does not have —
the allowlist entry, the Zod schema and the handler branch — were removed
together rather than left as a surface a client could still invoke.

**Removed:** `JOURNAL_METHODS` entries, the two `execute()` branches and their
doc comment in `server/rpc/journal.js`; both `z.tuple([looseObj])` schemas and
their export entries in `server/rpc-schemas.js`.

**Pinned, not just deleted:** `server/rpc/journal.tests.js` now asserts
`canHandle()` is false and `execute()` **rejects** with `Unsupported journal RPC
method` for both names, and `server/rpc-schemas.tests.js` asserts the schema
entries are `undefined`. A "restore the stub" edit therefore fails loudly
instead of quietly reintroducing a dead capability.

**Left in place, deliberately:** the two Phase-32 seed lines in
`server/server.js` (`context.exportJournalOnlyPdf` / `exportMissionPdf`) belong
to the retired legacy VM-context block, which no dispatch path reaches after
PR-A8, and that block's prose counts its own stubs. Removing two lines from it
would rewrite a legacy comment block for no behavioural gain; they are recorded
here as the only remaining mentions.

### J9 fixed (2026-10-10)

`JournalFullWidget._exportJournalTextFull` is now the one all-days serializer
behind both of that surface's text downloads. It renders every journal day (not
the one the user happens to be viewing), humanizes the day headings through the
existing `_jfJournalDayTitle` + `_jfDayDateMeta` seams, keeps the Hazards block,
and groups the days under one trip header. The download filename comes from the
trip's own name and its day date range, and `JournalService.dayDateISO` was
added beside `dayDateLabel` so the range is the one date implementation the day
nav already uses.

`JournalWidget._exportJournalText` (the inline Edit Log card in the summary
view) still writes a single-day body. That surface is a day-scoped card, so
collapsing it into the same export would delete an affordance rather than
unify one; the shared all-days behaviour lives where both text downloads live.

---

## 14. J11 (2026-09-18) — an archived trip could write into the live journal

Found by the cross-surface session-isolation audit
(`docs/widget-session-isolation-audit-2026-09.md`), which asked the map audit's
question of the non-map previews: *can one surface's closed session leak into
another's preview?*

`state` is always `_readState()` — the **live** `td_active_trip_journal` — so
every historical (Trip Details) path that touched `state` was touching the
current trip's journal. Two of them did:

1. **Day pills.** `_mountJournalFullSummary`'s day-pill handler ran
   `state.activeDay = target; _saveState(state)` **unconditionally**, including
   for an archived trip. Tapping through a finished trip's days therefore
   rewrote `activeDay` on the live journal, which then opened on a day the user
   chose while looking at a closed one. Guarded with `if (!isHistorical)`, and
   the same guard was added to the compact summary's day chips.
2. **The compact summary ignored `props.trip`.** `_mountJournalSummaryWidget`
   rendered the live journal's `tripName`, notes, moments, rating and day keys
   for whatever trip the caller passed, while `_mountJournalFullSummary` already
   merged `trip.days[activeDay]` over the live day and preferred the trip's own
   day keys. Two renderers, one input, different answers — and the compact one
   still offered an ✏️ Edit whose handler writes to the live journal. It now
   applies the companion's rule (trip days win, trip name, no Edit for an
   archived trip).

**Also hardened:** `unmountJournalFull(anySlot)` closed the Edit Journal modal
even when another surface had opened it — and that close re-mounts its SOURCE
slot, so an unrelated unmount tore down an editing session and re-rendered a
slot being cleared. The modal is now owner-scoped (`_jeModalOwner`), the same
contract the gear pack adopted for its own page-level modal.

**Not a problem, verified:** `readJournalState()` re-reads and migrates on every
call and only hydrates the trip draft into a **pristine** journal (never
persisting it), and the live key is cleared by the trip teardown
(`DashboardView`'s reset list, AT finish) — so a *new* trip cannot inherit the
previous journal through storage. The leaks above were the in-memory and
same-session variants.

**Pins:** `JournalFullWidget.tests.js` — *archived trip: day switching never
writes the live journal* (with a live positive control) and *Edit Journal modal:
only its opening surface may close it*; `JournalWidget.tests.js` — *summary
card: an archived trip never inherits the live journal* (title, notes, day chips,
no Edit, and the live journal untouched). Reverting either guard fails the
group.

---

## 15. J14 / J15 (2026-09-18) — prefill the log from the trip, and the two defects that hid under it

This pass answered six user requests against the journal's *reporting* half:
seed the log from the loaded trip, make the section pills agree with the cards,
put the day's date on the day nav and in the PDF, gate the PDF's plugin sections,
export each day's conditions, and add a write-in page per day.

### 15.1 J14 — provenance was permanent

`hydrateJournalFromTrip` seeds a day from the trip draft and marks each seeded
field in `day.prefilled` so an untouched day does not open already ticked (J2).
Nothing ever *dropped* that marker. `sectionDone('hydration')` therefore said
"not logged" for a day the user had filled in themselves, because the value
matched the seeded one — while the journal's own cards ran a presence test and
said **Done**. That disagreement is the user's report: a Hydration section that
reads DONE next to a pill that is not ticked.

`JournalService.claimPrefilledValues(day, fields?)` is the other half of the
rule: it deletes the marker for the field(s) a write just supplied (omit
`fields` to take the whole day, which a full-form submit does). It is called
**only** from writes the user caused — star/mood taps, slider drags, pill taps,
note typing, the summary form, the full editor submit, explicit Autofill. A
render or mount path must never call it, or J2 comes back.

### 15.2 J15 — a section's number is canonical, its list index is not

The companion's quick-jump pills numbered their entries by their position in the
**plugin-filtered** list while every DOM anchor is a canonical id (`#sec-1` …
`#sec-10`, the editor's articles). With two plugins off the survivors were
renumbered, so a pill reading **"7. Hydration"** carried
`data-jump-sec="sec-7"` — the *Weather* article — and its chroma was shifted a
step as well. `sectionStatusForDay` now returns each section's canonical `num`
(1-based, `JOURNAL_SECTIONS` order) and the widget renders the pill number, the
anchor and the chroma from that. The compact widget's TOC was already correct
(its loop indexes the canonical list, so `continue` preserves the number).

### 15.3 The trip's own figures seed the log

Distance, ascent, moving time, water, electrolytes and the day's forecast
temperatures now seed from the draft (per-day share of a multi-day route), each
one marked prefilled, so the section reads "not logged yet" until the user
either confirms or replaces it. The user's job is to correct the plan, not to
retype it.

### 15.4 Day labels, PDF gating, conditions and the write-in page

- `JournalService.readTripStartRaw(trip)` + `dayDateLabel(dayKey, startRaw)`
  are the ONE place that turns a day key into a calendar date. The compact
  widget's day nav renders it as a second line (`Day 2 / Sat 19`, one 44px
  target, the date in the button's aria-label) and the PDF payload passes the
  same string as the day pill's meta.
- The journal PDF omits Pitch and Gear rows when their plugins are off — those
  two sections compose data the *other* surfaces own, and with the plugin off
  the section is noise. Weather and Crew stay: those are the user's own field
  notes, and a journal export that silently drops what someone wrote is worse
  than an extra row.
- Each day now carries forecast **and** actual conditions in one block
  (forecast condition/low/high, then conditions/night low/day high).
- `js/print-export.mjs` renders a **write-in page per day** (ruled lines, the
  same day head and date pill) after the day block, so the printed log has room
  for what was never typed.

### 15.5 Pins

`JournalService.tests.js` — the claim rule (a seeded value stays unlogged until
claimed, one field at a time, then the whole day on a full submit; migration
preserves provenance) and *J3: section numbers stay canonical when plugins are
off*. `JournalFullWidget.tests.js` — *section pills: canonical anchors +
hydration ticks once the user supplies it*, which loads the REAL service,
mounts the live companion with two gated sections off and asserts `9. Hydration`
/ `#sec-9` / `#sec-7` is Weather, that the seeded plan does not tick the section,
and that it does once the value is claimed. Reverting the numbering fails six
assertions. `JournalWidget.tests.js` and `js/print-export.tests.js` pin the
day-nav subtext and the write-in page.
