# Field Mode — Mobile Companion Plan

**Status:** proposed (nothing implemented)
**Date:** 2026-11-21
**Scope:** a reduced on-trail surface inside the existing shell — not a second app
**Related:** `docs/04-ops/MOBILE_APP_PLAN.md` (Capacitor wrapper, phases 0–3),
`docs/04-ops/MOBILE_SHELL_AUDIT.md` (shell geometry), `docs/mobile-readiness-assessment.md`
(panel-by-panel mobile findings, 2026-10-10), `AGENTS.md` §5.4 (responsive floor).

---

## 1. The problem, measured

The app is one desktop workspace faithfully reflowed onto a phone. Four costs, in
the order they are felt:

| Cost | Evidence | Effect on a trail phone |
|---|---|---|
| **One bundle for every surface** | `public/index.html` is ~13.2 MB of inlined HTML/JS/CSS; the only entry switch is `?mode=` (`src/shell/shellMode.mjs`) | seconds of download and parse before the first pixel, on trail signal |
| **Navigation is "everything, at the bottom"** | at ≤480px the shell grid puts the rail in the last row (`src/shell/chrome/Shell.html`, ~1108), so all dashboard + deployed tabs go with it — the P0 gap in `docs/mobile-readiness-assessment.md` | a scrolling strip where a nav should be |
| **Panels are desktop layouts inside a phone sheet** | inspector goes full-width at ≤768px, but Trip Designer sections, the Active Trip briefing grid, the Journal TOC and the Gear Pack rows keep their desktop shape | pinch-zoom, overflow, missed taps |
| **Mobile verification is thin** | `e2e/mobile.spec.mjs` = 3 assertions (no 375px overflow, 44px rail tabs, 320px chrome) | regressions land silently |

What is already good, and is the reason this plan is small: the Active Trip
surface **is** the on-trail product. The timeline builder
(`atBuildTripTimelineRows`), the per-kind next-intake seam
(`atTimelineNextIntake`), the consumption log (`hnpConsumptionStore`), the pack
owner (`GearPackCore` / `gearPackChecklistProgress`), the check-in writer
(`js/waypoint-checkins.mjs`) and the offline replay (`js/offline-outbox.mjs`,
`cachedRpc`) already answer every question a walker has.

**The plan is therefore a smaller VIEW over those owners — never a second copy
of them.**

---

## 2. What Field mode is — and is not

**Is:** a fourth shell mode (`?mode=field`) that mounts four screens and hides
the planner's chrome, plus (later) its own trimmed build entry.

**Is not** any of the following, because each one re-creates the drift this repo
spent its gates and audits removing:

- a second database, backend route or RPC method;
- a second recommendation engine (the plan, the water split, the meal times and
  the next intake have exactly one owner each today);
