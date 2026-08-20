# Active Trip — Three-Phase Stepper Flow

**Status:** Proposed UX contract  
**Source:** `proposal/active_trip_3phase_mockup.html`  
**Scope:** Active Trip journey, hazard handling, Gear checklist, Trip Journal, dead-weight audit, and wrap-up behavior

> This document describes the three-phase flow represented by the current Active Trip mockup. It is intentionally different from older Active Trip documents that describe a five-step or plugin-dynamic roadmap. In this model, **Gear and Journal are tools, not steps**.

---

## 1. Product model

The stepper represents only the mandatory journey:

```text
1. Brief  ───────  2. On Trail  ───────  3. Wrap
```

The user can open **Gear** or **Journal** from any phase through:

- the top toolbar toggles;
- the Gear and Journal chips in the trip hero;
- the contextual secondary CTA for the current phase.

Opening either tool does not advance, complete, or add a step to the journey.

### Design principles

1. **The stepper is a roadmap, not a set of tabs.** Numbered nodes are connected by a progress track. Completed phases display a checkmark; the active phase is highlighted; future phases are locked.
2. **The journey is forward-only.** Once the trip is live, the user cannot return to Brief and deploy again. After the trail phase ends, the user moves to Wrap.
3. **Forecast confirmation is explicit.** Viewing conditions or opening the hazard review does not confirm the forecast. The user must tap **Confirm Forecast**.
4. **Red hazards are a safety gate.** Serious hazards must be reviewed and explicitly acknowledged before the trip can start.
5. **Gear is a soft nudge, not a start gate.** Missing must-have gear is surfaced clearly, but it does not prevent starting.
6. **Journal completion is a soft nudge, not a wrap gate.** If no trail notes exist, the user is invited to write one, but may skip it.
7. **The same gear and journal state is visible everywhere.** Hero chips, overlays, the live trip, and the wrap summary are synchronized.

---

## 2. Phase overview

| Phase | Purpose | Entry condition | Primary action | Exit condition |
|---|---|---|---|---|
| **Brief** | Review route conditions, hazards, and forecast | New trip / pre-deploy | Confirm Forecast, then Start Trip | Forecast confirmed and trip started |
| **On Trail** | Record a live trip and monitor progress | Trip deployed | Finish Trip → Wrap | User finishes trip, with optional journal nudge |
| **Wrap** | Review results, dead weight, and journal; export the log | Trip ended | Export Trip Log | Export completes; wrap remains viewable |

### Stepper visual states

- **Active:** Cyan node/ring, active label, current phase content visible.
- **Done:** Filled green/cyan node with `✓`; progress track to the next phase is lit.
- **Locked:** Muted node and state text; clicking it produces an explanatory toast.
- **Danger:** Brief node receives a red treatment while serious hazards remain unacknowledged.

The hero status capsule also reflects the journey:

| Trip state | Status capsule |
|---|---|
| Pre-deploy, forecast not confirmed | Getting ready |
| Forecast confirmed, not deployed | Ready to go |
| Deployed | On the trail; elapsed timer running |
| Trip ended | Trip complete; total duration shown |

---

## 3. Phase 1 — Brief

### Goal

Give the user enough information to make an informed go/no-go decision:

- review forecast conditions for the route and trip window;
- review serious hazards and moderate advisories;
- explicitly confirm the forecast;
- optionally review Gear without leaving the phase.

### Initial state

The Brief node is active. The inspector shows the conditions briefing, including:

- daytime high and overnight low;
- wind direction, expected wind, and gusts;
- precipitation chance;
- route-specific hazards and advisories;
- the current weather/readiness badge.

The CTA is determined in this order:

1. If unacknowledged RED hazards exist: **Review & Acknowledge Hazards**.
2. Otherwise, if the forecast has not been confirmed: **Confirm Forecast**.
3. Otherwise: **Start Trip**.

### Brief transition flow

