# Journey band + surface head — captures of both surfaces (2026-10-12)

> **Since 2026-10-15 the band is the TRIP DESIGNER's alone.** The Active Trip
> head no longer renders it (user request): that surface states the trip's stage
> once, in the three-phase roadmap below, which reads its names from the band
> component. The Active Trip captures below are the record of the head-row work
> that led there, not the current layout. The live contracts are
> `e2e/active-trip-prep-steps.spec.mjs` (the band is absent there, the roadmap
> keeps the vocabulary) and `e2e/trip-designer-prep-steps.spec.mjs` (the band
> states the designer's readiness).

Real app under the e2e harness, not mockups. Kept as the review trail for the
stage-vocabulary and head-row work. The band itself is
`src/components/PrepSteps.mjs`, and its only host is the designer's canvas head
(`js/views/trip-designer/state.mjs`).

| file | what it shows |
|---|---|
| `proposal/prep-steps-capture/3-active-trip-now.png` | Active Trip head, mid-work: the band already reads `① PLAN ✓ → ② BRIEF → ③ ON TRAIL → ④ WRAP` with **BRIEF** current, and the roadmap below agreeing |
| `proposal/prep-steps-capture/4-designer-row.png` | Trip Designer head — one back badge, one stacked identity block |
| `proposal/prep-steps-capture/5-activetrip-row.png` | Active Trip head — same shape: both ways out, then the surface name with the journey stacked under it |

## What each capture settled

**The two rows disagreed.** The band said `③ Depart` at position 3 while the
Active Trip's own roadmap called that position `On Trail` — two names for one
stage, printed centimetres apart. The band was also a *constant* on this surface
(`ACTIVE_TRIP_STAGE: 'depart'`), so a trip that had not left sat on "Depart" with
Plan and Brief already ticked while the roadmap underneath said "Brief".
`3-active-trip-now.png` is the fixed state: both rows read BRIEF.

**The bands were already unified; the heads were not.** Identical chrome, one
component. The divergence was the head row, and it took two passes to get right.
The first arrangement moved `← Trip Designer` down into the hero footer, on the
reasoning that editing a trip is an action rather than a way out. On the page that
reads backwards — a back badge parked on its own halfway down a footer looks like
a stray control. It is back in the head, immediately left of the identity block.
What survived from that pass is the part that was genuinely about the row: the
title and the band are ONE stacked block, so the designer's head reads

    [← Dashboard]  [ PLAN → BRIEF → ON TRAIL → WRAP ]
    [ TRIP DESIGNER ]

The Active Trip half of that arrangement is superseded: its identity group holds
the surface name alone, and the two back badges sit before it.

The two badges stay separate because they are separate: Dashboard leaves the
surface, the designer badge opens the plan and is stateful — locked 🔒 "Trip
started" while the trip is underway, "New trip" once it is finished.

## Reproducing these

The e2e harness serves `public/` **into memory at boot**, so a build that lands
while it is running is not picked up — kill it first:

```
pkill -f "e2e/harness.mjs"; npm run build
npx playwright test e2e/active-trip-prep-steps.spec.mjs
```

The app also needs `has_seen_welcome_message` seeded before load or the
onboarding wizard covers the canvas, and the harness raises an error overlay for
RPCs it does not implement (`getLastMissionState`), which has to be dismissed
before an element screenshot is anything but blank. Both are handled inside
`e2e/active-trip-prep-steps.spec.mjs`.
