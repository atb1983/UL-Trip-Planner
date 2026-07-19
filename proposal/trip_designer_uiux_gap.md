# Trip Designer — Deep UI/UX Comparison: Mockup vs Real Implementation

> **Lead = mockup** (`proposal/trip_designer_mockup.html`, 1541 lines). The real
> `src/views/TripDesignerView.mjs` + `src/views/TripDesignerView.html` is already a
> close port; this doc goes component-by-component with exact values, states,
> spacing, typography, color, motion, and a11y, and lists precise **ADD / FIX /
> REMOVE** actions.
>
> **Scope rule (critical):** the mockup is a standalone page with its own
> `.topbar`, `.footer`, and a 56px `.rail`. In the real app those are **shell-owned**
> (`src/shell/chrome/Topbar.html`, `Footer.html`, `Rail.html`/`RailMounts.mjs`).
> The view must NOT re-create them. Only the **designer-card header**, **form
> canvas**, **live-preview inspector**, **in-canvas readiness + sticky deploy**, and
> **in-canvas rail stepper** belong to the view. Items tagged `SHELL` are
> intentionally out of scope for the view.

---

## 0. Design tokens

| Token | Mockup (`:root`) | Real (`--td-*`) | Match |
|---|---|---|---|
| bg / card / text | `--bg-dark/mid/card`, `--text-primary/secondary/tertiary` | `--td-bg-*`, `--td-text-*` | ✅ aliased 1:1 |
| accent / blue / purple | `--accent #06b6d4`, `--accent-blue #3b82f6`, `--accent-purple #a78bfa` | `--td-accent/-blue/-purple` | ✅ |
| success/warning/critical | `#10b981 / #f59e0b / #ef4444` | `--td-success/-warning/-critical` | ✅ |
| border / radius | `--border rgba(255,255,255,.08)`, `--radius 12 / lg 16 / xl 20` | `--td-border`, `--td-radius-*` | ✅ |
| glass / shadow | `--glass-strong`, `--shadow-card`, `--shadow-hover` | `--td-glass-strong`, `--td-shadow-*` | ✅ |

**Verdict:** token system is faithfully ported. No action.

---

## 1. Chrome (topbar / footer / rail)

| Element | Mockup | Real | Action |
|---|---|---|---|
| Top bar | `.topbar` 28px: brand + draft-pill (amber) + pro badge + user-pill | **SHELL** (`Topbar.html`) | ✅ Leave to shell. |
| Footer status bar | `.footer` 28px: left mode/location, right live pulse + save | **SHELL** (`Footer.html`) | ✅ Leave to shell. |
| Rail (icon) | 56px column, `.rail-step` numbered wizard w/ completed/incomplete/active + 3px cyan left accent + `.rail-exit` 40px | Shell icon-rail (`RailMounts.mjs`); view also renders an **in-canvas** `RAIL_STEPS_TEMPLATE` (`.mjs:576`) | ⚠️ **FIX (view rail):** ensure the in-canvas `.td-rail-step` state colors match mockup `:343–364` (completed = success border + check; incomplete = warning border + warning title; active = cyan glow `0 0 0 4px rgba(6,182,212,.25)` + 3px left accent). Verify it reads completion from `window.__tripDesignerState` (`.mjs:28`). |

---

## 2. Designer-card header (`.designer-card`)

| Sub-element | Mockup (`:80–120`) | Real (`TripDesignerView.html:155–230`) | Action |
|---|---|---|---|
| Card surface | glass-strong, radius-xl(20), 24/60 shadow, blur(16px) | ✅ identical (`html:160`) | — |
| Top gradient bar | `::before` 5px purple→cyan→blue, glow | ✅ identical (`html:171`) | — |
| Title | gradient-clip text, Outfit 850 22px | ✅ identical (`html:190`) | — |
| Quick actions | `.qa-btn` uppercase 10px, hover border | `.td-qa-btn` + `.td-qa-primary` (`:207–289`) with hover + focus-visible | ✅ |
| Status strip / chips | "X saved" / field chips w/ dot | `td-chip` complete/incomplete (`.mjs:89`) | ✅ |
| Presets row | expand/collapse quick presets | `.td-preset` (`:458`) hover | ✅ |
| Progress | header shows `0/6 REQ'D · 1 OPTIONAL` | `.td-progress` bar + `0/6` num + `td-progress-label` (`aria-live=polite`) (`.mjs:91–93`) | ⚠️ **FIX:** align count semantics — mockup header uses `0/6 REQ'D · 1 OPTIONAL`; confirm the "1 optional" (Conditions) is reflected. The `/7 set` belongs to the in-canvas readiness ring (see §4). |

---

## 3. Form canvas & 5 sections