```text
Open Brief
   │
   ├─ RED hazards present and unacknowledged
   │      └─ Review hazards → acknowledge risks
   │
   ├─ Forecast not confirmed
   │      └─ Confirm Forecast
   │
   └─ Forecast confirmed and RED hazards acknowledged/absent
          └─ Start Trip → On Trail
```

Reviewing conditions is not itself a transition. Only the explicit **Confirm Forecast** action changes `forecastConfirmed` to true.

### Hazard shortcut

When MED or RED hazards exist, the Brief footer shows **Review Hazards**. It opens the hazard dialog without changing the phase. The shortcut is hidden on On Trail and Wrap because hazard review is a pre-start concern in this flow.

---

## 4. Hazard behavior

The mockup uses two hazard levels:

- **RED:** Serious hazards that block starting until acknowledged.
- **MED:** Advisories that warn and inform but never block starting.

### RED hazard gate

When one or more RED hazards exist and have not been acknowledged:

- the Brief step is marked with a danger state;
- the inspector displays prominent serious-hazard cards;
- the footer explains that acknowledgment is required;
- the primary CTA opens the hazard review dialog;
- the user cannot reach **Start Trip**;
- the dialog displays an acknowledgment checkbox;
- **Acknowledge & Proceed** remains disabled until the checkbox is selected.

After acknowledgment:

- `briefAcked` becomes true;
- the modal closes;
- the hazard cards remain visible but are dimmed and marked **Reviewed & acknowledged**;
- the next required action is **Confirm Forecast**;
- acknowledgment is not required again during the same run.

Acknowledgment means the user has reviewed and accepted the displayed risks. It does not remove the hazards or change the forecast.

### MED advisory behavior

When only MED advisories exist:

- the advisories are shown in amber cards in the inspector;
- the Brief state displays the advisory count;
- the footer says that MED advisories warn but do not block;
- **Review Hazards** opens an informational dialog;
- no acknowledgment checkbox is shown;
- the dialog can be closed with **Got it**;
- the user can confirm the forecast and start without a separate acknowledgment.

### No hazards

When no RED or MED hazards exist:

- no hazard shortcut is shown;
- the user reviews the normal conditions briefing;
- the next action is **Confirm Forecast**;
- after confirmation, **Start Trip** appears.

### Scenario changes and reset behavior

Changing the demo scenario starts a fresh Brief flow. It resets:

- RED hazard acknowledgment;
- forecast confirmation;
- deployment and trip completion state;
- active step;
- wrap nudge state;
- timer state;
- open overlays and dialogs.

The normal Reset action performs the same state reset without changing the selected scenario.

---

## 5. Gear tool

### Role in the journey

Gear is an always-available preparation and audit tool. It is deliberately **not** a fourth step and it never blocks **Start Trip**.

The user can open Gear during Brief, On Trail, or Wrap. The full-screen panel can be closed with `Esc` or the close button, and its footer can switch directly to Journal.

### Checklist behavior

Each gear item contains:

- item name;
- weight in grams;
- `MUST` or `REC` classification;
- packed/unchecked state.

Selecting an item toggles its packed state. The panel updates immediately:

- packed item count;
- base pack weight;
- progress bar;
- must-have readiness message;
- hero Gear chip.

### Must-have items

If one or more `MUST` items are unchecked:

- the Gear panel shows an amber warning;
- the Gear hero chip is amber and shows the packed count;
- starting still proceeds immediately;
- a non-blocking toast reminds the user to review Gear.

If every `MUST` item is packed:

- the Gear panel shows a ready message;
- the Gear hero chip turns green;
- the chip shows packed count, base pack weight, and a completion check.

`REC` items remain optional and do not affect the start decision.

### Gear chip states

| Condition | Hero chip behavior |
|---|---|
| Must-have items missing | Amber: `Gear · N/N packed` |
| All must-have items packed | Green: packed count + base weight + `✓` |
| Gear panel open | Cyan open-state highlight takes precedence visually |

### Live dead-weight audit

