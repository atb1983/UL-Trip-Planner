# Trip Designer — UX follow-ups: spec, not code

Companion to the 2026-10-12 Trip Designer UX audit (`.kilo/plans/`). That
audit's **defects** were taken one at a time against the tree; the findings left
over were **product decisions**, not bugs. This document is the decision surface
for those, so a change can quote a choice instead of re-deriving one — and it now
records the answers that were taken.

Scope: `js/views/trip-designer/*.mjs`, `src/views/TripDesignerView.html`.
Nothing here touches the server, persistence keys, or the security boundary.

---

## 0. Already shipped (do not re-open)

| Audit finding | Where it landed |
|---|---|
| The elevation summary row never stated a value | fixed (`js/views/trip-designer/inspector.mjs` now asks `tdTripAscentLabel` through its one-argument contract) |
| `formatCrew(raw)` called without the member list | fixed, and its real cause (`window.TripSummaryChips` read as a bare global) with it |
| The disabled deploy CTA gave no reason | the sticky bar states `N of 5 required fields to go — missing: <field>`, and the CTA is `aria-describedby` it |
| `tdFilterPresets` "dead" | **deleted** — and the audit had it half wrong: its activity filter was dead, but its separator branch was live, hiding `#td-suggested-sep` on every plugin sync. One owner now (`tdRenderSuggestedPresets`, both directions) |
| The elevation row carried the start row's `past-start` | removed (it painted the row red until the first refresh) |
| The 🛡️ Recommended chips had no text name | keyed `designer.when.rec.startAria` / `.durationAria` (EN + ES) |
| The Next-step strip wore the expander's `▾` | it points down with `⬇` now, matching its leading cue |
| The activity grid was five tab stops with no arrow keys | one tab stop, `ArrowLeft/Up` `ArrowRight/Down` `Home` `End`, selection follows focus, unconfigured ✏️ Custom parks without opening its drawer |
| Custom's "Build from scratch" promised a wipe it does not perform | copy states the mode (`designer.preset.custom.d`) |
| The WHERE chain offered Calculate/Save/Download unconditionally | **already implemented** — `tdRefreshRouteActions` mirrors `TripMapPreviewCard.actionState` (Calculate needs ≥2 *located* chain points and no applied route; Save needs an id-less route with ≥2 located waypoints; the Download control is measured and *rides* the row rather than conjuring it), and `tdRefreshRouteBarMode` demotes "Load a saved route" to a quiet link once the chain starts. Pinned by `UX follow-up §5` in `src/views/TripDesignerView.tests.js` |

Each has a regression group in `src/views/TripDesignerView.tests.js`.

---

## 1. Answers taken in the follow-up pass (2026-10-12)

| # | Question | Answer taken | Where |
|---|---|---|---|
| §1 | Stacked order below 1180px: deliberate or accident? | **Accident** — the rail stacked wholesale *below* the form, putting the Conditions card (weather grid, sun path, lunar disc, nowcast, best-time pills) between the form and the sticky CTA. Reordered: presets gate (row 1, unchanged — it is the preset-first flow's first screen) → **Trip Summary** (row 2) → form (row 3) → the remaining preview cards. The Summary carries the required-field counter and the per-field state, which is what a phone user needs mid-form, and it is short. `display: contents` on the two rail wrappers is what lets the Summary be ordered *against the form*; nothing is re-parented and the desktop rail keeps its DOM. Option 3 (counter in the sticky bar) was already true — the bar states the count and the missing names at every width. | `TripDesignerView.html` ≤1180px block; browser check in `e2e/trip-designer-mobile-order.spec.mjs` |
| §2 | Is intensity ever user-owned? | **No** — it is derived per activity (`EffortGrade`). The sub-label is now a muted caption whose grade rides a small dot, so it reads as derived information instead of a disabled chip. The duplicate unscoped `.al.low/.mod/.high` block that re-painted the label text is gone. | `TripDesignerView.html` |
| §3 | Details says "Optional" but holds the trip name | **Reword** (moving the name would renumber the roadmap for a wording problem). The sub-label is keyed now — it was the row's only English-only label. | `state.mjs` + both dicts |
| §4 | Notes has no counter | **Counter added**, derived at the point of use: the field's own `maxlength` is the limit and its value is the count, refreshed by `tdRefreshDetailPillLabels` (the Details section's one label pass), so there is no second number to keep in step. | `state.mjs`, `flash.mjs` |
| §7 | Chip labels vs stored values | **Tooltip states the derived value.** SOON/TODAY are read from `tdStartISOForSegment` — the function the chip *writes* with — so a tooltip cannot quote a start the chip would not store. ⚡ Quick admits its 0.1-day value. The 🛡️ chips keep their richer why-tip (no second tooltip over it). | `when.mjs` + both dicts |
| §8 | Pill vs chips: which wording? | **A shared heading** — "or set an exact range" on the pill row. Collapsing the chip groups would remove a control the user may still want. | `state.mjs` + both dicts |
| §11 | The map host had no failure state | **One-line fallback** in the host: when the shared card module never loaded, the slot says "Map unavailable" instead of staying an inert hidden host. | `state.mjs` + CSS + both dicts |
| §12 | Is the demo crew pair deliberate onboarding? | **No — it was fabrication.** `tdReadCrewMembers` returns `[]` now (the pair also seeded a member id into the deployed trip). The Who section renders an empty state beside the **Add tile**, which opens the SAME crew-member editor the CrewPanel uses, and a selection left over from an emptied roster is dropped rather than counting people who no longer exist. | `conditions.mjs`, `renderers.mjs` + both dicts |
| §13 | Opportunity preview had no loading/empty state | **Judged-clear state added** ("No standout window today"), shown ONLY when there was a forecast to judge — an unjudged trip is hidden, because "nothing stands out" is a verdict. | `what.mjs` + CSS + both dicts |

