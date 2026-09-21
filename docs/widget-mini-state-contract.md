# Widget Mini (Collapsed) State Contract

**Status:** implemented — registry + per-widget preview rows
**Owner:** `src/views/widgets/WidgetRegistry.mjs` (state), per-widget `*.mjs` (preview row)
**Related:** `docs/active-trip-consistency-audit.md`, `src/styles/styles/_widgets.css`

## What "collapsed" means

Every widget ships **two renders in one DOM**: the full body, and a compact
`.widget-mini-preview` row (icon + one line of the most important value). The
mini row is a **first-class render state**, not a CSS crop of the full widget.

Switching between them is `WidgetRegistry.setWidgetState(slotEl, 'mini' | 'expanded')`.
The same call backs every affordance: the `.w-h` header tap, the `⋯` action
menu, the `BaseWidget` chevron (`{collapsible:true}`), the Widgets Panel
preview's Compact toggle, the Dashboard's deferred re-apply, and the Active
Trip's step layout.

## The two places the state lives

`setWidgetState` must keep both in sync — the CSS depends on both:

| Where | Who reads it |
|---|---|
| `data-widget-state` on the **slot** (`[data-widget]`) | `data-widget-state-hidden` chrome, grid-span rules, `.wam-trigger`, per-widget rules written as a bare `[data-widget-state="mini"] …` selector |
| `data-widget-state` mirrored onto the **`.widget` wrapper** | the global rules that show the preview and squeeze the card: `.widget[data-widget-state="mini"] .widget-mini-preview{display:flex!important}` and the `height:84px` card |

The registry also stamps `data-widget-state-hidden` on every direct child of the
wrapper except `.w-h` and `.widget-mini-preview`, which is what hides the body
for widgets that carry no body-hiding CSS of their own.

## Widget requirements

1. The preview row must be a **direct child of the `.widget` wrapper**, ahead of
   the body, and must carry the `widget-mini-preview` class. A preview nested
   inside the body is hidden with the rest of it.
2. The body should be hidden in mini state. Either rely on the registry's
   `data-widget-state-hidden` markers, or add
   `[data-widget-state="mini"] .<body-class>{display:none!important}`.
3. Showing the preview must **not** depend on the wrapper attribute alone. Add
   the widget's own `[data-widget-state="mini"] .<preview-class>{display:flex!important}`
   pair (the same shape Forecast / TripRoute / Elevation Profile use), so a
   host that sets the state on the slot without a mirrored wrapper still renders
   a usable collapsed card. `ElevationProfileWidget` learned this the hard way —
   see the finding below.
4. The preview should be `display:none` outside mini state; the global
   `.widget-mini-preview{display:none !important}` covers this, but declaring it
   locally keeps the widget readable on its own.

## Ordering hazard: collapsing a slot BEFORE its widget mounts

The Active Trip calls `atApplyStepWidgetLayout(canvas)` **before**
`mountProfile/mountSlots` so widgets mount into their step-appropriate grids,
and that pass collapses every "Everything else" slot to mini. At that moment
the slots are empty, so there is no wrapper to mirror onto. `mount()` then
replaces the slot's innerHTML, and the widget renders a **fresh** `.widget`
with no `data-widget-state` while the slot keeps it.

`setWidgetState` therefore applies the DOM state on **every** call (mirroring +
markers are idempotent); only the return value and the `onStateChange`
notification depend on the state actually changing. Without that, the second
layout pass inside `globalUpdateTripUI` — which runs right after the mount —
saw `oldState === newState`, returned early, and left the collapsed card with
no wrapper attribute.

## Ordering hazard: a widget re-rendering itself AFTER the collapse

The mount case above was only half of it. A widget may replace the slot's
children **at any time** — a refresh, a loading/error swap, or an async fetch
landing minutes after the card was collapsed (the dashboard Map card re-renders
from its own geocode/wiki fetch). Because the collapsed state lives on the
`.widget` wrapper the widget *replaces*, the replacement un-collapsed the card:
the fresh wrapper carried no mirror, so `.widget[data-widget-state="mini"]`
stopped matching — the preview row went back to `display:none`, the
`data-widget-state-hidden` markers were gone, the fixed card height was lost and
the body came back into flow, **while the slot still said `mini`**.