After the trip is deployed, every packed item can be marked:

- `✓ used` — carried and used;
- `✗ unused` — carried but not used.

The used/unused control appears only for packed items during the live trip. An item left unchecked cannot be counted as dead weight because it was not carried.

Marking an item unused:

- dims the item row;
- adds its weight to the dead-weight total;
- updates the live dead-weight message in the Gear panel;
- updates the Wrap audit when the trip ends;
- calculates the projected base weight if those items were left home next time.

Only items explicitly marked `used: false` count as unused; packed items otherwise default to used for the demo.

---

## 6. Phase 2 — On Trail

### Entry

The user reaches On Trail by selecting **Start Trip** after:

1. RED hazards have been acknowledged or are absent; and
2. the forecast has been explicitly confirmed.

Gear readiness is not an entry requirement.

Starting the trip:

- marks Brief done;
- marks On Trail active;
- sets `deployed` to true;
- starts the elapsed timer;
- permanently prevents returning to Brief;
- shows the live trip status capsule;
- displays a non-blocking gear reminder if must-have items remain unchecked.

### On-trail workspace

The inspector changes to live trip information, such as:

- elapsed time;
- elevation gained;
- distance completed and remaining;
- current pace;
- next camp or route milestone.

Gear and Journal remain available from the toolbar and hero chips. The contextual secondary CTA becomes **Log a Journal Entry**.

### Finish behavior

The primary CTA is **Finish Trip → Wrap**. Tapping it checks whether the user has recorded any Journal entry whose phase is `trail`.

- If at least one trail entry exists: the trip ends immediately.
- If no trail entry exists: the trip remains On Trail and a soft journal nudge appears.

The journal nudge is intentionally skippable. It is not a gate.

---

## 7. Journal tool

### Role in the journey

Journal is an always-available field log. It is not a numbered step and does not hard-block starting or finishing; finishing without a trail note produces a skippable nudge.

The full-screen Journal panel can be opened during any phase. It provides:

- a text area for a new entry;
- a save action;
- a reverse chronological list of previous entries;
- timestamp and phase metadata for each entry.

When an entry is saved, its phase is the current active step (`brief`, `trail`, or `wrap`). The Journal chip and Wrap statistics update immediately.

### Journal chip states

| Condition | Hero chip behavior |
|---|---|
| Live trip with zero trail entries | Amber: `Journal · No trail notes` |
| Entries exist and no special nudge applies | Green: entry count + `✓` |
| No entries before the trip | Neutral: `Journal · No notes yet` |
| Journal panel open | Cyan open-state highlight takes precedence visually |

Brief-phase entries count toward the total entry count, but they do not satisfy the On Trail finish nudge. The finish nudge specifically looks for at least one `trail` entry.

### Wrap journal nudge

If the user taps Finish Trip without a trail entry:

1. the trip does not yet transition to Wrap;
2. an inline nudge asks whether the user wants to record a quick note;
3. **Log a Quick Note** opens the Journal panel;
4. the user may save a trail entry or close/skip;
5. **Skip & Wrap Anyway** completes the trip without a trail note.

If the user saves a trail note from the nudge flow:

- the Journal panel closes;
- the nudge changes to **Trail note captured!**;
- a short escaped preview of the note is shown;
- **Now Wrap** becomes the primary action;
- **Add Another** reopens Journal.

---

## 8. Phase 3 — Wrap

### Entry

Wrap begins when the user:

- finishes after having at least one trail note;
- chooses **Skip & Wrap Anyway**; or
- chooses **Now Wrap** after logging a note from the nudge.

On transition:

- `tripEnded` becomes true;
- the elapsed timer stops;
- On Trail becomes done;
- Wrap becomes active;
- the status capsule changes to Trip complete;
- the total trip duration is shown.

### Wrap inspector

The Wrap inspector summarizes:

- gear efficiency;
- unused item count;
- pacing adherence;
- total Journal entries;
- overall readiness/performance score;
- dead-weight audit.