---

## 2. Answered without a code change

- **§5 The Where lifecycle** — see §0. The reveal the audit asked for already
  existed; what was missing was the test that pins it.
- **§6 `manual` derived from `st.origin`** — do not change the derivation: a
  starting point IS what makes the manual chain primary, and a suggested-chip
  pick sets a real origin. A `chainStarted` flag would be a second source for one
  question.
- **§10 Disclosures on a no-pointer device** — `@media (hover: hover)` makes the
  disclosure opt-in rather than lost. Confirmed intended; no code change.
- **§14 Draft persistence** — `tdSaveDraft` stays a deliberate no-op (a user
  request on record). The deployed draft is the one that round-trips.

---

## 3. Still open (not taken)

- **§9 Stops cannot be re-ordered.** Out of scope unless users report it; if
  adopted, move-up / move-down buttons on each stop pill (a drag handle is a
  bigger surface than the ordering problem justifies).
- **Three condition-strip assertions in the designer suite fail on `main`
  (pre-existing, measured at `HEAD`, unchanged by the follow-up pass).** They are
  stale/contested, not caused by the work above — `git show HEAD:` of the files
  fails them identically:
  1. `the strip renders through GearKit.triggerBadges / triggerBadgesHtml` —
     `triggers.mjs` now calls the owner through a lowercase alias
     (`gk.triggerBadgesHtml(pills, 'td-fc')`), so the assertion's literal
     `GK.`/`badges` spellings no longer match. The call is real; the assertion
     needs updating.
  2. `no private threshold copy leaked into the new strip` — this one is
     **catching something real**: `tdRefreshDetailConditions` compares
     `wind >= windKmh`, `rain >= rainPct` and `tempHigh >= TH.hotC` itself,
     with literal fallbacks (`coldC 5` / `windKmh 15` / `hotC 30`) when
     `GearKit.triggerThresholds()` is absent, and passes its locally-built pill
     list into `triggerBadgesHtml`. The audit's one-owner rule wants the badges
     derived by `GearKit.triggerBadges`; changing that changes visible pills, so
     it was left for whoever owns the strip.
  3. `the elevation setter refreshes through the SAME pass as the distance` —
     the call is there (`tdSetAscentValue` → `tdRefreshDetailPillLabels`), but
     the assertion's 200-character window is now too short to reach it. Stale
     window, not a regression.

  None of the three touches the follow-ups above; they are recorded here so the
  next pass does not re-derive them.

---

## 4. Validation used for this pass

| Check | Command |
|---|---|
| Designer unit suite | `node --max-old-space-size=6144 src/views/TripDesignerView.tests.js` |
| Browser ordering + layout | `npm run test:e2e -- e2e/trip-designer-mobile-order.spec.mjs` |
| i18n parity / dict hygiene | `npm run audit:i18n-parity`, `npm run audit:i18n-dict-parse` |
| Static gate | `npm run lint` |
| Served copy | `npm run build` + `npm run check:public-freshness` |

Note: `npm run build` writes `public/` and regenerates tracked artifacts
(`scripts/public-freshness-manifest.json`, `proposal/styles/theme.css`,
`src/styles/Styles.html`).
