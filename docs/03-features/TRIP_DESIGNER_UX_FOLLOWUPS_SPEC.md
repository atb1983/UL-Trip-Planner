# Trip Designer — UX follow-ups: spec, not code

Companion to the 2026-10-12 Trip Designer UX audit (`.kilo/plans/`). That
audit's **defects** were taken one at a time against the tree; what is left is
the set of findings that are **product decisions**, not bugs. This document is
the decision surface for those, so the next change can quote a choice instead of
re-deriving one.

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

Each has a regression group in `src/views/TripDesignerView.tests.js`.

---

## 1. Sidebar below 1180px: a long column between the user and the CTA

**What happens.** Under 1180px the preview rail stops being a rail: it stacks
below the form full-width, and the collapse control is `display: none`, so there
is nothing to fold. Conditions (weather grid, sun path, lunar disc, nowcast,
freshness bar, location chips, trip range, best-time pills) then sits between the
form and the sticky deploy bar.

**Options.**

1. A collapse control for the stacked column too (the rail's own disclosure,
   without the 28px desktop geometry).
2. Reorder below 1180px: Summary first, heavy Conditions cards after the form.
3. Move the required-field counter into the sticky bar on narrow viewports, so
   the "why is CREATE TRIP disabled?" answer is never off-screen.

**Recommendation.** 2 then 3: reordering is CSS-only and needs no new state,
and the counter is the thing a phone user actually needs from the rail.
**Decision needed:** is the stacked order a design choice or an accident? If
the current order is deliberate, 1 is the honest fix.

**Risk.** Every designer user below 1180px; needs 320/375px checks plus the
existing e2e (which installs a clock).

---

## 2. Intensity is displayed but cannot be chosen

Each activity tile carries its own `data-intensity` and a derived
`Low`/`Mod`/`High` sub-label (`tdIntensityFor`, `js/views/trip-designer/renderers.mjs`).
Nothing selects it. As read-only information it is fine; as a sub-label on a
tile that looks like a control it reads as disabled.

**Options.** (a) Make intensity a real choice per activity; (b) restyle the
sub-label as derived text (muted, no control affordance).

**Recommendation.** (b) unless a trip genuinely needs to override its activity's
grade — in which case (a) belongs with the Conditions card's own grading, not
here. **Decision needed:** is intensity ever user-owned?

---

## 3. Details is labelled "Optional" but holds the trip name

`state.mjs` hardcodes `— Optional` on the Details sub-label, and the section
contains the auto-derived trip name plus two genuinely optional fields
(distance, elevation).

**Options.** (a) Reword the sub-label to say what the section holds;
(b) move the trip-name group out of Details.

**Recommendation.** (a) — moving the name changes the roadmap's numbering and
the summary rows' order for a wording problem. It is also a **Spanish-locale
gap**: `state.mjs` ships `— Optional` as a bare literal with no `data-i18n` at
all, unlike the summary column's own fallbacks, which resolve through
`designer.insp.summary.optional` / `.pending` in the view dict (EN + ES — the
flat catalog in `js/i18n-dict.mjs` does not carry them, and does not need to:
the designer resolves against the view dict). So (a) is one small i18n change:
a key for the sub-label, in both dicts.

---

## 4. Notes has `maxlength=500` and no counter

**Recommendation.** A live counter next to the field, in the shared field-hint
slot. Small, self-contained, no decision needed beyond whether the limit itself
should be raised.

---

## 5. The Where section's route lifecycle is five controls at once

Load a saved route, Calculate route, Save to Routes, Download map, plus the
applied-route chip's own swap/clear/status/cache affordances. A user who wanted
start → end sees a routing toolbar.

**Options.** (a) Reveal Calculate/Save/Download only once a chain exists;
(b) keep them visible and group them under one action row.

**Recommendation.** (a): the applied-route state already drives the mirrors
(`js/views/trip-designer/where-route-actions.mjs`), so the reveal has an owner
today. **Decision needed:** does Calculate stay reachable for a half-drawn
manual chain?

---

## 6. The routes bar's `manual` mode is derived from `st.origin`

The audit calls this a bug. It is not: a starting point IS what makes the manual
chain primary, and a suggested-chip pick sets a real origin. What is real is that
the same visual state now covers two different stories ("I typed a start" vs "a
preset filled one in").

**Recommendation.** Do not change the derivation. If the distinction matters,
give the bar an explicit `chainStarted` state written only by an intentional
Where-section action. **Decision needed:** is the suggested-chip case worth a
different bar treatment?

---

## 7. Chip labels vs stored values

Three places where a label and its data diverge, all handled, none self-explaining:

- `⚡ Quick (2-3h)` stores `0.1` days.
- `SOON` = now + 10 min, `TODAY` = now + 90 min, `TOMORROW`/`+2d` = 08:00 local
  (`tdStartISOForSegment`) — three offsets, no cue for why.

**Recommendation.** Surface the derived value in the chip's existing tooltip
("in ~10 min", "2–3 h"), not a new control. Cheap, and it makes the offsets
reviewable by the user instead of only by us.

---

## 8. Chips and the Start & End pill both set start + duration

The pill (`aria-haspopup="dialog"`) supersedes the two chip groups, and nothing
on screen says so; the reverse direction is asymmetric.

**Recommendation.** A shared "or set an exact range" heading on the pill row, or
collapse the chip groups once the pill has been used. **Decision needed:** which
one — the wording is the whole fix.

---

## 9. Stops cannot be re-ordered

`#td-add-stop` adds, `td-pill-remove` removes; a wrong order means clear and
re-add.

**Recommendation.** Out of scope unless users report it; if adopted, move-up /
move-down buttons on each stop pill (a drag handle is a bigger surface than the
ordering problem justifies).

---

## 10. The Conditions card's disclosures on a no-pointer device

`@media (hover: hover)` makes every disclosure visible where there is no
pointer, i.e. the disclosure is opt-in rather than lost. `prefers-reduced-motion`
only kills the transition.

**Recommendation.** Confirm this is intended long-form (it is defensible), then
leave it alone. No code change proposed.

---

## 11. The map card host has no failure state

`MAP_PREVIEW_TANVAS_PLACEHOLDER` is swapped for the real card at mount; if the
shared module never loads, the slot stays inert and silent.

**Recommendation.** A one-line "map unavailable" fallback in the host. Small,
and it converts a silent gap into a readable state.

---

## 12. An empty crew roster shows two invented members

`tdReadCrewMembers` (`js/views/trip-designer/conditions.mjs`) falls back to a
hard-coded `alex`/`sam` demo pair when both member lists are empty, and the
section offers no way to add a real one.

**Recommendation.** An empty state that routes to the crew panel, rather than
seeded strangers — the same rule the presets already follow ("presets fill trip
structure, never fabricated data"). **Decision needed:** is the demo pair
deliberate onboarding?

---

## 13. The opportunity preview has no loading or empty state

It is `hidden` until an engine preview exists. **Recommendation.** Add the empty
copy ("No standout window today") — small, and it is the shape every other card
in the rail already has.

---

## 14. Draft persistence is a no-op (recorded, not proposed)

`tdSaveDraft` is deliberately inert; a draft does not round-trip unless a trip is
deployed. Live surfaces that say "restores the draft" lean on the deploy-time
write. No change proposed here — it is a user request on record.
