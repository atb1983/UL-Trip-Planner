# Trip Advice Panel — Dynamic Trail Tips + In-Trip Emergency Advice

**Status:** Proposal / implementation draft
**Target shells:** Active Trip rail sidebar (quick access) + full panel/modal (browse + filter + detailed steps)
**Offline posture:** Offline-first. The panel must be useful with no network. Any external data (weather, guides, provider content) is optional enhancement and must degrade to local content.
**Related surfaces:** existing SOS feature in `ActiveTripView.mjs`, trip state/draft, live forecast window, gear state, activity/duration/overnight signals.

---

## 1. Why

Today the app has a couple of widgets with general trail-tip-style advice, but advice is generic and not shaped by the trip in front of the user. In the field, the useful question is usually:

- “What should I watch for on **this** trip, in **these** conditions?”
- “Something is going wrong right now — what do I do first?”

This proposal adds two related things:

1. **Dynamic trail tips** that tailor generalized advice to the trip’s weather and conditions.
2. A **Trip Advice Panel** that helps the user answer concrete in-trip questions (injury, dog sick/vomit, blister, heat, cold, storm, getting lost, hydration crisis, etc.), with offline support and SOS linkage.

---

## 2. Goals

- Make advice **trip-specific**, not generic.
- Keep it **offline-first** — usable on the trail with no signal.
- Give the user **actionable, prioritized steps**, not just reading material.
- Connect to the **existing SOS feature** where escalation is appropriate, without pretending the app replaces emergency services.
- Provide **two entry points**: quick sidebar access during the trip and a full panel for deeper browsing/filtering.
- Keep scope bounded and maintainable: structured content, local rule engine, clear extension points.

---

## 3. Non-goals (for v1)

- Real-time live location sharing / beacon flows (existing separate concern).
- Replacing professional medical, veterinary, or rescue judgment.
- A giant free-text knowledge base or online search dependency.
- Server-side push or live remote assistance as part of this panel.

---

## 4. User scenarios

### 4.1 Pre-trip / planning
- User opens advice and sees what this trip’s conditions tend to demand: heat, cold, wind, rain, UV, overnight, altitude band, long daylight, water carry, etc.
- Advice should reflect the same signals the rest of the app already uses (forecast window, thresholds, hydration/gear state).

### 4.2 On trail — situational awareness
- User wants a short “what to watch for today” digest shaped by current conditions and the trip’s remaining window.
- Tips should be short, scannable, and tied to the trip, e.g. heat + long day → hydration/breaks/shade; cold dusk → headlamp/warm layers/turn-back considerations.

### 4.3 On trail — something is wrong
- User opens the panel and picks a problem: blister, sprain/leg injury, dog vomiting, overheating, hypothermia risk, storm moving in, lost waypoint, running low on water, etc.
- Panel shows:
  1. Immediate first steps
  2. What to assess next
  3. When to stop / turn back / escalate
  4. Clear SOS linkage where appropriate

### 4.4 SOS context
- If the user is already in an SOS-related flow, the advice panel should be able to surface the most relevant escalation guidance and, where appropriate, offer the existing SOS action as the next step.
- It should not duplicate or override SOS semantics; it should complement them.

---

## 5. Scope of the Trip Advice Panel

### 5.1 Dynamic trail tips
- Short, condition-aware tips derived from local trip context.
- Sources of context (examples):
  - forecast window signals: heat, cold, wind, rain, UV, storms
  - trip shape: day vs overnight, duration, activity, intensity, altitude band if available
  - gear/state signals where relevant: headlamp packed, shelter, first-aid presence, water carry, etc.
- Output should be a small prioritized set, not a wall of text.

### 5.2 Emergency / issue advice
- Structured advice records for concrete situations.
- Each record should be usable offline and should be actionable.
- Should include both **self-care / field response** and **escalation guidance**.

### 5.3 Entry points
- **Sidebar button** on the Active Trip rail for fast access.
- **Full panel** (modal/fullscreen sheet) for browsing, filtering, and reading detailed steps.

### 5.4 Filtering / navigation
- At minimum:
  - by category (weather, injury, hydration, gear, animal/companion, navigation, general)
  - by urgency/priority
  - search/select quick links for common problems
- Should make the most relevant advice easy to reach quickly on a small screen.

---

## 6. Content model

### 6.1 Advice record shape (proposal)

```js
{
  id: 'advice-id',
  category: 'injury',          // e.g. injury | hydration | heat | cold | storm | navigation | animal | gear | general
  title: 'Short title',
  applies: {                   // optional trip-context predicates
    heat: { min: 28 },
    overnight: true,
    activity: ['hike', 'run'],
    // ...future: wind, rain, uv, altitude band, duration, etc.
  },
  priority: 1,                // lower = more urgent / first
  summary: 'One-line what-this-means for this trip.',
  steps: [
    'First thing to do.',
    'What to check next.',
    'When to stop or escalate.'
  ],
  escalate: {
    sos: true,                // suggests SOS path is appropriate
    note: 'Use the app SOS flow / emergency contact if ...'
  },
  offline: true,              // content is owned locally and usable offline
  warnings: [],               // optional list of attached warning records
}
```

### 6.2 Why structured
- Lets us filter by trip context.
- Lets us sort by urgency.
- Lets us render compact tips differently from full emergency steps.
- Keeps the panel maintainable and testable.

### 6.3 Content ownership
- v1 content should be **local and owned by the app**, not fetched live from a provider.
- If later enriched by server/provider content, that enrichment is optional and must degrade to the local catalog.