### 3.1 What — activity picker
| Mockup (`:443–456`) | Real (`.td-activity-opt`, `html:759–784`) | Action |
|---|---|---|
| 6-col grid, icon+name+intensity label, `.al.low/.mod/.high` → green/amber/red | 7 opts incl custom, `[aria-checked="true"]` active state, `.al` present | ✅ Matched. Verify intensity color classes map exactly (low `#34d399`, mod `#fbbf24`, high `#f87171`). |

### 3.2 Where — location inputs
| Mockup (`:424–441`) | Real (`.td-location-input`, `html:593–634`) | Action |
|---|---|---|
| collapsed-badge, min-height 44px, `:focus-within` accent ring + `box-shadow 0 0 0 3px rgba(6,182,212,.10)` | ✅ `focus-within` ring identical (`html:621`); `.valid/.validating/.invalid` states added | ✅ Parity + extra states. Verify 44px target. |

### 3.3 Who — crew
| Mockup (`:458–503`) | Real (`.td-crew-opt`, `html:822`) | Action |
|---|---|---|
| crew-grid 2-col, active cyan; `.crew-member` avatar 48px, selected ring, check badge; hover scale(1.05) | crew section present; focus-visible present | ⚠️ **FIX:** confirm avatar-selector (48px, selected `box-shadow 0 0 0 3px`, check badge opacity toggle, hover `scale(1.05)`) is ported — it's a distinct affordance from the simple crew-opt grid. |

### 3.4 When — date + duration
| Mockup (`:508–547`) | Real (`.td-slider`, `html:891`) | Action |
|---|---|---|
| `.form-input` 44px focus ring; `.slider` 6px track, 18px thumb w/ cyan glow, gradient fill; `.duration-val` Outfit 18px accent; `.duration-input` 50px | slider + duration present, focus states present | ✅ Matched. Verify thumb glow `0 0 0 4px rgba(6,182,212,.18), 0 0 12px` + gradient fill parity. |

### 3.5 Conditions — forecast source
| Mockup (`:410–422`) | Real (`td-radio-grid`, `html:931–979`) | Action |
|---|---|---|
| 2-col radios: **Live** (🌐, note "OpenWeather API key required") + **Mock Simulator** (🧪, "Test your kit against a synthetic scenario"); `.plugin-badge` | live + mock radios, API-key hint, plugin-badge (`:967`) | ⚠️ **FIX (behavior, not just UI):** mockup frames Mock as an explicit *simulator/test* option. Real **defaults** `forecastSource:'mock'` in draft (`.mjs:727`) and uses mock as fallback. Make **Live the default**; Mock = deliberate toggle only (see migration companion). Copy matches; default doesn't. |

### 3.6 Validation hints
| Mockup (`:549–557`) | Real (`.td-hint`, `html:981–1033`) | Action |
|---|---|---|
| info/warning/success variants, 11px | ✅ identical + WCAG 2.5.8 24px target on inline `<a>` | ✅ Parity (real is stricter on a11y). |

---

## 4. In-canvas readiness + sticky deploy

| Element | Mockup | Real | Action |
|---|---|---|---|
| Readiness | `.readiness` **ring** ("replaces flat summary count", `:677`); label `0/7 set` | `td-readiness-ring` renders a **text count** `0/7 set` (`.mjs:525`), no SVG ring | ⚠️ **FIX/DECIDE:** mockup intends a *ring* visual. Either implement SVG ring or get design sign-off that the count text is the accepted simplification. This is the single biggest visual divergence. |
| Sticky deploy | `#sec-deploy` sticky bottom, `CREATE TRIP PLAN` CTA (`:735`, `:396`) | `.td-sticky-deploy` + `.td-deploy-btn` (`.mjs:622`) aria-disabled until complete; real handler stores draft + flips to `deployed` mode (`.mjs:934–978`) | ✅ Functionally ahead of mockup. ⚠️ Verify sticky-bottom visual parity (mockup `position:sticky; bottom:14px`). |

---

## 5. Live Preview inspector (right column)

This is the **most faithful** part of the port — values are 1:1, only token names differ.