- a second authentication or session path;
- a new persistence key (Field mode reads existing stores; if a screen needs
  state it goes through an existing owner's seam);
- a new `window.*` global (each new global is `audit:window-namespace` growth);
- a fork of `ActiveTripView.mjs` or a copy of its timeline builder.

---

## 3. The four screens

One screen per question the walker actually has. "Owner" is the module whose
numbers the screen prints; "may write" is the only mutation it performs.

| Screen | Answers | Reads (owner) | May write |
|---|---|---|---|
| **Next** | What do I do next, how much, and when? | `atTimelineNextIntake`, `atBuildTripTimelineRows`, `gearPackChecklistProgress` | `hnpConsumptionStore.toggleConsumption(dayISO, adviceKey)`; open the timeline row |
| **Route** | Where am I, what is left, is the next stop coming? | `js/waypoint-checkins.mjs` (`tripStartMs`, `sinceFilter`, check-in list), route helpers | `checkIn(...)` through the existing writer |
| **Log** | Water, food, a tab, a moment | `hnpConsumptionStore`, `JournalService.appendIntake` | one append per press, same seams the desktop uses |
| **Pack** | What is in the bag, what is left | `gearPackChecklistProgress`, `GearPackCore` (`_mergedGhostRows`, `setPacked`) | `gearPackChecklistMutation` only |

No screen states a number it did not read from its owner. That is the acceptance
bar in §5, and it is mechanically checkable: the Field renderer must not contain
arithmetic over plan quantities.

---

## 4. Phased slices

Each phase is independently shippable, and each has a gate that fails if the
phase is faked. Order is deliberate: fix the shipped app first, then build the
new surface, then make it cheap.

### FM-1 — Navigation overflow (fixes the shipped app)

**Scope:** at ≤480px show 4–5 primary tabs and move the rest behind a "More"
sheet; keep every tab reachable and searchable.

**Files:** `src/shell/chrome/Rail.html` (bar + trigger), `Shell.html` (sheet
host), `src/shell/chrome/RailMounts.mjs` (primary vs overflow), `SidebarState`
(a pinned-tabs list, if pinned tabs are kept — reuse the `td_sidebar_*`
namespace, no new global).

**Acceptance criteria:**
- at 375px and 320px the bar shows ≤5 items and never scrolls horizontally;
- every previously reachable tab is reachable in ≤2 taps (bar → More → tab);
- the "More" sheet traps focus, closes on Escape/backdrop, restores focus;
- each bar item and sheet row ≥44×44 px;
- `e2e/mobile.spec.mjs` gains: bar item count, no horizontal overflow, More
  sheet opens and returns focus.

### FM-2 — `field` shell mode

**Scope:** add `field` to `ShellMode.VALID_MODES`, a `FieldView` that mounts the
four screens, and the mode's CSS class (reduced chrome, bottom-nav-first).

**Files:** `src/shell/shellMode.mjs`, `src/views/FieldView.mjs` (new),
`src/views/index-shell.html` (include + mode gate), `src/styles/styles/`
(a `_field-mode.css` partial imported by `Styles.html`, then `npm run sync:styles`).

**Acceptance criteria:**
- `?mode=field` mounts Field mode; `?mode=dashboard|designing|deployed` behave
  exactly as today (no visual diff at 1440px);
- Field mode exposes no planner/designer controls and no settings;
- Next prints the same "next drink/meal" pair as the dialer card and the
  timeline row (assert by comparing against `atTimelineNextIntake`, not by
  hard-coding numbers);
- Log's water press writes the SAME `advice-<kind>-<at>-<amountMl>` key the
  timeline row writes, and the row ticks;
- no new `window.*` (`npm run audit:window-namespace:gate`), no new storage key
  (`git diff` shows no `localStorage` key literal);
- `beforeShellNav` is honoured: leaving Field mode mid-edit prompts through the
  active panel's guard.

### FM-3 — Field entry (the actual "simple app")

**Scope:** a trimmed build entry so a phone downloads the four screens, not the
workspace.

**Files:** `src/views/Field.html` (new), the `HTML_BUNDLES` table in
`vite.config.mjs` (`{ input: 'src/views/Field.html', output: 'field.html', … }`),
`scripts/check-mirror-pairs.mjs` + the source-of-truth table in `AGENTS.md` §1.2,
server route for `/field` (static, no auth change).

**Acceptance criteria:**
- `public/field.html` exists after `npm run build` and `/field` serves it;
- it loads no more than the modules the four screens import (assert with a grep
  over the emitted file for a planner-only marker such as a designer module id);
- measured transfer size on a throttled 4G profile is recorded in this doc's
  §6 table (a number, not a claim);
- `npm run check:mirror-pairs` and `check:public-freshness` pass;
- the desktop entry's behaviour is unchanged (same bytes are not required, same
  behaviour is).

### FM-4 — Panel stacking (benefits both entries)

**Scope:** make the panels that already carry the trail content stack at narrow
widths, using container queries so the rule follows the container rather than the
viewport: Active Trip briefing, HNP rows, Gear Pack rows, Journal TOC.

**Files:** the owning widget/panel CSS (`src/styles/styles/*.css` where the
primitive lives); no JS changes unless a TOC needs an accordion control.

**Acceptance criteria:**
- at 320px and 375px, in EN and ES, no panel scrolls horizontally and no label
  is clipped ("Optimizador de Equipo" is the shortest known offender);
- every interactive row ≥44×44 px; focus visible on each;
- `npm run audit:uikit`, `audit:dashboard-ux`, `src/styles/styles.tests.js` pass;
- the desktop layout at 1440px is unchanged (screenshot-free check: the
  container query only applies below its threshold).

### FM-5 — Offline on the trail

**Scope:** Field mode is cache-first; writes go through the existing outbox and
the screen shows sync state honestly.

**Files:** the service worker build (`public/sw.js` source), `js/offline-outbox.mjs`
(replay only — no new queue), the Field screens' status strip.

**Acceptance criteria:**
- with the network off, Field loads from cache and Log still records (queued);
- coming online replays the queue once — `idempotencyKey` prevents duplicates
  (assert with two online transitions);
- a failed write shows "queued", never "saved"; a rejected write shows the
  server's code, never a success toast (`AGENTS.md` §3.5);
- nothing new is stored: the queue is the existing outbox, and its keys are
  documented where they already are.

### FM-6 — Mobile journeys in E2E

**Scope:** replace "the shell fits" with "the day works".

**Files:** `e2e/mobile.spec.mjs` (extend), a field-mode spec.