---

## 7. Trip context signals to use

Use what already exists rather than inventing new data shapes:

- **Weather signals:** heat, cold, wind, rain, UV, storm signals, barometric trend if available.
- **Trip signals:** activity, intensity, duration/days, overnight vs day, start time/darkness exposure, altitude band if available.
- **State signals:** water carry, hydration targets, gear confirmation state, headlamp/lighting presence, first-aid presence if exposed.
- **Time signals:** daylight remaining, civil twilight, sunset approach.

Prefer reusing existing threshold/advisory math where possible so advice does not drift from the rest of the app.

---

## 8. Suggested UX

### 8.1 Sidebar quick access
- A rail tab or tool entry labeled something like “Trip Advice”.
- On open, show:
  - Quick “What am I dealing with today?” top section (condition-aware tips).
  - Fast jumps to common issues (injury, blister, heat, cold, storm, water, animal issue, lost).
- Keep it scannable; full detail lives in the full panel.

### 8.2 Full panel
- Header with context summary (“Today: hot, long day, afternoon storms possible”).
- Filter chips / search.
- Two views maybe:
  - **Tips view:** short condition-aware guidance.
  - **Emergency/issue view:** problem selector + detailed steps + escalation.
- Clear visual separation between:
  - general preparedness tips
  - time-sensitive warnings
  - urgent action steps
  - SOS escalation advice

### 8.3 SOS linkage
- Where a situation may justify SOS, the panel should:
  - state the trigger plainly
  - point to the existing SOS action/flow
  - not invent its own emergency-dialing behavior unless that is explicitly part of the SOS feature
- If SOS is unavailable (offline, no contact configured, etc.), say so plainly and give the best available next step.

---

## 9. Offline requirements

- The panel’s core advice catalog and rule logic must be available offline.
- Filtering/sorting must work offline against local data.
- Any optional enrichment must not be required for the panel to function.
- If a needed trip signal is missing (e.g. no forecast loaded), the panel should degrade gracefully: “no live conditions available — showing general advice for this trip shape.”

---

## 10. Suggested implementation sequence

### 10.1 First: small dynamic-tips slice
- Add a local advice/tip catalog + a small rule function that picks tips from trip context.
- Wire a compact “advice” reading into an existing surface or a new compact card.
- Prove the context→advice pipeline end to end.

### 10.2 Second: Trip Advice Panel skeleton
- Add panel module + full panel template.
- Add sidebar tab/tool entry.
- Add fullscreen/modal open path using existing shell patterns.
- Wire offline catalog browse + filter.

### 10.3 Third: emergency/issue advice
- Add structured emergency advice records.
- Add problem selector + step rendering.
- Add escalation/SOS linkage where appropriate.
- Add missing-signal degradation.

### 10.4 Later: enrichment + more scenarios
- Expand catalog.
- Add more trip-context predicates.
- Optionally add provider/server enrichment behind a feature flag, with local fallback.

---

## 11. Risks / guardrails

- **Don’t overstate authority.** Advice is guidance, not diagnosis. Escalation language should be careful and consistent.
- **Don’t depend on network.** Offline is the baseline for the trail.
- **Don’t duplicate SOS semantics.** If SOS behavior changes, advice should reference it, not reimplement it.
- **Don’t let advice drift from the app’s own signals.** Reuse the same weather/threshold/trip logic the rest of the app already trusts.
- **Keep it localized.** Any user-facing string needs EN + ES entries and stable keys.

---

## 12. Open questions

- Which exact trip signals should drive dynamic tips in v1?
- How aggressive should SOS linkage be? Likely context-dependent per advice record.
- Should emergency advice be editable/authorable locally later, or shipped as app content for now?
- What is the desired split between “tips” and “emergency advice” in the UI — one panel with two modes, or two surfaces?

---

## 13. Implementation decisions (this branch)

- **Panel id:** `advice` (rail sidebar tab + inspector panel id). Full panel surface will be a FullWidget-like bridge pattern consistent with other full panels.
- **Sidebar entry:** add to `DEPLOYED_TABS` in `src/shell/chrome/RailMounts.mjs` as a deployed tool tab, with proper plugin gating.
- **Entry point:** sidebar tab opens `globalShowPanel('advice')` which resolves to the new `AdvicePanel` registered in `src/views/index-shell.html`.
- **Full panel:** implement as a FullWidget-style bridge (`AdviceFullWidget` / `AdviceFullPanel`) following the existing `globalOpenWidgetFullPanel` / `WidgetRegistry` pattern.
- **Content location:** local catalog in a new `src/services/TripAdviceCatalog.mjs` (structured offline-first content).
- **Rule engine:** a small local function `pickAdviceForTrip(draft, context)` in the same service that selects/reorders advice from local catalog using trip context.
- **SOS linkage:** use existing `window.atOpenEmergencySetup` seam where escalation is appropriate; do not reimplement SOS.
- **Offline:** catalog and rule engine are local; no network dependency for core behavior.
- **i18n:** stable flat keys in `js/i18n-dict.mjs` with EN + ES; reuse existing `resolveText` / `globalT` seams where applicable.
- **Widgets that already surface trail tips:** point their “open full advice” affordance at the new panel where it makes sense; otherwise leave generic tips in place for now and treat the panel as the canonical place for trip-specific advice.

---

*This spec is updated as the branch progresses. Code should follow the decisions in §13; if a decision needs to change, update both this doc and the code.*
