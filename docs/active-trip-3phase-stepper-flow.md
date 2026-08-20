# Active Trip — Three-Phase Stepper Flow

**Status:** Production contract
**Source of truth:** `src/views/ActiveTripView.mjs` and `src/views/ActiveTripView.html`
**Visual reference:** `proposal/active_trip_3phase_mockup.html`

This document defines the Active Trip hero journey. The hero stepper contains only the mandatory phases:

```text
Brief  ─────────  On Trail  ─────────  Wrap
```

**Gear** and **Journal** are existing tools, not phases. They remain available through the shell rail, hero/rail panel routing, Gear Pack widgets, and Journal widgets. Opening or using either tool never advances the roadmap.

---

## 1. Product model

The stepper answers one question: **where am I in the trip journey?** It does not represent every task available in the workspace.

| Phase | Purpose | Entry | Primary action | Exit |
|---|---|---|---|---|
| **Brief** | Review conditions, hazards, and forecast before departure | New trip / pre-deploy | Confirm Forecast, then Start Trip | Trip starts |
| **On Trail** | Monitor the live trip and record field notes | Trip started | Finish Trip & View Wrap | Trip is completed |
| **Wrap** | Review the trip, Gear/Journaling outcomes, and history export | Trip completed | Existing summary/export actions | Remains viewable |

The production hero renders a compact roadmap with three milestone buttons and two explicit connector rails (`track-1` and `track-2`). The rails are centered by layout, not by a pseudo-element offset, and fill as the journey advances:

- `0%`: Brief is active;
- `50%`: Brief is complete and On Trail is active; `track-1` is lit;
- `100%`: On Trail is complete and Wrap is active; both rails are lit.

The active phase has `aria-current="step"`. Completed and future phases expose `aria-disabled="true"` and cannot move the trip backward or forward out of order. The current phase remains the only highlighted “you are here” node. Locked controls remain interactive for an explanatory toast rather than using a native disabled state that would remove that feedback path.

---

## 2. Canonical state

The existing persisted confirmation state remains the storage boundary:

```js
{
  weatherConfirmed: boolean,
  packedComplete: boolean,          // Gear status only; never a start gate
  hazardsAcknowledged: boolean,
  hazardFingerprint: string,        // advisory set reviewed by the user
  tripState: 'pre-deploy' | 'active' | 'complete'
}
```

Additional existing state is retained for the existing tools and history integration:

- `td_active_trip_journal` — Journal data and notes;
- `td_gear_checklist` and existing Gear Pack persistence — packed items and weight;
- `mission_deployed_at` — live timer origin;
- existing archive/history keys — completed trip history.

The hero derives its phase from `tripState`:

```text
pre-deploy → Brief
active     → On Trail
complete   → Wrap
```

`weatherConfirmed` and hazard acknowledgment determine whether Brief can start the trip; they do not create additional numbered phases.

---

## 3. Brief flow

### 3.1 Initial Brief

On a new trip:

- Brief is active;
- the existing Briefing/conditions panel remains the review surface;
- the existing hero weather, score, warning, and advisory widgets remain hydrated;
- the primary hero action is determined by the safety gates below;
- Gear can be opened at any time to inspect or update the pack, but packing is optional.

### 3.2 RED hazard gate

A RED hazard is an existing advisory with `severity: 'high'`. If at least one RED hazard exists and has not been acknowledged for the current advisory set:

1. the Brief phase remains active and visibly flagged;
2. the CTA reads **Review Hazards & Confirm Forecast**;
3. the CTA opens the existing shared confirmation surface populated with the current serious-advisory titles;
4. the user explicitly chooses **Acknowledge & Confirm Forecast**;
5. the app stores `hazardsAcknowledged: true`, `hazardFingerprint`, and `weatherConfirmed: true`.

This is one deliberate action, not an implicit inference: the button label names both commitments. It reduces the RED departure path by one step while keeping forecast consent explicit. A changed serious-advisory set invalidates the previous fingerprint and requires another review. Acknowledgment does not remove the warning or start the trip.

### 3.3 MED advisories

MED advisories warn but do not block departure:

- they remain visible through the existing Insights/conditions surfaces;
- the CTA may show an advisory review cue;
- no acknowledgment checkbox or separate blocking step is required;
- the user can confirm the forecast and start afterward.

### 3.4 Explicit forecast confirmation

When no RED hazard requires the combined action, the CTA reads **Confirm Forecast** (with advisory context when relevant). The user must explicitly activate this action. Merely viewing the conditions panel does not set `weatherConfirmed`. In the RED path, the explicitly labeled **Acknowledge & Confirm Forecast** action is the forecast confirmation action; there is no second redundant confirmation click.

After confirmation:

- `weatherConfirmed` is persisted;
- the Brief phase remains the current phase until the user starts;
- **Start Trip** becomes available;
- Gear readiness is still informational only.

### 3.5 Start Trip

**Start Trip** is available only when:

```text
RED hazards are absent or acknowledged
AND forecast is explicitly confirmed
```

Starting:

- sets `tripState: 'active'`;
- stamps the live timer from the actual start action;
- preserves the existing mission-lock/history compatibility state;
- moves the roadmap to On Trail;
- opens the existing Active Trip panel through `globalShowPanel('activetrip')`;
- leaves Gear and Journal available;
- shows a non-blocking reminder that both tools can be used at any time.

The start transition never auto-confirms the forecast, never auto-acknowledges hazards, and never marks Gear as packed. The only combined RED action is the explicit modal action described above.

---

## 4. Gear tool

Gear is an always-available tool backed by the existing Gear Pack widgets and persistence. It is not a roadmap phase.