**Acceptance criteria — five journeys at 375px, three also at 320px:**
1. login → start trip → Next shows the plan's next intake;
2. Log water in 2 taps → the timeline row ticks and the counter moves by the
   amount logged (not by a hard-coded sip);
3. Route: check in at a waypoint → the row appears with the trip's own clock;
4. Pack: tick a row → the fraction moves by exactly one on the card, the dialer
   and the field header (one number, three surfaces);
5. offline → log → online → exactly one entry exists on the server.

### FM-7 — Device auth decision (blocks store packaging, not UX)

**Scope:** resolve `MOBILE_APP_PLAN.md` Phase 0 — do cookie sessions survive the
bundled Capacitor origin on physical iOS/Android? If not, design the scoped
session adapter; never disable CSRF or widen CORS.

**Acceptance criteria:** a written decision with device evidence, or an explicit
"stop before store submission". Field mode in the browser does not depend on it.

---

## 5. Invariants every phase must hold

These are the checks that make "simpler" mean "smaller view", not "second app":

1. **One number, many surfaces.** Any quantity Field mode prints equals what the
   desktop owner prints. Test by reading the owner (seam), never by pinning a
   literal that can drift.
2. **Two taps to log water**, one to log a moment, zero typing.
3. **320px, ES, no horizontal scroll**; 44×44 px touch targets; `:focus-visible`
   on every control; `prefers-reduced-motion` respected.
4. **No new global**, no new storage key, no new RPC method, no new route handler.
5. **Every string in EN + ES** (`js/i18n-dict.mjs`, both locales, no
   concatenation).
6. **No `public/` edits** — source + `npm run build` (+ `sync:esm` /
   `sync:styles` where they own the pair).

---

## 6. Measurements

Recorded on the build that ships each phase. Numbers only; a phase whose number
is absent is not done.

| Measure | Where | Baseline (2026-11-21) | Target |
|---|---|---|---|
| Served HTML for the workspace entry | `public/index.html` | 13,203,598 bytes | unchanged |
| Served HTML for the field entry | `public/field.html` | — (does not exist) | ≤ 1/10 of the workspace entry |
| TTI on throttled 4G, field entry | manual, recorded here | — | ≤ 1 s on a mid-range phone |
| Taps to log 250 ml | manual, recorded here | 3+ (open panel → tab → row) | 2 |
| Mobile E2E assertions | `e2e/mobile.spec.mjs` | 3 | ≥ 12, incl. 5 journeys |

**Honesty note:** the baseline bundle size is measured; TTI and tap counts are
not — this repo has no Lighthouse or device harness in the tree, so those are
recorded manually or not at all. `docs/mobile-readiness-assessment.md`'s
per-panel findings are from 2026-10-10 and predate the ≤480px shell work.

---

## 7. Risks

| Risk | Why it matters | Mitigation |
|---|---|---|
| Field mode drifts into a second implementation | the exact defect class this repo's audits exist for (C4/C5 in `docs/00-index/AUDIT.md` §2) | screens print owner values; no arithmetic over plan quantities in the Field view; the FM-2 acceptance test compares against the seam |
| A trimmed entry becomes a second source of truth for HTML | `check-mirror-pairs` + `AGENTS.md` §1.2 exist because that already happened once | Field.html is in the `HTML_BUNDLES` table and the mirror-pair list in the same PR that adds it |
| Nav overflow hides a tab users rely on | the deployed rail is the only route to several panels | every tab reachable in ≤2 taps, proven in E2E; "More" is searchable if the list grows |
| Offline queue duplicates a log | a walker logs water twice on the trail | replay is the existing outbox with its idempotency key; FM-5 asserts one entry after two transitions |
| Store packaging is assumed solved | `mobile/capacitor.config.json` currently points Android at the hosted origin (`server.url`) | FM-7 keeps the decision explicit and blocks packaging, not Field mode |

---

## 8. Open questions

1. Does Field mode replace the deployed rail on a phone, or sit beside it as a
   fourth mode the user opts into? (Recommendation: opt-in via `?mode=field`
   first, then make it the phone default once FM-3 lands.)
2. Should the field entry be a separate Vite HTML bundle or a lazy route inside
   the existing bundle? (Recommendation: separate bundle — the measurement in
   §6 is what makes it worth the mirror maintenance.)
3. Do pinned tabs need persistence? (Recommendation: no new key in FM-1; if
   pinned tabs are kept, reuse `td_sidebar_*` through `SidebarState`.)

---

## 9. Definition of done (whole plan)

Field mode is done when a walker on a phone can open the app, see the next drink
and the next stop, log both, and confirm the pack — in under a second of load,
with no horizontal scroll at 320px in Spanish, and with every number on screen
matching the desktop plan at the same moment. Until FM-3 and FM-6 land, that
sentence is a proposal, not a claim.