The dead-weight audit displays either:

- the total carried-but-unused weight, item names, and projected base weight without them; or
- a positive no-dead-weight message when every packed item was marked used.

Gear and Journal remain viewable in Wrap so the user can verify the audit and review the complete log before exporting.

### Export

The Wrap primary CTA is **Export Trip Log**. Export marks the Wrap action complete and shows a confirmation toast that the log was sent to History. The Wrap phase remains viewable for review.

---

## 9. State machine

The mockup uses these core state values:

| State | Meaning |
|---|---|
| `briefAcked` | RED hazards have been acknowledged for this run, or no RED hazards are present |
| `forecastConfirmed` | User explicitly tapped Confirm Forecast |
| `deployed` | Trip is live and the user is On Trail |
| `tripEnded` | User completed the live phase and entered Wrap |
| `wrapped` | Trip log export action completed |
| `activeStep` | Current visible phase: `brief`, `trail`, or `wrap` |
| `nudgeVisible` | Finish was attempted with no trail note; journal nudge is visible |
| `openPanel` | Currently open tool overlay: `gear` or `journal` |

### Unlock rules

```text
Brief:    available only while deployed is false
On Trail: available while deployed is true and tripEnded is false
Wrap:     available once tripEnded is true
```

Navigation is guarded. A click on a locked future phase shows **Step locked — complete the current phase first**. A click on a completed/back-locked phase that is no longer viewable shows **Step already completed — the trip only moves forward**. Wrap remains viewable after export for review.

The normal progression is therefore:

```text
Brief
  ├─ confirm forecast
  └─ start trip
       ↓
On Trail
  ├─ finish with trail note
  ├─ log note, then wrap
  └─ skip journal nudge
       ↓
Wrap
  └─ export trip log
```

### Tool overlay state is independent

Opening or closing Gear/Journal must not change `activeStep`, `deployed`, `tripEnded`, or `wrapped`. Switching between the two tools is also independent of the stepper.

---

## 10. Interaction and accessibility requirements

The flow should preserve the following interaction contracts from the mockup:

- use native buttons and checkbox controls for stepper, tool, hazard, and checklist actions;
- expose `aria-current="step"` on the active phase;
- expose `aria-expanded` on Gear and Journal toggles;
- expose `aria-pressed` on scenario, checklist, and used/unused controls;
- keep the modal and full-screen tool panels keyboard navigable;
- trap focus within an open modal or overlay;
- restore focus to the control that opened the modal or overlay;
- close modal/overlay surfaces with `Esc`;
- announce toast and asynchronous status changes through a polite live region;
- preserve visible focus rings and reduced-motion behavior;
- escape user-entered Journal text before rendering it back into markup;
- keep the full-screen tool panels readable on narrow screens.

---

## 11. Implementation notes and non-goals

### Source-of-truth boundaries

This document is a behavioral contract for the proposal. If implemented in the application:

- the canonical Active Trip state should be owned by the Active Trip view/store rather than ad hoc globals;
- Gear should use the existing Gear Pack and GearKit contracts rather than a second checklist vocabulary;
- Journal should use the existing active-trip journal persistence boundary and migration rules;
- hazard severity should be derived from the application’s existing warning/conditions service;
- generated files under `public/` must not be edited directly.

### Non-goals of the three-phase stepper

The stepper does not:

- require the user to finish packing before starting;
- automatically claim that the pack is complete;
- turn Gear into a numbered phase;
- turn Journal into a numbered phase;
- require a Journal entry before starting;
- require a Journal entry before wrapping;
- remove or suppress serious hazards after acknowledgment;
- allow the user to restart a live trip by navigating backward.

### Migration note

Older documents in `docs/` describe Weather → Gear → Depart → On Trail → Summary or plugin-dependent variants. Those documents should be treated as prior concepts when this three-phase contract is adopted. The intended replacement is:

```text
Brief → On Trail → Wrap
```

with Gear and Journal retained as cross-phase tools.