The user can:

- open the existing Gear Pack panel from the rail or panel routing;
- check and uncheck gear items;
- inspect packed count and base pack weight;
- review existing category, hydration, and weight companion cards;
- update the pack before or during the live trip.

`packedComplete` may continue to be maintained by the existing Gear Pack confirm controls for widget state and historical compatibility. It **must not** be used as a prerequisite for `globalDeployMission()`.

The hero may show Gear readiness and weight, but the state is a nudge:

- missing must-have items do not disable Start Trip;
- no automatic “packed” claim is made merely because the trip starts;
- Gear remains available on On Trail and Wrap.

Any existing live dead-weight tracking remains inside the Gear surfaces and feeds the existing wrap/debrief data. Only packed items can be treated as carried weight; an unchecked item cannot be dead weight.

---

## 5. On Trail flow

On Trail begins only after the explicit Brief gates pass and Start Trip is activated.

The hero changes to:

- Brief: completed;
- On Trail: active, with the live timer and “In progress” state;
- Wrap: locked;
- route progress: 50%.

The existing Active Trip panel and live widgets remain the content surfaces. The user can open Journal, Gear, map, hydration, waypoints, and other existing widgets without changing the phase.

### Finish behavior

The hero action is **Finish Trip & View Wrap**. It uses the existing completion confirmation and archive path:

- the trip is archived through `globalFinishMission()`;
- `tripState` becomes `complete`;
- the timer stops;
- the roadmap advances to Wrap;
- the existing summary/debrief panel becomes available.

Journal is a soft nudge only. If the existing active-trip Journal store has no entry, the app may show a non-blocking reminder that the trip can still be wrapped. It must not prevent completion.

---

## 6. Journal tool

Journal remains an existing cross-phase field-log tool:

- accessible from the shell rail and existing `globalShowPanel('journal')` route;
- available during Brief, On Trail, and Wrap;
- persisted through the existing Active Trip Journal boundary;
- included by the existing archive/debrief flow when the trip completes.

Writing a note does not alter the roadmap phase. The Journal tool may show its own entry count and metadata, but it must not appear as a numbered hero phase.

---

## 7. Wrap flow

Wrap begins after the existing finish/archive path completes:

- `tripState: 'complete'`;
- Brief is done;
- On Trail is done;
- Wrap is active;
- route progress is 100%;
- the existing summary/debrief and export/history actions remain the implementation surfaces.

Wrap should surface the existing:

- trip duration and route results;
- performance/readiness summary;
- Gear weight and dead-weight audit;
- Journal entries and notes;
- history/export actions.

Wrap remains viewable after export. Exporting does not reopen Brief or make the trip restartable.

---

## 8. Navigation rules

The journey is one-way:

```text
Brief → On Trail → Wrap
```

- Future phases are locked until the current phase’s primary action completes.
- Completed phases are back-locked in the hero roadmap so a user cannot restart or mutate an earlier phase from the stepper.
- A blocked phase interaction produces an explanatory toast rather than silently changing content.
- Gear and Journal remain independent navigation tools; using them does not count as backward phase navigation.
- Existing read-only/detail panel routes may still be used by the shell where appropriate, but they do not mutate `tripState` or the hero phase.

The phase resolver is intentionally separate from panel selection. A user may be viewing a Gear or Journal panel while the hero still correctly says Brief, On Trail, or Wrap.

---

## 9. Existing production seams used

The implementation wires the hero to existing application seams instead of duplicating components:

| Concern | Existing seam |
|---|---|
| Trip draft | `atReadTripDraft()` / `td_shell_designer_draft` |
| Confirmation state | `atLoadConfirmState()` / `atSaveConfirmState()` |
| Conditions and advisories | existing weather/advisory hydrators and `atWeatherWarningCounts()` |
| RED acknowledgment | shared `globalShowDeleteConfirmModal()` surface, persisted in confirm state |
| Gear | existing `GearPack`/weight/category/hydration widgets and `globalFinishPacking()` |
| Journal | existing Journal widget/panel and `atReadJournalNotes()`/archive integration |
| Start | `globalDeployMission()` |
| Finish/archive | `atCompleteTrip()` → `globalFinishMission()` |
| Panel routing | `globalShowPanel()` / `atRoutePanelToSideInspector()` |
| Hero refresh | `globalUpdateTripUI()` |

The middle workspace, inspector layout, widget registry, plugin gates, and generated `public/` output are not replaced by the stepper work.

---

## 10. Accessibility and interaction contract

The hero roadmap must:

- use the existing native interactive step controls;
- expose `aria-current="step"` on the current phase;
- expose `aria-disabled="true"` for locked/completed phase controls while retaining the explanatory interaction behavior;
- preserve visible focus rings and keyboard Enter/Space behavior;
- keep the route/progress fill as a visual enhancement, never the only state signal;
- provide text states such as `Review hazards`, `Confirm forecast`, `In progress`, and `Ready to review`;
- respect reduced-motion preferences for roadmap transitions and confirmation effects;
- keep Gear and Journal reachable independently of the roadmap;
- announce important status/toast changes through the existing application live-region/toast infrastructure.

---

## 11. Migration from the former six-node hero

The former hero roadmap displayed Conditions, Gear Pack, Start Trip, On Trail, Journal, and Summary. Production now presents the simpler mandatory journey:

```text
Conditions + forecast confirmation → Brief
Start Trip + live tracking        → On Trail
Finish + existing debrief/export  → Wrap
```

Gear Pack and Journal were not removed. Their existing widgets, persistence, panel routes, and history behavior remain; only their representation as mandatory numbered phases and gates was removed.