| Element | Mockup | Real | Action |
|---|---|---|---|
| Container | `.inspector` gap 12, padding 14 | `.td-inspector` ✅ (`html:1049`) | — |
| Card | `.insp-card` glass/radius-lg/blur | `.td-insp-card` ✅ (`html:1058`) | — |
| Head | `.insp-head` emoji+title+`.ic` pill | `.td-insp-head` ✅ (`html:1067`) | — |
| Map preview | 5-layer bg, 180px, pin + drop animation + overlay | `.td-insp-map` ✅ 5-layer (`html:1102`), pin, overlay; **drop animation NOT in real** | ⚠️ **ADD (optional):** `@keyframes dropPin` pin-drop animation (mockup `:608`) — nice-to-have, low priority. |
| Summary list | `.summary-row` complete/incomplete(dashed) + focus-visible | `.td-insp-summary-row` ✅ incl. dashed incomplete (`html:1182`) + focus-visible | ✅ |
| Forecast glance | 2-col `.forecast-cell`, `.fc-v` Outfit 16px accent | `.td-insp-fc-grid`/`.fc-v` ✅ (`html:1210`) | ✅ **DATA FIX:** real fills these with placeholder/estimated values (`.mjs:2442`) — must be **live** via store. |
| Weight hint | note "locks at CREATE TRIP" | weight card + 3-stop gradient bar ✅ (`html:1244`) | ✅ real adds multi-stop zones (ahead of mockup). |

---

## 6. Motion, responsive, a11y

| Concern | Mockup | Real | Action |
|---|---|---|---|
| Hover transitions | `transition: all .15s ease` on most | ✅ same | — |
| `:focus-visible` | 2px solid accent, offset 2px on rail-step/summary/preset/radio-opt (`:644`) | ✅ on activity/crew/radio/qa-btn/loc-btn (`html:773,823,949,265,692,720`) | ⚠️ **ADD:** extend unified `:focus-visible` to `.td-rail-step` + `.td-insp-summary-row` + `.td-preset` if not already covered. |
| `prefers-reduced-motion` | not specified in mockup | not present in real | ⚠️ **ADD:** wrap pin-drop + any transform animations in `@media (prefers-reduced-motion: reduce)` (AGENTS.md §6). |
| Responsive | `@media (max-width:1180px)` collapses to 56px+canvas, hides inspector, activity-grid→3col (`:652`) | view uses shell responsive; inspector may hide via shell | ⚠️ **VERIFY:** real matches the 1180px breakpoint behavior (inspector hidden, activity 3-col). |
| Landmarks / skip-link | view-level sections only | `<section aria-labelledby>` present; skip-link is **SHELL** scope | ✅ |
| 44px targets | inputs 44px, icon-btns 44px | ✅ real enforces (hint `<a>` gets 24px min per WCAG 2.5.8) | ✅ |

---

## 7. REMOVE / CHANGE in real code

1. **`forecastSource:'mock'` default** (`.mjs:727`) → default `'live'`; Mock = explicit toggle only.
2. **Mock/fake forecast fallbacks** — `_populateForecastGlance` placeholder values (`.mjs:2442`) + deterministic heuristics → replace with live store data.
3. **Any view-level topbar/footer** markup → remove (shell owns it). Confirm none exists.
4. **Hardcoded default date** ("next Friday", `.mjs:659`) → keep as smart default but ensure it doesn't conflict with mockup date-preset UX.

## 8. ADD in real code

1. **Readiness ring** visual (SVG) — or documented simplification sign-off. *(top priority divergence)*
2. **Crew avatar selector** micro-interactions (48px avatar, selected ring, check badge, hover scale) if not yet ported.
3. **Map pin drop animation** (`@keyframes dropPin`) — optional polish.
4. **Unified `:focus-visible`** extension to rail-step + summary-row + preset.
5. **`prefers-reduced-motion`** guard around animations.
6. **Responsive 1180px** parity check (inspector hide + activity 3-col).

## 9. Acceptance

- [ ] No view-level topbar/footer (shell-owned).
- [ ] Designer-card header pixel-parity (gradient bar, title, progress semantics `0/6 REQ'D · 1 OPTIONAL`).
- [ ] In-canvas rail stepper state colors match mockup (completed/incomplete/active).
- [ ] All 5 sections: activity intensity colors, location focus ring, crew avatar selector, duration slider glow, Conditions **Live-default**.
- [ ] Inspector: map + summary(dashed) + forecast(**live**) + weight bar — 1:1 with mockup.
- [ ] Readiness ring resolved (implemented or signed-off).
- [ ] `:focus-visible` unified; `prefers-reduced-motion` guarded.
- [ ] `npm run build` regenerates `public/`; `TripDesignerView.tests.js` asserts live-default + real-data render.
- [ ] CSS stays in `TripDesignerView.html` (no FOUC, no `public/` edits).

## 10. Cross-references
- Mockup: `proposal/trip_designer_mockup.html` (line refs inline).
- Real: `src/views/TripDesignerView.mjs`, `src/views/TripDesignerView.html`.
- Data wiring + live-default rule: `src/views/TripDesignerView.migration.md`.
- Shell chrome (do not duplicate): `src/shell/chrome/{Topbar,Footer,Rail}.html`, `RailMounts.mjs`.
- Shared design language: `proposal/active_trip_workspace_mockup.html`.
