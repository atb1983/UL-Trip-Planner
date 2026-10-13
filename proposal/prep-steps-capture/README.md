# Journey band + surface head — captures of both surfaces (2026-10-12)

Real app under the e2e harness, not mockups. Kept as the review trail for the
stage-vocabulary and head-row work.

| file | what it shows |
|---|---|
| `3-active-trip-now.png` | Active Trip head, mid-work: the band already reads `① PLAN ✓ → ② BRIEF → ③ ON TRAIL → ④ WRAP` with **BRIEF** current and the roadmap below saying the same thing |
| `4-designer-row.png` | Trip Designer head after the row change — one control, one stacked identity block |
| `5-activetrip-row.png` | Active Trip head after the row change — same shape, one back control, "Edit trip" moved down to the hero footer |

## What each capture settled

**The two rows disagreed.** The band said `③ Depart` at position 3 while the
Active Trip's own roadmap called that position `On Trail` — two names for one
stage, printed centimetres apart. The band was also a *constant* on this surface
(`ACTIVE_TRIP_STAGE: 'depart'`), so a trip that had not left sat on "Depart" with
Plan and Brief already ticked while the roadmap underneath said "Brief".
`3-active-trip-now.png` is the fixed state: both rows read BRIEF.

**The bands were already unified; the heads were not.** Identical chrome, one
component. The real divergence was the head row — two identical `← X` badges
plus a title plus a band. `4` and `5` are the one-control, one-identity-block
result, and the two surfaces now read alike.

## Reproducing these

The e2e harness serves `public/` **into memory at boot**, so a build that lands
while it is running is not picked up — kill it first:

```
pkill -f "e2e/harness.mjs"; npm run build; npx playwright test e2e/active-trip-prep-steps.spec.mjs
```

The app also needs `has_seen_welcome_message` seeded before load or the
onboarding wizard covers the canvas, and the harness raises an error overlay for
RPCs it does not implement (`getLastMissionState`), which has to be dismissed
before an element screenshot is anything but blank. Both are handled inside the
committed specs.