Measured on the built app: a collapsed dashboard Map card re-rendered to
**103.19px** against the uniform 84px, with its Leaflet body back on screen and
the `⋯` menu still offering "Expand" (user report: *"mini version should have
the same height as for instance the hydration tracker"* — the widget's own
markup read as expanded while its neighbours stayed mini, which is the signature
of this state).

**Fix — the registry watches the slot, because it owns the state.**
`setWidgetState(slot, 'mini')` installs a `MutationObserver` on the slot's
`childList` (`_watchSlotForRerender`), and the observer re-asserts the state
whenever the slot's children are swapped while the slot still reads `mini` and
the wrapper has lost the mirror. Moving to `expanded` (or `unmountSlots`,
which `unmountProfile` delegates to) disconnects it.

Why this shape:

- **One owner, one rule set.** The alternative — mirroring the collapse CSS onto
  the slot and hiding the body with a bare `[data-widget-state="mini"] …`
  selector — would give the same behaviour twice, and the whole point of the
  contract above is that slot + wrapper are kept in sync by one call.
- **No call sites.** Every widget that re-renders is covered, including the ~40
  that assign `slotEl.innerHTML` and the ones not written yet. Asking each
  widget to re-apply its own state after each render is a rule nothing enforces.
- **It cannot loop.** The re-assert is `setWidgetState(slot, 'mini')` with the
  state read from the *slot* (which the widget never writes), and `setWidgetState`
  re-applies the DOM without re-firing the widget's `onStateChange` hook — so
  the write is idempotent and only `childList` is observed (observing attributes
  would re-enter on the registry's own writes).
- **Degrades safely.** With no `MutationObserver` in the host, the collapse
  still applies — it just cannot self-heal.

## A collapsed card is still a visible card

For anything that counts or filters widgets (the AT's category pills, the
All/section counts, the section empty states), a mini widget **counts as
visible**: its header + preview row occupy the card. The AT collapses the whole
secondary grid by default, so treating mini as "not visible" emptied the grid
on any category-filter click.

## Finding (2026-09): the Elevation Profile card was blank when collapsed

Reported by the user. Two defects compounded:

1. `ElevationProfileWidget` relied on the global
   `.widget[data-widget-state="mini"] .widget-mini-preview` rule to show its
   preview row, while hiding its body with the bare
   `[data-widget-state="mini"] .ep-body` selector (which matches the **slot**).
   In the AT's pre-mount-collapse case the slot carried `mini` and the wrapper
   did not: the body was hidden, the preview was not shown — an empty card.
2. `setWidgetState`'s `oldState === newState` early return meant no later pass
   could repair the missing wrapper mirror.

Fix: the registry re-applies the state on every call (see the ordering hazard),
and the widget's own CSS now shows the preview from the slot-level selector.

The same shape (body hidden by a bare mini selector + preview shown only by the
global wrapper-scoped rule) exists in other AT secondary widgets; the registry
fix repairs all of them at once.

## Regression coverage

- `WidgetRegistry.tests.js` — "setWidgetState re-applies onto a wrapper that
  mounted after the collapse": a fresh wrapper gains the mirror + markers, the
  no-op call still returns `false` and does not re-fire `onStateChange`, and
  expanding clears both.
- `WidgetRegistry.tests.js` — "a collapsed card survives the widget's OWN
  re-render": the watcher is installed once, on the slot's `childList`; a
  children swap WITHOUT the registry (the bug) is re-mirrored with the body
  hidden and the header + preview visible, and the re-assert does not re-fire
  `onStateChange`; an expanded slot is never pushed back to mini; expanding and
  `unmountSlots` both disconnect; a host without `MutationObserver` still
  collapses. Verified to fail (7 assertions) against the pre-fix registry.
- `ElevationProfileWidget.tests.js` — "collapsed mini UI": the preview row is a
  direct child of `.widget`, names the route and its gain, and the CSS pairs the
  slot-level show rule with the body-hide rule.
- `ActiveTripView.tests.js` — Group 34-B: a collapsed slot still contributes its
  category pill, still counts in the All badge, and is not hidden by the
  category filter.

**Verify with:** `node src/views/widgets/WidgetRegistry.tests.js`,
`node src/views/widgets/ElevationProfileWidget.tests.js`,
`node src/views/ActiveTripView.tests.js`,
`node src/views/widgets/WidgetActionMenu.tests.js`,
`node src/views/widgets/BaseWidget.tests.js`.
