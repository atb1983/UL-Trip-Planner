/**
 * TripDialerWidget.mjs — Adaptive Mission Guide & Trip Preparation Widget.
 * =====================================================================
 *
 * Implements the 4-state Mission Guide & Readiness Navigator (the original
 * proposal mockup was removed from the repo as obsolete — the shipped
 * behaviour below, and docs/trip-guide-widget-spec.md, are the contract):
 *   - State 1: Idle   (no trip draft → designer launch prompt)
 *   - State 2: Prep   (draft + pre-deploy → 5-pillar Verification Radar)
 *   - State 3: Active (draft + on-trail → Live Waypoint Stepper)
 *   - State 4: Wrap   (draft + complete → Trail Stats & Debrief)
 *
 * Supports both 1-Slot Compact and 2-Slot Wide container widths (measured
 * at mount; no persisted span preference) with proactive, dismissible,
 * plugin-gated AND data-gated smart suggestions and 1-tap mutations.
 *
 * Contract (unchanged):
 *   window.mountTripDialerWidget(slotEl, props) -> fills slot.innerHTML & wires events
 *     props.draft: active designer draft object (or null)
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *     props.span: 1 | 2 (optional, defaults to container-width detection)
 *   window.unmountTripDialerWidget(slotEl) -> clears slot & listeners
 *
 * Canonical rules (audit):
 *   - Design tokens only (var(--accent) / --success / --warning / --text-* / --radius-*).
 *   - Shared card contract: shell rides .widget / --widget-card-bg (no opaque bg).
 *   - No inline onclick — every control wires via addEventListener.
 *   - i18n via flat-key window.i18nDict (EN + ES), no hardcoded UI strings.
 *   - Plugin gating via globalIsPluginEnabled + DATA gating: a rule only fires
 *     when the data it needs is actually available (weather service seam, real
 *     td_gear_checklist). No fabricated facts are ever rendered.
 */

'use strict';

// ONE read of the trip's on-trail state (src/services/TrailSnapshot.mjs):
// waypoints, route-scoped check-ins, the Return checkpoint, the running break
// and the shared progression. The widget used to count its own check-in chain
// and resolve its own return rule, which is how it could state a different
// "3 of 4" than the hero band and the route pane for the same trip.
import { readTrailSnapshot } from '/js/services/TrailSnapshot.mjs';

// D13 (audit PR-SEP-9): the two dismissal accessors, the two forward seams and
// the dashboard rule table are owned by trip-dialer-facts.mjs, which the full
// widget reads too. This file kept private copies of all four, which is how the
// two surfaces came to disagree about what a rule is called and what its button
// opens — and how four of the seventeen rules the engine below emits ended up
// with no answer at all on the other side.
//
// It was imported here to make that one owner. The widget stays window-attached
// (`window.mountTripDialerWidget`); it is loaded as an ES module by
// index-shell.html like every other widget, and 16 sibling window-attached
// widgets already import — so the old "no ESM" self-description was a snapshot
// of this one file, not a platform constraint.
import {
  readDismissed,
  isSuggestionDismissed,
  dismissSuggestionId,
  restoreAllSuggestions,
  isDashboardSuggestionDismissed,
  dismissDashboardSuggestionId,
  advisorMeta,
  runDashboardAdvisorAction,
  openTripDesigner,
  openCelestialOutlookFullPanel,
  readAchievementCount,
  readTipsViewed,
  readHydrationTargetL,
  readDashboardRadarFacts,
  setPendingWeatherWindow,
} from '/js/widgets/trip-dialer-facts.mjs';
// The meal plan's progress, from the module that owns those numbers. It returns
// null when a seam is missing, which is the rule's own gate: a card must say
// nothing rather than report 0% as if it had measured anything.
import { mealPlanBrief } from '/js/services/MealPlanBrief.mjs';
// The intake log's ONE writer and its read seam. The water card promises a log,
// so it must read the same events the journal owns — not a second counter.
import { appendIntake, readIntake } from '/js/services/JournalService.mjs';

// ── Scoped Design-Token CSS (.tp-*) ──────────────────────────────────────────
var TP_CSS = ''
  + '.tp-widget-shell{border:1px solid rgba(99,102,241,0.22)}'
  // flex-start (NOT space-between): the dashboard/AT grids stretch widget
  // cards to equal row height (height:100%), so space-between injected the
  // free space between the header and the body — a big empty gap directly
  // ABOVE the What's-next box whenever the suggestion column is empty
  // (user report). Content hugs the top; stretch space collects invisibly
  // below the tracker.
  // The card IS the shell, so this min-height lands on the card: it exists to
  // keep the EXPANDED card from jumping while its body re-renders, and it must
  // not apply while collapsed — `min-height` beats the uniform box's `height`,
  // which is how this one card stayed 175px while every neighbour was 84px
  // (user request: every collapsed card the exact same height).
  + '.tp-widget-shell:not([data-widget-state="mini"]){position:relative;display:flex;flex-direction:column;justify-content:flex-start;gap:9px;min-height:175px}'
  // Header uses the canonical .widget .w-h chrome (separator line, shared
  // title/emoji scale, in-header ⋯ trigger). No custom .tp-header styles,
  // and no ::before override — the shared .widget::before top-accent line
  // applies so the card matches its grid siblings (user request).
  // Trip Dialer brand emoji: the support-robot SVG replaces the emoji
  // glyph in the shared .w-emoji slot (user request).
  + '.tp-widget-shell .w-emoji-img{width:17px;height:17px;object-fit:contain;vertical-align:middle}'
  // Body Layout — stacked in 1-slot, split 2-col in 2-slot (width-driven via .tp-span-*)
  + '.tp-body{display:flex;flex-direction:column;gap:8px}'
  // User request: the tracker box must ALWAYS sit below the suggestion
  // feed (suggestions first, tracker under them) — no side-by-side grid
  // that puts the tracker beside tp-sug-score and friends.
  + '.tp-span-2 .tp-body{display:flex;flex-direction:column;gap:8px}'
  // Suggestion Feed (1-by-1 Focused Carousel Card)
  // V2 tint system: each suggestion linked to a plugin/widget carries that
  // plugin/widget's distinct tint (task rule) — the border, left accent and
  // background all derive from ONE custom-property --tp-sug-c (canonical
  // rgba-accent pattern from Styles.html [data-widget-tint]). The default
  // holds the Trip Dialer's own cyan accent. Hazards/important actions
  // override with warning amber (.tp-sug-warn) or red (.tp-sug-red) so they
  // stay the most distinct surface. --tp-sug-mix is the 135deg gradient
  // spill that gives each tint its wash without an opaque panel.
  + '.tp-sug-box{--tp-sug-c:rgba(6,182,212,0.55);--tp-sug-mix:6,182,212;background:linear-gradient(135deg,rgba(var(--tp-sug-mix),0.08) 0%,rgba(0,0,0,0.35) 100%);border:1px solid rgba(var(--tp-sug-mix),0.30);border-left:3px solid var(--tp-sug-c);border-radius:var(--radius-sm,8px);padding:6px 8px;display:flex;flex-direction:column;gap:4px;width:100%;box-sizing:border-box}'
  // Plugin/widget tint classes (trip_dialer_v2_mockup + task rule: use the
  // owning plugin's distinct hue). Mirror the canonical per-plugin tints:
  // weather sky, map emerald, gear red, pitch forest, crew navy, celestial
  // violet, insights teal, notes slate.
  + '.tp-sug-box.tp-tint-sky   { --tp-sug-c:rgba(56,189,248,0.85); --tp-sug-mix:56,189,248; }'
  // Amber is the ADVISORY plugin tint (optional/soft guidance), distinct from
  // the tp-sug-warn hazard override below: an optional suggestion that carries
  // no weather/threat claim wears amber, not the hazard red.
  + '.tp-sug-box.tp-tint-amber { --tp-sug-c:rgba(245,158,11,0.85); --tp-sug-mix:245,158,11; }'
  + '.tp-sug-box.tp-tint-red   { --tp-sug-c:rgba(248,113,113,0.85); --tp-sug-mix:239,68,68; }'
  + '.tp-sug-box.tp-tint-forest{ --tp-sug-c:rgba(52,211,153,0.85); --tp-sug-mix:16,185,129; }'
  + '.tp-sug-box.tp-tint-navy  { --tp-sug-c:rgba(129,140,248,0.85); --tp-sug-mix:99,102,241; }'
  + '.tp-sug-box.tp-tint-violet{ --tp-sug-c:rgba(196,181,253,0.85); --tp-sug-mix:167,139,250; }'
  + '.tp-sug-box.tp-tint-teal  { --tp-sug-c:rgba(20,184,166,0.85);  --tp-sug-mix:20,184,166; }'
  + '.tp-sug-box.tp-tint-emerald{--tp-sug-c:rgba(52,211,153,0.85); --tp-sug-mix:16,185,129; }'
  + '.tp-sug-box.tp-tint-slate { --tp-sug-c:rgba(148,163,184,0.85); --tp-sug-mix:100,116,139; }'
  // Hazard / important-action overrides: warning amber first, critical red
  // second. These deliberately beat any plugin tint so hazards never blend
  // into an informational card (task rule).
  + '.tp-sug-box.tp-sug-warn{--tp-sug-c:var(--warning,#f59e0b);--tp-sug-mix:245,158,11;background:linear-gradient(135deg,rgba(245,158,11,0.09) 0%,rgba(0,0,0,0.35) 100%);border-color:rgba(245,158,11,0.34);border-left-color:var(--warning,#f59e0b)}'
  + '.tp-sug-box.tp-sug-red{--tp-sug-c:var(--critical,#ef4444);--tp-sug-mix:239,68,68;background:linear-gradient(135deg,rgba(239,68,68,0.10) 0%,rgba(0,0,0,0.35) 100%);border-color:rgba(239,68,68,0.36);border-left-color:var(--critical,#ef4444)}'
  // Success non-plugin (kept for any non-hazard, non-plugin guidance).
  + '.tp-sug-box.tp-sug-succ{--tp-sug-c:var(--success,#10b981);--tp-sug-mix:16,185,129;background:linear-gradient(135deg,rgba(16,185,129,0.08) 0%,rgba(0,0,0,0.35) 100%);border-color:rgba(16,185,129,0.3);border-left-color:var(--success,#10b981)}'
  // The nav counter + prev/next read the suggestion accent so the whole card
  // feels like one surface (user request: tints are the widget identity).
  + '.tp-sug-box .tp-sug-title{color:var(--tp-sug-c)}'
  + '.tp-sug-box .tp-sug-counter{border-color:rgba(255,255,255,0.08);color:var(--text-tertiary,#64748b);background:rgba(255,255,255,0.04)}'
  + '.tp-sug-box.tp-sug-warn .tp-sug-title{color:var(--text-warning,#fbbf24)}'
  + '.tp-sug-box.tp-sug-red .tp-sug-title{color:var(--critical,#ef4444)}'
  + '.tp-sug-head{display:flex;align-items:center;justify-content:space-between;gap:4px;width:100%}'
  + '.tp-sug-left{display:flex;align-items:center;gap:5px;min-width:0;flex:1}'
  + '.tp-sug-icon{font-size:13px;flex-shrink:0}'
  + '.tp-sug-icon svg,.tp-mp-ico svg,.arc-pip-emoji svg{display:block}'
  // FONT CONTRACT for this card (stated once, obeyed by every rule below):
  // the app loads EXACTLY two faces — Inter and Sora (src/styles/styles/
  // _fonts.css; verified in the built app: the browser resolved those two and
  // no others). A family named here that is not one of them NEVER PAINTS — the
  // browser substitutes silently, which is how eight `JetBrains Mono` readouts
  // ended up in the platform's system monospace and the collapsed card read as
  // a different app from its neighbours. So: VALUES (counters, cells,
  // percentages, coordinates) take the display face per the design system's
  // "Sora for headings / numeric emphasis", PROSE (the mini summary) takes the
  // body face, and every family arrives as `var(--font-*, fallback)` (the form
  // styles.tests.js rule 7 documents) so one :root token can retype the card.
  // `.tp-sug-title` is a HEADING and was inheriting Inter, which set the card's
  // own two words in a different face from the `.w-title` header above it —
  // "Trip Dialer" in two typefaces, one card.
  + '.tp-sug-title{font-family:var(--font-display,"Sora",sans-serif);font-size:11px;font-weight:800;color:#fff;text-transform:uppercase;letter-spacing:0.4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tp-sug-nav{display:flex;align-items:center;gap:4px;flex-shrink:0}'
  + '.tp-sug-counter{font-size:9.5px;font-weight:700;color:var(--text-muted,#94a3b8);background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);padding:1px 6px;border-radius:99px;font-family:var(--font-display,"Sora",sans-serif)}'
  // The carousel's ‹ › arrows and the ✕ are <button>s, and the app's global
  // form-control reset covers `margin` only — so a button stating no family
  // falls to the browser's own default. Measured in the built app: these three
  // controls computed `Arial`, a fourth typeface in one card, the same defect by
  // omission instead of by name. Glyph controls, so display face.
  + '.tp-sug-nav-btn{background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);color:var(--text-secondary,#cbd5e1);font-family:var(--font-display,"Sora",sans-serif);font-size:12px;font-weight:800;cursor:pointer;padding:1px 6px;border-radius:4px;width:auto;margin:0;line-height:1;transition:all 0.15s}'
  + '.tp-sug-nav-btn:hover{color:#fff;background:rgba(255,255,255,0.15);border-color:var(--accent,#06b6d4)}'
  + '.tp-sug-nav-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}'
  + '.tp-sug-body{width:100%}'
  + '.tp-sug-draft-meta{display:block;margin-top:3px;font-family:var(--font-display,"Sora",sans-serif);font-size:10.5px;letter-spacing:0.3px;color:var(--text-secondary,#94a3b8)}'
  + '.tp-sug-text{font-size:11.5px;color:var(--text-primary,#f8fafc);line-height:1.35}'
  + '.tp-span-2 .tp-sug-text{white-space:normal}'
  // Important advice emphasis (freeze/heat/water/pre-trip instructions):
  // warning amber so the critical instruction stands out (user request).
  + '.tp-sug-text strong{font-weight:700;color:var(--text-warning,#fbbf24)}'
  + '.tp-sug-lines{display:flex;flex-direction:column;gap:6px;margin-top:2px}'
  + '.tp-sug-line{display:flex;align-items:baseline;gap:8px;font-size:11.5px;line-height:1.35;color:var(--text-primary,#f8fafc)}'
  + '.tp-sug-line-time{flex:0 0 auto;min-width:42px;font-family:var(--font-display,"Sora",sans-serif);font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);letter-spacing:0.2px}'
  + '.tp-sug-line-body{flex:1;min-width:0}'
  + '.tp-sug-out{display:block;margin-top:3px;font-size:10.5px;line-height:1.3;color:var(--text-muted,#94a3b8);font-style:italic}'
  // Departure-Window Diff (comparison dialog inside the weather suggestion)
  + '.tp-compare{display:flex;flex-direction:column;gap:3px;margin-top:5px;border:1px solid rgba(255,255,255,0.12);border-radius:6px;padding:6px 8px;background:rgba(0,0,0,0.25)}'
  + '.tp-compare-title{font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.4px;color:var(--text-muted,#94a3b8);margin-bottom:2px}'
  + '.tp-compare-row{font-size:11px;font-family:var(--font-display,"Sora",sans-serif);line-height:1.5}'
  + '.tp-compare-row.tp-compare-orig{color:var(--text-warning,#fbbf24)}'
  + '.tp-compare-row.tp-compare-rec{color:var(--text-success,#34d399)}'
  + '.tp-sug-footer{display:flex;align-items:center;justify-content:flex-end;gap:6px;width:100%;padding-top:0}'
  + '.tp-sug-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap;margin-left:auto}'
  // CTA hierarchy is FLAT (user request 2026-11: "simplify the CTAs and flat
  // them a bit"): one solid fill + hairline border per intent, no gradients,
  // glow, lift or pill radius. Accent / success / warning carry dark ink
  // because white on #06b6d4, #f59e0b and #10b981 does not meet contrast.
  + '.tp-btn-action{background:var(--accent,#06b6d4);color:#04222e;border:1px solid transparent;font-family:var(--font-display,"Sora",sans-serif);font-size:11px;font-weight:700;padding:6px 12px;border-radius:8px;cursor:pointer;white-space:nowrap;transition:background 0.15s ease,border-color 0.15s ease;margin:0;width:auto;box-shadow:none}'
  + '.tp-btn-action:hover{filter:brightness(1.08)}'
  + '.tp-btn-action.tp-btn-warn{background:var(--warning,#f59e0b);color:#2b1a02}'
  + '.tp-btn-action.tp-btn-succ{background:var(--success,#10b981);color:#04231b}'
  // Review gear is the one GREEN call to action in the suggestion carousel,
  // with white text (user request) — same success fill, not the dark succ text.
  + '.tp-btn-action.tp-btn-pack-review{background:var(--success,#10b981);color:#fff}'
  // Secondary builders still emit tp-btn-sec; it is the neutral outline so
  // every secondary action matches without touching each builder. New code
  // may use .tp-btn-ghost directly.
  + '.tp-btn-action.tp-btn-sec{background:rgba(255,255,255,0.06);border:1px solid var(--border-medium,rgba(255,255,255,0.14));color:var(--text-secondary,#cbd5e1);box-shadow:none}'
  + '.tp-btn-action.tp-btn-sec:hover{background:rgba(255,255,255,0.12);color:#fff}'
  // Hazard-review tint: the same solid critical fill the hero's confirm CTA
  // uses when serious hazards need review (user request).
  + '.tp-btn-action.tp-btn-red{background:var(--critical,#ef4444);color:#fff}'
  + '.tp-btn-action:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  // Secondary/ghost action: bordered translucent, no glow — sits LEFT of the
  // solid primary.
  + '.tp-btn-ghost{background:rgba(255,255,255,0.04);border:1px solid var(--border-medium,rgba(255,255,255,0.14));color:var(--text-secondary,#cbd5e1);font-family:var(--font-display,"Sora",sans-serif);font-size:10.5px;font-weight:700;padding:6px 12px;border-radius:8px;cursor:pointer;transition:background 0.15s ease,color 0.15s ease;margin:0;width:auto;white-space:nowrap}'
  + '.tp-btn-ghost:hover{background:rgba(255,255,255,0.12);color:#fff}'
  + '.tp-btn-ghost:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  // In a suggestion's action row the PRIMARY is the plain accent fill and the
  // escape hatch is a quiet outline — not two competing gradients (the old
  // pair painted the secondary blue and the ghost violet).
  + '.tp-sug-actions .tp-btn-action.tp-btn-sec{background:var(--accent,#06b6d4);color:#04222e;border-color:transparent}'
  + '.tp-sug-actions .tp-btn-action.tp-btn-sec:hover{filter:brightness(1.08)}'
  + '.tp-sug-actions .tp-btn-ghost{background:transparent;border-color:var(--border-medium,rgba(255,255,255,0.16));color:var(--text-secondary,#cbd5e1)}'
  + '.tp-sug-actions .tp-btn-ghost:hover{background:rgba(255,255,255,0.06);color:#fff}'
  // Neutralize the legacy unscoped _forms.css `button { width:100%; margin-top:10px; padding:20px }` / `button { margin-top:25px }` leaks (AGENTS.md §5.2): the ✕ was pushed downwards into the box. Same width:auto/margin:0/box-sizing pattern as .tp-btn-action and the other in-card buttons.
  + '.tp-btn-dismiss{background:transparent;border:none;color:var(--text-muted,#64748b);font-family:var(--font-display,"Sora",sans-serif);font-size:12px;cursor:pointer;padding:2px 4px;border-radius:4px;width:auto;margin:0;box-sizing:border-box;flex-shrink:0;line-height:1}'

  + '.tp-btn-dismiss:hover{color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.08)}'
  + '.tp-all-clear{background:rgba(0,0,0,0.25);border:1px dashed var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);padding:8px 11px;display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--text-secondary,#94a3b8)}'
  // Tracker Box (readiness radar / waypoint stepper / wrap stats)
  // User request: the tracker box background was too dark — lighten it to
  // the same surface as the metrics strip (subtle white tint, not a black
  // slab).
  + '.tp-tracker-box{background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));border-radius:var(--radius-sm,8px);padding:7px 9px;display:flex;flex-direction:column;justify-content:space-between;gap:5px}'
  // Dashboard radar block (trip_dialer_v2_mockup §13) — app-level prep
  // telemetry strip for the DASHBOARD surface: Home Base / Gear Closet /
  // Saved Routes / Favourites. The trip-level trackers (Start/Gear/Wind/SOS
  // grid, active elevation stepper, wrap stats) stay on the Active Trip
  // surface, which owns the trip lifecycle.
  + '.td-radar-block{background:rgba(255,255,255,0.025);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-md,10px);padding:10px 12px;display:flex;flex-direction:column;gap:9px}'
  + '.td-radar-block[hidden]{display:none!important}'
  + '.td-telemetry-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:7px}'
  + '.tele-cell{background:rgba(0,0,0,0.3);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));border-radius:var(--radius-sm,8px);padding:6px 9px;display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}'
  + '.tele-cell-left{display:flex;align-items:center;gap:6px;min-width:0}'
  + '.tele-cell-icon{font-size:13px;flex-shrink:0}'
  + '.tele-cell-title{font-size:10.5px;color:var(--text-secondary,#94a3b8);font-weight:600;white-space:nowrap}'
  + '.tele-cell-val{font-family:var(--font-display,"Sora",sans-serif);font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tele-cell-val.is-warn{color:var(--text-warning,#fbbf24)}'
  + '.tele-cell-val.is-succ{color:var(--text-success,#34d399)}'
  // A radar cell with a real panel behind it is a native <button>. The reset
  // below is what makes it look like the inert cells beside it rather than a
  // UA button: `font` is NOT inherited onto form controls (_preamble.css
  // resets only their margins), so without an explicit family the title span
  // computes Arial here — the trap the font-contract gate exists to catch.
  // `width:auto` is the same guard the waypoint pips below need, for the
  // legacy unscoped `button{width:100%}` leak.
  + '.tele-cell-btn{font-family:inherit;font-size:inherit;color:inherit;text-align:left;width:auto;cursor:pointer}'
  + '.tele-cell-btn:hover{background:rgba(255,255,255,0.06);border-color:var(--border-subtle,rgba(255,255,255,0.16))}'
  + '.tele-cell-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  // Touch target: documented exception to the 44x44 baseline. These are compact
  // dashboard stat cells whose height is load-bearing for the 4-cell floor the
  // user asked for ("a min of 4 cells" in a 2x2 grid); the whole cell is the
  // hit area, and the strip is pointer-first on a desktop shell.
  // Waypoint progress bar (replaces stepper) — matches Active Trip .atf-status-bar
  // Resupply is its OWN row under the live-metrics strip (user request 2026-11:
  // "it takes too much height and duplicated icons"). As a cell inside that
  // strip it stretched every sibling to its two-line height, and it carried an
  // inline ⚠️ next to the one the stylesheet already drew. One glyph, one tight
  // row; the legs wrap inside it instead of forcing a column.
  + '.tp-resupply-row{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 6px;margin-top:5px;padding:4px 8px;border-radius:8px;background:rgba(251,191,36,0.10);border:1px solid rgba(251,191,36,0.28);color:#fde68a;font-size:9.5px;line-height:1.3}'
  + '.tp-resupply-row::before{content:"⚠️";flex:0 0 auto;font-size:9px;line-height:1.2}'
  + '.tp-resupply-row[hidden]{display:none}'
  + '.tp-resupply-cell-title{text-transform:uppercase;letter-spacing:.5px;font-size:8.5px;font-weight:800;color:#fde68a}'
  + '.tp-resupply-leg{font-size:9px;color:#fde68a;line-height:1.3;white-space:normal}'
  + '.tp-resupply-leg::before{content:"●";color:#fbbf24;margin-right:4px}'
  + '.tp-waypoint-progress{display:flex;flex-direction:column;gap:4px}'
  + '.tp-waypoint-progress .atf-status-bar{width:100%;height:6px;border-radius:99px;background:rgba(255,255,255,0.10);overflow:hidden}'
  + '.tp-waypoint-progress .atf-status-bar-fill{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#06b6d4,#22d3ee);transition:width 0.3s ease}'
  // Schedule tint — the same ahead/on/behind vocabulary as the Active Trip
  // window bar (the fill colour is never the only carrier: the label names it).
  + '.tp-waypoint-progress .atf-status-bar--ahead .atf-status-bar-fill{background:linear-gradient(90deg,#10b981,#34d399)}'
  + '.tp-waypoint-progress .atf-status-bar--behind .atf-status-bar-fill{background:linear-gradient(90deg,#f59e0b,#fbbf24)}'
  + '.tp-waypoint-progress .atf-status-bar--on .atf-status-bar-fill{background:linear-gradient(90deg,#06b6d4,#22d3ee)}'
  // Marks: each check-in where it happened, the next stop where the plan
  // expects it (amber). Absolutely positioned inside the track.
  + '.tp-waypoint-progress .atf-status-bar{position:relative}'
  + '.tp-waypoint-progress .atf-status-bar-ticks{position:absolute;inset:0;pointer-events:none}'
  + '.tp-waypoint-progress .atf-status-bar-tick{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:rgba(255,255,255,0.55)}'
  + '.tp-waypoint-progress .atf-status-bar-tick--next{background:#fbbf24}'
  // The timeline's next rows ride the SAME track as the fill (user request
  // 2026-11-21). They live in their own layer because they are buttons while
  // the bar is a progressbar: interactive children inside a progressbar is
  // invalid ARIA, and the bar's own state must stay readable without them.
  + '.tp-progress-track{position:relative}'
  + '.tp-progress-marks{position:absolute;inset:0;pointer-events:none}'
  + '.tp-progress-mark{-webkit-appearance:none;appearance:none;position:absolute;top:-3px;width:8px;height:12px;margin:0;padding:0;border:0;border-radius:3px;transform:translateX(-50%);background:var(--tp-mark,#94a3b8);box-shadow:0 0 0 1px rgba(2,6,23,0.55);pointer-events:auto;cursor:pointer}'
  // 44px touch target without a 44px visual (AGENTS §5.2): the hit area is the
  // pseudo-element, the mark stays a 8×12 tick on a 6px track.
  + '.tp-progress-mark::before{content:"";position:absolute;inset:-19px -18px}'
  + '.tp-progress-mark:hover,.tp-progress-mark:focus-visible{outline:2px solid #fff;outline-offset:1px;height:16px;top:-5px}'
  + '@media (prefers-reduced-motion:reduce){.tp-progress-mark{transition:none}}'
  + '.tp-progress-mark--plan{--tp-mark:#06b6d4}'
  + '.tp-progress-mark--live{--tp-mark:#34d399}'
  + '.tp-progress-mark--advice{--tp-mark:#a78bfa}'
  + '.tp-progress-mark--weather{--tp-mark:#ef4444}'
  + '.tp-progress-mark--sun{--tp-mark:#fbbf24}'
  + '.tp-progress-mark--notes{--tp-mark:#f472b6}'
  + '.tp-progress-mark--journal{--tp-mark:#818cf8}'
  + '.tp-progress-mark--intake{--tp-mark:#2dd4bf}'
  + '.tp-progress-mark--pitch{--tp-mark:#a3e635}'
  + '.tp-waypoint-progress .atf-status-bar-lbl{font-size:9.5px;font-weight:700;color:var(--text-muted,#94a3b8);font-family:var(--font-sans,"Inter",sans-serif)}'
  + '@media (prefers-reduced-motion:reduce){.tp-waypoint-progress .atf-status-bar-fill{transition:none}}'
  // Telemetry Metrics Strip
  + '.tp-metrics{display:flex;align-items:center;justify-content:space-between;gap:6px;background:rgba(255,255,255,0.02);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));border-radius:var(--radius-sm,8px);padding:4px 8px}'
  + '.tp-metric-item{font-size:10.5px;color:var(--text-secondary,#cbd5e1);display:flex;align-items:center;gap:4px;min-width:0}'
  // A reading the trip's window no longer covers (overdue): tinted like every
  // other warning, so a live countdown past the planned end cannot read as a
  // fact about the trip (user report 2026-11-30).
  + '.tp-metric-item.is-stale,.tp-metric-item.is-stale strong{color:var(--warning,#f59e0b)}'
  + '.tp-metric-item > span[aria-hidden="true"]{display:inline-flex;align-items:center;justify-content:center;line-height:1;flex-shrink:0}'
  + '.tp-metric-item .ul-ico-svg{display:block}'
  + '.tp-metric-item strong{font-family:var(--font-display,"Sora",sans-serif);font-size:11.5px;font-weight:800;color:var(--text-primary,#f8fafc)}'
  // A counted badge (meals logged of planned): the one figure in the row that
  // is a ratio, so it wears a chip to read as a counter rather than another
  // measurement. Tabular figures keep the row from shifting as it changes.
  + '.tp-metric-badge{display:inline-flex;align-items:center;justify-content:center;min-width:34px;padding:1px 6px;border-radius:999px;background:none;border:none;color:var(--text-primary,#f8fafc);font-family:var(--font-display,"Sora",sans-serif);font-size:10.5px;font-weight:800;font-variant-numeric:tabular-nums;line-height:1.2}'

  // WHAT THE PLAN ASKS BESIDE WHAT IS LEFT (user request 2026-12-14): the cell
  // states the bag, so the water the trip must still gather reads as a quiet
  // note under the figure — the same pair the fuel tile states in words.
  + '.tp-metric-note{font-size:9.5px;font-weight:700;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums;white-space:nowrap;margin-left:2px}'
  // The day's logged FOOD mass beside the meals ratio (user request 2026-11-21):
  // a quiet figure, because the ratio is the cell's headline and the grams
  // qualify it rather than compete with it.
  + '.tp-metric-g{font-size:9.5px;font-weight:700;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums;white-space:nowrap}'
  // The live water cell is a BUTTON (user request 2026-11-21): the row's cells
  // are otherwise plain text, so a real button would have arrived with the
  // platform's chrome. Reset it to the cell it already looked like, and give it
  // the shared hover/focus language.
  + '.tp-metrics .tp-metric-item[type="button"]{-webkit-appearance:none;appearance:none;margin:0;padding:0 2px;border:0;background:none;font:inherit;color:inherit;cursor:pointer;border-radius:6px}'
  + '.tp-metrics .tp-metric-item[type="button"]:hover strong{color:var(--accent,#22d3ee)}'
  + '.tp-metrics .tp-metric-item[type="button"]:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  // Collapsed mini-preview (user request: the mini widget showed a BLANK
  // body — WidgetActionMenu's collapse hides every wrapper child except
  // .w-h and .widget-mini-preview, and Trip Dialer shipped neither). The
  // generic .widget-mini-preview chrome (flex, ellipsis, padding) applies;
  // these rules make the summary scannable. It is PROSE ("5 action(s)
  // available"), so it takes the BODY face — the readouts elsewhere in this
  // card take the display face (see the note on the Sora token below). It used
  // to ask for `JetBrains Mono`, a family the app never loads: the browser
  // fell through to the system monospace on every platform, so the collapsed
  // card was the one surface whose type did not match the rest of the app.
  // No mini-state gap: the collapsed card's spacing is owned by the one box
  // rule in src/styles/styles/_widgets.css (a `gap:2px` here took 2px of the row).
  + '.tp-mini-preview{font-family:var(--font-sans,"Inter",sans-serif);font-size:10px;font-weight:700;letter-spacing:0.2px;color:var(--text-secondary,#94a3b8)}'
  + '.tp-mini-preview .tp-mp-ico{flex-shrink:0;font-size:13px;line-height:1}'
  + '.tp-mini-preview .tp-mp-pct{color:var(--text-primary,#f8fafc);font-weight:800}'
  // Wrap stats row
  + '.tp-stats{font-size:10.5px;color:var(--text-secondary,#94a3b8);display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap}'
  + '.tp-stats strong{color:var(--text-primary,#f8fafc)}'
  // V2 5-Pillar Readiness Dial (trip_dialer_v2_mockup, .td-readiness-dial):
  // a pill-shaped control in the widget HEADER — one icon-pip per ACTIVE
  // pillar (Route/Weather/Gear/Pitch/Crew), each a pillar emoji over a
  // state-colored bar (green done / amber pending / red critical), plus a
  // mono 'N% READY' label. Icons make the pillars self-explanatory at a
  // glance (user request), and plugin-OFF pillars are filtered out entirely
  // — the dial is plugin-aware and never shows a pillar for a disabled
  // plugin. Tapping the dial opens the Full 5-pillar breakdown (the
  // drill-down hub). Class names are mockup-verbatim so mockup-parity stays
  // auditable.
  // width:auto + margin:0 0 0 auto + box-sizing:border-box — neutralize the
  // legacy unscoped _forms.css `button { width:100%; margin-top:10px;
  // padding:20px }` leak (AGENTS.md §5.2) so the dial hugs its content in
  // the header row instead of stretching full-width / dropping 10px (same
  // pattern as .tp-btn-dismiss). The dial's left auto margin right-justifies
  // the dial + ⋯ unit as a pair; the ⋯ widget-menu trigger (injected at
  // .w-h beforeend AFTER the dial, so DOM order puts it last) renders at the
  // FAR RIGHT edge, immediately right of the dial (user request: wam-dots to
  // the RIGHT of the readiness dial). No flex `order` needed — DOM order is
  // already dial → trigger; only the trigger's shared margin-left:auto must
  // be neutralized so the free space lands between the title and the dial,
  // not between the dial and the ⋯.
  + '.td-readiness-dial{display:flex;align-items:center;gap:8px;background:rgba(0,0,0,0.4);border:1px solid var(--border-medium,rgba(255,255,255,0.14));padding:4px 10px;border-radius:99px;cursor:pointer;transition:background 0.2s ease,border-color 0.2s ease;width:auto;margin:0 0 0 auto;box-sizing:border-box;flex-shrink:0;font-family:inherit}'
  // Hidden (user request 2026-11: "hide this"): the dial button stays in
  // the DOM but never renders — readiness still shows in the radar cells
  // and the card tap still opens the full breakdown. display:none keeps it
  // out of the tab order and the accessibility tree.
  + '.td-readiness-dial{display:none !important}'
  + '.td-readiness-dial:hover{background:rgba(255,255,255,0.08);border-color:rgba(6,182,212,0.4)}'
  + '.td-readiness-dial:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}'
  + '.arc-pips{display:flex;gap:5px}'
  // Icon-pip: the pillar emoji sits over a 2px state bar. The bar carries
  // the state color (green/amber/red); the emoji names the pillar so the
  // dial is legible without hover (user request: users must know what the
  // pillars mean at first glance).
  + '.arc-pip{display:inline-flex;flex-direction:column;align-items:center;gap:2px;width:auto;height:auto;background:none;border:none;box-shadow:none;padding:0;margin:0;transition:opacity 0.2s}'
  + '.arc-pip-emoji{font-size:11px;line-height:1;filter:grayscale(0.25)}'
  + '.arc-pip-bar{width:9px;height:2px;border-radius:2px;background:rgba(255,255,255,0.18);transition:background 0.3s,box-shadow 0.3s}'
  + '.arc-pip.done .arc-pip-bar{background:var(--success,#10b981);box-shadow:0 0 6px rgba(16,185,129,0.4)}'
  + '.arc-pip.warn .arc-pip-bar{background:var(--warning,#f59e0b);box-shadow:0 0 6px rgba(245,158,11,0.4)}'
  + '.arc-pip.crit .arc-pip-bar{background:var(--critical,#ef4444);box-shadow:0 0 6px rgba(239,68,68,0.4)}'
  + '.dial-pct-label{font-family:var(--font-display,"Sora",sans-serif);font-weight:800;font-size:12px;color:#fff;white-space:nowrap;letter-spacing:0.2px}'
  + '.dial-pct-label.is-warn{color:var(--text-warning,#fbbf24)}'
  + '.dial-pct-label.is-succ{color:var(--text-success,#34d399)}'
  + '.dial-pct-label.is-crit{color:var(--text-critical,#f87171)}'
  // The ⋯ trigger neutralizes the shared .wam-trigger margin-left:auto
  // (two auto margins would split the free space and float the dial
  // mid-row) — a fixed 8px gap keeps it flush against the dial's right,
  // at the header's far-right edge (user request: wam-dots to the RIGHT of
  // the readiness dial). No order override: DOM order is dial → trigger.
  + '.tp-widget-shell .w-h .wam-trigger{margin-left:8px}'
  // DASHBOARD surface: no readiness dial renders, so the trailing unit is the
  // ⋯ wam trigger, and IT absorbs the free space (margin-left:auto) to sit at
  // the header's far-right edge. It used to be the span toggle that took that
  // role, with the trigger 6px behind it as an adjacent pair; the toggle is
  // gone (user request), so the right-justification moves to the trigger — the
  // same edge it produced before, with one control instead of two.
  + '.tp-widget-shell--dash .w-h .wam-trigger{margin-left:auto}'
  // Always-on "I have a problem" (user request 2026-11): a small round "?" in
  // the header row, on every surface and in every phase, because the moment a
  // user needs it is the moment they cannot go looking through panels. 25-28px is
  // a documented exception to the 44px target rule — it lives inside the
  // widget header beside the readiness dial, and the card body remains the
  // primary click target; this is a secondary door, not a primary action.
  + '.tp-help-btn{font-family:var(--font-display,"Sora",sans-serif);flex-shrink:0;width:28px;height:28px;padding:0;margin:0;border-radius:99px;border:1px solid rgba(239,68,68,0.28);background:rgba(239,68,68,0.14);color:#b91c1c;font-size:15px;font-weight:700;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;box-shadow:none}'
  + '.tp-help-btn:hover{background:rgba(239,68,68,0.22);border-color:rgba(239,68,68,0.42);color:#991b1b}'
  + '.tp-help-btn:focus-visible{outline:2px solid rgba(239,68,68,0.55);outline-offset:2px;box-shadow:none}'
  + '.tp-span-1 .tp-help-btn{width:25px;height:25px;font-size:13px}'
  // Compact (1-Slot) dial — matches the mockup's mode-compact rule set.
  + '.tp-span-1 .td-readiness-dial{padding:3px 7px;gap:5px}'
  + '.tp-span-1 .dial-pct-label{font-size:10.5px}'
  + '.tp-span-1 .arc-pip-emoji{font-size:9.5px}'
  + '.tp-span-1 .arc-pip-bar{width:7px}'
  // Compact (1-Slot) radar telemetry: the default auto-fit/minmax(130px,1fr)
  // strip forces a 130px minimum per cell, so 4 cells overflow a narrow
  // 1-slot container and collide (user report). Pin it to a 2×2 grid like
  // the mockup's .mode-compact .td-telemetry-strip (trip_dialer_v2_mockup).
  + '.tp-span-1 .td-telemetry-strip{grid-template-columns:1fr 1fr;gap:6px}'
  + '.tp-span-1 .tele-cell{padding:5px 8px}'
  + '.tp-span-1 .tele-cell-title{font-size:10px}'
  + '.tp-span-1 .tele-cell-val{font-size:10.5px}'
  // Header "open the full view" control (the slot the span toggle held) is GONE
  // (user request), and its `.td-full-btn` rules went with it: the class had no
  // other consumer in the app, and a rule set with no element is a second place
  // to keep a button's geometry honest. The full panel is reached from the card
  // itself (`_wireCardInspectorClick`) and from the radar cells.
  // V2 Departure Window Ribbon (weather_shift): 12-hour rain-probability
  // sparkbar so the user can SEE the clear window instead of reading a
  // text diff. Bars are height-graded (rain %), the original start is
  // amber-ringed, the recommended start is neon green. Tapping a slot
  // re-targets the recommendation (mockup: selectRibbonHour).
  + '.tp-ribbon{display:flex;flex-direction:column;gap:5px;margin-top:6px;border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:7px 8px;background:rgba(0,0,0,0.28)}'
  + '.tp-ribbon-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:9px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-muted,#94a3b8)}'
  + '.tp-ribbon-head .tp-ribbon-delta{font-size:8.5px;color:var(--text-success,#34d399);text-transform:none;letter-spacing:0;font-weight:700}'
  + '.tp-ribbon-slots{display:flex;align-items:flex-end;gap:3px;padding-top:3px}'
  + '.tp-rslot{display:flex;flex-direction:column;align-items:center;gap:3px;flex:1;min-width:0;padding:0;border:none;background:transparent;cursor:pointer;font-family:inherit}'
  + '.tp-rslot:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;border-radius:4px}'
  + '.tp-rslot.is-past{opacity:0.35;cursor:not-allowed}'
  + '.tp-rslot-bar-wrap{width:100%;height:34px;display:flex;align-items:flex-end;justify-content:center;border-radius:4px;background:rgba(255,255,255,0.04);overflow:hidden}'
  + '.tp-rslot-bar{width:100%;min-height:4px;border-radius:3px 3px 0 0;background:rgba(6,182,212,0.55);transition:all 0.2s}'
  + '.tp-rslot-bar.rain-mid{background:rgba(245,158,11,0.7)}'
  + '.tp-rslot-bar.rain-high{background:rgba(239,68,68,0.8)}'
  + '.tp-rslot.is-orig .tp-rslot-bar-wrap{box-shadow:inset 0 0 0 1.5px var(--warning,#f59e0b)}'
  + '.tp-rslot.is-rec .tp-rslot-bar-wrap{box-shadow:inset 0 0 0 1.5px var(--success,#10b981);background:rgba(16,185,129,0.12)}'
  + '.tp-rslot.is-rec .tp-rslot-hour{color:var(--text-success,#34d399);font-weight:800}'
  + '.tp-rslot-hour{font-size:8px;font-weight:700;color:var(--text-muted,#64748b);font-family:var(--font-display,"Sora",sans-serif);line-height:1}'
  // V2 prep telemetry strip (trip_dialer_v2_mockup): 2x2 grid of metric
  // cells (Start Hour, Gear, Camp Wind, Emergency SOS). The grid ALWAYS
  // renders exactly 4 cells — when a plugin is off its slot is filled with an
  // always-available trip fact (Gear Packed → Duration, Camp Wind →
  // Distance), and when even that fact is missing the cell shows a neutral —
  // so the 2×2 never has a hole (user request).
  + '.tp-metrics.tp-metrics-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;align-items:stretch;padding:6px}'
  // An ODD number of cells happens when a plugin-gated cell is genuinely
  // omitted (Emergency SOS with travelHelper off): the last cell spans the row
  // so the 2×2 grid never shows an empty hole.
  + '.tp-metrics.tp-metrics-grid > .tp-metric-item:last-child:nth-child(odd){grid-column:1 / -1}'
  // V2 telemetry cells (mockup tele-cell): icon + title label LEFT, value
  // RIGHT, with is-warn / is-succ state coloring on the value.
  + '.tp-metrics-grid .tp-metric-item{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;padding:5px 8px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.07);border-radius:6px;min-width:0}'
  + '.tp-cell-lbl{display:flex;align-items:center;gap:5px;min-width:0;color:var(--text-secondary,#94a3b8);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tp-cell-lbl>span[aria-hidden="true"]{filter:grayscale(.85);opacity:.6}'
  + '.tp-cell-lbl>span[aria-hidden="true"] svg{display:block}'
  + '.tp-cell-val{font-family:var(--font-display,"Sora",sans-serif);font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap}'
  + '.tp-cell-val.is-warn{color:var(--text-warning,#fbbf24)}'
  + '.tp-cell-val.is-succ{color:var(--text-success,#34d399)}'
  // Live-conditions row (user request): the 🌤️ Conditions metric is a
  // regular tp-metric-item cell — its own full-width row BELOW the 4-cell
  // grid (mockup parity: the strip stays a clean 2×2, the conditions line
  // reads as the live strip). Still tappable → Forecast full panel. The
  // selector also neutralizes the legacy _forms.css button leak
  // (width:100%;padding:20px;margin-top) so the row stays in-flow.
  + '.tp-tracker-box > .tp-metric-item{display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;margin:0;padding:5px 8px;font-size:10px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.07);border-radius:6px;box-sizing:border-box;font-family:inherit;cursor:pointer;color:var(--text-secondary,#94a3b8);text-align:left}'
  + '.tp-tracker-box > .tp-metric-item:hover strong{color:var(--accent,#22d3ee)}'
  + '.tp-tracker-box > .tp-metric-item:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}'
  // "What's next?" hint inside the prep tracker (user request)
  // Color rule (task): this surface is about APP FLOW, not a plugin or a
  // hazard, so it stays color-neutral by default — a calm slate wash with no
  // strong accent. Only the hazard-review mode (tp-wn-warn: REVIEW HAZARDS &
  // CONTINUE) breaks neutrality, because that IS an important action.
  + '.tp-whats-next{display:flex;flex-direction:column;align-items:stretch;gap:8px;font-size:11px;font-weight:600;color:var(--text-secondary,#94a3b8);background:linear-gradient(135deg,rgba(148,163,184,0.05) 0%,rgba(255,255,255,0.02) 100%);border:1px solid rgba(148,163,184,0.20);border-left:3px solid rgba(148,163,184,0.45);border-radius:var(--radius-sm,8px);padding:7px 10px}'
  + '.tp-whats-next.tp-wn-warn{background:linear-gradient(135deg,rgba(245,158,11,0.09) 0%,rgba(0,0,0,0.3) 100%);border-color:rgba(245,158,11,0.35);border-left:3px solid var(--warning,#f59e0b)}'
  // tp-wn-succ (normal flow confirmations) is color-neutral — the app-flow
  // surface must not carry plugin or success color (task rule). Keeps the
  // faint slate left rail so the callout still has the same structural
  // language as the suggestion cards, just without a plugin/status hue.
  + '.tp-whats-next.tp-wn-succ{background:linear-gradient(135deg,rgba(148,163,184,0.05) 0%,rgba(255,255,255,0.02) 100%);border-color:rgba(148,163,184,0.20);border-left:3px solid rgba(148,163,184,0.45)}'
  // "What's next?" text is bold (user request); the action buttons always
  // render on their own row BELOW the text (right-aligned), and the
  // hazard-mode box stacks the red CTA as a full-width row instead.
  + '.tp-wn-left{display:flex;align-items:center;gap:6px;min-width:0;flex:1;font-weight:800}'
  + '.tp-wn-title{font-weight:800;color:var(--text-primary,#f8fafc);font-size:11px;text-transform:uppercase;letter-spacing:0.5px}'
  + '.tp-wn-msg{font-weight:600;color:var(--text-secondary,#94a3b8);line-height:1.4}'
  + '.tp-wn-actions{display:flex;align-items:center;justify-content:flex-end;gap:4px;flex-shrink:0;width:100%}'
  + '.tp-whats-next.tp-wn-stack{flex-direction:column;align-items:stretch}'
  + '.tp-wn-below{display:flex;width:100%}'
  + '.tp-wn-below .tp-btn-action{width:100%;justify-content:center}'
  // ONE BUTTON LANGUAGE WITH THE TRIP ROUTE'S FOOTER (user request 2026-12-08:
  // "unify style stroke svg and tint"). The route pane ends a live trip with
  // `.atf-sub-btn`: a neutral rgba surface whose only colour is a tinted 1em
  // `ul-ico-svg` stroke glyph. This card printed EMOJI inside filled pills, so
  // two surfaces offering Check In / Finish / Take a break on one screen read as
  // two systems. Same surface, same glyph, tint on the icon.
  + '.tp-wn-btn{min-height:44px;padding:7px 10px;border-radius:8px;font-family:inherit;font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:var(--text-secondary,#94a3b8);margin:0}'
  + '.tp-wn-btn:hover{background:rgba(255,255,255,0.1);color:#fff}'
  + '.tp-wn-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-wn-ico{display:inline-flex;align-items:center;flex:0 0 auto;color:#fbbf24}'
  + '.tp-wn-ico .ul-ico-svg{width:1em;height:1em;stroke:currentColor}'
  + '.tp-wn-btn--checkin .tp-wn-ico,.tp-wn-btn--confirm .tp-wn-ico,.tp-wn-btn--finish .tp-wn-ico,.tp-wn-btn--start .tp-wn-ico{color:#86efac}'
  // (The hazard-review press is deliberately NOT a .tp-wn-btn: it keeps the
  // app's filled red CTA, because a hazard review is not a routine next step.)
  // The RUNNING BREAK bar (audit 2026-11): the state the dial names has a press
  // of its own, so closing a pause never depends on a dismissible card.
  + '.tp-break-live{display:flex;align-items:center;gap:8px;justify-content:space-between;margin:8px 0 0;padding:7px 10px;border-radius:10px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35)}'
  + '.tp-break-live-ico{font-size:13px}'
  + '.tp-break-live-txt{flex:1 1 auto;min-width:0;font-size:11px;font-weight:700;color:var(--warning,#f59e0b)}'
  + '.tp-break-live-btn{flex:0 0 auto}'
  // Coarse pointers get the 44px floor the rest of the app asks for (AGENTS §5.2).
  + '@media (pointer:coarse){.tp-break-live-btn{min-height:44px;padding:0 16px}}'
  // Legacy / Test Compatibility selectors
  + '.tp-attention{border-color:rgba(245,158,11,0.36);background:rgba(245,158,11,0.07)}'
  // ── V2 Active Elevation Gradient Stepper (trip_dialer_v2_mockup §13) ──
  // Legacy elevation contour track removed with waypoint stepper replacement.
  + '.tp-live-metrics{margin-top:6px}'
  // ── Hazard shimmer (trip_dialer_v2_mockup §13): warn-severity cards and
  // their primary action carry a soft pulsing amber glow so hazards surface
  // at a glance without reading the copy. Reduced motion keeps the static
  // ring; the animation is purely decorative.
  // No hazard glow/shimmer: the amber border + left rule already carry the
  // severity, and a pulsing card is the opposite of the flat CTA treatment.
  + '@media (prefers-reduced-motion:reduce){.tp-btn-action,.tp-btn-ghost,.tp-help-btn{transition:none!important}}';

// ── Helpers ──────────────────────────────────────────────────────────────────

function detectLocale() {
  if (typeof window === 'undefined') return 'en';
  try {
    var s = window.localStorage && window.localStorage.getItem('td_locale');
    if (s === 'en' || s === 'es') return s;
  } catch (_) {}
  if (typeof navigator !== 'undefined' && navigator && navigator.language) {
    var l = String(navigator.language).slice(0, 2).toLowerCase();
    if (l === 'en' || l === 'es') return l;
  }
  return 'en';
}

function applyI18n(rootHtml, locale) {
  if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
  var out = rootHtml.replace(
    /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
    function (_m, tag, b, key, a, inner) {
      return '<' + tag + b + a + '>' + _t(locale, key, inner) + '</' + tag + '>';
    }
  );
  // data-i18n-aria-label / data-i18n-title attribute hooks (bridge parity).
  out = out.replace(/\s(data-i18n-(?:aria-label|title))="([^"]+)"/gi, function (m, attr, key) {
    var v = _t(locale, key, null);
    return (v != null && v !== key)
      ? ' ' + attr.replace(/^data-i18n-/, '') + '="' + v + '"'
      : m;
  });
  return out;
}

// Canonical flat-key lookup (mirrors lookupKey/applyI18nBridge in
// js/i18n-bridge.mjs): window.globalT (merged bridge dict) first, then the
// view-level window.i18nDict {en, es} entries, then the EN fallback. Dict
// values are plain text — no HTML — with {var} interpolation.
function _t(locale, key, fallback, vars) {
  var out = (fallback != null) ? fallback : key;
  try {
    if (typeof window !== 'undefined') {
      // Resolution order: the flat bridge dict (globalT) wins, then the
      // per-locale object dict (window.i18nDict) — a key present in only one
      // of the two sources must still resolve (see the matching note in
      // TripDialerFullWidget._t).
      var resolved = false;
      if (typeof window.globalT === 'function') {
        var g = window.globalT(key);
        if (typeof g === 'string' && g && g !== key) { out = g; resolved = true; }
      }
      if (!resolved && window.i18nDict && window.i18nDict[key]) {
        var entry = window.i18nDict[key];
        if (entry && typeof entry === 'object') {
          out = (entry[locale] || entry.en) || out;
        } else if (typeof entry === 'string') {
          out = entry;
        }
      }
    }
  } catch (_) {}
  if (vars && typeof out === 'string') {
    for (var vk in vars) {
      if (vars.hasOwnProperty(vk)) {
        out = out.split('{' + vk + '}').join(String(vars[vk]));
      }
    }
  }
  return out;
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function isPluginEnabled(pluginId) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      return !!window.globalIsPluginEnabled(pluginId);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('plugin_' + pluginId) !== 'false';
    }
  } catch (_) {}
  return true;
}

// Mirror the Active Trip hero confirm-weather CTA state so the "What's
// next?" briefing actions can never bypass or disagree with it (user
// request 2026-08): when the hero CTA is in its hazard-review mode
// (warn-red, "REVIEW HAZARDS & CONTINUE"), the widget must not offer a
// shortcut Start Trip, and its confirm action adopts the CTA's tint +
// wording. Primary signal is the AT view's own atHazardsNeedAcknowledgement
// (exposed on window); the hydrated CTA DOM is the exact-parity fallback
// (classList + .cta-label text).
// Weather advisories the user has not confirmed. The weather pillar used to
// answer a different question — "did the forecast load?" — so it went green
// the moment a payload arrived, even with HIGH/MED advisories still awaiting
// review, and the dialer claimed 100% Ready (user report 2026-09). The
// canonical rule is the Active Trip view's atWeatherStepSatisfied; read it
// rather than re-deriving a weaker one. Degrades to false when that view is
// not mounted, which is the pre-existing behaviour.
function dialerWeatherNeedsReview() {
  try {
    if (typeof window !== 'undefined' && typeof window.atWeatherStepSatisfied === 'function') {
      return !window.atWeatherStepSatisfied();
    }
  } catch (_) {}
  return false;
}

// A ticked-but-unconfirmed gear pack. `packedComplete` is set by the pack's own
// Confirm bar (globalFinishPacking), so "every box ticked" is not the same as
// "the pack is confirmed" — the pre-deploy hero already raises a gear caution
// for the difference. Canonical rule: atGearPackPending. Advisory only.
function dialerGearNeedsConfirm() {
  try {
    if (typeof window !== 'undefined' && typeof window.atGearPackPending === 'function') {
      return !!window.atGearPackPending();
    }
  } catch (_) {}
  return false;
}

// The pack's own Confirmed flag (packedComplete). A confirmed pack is settled
// even when some rows were left unticked, so the dialer must not keep it as an
// outstanding pillar over the user's sign-off (user report 2026-11: a confirmed
// 16-of-18 pack was reported as the top blocker on the dashboard).
function dialerGearConfirmed() {
  try {
    if (typeof window !== 'undefined' && typeof window.atGearPackConfirmed === 'function') {
      return !!window.atGearPackConfirmed();
    }
  } catch (_) {}
  return false;
}

function readCtaHazardMode() {
  var red = false;
  var label = '';
  // The AT view's atHazardsNeedAcknowledgement is the source of truth: it
  // reads the LIVE confirm state, which the AT view updates BEFORE it
  // dispatches at:confirm-state-changed. The DOM CTA below is re-hydrated
  // only AFTER that dispatch (atHydrateDeployBtn runs after
  // atSaveConfirmState), so OR-ing in a stale warn-red class here can flip
  // the dialer back into red mode right after the user acknowledged the
  // hazards (user report: dialer stuck on REVIEW ADVISORIES & CONTINUE
  // while the hero CTA already shows Start Trip). The DOM fallback only
  // applies when the AT view isn't mounted (function absent).
  var fnAvailable = false;
  try {
    if (typeof window !== 'undefined' && typeof window.atHazardsNeedAcknowledgement === 'function') {
      fnAvailable = true;
      red = !!window.atHazardsNeedAcknowledgement();
    }
  } catch (_) {}
  if (!fnAvailable) {
    try {
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        var cta = document.getElementById('at-confirm-weather-cta');
        if (cta) {
          // A satisfied briefing hides the CTA — a hidden CTA can never
          // re-arm the hazard gate.
          var hidden = !!(cta.style && String(cta.style.display) === 'none');
          if (!hidden) {
            var cls = cta.className != null ? String(cta.className) : '';
            if (cls.indexOf('warn-red') !== -1) red = true;
            if (red && typeof cta.querySelector === 'function') {
              var lblEl = cta.querySelector('.cta-label');
              var txt = lblEl && lblEl.textContent ? String(lblEl.textContent).trim() : '';
              if (txt) label = txt;
            }
          }
        }
      }
    } catch (_) {}
  }
  return { red: red, label: label };
}

// Freeze-severity parity with the Active Trip (WX_THRESH.COLD = 2°C in
// ActiveTripView.mjs): freezing conditions are a HIGH-severity red hazard
// there, so the dialer's freeze card must render red too and lead with the
// same Review hazard flow — never a plain OK while the AT shows red. The
// AT's atHasRedHazards (exposed on window when the AT view is mounted) is
// the exact-parity source of truth; the local ≤ 2°C mirror keeps the
// pre-AT / dashboard-adjacent mount honest (the freeze rule itself fires at
// ≤ 0°C, so in practice every freeze card is severe).
function isFreezeSevere(lowTemp) {
  try {
    if (typeof window !== 'undefined' && typeof window.atHasRedHazards === 'function') {
      if (!!window.atHasRedHazards()) return true;
    }
  } catch (_) { /* AT seam unavailable — local threshold below */ }
  return lowTemp != null && lowTemp <= 2; // mirrors WX_THRESH.COLD
}

// Rain-severity parity with the Active Trip (WX_THRESH.RAIN = 30 in
// ActiveTripView.mjs): a rain-probability ≥ 30% is a HIGH red hazard there,
// so the dialer's weather_shift card renders red and leads with the same
// Review hazard action when it fires. The rule itself only fires at > 30%,
// so in practice every rain card is severe.
function isRainSevere(rainPct) {
  try {
    if (typeof window !== 'undefined' && typeof window.atHasRedHazards === 'function') {
      if (!!window.atHasRedHazards()) return true;
    }
  } catch (_) { /* AT seam unavailable — local threshold below */ }
  return rainPct != null && rainPct >= 30; // mirrors WX_THRESH.RAIN
}

// Heat-severity parity with the Active Trip: the score/advisory model treats
// maxTemp ≥ 35°C as a RED heat hazard (ActiveTripView WX_THRESH passes COLD
// on feels-like; the score mirror penalizes maxTemp ≥ 35 as red) while the
// 30–34°C band stays amber. So the dialer heat card is red (Review Hazard)
// only at ≥ 35, keeping the amber Hydration layout for 30–34.
function isHeatSevere(maxTemp) {
  try {
    if (typeof window !== 'undefined' && typeof window.atHasRedHazards === 'function') {
      if (!!window.atHasRedHazards()) return true;
    }
  } catch (_) { /* AT seam unavailable — local threshold below */ }
  return maxTemp != null && maxTemp >= 35;
}

// ── Canonical trip-window grading (single source of truth) ──────────────
// The dialer's hazard cards read a whole-DAY extreme out of the forecast
// payload (day[0].peak / tempMax / day[0].cold / tempMin), but the Active
// Trip grades a hazard RED only when it falls INSIDE the trip's own window —
// window.WeatherHazards.applyTripWindowRule forces out-of-window hazards to
// YELLOW (user report: a 35°C afternoon peak headlined a red "High Heat
// Alert" for a 06:00–08:30 quick loop while the Active Trip showed the same
// day as a MED / after-trip warning). These helpers reuse the canonical
// window + rule so the two surfaces can never disagree.
function dialerTripWindow(draft) {
  try {
    var wh = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
    if (!wh || typeof wh.tripWindowFromDraft !== 'function') return null;
    return wh.tripWindowFromDraft(draft) || null;
  } catch (_) { return null; }
}

// Whole-payload extreme of a numeric hourly field ('temp' etc.) across
// wData.days, with the slot's epoch ms so the canonical rule can place it in
// (or outside) the trip window. mode 'max' (heat) | 'min' (freeze). Reads the
// same shapes as rainAtStart: real service hourly[i].slot.*, legacy hourly[i].*.
function dialerHourlyPeak(wData, field, mode) {
  var best = null;
  try {
    if (!wData || !Array.isArray(wData.days)) return null;
    for (var d = 0; d < wData.days.length; d++) {
      var day = wData.days[d];
      if (!day || !Array.isArray(day.hourly)) continue;
      for (var i = 0; i < day.hourly.length; i++) {
        var h = day.hourly[i];
        if (!h) continue;
        var s = (h.slot && typeof h.slot === 'object') ? h.slot : h;
        var v = (typeof s[field] === 'number') ? s[field] : ((typeof h[field] === 'number') ? h[field] : null);
        if (v == null) continue;
        if (best && (mode === 'min' ? v >= best.value : v <= best.value)) continue;
        var dt = (typeof h.dt === 'number') ? h.dt * 1000
          : ((typeof s.dt === 'number') ? s.dt * 1000 : null);
        best = { value: v, whenMs: dt };
      }
    }
  } catch (_) { return null; }
  return best;
}

// Canonical display grade for a day-extreme hazard: a severe (red) hazard
// stays red only when its peak hour resolves INSIDE the trip window;
// out-of-window peaks downgrade to yellow and carry the canonical
// "outside your trip" note. Falls back to the caller's own severity whenever
// the bridge / window / peak time is unavailable — never fabricates a
// downgrade (or an upgrade) it cannot justify from the forecast.
function dialerWindowGradedSeverity(draft, whenMs, severe) {
  if (!severe) return { severe: false, outsideTrip: false, noteHtml: '' };
  try {
    var wh = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
    var win = dialerTripWindow(draft);
    if (!wh || !win || whenMs == null || typeof wh.applyTripWindowRule !== 'function') {
      return { severe: true, outsideTrip: false, noteHtml: '' };
    }
    var rule = wh.applyTripWindowRule({ severity: 'red', whenMs: whenMs }, win);
    if (!rule.outsideTrip) return { severe: rule.displaySeverity === 'red', outsideTrip: false, noteHtml: '' };
    var note = (typeof wh.outsideTripNote === 'function')
      ? String(wh.outsideTripNote({ whenMs: whenMs }, win) || '') : '';
    return {
      severe: false, outsideTrip: true,
      noteHtml: note ? ' <span class="tp-sug-out">' + _esc(note) + '</span>' : ''
    };
  } catch (_) { return { severe: true, outsideTrip: false, noteHtml: '' }; }
}

// Open the Active Trip's canonical serious-hazard review dialog
// (atReviewHazards — the same one the hero CTA opens), falling back to the
// Forecast panel when the AT view isn't mounted. Shared by the red freeze /
// rain / heat cards so all severe hazards route to the identical
// review + acknowledgment flow (user request).
function openHazardReview(slotEl, props, dismissRule) {
  dismissSuggestionId(dismissRule);
  try {
    if (typeof window !== 'undefined' && typeof window.atReviewHazards === 'function') {
      window.atReviewHazards();
      mountTripDialerWidget(slotEl, props);
      return;
    }
  } catch (_) { /* AT seam unavailable — Forecast fallback below */ }
  if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
    try { window.globalOpenWidgetFullPanel('Forecast'); } catch (_) {}
  }
  mountTripDialerWidget(slotEl, props);
}

// Open the MAP as the trip's own READ-ONLY route viewer.
//
// On trail the map is something to READ (user rule: "if active trip we need to
// show the mapview in view mode only"), and the seam that owns that decision is
// ActiveTripView's globalOpenActiveTripMap — the same one the deployed rail's
// Map tab runs. It assembles the trip's route and mounts the canonical map
// VIEW-ONLY. The generic full-panel map is the PRE-BOOT fallback only: it opens
// an EMPTY EDITABLE canvas, which is the wrong surface mid-trip (an editable
// route canvas invites accidental edits on a trip record that is not a draft).
// Mirrors openHazardReview: prefer the AT seam, keep the generic panel behind it.
function openOnTrailMap() {
  if (typeof window === 'undefined') return false;
  // THE MAP IS THE SAVED ROUTES PLUGIN'S SURFACE. With that plugin disabled
  // the Map full-panel seam mounts nothing, so the behind-pace
  // card's "Review Route" press did nothing at all (user report 2026-11:
  // "the Review Route won't show if the saved routes plugin is disabled").
  // The route still has a home that never depends on the map: the planner,
  // which owns the draft the route lives in. Map when it exists, planner when
  // it does not — never a dead press.
  var mapOn = true;
  try { mapOn = isPluginEnabled('map'); } catch (_) { mapOn = true; }
  var deployed = false;
  try {
    deployed = !!(window.globalShellMode && window.globalShellMode.currentMode === 'deployed');
  } catch (_) { deployed = false; }
  if (deployed && mapOn && typeof window.globalOpenActiveTripMap === 'function') {
    try { window.globalOpenActiveTripMap(); return true; } catch (_) { /* fall through */ }
  }
  if (mapOn && typeof window.globalOpenWidgetFullPanel === 'function') {
    try { window.globalOpenWidgetFullPanel('Map'); return true; } catch (_) { /* best-effort */ }
  }
  try {
    if (typeof openTripDesigner === 'function') {
      openTripDesigner();
      return true;
    }
  } catch (_) { /* planner seam unavailable — report nothing opened */ }
  return false;
}

// The BASE of a plan-derived row name: "Water Carry 2.7L" → "water carry",
// "Electrolyte Tabs x5" → "electrolyte tabs", "Agua para llevar 1.0L" →
// "agua para llevar". Localized names are filtered in the locale they were
// written in, so no English vocabulary lives here.
function _gearRowBase(name) {
  return String(name == null ? '' : name)
    .replace(/\s+\d+(?:[.,]\d+)?\s*(?:L|kg|g)?\s*$/i, '')
    .replace(/\s+x\d+\s*$/i, '')
    .trim()
    .toLowerCase();
}

// The hydration rows to LEAVE OUT of the gear suggestion while the Hydration &
// Nutrition plugin is off, or null when it is on.
//
// The pack already stands its derived Water Carry / Electrolyte Tabs rows down
// (GearPackWidget `_gpHydRows`), but this suggestion reads the STORED checklist,
// so a row an earlier session wrote outlived the switch: the card named "Water
// Carry 0.7L, Electrolyte Tabs x2" over a plugin the user had turned off (user
// report 2026-11). The bridge's `hydrationRowNames()` is the engine's own list,
// so the exclusion cannot drift from the rows the pack would have drawn.
function _hydrationRowBasesWhenOff() {
  try {
    if (isPluginEnabled('hydrationNutrition')) return null;
    var bridge = (typeof window !== 'undefined' && window.gearPackChecklistProgress) || null;
    var names = bridge && typeof bridge.hydrationRowNames === 'function'
      ? (bridge.hydrationRowNames() || [])
      : [];
    var set = {};
    for (var i = 0; i < names.length; i++) {
      var base = _gearRowBase(names[i]);
      if (base) set[base] = true;
    }
    return set;
  } catch (_) { return null; }
}

// Returns the checklist pair AND the NAMES of the rows still unpacked
// (`unpacked`), because a count alone is unactionable: the gear suggestion read
// "3 items remaining in checklist" beside a 15-row pack and the user could not
// tell which three it meant (report 2026-11: "we don't know what those 3 items
// are … it is a blind pack all"). Names come from the SAME read as the count, so
// the sentence can never cite a number the list below it does not hold.
function readGearChecklist() {
  // THE PACK'S OWN ANSWER FIRST. A raw `td_gear_checklist` read only sees rows
  // that HAVE a checklist entry; the rows the active plan draws — and every
  // recommendation-mode row, which lives on the plan until it is ticked — are
  // not in that map, so the card read "1 of 1 left to pack: Headlamp" beside a
  // pack holding more (user report: "this is not detecting the items added to
  // the gear checklist"). `window.gearPackChecklistProgress` is the owner's
  // count over the list the pack DREW, and its `unpacked` names come from the
  // same scan, so the count and the names cannot disagree. The stored-checklist
  // read below stays as the fallback for a document with no pack bridge yet
  // (early boot, or a harness that loads this widget without GearPackWidget).
  try {
    var seam = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (typeof seam === 'function') {
      var p = seam();
      if (p && typeof p.total === 'number') {
        var bridgePacked = Number(p.packed) || 0;
        var bridgeTotal = Number(p.total) || 0;
        var bridgeNames = Array.isArray(p.unpacked) ? p.unpacked.slice() : [];
        // THE BRIDGE PATH NEEDS THE SAME EXCLUSION as the stored-checklist
        // fallback below. The pack counts a checklist entry its own list no
        // longer DRAWS (it appends those "checklist entries the universe no
        // longer lists" to keep a user's own row visible), and the hydration
        // rows are exactly that once the plugin is off — the pack stands them
        // down, the stored keys remain, so the bridge hands this card "2 of 2
        // left to pack: Water Carry 2.7L, Electrolyte Tabs x5" (user report
        // 2026-11). The earlier fix only filtered the fallback, and the test's
        // bridge returned nothing, so the production path stayed uncovered.
        // A dropped NAME is a dropped unit of the total; `packed` is never
        // reduced, so the pair cannot invert.
        var offRows = _hydrationRowBasesWhenOff();
        if (offRows) {
          var kept = [];
          for (var bi = 0; bi < bridgeNames.length; bi++) {
            if (!offRows[_gearRowBase(bridgeNames[bi])]) kept.push(bridgeNames[bi]);
          }
          bridgeTotal = Math.max(bridgePacked, bridgeTotal - (bridgeNames.length - kept.length));
          bridgeNames = kept;
        }
        return { packed: bridgePacked, total: bridgeTotal, unpacked: bridgeNames };
      }
    }
  } catch (_) { /* no bridge answer: the stored checklist is the fallback */ }
  if (typeof window === 'undefined' || !window.localStorage) return { packed: 0, total: 0, unpacked: [] };
  try {
    var raw = window.localStorage.getItem('td_gear_checklist');
    if (!raw) return { packed: 0, total: 0, unpacked: [] };
    var data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return { packed: 0, total: 0, unpacked: [] };
    var blockedBases = _hydrationRowBasesWhenOff();
    var packed = 0;
    var unpacked = [];
    if (Array.isArray(data)) {
      data = data.filter(function (entry) {
        var nm = entry && typeof entry === 'object'
          ? (entry.name || entry.item || entry._name)
          : entry;
        return !(blockedBases && blockedBases[_gearRowBase(nm)]);
      });
      for (var i = 0; i < data.length; i++) {
        var entry = data[i];
        if (entry && typeof entry === 'object') {
          if (entry.packed) packed++;
          else {
            var entryName = String(entry.name || entry.item || entry._name || '').trim();
            if (entryName) unpacked.push(entryName);
          }
        }
        else if (entry) { packed++; }
      }
      return { packed: packed, total: data.length, unpacked: unpacked };
    }
    var keys = Object.keys(data);
    var visible = 0;
    for (var k = 0; k < keys.length; k++) {
      if (blockedBases && blockedBases[_gearRowBase(keys[k])]) continue;
      visible++;
      if (data[keys[k]]) packed++;
      else unpacked.push(keys[k]);
    }
    keys = { length: visible };
    return { packed: packed, total: keys.length, unpacked: unpacked };
  } catch (_) { return { packed: 0, total: 0, unpacked: [] }; }
}

// Mark every row of the pack packed, THROUGH THE OWNER (changed 2026-09-29; bulk
// seam added 2026-10-10). This widget is window-attached by contract: it carries
// NO `import` statements (a test in its own suite enforces that, and the include
// pipeline strips ESM if one appears), so it reaches the pack's writer through
// the ALREADY-ALLOWLISTED `window.gearPackChecklistProgress` bridge rather than
// a new global.
//
// The BULK seam is `gearPackChecklistProgress.packAll()` — the pack's own
// `packAll` mutation over the rows the pack LIST draws: the checklist plus the
// plan-derived consumables (Water Carry / Food Rations / Electrolyte Tabs) that
// the hydration engine adds to the list. Reading `td_gear_checklist` and marking
// each key (what this function used to do) could only reach the checklist, so
// the three derived rows — which are NOT in it until they are packed — stayed
// unpacked behind a button that says "Pack All" (user report: it "doesn't
// include the consumables added automatically due to the hydration widget").
// The bridge returns the Core seam's own result, and `null` when there is no
// row to pack at all, so callers never claim a pack that did not happen.
//
// The per-name loop below stays as the FALLBACK for a document where the pack's
// bridge has not been published yet (an isolated harness, or an early boot
// before GearPackWidget's module block runs): it heals the legacy array shape to
// the canonical { name: true } map (the same rule GearPackCore applies) and
// writes through `setPacked` — the Core seam's `set` primitive, which sets the
// packed flag WITHOUT flipping it (a bulk "mark these packed" that toggled would
// UNPACK rows it was applied to twice), keeps the used-state and the ghost map
// in step, and announces `td:gear-closet-changed`, which is what GearPackCore
// turns into the confirmation invalidation.
function markAllGearPacked() {
  try {
    if (typeof window === 'undefined') return false;
    var bridgeEarly = window.gearPackChecklistProgress || null;
    if (bridgeEarly && typeof bridgeEarly.packAll === 'function') {
      var bulk = null;
      try { bulk = bridgeEarly.packAll(); } catch (_) { bulk = null; }
      return !!(bulk && (bulk.changed || bulk.count > 0));
    }
    if (!window.localStorage) return false;
    var raw = window.localStorage.getItem('td_gear_checklist');
    if (!raw) return false;
    var parsed = JSON.parse(raw);
    var next = {};
    if (Array.isArray(parsed)) {
      for (var i = 0; i < parsed.length; i++) {
        var entry = parsed[i];
        if (!entry) continue;
        if (typeof entry === 'object') {
          var nm = entry.name || entry.item || entry._name;
          if (nm) next[String(nm)] = true;
        } else {
          next[String(entry)] = true;
        }
      }
    } else if (parsed && typeof parsed === 'object') {
      var keys = Object.keys(parsed);
      for (var k = 0; k < keys.length; k++) next[keys[k]] = true;
    } else {
      return false;
    }
    var names = Object.keys(next);
    if (!names.length) return false;
    // No raw fallback on purpose. If the bridge has not been published yet there
    // is no pack to claim, and a raw write here is exactly the second author of
    // the key shape this function used to be; returning false keeps the caller
    // honest (it will not toast a pack that did not happen).
    var bridge = (typeof window !== 'undefined' && window.gearPackChecklistProgress) || null;
    if (!bridge || typeof bridge.setPacked !== 'function') return false;
    var packedAny = false;
    for (var mi = 0; mi < names.length; mi++) {
      try {
        var res = bridge.setPacked(names[mi]);
        if (res && res.changed) packedAny = true;
      } catch (_) {}
    }
    return packedAny;
  } catch (_) { return false; }
}

function readPendingPriorityNotes() {
  try {
    var list = [];
    if (typeof window !== 'undefined' && window.TripDialedStorage &&
        typeof window.TripDialedStorage.get === 'function') {
      var v = window.TripDialedStorage.get('td_notes', []);
      if (Array.isArray(v)) list = v;
    }
    if (list.length === 0 && typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_notes');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed;
      }
    }
    var high = 0;
    var medium = 0;
    for (var i = 0; i < list.length; i++) {
      var note = list[i];
      if (note && !note.done) {
        var prio = String(note.priority || 'medium').toLowerCase();
        if (prio === 'high') high++;
        else if (prio === 'medium') medium++;
      }
    }
    return { high: high, medium: medium, total: high + medium };
  } catch (_) { return { high: 0, medium: 0, total: 0 }; }
}

function readHomeBaseName() {
  try {
    var loc = window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function'
      ? window.globalLocationStore.getHomeLocationFlat()
      : null;
    if (loc && loc.name) return String(loc.name).trim();
  } catch (_) {}
  try {
    var name = window.localStorage && window.localStorage.getItem('user_location_name');
    if (name && String(name).trim()) return String(name).trim();
  } catch (_) {}
  return '';
}

function daysUntil(iso) {
  if (!iso) return null;
  try {
    // Draft timestamps are local wall-clock values. Normalize consistently
    // with the designer instead of treating date-only values as UTC.
    var text = String(iso);
    var isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
    var ms = isDateOnly ? new Date(text + 'T00:00:00').getTime() : Date.parse(text);
    if (isNaN(ms)) return null;
    // CALENDAR days, in LOCAL time — the metric answers "which DAY does this
    // trip start on?", so it must not round an hour delta. The designer's
    // TOMORROW chip writes tomorrow at 08:00 (see js/views/trip-designer/
    // starting.mjs): measured at 20:00 tonight that is 12 hours away, and
    // Math.round(hours / 24) called it 0 — the Start Hour cell read "Today"
    // for a trip that starts tomorrow (user report).
    //
    // Midnight-to-midnight also makes the count exact across a DST boundary,
    // where a plain /86400000 is off by an hour and the rounding can flip the
    // answer. A start later TODAY is still 0 ("Today", the pinned contract:
    // "it says ⏰ 1d left when actually Start time passed"), and a past day
    // still returns 0 — the start-passed branch owns that copy.
    var start = new Date(ms);
    var now = new Date();
    var startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var days = Math.round((startDay - today) / 86400000);
    return days > 0 ? days : 0;
  } catch (_) { return null; }
}

// Emergency contact (td_user_profile → emergencyName/emergencyPhone) — the
// canonical SOS channel also read by the hero SOS chip and the AT widget.
function readEmergencyContact() {
  if (typeof window === 'undefined' || !window.localStorage) return { name: '', phone: '' };
  try {
    var raw = window.localStorage.getItem('td_user_profile');
    if (raw) {
      var parsed = JSON.parse(raw) || {};
      return {
        name: String(parsed.emergencyName || '').trim(),
        phone: String(parsed.emergencyPhone || '').trim()
      };
    }
  } catch (_) {}
  return { name: '', phone: '' };
}

// Raw crew member array (humans `type:'explorer'` + pets `type:'partner'`,
// the CrewPanel convention). appDataStore preferred, localStorage fallback.
// Inactive members (`isActive === false`) are excluded.
function readCrewMembers() {
  var members = null;
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getCrewMembers === 'function') {
      var m = window.appDataStore.getCrewMembers();
      if (Array.isArray(m)) members = m;
    }
  } catch (_) {}
  if (!members && typeof window !== 'undefined' && window.localStorage) {
    try {
      var list = [];
      ['crew_explorers_list', 'crew_partners_list'].forEach(function (key) {
        var raw = window.localStorage.getItem(key);
        var parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) list = list.concat(parsed);
      });
      members = list;
    } catch (_) {}
  }
  if (!Array.isArray(members)) return [];
  var active = [];
  for (var i = 0; i < members.length; i++) {
    var cm = members[i];
    if (cm && cm.isActive !== false) active.push(cm);
  }
  return active;
}

// Active human crew members (pets `type:'partner'` excluded).
function readActiveHumans() {
  var out = [];
  var members = readCrewMembers();
  for (var i = 0; i < members.length; i++) {
    if (members[i].type !== 'partner') out.push(members[i]);
  }
  return out;
}

// Active pet (trail-partner) crew members — the `type:'partner'` convention
// shared with CrewPanel and the HydrationTracker (pet-aware hydration).
function readActivePets() {
  var out = [];
  var members = readCrewMembers();
  for (var i = 0; i < members.length; i++) {
    if (members[i].type === 'partner') out.push(members[i]);
  }
  return out;
}

// Active human crew count (partners/pets excluded). Mirrors the canonical
// atComputeTripScore semantics: crewCount = 1 (the user) unless active human
// members are configured. Solo trip ⇒ 1.
function readCrewCount() {
  var humans = readActiveHumans().length;
  return humans > 0 ? humans : 1;
}

// ── Dismissal persistence ──────────────────────────────────────────────────
// D13: `td_guide_dismissed_suggestions` (trip-bound) and
// `td_guide_dashboard_dismissed` (app-level) are two stores on purpose — the
// dashboard's trip-agnostic state must not be invalidated by the Active Trip's
// trip fingerprint (spec §12.5). Only the ACCESSORS are shared, and they now
// live in trip-dialer-facts.mjs with the full widget's copies deleted: these
// were byte-identical duplicates, so a change to the store's shape had to land
// twice. The keys themselves stay exactly as they were.


// ── Dashboard-surface data readers (spec §12.2 — all read-only, defensive) ──
// Each returns a primitive (count/boolean/string) or null; a missing store,
// disabled plugin, or unavailable service yields the neutral value so the
// corresponding rule stays silent (never fabricates a measurement).
function readGearItemCount() {
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getGearCount === 'function') {
      var c = window.appDataStore.getGearCount();
      if (typeof c === 'number') return c;
    }
  } catch (_) {}
  // PR-SEP-9 (D12): the closet store's own count(), so BOTH dialers resolve this
  // fact through the same ordered chain — canonical seam, then store, then the
  // one key that exists. The two readers used to disagree here.
  try {
    if (typeof window !== 'undefined' && window.gearClosetStore &&
        typeof window.gearClosetStore.count === 'function') {
      var n = window.gearClosetStore.count();
      if (typeof n === 'number') return n;
    }
  } catch (_) {}
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    var raw = window.localStorage.getItem('td_gear_closet');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.length;
      if (parsed && typeof parsed === 'object') return Object.keys(parsed).length;
    }
  } catch (_) {}
  return 0;
}

function readFavouritesCount() {
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getFavourites === 'function') {
      var f = window.appDataStore.getFavourites();
      if (Array.isArray(f)) return f.length;
    }
  } catch (_) {}
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    var raw = window.localStorage.getItem('td_favourite_places');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.length;
    }
  } catch (_) {}
  return 0;
}

function readSavedRoutesCount() {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    var raw = window.localStorage.getItem('td_saved_routes');
    if (!raw) return 0;
    var parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.length;
    if (parsed && typeof parsed === 'object') return Object.keys(parsed).length;
  } catch (_) {}
  return 0;
}

// Dashboard radar telemetry: saved-route count + summed distance (km) from
// td_saved_routes (each route: { distance, ... } — SavedRoutesPanel
// contract). { count: 0, km: 0 } when absent or malformed.
function readSavedRoutesSummary() {
  var out = { count: 0, km: 0 };
  if (typeof window === 'undefined' || !window.localStorage) return out;
  try {
    var raw = window.localStorage.getItem('td_saved_routes');
    if (!raw) return out;
    var parsed = JSON.parse(raw);
    var list = Array.isArray(parsed) ? parsed
      : (parsed && typeof parsed === 'object' ? Object.keys(parsed).map(function (k) { return parsed[k]; }) : []);
    out.count = list.length;
    for (var i = 0; i < list.length; i++) {
      var d = Number(list[i] && list[i].distance);
      if (isFinite(d) && d > 0) out.km += d;
    }
    out.km = Math.round(out.km * 10) / 10;
  } catch (_) {}
  return out;
}

function readHomeLocation() {
  try {
    var loc = window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function'
      ? window.globalLocationStore.getHomeLocationFlat()
      : null;
    if (loc && loc.lat != null) {
      return {
        name: loc.name || '',
        lat: Number(loc.lat),
        lon: Number(loc.lon != null ? loc.lon : loc.lng)
      };
    }
  } catch (_) {}
  return null;
}

function isDefaultHomeLocation(loc) {
  if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) return false;
  var nearDefault = Math.abs(loc.lat - 51.5074) < 0.02 && Math.abs(loc.lon - (-0.1278)) < 0.02;
  if (!nearDefault) return false;
  var name = String(loc.name || '').toLowerCase();
  return !name || name.indexOf('london') !== -1;
}

// Profile completeness (profile_incomplete rule): reports whether the user
// has no profile NAME to show and/or no AVATAR/photo. The name is only
// flagged as missing when there is genuinely no name anywhere — the explicit
// td_user_profile.name (Profile panel save) or the server displayName. This
// deliberately avoids comparing against the email prefix: a user named
// 'alex' with alex@email.com legitimately set their name (no false
// positive). The avatar gap is the common case — no account gets a photo by
// default, so the suggestion is how the dashboard nudges profile
// completion.
function readProfileIncomplete() {
  var out = { noName: false, noAvatar: false };
  try {
    var id = (typeof window !== 'undefined') ? window.__userIdentity : null;
    var prof = null;
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_user_profile');
      if (raw) prof = JSON.parse(raw) || null;
    } catch (_) {}
    var explicitName = (prof && prof.name && String(prof.name).trim()) || '';
    var serverName = (id && (id.displayName || id.name)) || '';
    out.noName = !explicitName && !serverName;
    var avatarUrl = (prof && prof.avatarUrl) || (id && (id.avatarUrl || id.photoURL || id.photo)) || '';
    out.noAvatar = !avatarUrl;
  } catch (_) {}
  return out;
}

// How many trips the user has actually completed.
//
// This used to read `td_trip_history` and fall back to
// `window.lastApiResult.trips`. NEITHER IS EVER WRITTEN: `td_trip_history` is
// a dead key (grep finds this read and no writer), and no producer sets
// `lastApiResult.trips`. So the cell asserted "No trips" for users who have
// completed trips (user report), and it read as a WARNING (`is-warn`) rather
// than as missing data.
//
// The real trip history lives under the SAME key cascade every other stats
// surface already reads — UserStatsRepository, StatsPanel,
// AchievementRepository and AchievementsPanel all list these five in this
// order and take the first non-empty array:
//
//   trip_dialed_pastLogs_cache, mission_history_logs, td_trips,
//   td_trip_logs, td_past_trips
//
// The cell prefers the in-memory repository (UserStatsRepository, the owner
// `globalGetDashboardHeroStats()` already delegates to, so the radar and the
// dashboard hero cannot disagree about the same number) and falls back to
// that cascade. Every layer is defensive: a missing repo or unparseable JSON
// degrades to the next layer, and never throws.
var TRIP_HISTORY_KEYS = [
  'trip_dialed_pastLogs_cache',
  'mission_history_logs',
  'td_trips',
  'td_trip_logs',
  'td_past_trips',
];
function readTripCount() {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  // 1. The owner. Reads the in-memory TripLogsRepository, then its own
  //    `td_user_stats` cache, then the array cascade itself.
  try {
    var repo = window.UserStatsRepository;
    if (repo && typeof repo.get === 'function') {
      var stats = repo.get();
      if (stats && typeof stats.tripsCount === 'number' && stats.tripsCount > 0) {
        return stats.tripsCount;
      }
    }
  } catch (_) {}
  // 2. The localStorage cascade, in the canonical order.
  try {
    for (var ki = 0; ki < TRIP_HISTORY_KEYS.length; ki++) {
      var raw = window.localStorage.getItem(TRIP_HISTORY_KEYS[ki]);
      if (!raw) continue;
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed.length;
      // A {logs:[…]} / {trips:[…]} wrapper is written by the journal surfaces;
      // count the inner array rather than reporting 0 for a populated history.
      if (parsed && typeof parsed === 'object') {
        var inner = parsed.logs || parsed.trips;
        if (Array.isArray(inner) && inner.length > 0) return inner.length;
      }
    }
  } catch (_) {}
  return 0;
}

// Disabled toggleable plugins (discovery rule): reads the generated plugin
// catalogue (window.pluginList, built from fixtures/plugin-surfaces.json5 via
// build-plugin-catalog.mjs) and returns the entries the user has switched
// off. EVERY location:'plugin' entry is a real user-facing plugin — isCard
// only controls whether the Plugins manager renders a toggle CARD, it does
// NOT mean the plugin is hidden/non-toggleable — so only developer-only and
// system/settings entries are skipped (user report: Gear Manager was off but
// never suggested, leaving the dashboard dialer looking "out of ideas").
// Purely defensive: no catalogue on window → [] → rule stays silent.
function readDisabledToggleablePlugins() {
  var out = [];
  if (typeof window === 'undefined' || !Array.isArray(window.pluginList)) return out;
  try {
    for (var i = 0; i < window.pluginList.length; i++) {
      var p = window.pluginList[i] || {};
      if (p.isDeveloper || p.location !== 'plugin') continue;
      if (!isPluginEnabled(p.id)) {
        out.push({ id: p.id, label: p.shortLabel || p.label || p.id, icon: p.icon || '🔌' });
      }
    }
  } catch (_) {}
  return out;
}

// Trip fingerprint recorded alongside the dismissal list. The dismissal list
// is a flat, trip-agnostic array, so a FRESH mount (page reload, canvas
// remount, new tab) has no in-memory baseline and would otherwise inherit the
// previous trip's dismissals. The persisted fingerprint below is the source
// of truth for which trip the dismissals belong to: whenever the current
// trip's identity differs from the recorded one — a new trip or a significant
// change to origin/destination/start date/duration/activity — the suggestions
// reset for the new trip (user request 2026-08).
function readDismissalsTripKey() {
  if (typeof window === 'undefined' || !window.localStorage) return '';
  try {
    return String(window.localStorage.getItem('td_guide_dismissals_trip_key') || '');
  } catch (_) { return ''; }
}

function writeDismissalsTripKey(key) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (key) window.localStorage.setItem('td_guide_dismissals_trip_key', key);
    else window.localStorage.removeItem('td_guide_dismissals_trip_key');
  } catch (_) {}
}

// Missing-API-key (api_key_missing rule): a key-requiring plugin (weather,
// celestial, geolocation, map) is enabled but its provider key is NOT
// configured — the canonical seams are window.__apiKeyStatus (status-only
// DTO) + window.PluginKeyAvailability.computeStatus(). Falls closed: if
// neither seam exists (early boot / tests without the fixture) returns false
// so the rule stays silent rather than nagging someone who can't act on it.
function readMissingApiKeyPlugin() {
  try {
    if (typeof window === 'undefined') return null;
    var PKA = window.PluginKeyAvailability;
    if (PKA && typeof PKA.computeStatus === 'function') {
      var mappedVisible = ['weather', 'celestial', 'map'];
      for (var i = 0; i < mappedVisible.length; i++) {
        var id = mappedVisible[i];
        if (!isPluginEnabled(id)) continue;
        try {
          var st = PKA.computeStatus(id);
          if (st && st.available === false) {
            return { id: id, keyName: st.keyName || id };
          }
        } catch (_) {}
      }
      return null;
    }
    // Fallback: raw status DTO only (no PKA module loaded yet).
    var statusMap = window.__apiKeyStatus || {};
    if (Object.keys(statusMap).length === 0) return null;
    var list = ['openweather', 'nasa', 'openrouteservice'];
    for (var k = 0; k < list.length; k++) {
      var key = list[k];
      var entry = statusMap[key];
      if (entry && entry.configured === false) {
        return { id: key === 'openweather' ? 'weather' : key, keyName: key };
      }
    }
  } catch (_) {}
  return null;
}

// Appearance untouched (appearance_personalize rule): the user has never
// customized the theme/tint/backdrop. Reads the SAME keys the ColorTint
// panel persists (through the getThemePrefKey seam when available). A
// non-default tint or any backdrop mode/custom color means it has been
// touched → the onboarding nudge stays silent.
function readAppearanceUntouched() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    var pick = function (k) {
      return window.localStorage.getItem(k);
    };
    var key = function (k) {
      return (typeof window.getThemePrefKey === 'function') ? window.getThemePrefKey(k) : k;
    };
    var tint = (function () { try { return pick(key('pref_color_tint')) || 'default'; } catch (_) { return 'default'; } })();
    var backdrop = (function () { try { return pick(key('pref_backdrop_mode')) || ''; } catch (_) { return ''; } })();
    var custom = (function () { try { return pick(key('pref_backdrop_custom_color')) || ''; } catch (_) { return ''; } })();
    if (tint !== 'default' && tint !== 'todos') return false;
    if (backdrop && backdrop !== 'none' && backdrop !== 'default') return false;
    if (custom) return false;
    return true;
  } catch (_) { return false; }
}

function dismissedCount() {
  return readDismissed().length;
}

// ── Trip state derivation (canonical seam first, legacy flags fallback) ──
// Mirrors atDeriveTripState: 'pre-deploy' | 'active' | 'complete' → widget state
// 'prep' | 'active' | 'wrap'. No draft → 'idle'.
// The user's own START stamp. The deploy press writes `mission_deployed_at`
// (into the confirm state and/or the raw key); the scheduled hour is a plan,
// not an action. Returns 0 when no start was ever recorded.
function readStartStampMs() {
  var parse = function (v) {
    if (!v) return 0;
    try {
      if (typeof window !== 'undefined' && typeof window.atParseDeployStamp === 'function') {
        var n = window.atParseDeployStamp(v);
        if (n) return n;
      }
    } catch (_) {}
    var d = Date.parse(v);
    return isNaN(d) ? 0 : d;
  };
  try {
    if (typeof window === 'undefined') return 0;
    if (typeof window.atLoadConfirmState === 'function') {
      var cs = window.atLoadConfirmState();
      var fromState = parse(cs && cs.mission_deployed_at);
      if (fromState) return fromState;
    }
    return parse(window.localStorage && window.localStorage.getItem('mission_deployed_at'));
  } catch (_) { return 0; }
}

function detectPhase(draft) {
  if (!draft) return 'idle';
  // STARTED BY THE USER IS THE TRIGGER (user request 2026-11: "this is again not
  // able to detect that we are 'on trail' mode … it should do it when the user
  // Starts the trip (hence on trail mode)").
  //
  // The state machine flips to 'active' on deploy, and that press IS the
  // reader's Start — it writes `mission_deployed_at`. So an active state that
  // carries a start stamp is ON TRAIL even when the scheduled hour is still a
  // few minutes ahead (starting early is normal, and the Start Trip button
  // must not come back after it was used).
  //
  // The departure-ahead demotion this used to apply unconditionally survives
  // for an active state with NO start stamp — a lock the clock put there, never
  // one the reader chose — where "On Trail" would be a claim about a trip
  // nobody has left for. An absent or unparseable start date keeps the deployed
  // answer, so a live trip whose draft never recorded one is never demoted.
  var _startMs = NaN;
  try {
    if (draft.startDate) _startMs = Date.parse(draft.startDate);
  } catch (_) {}
  var _startsLater = !isNaN(_startMs) && _startMs > Date.now();
  var _startedAt = readStartStampMs();
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = window.atDeriveTripState();
      if (st === 'active') return (_startsLater && !_startedAt) ? 'prep' : 'active';
      if (st === 'complete') return 'wrap';
      return 'prep';
    }
  } catch (_) {}
  try {
    var isComplete = window.isMissionCompleted === true ||
      !!(window.localStorage && window.localStorage.getItem('mission_completed_at'));
    if (isComplete) return 'wrap';
    var isLocked = window.isMissionLocked === true ||
      !!(window.localStorage && window.localStorage.getItem('mission_deployed_at'));
    if (isLocked) return (_startsLater && !_startedAt) ? 'prep' : 'active';
  } catch (_) {}
  return 'prep';
}

// Dashboard-surface trip awareness: is an ACTIVE trip (started / in-progress)
// under way right now? The dashboard dialer must know this so it never says
// "plan your next adventure" while a trip is actually live (user report). It
// reads the Active Trip's persisted state DIRECTLY (atDeriveTripState /
// mission_deployed_at) — the dashboard surface passes no designer draft, so
// detectPhase(draft) alone would return 'idle' and miss the live trip.
function hasActiveTripInProgress() {
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = window.atDeriveTripState();
      if (st === 'active') return true;
    }
  } catch (_) {}
  try {
    var locked = typeof window !== 'undefined' && window.isMissionLocked === true;
    var deployed = !!(typeof window !== 'undefined' && window.localStorage &&
      window.localStorage.getItem('mission_deployed_at'));
    return locked || deployed;
  } catch (_) {}
  return false;
}

// Surface awareness (user request): the Trip Dialer must know whether it is
// mounted on the DASHBOARD (slot-trip-dialer) or the ACTIVE TRIP canvas
// (slot-trip-dialer-at). Active-phase suggestions (sunset_pitch, water_refill)
// must never appear on the dashboard, and prep-phase suggestions (gear,
// weather-shift, crew, notes…) must never appear on the Active Trip. The
// `-at` slot suffix is the convention every AT canvas slot follows
// (slot-*-at); an explicit props.surface wins when provided (tests / full
// panels).
function detectSurface(slotEl, props) {
  try {
    if (props && (props.surface === 'dashboard' || props.surface === 'active')) {
      return props.surface;
    }
  } catch (_) {}
  try {
    var id = (slotEl && slotEl.id) ? String(slotEl.id) : '';
    if (/-(at|trip-at)$/.test(id) || /-at$/.test(id)) return 'active';
  } catch (_) {}
  return 'dashboard';
}

// Is the meal plan CONFIRMED? The panel's Meals CTA records the plan SIZE it
// stood behind (`mealsConfirmedCount`) and compares it against the servings the
// plan holds now, so the flag invalidates itself when the plan changes. That
// comparison is asked here through the pack bridge — the same published reader
// the rail tab uses (`gearPackChecklistProgress.confirmState`) — rather than by
// opening the trip's confirm-state key, so this widget never becomes a second
// reader of that state machine. Unreadable state answers false: an absent
// bridge must not silently suppress the card.
function _tpMealPlanConfirmed(servings) {
  try {
    var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (!bridge || typeof bridge.confirmState !== 'function') return false;
    var cs = bridge.confirmState();
    if (!cs || typeof cs !== 'object') return false;
    var at = Number(cs.mealsConfirmedCount);
    if (!isFinite(at)) return false;
    var now = Math.max(0, Math.round(Number(servings) || 0));
    return now > 0 && at === now;
  } catch (_) { return false; }
}

// Weather data seam (same as ForecastWidget/InsightsWidget). Returns null
// when the service is unavailable or the weather plugin is off — callers
// must treat null as "no weather data" and never fabricate conditions.
//
// A THROW is logged rather than swallowed. This is not cosmetic: Camp Wind is
// the only cell in the 2×2 telemetry grid that reads the weather payload
// (Start Hour, Gear and SOS are all local), so when this returns null the grid
// paints exactly one `—` beside three healthy values — measured, and the
// shape in the user report. A provider that throws for a reason it already
// explains (invalid API key, location not found, offline) reached this catch
// as pure silence, so the widget could only ever show an em dash with nothing
// to act on. The log states the reason; the cell still refuses to fabricate.
function readWeatherData(draft) {
  if (!isPluginEnabled('weather')) return null;
  try {
    var ws = (typeof window !== 'undefined' &&
      (window.__tdWeatherService || window.WeatherInteractor ||
       (typeof window.WeatherService === 'function'
         ? new window.WeatherService(new window.MockWeatherProvider()) : null)));
    if (ws && typeof ws.getWeatherData === 'function') {
      var origin = (draft && draft.origin) || 'Mock City';
      var src = (draft && draft.forecastSource) || 'live';
      return ws.getWeatherData(origin, false, src);
    }
  } catch (err) {
    try {
      var _Logger = globalThis._Logger;
      if (_Logger && typeof _Logger.warn === 'function') {
        _Logger.warn('[TripDialer] weather unavailable; telemetry cells will read as no-data', {
          origin: (draft && draft.origin) || null, source: src, error: (err && err.message) || String(err),
        });
      } else if (typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn('[TripDialer] weather unavailable:', (err && err.message) || String(err));
      }
    } catch (_) {}
  }
  return null;
}

// ── The TRIP's forecast, not today's sky ─────────────────────────────────────
// User request 2026-11: the Conditions cell said "Clear" — the reading right
// now — while the card is about a trip. It now summarises the days the trip
// actually covers: the day's range, the worst rain chance and the peak wind,
// with all three in the tooltip/accessible name. `null` when there is no
// payload (the caller keeps its "Loaded"/"—" text); no readable window falls
// back to today's day, which is what such a card can honestly speak for.
// Nothing here is invented: a missing number is left out of the sentence, not
// printed as a guess.
function _wxDayKey(date) {
  if (!(date instanceof Date) || isNaN(date.getTime())) return '';
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate());
}
function _wxDayKeyOf(day) {
  if (!day || typeof day !== 'object') return '';
  if (typeof day.dateISO === 'string' && day.dateISO.length >= 10) return day.dateISO.slice(0, 10);
  if (typeof day.dt === 'number') return _wxDayKey(new Date(day.dt * 1000));
  var hourly = Array.isArray(day.hourly) ? day.hourly : [];
  for (var i = 0; i < hourly.length; i++) {
    if (hourly[i] && typeof hourly[i].dt === 'number') return _wxDayKey(new Date(hourly[i].dt * 1000));
  }
  return '';
}
// Condition → one glyph, for the metric rows that otherwise read as a grey
// sentence. Unknown skies get the neutral sun-behind-cloud, never an invented
// "storm".
function _wxCondEmoji(cond) {
  var c = String(cond || '').toLowerCase();
  if (!c) return '';
  if (c.indexOf('thunder') !== -1 || c.indexOf('storm') !== -1) return '⛈️';
  if (c.indexOf('rain') !== -1 || c.indexOf('drizzle') !== -1 || c.indexOf('shower') !== -1) return '🌧️';
  if (c.indexOf('snow') !== -1 || c.indexOf('sleet') !== -1 || c.indexOf('ice') !== -1) return '🌨️';
  if (c.indexOf('fog') !== -1 || c.indexOf('mist') !== -1 || c.indexOf('haze') !== -1) return '🌫️';
  if (c.indexOf('cloud') !== -1 || c.indexOf('overcast') !== -1) return '☁️';
  if (c.indexOf('clear') !== -1 || c.indexOf('sun') !== -1) return '☀️';
  return '🌤️';
}

function tripWeatherSummary(wData, draft, locale) {
  if (!wData) return null;
  var days = Array.isArray(wData.days)
    ? wData.days.filter(function (d) { return d && typeof d === 'object'; })
    : [];
  var tripDays = [];
  // Did the draft's own window actually match a forecast day? The fallback
  // below (days[0]) is TODAY, so the cell has to be able to say which it is.
  var matchedTripWindow = false;
  try {
    var n = (draft && typeof draft.durationDays === 'number' && draft.durationDays >= 1)
      ? Math.round(draft.durationDays) : 1;
    var startMs = (draft && draft.startDate) ? Date.parse(draft.startDate) : NaN;
    if (!isNaN(startMs)) {
      var want = {};
      for (var i = 0; i < n; i++) want[_wxDayKey(new Date(startMs + i * 86400000))] = true;
      for (var d = 0; d < days.length; d++) {
        var key = _wxDayKeyOf(days[d]);
        if (key && want[key]) { tripDays.push(days[d]); matchedTripWindow = true; }
      }
    }
  } catch (_) { tripDays = []; }
  if (!tripDays.length && days.length) tripDays = [days[0]];
  // No forecast days at all: the current reading is the whole payload, and
  // stating it is better than going blank (this is what the cell printed
  // before the trip summary existed).
  var noDays = !tripDays.length;

  var hi = null, lo = null, rain = null, wind = null, cond = '';
  var see = function (slot) {
    if (!slot || typeof slot !== 'object') return;
    if (typeof slot.temp === 'number' && isFinite(slot.temp)) {
      if (hi === null || slot.temp > hi) hi = slot.temp;
      if (lo === null || slot.temp < lo) lo = slot.temp;
    }
    if (typeof slot.rain === 'number' && isFinite(slot.rain) && (rain === null || slot.rain > rain)) rain = slot.rain;
    if (typeof slot.wind === 'number' && isFinite(slot.wind) && (wind === null || slot.wind > wind)) wind = slot.wind;
  };
  for (var t = 0; t < tripDays.length; t++) {
    var day = tripDays[t];
    if (!cond) {
      if (typeof day.condition === 'string' && day.condition) cond = day.condition;
      else if (day.start && typeof day.start.condition === 'string' && day.start.condition) cond = day.start.condition;
    }
    if (typeof day.actualHigh === 'number' && (hi === null || day.actualHigh > hi)) hi = day.actualHigh;
    if (typeof day.actualLow === 'number' && (lo === null || day.actualLow < lo)) lo = day.actualLow;
    var hourly = Array.isArray(day.hourly) ? day.hourly : [];
    for (var h = 0; h < hourly.length; h++) see(hourly[h] && (hourly[h].slot || hourly[h]));
  }
  if (noDays && wData.current) see(wData.current);
  if (!cond && wData.current && typeof wData.current.condition === 'string') cond = wData.current.condition;
  if (hi === null && lo === null && rain === null && wind === null) {
    // A payload that states only the sky still answers something; deriving a
    // range from nothing would be a guess, so it stays one word.
    var skyOnly = _wxCondEmoji(cond) ? _wxCondEmoji(cond) + ' ' + cond : cond;
    return cond ? { value: skyOnly, full: skyOnly, warn: false } : null;
  }

  // WHICH conditions: the cell summarises the trip's own days, but nothing in
  // it said so — "Clouds · 17°/9°" could be now, today or the trip (user report
  // 2026-11). State the scope, and give the row one glyph per datum so it is
  // not a grey sentence.
  var scopeTxt = noDays
    ? _t(locale, 'dashboard.widget.tripDialer.weatherScopeNow', 'Now')
    : (matchedTripWindow
      ? _t(locale, 'dashboard.widget.tripDialer.weatherScopeTrip', 'Trip')
      : _t(locale, 'dashboard.widget.tripDialer.weatherScopeToday', 'Today'));
  // ONE condition word, one glyph, no restatement (user request 2026-11:
  // "just say rainy, windy, strong rain, sunny … do not show duplications").
  // The planned copy named the sky TWICE — "🌧️ Rain · 19°/14° · 🌧️ rain 87%"
  // — because the provider's text and the rain percentage each carried their
  // own glyph and their own "rain". The word is chosen from the strongest
  // evidence (rain amount, then storm, then snow, then wind, then the provider
  // text) and the percentage rides INSIDE that word when the word already
  // means rain, so "Strong rain 87%" replaces "Rain … rain 87%".
  var rainPct = (rain !== null) ? Math.round(rain) : null;
  var word = '';
  var wordGlyph = '';
  if (rainPct !== null && rainPct >= 70) {
    word = _t(locale, 'dashboard.widget.tripDialer.wxWord.strongRain', 'Strong rain');
    wordGlyph = '🌧️';
  } else if (rainPct !== null && rainPct >= 30) {
    word = _t(locale, 'dashboard.widget.tripDialer.wxWord.rainy', 'Rainy');
    wordGlyph = '🌧️';
  } else if (/thunder|storm/i.test(String(cond || ''))) {
    word = _t(locale, 'dashboard.widget.tripDialer.wxWord.stormy', 'Stormy');
    wordGlyph = '⛈️';
  } else if (/snow|sleet|ice/i.test(String(cond || ''))) {
    word = _t(locale, 'dashboard.widget.tripDialer.wxWord.snowy', 'Snowy');
    wordGlyph = '🌨️';
  } else if (wind !== null && wind >= 40) {
    word = _t(locale, 'dashboard.widget.tripDialer.wxWord.windy', 'Windy');
    wordGlyph = '💨';
  } else if (/fog|mist|haze/i.test(String(cond || ''))) {
    word = _t(locale, 'dashboard.widget.tripDialer.wxWord.foggy', 'Foggy');
    wordGlyph = '🌫️';
  } else if (/cloud|overcast/i.test(String(cond || ''))) {
    word = _t(locale, 'dashboard.widget.tripDialer.wxWord.cloudy', 'Cloudy');
    wordGlyph = '☁️';
  } else if (/clear|sun/i.test(String(cond || ''))) {
    word = _t(locale, 'dashboard.widget.tripDialer.wxWord.sunny', 'Sunny');
    wordGlyph = '☀️';
  } else {
    word = cond || '';
    wordGlyph = _wxCondEmoji(cond);
  }
  // The percentage is only spelled out beside the word when the word does not
  // already say "rain" — otherwise the row repeats the hazard it just named.
  var precipWord = (rainPct !== null && rainPct >= 30);
  var condPhrase = (wordGlyph ? wordGlyph + ' ' : '') + word
    + (precipWord ? ' ' + rainPct + '%' : '');
  var range;
  if (hi !== null && lo !== null) {
    range = scopeTxt + ' · ' + _t(locale, 'dashboard.widget.tripDialer.weatherRange', '{cond} · {hi}/{lo}',
      { cond: condPhrase, hi: Math.round(hi) + '°', lo: Math.round(lo) + '°' });
  } else {
    range = scopeTxt + ' · ' + (condPhrase || _t(locale, 'dashboard.widget.tripDialer.weatherLoaded', 'Loaded'));
  }
  // Secondary numbers keep their unit but drop the repeated glyph and label.
  // Wind earns space in the cell only when it is worth a decision (the same
  // 30 km/h gust threshold the Camp Wind cell colours on); the tooltip always
  // carries it.
  var rainTxt = (!precipWord && rainPct !== null)
    ? rainPct + '% ' + _t(locale, 'dashboard.widget.tripDialer.wxWord.rainSuffix', 'rain')
    : '';
  var windTxt = (wind !== null) ? Math.round(wind) + ' km/h' : '';
  var parts = [range];
  if (rainTxt) parts.push(rainTxt);
  if (windTxt && wind >= 30) parts.push(windTxt);
  var fullParts = [range];
  if (rainTxt) fullParts.push(rainTxt);
  if (windTxt) fullParts.push(windTxt);

  return {
    value: parts.join(' · '),
    full: fullParts.join(' · '),
    warn: (rain !== null && rain >= 60) || (wind !== null && wind >= 30)
      || (hi !== null && hi >= 32) || (lo !== null && lo <= 0)
  };
}

// The instant the draft actually starts. A quick-pick can store a date-only
// `startDate` with the clock in `startTime`; treating that as midnight made
// "start passed" and the weather rule disagree about the same trip.
function dialerStartMs(draft) {
  if (!draft || !draft.startDate) return null;
  var raw = String(draft.startDate).trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    var local = new Date(raw + 'T00:00:00');
    if (isNaN(local.getTime())) return null;
    var tm = String(draft.startTime || '').match(/^(\d{1,2}):(\d{2})/);
    if (tm) local.setHours(Number(tm[1]), Number(tm[2]), 0, 0);
    return local.getTime();
  }
  var ms = Date.parse(raw);
  return isNaN(ms) ? null : ms;
}

// The forecast day the trip starts on. Reading days[0] unconditionally made a
// tomorrow-morning trip cite today's rain (and recommend today's clear hour).
// A date-less legacy/test payload has nothing to disagree with, so it keeps
// days[0]; a dated payload with no matching day means the forecast does not
// cover the trip and the rule must stay silent.
function dialerForecastDay(wData, startMs) {
  var days = (wData && Array.isArray(wData.days)) ? wData.days : null;
  if (!days || !days.length) return null;
  if (typeof startMs !== 'number' || !isFinite(startMs)) return days[0] || null;
  var want = _wxDayKey(new Date(startMs));
  var sawDatedDay = false;
  for (var i = 0; i < days.length; i++) {
    var day = days[i];
    if (!day || typeof day !== 'object') continue;
    // An hourly timestamp is not a DAY date: the legacy/date-less fixture has
    // slots but no day.dt, and treating that as "today" made a future-trip
    // lookup miss. Only an explicit day date can disagree with the trip date.
    var hasDayDate = (typeof day.dateISO === 'string' && day.dateISO.length >= 10)
      || typeof day.dt === 'number';
    if (!hasDayDate) continue;
    var key = _wxDayKeyOf(day);
    if (!key) continue;
    sawDatedDay = true;
    if (key === want) return day;
  }
  return sawDatedDay ? null : (days[0] || null);
}

// V2 departure-window ribbon (trip_dialer_v2_mockup): a 12-hour
// rain-probability sparkbar for the weather_shift suggestion so the user can
// SEE the clear window instead of reading a text diff. Data-gated — returns
// '' when the weather payload has no hourly readings (the caller falls back
// to the text comparison). Slots span origHour-2 → origHour+9 (clamped to
// 0-23, deduped); bars are height-graded by rain %, the original start is
// amber-ringed, the recommended start is neon green. Tapping a slot
// re-targets the recommendation (mockup: selectRibbonHour) via
// data-tp-hour + the wire handler.
function _buildDepartureRibbon(wData, locale, cmp) {
  var tripDay = dialerForecastDay(wData, cmp && cmp.startMs);
  if (!tripDay || !Array.isArray(tripDay.hourly) || !tripDay.hourly.length) return '';
  if (!cmp || typeof cmp.origHour !== 'number') return '';
  var hours = [];
  for (var h = cmp.origHour - 2; h <= cmp.origHour + 9; h++) {
    var hh = ((h % 24) + 24) % 24;
    if (hours.indexOf(hh) === -1) hours.push(hh);
    if (hours.length >= 12) break;
  }
  hours.sort(function (a, b) { return a - b; });
  var slots = '';
  var nowMs = Date.now();
  var midnightMs = _tripDayMidnightMs(cmp && cmp.startMs);
  for (var i = 0; i < hours.length; i++) {
    var hr = hours[i];
    var rain = rainAtStart(wData, hr, tripDay);
    var hgt = rain == null ? 4 : Math.max(5, Math.min(100, Math.round(rain)));
    var cls = (rain == null || rain <= 30) ? 'rain-low' : (rain <= 60 ? 'rain-mid' : 'rain-high');
    // Hours already behind the clock stay visible (the window is a span the
    // user reads) but are not selectable: locking one would apply a start in
    // the past — the same mistake as recommending it.
    var past = midnightMs != null && (midnightMs + hr * 3600000) <= nowMs;
    var marks = (hr === cmp.origHour ? ' is-orig' : '') + (hr === cmp.recHour ? ' is-rec' : '')
      + (past ? ' is-past' : '');
    var slotTitle = past
      ? _t(locale, 'dashboard.widget.tripDialer.ribbon.pastSlot', '{time} has already passed', { time: padHour(hr) })
      : _t(locale, 'dashboard.widget.tripDialer.ribbon.slotTitle', '{time} · {rain}% rain', { time: padHour(hr), rain: rain == null ? '—' : Math.round(rain) });
    var slotAria = past
      ? slotTitle
      : _t(locale, 'dashboard.widget.tripDialer.ribbon.selectAria', 'Select {time} as the departure hour', { time: padHour(hr) });
    slots += '<button type="button" class="tp-rslot' + marks + '"'
      + (past ? ' disabled aria-disabled="true"' : ' data-tp-hour="' + hr + '"')
      + ' title="' + _esc(slotTitle) + '" aria-label="' + _esc(slotAria) + '">'
      + '<span class="tp-rslot-bar-wrap"><span class="tp-rslot-bar ' + cls + '" style="height:' + hgt + '%;"></span></span>'
      + '<span class="tp-rslot-hour">' + padHour(hr).slice(0, 2) + '</span>'
      + '</button>';
  }
  var recRainTxt = (cmp.recRain == null)
    ? _t(locale, 'dashboard.widget.tripDialer.compare.nodata', 'No data')
    : (cmp.recRain <= 0 ? _t(locale, 'dashboard.widget.tripDialer.compare.clear', 'Clear Skies') : Math.round(cmp.recRain) + '% Rain');
  return '<div class="tp-ribbon">'
    + '<div class="tp-ribbon-head"><span><span aria-hidden="true">' + _tpI('svgBolt', _tpI('svgSparkle', '⚡')) + '</span> ' + _t(locale, 'dashboard.widget.tripDialer.ribbon.title', '12-Hour Weather Window') + '</span>'
    + '<span class="tp-ribbon-delta">' + _esc(_t(locale, 'dashboard.widget.tripDialer.ribbon.delta', 'Clear window: {time}', { time: padHour(cmp.recHour) })) + ' · ' + _esc(recRainTxt) + '</span></div>'
    + '<div class="tp-ribbon-slots">' + slots + '</div>'
    + '</div>';
}

// Local midnight of the trip day, from the trip start instant. Used to tell
// whether a whole-hour departure option on that day is still ahead of the
// clock.
function _tripDayMidnightMs(startMs) {
  if (typeof startMs !== 'number' || !isFinite(startMs)) return null;
  var d = new Date(startMs);
  var ms = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return isFinite(ms) ? ms : null;
}

// Rain probability at a given hour (0-23) from the requested trip day (or
// days[0] when no day is supplied), else the current reading for today.
function padHour(h) {
  h = Number(h);
  if (isNaN(h)) h = 0;
  return (h < 10 ? '0' + h : h) + ':00';
}

// Decorative terrain contour for the active-phase elevation stepper — a
// deterministic climb → crest → descend silhouette scaled to the stop count.
// Pure decoration (aria-hidden): no elevation data model exists yet, so the
// path never claims real altitudes. Returns an SVG path string (closed to
// the baseline for the fill).
function _elevationContourPath(stops) {
  var w = 400, h = 46, base = h - 6;
  var n = Math.max(2, Number(stops) || 2);
  var pts = [];
  for (var i = 0; i <= n; i++) {
    var t = i / n;
    var x = t * w;
    var y = base
      - 22 * Math.exp(-Math.pow((t - 0.35) / 0.18, 2))   // main crest
      - 8 * Math.exp(-Math.pow((t - 0.88) / 0.12, 2))    // final crest
      + 6 * Math.exp(-Math.pow((t - 0.62) / 0.15, 2));   // mid valley dip
    pts.push(Math.round(x) + ',' + Math.round(y));
  }
  return 'M0,' + base + ' L' + pts.join(' L')
    + ' L' + w + ',' + base + ' L' + w + ',' + h + ' L0,' + h + ' Z';
}

// Nearest clear departure hour (rain up to 40% or no data at that hour) to
// the original start hour — the departure-window comparison dialog AND the
// shift action both resolve the recommendation through this single helper.
//
// `startMs` (the trip start instant) bounds the candidates to hours the user
// can still depart on. The trip day's hourly payload covers the whole day,
// including the hours that are already behind the clock, so without the bound
// the nearest clear hour was frequently the morning's — the card said "Shift
// earlier to 06:00" at 13:45 (user report 2026-11). A past hour is not a
// departure option. When nothing is left ahead of the clock, `fallback` wins;
// the weather card passes null there and states the hazard without naming a
// shift hour.
function findClearHour(wData, startHour, fallback, day, startMs) {
  var tripDay = day || ((wData && wData.days) ? wData.days[0] : null);
  if (!tripDay || !Array.isArray(tripDay.hourly)) {
    return { hour: fallback, rain: null };
  }
  // A candidate is a wall-clock hour ON THE TRIP DAY, so "already passed" is
  // judged against that day's local midnight — not against the slot's raw
  // timestamp, which payloads and fixtures do not always align with the trip
  // date. No start instant means no date to judge, so nothing is dropped.
  var midnightMs = _tripDayMidnightMs(startMs);
  var nowMs = Date.now();
  var best = null;
  var bestDist = Infinity;
  var hourly = tripDay.hourly;
  for (var i = 0; i < hourly.length; i++) {
    var hh = new Date((hourly[i].dt || 0) * 1000).getHours();
    if (midnightMs != null && (midnightMs + hh * 3600000) <= nowMs) continue;
    var rr = rainAtStart(wData, hh, tripDay);
    if (rr == null || rr <= 40) {
      var dist = Math.abs(hh - startHour);
      if (dist < bestDist) { bestDist = dist; best = { hour: hh, rain: rr }; }
    }
  }
  return best || { hour: fallback, rain: null };
}

function rainAtStart(wData, hour, day) {
  if (!wData) return null;
  var firstDay = (wData.days && wData.days[0]) ? wData.days[0] : null;
  var tripDay = day || firstDay;
  try {
    if (tripDay && Array.isArray(tripDay.hourly)) {
      var hourly = tripDay.hourly;
      for (var i = 0; i < hourly.length; i++) {
        var h = hourly[i];
        var dt = new Date((h.dt || 0) * 1000).getHours();
        // Real weather service shape: hourly[i].slot.rain (the ForecastWidget /
        // WeatherTimeline convention). Legacy/test shape: hourly[i].rain.
        var rainVal = (h.slot && typeof h.slot.rain === 'number') ? h.slot.rain : h.rain;
        if (typeof hour === 'number' && dt === hour && typeof rainVal === 'number') return rainVal;
      }
    }
  } catch (_) {}
  // The current reading speaks for TODAY only. A future trip day with no slot
  // at the requested hour is "no data" — using today's rain there is the
  // false "Rain at 07:00" this helper used to report for tomorrow's trip.
  if ((!day || day === firstDay) && wData.current && typeof wData.current.rain === 'number') {
    return wData.current.rain;
  }
  return null;
}

// Next-good-window (weather_planning_window dashboard rule): scans the
// hourly payload for the FIRST hour (≥ minHoursFromNow, ≤ maxHoursFromNow)
// whose rain is below the threshold AND whose condition is not a wet/storm
// one AND which falls inside that day's daylight. Returns the whole-hour
// offset from NOW, or null when no window is clear enough in range.
// Data-gated - never fabricates: returns null for demo payloads (callers
// check !wData.isDemo first) or when hourly slots are missing.
//
// The daylight half is load-bearing, not decoration: the card this feeds
// says "ideal for planning your trip start", so without it the advisor was
// recommending 02:00 starts because the air was dry. See isDaylightHour.
// The ONE slot predicate the window scan uses: dry, clear, and an hour you can
// actually leave in. `day` carries the sun times the daylight gate compares, so
// a clear night is not a planning window — the card asks the user to start a
// trip, and a trip that starts in the dark is not a trip to recommend.
function _wxWindowSlotOk(h, day, rainOk) {
  if (!h || typeof h.dt !== 'number') return false;
  var rainVal = (h.slot && typeof h.slot.rain === 'number') ? h.slot.rain : h.rain;
  if (rainVal != null && rainVal > rainOk) return false;
  var cond = String(((h.slot && h.slot.condition) || h.condition || '')).toLowerCase();
  if (cond.indexOf('rain') !== -1 || cond.indexOf('storm') !== -1 || cond.indexOf('thunder') !== -1
    || cond.indexOf('snow') !== -1 || cond.indexOf('sleet') !== -1) return false;
  return isDaylightHour(h, day);
}

// The window as a SPAN, not just a start: `startOffset` is the hour offset the
// card names, and `hours` is how many CONSECUTIVE clear daylight hours it runs
// for. The length is what "Plan in the Window" seeds the new trip's duration
// from — the card promises a window to start in, so the form it opens states
// how long that window lasts instead of the designer's default (user request
// 2026-11). Day boundaries are crossed by walking the flattened slot list, so a
// window that runs past sunset is cut at sunset like everywhere else.
function nextGoodWeatherWindowSpan(wData, opts) {
  if (!wData || wData.isDemo || !wData.days) return null;
  var minH = (opts && typeof opts.minHours === 'number') ? opts.minHours : 2;
  var maxH = (opts && typeof opts.maxHours === 'number') ? opts.maxHours : 48;
  var rainOk = (opts && typeof opts.maxRain === 'number') ? opts.maxRain : 30;
  var now = Math.floor(Date.now() / 1000);
  try {
    var slots = [];
    for (var d = 0; d < wData.days.length; d++) {
      var day = wData.days[d];
      if (!day || !Array.isArray(day.hourly)) continue;
      for (var i = 0; i < day.hourly.length; i++) slots.push({ h: day.hourly[i], day: day });
    }
    var startIdx = -1;
    for (var s = 0; s < slots.length; s++) {
      var h = slots[s].h;
      if (!h || typeof h.dt !== 'number') continue;
      var offset = Math.round((h.dt - now) / 3600);
      if (offset < minH || offset > maxH) continue;
      if (!_wxWindowSlotOk(h, slots[s].day, rainOk)) continue;
      startIdx = s;
      break;
    }
    if (startIdx < 0) return null;
    var hours = 1;
    for (var k = startIdx + 1; k < slots.length; k++) {
      if (Math.round((slots[k].h.dt - slots[k - 1].h.dt) / 3600) !== 1) break;
      if (!_wxWindowSlotOk(slots[k].h, slots[k].day, rainOk)) break;
      hours++;
    }
    return { startOffset: Math.round((slots[startIdx].h.dt - now) / 3600), hours: hours };
  } catch (_) {}
  return null;
}

function nextGoodWeatherWindow(wData, opts) {
  var span = nextGoodWeatherWindowSpan(wData, opts);
  return span ? span.startOffset : null;
}

// The peak wind the trip actually has to camp in — the number the Camp Wind
// cell claims to show.
//
// The old version read `days[0].wind`. **The engine's day object has no such
// field** (measured against a real normalized payload: its keys are dateLabel,
// weekday, dt, peak, peakTime, cold, coldTime, actualHigh, actualLow, start,
// startTime, hourly, sunrise, sunset, sunriseRaw, sunsetRaw, moonrise,
// moonset, moonPhase). So that branch was dead code on every real payload and
// the cell silently fell through to `current.wind` — meaning a cell labelled
// "Camp Wind", documented as "the weather service's peak wind", displayed the
// CURRENT wind. On a real payload that understates the day (72 km/h shown
// against an 82 km/h hourly peak here), and it shows an em dash outright
// whenever the payload has no `current` reading.
//
// The peak is not missing from the payload: the hours are. `hourly[i].slot`
// carries `wind` per hour, which is what `dialerHourlyPeak` and `rainAtStart`
// already read (both with the same documented `slot`-first tolerance for the
// legacy flat shape). This function was the one reader left on the old shape.
//
// Sourced through `dialerHourlyPeak` rather than a third copy of the loop, so
// the tolerance and the two-lookup style live in one place. It scans every
// day, so a multi-day trip reports its worst day — which is the day that
// decides whether the pitch is survivable. Gusts are carried by the same slots
// (`slot.gust`) and are deliberately NOT folded in here: the cell's 30 km/h
// amber threshold is a sustained-wind rule, and changing what the number means
// is a product decision rather than a bug fix.
// Is this trip an OVERNIGHT trip? Read from the ONE owner
// (GearPackCore's `_tripShapeFacts`, published as `window.__tdTripShapeFacts`
// because this widget is import-free by contract —
// docs/trip-guide-widget-spec.md §"Co-located Rule Engine").
//
// It fails CLOSED: with no bridge, a draft carries no positive overnight
// evidence, so the answer is false. That is deliberate — the bug this fixes is
// pitch advice on a day trip, and "withhold the advice" is the safe direction
// if the owner is ever not loaded. Five hand-written copies of this predicate
// had accumulated and disagreed; this reads the one that also honours the
// engine's `quick` trip shape.
function dialerTripIsOvernight(draft) {
  try {
    if (typeof window !== 'undefined' && typeof window.__tdTripShapeFacts === 'function') {
      var facts = window.__tdTripShapeFacts(draft);
      return !!(facts && facts.overnight);
    }
  } catch (_) {}
  return false;
}

// The whole PITCH surface is overnight-only: you do not pitch a tent on a
// four-hour day fastpack, and the rail already hides the Pitch Guide tab for
// exactly this reason. The dialer ignored that, so a quick day trip was told
// to "Verify your campsite pitch before departure" and offered a button that
// opened a panel it had itself just declared inapplicable (user report).
// One predicate, four call sites: the two pitch suggestions, the readiness
// pillar and the Camp Wind telemetry cell.
function dialerPitchApplies(draft) {
  return isPluginEnabled('pitch') && dialerTripIsOvernight(draft);
}

function peakWind(wData) {
  if (!wData) return null;
  try {
    var peak = dialerHourlyPeak(wData, 'wind', 'max');
    if (peak && typeof peak.value === 'number' && isFinite(peak.value)) return peak.value;
    // No hourly blocks at all (a payload that only carries a current reading):
    // the current wind is then the best the payload states, and saying so is
    // better than an em dash.
    if (wData.current && typeof wData.current.wind === 'number') return wData.current.wind;
  } catch (_) {}
  return null;
}

// How close to sunset the sunset_pitch rule starts firing. The rule used to
// have NO time gate at all, so it claimed "plan the sunset camp pitch" at
// 09:00 with generic copy whenever the sunset time was unknown (audit 2026-09
// D4). A window with a real sunset time is the only honest trigger.
var SUNSET_PITCH_WINDOW_MINUTES = 180;

function sunsetMinutes(wData) {
  if (!wData) return null;
  try {
    var d0 = wData.days && wData.days[0] ? wData.days[0] : null;
    var sunsetRaw = (d0 && (d0.sunsetRaw || d0.sunset)) || (wData.current && wData.current.sunset);
    if (!sunsetRaw) return null;
    var ms = typeof sunsetRaw === 'number' ? sunsetRaw * 1000 : Date.parse(String(sunsetRaw));
    if (isNaN(ms)) return null;
    var mins = Math.round((ms - Date.now()) / 60000);
    return mins >= 0 ? mins : null;
  } catch (_) { return null; }
}

// Real on-trail pace from waypoint check-ins (td_waypoint_checkins) — the
// same math as SummaryFullWidget's trip stats: distance ÷ elapsed time
// Local sunset clock time from the weather timeline (days[0] or current).
function readSunsetTime(wData) {
  if (!wData) return null;
  try {
    var d0 = (wData.days && wData.days[0]) ? wData.days[0] : null;
    var raw = (d0 && (d0.sunsetRaw || d0.sunset)) || (wData.current && wData.current.sunset);
    if (!raw) return null;
    var ms = typeof raw === 'number' ? raw * 1000 : Date.parse(String(raw));
    if (isNaN(ms)) return null;
    var d = new Date(ms);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  } catch (_) { return null; }
}

// Sunrise / sunset epoch ms from the weather timeline (days[0] or current) —
// the same seam readSunsetTime reads.
function sunEpochMs(wData, which) {
  if (!wData) return null;
  try {
    var d0 = (wData.days && wData.days[0]) ? wData.days[0] : null;
    return sunEpochMsFromDay(d0, which)
      || (wData.current ? sunEpochMsFromDay(wData.current, which) : null);
  } catch (_) { return null; }
}

// Sunrise / sunset epoch ms from ONE day of the timeline — the per-day form of
// the seam above. Needed because a planning window can land on tomorrow, and
// days[0]'s sunrise would be the wrong day's: a 06:00 start tomorrow is
// daylight even when today sets at 21:30. The raw->ms conversion lives here
// so both readers share it rather than each spelling the unit question.
function sunEpochMsFromDay(day, which) {
  if (!day) return null;
  try {
    var raw = which === 'sunrise' ? (day.sunriseRaw || day.sunrise) : (day.sunsetRaw || day.sunset);
    if (!raw) return null;
    var ms = typeof raw === 'number' ? raw * 1000 : Date.parse(String(raw));
    return isNaN(ms) ? null : ms;
  } catch (_) { return null; }
}

// Is this hourly slot a DAYLIGHT hour? The window scan used to look at rain
// and condition ONLY, so a calm 02:00 read as a clear window "ideal for
// planning your trip start" - it was advising a start in the dark because the
// weather there happened to be dry (user: "are we taking into account the
// night? do not suggest to go for a trip at night").
//
// The day's own sunrise/sunset is the answer, not a clock band, because the
// question is "when is the sun up where this trip is". The local-hour band is
// only the fallback for a payload carrying no real sun times, and it is the
// same question asked by a second spelling rather than a second rule.
function isDaylightHour(h, day) {
  try {
    var ms = (h && typeof h.dt === 'number') ? h.dt * 1000 : null;
    if (ms == null) return true; // no clock on the slot - never invent a veto
    var rise = sunEpochMsFromDay(day, 'sunrise');
    var set = sunEpochMsFromDay(day, 'sunset');
    if (rise != null && set != null && set > rise) return ms >= rise && ms <= set;
    var localHour = new Date(ms).getHours();
    return localHour >= 6 && localHour < 20;
  } catch (_) { return true; }
}

// Active-phase sun metric (user request): while the sun is up it shows the
// sunset clock time; once it is dark it counts down to the NEXT sunrise, so a
// night hike reads time-to-first-light instead of a sunset that already
// happened. Falls back to the sunset clock when the payload carries no
// sunrise (never fabricates a countdown).
function readSunState(wData, locale) {
  var sunsetMs = sunEpochMs(wData, 'sunset');
  var sunriseMs = sunEpochMs(wData, 'sunrise');
  var now = Date.now();
  if (sunsetMs != null && now >= sunsetMs && sunriseMs != null) {
    var sr = sunriseMs;
    // days[0] is the trip day; roll forward so the countdown is never
    // negative when that sunrise has already passed.
    while (sr <= now) sr += 86400000;
    var mins = Math.max(1, Math.round((sr - now) / 60000));
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return {
      kind: 'sunrise',
      ico: '\uD83C\uDF05',
      txt: h > 0
        ? _t(locale, 'dashboard.widget.tripDialer.sunriseCountdownHm', 'in {h}h {m}m', { h: h, m: m })
        : _t(locale, 'dashboard.widget.tripDialer.sunriseCountdownM', 'in {m}m', { m: m }),
      title: _t(locale, 'dashboard.widget.tripDialer.sunriseCountdownTitle', 'Time until sunrise')
    };
  }
  return {
    kind: 'sunset',
    ico: '☀️',
    txt: readSunsetTime(wData) || '—',
    title: _t(locale, 'dashboard.widget.tripDialer.sunsetTitle', 'Sunset')
  };
}

function _tpSunStateIconSvg(sunState) {
  var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
  if (sunState && sunState.kind === 'sunrise') return icons.svgSunrise || icons.svgSun || sunState.ico || '🌅';
  return icons.svgSunset || icons.svgSun || (sunState && sunState.ico) || '☀️';
}

// Live elapsed timer — seconds since the trip deployed. Reads the SAME
// mission_deployed_at flag ActiveTripFullWidget._getElapsedSecs and the Timer
// widget use (window mirror OR localStorage OR lastApiResult.deployedAt, epoch
// ms or date string) so the dialer clock can never disagree with them.
function readElapsedSecs() {
  try {
    if (typeof window === 'undefined') return null;
    var raw = (typeof window.mission_deployed_at !== 'undefined' && window.mission_deployed_at) ||
      (window.localStorage && window.localStorage.getItem('mission_deployed_at')) ||
      (window.lastApiResult && window.lastApiResult.deployedAt);
    if (!raw) return null;
    var deployed = new Date(isNaN(Number(raw)) ? raw : Number(raw));
    if (isNaN(deployed.getTime())) return null;
    return Math.max(0, Math.floor((Date.now() - deployed.getTime()) / 1000));
  } catch (_) { return null; }
}

// HH:MM:SS — same format as the Active Trip status hero + Timer widget clock.
function fmtClock(secs) {
  if (secs == null || isNaN(secs) || secs < 0) return null;
  secs = Math.floor(secs);
  var h = Math.floor(secs / 3600);
  var m = Math.floor((secs % 3600) / 60);
  var s = secs % 60;
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
}

// Water to carry for the day — the canonical HydrationScenario result through
// the existing window.HydrationScenarioCalculator bridge (the same number the
// Hydration Tracker, Gear Pack and Active Trip conditions card show). No
// bridge/no scenario → null → the cell renders '—'; never a fabricated litres.
// Is there a first-aid item in the OWNED closet? ONE reader — `gearClosetStore`,
// the owner of the closet — never a localStorage re-read here and never an
// assumption: `null` means the store could not answer, and the recommendation
// stays away rather than claiming "you have no kit" on a guess.
function readClosetHasFirstAid() {
  var items = null;
  try {
    var store = (typeof window !== 'undefined') ? window.gearClosetStore : null;
    if (store) {
      if (typeof store.list === 'function') items = store.list();
      else if (typeof store.getAll === 'function') items = store.getAll();
      else if (typeof store.items === 'function') items = store.items();
      else if (typeof store.read === 'function') items = store.read();
      if (items && !Array.isArray(items) && Array.isArray(items.items)) items = items.items;
    }
  } catch (_) { items = null; }
  if (!Array.isArray(items)) return null;
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var hay = [it.name, it.sub, it.subcategory, it.cat, it.category, it.type]
      .filter(Boolean).join(' ').toLowerCase();
    if (!hay) continue;
    if (/first[\s-]?aid|medic|\bfak\b|botiqu/.test(hay)) return true;
  }
  return false;
}

// The water the user CHOSE to carry, when they stepped the planner's figure.
//
// The live cell used to state the engine's recommendation and nothing else, so a
// reader who had raised Water Carry to 1.0 L in the planner still saw "0.7L" on
// the trail (user report 2026-11: "the 0.7L is a suggestion, if the user has
// increased the amount (or decreased) we should reflect it"). The stepped
// amounts are persisted per trip under `td_hnp_plan_adjust`, whose ONLY writer
// is the planner, keyed by the same trip bucket its picks use — so this reads
// that record rather than keeping a second copy of the number.
// `null` means the plan's own figure stands.
function readCarriedWaterAdjust(draft) {
  try {
    var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    if (!hsc || typeof hsc.readPlanAdjust !== 'function') return null;
    var adj = hsc.readPlanAdjust(draft);
    var litres = adj ? Number(adj.water) : NaN;
    return (isFinite(litres) && litres > 0) ? litres : null;
  } catch (_) { return null; }
}

// What this trip's meal picks still need to BUY, read through the meal store's
// own projection (`shoppingToBuy`) — never by re-deriving the list or
// re-reading `td_meal_library` here. The list itself is derived by
// MealShoppingList.mjs and the pantry is the store's own decision map, so this
// helper's only job is to refuse to speak when the store cannot answer:
// `null` means "we could not look", which is not "you have everything".
function readMealShoppingGap(draft) {
  try {
    var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
    if (!M || typeof M.shoppingToBuy !== 'function') return null;
    var s = M.shoppingToBuy(draft);
    if (!s || typeof s !== 'object') return null;
    var total = Math.max(0, Math.round(Number(s.total) || 0));
    var toBuy = Math.max(0, Math.round(Number(s.toBuy) || 0));
    if (!total) return null;
    if (toBuy > total) toBuy = total;
    return { total: total, owned: total - toBuy, toBuy: toBuy };
  } catch (_) { return null; }
}

// ── The live row's hydration numbers ──────────────────────────────────────
// Water is stated as LOGGED of PACKED, meals as logged of the plan's own picks
// (user request 2026-11-21: "this info should come from the hydration and
// nutrition and what the user has packed"). Every figure comes from a seam that
// already owns it — the intake event log the timeline and Nearby Trails write,
// the Water Carry step the planner stores, the scenario's resupply legs, and the
// meal store's own picks + day map — so this row cannot invent a second answer.
// A missing seam yields 0 rather than a guess.
function readHnpLive(draft, packedL) {
  var out = { waterLoggedL: 0, waterPackedL: 0, waterResupply: 0, mealsLogged: 0, mealsTotal: 0, foodLoggedG: 0 };
  try {
    var J = (typeof window !== 'undefined') ? window.JournalService : null;
    if (J && typeof J.readIntake === 'function') {
      var entries = J.readIntake() || [];
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i] || {};
        if (e.kind !== 'water') continue;
        var ml = Number(e.amountMl);
        if (isFinite(ml) && ml > 0) out.waterLoggedL += ml / 1000;
      }
    }
  } catch (_) { out.waterLoggedL = 0; }
  try {
    var scen = readHydrationResult(draft);
    out.waterPackedL = (packedL != null) ? (Number(packedL) || 0)
      : ((scen && Number(scen.totalWater) > 0) ? Number(scen.totalWater) : 0);
    var rs = scen && scen.resupply;
    if (rs) {
      out.waterResupply = Math.max(0, Math.round(Number(rs.totalResupplyPoints) || 0));
      if (!(out.waterResupply > 0) && Array.isArray(rs.legsNeedingResupply)) {
        out.waterResupply = rs.legsNeedingResupply.length;
      }
    }
  } catch (_) { out.waterResupply = 0; }
  try {
    // The logged FOOD mass, from the intake log's own reader — the same total
    // the on-trail card and the Hydration & Nutrition panel state.
    var JF = (typeof window !== 'undefined') ? window.JournalService : null;
    if (JF && typeof JF.readIntakeFoodGrams === 'function') {
      out.foodLoggedG = Number(JF.readIntakeFoodGrams()) || 0;
    }
  } catch (_) { out.foodLoggedG = 0; }
  try {
    var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
    if (M && typeof M.getSelection === 'function') {
      var key = '';
      try { key = (typeof M.surfaceTripKey === 'function') ? (M.surfaceTripKey(draft) || '') : ''; } catch (_) { key = ''; }
      if (!key) { try { key = (typeof M.mealTripKey === 'function') ? (M.mealTripKey(draft) || '') : ''; } catch (_) { key = ''; } }
      var sel = M.getSelection(key) || {};
      var lib = (typeof M.listLibrary === 'function') ? (M.listLibrary() || []) : [];
      var byId = {};
      for (var l = 0; l < lib.length; l++) { if (lib[l] && lib[l].id) byId[lib[l].id] = lib[l]; }
      var names = [];
      for (var id in sel) {
        if (!Object.prototype.hasOwnProperty.call(sel, id)) continue;
        if (!(Number(sel[id]) > 0)) continue;
        var meal = byId[id];
        if (!meal) continue;
        var nm = String(meal.name || (meal.en && meal.en.name) || '').trim();
        if (nm) names.push(nm);
      }
      out.mealsTotal = names.length;
      var store = (typeof window !== 'undefined') ? window.hnpConsumptionStore : null;
      if (names.length && store && typeof store.getConsumption === 'function') {
        var d = new Date();
        var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
        var iso = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
        var day = store.getConsumption(iso) || {};
        for (var ni = 0; ni < names.length; ni++) if (day[names[ni]] === true) out.mealsLogged++;
      }
    }
  } catch (_) { out.mealsTotal = 0; out.mealsLogged = 0; }
  return out;
}

// The plan the planner, the pack and the compact card state: `tripPlanResult`
// (the frozen plan a started trip recommends, else the engine on the trip
// draft). Recomputing `calculate(tripDraftScenario(...))` here made this cell a
// second answer to the same question, which is how a mid-trip draft edit could
// move the dialer's water while the checklist kept the plan it deployed with.
function readHydrationResult(draft) {
  try {
    if (typeof window === 'undefined' || !window.HydrationScenarioCalculator) return null;
    var hsc = window.HydrationScenarioCalculator;
    if (typeof hsc.tripPlanResult === 'function') {
      var p = hsc.tripPlanResult(draft || {});
      return (p && typeof p === 'object') ? p : null;
    }
    if (typeof hsc.tripDraftScenario !== 'function' || typeof hsc.calculate !== 'function') return null;
    var r = hsc.calculate(hsc.tripDraftScenario(draft || {}));
    return (r && typeof r === 'object') ? r : null;
  } catch (_) { return null; }
}

// ONE computation, two facts: the litres the metric prints and the resupply
// plan's legs both come from the result above, so a card and a cell can never
// disagree about the same trip.
function readWaterTarget(draft) {
  // The litres come from the shared seam (`trip-dialer-facts
  // readHydrationTargetL`), the same one the full widget's readiness row asks —
  // so this cell and that row cannot state two different water targets for one
  // trip. No bridge/no scenario → 0 → null → the cell renders '—'.
  var litres = readHydrationTargetL(draft || {});
  return litres > 0 ? litres + 'L' : null;
}

// Real elevation availability — true only when the trip actually carries
// elevation data (mission result, draft field, or route points with an elev
// reading). Drives the active-phase terrain-contour track: without real
// elevation that silhouette is fabricated scenery, so it must not render
// (user request: "if elevation is not available do not show .tp-elevation-track").
function hasElevationData(draft) {
  try {
    if (typeof window !== 'undefined' && window.lastApiResult &&
        window.lastApiResult.elevationGain) return true;
  } catch (_) {}
  if (draft && draft.elevationGain) return true;
  var _hasElev = function (arr) {
    if (!Array.isArray(arr)) return false;
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i];
      if (p && (p.elev != null || p.elevation != null)) return true;
    }
    return false;
  };
  try {
    if (draft && (_hasElev(draft.routePoints) || _hasElev(draft.route) || _hasElev(draft.waypoints))) return true;
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.lastApiResult) {
      var r = window.lastApiResult;
      if (_hasElev(r.route) || _hasElev(r.routePoints) || _hasElev(r.waypoints) || _hasElev(r.totalList)) return true;
    }
  } catch (_) {}
  return false;
}

function readTripStats(draft) {
  // Wrap stats: prefer the real lastApiResult (cached mission result), then
  // the draft's own fields; anything unavailable renders '—'.
  var out = { dist: '—', time: '—', gain: '—' };
  try {
    if (typeof window !== 'undefined' && window.lastApiResult && window.lastApiResult.distance) {
      out.dist = window.lastApiResult.distance;
    } else if (draft && draft.distance) out.dist = draft.distance;
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.lastApiResult && window.lastApiResult.duration) {
      out.time = window.lastApiResult.duration;
    } else if (draft && draft.duration) out.time = draft.duration;
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.lastApiResult && window.lastApiResult.elevationGain) {
      out.gain = window.lastApiResult.elevationGain;
    } else if (draft && draft.elevationGain) out.gain = draft.elevationGain;
  } catch (_) {}
  return out;
}

// Duration/distance formatters for the always-available fallback telemetry
// cells (gearManager/pitch off — user request: keep the metrics grid at a
// full 4 cells with useful trip facts when a plugin is unavailable).
// Standardized units: <1 day → hours ("2h", never "0.08d"); ≥1 day →
// rounded days ("2d"). Distance in km, one decimal under 10 km.
function formatTripDuration(days) {
  if (days == null || !isFinite(days) || days <= 0) return null;
  if (days < 1) {
    var h = Math.max(1, Math.round(days * 24));
    return h + 'h';
  }
  return Math.round(days) + 'd';
}
function formatTripDistance(km) {
  if (km == null || !isFinite(km) || km <= 0) return null;
  var v = Math.round(km * 10) / 10;
  return v + ' km';
}

function setBind(slot, key, value) {
  if (!slot || value == null) return;
  var els = slot.querySelectorAll('[data-bind="' + key + '"]');
  for (var i = 0; i < els.length; i++) els[i].textContent = String(value);
}

function isStartPassed(draft) {
  var _dMs = dialerStartMs(draft);
  return _dMs != null && _dMs < Date.now();
}

// ── 5-Pillar readiness model (real data; 'n/a' when a plugin is off) ────────
// Returns { pillars: [{icon,title,desc,done,na}], pct, done, pending }
function buildReadiness(draft, wData, gc, phase) {
  // Keep this legacy-compatible presentation adapter. The ordered pillar keys
  // and state semantics mirror the shared model in trip-dialer-readiness.mjs.

  var pillars = [];
  var startPassed = isStartPassed(draft);
  // Route & Timing
  var hasRoute = !!(draft && (draft.origin || draft.destination));
  var routeDone = hasRoute && !startPassed;
  pillars.push({
    icon: '🗺️', key: 'route',
    title: 'Route & Timing',
    desc: startPassed ? 'Start date in past — update start date' : hasRoute ? 'Waypoints & departure schedule ready' : 'Add an origin or destination',
    done: !!routeDone, na: false
  });
  // Atmospheric window (n/a when weather plugin off). The pillar is green
  // only when the forecast is loaded AND no serious (RED) hazards are left
  // unacknowledged — readCtaHazardMode is the same seam the hero CTA and the
  // "What's next?" hint use, so readiness can never claim 100% while the
  // review gate is still open (user request 2026-08).
  if (!isPluginEnabled('weather')) {
    pillars.push({ icon: '🌤️', key: 'weather', title: 'Weather Window', desc: 'Weather plugin disabled — n/a', done: false, na: true });
  } else {
    var _hazNeedAck = readCtaHazardMode().red;
    var _wxNeedsReview = dialerWeatherNeedsReview();
    pillars.push({
      icon: '🌤️', key: 'weather', title: 'Weather Window',
      desc: _hazNeedAck
        ? 'Serious hazards need review — confirm in the forecast'
        : (_wxNeedsReview
            ? 'Weather warnings need review — confirm in the forecast'
            : (wData ? 'Forecast reviewed for departure & camp windows' : 'Forecast not loaded yet')),
      // Loaded is not reviewed: the payload, the red-hazard ack, AND the
      // conditions confirmation must all hold.
      done: !!wData && !_hazNeedAck && !_wxNeedsReview, na: false
    });
  }
  // Gear pack (n/a when gearManager off)
  if (!isPluginEnabled('gearManager')) {
    pillars.push({ icon: '🎒', key: 'gear', title: 'Gear Checklist', desc: 'Gear plugin disabled — n/a', done: false, na: true });
  } else {
    var gearPacked = gc.total > 0 && gc.packed === gc.total;
    var _gearNeedsConfirm = dialerGearNeedsConfirm();
    var _gearConfirmed = dialerGearConfirmed();
    pillars.push({
      icon: '🎒', key: 'gear', title: 'Gear Checklist',
      desc: gc.total > 0
        ? (gc.packed + ' of ' + gc.total + ' items packed'
          + (_gearNeedsConfirm && gearPacked ? ' — confirm the pack' : ''))
        : 'Verify all essential pack items',
      // Packed is not confirmed: the Confirm bar sets packedComplete — and once
      // it has, the tick count stops being a readiness question.
      done: gc.total > 0 && (_gearConfirmed || (gearPacked && !_gearNeedsConfirm)), na: false
    });
  }
  // Campsite pitch — n/a when the plugin is off, and equally n/a on a DAY
  // trip. Marked `na` (not "done") so it leaves the denominator, exactly like
  // the disabled-plugin case: a day trip was otherwise counted as NOT ready
  // for a campsite it is not going to camp at, dragging the readiness score
  // down for work the trip shape makes impossible.
  if (!isPluginEnabled('pitch') || !dialerTripIsOvernight(draft)) {
    pillars.push({
      icon: '🏕️', key: 'pitch', title: 'Campsite Pitch Model',
      desc: !isPluginEnabled('pitch') ? 'Pitch plugin disabled — n/a' : 'Day trip — no overnight camp',
      done: false, na: true
    });
  } else {
    var wind = peakWind(wData);
    // No wind data ⇒ not yet verified (spec: the generic "verify pitch" rule
    // fires instead of declaring the pillar green).
    var pitchDone = wind != null && wind <= 20;
    pillars.push({
      icon: '🏕️', key: 'pitch', title: 'Campsite Pitch Model',
      desc: wind != null ? ('Wind ' + wind + ' km/h at camp') : 'Verify wind deflection & pitch quality',
      done: pitchDone, na: false
    });
  }
  // Crew & Satellite SOS — data-driven (spec §6.2: "emergency channels
  // configured"): done only when an emergency contact is set (the same
  // td_user_profile source as the hero SOS chip). No contact ⇒ pending, so
  // readiness can never claim 100% without an SOS channel.
  //
  // The contact, its editor and the SOS channel all belong to the travelHelper
  // plugin, so with that plugin off the pillar is n/a — it leaves the
  // denominator instead of counting against readiness for a capability the
  // user switched off (user report 2026-11: the dial said 50% READY over this
  // pillar while the companion card — whose sos pillar is already gated — said
  // 100% for the same trip). The crew COUNT stays in the description only: the
  // card scores no crew pillar either, so the two surfaces keep one denominator
  // and one blocker.
  if (!isPluginEnabled('travelHelper')) {
    pillars.push({
      icon: '👥', key: 'crew', title: 'Crew & Satellite SOS',
      desc: 'Emergency Contact plugin disabled — n/a',
      done: false, na: true
    });
  } else {
    var _sosContact = readEmergencyContact();
    var _sosCrew = readCrewCount();
    var _crewReady = !!(_sosContact.name || _sosContact.phone);
    pillars.push({
      icon: '👥', key: 'crew', title: 'Crew & Satellite SOS',
      desc: _crewReady
        ? (_sosCrew > 1 ? _sosCrew + ' crew members synced · emergency contact ready' : 'Emergency contact ready · satellite check ready')
        : 'Set an emergency contact (Profile → Emergency Contact)',
      done: _crewReady, na: false
    });
  }

  var done = 0, pending = 0;
  for (var i = 0; i < pillars.length; i++) {
    if (pillars[i].na) continue;
    if (pillars[i].done) done++; else pending++;
  }
  var pct = (done + pending) === 0 ? 0 : Math.round((done / (done + pending)) * 100);
  return { pillars: pillars, pct: pct, done: done, pending: pending };
}

// Open inspector panel (shared by header button + card tap)
function _openFullPanel() {
  if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
    try { window.globalOpenWidgetFullPanel('TripDialer'); } catch (_) {}
  }
}

// ── Dashboard-surface suggestion engine (spec §12) ─────────────────────────
// When the Trip Dialer sits on the DASHBOARD surface it renders APP-LEVEL
// onboarding/data-gap suggestions (set home, gear closet empty, favourites,
// saved routes, tips, achievements, draft, celestial) instead of trip
// lifecycle suggestions (spec §12 — "suggestions about the app itself rather
// than the active trip"). Rules are strictly plugin-gated + data-gated, and
// dismissal lives under its own key (td_guide_dashboard_dismissed).
// Returns { sugs: [], total: n } so the mount can reuse the shared carousel.
// Draft-in-progress card copy (audit 2026-09 recommendation): the generic
// one-liner became a line that names WHAT is being planned — the widget
// already holds the draft, so "continue planning" can point at the trip.
// Every draft value is escaped: the card body is injected as HTML.

// ONE resolver for "what do we CALL this end of the trip", used by every
// surface in this card that states a place — the draft card's meta line, the
// header trailhead and the waypoint pip. Before it existed each of them read
// `draft.origin`, which is the picker's LABEL, not its name: a start point
// chosen by coordinates stores "38.9840,-3.9298" there and the name beside it,
// so the card printed raw coordinates where a place name was sitting in the very
// same draft (user report).
//
// The rule lives in ONE place — RouteUiHelpers.tripPlaceLabel
// (js/route-ui-helpers.mjs), the module that already owns trip-point naming and
// the "a coordinate is not a name" test — so the full inspector's itinerary
// cannot name the same trip differently. This file is a classic include with no
// imports, so it reaches the owner through the sanctioned `window.RouteUiHelpers`
// bridge, which index-shell.html loads ahead of the widgets. With no bridge the
// raw label is shown: degraded, but never a second opinion about what a place
// is called.
function _draftPlaceLabel(draft, role) {
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (RU && typeof RU.tripPlaceLabel === 'function') {
    try { return RU.tripPlaceLabel(draft, role); } catch (_) {}
  }
  return String((draft && draft[role]) || '');
}

function _draftEndsLabel(draft) {
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (RU && typeof RU.tripEndsLabel === 'function') {
    try { return RU.tripEndsLabel(draft); } catch (_) {}
  }
  var from = _draftPlaceLabel(draft, 'origin');
  var to = _draftPlaceLabel(draft, 'destination');
  if (from && to) return from + ' → ' + to;
  return from || to || '';
}

function _draftCardHtml(locale, draft) {
  var base = _t(locale, 'dashboard.widget.tripDialerDash.draftInProgress',
    'You have a trip draft in progress. Continue planning when you\u2019re ready.');
  var bits = [];
  var from = _draftPlaceLabel(draft, 'origin');
  var to = _draftPlaceLabel(draft, 'destination');
  if (from || to) {
    bits.push(_esc(_t(locale, 'dashboard.widget.tripDialerDash.draftRoute', '{from} → {to}', {
      from: from || '—', to: to || '—'
    })));
  }
  if (draft && draft.startDate) {
    var ms = Date.parse(draft.startDate);
    if (!isNaN(ms)) {
      var label = '';
      try {
        label = new Date(ms).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'short' });
      } catch (_) {}
      if (label) bits.push(_esc(_t(locale, 'dashboard.widget.tripDialerDash.draftDate', 'Departure {date}', { date: label })));
    }
  }
  if (!bits.length) return base;
  return base + ' <span class="tp-sug-draft-meta">' + bits.join(' · ') + '</span>';
}

// How many dashboard cards the feed surfaces before summarising the rest.
var DASH_SUGGESTION_CAP = 4;

// The intake row the "Next on the Trail" card's Log button writes. Set at
// RENDER, because the press must log the amount the card stated — asking the
// timeline again a second later could name the following row. Module scope, so
// a remount between the paint and the press keeps the subject.
var _tpPendingIntake = null;
function _tpSetPendingIntake(entry) { _tpPendingIntake = entry || null; }
function _tpTodayISO() {
  try {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0');
  } catch (_) { return ''; }
}

// Sky & light opportunities moved here from the Insights card (user request
// 2026-11). They are positive, time-boxed conditions — not warnings — so they
// belong in the Trip Dialer's suggestion carousel instead of competing with
// hazards on the Insights card. Both are strictly plugin- and data-gated: no
// cached pass / no engine reading means no card, never a made-up one.
function _pushSkyOpportunities(locale, draft, wData, sugs) {
  // Starlink pass: use the cached celestial snapshot only. A suggestion must
  // not start an expensive CelesTrak/SGP4 fetch.
  if (isPluginEnabled('celestial') && !isSuggestionDismissed('starlink_pass')) {
    try {
      var svc = (typeof window !== 'undefined') ? window.StarlinkDataService : null;
      var snap = (svc && typeof svc.getCached === 'function') ? svc.getCached() : null;
      var passes = (snap && snap.passes && Array.isArray(snap.passes.passes)) ? snap.passes.passes : [];
      if (passes.length) {
        var next = passes[0] || {};
        var at = new Date(next.timeMs != null ? next.timeMs : next.time);
        if (!isNaN(at.getTime())) {
          var when = '';
          try {
            var tf = (typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null;
            when = (tf && typeof tf.formatClock === 'function')
              ? (tf.formatClock(at.getTime()) || '')
              : at.toLocaleTimeString(locale === 'es' ? 'es-ES' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
          } catch (_) { when = ''; }
          sugs.push({
            cls: 'tp-sug-succ tp-tint-teal', icon: _tpI('svgRadio', _tpI('svgSignal', '🛰️')), id: 'tp-sug-starlink',
            title: _t(locale, 'widget.insights.adv.satellitePass', 'Starlink pass tonight {n}', { n: when ? '· ' + when : '' }),
            html: _t(locale, 'widget.insights.adv.satellitePassSub',
              '{n} passes predicted. Look up after dusk — trains of satellites may be visible.',
              { n: passes.length }),
            actionCls: 'tp-btn-action tp-btn-sec',
            actionLabel: _t(locale, 'dashboard.widget.tripDialer.actCelestial', 'Sky Outlook'),
            actionId: 'tp-act-starlink',
            dismissId: 'tp-dsm-starlink', rule: 'starlink_pass', weight: 38
          });
        }
      }
    } catch (_) {}
  }

  // Balanced Light: read the SAME opportunity object the Insights card used to
  // render, so the cloud/rain thresholds stay owned by TripOpportunityEngine.
  if (isPluginEnabled('insights') && isPluginEnabled('weather')
      && !isSuggestionDismissed('balanced_light')) {
    try {
      var engine = (typeof window !== 'undefined' && window.TripOpportunityEngine)
        ? window.TripOpportunityEngine
        : null;
      if (engine && typeof engine.evaluateOpportunities === 'function') {
        var opps = engine.evaluateOpportunities(draft, wData) || [];
        var bal = null;
        for (var i = 0; i < opps.length; i++) {
          if (opps[i] && opps[i].id === 'opp_overcast_diffuse') { bal = opps[i]; break; }
        }
        if (bal) {
          sugs.push({
            cls: 'tp-sug-succ tp-tint-teal', icon: _tpGlyphSvg(bal.icon) || _tpI('svgCloudSun', '☁️'), id: 'tp-sug-balanced-light',
            title: bal.badge || _t(locale, 'widget.insights.opp.badge.balanced', 'Balanced Light'),
            html: _esc(bal.title || '') + (bal.sub ? ' — ' + _esc(bal.sub) : ''),
            actionCls: 'tp-btn-action tp-btn-sec',
            actionLabel: _t(locale, 'dashboard.widget.tripDialer.actForecast', 'View Forecast'),
            actionId: 'tp-act-balanced-light',
            dismissId: 'tp-dsm-balanced-light', rule: 'balanced_light', weight: 42
          });
        }
      }
    } catch (_) {}
  }
}

// On-trail progress seams (audit 2026-09 D9). The REAL check-in store is
// js/waypoint-checkins.mjs (window.WaypointCheckins, key `td_wp_checkins`) and
// the REAL pace math is window.PaceEngine.checkInPace. Both are optional: when
// a seam is absent, or the route has no waypoints / fewer than two located
// check-ins, the rules below render NOTHING rather than inventing progress.
var PACE_BEHIND_MINUTES = 30;

// The route's waypoints — the SAME resolution rule the check-in widget and
// the AT hero band use (shared owner: RouteUiHelpers.readActiveRouteWaypoints,
// so a trip created from a saved route is not read as route-less).
function readTrailWaypoints(draft) {
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.readActiveRouteWaypoints === 'function') {
      return window.RouteUiHelpers.readActiveRouteWaypoints(draft) || [];
    }
  } catch (_) {}
  try {
    if (draft && draft.route && Array.isArray(draft.route.waypoints)) return draft.route.waypoints;
    if (draft && Array.isArray(draft.waypoints)) return draft.waypoints;
  } catch (_) {}
  return [];
}

// Check-ins are route-scoped; read the bucket the trip actually writes.
// The trip WINDOW as a progress fact (user request 2026-11): planned start →
// planned return, anchored on the earliest check-in when the trip actually
// began BEFORE the plan. It needs no GPS, so it is what the bar falls back to
// when nothing has been logged yet — a started trip never reads a dead 0%.
// Ticks are the check-ins (where they happened) plus the plan's ETA for the
// next unlogged stop (where the walker is expected), so the bar shows the walk
// against the plan rather than a bare percentage.
function readTrailWindow(draft) {
  try {
    var startMs = (draft && draft.startDate) ? new Date(draft.startDate).getTime() : NaN;
    if (!isFinite(startMs) || startMs <= 0) return null;
    var endMs = 0;
    try {
      if (typeof window !== 'undefined' && typeof window.atTripWindowEndInfo === 'function') {
        var info = window.atTripWindowEndInfo();
        if (info && info.plannedEndMs) endMs = Number(info.plannedEndMs);
      }
    } catch (_) { endMs = 0; }
    if (!(endMs > startMs)) {
      var durDays = (draft && typeof draft.durationDays === 'number'
        && isFinite(draft.durationDays) && draft.durationDays > 0) ? draft.durationDays : 1;
      endMs = startMs + durDays * 86400000;
    }
    if (!(endMs > startMs)) return null;
    var cis = readTrailCheckins(draft);
    var firstMs = 0;
    var logged = {};
    for (var fi = 0; fi < cis.length; fi++) {
      var fc = cis[fi];
      if (!fc) continue;
      var fts = Number(fc.timestamp);
      if (isFinite(fts) && fts > 0 && (!firstMs || fts < firstMs)) firstMs = fts;
      if (fc.wpId) logged[String(fc.wpId)] = true;
    }
    var anchorMs = (firstMs > 0 && firstMs < startMs) ? firstMs : startMs;
    var span = endMs - anchorMs;
    var pct = Math.max(0, Math.min(100, Math.round((Date.now() - anchorMs) / span * 100)));
    var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
    var clockOf = function (ms) { var d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
    var ticks = [];
    for (var ti = 0; ti < cis.length && ticks.length < 60; ti++) {
      var tc = cis[ti];
      var tts = tc ? Number(tc.timestamp) : NaN;
      if (!isFinite(tts) || !(tts > 0) || tts < anchorMs || tts >= endMs) continue;
      ticks.push({ pct: Math.max(0, Math.min(100, Math.round((tts - anchorMs) / span * 100))), kind: 'checkin', label: clockOf(tts) });
    }
    try {
      var wps = readTrailWaypoints(draft);
      var WCi = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      var TIS = (typeof window !== 'undefined') ? window.TripItinerarySchedule : null;
      if (TIS && wps.length) {
        var nextIdx = -1;
        for (var ni = 0; ni < wps.length; ni++) {
          var nid = (WCi && typeof WCi.waypointId === 'function') ? WCi.waypointId(wps[ni], ni) : ('wp-' + ni);
          if (!logged[String(nid)]) { nextIdx = ni; break; }
        }
        if (nextIdx >= 0) {
          var sched = (typeof TIS.readTripItinerarySchedule === 'function') ? TIS.readTripItinerarySchedule(draft) : null;
          if (!sched && typeof TIS.deriveItinerarySchedule === 'function') sched = TIS.deriveItinerarySchedule(draft);
          var st = (sched && typeof TIS.scheduleStopForWaypoint === 'function')
            ? TIS.scheduleStopForWaypoint(sched, {
                waypointId: (WCi && typeof WCi.waypointId === 'function') ? WCi.waypointId(wps[nextIdx], nextIdx) : '',
                index: nextIdx,
                name: (wps[nextIdx] && wps[nextIdx].name) || ''
              })
            : null;
          var etaRaw = st ? (st.plannedArrivalAt || st.plannedDepartureAt) : null;
          var etaMs = etaRaw ? new Date(etaRaw).getTime() : NaN;
          if (isFinite(etaMs) && etaMs > anchorMs && etaMs < endMs) {
            ticks.push({ pct: Math.max(0, Math.min(100, Math.round((etaMs - anchorMs) / span * 100))), kind: 'next', label: clockOf(etaMs) });
          }
        }
      }
    } catch (_) { /* the plan's ETA is additive; a bad schedule drops the tick */ }
    // The window's own edges travel with the reading: the timeline marks the
    // dashboard bar draws are positioned against the SAME span the fill uses.
    return { pct: pct, ticks: ticks, startMs: anchorMs, endMs: endMs };
  } catch (_) { return null; }
}

function readTrailCheckins(draft) {
  try {
    if (typeof window !== 'undefined' && window.WaypointCheckins &&
        typeof window.WaypointCheckins.loadCheckins === 'function') {
      var key = (typeof window.RouteUiHelpers !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.activeRouteKey === 'function')
        ? window.RouteUiHelpers.activeRouteKey(draft)
        : ((draft && draft.routeId) ? String(draft.routeId) : 'default');
      return window.WaypointCheckins.loadCheckins(window.localStorage, key) || [];
    }
  } catch (_) {}
  return [];
}

// The RUNNING break, read through the store's own reader (the same one the
// hero, the mission clock and the stop timeline use) — null when nothing is
// paused. Read-only on purpose: the dialer shows a pause it may not have
// started, and starting/ending one stays the store's job.
function readTrailBreak(draft) {
  try {
    if (typeof window !== 'undefined' && window.WaypointCheckins
        && typeof window.WaypointCheckins.activeTripBreak === 'function') {
      // The snapshot wraps the SAME store reader; reading through it keeps the
      // dialer's break line and its progress line on one record set. A host
      // sandbox without the import falls through to the store directly rather
      // than letting an undefined binding take the read down with it.
      if (typeof readTrailSnapshot === 'function') {
        var snap = readTrailSnapshot(draft);
        if (snap && snap.ok) return snap.activeBreak || null;
      }
      return window.WaypointCheckins.activeTripBreak(window.localStorage, draft || {}) || null;
    }
  } catch (_) {}
  return null;
}

// ── The check-in chain, counted in ONE place ──────────────────────
// The route waypoints PLUS the RETURN stop. A trip with no destination ends
// back at the trailhead, and that stop is not a route waypoint — it is derived
// from the trip's shape — yet it is the last check-in of the chain (user ask
// 2026-11: "give the Return stop its own canonical waypoint id so it can be
// checked in like the other stops"). Its id comes from the check-in store
// (`RETURN_WP_ID`), so the record it writes is an ordinary check-in record and
// every reader sees one chain, not a route chain with an exception bolted on.
// Every surface that asks "what is left to log?" asks here.
function trailChainState(draft) {
  // The shared snapshot is the ONE answer when its bridges are present; the
  // local count below stays only as the bare-mount fallback (no store).
  try {
    if (typeof readTrailSnapshot === 'function') {
      var snap = readTrailSnapshot(draft);
      if (snap && snap.ok && snap.chain) return snap.chain;
    }
  } catch (_) { /* fall through to the local read */ }
  var wps = readTrailWaypoints(draft);
  var cis = readTrailCheckins(draft);
  var logged = Object.create(null);
  for (var i = 0; i < cis.length; i++) {
    var seen = cis[i] && cis[i].wpId;
    if (seen) logged[String(seen)] = true;
  }
  var loggedCount = 0;
  for (var j = 0; j < wps.length; j++) {
    var wid = '';
    try {
      if (typeof window !== 'undefined' && window.WaypointCheckins
          && typeof window.WaypointCheckins.waypointId === 'function') {
        wid = window.WaypointCheckins.waypointId(wps[j], j);
      }
    } catch (_) { wid = ''; }
    // The store's id rule, restated for a host without the bridge (standalone
    // mounts, sandboxes): its own id, else the index-derived `wp-<n>`. Without
    // this the count silently read 0 of N whenever the bridge was absent.
    if (!wid) wid = (wps[j] && wps[j].id != null && String(wps[j].id)) ? String(wps[j].id) : ('wp-' + j);
    if (logged[String(wid)]) loggedCount++;
  }
  var returnId = 'wp-return';
  try {
    if (typeof window !== 'undefined' && window.WaypointCheckins
        && window.WaypointCheckins.RETURN_WP_ID) {
      returnId = String(window.WaypointCheckins.RETURN_WP_ID);
    }
  } catch (_) { returnId = 'wp-return'; }
  // The RETURN stop exists only for a HAND-BUILT trip that names no
  // destination — a short out-and-back that comes back to the trailhead
  // (user ask 2026-11). A ROUTE-BACKED trip (draft.routeId) already has a shape:
  // its own last waypoint is the end, so adding a Return beside it invented a
  // fourth stop the route never had (audit 2026-11 — this read only
  // `!draft.destination`, which a route trip usually leaves empty).
  var hasReturn = !(draft && draft.destination) && !(draft && draft.routeId);
  var returnLogged = !!(hasReturn && logged[returnId]);
  var total = wps.length + (hasReturn ? 1 : 0);
  var done = loggedCount + (returnLogged ? 1 : 0);
  return {
    waypoints: wps,
    checkins: cis,
    logged: logged,
    loggedCount: loggedCount,
    returnId: returnId,
    hasReturn: hasReturn,
    returnLogged: returnLogged,
    total: total,
    done: done,
    allLogged: wps.length > 0 && done >= total,
    returnOnly: hasReturn && !returnLogged && loggedCount >= wps.length
  };
}

// The NEXT stop, BY NAME — the card has to say WHERE it is asking the reader to
// check in (user request: "the check in should mention what location we are
// checking in"). It resolves through the same id rule `trailChainState` counts
// with, so the card can never name a stop that count has already logged.
// THE INDEX the chain's next press is about. Same id rule as
// `nextTrailStopName`, so the stop a card NAMES and the stop a press LOGS can
// never disagree. -1 when every route stop is already checked in.
function nextTrailStopIndex(chain) {
  var wps = (chain && chain.waypoints) || [];
  var logged = (chain && chain.logged) || {};
  for (var i = 0; i < wps.length; i++) {
    var wid = '';
    try {
      if (typeof window !== 'undefined' && window.WaypointCheckins
          && typeof window.WaypointCheckins.waypointId === 'function') {
        wid = window.WaypointCheckins.waypointId(wps[i], i);
      }
    } catch (_) { wid = ''; }
    if (!wid) wid = (wps[i] && wps[i].id != null && String(wps[i].id)) ? String(wps[i].id) : ('wp-' + i);
    if (!logged[String(wid)]) return i;
  }
  return -1;
}

function nextTrailStopName(chain) {
  var wps = (chain && chain.waypoints) || [];
  var logged = (chain && chain.logged) || {};
  for (var i = 0; i < wps.length; i++) {
    var wid = '';
    try {
      if (typeof window !== 'undefined' && window.WaypointCheckins
          && typeof window.WaypointCheckins.waypointId === 'function') {
        wid = window.WaypointCheckins.waypointId(wps[i], i);
      }
    } catch (_) { wid = ''; }
    if (!wid) wid = (wps[i] && wps[i].id != null && String(wps[i].id)) ? String(wps[i].id) : ('wp-' + i);
    if (logged[String(wid)]) continue;
    var nm = String((wps[i] && (wps[i].name || wps[i].label || wps[i].title)) || '').trim();
    if (nm) return nm;
  }
  return '';
}

// THE PLACE, NOT JUST THE NAME (user request 2026-12-08: "specify what city or
// coordinates we will check in"). A stop may be a named city ("Ciudad Real") or
// nothing but a pin on the route, and the check-in writes a POSITION either way
// — so the card states the name when there is one AND the coordinates it is
// about to log. Resolution is `trailChainState`'s own id rule, so the card can
// never point at a stop that count has already logged.
function trailCoordLabel(lat, lon) {
  var la = Number(lat), lo = Number(lon);
  if (!isFinite(la) || !isFinite(lo)) return '';
  if (la === 0 && lo === 0) return '';
  return la.toFixed(4) + ', ' + lo.toFixed(4);
}

function nextTrailStopPlace(chain, locale) {
  // A loop's last press is the Return stop: it has no waypoint of its own, so
  // it is named by the store's own id (`RETURN_WP_ID`) and no coordinates —
  // the walker is standing at the trailhead it started from.
  if (chain && chain.returnOnly) {
    var retName = _t(locale, 'dashboard.widget.tripDialer.stopReturn', 'Return');
    return { name: retName, coord: '', label: retName };
  }
  var wps = (chain && chain.waypoints) || [];
  var logged = (chain && chain.logged) || {};
  for (var i = 0; i < wps.length; i++) {
    var wid = '';
    try {
      if (typeof window !== 'undefined' && window.WaypointCheckins
          && typeof window.WaypointCheckins.waypointId === 'function') {
        wid = window.WaypointCheckins.waypointId(wps[i], i);
      }
    } catch (_) { wid = ''; }
    if (!wid) wid = (wps[i] && wps[i].id != null && String(wps[i].id)) ? String(wps[i].id) : ('wp-' + i);
    if (logged[String(wid)]) continue;
    var wp = wps[i] || {};
    var nm = String(wp.name || wp.label || wp.title || '').trim();
    var coord = trailCoordLabel(wp.lat, wp.lon);
    if (!nm && !coord) continue;
    return { name: nm, coord: coord, label: (nm && coord) ? (nm + ' · ' + coord) : (nm || coord) };
  }
  return null;
}

function readTrailPace(draft) {
  try {
    // PACE NEEDS A LEG. `checkInPace` compares the first and last located
    // check-in, so it can only say "behind" when the route has somewhere to be
    // behind ON — two stops, and two real positions between them. A
    // single-location route answered a 6,219-minute deficit the moment the
    // trailhead was logged (user report 2026-11: "I just started the route");
    // the record pair it compared was not a leg of this trip. Gated here, on
    // the route's own shape, instead of trusting whatever the bucket holds.
    var wps = readTrailWaypoints(draft);
    if (wps.length < 2) return null;
    if (typeof window !== 'undefined' && window.PaceEngine &&
        typeof window.PaceEngine.checkInPace === 'function') {
      // The comparison base is the TRIP's activity, not the walker default:
      // an 8% climb hike read permanently "behind" a 5 km/h plan, and a ride
      // read absurdly "ahead" of it (audit §3.2). RouteUiHelpers owns the table.
      var _baseKph = 0;
      try {
        if (window.RouteUiHelpers && typeof window.RouteUiHelpers.baseKphForActivity === 'function') {
          _baseKph = Number(window.RouteUiHelpers.baseKphForActivity(draft && draft.activity, 0)) || 0;
        }
      } catch (_) { _baseKph = 0; }
      var res = window.PaceEngine.checkInPace(
        readTrailCheckins(draft), _baseKph > 0 ? { baseKph: _baseKph } : {});
      if (!res || !res.ok || typeof res.minutesAhead !== 'number') return null;
      // A DEFICIT LARGER THAN THE WHOLE TRIP IS NOT THIS TRIP'S DEFICIT. The
      // check-in bucket is route-scoped and keeps recent records, so an earlier
      // attempt on the same route can sit beside today's start; `checkInPace`
      // compares the FIRST and LAST record, and that stale pair measured 6,219
      // minutes (4.3 days) on a four-hour trip seconds after pressing Start
      // (user report 2026-11: "why is showing this? I just started the trip").
      // You cannot be more behind than the entire plan, so anything beyond the
      // trip's own length is a pair from another run, not a pace.
      var plannedMin = 1440;
      try {
        var _pd = Number(draft && draft.durationDays);
        var _ph = Number(draft && draft.durationHours);
        if (isFinite(_pd) && _pd > 0) plannedMin = Math.max(60, _pd * 1440);
        else if (isFinite(_ph) && _ph > 0) plannedMin = Math.max(60, _ph * 60);
      } catch (_) { plannedMin = 1440; }
      if (Math.abs(res.minutesAhead) > plannedMin) return null;
      return res;
    }
  } catch (_) {}
  return null;
}

// The dashboard card TITLE comes from the same rule table the full widget
// renders its Proactive Advisor headings from (trip-dialer-facts.mjs), rather
// than the widget's own name. Every dashboard card used to be titled
// "Trip Dialer" — the widget's name on a gear-closet gap, a missing home base
// and an all-set nudge alike — so the title carried no information at all.
// Resolving it here keeps ONE owner: the rule table already says what each
// rule is called, and a rule added there is titled the day it is emitted.
function _dashCardTitle(locale, rule) {
  return advisorMeta(rule, function (key, fallback) {
    return _t(locale, key, fallback);
  }).heading;
}


function buildDashboardSuggestions(locale, draft, opts) {
  var sugs = [];
  var push = function (s) {
    s.title = _dashCardTitle(locale, s.rule);
    sugs.push(s);
  };
  // A blocking data-gap (home/gear/favs/routes/profile/tips) means the
  // dashboard is NOT fully configured — the all_set_ready "plan your next
  // trip" card must stay silent while setup gaps exist (the gap cards are
  // the right suggestions there). Info-tier cards (achievements, celestial,
  // plugins_discover) and the onboarding fillers (api_key, appearance) do
  // NOT block it: once the foundations are configured, all_set_ready is
  // ALWAYS counted alongside them (user request: the Proactive Advisor
  // showed 2 items but there were 3 — the all_set card was suppressed by
  // the old sugs.length===0 gate).
  var blockingGap = false;

  // draft_in_progress (Tier 3, priority 50, system): when a draft exists the
  // dashboard dialer collapses to ONLY this card (spec §12.4) so the grid is
  // never cluttered with both "continue planning" and onboarding suggestions.
  // The debug surface passes opts.all=true to see the FULL eligible feed
  // (user request: the Suggestion Debug list showed just 1 while a draft was
  // in progress) — the grid collapse stays the default.
  var draftHere = null;
  try {
    if (typeof window !== 'undefined' && typeof window.globalGetDesignerDraft === 'function') {
      draftHere = window.globalGetDesignerDraft();
    }
  } catch (_) {}
  if (!draftHere && draft && typeof draft === 'object') {
    draftHere = draft;
  }
  // A live trip is not a suggestion — it is the state of the world. Resolve it
  // BEFORE the draft collapse so a running trip can never be hidden behind a
  // "continue planning" card (audit 2026-09).
  var liveTrip = hasActiveTripInProgress();
  // A brand-new account: nothing completed, nothing live. The onboarding
  // fillers read this to outrank the setup-gap cards — see api_key_missing.
  var isNewUserDash = (readTripCount() === 0 && !liveTrip);
  if (draftHere && !isDashboardSuggestionDismissed('draft_in_progress')) {
    // The food gap rides the draft card ITSELF (user report 2026-11: "Trip
    // dialer I still don't see any suggestions about Meals i.e if the user
    // hasn't added any"). The dashboard collapses to ONE card while a draft is
    // in progress (spec §12.4), so a separate meals card would sit behind the
    // carousel's "2 of 2" — a suggestion nobody turns to. The gap is the
    // draft's own, so the draft's card names it, and its button is the same
    // door the planner panel's own "Add your first meal" opens.
    //
    // NO BRIEF, NO LINE: `mealPlanBrief` answers null when it cannot reach a
    // seam, and turning that into "0% planned" would be a fabricated
    // measurement. A plan WITH picks is `meal_plan_check`'s measurement on the
    // trip feed; this card speaks only for the EMPTY plan.
    if (isPluginEnabled('hydrationNutrition')) {
      var dashMeals = null;
      try { dashMeals = mealPlanBrief(draftHere); } catch (_) { dashMeals = null; }
    }
    push({
      cls: '', icon: _tpI('svgCompass', '🧭'), id: 'tp-dash-sug-draft',
      html: _draftCardHtml(locale, draftHere),
      // Draft not yet created/deployed — continue planning in the designer.
      actionCls: 'tp-btn-action', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actResumeTrip', 'Continue planning'), actionId: 'tp-dash-act-draft',
      dismissId: 'tp-dash-dsm-draft', rule: 'draft_in_progress',
      weight: 50, dashRule: true, pluginId: 'system', action: 'Continue planning'
    });
    // The draft collapse is skipped while a trip is live: the feed keeps the
    // active-trip card (weighted above the info tier) alongside it, instead of
    // replacing the live-trip message with a planning nudge.
    if (!(opts && opts.all) && !liveTrip) {
      return { sugs: sugs, total: sugs.length };
    }
  }

  // no_home_location (Tier 1, 100, weather): no home base configured.
  if (isPluginEnabled('weather') && !isDashboardSuggestionDismissed('no_home_location')) {
    var home = readHomeLocation();
    if (!home) {
      blockingGap = true;
      push({
        cls: 'tp-sug-warn', icon: _tpI('svgPin', '📍'), id: 'tp-dash-sug-home',
        html: _t(locale, 'dashboard.widget.tripDialerDash.noHomeLocation',
          'No home location is set. Set your base for weather, sunrise, and trip insights.'),
        actionCls: 'tp-btn-action tp-btn-warn', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actSetHome', 'Set Home'), actionId: 'tp-dash-act-home',
        dismissId: 'tp-dash-dsm-home', rule: 'no_home_location',
        weight: 100, dashRule: true, pluginId: 'weather', action: 'Set Home'
      });
    }
  }

  // gear_closet_empty (Tier 2, 90, gearManager).
  if (isPluginEnabled('gearManager') && !isDashboardSuggestionDismissed('gear_closet_empty')) {
    if (readGearItemCount() === 0) {
      blockingGap = true;
      push({
        cls: 'tp-sug-warn', icon: _tpI('svgBox', '🎒'), id: 'tp-dash-sug-gear',
        html: _t(locale, 'dashboard.widget.tripDialerDash.emptyGearCloset',
          'Your gear closet is empty. Add items or import to track what you carry.'),
        actionCls: 'tp-btn-action tp-btn-warn', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actAddGear', 'Add Items'), actionId: 'tp-dash-act-gear',
        action2Cls: 'tp-btn-action tp-btn-sec', action2Label: _t(locale, 'dashboard.widget.tripDialerDash.actImportGear', 'Import'), action2Id: 'tp-dash-act-import',
        dismissId: 'tp-dash-dsm-gear', rule: 'gear_closet_empty',
        weight: 90, dashRule: true, pluginId: 'gearManager', action: 'Add Items / Import'
      });
    }
  }

  // favourites_empty (Tier 2, 88, locations).
  if (isPluginEnabled('locations') && !isDashboardSuggestionDismissed('favourites_empty')) {
    if (readFavouritesCount() === 0) {
      blockingGap = true;
      push({
        cls: '', icon: _tpI('svgStar', _tpI('svgSparkle', '🌟')), id: 'tp-dash-sug-fav',
        html: _t(locale, 'dashboard.widget.tripDialerDash.emptyFavourites',
          'You have no favourite locations saved. Add places to build your go-to spots.'),
        actionCls: 'tp-btn-action', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actAddFavourite', 'Add Favourite'), actionId: 'tp-dash-act-fav',
        dismissId: 'tp-dash-dsm-fav', rule: 'favourites_empty',
        weight: 88, dashRule: true, pluginId: 'locations', action: 'Add Favourite'
      });
    }
  }

  // no_saved_routes (Tier 2, 85, map).
  if (isPluginEnabled('map') && !isDashboardSuggestionDismissed('no_saved_routes')) {
    if (readSavedRoutesCount() === 0) {
      blockingGap = true;
      push({
        cls: '', icon: _tpI('svgMap', '🗺️'), id: 'tp-dash-sug-routes',
        html: _t(locale, 'dashboard.widget.tripDialerDash.noSavedRoutes',
          'No saved routes yet. Save routes to plan future adventures.'),
        actionCls: 'tp-btn-action', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actSaveRoute', 'Save a Route'), actionId: 'tp-dash-act-routes',
        dismissId: 'tp-dash-dsm-routes', rule: 'no_saved_routes',
        weight: 85, dashRule: true, pluginId: 'map', action: 'Save a Route'
      });
    }
  }

  // profile_incomplete (Tier 3, 75, system): the user hasn't completed their
  // profile — no name to show and/or no avatar/photo. Profile is core (not
  // plugin-gated). The action opens the Profile panel, where the single-name
  // edit persists server-side (POST /api/auth/profile).
  if (!isDashboardSuggestionDismissed('profile_incomplete')) {
    var profile = readProfileIncomplete();
    if (profile.noName || profile.noAvatar) {
      blockingGap = true;
      var profHtml = (profile.noName && profile.noAvatar)
        ? _t(locale, 'dashboard.widget.tripDialerDash.profileIncompleteBoth',
            'Add your name and a profile photo to personalize your dashboard.')
        : profile.noName
          ? _t(locale, 'dashboard.widget.tripDialerDash.profileIncompleteName',
              'Add your name to personalize your dashboard.')
          : _t(locale, 'dashboard.widget.tripDialerDash.profileIncompleteAvatar',
              'Add a profile photo to personalize your dashboard.');
      push({
        cls: '', icon: _tpI('svgUser', '👤'), id: 'tp-dash-sug-profile',
        html: profHtml,
        actionCls: 'tp-btn-action', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actCompleteProfile', 'Complete Profile'), actionId: 'tp-dash-act-profile',
        dismissId: 'tp-dash-dsm-profile', rule: 'profile_incomplete',
        weight: 75, dashRule: true, pluginId: 'system', action: 'Complete Profile'
      });
    }
  }

  // tips_not_started (Tier 3, 70, travelHelper). The rule id stays
  // `tips_not_started` (a dismissal key is user data — renaming it would
  // resurrect a suggestion the user dismissed), but the GATE is the plugin that
  // owns the tips widgets: the `tips` id was retired into `travelHelper`, and
  // `isPluginEnabled('tips')` now fails closed, which would have deleted this
  // suggestion without a trace.
  if (isPluginEnabled('travelHelper') && !isDashboardSuggestionDismissed('tips_not_started')) {
    if (readTipsViewed() === 0) {
      blockingGap = true;
      push({
        cls: '', icon: _tpI('svgSparkle', '💡'), id: 'tp-dash-sug-tips',
        html: _t(locale, 'dashboard.widget.tripDialerDash.noTipsViewed',
          'Haven\u2019t checked the travel tips yet? Quick safety & prep advice inside.'),
        actionCls: 'tp-btn-action', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actViewTips', 'View Tips'), actionId: 'tp-dash-act-tips',
        dismissId: 'tp-dash-dsm-tips', rule: 'tips_not_started',
        weight: 70, dashRule: true, pluginId: 'travelHelper', action: 'View Tips'
      });
    }
  }

  // achievements_unlocked (Tier 3, 60, achievements): 3+ unlocked.
  if (isPluginEnabled('achievements') && !isDashboardSuggestionDismissed('achievements_unlocked')) {
    var ach = readAchievementCount();
    if (ach >= 3) {
      push({
        cls: 'tp-sug-succ', icon: _tpI('svgTrophy', '🏅'), id: 'tp-dash-sug-ach',
        html: _t(locale, 'dashboard.widget.tripDialerDash.achievementsUnlocked',
          '{n} achievements unlocked. Check your progress and what\u2019s next.', { n: ach }),
        actionCls: 'tp-btn-action tp-btn-sec', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actViewAchievements', 'View Achievements'), actionId: 'tp-dash-act-ach',
        dismissId: 'tp-dash-dsm-ach', rule: 'achievements_unlocked',
        weight: 60, dashRule: true, pluginId: 'achievements', action: 'View Achievements'
      });
    }
  }

  // nearby_celestial_event (Tier 4, 40, celestial): New/Full Moon via the
  // same seam as the AT celestial_event rule.
  if (isPluginEnabled('celestial') && !isDashboardSuggestionDismissed('nearby_celestial_event')) {
    try {
      var lunarInfo = null;
      if (typeof window !== 'undefined' && typeof window.atComputeLunarPhase === 'function') {
        lunarInfo = window.atComputeLunarPhase(null);
      }
      if (lunarInfo && (lunarInfo.phaseName === 'New Moon' || lunarInfo.phaseName === 'Full Moon')) {
        var isNew = lunarInfo.phaseName === 'New Moon';
        push({
          cls: 'tp-sug-succ', icon: isNew ? _tpI('svgSparkle', '✨') : _tpI('svgMoon', '🌕'), id: 'tp-dash-sug-celestial',
          html: isNew
            ? _t(locale, 'dashboard.widget.tripDialerDash.nearbyCelestialEventNew',
                'New Moon tonight — optimal dark skies for stargazing.')
            : _t(locale, 'dashboard.widget.tripDialerDash.nearbyCelestialEventFull',
                'Full Moon tonight — bright moonlight along the route.'),
          actionCls: 'tp-btn-action tp-btn-sec', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actSkyOutlook', 'Sky Outlook'), actionId: 'tp-dash-act-celestial',
          dismissId: 'tp-dash-dsm-celestial', rule: 'nearby_celestial_event',
          weight: 40, dashRule: true, pluginId: 'celestial', action: 'Sky Outlook'
        });
      }
    } catch (_) {}
  }

  // plugins_discover (Tier 5, 30, system): the user has switched off
  // toggleable plugins. Discovery-tier filler so the dashboard never looks
  // "out of ideas" when the data gaps are handled — the user can re-enable
  // or explore what each plugin unlocks.
  if (!isDashboardSuggestionDismissed('plugins_discover')) {
    var off = readDisabledToggleablePlugins();
    if (off.length > 0) {
      // Plugins are a PRO surface: every plugin toggle is Pro-gated, so a Basic
      // user cannot act on "Manage Plugins" at all — the card invited them to
      // discover something they are not able to switch on (user report: "more
      // for pro user … if basic user show some suggestion about upgrading to
      // PRO"). For them the same card names the real next step. The tier is a
      // resolved fact, not a guess: with neither tier seam present the
      // historical Pro copy stands.
      var proTier = true;
      try {
        if (typeof window !== 'undefined') {
          if (typeof window.globalIsProUser === 'function') proTier = !!window.globalIsProUser();
          else if (typeof window.globalGetUserTier === 'function') proTier = window.globalGetUserTier() === 'pro';
        }
      } catch (_) { proTier = true; }
      // Cap the label list at 3 names (the count stays accurate via {n});
      // a long tail never wraps the card. Singular copy when exactly one
      // plugin is off ("1 plugin is off", not "1 plugins are off").
      var names = [];
      for (var pi = 0; pi < Math.min(off.length, 3); pi++) names.push(off[pi].label);
      var listTxt = names.join(', ');
      if (off.length > 3) listTxt += ', …';
      var plugKey = off.length === 1 ? 'disabledPluginsOne' : 'disabledPlugins';
      push({
        cls: 'tp-tint-slate', icon: proTier ? _tpI('svgSettings', '🔌') : _tpI('svgTrophy', '👑'), id: 'tp-dash-sug-plugins',
        html: proTier
          ? _t(locale, 'dashboard.widget.tripDialerDash.' + plugKey,
              off.length === 1
                ? '1 plugin is off — discover what it unlocks: {list}.'
                : '{n} plugins are off — discover what they unlock: {list}.',
              { n: off.length, list: listTxt })
          : _t(locale, 'dashboard.widget.tripDialerDash.disabledPluginsPro',
              '{n} plugins are off. Plugins are an Advanced feature — switch to Advanced to turn them on.',
              { n: off.length, list: listTxt }),
        actionCls: 'tp-btn-action tp-btn-sec',
        actionLabel: proTier
          ? _t(locale, 'dashboard.widget.tripDialerDash.actManagePlugins', 'Manage Plugins')
          : _t(locale, 'dashboard.widget.tripDialerDash.actUpgradePro', 'Upgrade to Pro'),
        actionId: 'tp-dash-act-plugins',
        dismissId: 'tp-dash-dsm-plugins', rule: 'plugins_discover',
        weight: 30, dashRule: true, pluginId: 'system',
        action: proTier ? 'Manage Plugins' : 'Upgrade to Pro'
      });
    }
  }

  // active_trip_inprogress (user report): an ACTIVE trip is under way, so the
  // dashboard must NEVER fall through to "plan your next adventure". It
  // surfaces the live trip instead and outranks all_set_ready + the onboarding
  // fillers. Fires whenever the dashboard is configured (no blocking gap).
  // Weight 95: a live trip outranks every card that can coexist with it (the
  // setup gap at 80, appearance at 70, achievements at 60 …). It sat at 12,
  // below the cosmetic fillers, so "your trip is live" was never the first
  // thing the user saw (audit 2026-09).
  if (!blockingGap && !isDashboardSuggestionDismissed('active_trip_inprogress')
      && liveTrip) {
    push({
      cls: 'tp-sug-succ', icon: _tpI('svgTarget', '🎯'), id: 'tp-dash-sug-active-trip',
      html: _t(locale, 'dashboard.widget.tripDialerDash.activeTripInProgress',
        'Your trip is live — track progress on the Active Trip surface.'),
      actionCls: 'tp-btn-action tp-btn-succ', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actViewActiveTrip', 'View Active Trip'), actionId: 'tp-dash-act-active-trip',
      dismissId: 'tp-dash-dsm-active-trip', rule: 'active_trip_inprogress',
      weight: 95, dashRule: true, pluginId: 'system', action: 'View Active Trip'
    });
  }

  // Onboarding fillers (verge-tier, Sparrow: API key + personalization):
  // these render when nothing more important claimed the feed — no data gap,
  // no discovery, no active trip — so a brand-new dashboard never falls
  // straight through to the passive "All set" hint before the user has
  // connected a key or made the dashboard their own. Each has its own
  // dismissal; both outrank all_set_ready's Plan New Trip card.
  //
  // ONE exception, and it is the state the rule was written for: a NEW user.
  // A fresh account always has setup gaps (no home base, empty gear closet,
  // no favourites/routes, tips unread), so `blockingGap` is always true there
  // — the `!blockingGap` gate made the key card unreachable for precisely the
  // person who had never connected a key, and the dialer opened on "View
  // Tips" (user request 2026-11: the Connect API Key card must be the first
  // suggestion a new user sees).

  // api_key_missing (fill): a key-requiring plugin is on but its provider
  // key isn't configured, so that surface runs on demo data. Common right
  // after signup — connecting the key flips live data on. Opens the
  // API-keys section of Preferences. Fires on a configured dashboard (no
  // blocking gap) alongside the info/all-set cards, and on a NEW user's
  // dashboard alongside the setup gaps.
  if ((!blockingGap || isNewUserDash) && !isDashboardSuggestionDismissed('api_key_missing')) {
    var missingKey = readMissingApiKeyPlugin();
    if (missingKey) {
      // Name the ACTUAL missing key (user request: a valid OpenWeather key
      // still showed "unlock live weather and sky data" when only a
      // different provider key was absent — the generic copy implied the
      // live weather was locked). Weather/geolocation/map share the
      // demo-data fallback story; the copy names the provider so the card
      // never misattributes the gap.
      var apiKeyCopyKey = 'dashboard.widget.tripDialerDash.apiKeyMissing';
      var apiKeyCopy = 'Connect your API keys to unlock live weather and sky data.';
      var apiKeyIcon = _tpI('svgKey', _tpI('svgSettings', '🔑'));
      var apiKeyActionKey = 'dashboard.widget.tripDialerDash.actAddApiKey';
      var apiKeyAction = 'Connect API Key';
      if (missingKey.id === 'weather') {
        apiKeyCopyKey = 'dashboard.hero.demoWeather.note';
        apiKeyCopy = 'Using demo weather — add an OpenWeather key for real forecast & warnings.';
        apiKeyIcon = '⚠️';
        apiKeyActionKey = 'dashboard.hero.demoWeather.action';
        apiKeyAction = 'Add key';
      } else if (missingKey.id === 'celestial') {
        apiKeyCopyKey = 'dashboard.widget.tripDialerDash.apiKeyMissingCelestial';
        apiKeyCopy = 'Connect your NASA API key to unlock live sky data.';
      } else if (missingKey.id === 'map') {
        apiKeyCopyKey = 'dashboard.widget.tripDialerDash.apiKeyMissingMap';
        apiKeyCopy = 'Connect your OpenRouteService API key to unlock live route data.';
      }
      push({
        cls: 'tp-tint-sky', icon: apiKeyIcon, id: 'tp-dash-sug-apikey',
        html: _t(locale, apiKeyCopyKey, apiKeyCopy),
        actionCls: 'tp-btn-action tp-btn-warn', actionLabel: _t(locale, apiKeyActionKey, apiKeyAction), actionId: 'tp-dash-act-apikey',
        dismissId: 'tp-dash-dsm-apikey', rule: 'api_key_missing',
        // TODO 16: for new users the missing key is the most important first
        // task — the card leads the feed above the setup-gap cards (100) and
        // the carousel opens on it. For an established account it stays a
        // filler behind everything that has real data behind it.
        weight: isNewUserDash ? 1000 : 80,
        dashRule: true, pluginId: missingKey.id, action: 'Connect API Key'
      });
    }
  }

  // default_home_location (new user): first-run seeds London as a fallback base.
  // Prompt new users to set their real location right after connecting an API key.
  if (isNewUserDash && !isDashboardSuggestionDismissed('default_home_location')) {
    var defaultHome = readHomeLocation();
    if (defaultHome && isDefaultHomeLocation(defaultHome)) {
      push({
        cls: 'tp-tint-sky', icon: _tpI('svgPin', '📍'), id: 'tp-dash-sug-default-home',
        html: _t(locale, 'dashboard.widget.tripDialerDash.defaultHomeLocation',
          'Your home location is set to London by default. Update it for accurate weather, sunrise, and trip insights.'),
        actionCls: 'tp-btn-action tp-btn-sec',
        actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actChangeLocation', 'Change Location'),
        actionId: 'tp-dash-act-default-home',
        dismissId: 'tp-dash-dsm-default-home',
        rule: 'default_home_location',
        // New-user onboarding order: Connect API Key (1000) first, then location.
        weight: 990,
        dashRule: true,
        pluginId: 'weather',
        action: 'Change Location'
      });
    }
  }

  // appearance_personalize (fill, system): the theme/tint has never been
  // touched. Personalization nudge for a brand-new dashboard so it doesn't
  // feel "finished" before anything is configured (user request) — the user
  // can set a color tint, backdrop, or leave it as-is and dismiss. Fires on
  // a configured dashboard (no blocking gap) alongside the info/all-set cards.
  if (!blockingGap && !isDashboardSuggestionDismissed('appearance_personalize')) {
    if (readAppearanceUntouched()) {
      push({
        cls: 'tp-tint-slate', icon: _tpI('svgPalette', _tpI('svgSettings', '🎨')), id: 'tp-dash-sug-appearance',
        html: _t(locale, 'dashboard.widget.tripDialerDash.appearancePersonalize',
          'Make it yours — pick a color tint or backdrop to personalize the dashboard.'),
        actionCls: 'tp-btn-action tp-btn-sec', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actAppearance', 'Customize Look'), actionId: 'tp-dash-act-appearance',
        dismissId: 'tp-dash-dsm-appearance', rule: 'appearance_personalize',
        weight: 70, dashRule: true, pluginId: 'system', action: 'Customize Look'
      });
    }
  }

  // weather_planning_window (dynamic, weather): live weather at the user's
  // base (home location, or the draft origin when a draft exists) shows a
  // clear window within the next 2-48h → suggest planning the trip start
  // then (user request: the dialer should point at good weather windows).
  // Data-gated: only fires with LIVE (non-demo) data — nextGoodWeatherWindow
  // returns null for demo payloads, so the card never fabricates a window.
  if (!blockingGap && !hasActiveTripInProgress()
      && !isDashboardSuggestionDismissed('weather_planning_window')
      && isPluginEnabled('weather')) {
    try {
      var homeLoc = readHomeLocation();
      var wOrigin = (draft && draft.origin) || (homeLoc && homeLoc.name) || null;
      if (wOrigin) {
        var wWin = readWeatherData({ origin: wOrigin, forecastSource: 'live' });
        var winSpan = nextGoodWeatherWindowSpan(wWin, { minHours: 2, maxHours: 48 });
        if (winSpan) {
          // The span (start + LENGTH) travels to the rule's click handler: the
          // CTA seeds the new trip's duration from the window it names. Set at
          // render time because the click cannot re-scan the forecast.
          setPendingWeatherWindow(winSpan);
          push({
            cls: 'tp-sug-succ', icon: _tpI('svgClock', '⏱️'), id: 'tp-dash-sug-weather-window',
            html: _t(locale, 'dashboard.widget.tripDialerDash.weatherWindow',
              'Clear weather window in ~{h}h — ideal for planning your trip start.', { h: winSpan.startOffset }),
            actionCls: 'tp-btn-action tp-btn-succ', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actWeatherWindow', 'Plan in the Window'), actionId: 'tp-dash-act-weather-window',
            dismissId: 'tp-dash-dsm-weather-window', rule: 'weather_planning_window',
            weight: 45, dashRule: true, pluginId: 'weather', action: 'Plan in the Window'
          });
        }
      }
    } catch (_) {}
  }

  // trip_history (dynamic, system): the user has completed trips in the
  // archive → suggest reviewing them / planning the next one from what
  // worked (user request: history should feed the dialer). Data-gated:
  // only fires when td_trip_history (or the trips count) is > 0.
  if (!blockingGap && !hasActiveTripInProgress()
      && !isDashboardSuggestionDismissed('trip_history')) {
    var tripCount = readTripCount();
    if (tripCount > 0) {
      push({
        cls: 'tp-tint-slate', icon: _tpI('svgBook', '📜'), id: 'tp-dash-sug-history',
        html: _t(locale, 'dashboard.widget.tripDialerDash.tripHistory',
          'You\u2019ve completed {n} trip(s) — revisit them or plan your next adventure.', { n: tripCount }),
        actionCls: 'tp-btn-action tp-btn-sec', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actTripHistory', 'View Trip History'), actionId: 'tp-dash-act-history',
        dismissId: 'tp-dash-dsm-history', rule: 'trip_history',
        weight: 35, dashRule: true, pluginId: 'system', action: 'View Trip History'
      });
    }
  }

  // all_set_ready (Tier 0, forward action): when the dashboard is fully
  // configured — no draft (that early-returns above), no data-gap (the
  // blockingGap flag is false), no active trip — the dialer must still offer
  // a useful next step instead of a passive dead-end. ALWAYS counted on a
  // configured dashboard, even alongside info cards (achievements,
  // celestial) and the onboarding fillers (user request: the Proactive
  // Advisor showed 2 items but there were 3 — all_set_ready was suppressed
  // by the old sugs.length===0 gate). One-tap trips the shell into the Trip
  // Designer.
  if (!blockingGap && !hasActiveTripInProgress()
      && !isDashboardSuggestionDismissed('all_set_ready')) {
    push({
      cls: 'tp-sug-succ', icon: _tpI('svgCompass', '🧭'), id: 'tp-dash-sug-ready',
      html: _t(locale, 'dashboard.widget.tripDialerDash.allSetReady',
        'Everything\u2019s ready. Plan your next adventure.'),
      actionCls: 'tp-btn-action tp-btn-succ', actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actPlanTrip', 'Plan New Trip'), actionId: 'tp-dash-act-plan-trip',
      dismissId: 'tp-dash-dsm-ready', rule: 'all_set_ready',
      weight: 10, dashRule: true, pluginId: 'system', action: 'Plan New Trip'
    });
  }

  // Deterministic sort by priority (highest first).
  sugs.sort(function (a, b) { return (b.weight || 0) - (a.weight || 0); });

  // Cap the feed (audit 2026-09 recommendation): a brand-new dashboard can
  // queue a dozen eligible cards, and paging through them one at a time buried
  // the important ones. Surface the top N and ONE summary card for the rest,
  // so "there is more to do" is visible without turning the carousel into a
  // chore. The summary is a real card with a real action — never an action-less
  // tally (same rule as D4).
  // opts.all (the full-eligible-feed seam the debug surface and the tests use)
  // bypasses the cap, exactly as it bypasses the draft collapse.
  if (!(opts && opts.all) && sugs.length > DASH_SUGGESTION_CAP) {
    var hiddenCount = sugs.length - DASH_SUGGESTION_CAP;
    sugs = sugs.slice(0, DASH_SUGGESTION_CAP);
    sugs.push({
      cls: 'tp-tint-slate', icon: _tpI('svgPlus', '➕'), id: 'tp-dash-sug-more',
      html: _t(locale, 'dashboard.widget.tripDialerDash.moreItems',
        '{n} more setup items are queued — work through them a few at a time.',
        { n: hiddenCount }),
      actionCls: 'tp-btn-action tp-btn-sec',
      actionLabel: _t(locale, 'dashboard.widget.tripDialerDash.actReviewAll', 'Review Preferences'),
      actionId: 'tp-dash-act-more',
      dismissId: 'tp-dash-dsm-more', rule: 'more_items',
      weight: 1, dashRule: true, pluginId: 'system', action: 'Review Preferences'
    });
  }

  return { sugs: sugs, total: sugs.length };
}

function _wireCardInspectorClick(slotEl) {
  if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
  if (slotEl.__tpFullWired) return;
  slotEl.__tpFullWired = true;
  var onClick = function (ev) {
    var target = ev && ev.target;
    var interactive = target && target.closest
      ? target.closest('button, a, input, select, textarea, [role="button"]')
      : null;
    if (interactive) return;
    _openFullPanel();
  };
  slotEl.__tpFullClick = onClick;
  slotEl.addEventListener('click', onClick);
}

// ── Dashboard radar cells: one delegated listener for the whole strip ──────
// Delegated on the slot (not per cell) because the strip is rebuilt by
// innerHTML on every mount and every live-sync, so per-cell listeners would
// have to be re-attached on each repaint — the same one-owner argument as
// wireCardToggle (AGENTS: wire on every repaint, not once).
//
// The panel is opened by NAME through globalOpenWidgetFullPanel, which is the
// single owner of that mapping (PANEL_MAP first, then the `XFull` variant,
// then a convention mount function). The radar deliberately never hard-codes a
// panel id, so it cannot drift from the registry.
function _wireRadarCellClick(slotEl) {
  if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
  if (slotEl.__tpRadarWired) return;
  slotEl.__tpRadarWired = true;
  var onClick = function (ev) {
    var t = ev && ev.target;
    var cell = t && t.closest ? t.closest('[data-tp-radar],[data-tp-profile-section],[data-tp-loc-info]') : null;
    if (!cell) return;
    // The Home Base cell does the SAME THING as the topbar location badge
    // (user request 2026-11: "should do the same as tapping [the topbar
    // badge]"). Both are the home-base entry point, so both open the
    // set-location editor through the ONE seam the topbar uses —
    // `globalRightInspector.mountPanel('set-location')` — with the same
    // globalShowPanel fallback. Two entries to the same fact must not open
    // two different surfaces (the cell used to open the read-only place
    // sheet, which is a dead end when the user wanted to CHANGE the base).
    if (cell.hasAttribute && cell.hasAttribute('data-tp-loc-info')) {
      try {
        if (typeof window !== 'undefined' && window.globalRightInspector
            && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('set-location');
          return;
        }
      } catch (_) { /* fall through to the panel seam */ }
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('set-location');
        }
      } catch (_) { /* best-effort, like every other cell action */ }
      return;
    }
    // A cell that EDITS the fact it shows is a different control from one that
    // opens a widget panel: the emergency contact cell asks the profile for its
    // emergency section, through the one seam that knows where that editor
    // lives (and owns the "setup unavailable" toast).
    var profileSection = cell.getAttribute && cell.getAttribute('data-tp-profile-section');
    if (profileSection) {
      try {
        if (profileSection === 'emergency' && typeof window !== 'undefined'
            && typeof window.atOpenEmergencySetup === 'function') {
          window.atOpenEmergencySetup();
          return;
        }
        if (typeof window !== 'undefined' && window.globalRightInspector
            && typeof window.globalRightInspector.mountPanel === 'function'
            && window.globalRightInspector.mountPanel('profile', { section: profileSection })) return;
        if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('profile');
        }
      } catch (_) { /* the inspector reports its own failures */ }
      return;
    }
    var name = cell.getAttribute && cell.getAttribute('data-tp-radar');
    if (!name) return;
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      try { window.globalOpenWidgetFullPanel(name); } catch (_) { /* best-effort, like every other cell action */ }
    }
  };
  slotEl.__tpRadarClick = onClick;
  slotEl.addEventListener('click', onClick);
}

// ── Timeline marks on the progress bar: one delegated listener ────────────
// The marks are rebuilt with the bar on every mount, so a per-mark listener
// would die with its own innerHTML. The seam that owns the row —
// `atTimelineFocusRow` in the Active Trip view — switches to the Timeline tab
// and scrolls to it; this surface never builds a second copy of that route.
// ── The live water cell is a DOOR ──────────────────────────────────────────
// User request 2026-11-21: tapping it should do the same as the Trip Dialer
// card's Water cell — open the on-trail intake log. The card owns that
// resolution (window.TripDialerCompanionCard.runTrailAction), the shell loads
// that bridge before this widget, so this surface delegates rather than growing
// a second copy of the same sequence.
// ── The live weather cell is a DOOR (user request 2026-11-21: "for the weather
// do the same" as the water cell). It opens the Forecast surface through the
// SAME order this widget's conditions row already uses — full panel first, the
// shell's weather surface second — so one row cannot have two behaviours.
function _wireSunDoor(slotEl) {
  if (!slotEl || typeof slotEl.querySelector !== 'function') return;
  var btn = null;
  try { btn = slotEl.querySelector('#tp-metric-sun'); } catch (_) { btn = null; }
  if (!btn || btn._tpSunWired || typeof btn.addEventListener !== 'function') return;
  btn._tpSunWired = true;
  btn.addEventListener('click', function (ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    try {
      if (typeof window === 'undefined') return;
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        window.globalOpenWidgetFullPanel('Forecast');
      } else if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('forecast');
      }
    } catch (_) { /* the panel reports its own failures */ }
  });
}

function _wireWaterDoor(slotEl) {
  if (!slotEl || typeof slotEl.querySelector !== 'function') return;
  // BOTH live cells are the same door (user request 2026-11-21: tapping the
  // meals badge should open what the water cell opens): Hydration & Nutrition
  // owns the water and the meals half of one plan, so one resolver opens it.
  var ids = ['tp-metric-water', 'tp-metric-meals'];
  for (var i = 0; i < ids.length; i++) {
    var btn = null;
    try { btn = slotEl.querySelector('#' + ids[i]); } catch (_) { btn = null; }
    if (!btn || btn._tpWaterWired || typeof btn.addEventListener !== 'function') continue;
    btn._tpWaterWired = true;
    btn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      try {
        var TDC = (typeof window !== 'undefined') ? window.TripDialerCompanionCard : null;
        if (TDC && typeof TDC.runTrailAction === 'function') TDC.runTrailAction('trail-water');
      } catch (_) { /* the card reports what it could not open */ }
    });
  }
}

function _wireProgressMarkClick(slotEl) {
  if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
  if (slotEl.__tpTlMarkWired) return;
  slotEl.__tpTlMarkWired = true;
  var onClick = function (ev) {
    var t = ev && ev.target;
    var mark = (t && t.closest) ? t.closest('[data-tp-tl-at]') : null;
    if (!mark) return;
    if (ev && ev.stopPropagation) ev.stopPropagation();
    var at = Number(mark.getAttribute && mark.getAttribute('data-tp-tl-at'));
    var kind = (mark.getAttribute && mark.getAttribute('data-tp-tl-kind')) || '';
    try {
      if (typeof window !== 'undefined' && typeof window.atTimelineFocusRow === 'function') {
        window.atTimelineFocusRow(at, kind);
        return;
      }
    } catch (_) { /* fall through to the honest hint */ }
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t(detectLocale(), 'dashboard.widget.tripDialer.timelineUnavailable',
          'Open Active Trip to see the timeline.'), 'info');
      }
    } catch (_) { /* the toast is best-effort */ }
  };
  slotEl.__tpTlMarkClick = onClick;
  slotEl.addEventListener('click', onClick);
}

// ── Dashboard radar block (trip_dialer_v2_mockup §13) ───────────────────────
// App-level prep telemetry for the DASHBOARD surface: Home Base / Gear
// Closet / Saved Routes / Favourites. Renders in every phase on the
// dashboard (the dashboard surface owns no trip lifecycle); the trip-level
// trackers stay on the Active Trip surface.
// `target` is the name of the WIDGET whose panel this cell opens, and it is
// optional on purpose: a cell becomes a real <button> if and only if a panel
// genuinely exists behind it. Home Base has no widget panel of its own, but it
// is the home-base entry point, so it opens the set-location editor — the SAME
// seam as the topbar location badge (user request 2026-11) — instead of staying
// inert; a fact with neither still renders a plain <div>. Emergency Contact is the exception: it has no WIDGET
// panel, but it has an editor (the profile's emergency section), so it is a
// button with a `profileSection` instead of a `target` (user request 2026-11).
//
// A native <button>, not a div with role="button": Enter and Space, the tab
// order and the button role then come from the platform instead of from a
// hand-rolled keydown handler. Two things fall out of that for free — the
// accessible name is the cell's own text ("Gear Closet 12 Items", with the
// emoji already aria-hidden), and _wireCardInspectorClick below already skips
// clicks landing on a button, so a radar cell can no longer also trigger
// "open this widget's full panel".
function _teleCell(icon, title, val, state, target, profileSection, locInfo) {
  var inner = '<div class="tele-cell-left"><span class="tele-cell-icon" aria-hidden="true">' + icon + '</span><span class="tele-cell-title">' + _esc(title) + '</span></div><span class="tele-cell-val ' + (state || '') + '">' + _esc(val) + '</span>';
  if (profileSection) {
    return '<button type="button" class="tele-cell tele-cell-btn" data-tp-profile-section="' + _esc(profileSection) + '">' + inner + '</button>';
  }
  if (target) {
    return '<button type="button" class="tele-cell tele-cell-btn" data-tp-radar="' + _esc(target) + '">' + inner + '</button>';
  }
  // A PLACE with no widget panel behind it (Home Base): the cell still has
  // something to open — what we know about that place (user request).
  if (locInfo) {
    return '<button type="button" class="tele-cell tele-cell-btn" data-tp-loc-info="" aria-haspopup="dialog">' + inner + '</button>';
  }
  return '<div class="tele-cell">' + inner + '</div>';
}

// The radar renders a FIXED 4 cells, filled from a PRIORITISED POOL of
// candidate facts (user: "let's try to have a min of 4 cells" - with the
// Favourites plugin off the strip was rendering THREE, a lone row of three
// where the compact mode's grid is a 2x2).
//
// The pool is NOT defined here: it is `DASHBOARD_RADAR_FACTS` in
// trip-dialer-facts.mjs, the same descriptor the full widget's telemetry grid
// renders. This surface owns only its cell chrome (`_teleCell`). Without that,
// the two surfaces drifted — Favourites wore 📍 on one and 🌟 on the other, and
// only one of them gated its cards on the owning plugin.
//
// Two rules from the descriptor make the floor of 4 real rather than hoped for:
//
//   1. A fact whose PLUGIN is off is SKIPPED, never shown dangling. This is
//      the original contract, kept as-is: a plugin the user switched off must
//      not leave a cell asserting "No spots" for a feature they no longer
//      have. Skipping, not disabling.
//   2. The descriptor is ordered PLUGIN facts first, then CORE facts, and it
//      holds MORE than four core facts. That surplus is the whole point:
//      whatever the user switches off, the four slots can still be filled from
//      facts owned by no plugin, so the strip never renders fewer than 4 cells.
//
// Trip History is the first core fact because it is the archive of trips
// actually completed - the thing a dialer is ultimately about - and it sits
// directly after the three plugin cells, which is why a user with
// gearManager + map on and locations off sees it as the 4th.
var RADAR_CELL_COUNT = 4;
function _buildDashboardRadar(locale) {
  var facts = readDashboardRadarFacts({
    t: function (key, fallback, vars) { return _t(locale, key, fallback, vars); },
    isPluginEnabled: isPluginEnabled,
    maxCells: RADAR_CELL_COUNT
  });
  var cells = '';
  for (var i = 0; i < facts.length; i++) {
    var f = facts[i];
    // `target` is undefined for a fact with no panel behind it, which is what
    // makes _teleCell fall back to the inert <div> instead of a button that
    // opens something unrelated.
    // The emergency contact cell renders in a WARN state ("Not set") precisely
    // because it is a fact the reader can fix — so it is the one radar cell
    // that edits instead of navigating (user request 2026-11: "allow me to tap
    // and change the emergency SOS").
    // `f.ok` gates the Home Base control: an UNSET base prints "Not set",
    // and there is nothing to describe about it — that cell stays inert rather
    // than opening an empty sheet for the words "Not set".
    cells += _teleCell(f.icon, f.label, f.value, f.tone, f.target, f.key === 'sos' ? 'emergency' : null, (f.key === 'home' && f.ok) ? true : false);
  }
  // HIDDEN BY DEFAULT (user request: "hide the id=prep-telemetry of the trip
  // dialer"). The strip is app-level context (home base / closet / routes /
  // favourites) that the dashboard already answers through the rail and the
  // full widget, so it shipped as a duplicate card body. It is hidden rather
  // than unbuilt so the four facts keep riding the one shared descriptor
  // (DASHBOARD_RADAR_FACTS) if this surface is ever re-enabled; the attribute
  // beats .td-radar-block's own display:flex via the CSS rule above.
  return '<div class="tp-tracker-box td-radar-block" id="radar-block" hidden>'
    + '<div class="td-telemetry-strip" id="prep-telemetry">' + cells + '</div></div>';
}
// ── Span: ONE slot unless the caller asks for the wide layout ─────────────────
// One slot is the catalog contract — fixtures/plugin-surfaces.json5 declares
// `span: 1` for both the dashboard slot and the Active-Trip alias. The card
// used to widen itself anyway: the Active-Trip surface defaulted to 2, and a
// stored `td_trip_dialer_span` (written by the retired header ⤢ toggle) was
// honoured on purpose, so anyone who had ever pressed that button got a
// two-column card with no control left to undo it. Both routes are gone. The
// span now resolves from `props.span` (the explicit API/test seam) and is 1
// otherwise, on every surface.
// Keep the slot's grid column span in sync with the internal layout: the
// dashboard grid uses grid-span-1/2; the AT canvas uses span-2 = full width.
function applyDialerSpanClass(slotEl, surface, span) {
  if (!slotEl || !slotEl.classList || typeof slotEl.classList.toggle !== 'function') return;
  try {
    var wide = span === 2;
    if (surface === 'active') {
      slotEl.classList.toggle('span-2', wide);
    } else {
      slotEl.classList.toggle('grid-span-2', wide);
      slotEl.classList.toggle('grid-span-1', !wide);
    }
  } catch (_) {}
}

// ── Main Mount ───────────────────────────────────────────────────────────────

function mountTripDialerWidget(slotEl, props) {
  props = props || {};
  if (!slotEl) return;
  var locale = props.locale || detectLocale();
  var draft = null;

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      var _raw = window.localStorage.getItem('td_shell_designer_draft');
      if (_raw) {
        var _parsed = JSON.parse(_raw);
        if (_parsed && typeof _parsed === 'object' && (_parsed.origin || _parsed.activity || _parsed.destination || _parsed.startDate)) {
          draft = _parsed;
        }
      }
    } catch (_) {}
  }
  // Fall back to props.draft if localStorage had no draft (e.g. test environments without localStorage draft)
  if (!draft && props.draft && typeof props.draft === 'object') {
    draft = props.draft;
  }

  // Detect trip identity change (e.g. discarded old trip, created new trip, or
  // changed destination/duration). The identity key uses the departure DATE
  // (YYYY-MM-DD), not the time-of-day: a weather-window shift rewrites the
  // start hour on the same date and must NOT look like a brand-new trip
  // (that would wipe dismissals and reset the carousel on every shift).
  var _startKey = (draft && draft.startDate) ? String(draft.startDate).slice(0, 10) : '';
  var currentTripKey = draft
    ? [draft.origin || '', draft.destination || '', _startKey, draft.durationDays || '', draft.activity || ''].join('|')
    : '__no_trip__';

  // Persist-bound dismissal invalidation (user request): a fresh mount has
  // no in-memory baseline (slotEl._tpCurrentTripKey is undefined), so the
  // stored fingerprint decides whether the recorded dismissals still belong
  // to the current trip. A new trip or a significant condition change
  // (start date / duration / activity / route) produces a different
  // fingerprint → the previously shown suggestions reset.
  var storedTripKey = readDismissalsTripKey();
  if (storedTripKey && storedTripKey !== currentTripKey) {
    restoreAllSuggestions();
    slotEl._tpSugIndex = 0;
    slotEl._tpCompare = null;
  }
  writeDismissalsTripKey(currentTripKey);

  if (slotEl._tpCurrentTripKey !== undefined && slotEl._tpCurrentTripKey !== currentTripKey) {
    // Trip changed or discarded while mounted: reset carousel index,
    // comparison state and restore suggestions (dismissals are bound to the
    // trip identity).
    slotEl._tpSugIndex = 0;
    slotEl._tpCompare = null;
    restoreAllSuggestions();
  }
  slotEl._tpCurrentTripKey = currentTripKey;

  _wireLiveSync(slotEl, props);

  var phase = detectPhase(draft);
  // A dashboard must not present a stale draft as an active trip. Active-trip
  // lifecycle content is reserved for the AT canvas; dashboard uses its own
  // onboarding/active-trip bridge state.
  if (detectSurface(slotEl, props) === 'dashboard' && hasActiveTripInProgress()) {
    phase = 'active';
  }
  // Surface awareness (user request): dashboard slot vs Active-Trip canvas.
  // Active-phase suggestions are blocked on the dashboard; prep-phase
  // suggestions are blocked on the Active Trip (see the suggestion gates
  // below).
  var surface = detectSurface(slotEl, props);
  // ONE slot on both surfaces (user request). Neither the client width nor a
  // stale `td_trip_dialer_span` may widen it: the retired toggle is the only
  // thing that ever wrote that key, so honouring it left a wide card with no
  // way back. `props.span` stays as the explicit API/test seam.
  var span = Number(props.span) === 2 ? 2 : 1;
  var spanClass = span === 2 ? 'tp-span-2' : 'tp-span-1';
  slotEl._tpSpan = span;
  // Grid column span follows the internal layout (dashboard: grid-span-1/2;
  // AT canvas: span-2 = full width).
  applyDialerSpanClass(slotEl, surface, span);

  var gc = readGearChecklist();
  var gearPkd = gc.total > 0
    ? _t(locale, 'dashboard.widget.tripDialer.gearPkd', gc.packed + '/' + gc.total + ' pkd', { packed: gc.packed, total: gc.total })
    : '—';
  var needsAttention = Math.max(0, gc.total - gc.packed);
  var baseName = readHomeBaseName();
  var d = daysUntil(draft && draft.startDate);
  // Start-time-passed check (same parse the start_time_passed suggestion
  // uses): once the start datetime is in the past the countdown must NOT
  // read "Xd left" (user request: "it says ⏰ 1d left when actually Start
  // time passed"). It must not read "Departed" either — the trip has NOT
  // started yet (still in prep), so the metric reads "Start passed" and the
  // start_time_passed suggestion offers the Update Start action (user
  // request).
  var startPassed = isStartPassed(draft);
  var departs = '—';
  if (startPassed) departs = _t(locale, 'dashboard.widget.tripDialer.startPassed', 'Start passed');
  else if (draft && draft.startDate) {
    // Start Hour states HOW SOON (user request 2026-11). The hero banner counts
    // down in a per-second readout (`11:04:32`, or `4d 8h 58m` past a day),
    // which answers "how long" but not in words; this cell is the sentence —
    // "in a few minutes", "in 2 h". The buckets come from the hero's own
    // published formatter (`window.atFormatHeroCountdown`), so one countdown
    // cannot grow two vocabularies.
    var _depStartMs = Date.parse(draft.startDate);
    if (!isNaN(_depStartMs)) {
      var _depRel = '';
      try {
        if (typeof window !== 'undefined' && typeof window.atFormatHeroCountdown === 'function') {
          _depRel = window.atFormatHeroCountdown(Math.max(0, Math.floor((_depStartMs - Date.now()) / 1000)));
        }
      } catch (_) { _depRel = ''; }
      if (_depRel) departs = _t(locale, 'dashboard.widget.tripDialer.departIn', 'in {when}', { when: _depRel });
    }
    if (departs === '—') {
      if (d === 0) departs = _t(locale, 'dashboard.widget.tripDialer.departToday', 'Today');
      else if (typeof d === 'number') departs = _t(locale, 'dashboard.widget.tripDialer.departDays', d + 'd left', { d: d });
    }
  } else if (d === 0) departs = _t(locale, 'dashboard.widget.tripDialer.departToday', 'Today');
  else if (typeof d === 'number') departs = _t(locale, 'dashboard.widget.tripDialer.departDays', d + 'd left', { d: d });

  var trailhead = draft ? (_draftEndsLabel(draft) || '—') : '—';
  var milestone = '—';
  if (draft && draft.startDate && draft.durationDays) {
    try {
      var startMs = Date.parse(draft.startDate);
      var peak = new Date(startMs + (draft.durationDays / 2) * 86400000);
      var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      milestone = 'Summit window · ' + months[peak.getUTCMonth()] + ' ' + peak.getUTCDate();
    } catch (_) {}
  }

  // Data-gated rule inputs
  var wData = null;
  if (phase === 'prep' || phase === 'active') wData = readWeatherData(draft);
  var readiness = buildReadiness(draft, wData, gc, phase);

  // ── Phase header meta ──
  // User request: the widget is branded Trip Dialer with the support-robot
  // SVG as its emoji (replaces the per-phase emoji icons). Phase-specific
  // titles (active/wrap) stay descriptive. Phase/readiness state lives in
  // the header readiness dial (mockup .td-readiness-dial), not a .w-meta
  // pill — the pill + tracker Readiness bar were removed per user request.
  var headTitle = 'Trip Dialer - Assistant', headTitleKey = 'dashboard.widget.tripDialer.title';
  if (phase === 'active') {
    var _totalDays = Math.max(1, Math.round(Number(draft && (draft.durationDays != null ? draft.durationDays : draft.duration)) || 1));
    var _dayNum = 1;
    try {
      var _sMs = Date.parse(String(draft && (draft.startDate || draft.start || draft.date || '')));
      if (isFinite(_sMs)) {
        var _dayDiff = Math.floor((Date.now() - _sMs) / 86400000) + 1;
        _dayNum = Math.max(1, Math.min(_totalDays, _dayDiff));
      }
    } catch (_) { /* default day 1 */ }
    if (_totalDays <= 1) {
      headTitle = _t(locale, 'dashboard.widget.tripDialer.activeTitleSingle', 'Trail Companion · Live');
      headTitleKey = 'dashboard.widget.tripDialer.activeTitleSingle';
    } else {
      headTitle = _t(locale, 'dashboard.widget.tripDialer.activeTitleDay', 'Trail Companion · Day {n} of {m} Live', { n: _dayNum, m: _totalDays });
      headTitleKey = 'dashboard.widget.tripDialer.activeTitleDay';
    }
  } else if (phase === 'wrap') {
    headTitle = 'Trip Debrief & Wrap-Up';
    headTitleKey = 'dashboard.widget.tripDialer.wrapTitle';
  }

  // ── Suggestion feed (plugin-gated + data-gated + surface-gated) ──
  // Surface gate (user request): prep-phase suggestions are the DASHBOARD
  // surface's job — never show them on the Active Trip canvas. The reverse
  // holds for active-phase suggestions (sunset_pitch, water_refill): they
  // only belong on the Active Trip, never the dashboard. Wrap (debrief) is
  // surface-neutral.
  // DASHBOARD surface (spec §12): the dialer renders APP-LEVEL onboarding /
  // data-gap suggestions (set home, gear closet, favourites, saved routes,
  // tips, achievements, draft, celestial) — not trip-lifecycle suggestions.
  // ACTIVE-TRIP surface (-at): the full trip-lifecycle feed (prep/active/wrap)
  // runs here — the AT canvas is the only place trip suggestions belong.
  var sugs = [];
  if (surface === 'dashboard') {
    var dashFeed = buildDashboardSuggestions(locale, draft);
    sugs = dashFeed.sugs;
  } else if (phase === 'prep') {
    // serious_hazard_review: a hazard the Active Trip will not start without
    // acknowledging. The readiness dial and the hero CTA already read this
    // state (readCtaHazardMode → atHazardsNeedAcknowledgement), and the
    // carousel used to open on packing/logistics while that was true — so the
    // widget said "Gear Packing" next to a dial that said a serious hazard
    // needed review (user request 2026-11: "if serious hazards that is the
    // first suggestion we should show"). It also outranks everything in
    // RULE_PRIORITIES below, so a later rule can never bury it again.
    if (readCtaHazardMode().red && !isSuggestionDismissed('serious_hazard_review')) {
      sugs.push({
        cls: 'tp-sug-red', icon: _tpI('svgAlert', '🚩'), id: 'tp-sug-hazard-review',
        title: _t(locale, 'dashboard.widget.tripDialer.titleHazardReview', 'Serious Hazards'),
        html: _t(locale, 'dashboard.widget.tripDialer.sugHazardReview',
          'Serious hazards need review before you can start. Confirm them in the forecast.'),
        actionCls: 'tp-btn-action tp-btn-red',
        actionLabel: _t(locale, 'dashboard.widget.tripDialer.actReviewHazards', 'Review Hazards'),
        actionId: 'tp-act-hazard-review',
        dismissId: 'tp-dsm-hazard-review', rule: 'serious_hazard_review'
      });
    }
    // start_time_passed: trip start date is in the past (startPassed
    // computed once above for both the countdown label + this suggestion)
    if (startPassed && !isSuggestionDismissed('start_time_passed')) {
      sugs.push({
        cls: 'tp-sug-warn', icon: _tpI('svgClock', '⏰'), id: 'tp-sug-start-passed',
        title: _t(locale, 'dashboard.widget.tripDialer.titleStartPassed', 'Departure Time Passed'),
        html: _t(locale, 'dashboard.widget.tripDialer.sugStartPassed',
          'Trip start time has passed. Update your start date to continue.'),
        actionCls: 'tp-btn-action tp-btn-warn', actionLabel: _t(locale, 'dashboard.widget.tripDialer.actUpdateStart', 'Update Start'), actionId: 'tp-act-update-start',
        dismissId: 'tp-dsm-start-passed', rule: 'start_time_passed'
      });
    }
    // weather_shift: rain or freezing/heat hazards. The card's action is
    // "Shift earlier", so it only has a subject while the planned departure is
    // still AHEAD of the trip clock. Once the start datetime is in the past,
    // the cited hour (e.g. 19:00) is behind the user and there is no earlier
    // departure to move to — the card would recommend the impossible and
    // contradict the start-passed card beside it (user report: "it is
    // already past that time"). It stands down; Update Start re-arms it with
    // the new departure.
    if (isPluginEnabled('weather') && !startPassed && !isSuggestionDismissed('weather_shift')) {
      var _startMs = dialerStartMs(draft);
      var _startDay = dialerForecastDay(wData, _startMs);
      var _hasDays = !!(wData && Array.isArray(wData.days) && wData.days.length);
      var startHour = 8;
      if (_startMs != null) {
        startHour = new Date(_startMs).getHours();
      } else {
        try {
          if (draft && draft.startTime) { var hh = parseInt(String(draft.startTime).slice(0, 2), 10); if (!isNaN(hh)) startHour = hh; }
        } catch (_) {}
      }
      // A payload with NO days can still state the current rain; a payload
      // whose dated days simply do not cover the trip must stay silent.
      var rain = _startDay
        ? rainAtStart(wData, startHour, _startDay)
        : (_hasDays ? null : rainAtStart(wData, startHour, null));
      if (rain != null && rain > 30) {
        // The recommendation (nearest clear hour) is resolved ONCE here and
        // carried on the suggestion, so the comparison dialog and the apply
        // action can never disagree about the recommended start.
        // The recommendation is bounded by the CLOCK, not just by the start
        // hour: a clear 06:00 is not an option at 13:45. With no clear hour
        // left ahead, the card states the hazard and offers Review Hazard —
        // never a time the user cannot travel at.
        // An undated legacy draft has no day to judge the clock against, so it
        // keeps the unbounded scan; a dated trip gets the floor.
        var _recH = findClearHour(wData, startHour, null, _startDay, _startMs);
        var _hasRec = _recH.hour != null && _recH.hour !== startHour;
        var _shiftLater = _hasRec && _recH.hour > startHour;
        var _shiftEarlier = _hasRec && _recH.hour < startHour;
        var _sugKey = !_hasRec ? 'dashboard.widget.tripDialer.sugWeatherNoWindow'
          : (_shiftLater ? 'dashboard.widget.tripDialer.sugWeatherLater'
            : 'dashboard.widget.tripDialer.sugWeatherEarlier');
        var _sugFallback = !_hasRec
          ? 'Rain at {time} ({pct}%). No clear window left — shift the start instead.'
          : (_shiftLater
            ? 'Rain at {time} ({pct}%). Shift later to {rec} to avoid it.'
            : 'Rain at {time} ({pct}%). Shift earlier to {rec} to avoid it.');
        // Rain ≥ 30% is a HIGH red hazard on the Active Trip (WX_THRESH.RAIN),
        // so the card must match that severity (red tint + Review Hazard
        // primary, same as the freeze card) instead of a muted amber. The
        // ⚡ Shift comparison stays available as the secondary action.
        var rainSevere = isRainSevere(rain);
        var rainSug = {
          cls: rainSevere ? 'tp-sug-red' : 'tp-sug-warn', icon: _tpI('svgCloudSun', '🌤️'), id: 'tp-sug-weather',
          title: _t(locale, 'dashboard.widget.tripDialer.titleWeatherShift', 'Weather Window Shift'),
          html: _t(locale, _sugKey, _sugFallback,
            _hasRec
              ? { time: padHour(startHour), pct: Math.round(rain), rec: padHour(_recH.hour) }
              : { time: padHour(startHour), pct: Math.round(rain) }),
          dismissId: 'tp-dsm-weather', rule: 'weather_shift',
          // No comparison (and so no Shift action) without a real future
          // recommendation — a diff built on a fallback hour is how a past
          // start used to reach the Apply button.
          compare: _hasRec
            ? { origHour: startHour, origRain: rain, recHour: _recH.hour, recRain: _recH.rain, startMs: _startMs }
            : null
        };
        if (rainSevere) {
          rainSug.actionCls = 'tp-btn-action tp-btn-red';
          rainSug.actionLabel = _t(locale, 'dashboard.widget.tripDialer.actReviewHazard', 'Review Hazard');
          rainSug.actionId = 'tp-act-rain-review';
          if (_hasRec) {
            rainSug.action2Cls = 'tp-btn-action tp-btn-warn';
            rainSug.action2Label = _t(locale, 'dashboard.widget.tripDialer.actShift', 'Shift');
            rainSug.action2Id = 'tp-act-shift';
          }
        } else if (_hasRec) {
          rainSug.actionCls = 'tp-btn-action tp-btn-warn';
          rainSug.actionLabel = _t(locale, 'dashboard.widget.tripDialer.actShift', 'Shift');
          rainSug.actionId = 'tp-act-shift';
        } else {
          rainSug.actionCls = 'tp-btn-action tp-btn-warn';
          rainSug.actionLabel = _t(locale, 'dashboard.widget.tripDialer.actReviewHazard', 'Review Hazard');
          rainSug.actionId = 'tp-act-rain-review';
        }
        sugs.push(rainSug);
      }
    }
    // freezing_hazard: temperature at or below 0°C
    if (isPluginEnabled('weather') && !isSuggestionDismissed('freezing_hazard')) {
      var curTemp = (wData && wData.current && typeof wData.current.temp === 'number') ? wData.current.temp : null;
      // Day-min forecast: legacy tempMin field, else the real service's cold
      // slot (WeatherService day shape: cold.slot.temp).
      var minTemp = null;
      var _d0f = (wData && wData.days && wData.days[0]) ? wData.days[0] : null;
      if (_d0f && typeof _d0f.tempMin === 'number') minTemp = _d0f.tempMin;
      else if (_d0f && _d0f.cold && typeof _d0f.cold.temp === 'number') minTemp = _d0f.cold.temp;
      var lowTemp = curTemp != null ? curTemp : minTemp;
      if (lowTemp != null && lowTemp <= 0) {
        var hasGear = isPluginEnabled('gearManager');
        // User request: freezing is a HIGH (red) hazard on the Active Trip —
        // the card must match that severity (red tint) and lead with the
        // same Review hazard action instead of a plain OK, so the dialer and
        // the hero CTA can never disagree about how serious the cold is.
        // Action layout when severe: primary Review hazard (opens the AT's
        // canonical review dialog); secondary = the context action (Check
        // Gear when gearManager is on, OK as an explicit one-tap dismiss
        // when off — the ✕ in the nav also covers it). Non-severe (defensive;
        // the freeze rule fires at ≤ 0°C and the AT's cold threshold is
        // ≤ 2°C, so this branch is effectively unreachable) keeps the old
        // amber OK layout.
        var severe = isFreezeSevere(lowTemp);
        // Same canonical trip-window rule as the heat card. Only the FORECAST
        // freezing hour can be placed in the trip window — "now" (current
        // temp) has no trip hour, so it keeps the native severity.
        if (curTemp == null) {
          var _freezePeak = dialerHourlyPeak(wData, 'temp', 'min');
          severe = dialerWindowGradedSeverity(draft, _freezePeak && _freezePeak.whenMs, severe).severe;
        }
        var freezeSug = {
          cls: severe ? 'tp-sug-red' : 'tp-sug-warn',
          icon: _tpI('svgTemp', '❄️'), id: 'tp-sug-freeze',
          title: _t(locale, 'dashboard.widget.tripDialer.titleFreeze', 'Freezing Conditions'),
          html: hasGear
            ? _t(locale, 'dashboard.widget.tripDialer.sugFreeze',
                'Freezing conditions expected (' + Math.round(lowTemp) + '°C). Pack thermal insulation & sub-zero gear.',
                { temp: Math.round(lowTemp) })
            : _t(locale, 'dashboard.widget.tripDialer.sugFreezeAdvice',
                'Freezing conditions expected (' + Math.round(lowTemp) + '°C). <strong>Pack thermal insulation & sub-zero gear.</strong>',
                { temp: Math.round(lowTemp) }),
          dismissId: 'tp-dsm-freeze', rule: 'freezing_hazard'
        };
        if (severe) {
          freezeSug.actionCls = 'tp-btn-action tp-btn-red';
          freezeSug.actionLabel = _t(locale, 'dashboard.widget.tripDialer.actReviewHazard', 'Review Hazard');
          freezeSug.actionId = 'tp-act-freeze-review';
          freezeSug.action2Cls = 'tp-btn-ghost';
          freezeSug.action2Label = hasGear
            ? _t(locale, 'dashboard.widget.tripDialer.actGear', 'Check Gear')
            : _t(locale, 'dashboard.widget.tripDialer.actOk', 'OK');
          freezeSug.action2Id = hasGear ? 'tp-act-gear' : 'tp-act-freeze-ok';
        } else {
          freezeSug.actionCls = hasGear ? 'tp-btn-action tp-btn-warn' : 'tp-btn-action tp-btn-sec';
          freezeSug.actionLabel = hasGear ? _t(locale, 'dashboard.widget.tripDialer.actGear', 'Check Gear') : _t(locale, 'dashboard.widget.tripDialer.actOk', 'OK');
          freezeSug.actionId = hasGear ? 'tp-act-gear' : 'tp-act-freeze-ok';
          freezeSug.action2Cls = hasGear ? 'tp-btn-ghost' : '';
          freezeSug.action2Label = hasGear ? _t(locale, 'dashboard.widget.tripDialer.actOk', 'OK') : '';
          freezeSug.action2Id = hasGear ? 'tp-act-freeze-ok' : '';
        }
        sugs.push(freezeSug);
      }
    }
    // heat_hazard: temperature >= 30°C
    if (isPluginEnabled('weather') && !isSuggestionDismissed('heat_hazard')) {
      // Day-max forecast: the real service's peak slot (peak.slot.temp),
      // else the legacy tempMax field, else current.
      var maxTemp = null;
      var _d0h = (wData && wData.days && wData.days[0]) ? wData.days[0] : null;
      if (_d0h && _d0h.peak && typeof _d0h.peak.temp === 'number') maxTemp = _d0h.peak.temp;
      else if (_d0h && typeof _d0h.tempMax === 'number') maxTemp = _d0h.tempMax;
      if (maxTemp == null && wData && wData.current && typeof wData.current.temp === 'number') maxTemp = wData.current.temp;
      if (maxTemp != null && maxTemp >= 30) {
        // The Hydration Tracker is a weather-owned surface (there is no
        // standalone 'hydration' plugin id), so its availability follows the
        // weather plugin — which this rule already requires.
        var hasHydration = isPluginEnabled('weather');
        // Heat ≥ 35°C is a HIGH red hazard on the Active Trip (the score/advisory
        // model treats maxTemp ≥ 35 as red; the 30–34°C band stays amber). So the
        // dialer heat card is red with a Review Hazard primary at ≥ 35 (same
        // flow as freeze/rain), and keeps the amber 💧 Hydration layout below.
        var heatSevere = isHeatSevere(maxTemp);
        // Trip-window grading (user request): the day's hottest hour can sit
        // AFTER the trip ends — for a sub-day loop that peak must not headline
        // a RED hazard. window.WeatherHazards.applyTripWindowRule downgrades it
        // to amber and we append the canonical "after your trip ends" note, so
        // the dialer and the Active Trip grade the same forecast identically.
        var _heatPeak = dialerHourlyPeak(wData, 'temp', 'max');
        var heatGrade = dialerWindowGradedSeverity(draft, _heatPeak && _heatPeak.whenMs, heatSevere);
        heatSevere = heatGrade.severe;
        var heatSug = {
          cls: heatSevere ? 'tp-sug-red' : 'tp-sug-warn', icon: _tpI('svgSun', _tpI('svgCloudSun', '☀️')), id: 'tp-sug-heat',
          title: _t(locale, 'dashboard.widget.tripDialer.titleHeat', 'High Heat Alert'),
          html: (hasHydration
            ? _t(locale, 'dashboard.widget.tripDialer.sugHeat',
                'High heat expected (' + Math.round(maxTemp) + '°C). Pack extra hydration & sun protection.',
                { temp: Math.round(maxTemp) })
            : _t(locale, 'dashboard.widget.tripDialer.sugHeatAdvice',
                'High heat expected (' + Math.round(maxTemp) + '°C). <strong>Pack extra hydration & sun protection.</strong>',
                { temp: Math.round(maxTemp) })) + heatGrade.noteHtml,
          dismissId: 'tp-dsm-heat', rule: 'heat_hazard'
        };
        if (heatSevere) {
          heatSug.actionCls = 'tp-btn-action tp-btn-red';
          heatSug.actionLabel = _t(locale, 'dashboard.widget.tripDialer.actReviewHazard', 'Review Hazard');
          heatSug.actionId = 'tp-act-heat-review';
          if (hasHydration) {
            heatSug.action2Cls = 'tp-btn-action tp-btn-warn';
            heatSug.action2Label = _t(locale, 'dashboard.widget.tripDialer.actHydration', 'Hydration');
            heatSug.action2Id = 'tp-act-hydrate';
          }
        } else {
          heatSug.actionCls = hasHydration ? 'tp-btn-action tp-btn-warn' : '';
          heatSug.actionLabel = hasHydration ? _t(locale, 'dashboard.widget.tripDialer.actHydration', 'Hydration') : '';
          // Dedicated id (NOT tp-act-water, which belongs to the active-phase
          // water_refill rule): each rule's action dismisses ITS OWN rule.
          heatSug.actionId = hasHydration ? 'tp-act-hydrate' : '';
        }
        sugs.push(heatSug);
      }
    }
    // score_hazard: low trip score → suggest postponing or adjusting route.
    if (isPluginEnabled('insights') && !isSuggestionDismissed('score_hazard')) {
      try {
        if (typeof window !== 'undefined' && typeof window.atComputeTripScore === 'function') {
          // ONE input for every score surface (user report: the dashboard read
          // 100 / "Well dialed" while the designer's Trip Score card read "No
          // forecast available" for the same trip). The shared resolver adds the
          // POSITION the Conditions card fetched for — a raw draft carried only a
          // LABEL, so the engine geocoded a role word and answered nothing.
          var _scoreDraft = (typeof window.tdEnvScoreDraft === 'function')
            ? (window.tdEnvScoreDraft(draft) || draft) : draft;
          var _scoreInfo = window.atComputeTripScore(_scoreDraft);
          if (_scoreInfo && typeof _scoreInfo.score === 'number' && _scoreInfo.score < 60) {
            sugs.push({
              cls: 'tp-sug-warn', icon: _tpI('svgAlert', '⚠️'), id: 'tp-sug-score',
              title: _t(locale, 'dashboard.widget.tripDialer.titleScore', 'Challenging Conditions'),
              html: _t(locale, 'dashboard.widget.tripDialer.sugScoreHazard',
                'Trip score ' + _scoreInfo.score + '/100 — challenging conditions. Consider a different day or route.',
                { score: _scoreInfo.score }),
              actionCls: 'tp-btn-action tp-btn-warn', actionLabel: _t(locale, 'dashboard.widget.tripDialer.actAdjust', 'Adjust'), actionId: 'tp-act-adjust',
              dismissId: 'tp-dsm-score', rule: 'score_hazard'
            });
          }
        }
      } catch (_) {}
    }
    // prime_opportunity: Environmental Tactician opportunity detected by TripOpportunityEngine
    if (isPluginEnabled('insights') && !isSuggestionDismissed('prime_opportunity')) {
      try {
        var _engine = (typeof window !== 'undefined' && window.TripOpportunityEngine)
          ? window.TripOpportunityEngine
          : null;
        if (_engine && typeof _engine.evaluateOpportunities === 'function') {
          // Balanced Light gets its OWN card below (it is a lighting
          // opportunity, not the generic tactical pick), so keep it out of
          // this one to avoid showing the same advice twice.
          var _opps = (_engine.evaluateOpportunities(draft, wData) || []).filter(function (o) {
            return !(o && o.id === 'opp_overcast_diffuse');
          });
          if (_opps.length > 0) {
            var _topOpp = _opps[0];
            var _isTactical = _topOpp.type === 'tactical_shift';
            sugs.push({
              cls: _isTactical ? 'tp-sug-warn tp-tint-amber' : 'tp-sug-succ tp-tint-teal',
              icon: _tpGlyphSvg(_topOpp.icon) || _tpI('svgBolt', _tpI('svgSparkle', '⚡')),
              id: 'tp-sug-opportunity',
              title: _topOpp.badge || (_isTactical ? 'Tactical Shift' : 'Prime Opportunity'),
              html: (_topOpp.windowLabel ? '<span aria-hidden="true">' + _tpI('svgClock', '🕗') + '</span> ' + _esc(_topOpp.windowLabel) + ' — ' : '') + _esc(_topOpp.title || '') + (_topOpp.sub ? ' — ' + _esc(_topOpp.sub) : ''),
              actionCls: _isTactical ? 'tp-btn-action tp-btn-warn' : 'tp-btn-action tp-btn-succ',
              actionLabel: _t(locale, 'dashboard.widget.tripDialer.actInsights', 'View Insights'),
              actionId: 'tp-act-insights',
              dismissId: 'tp-dsm-opportunity',
              rule: 'prime_opportunity',
              weight: _isTactical ? 86 : 78
            });
          }
        }
      } catch (_) {}
    }
    // priority_notes: high or medium priority open notes pending review.
    // My Notes is a base/system widget (always available — no plugin gate),
    // so the rule is purely data-gated on the pending-notes count.
    if (!isSuggestionDismissed('priority_notes')) {
      var prioNotes = readPendingPriorityNotes();
      if (prioNotes.total > 0) {
        var isHigh = prioNotes.high > 0;
        var pText = '';
        if (prioNotes.high > 0 && prioNotes.medium > 0) {
          pText = _t(locale, 'dashboard.widget.tripDialer.sugNotesHighMed',
            '{h} high & {m} medium priority note(s) pending. Review before departure.',
            { h: prioNotes.high, m: prioNotes.medium });
        } else if (prioNotes.high > 0) {
          pText = _t(locale, 'dashboard.widget.tripDialer.sugNotesHigh',
            '{h} high-priority note(s) pending. Review before departure.',
            { h: prioNotes.high });
        } else {
          pText = _t(locale, 'dashboard.widget.tripDialer.sugNotesMed',
            '{m} open note(s) to check before departure.',
            { m: prioNotes.medium });
        }
        sugs.push({
          cls: isHigh ? 'tp-sug-warn' : 'tp-tint-slate',
          icon: isHigh ? _tpI('svgAlert', '⚠️') : _tpI('svgNote', _tpI('svgBook', '📝')),
          id: 'tp-sug-notes-prio',
          title: isHigh
            ? _t(locale, 'dashboard.widget.tripDialer.titlePriorityNotesHigh', 'Important Notes')
            : _t(locale, 'dashboard.widget.tripDialer.titlePriorityNotesMed', 'Pending Notes'),
          html: pText,
          actionCls: isHigh ? 'tp-btn-action tp-btn-warn' : 'tp-btn-action tp-btn-sec',
          actionLabel: _t(locale, 'dashboard.widget.tripDialer.actReviewNotes', 'Review Notes'),
          actionId: 'tp-act-review-notes',
          dismissId: 'tp-dsm-notes-prio',
          rule: 'priority_notes',
          weight: isHigh ? 88 : 75
        });
      }
    }
    // pre_trip_check: paperwork + offline-map recommendation before departing.
    // User request (2026-08): gated to trips longer than a quick outing —
    // the paperwork/permits/map ritual is overkill for a 2-3h Quick Trip
    // (durationDays < 0.2 ≈ 5h), so it only suggests for real trips.
    var isQuickTrip = !!(draft && typeof draft.durationDays === 'number' && draft.durationDays < 0.2);
    if (!isSuggestionDismissed('pre_trip_check') && !isQuickTrip) {
      sugs.push({
        cls: 'tp-tint-slate', icon: _tpI('svgBook', '📋'), id: 'tp-sug-docs',
        title: _t(locale, 'dashboard.widget.tripDialer.titlePreTrip', 'Pre-Trip Preparation'),
        html: _t(locale, 'dashboard.widget.tripDialer.sugPreTripCheck',
          'Before you start: check documentation, permits/visa, and grab a physical map for offline use.'),
        actionCls: 'tp-btn-action tp-btn-sec',
        actionLabel: _t(locale, 'dashboard.widget.tripDialer.actAddToNotes', 'Add to My notes'),
        actionId: 'tp-act-docs',
        dismissId: 'tp-dsm-docs', rule: 'pre_trip_check'
      });
    }
    // meal_plan_check: the one prep job with no home in the radar. The meals
    // are planned in the Hydration & Nutrition panel, and nothing before the
    // trailhead says they are missing.
    //
    // Gated exactly like the paperwork card: a 2-3h outing does not need a
    // meal plan (the same `isQuickTrip` convention, ~5h). The OWNER is the
    // Hydration & Nutrition plugin — it holds the meal planner, the picks and
    // the panel the action opens — so a reader who switched that plugin off
    // was still told to plan meals, while a reader who switched only the
    // forecast off lost a card that had nothing to do with weather (user
    // report: "if meal plugin is off we shouldn't show this suggestion").
    // NO BRIEF, NO CARD: `mealPlanBrief` answers null when it cannot reach a
    // seam, and turning that into "0% planned" would be a fabricated
    // measurement.
    if (!isSuggestionDismissed('meal_plan_check') && !isQuickTrip && isPluginEnabled('hydrationNutrition')) {
      var mealBrief = null;
      try { mealBrief = mealPlanBrief(draft); } catch (_) { mealBrief = null; }
      // A CONFIRMED PLAN IS DONE, whatever its coverage (user report 2026-11-29:
      // "but the hydration & nutrition I confirmed the meals"). Confirming records
      // the servings it stood behind; a 28% day after that press is the reader's
      // own decision, so a card still asking for it is arguing with the button
      // that dismissed it. The comparison is the ONE the panel's CTA and the rail
      // tab read (`mealsConfirmedCount === servings`, through the pack bridge),
      // so the three surfaces cannot disagree about "is the plan confirmed".
      if (mealBrief && (!mealBrief.hasPicks || Number(mealBrief.coveragePct) < 100)
        && !_tpMealPlanConfirmed(mealBrief.servings)) {
        var mealServings = Math.max(0, Math.round(Number(mealBrief.servings) || 0));
        var mealPct = Math.max(0, Math.round(Number(mealBrief.coveragePct) || 0));
        var mealKcal = Math.max(0, Math.round(Number(mealBrief.kcalPerDay) || 0));
        sugs.push({
          // LOGISTICS, never a hazard: a missing meal plan is not a safety event.
          cls: 'tp-tint-navy', icon: _tpI('svgMeal', '🍱'), id: 'tp-sug-meals',
          title: _t(locale, 'dashboard.widget.tripDialer.titleMealPlan', 'Meals & Water'),
          // An EMPTY plan says what to do, not "0 servings · 0%" (a measured
          // shortfall over a step never taken). The partial case keeps the
          // numbers, because there they are a measurement.
          html: !mealBrief.hasPicks
            ? _t(locale, 'dashboard.widget.tripDialer.sugMealPlanEmpty',
              'No meals planned for this trip — pick a few before you leave and the planner sizes them to the day.') 
            : _t(locale, 'dashboard.widget.tripDialer.sugMealPlan',
              // NOT "aren't planned" (user report 2026-11-29: the card said no
              // meals were planned while naming the 2 servings already picked).
              // The partial state names the gap it measured; only the empty state
              // may say nothing is planned.
              'Meals are partly planned for this trip — {n} servings picked, {pct}% of the {kcal} kcal a day covered.',
              { n: mealServings, pct: mealPct, kcal: mealKcal }),
          actionCls: 'tp-btn-action tp-btn-sec',
          actionLabel: _t(locale, 'dashboard.widget.tripDialer.actPlanMeals', 'Plan meals'),
          actionId: 'tp-act-mealplan',
          dismissId: 'tp-dsm-mealplan', rule: 'meal_plan_check'
        });
      }
    }
    // meal_shopping: the picks are made, so the last prep job is the shop.
    //
    // NOT a second shopping list: the items come from MealShoppingList's ONE
    // derivation and the owned flags from the meal store's own pantry map, asked
    // through `shoppingToBuy`; this card only states how much of that list is
    // still unbought and opens the panel that holds it. It speaks only when the
    // trip HAS ingredients (a store that answers zeros means "nothing to buy",
    // or "could not look" — either way, no card).
    if (!isSuggestionDismissed('meal_shopping') && !isQuickTrip && isPluginEnabled('weather')) {
      var shopGap = readMealShoppingGap(draft);
      if (shopGap && shopGap.toBuy > 0) {
        sugs.push({
          cls: 'tp-tint-navy', icon: _tpI('svgShoppingCart', _tpI('svgBox', '🛒')), id: 'tp-sug-shopping',
          title: _t(locale, 'dashboard.widget.tripDialer.titleShopping', 'Shopping List'),
          html: _t(locale, 'dashboard.widget.tripDialer.sugShopping',
            '{n} of {total} ingredients are still to buy for this trip.',
            { n: shopGap.toBuy, total: shopGap.total }),
          actionCls: 'tp-btn-action tp-btn-sec',
          actionLabel: _t(locale, 'dashboard.widget.tripDialer.actShopping', 'Shopping list'),
          actionId: 'tp-act-shopping',
          dismissId: 'tp-dsm-shopping', rule: 'meal_shopping'
        });
      }
    }
    // first_aid_kit: the closet's one safety essential (user request 2026-11).
    // The kit itself is COMPOSED per trip by FirstAidKit.mjs and presented by
    // the Travel Helper panel's own modal — this card is only the door, so it
    // names the gap and opens that existing surface instead of growing a second
    // kit. `readClosetHasFirstAid()` answers null when the closet store cannot
    // be read, and an unreadable closet is not an empty one: no card.
    if (isPluginEnabled('gearManager') && !isSuggestionDismissed('first_aid_kit')
        && readClosetHasFirstAid() === false) {
      sugs.push({
        cls: 'tp-tint-amber', icon: _tpI('svgMedical', _tpI('svgPlus', '🩹')), id: 'tp-sug-firstaid',
        title: _t(locale, 'dashboard.widget.tripDialer.titleFirstAid', 'First Aid Kit'),
        html: _t(locale, 'dashboard.widget.tripDialer.sugFirstAid',
          'No first-aid kit in your closet. It is the one item a trip cannot improvise — Travel Helper composes one for this trip’s length and conditions.'),
        actionCls: 'tp-btn-action',
        actionLabel: _t(locale, 'dashboard.widget.tripDialer.actFirstAid', 'Build the kit'),
        actionId: 'tp-act-firstaid',
        dismissId: 'tp-dsm-firstaid', rule: 'first_aid_kit'
      });
    }
    // gear_pack: real unpacked checklist items
    // If the gear pack was explicitly confirmed, treat packing as done for this suggestion
    // even if some checklist rows remain unticked (user intent: confirmed pack is settled).
    var _gearPackConfirmedForSug = false;
    try { _gearPackConfirmedForSug = !!dialerGearConfirmed(); } catch (_) { _gearPackConfirmedForSug = false; }
    if (isPluginEnabled('gearManager') && needsAttention > 0 && !_gearPackConfirmedForSug && !isSuggestionDismissed('gear_pack')) {
      // NAME what is left, and state progress against the whole list (user
      // report 2026-11: "3 items remaining in checklist" … "we don't know what
      // those 3 items are"). Show packed progress ("0 of 17 items packed") and
      // still name the remaining items so the count and checklist reconcile.
      // Names ride the same read as the count and are ESCAPED (user text).
      var gearLeft = gc.unpacked || [];
      var gearShown = gearLeft.slice(0, 3);
      var gearExtra = Math.max(0, needsAttention - gearShown.length);
      var gearPackedCount = Math.max(0, (gc.total || 0) - needsAttention);
      var gearNamesTxt = gearShown.join(', ')
        + (gearExtra > 0
          ? ', +' + gearExtra + ' ' + _t(locale, 'dashboard.widget.tripDialer.sugGearMore', 'more')
          : '');
      var gearTxt = gearShown.length
        ? _t(locale, 'dashboard.widget.tripDialer.sugGearNamed',
          '{packed} of {total} items packed: {names}',
          { packed: gearPackedCount, left: needsAttention, total: gc.total, names: gearNamesTxt })
        : _t(locale, 'dashboard.widget.tripDialer.sugGear', needsAttention + ' items remaining in checklist.', { n: needsAttention });
      sugs.push({
        // Optional guidance, not a hazard: amber, never the gear plugin's red
        // (user request — "this is optional so it should be amber").
        cls: 'tp-tint-amber', icon: _tpI('svgBox', '🎒'), id: 'tp-sug-gear',
        title: _t(locale, 'dashboard.widget.tripDialer.titleGearPack', 'Gear Packing'),
        html: _esc(gearTxt),
        // REVIEW, not a blind bulk pack (user request 2026-11): the button opens
        // the pack, where each remaining row is a tick the user can see and
        // check. The pack keeps its own Pack All over those same rows, so the
        // bulk action lives where its subject does.
        actionCls: 'tp-btn-action tp-btn-pack-review', actionLabel: _t(locale, 'dashboard.widget.tripDialer.actReviewGear', 'Review gear', { n: needsAttention }), actionId: 'tp-act-pack-review',
        dismissId: 'tp-dsm-gear', rule: 'gear_pack'
      });
    }
    // crew_check — crew_sos / crew_pets / crew_size MERGED into ONE card
    // (audit 2026-09 recommendation). Three slots for one topic filled the
    // carousel with crew trivia and made the user dismiss the same subject
    // three times; one card carries a combined checklist with a single
    // dismissal. It ranks as LOGISTICS — below the physical hazards — so an
    // SOS gap never outranks a freezing/heat hazard.
    if (isPluginEnabled('adventureTeam') && !isSuggestionDismissed('crew_check')) {
      var crewContact = readEmergencyContact();
      var crewTotal = readCrewCount();
      var crewPets = readActivePets();
      var crewHumans = readActiveHumans();
      var crewLines = [];
      // Canonical count semantics (readCrewCount): the configured humans ARE
      // the crew total (floor 1). Solo + no contact is the safety gap.
      // The SOS half of this merged card is the travelHelper plugin's channel;
      // with that plugin off, a "configure an emergency contact" line would
      // nag about a capability the user switched off.
      var soloNoSos = isPluginEnabled('travelHelper') && crewTotal === 1 && !(crewContact.name || crewContact.phone);
      if (soloNoSos) {
        crewLines.push(_esc(_t(locale, 'dashboard.widget.tripDialer.crewLineSos',
          'Solo trip without a satellite SOS contact — configure an emergency contact.')));
      }
      if (crewPets.length > 0) {
        var petNames = [];
        for (var pi = 0; pi < crewPets.length; pi++) {
          var petName = String(crewPets[pi].name || '').trim();
          if (petName) petNames.push(petName);
        }
        crewLines.push(_esc(petNames.length > 0
          ? _t(locale, 'dashboard.widget.tripDialer.crewLinePetsNamed',
            '{names} on the trip — pack food, fresh water, and paw/heat protection. Pets need more water and rest than people.',
            { names: petNames.join(', ') })
          : _t(locale, 'dashboard.widget.tripDialer.crewLinePets',
            'Your trail partner is on the trip — pack food, fresh water, and paw/heat protection. Pets need more water and rest than people.')));
      }
      if (crewHumans.length >= 2) {
        crewLines.push(_esc(_t(locale, 'dashboard.widget.tripDialer.crewLineSize',
          'Crew of {n} — scale water, food, and pack weight for everyone; confirm each member\u2019s gear and roles.',
          { n: crewHumans.length })));
      }
      if (crewLines.length) {
        sugs.push({
          cls: soloNoSos ? 'tp-sug-warn' : 'tp-tint-navy',
          icon: soloNoSos ? _tpI('svgRadio', _tpI('svgSignal', '📡')) : _tpI('svgUser', '👥'), id: 'tp-sug-crew',
          title: soloNoSos
            ? _t(locale, 'dashboard.widget.tripDialer.titleCrewSos', 'Crew & SOS')
            : _t(locale, 'dashboard.widget.tripDialer.titleCrewCheck', 'Crew Coordination'),
          html: crewLines.join('<br>'),
          actionCls: soloNoSos ? 'tp-btn-action tp-btn-warn' : 'tp-btn-action tp-btn-sec',
          actionLabel: soloNoSos
            ? _t(locale, 'dashboard.widget.tripDialer.actSos', 'Configure SOS')
            : _t(locale, 'dashboard.widget.tripDialer.actCrew', 'Manage Crew'),
          actionId: 'tp-act-crew',
          dismissId: 'tp-dsm-crew', rule: 'crew_check'
        });
      }
    }
    // camp_pitch: pitch plugin on; wind data when available
    if (dialerPitchApplies(draft) && !isSuggestionDismissed('camp_pitch')) {
      var wind = peakWind(wData);
      sugs.push({
        cls: 'tp-tint-forest', icon: _tpI('svgCamp', '🏕️'), id: 'tp-sug-pitch',
        title: _t(locale, 'dashboard.widget.tripDialer.titlePitch', 'Campsite Pitch'),
        html: wind != null && wind > 20
          ? _t(locale, 'dashboard.widget.tripDialer.sugPitchWind', 'Camp wind ' + wind + ' km/h. Check pitch angle.', { wind: wind })
          : _t(locale, 'dashboard.widget.tripDialer.sugPitchVerify', 'Verify your campsite pitch before departure.'),
        actionCls: 'tp-btn-action tp-btn-sec', actionLabel: _t(locale, 'dashboard.widget.tripDialer.actPitch', 'Check Pitch'), actionId: 'tp-act-pitch',
        dismissId: 'tp-dsm-pitch', rule: 'camp_pitch'
      });
    }
    // celestial_event: check celestial outlook (meteor showers, new moon dark skies, full moon)
    if (isPluginEnabled('celestial') && !isSuggestionDismissed('celestial_event')) {
      try {
        var lunarInfo = null;
        if (typeof window !== 'undefined' && typeof window.atComputeLunarPhase === 'function') {
          lunarInfo = window.atComputeLunarPhase(draft);
        }
        if (lunarInfo && (lunarInfo.phaseName === 'New Moon' || lunarInfo.phaseName === 'Full Moon')) {
          var isNew = lunarInfo.phaseName === 'New Moon';
          sugs.push({
            cls: 'tp-tint-violet', icon: isNew ? _tpI('svgSparkle', '✨') : _tpI('svgMoon', '🌕'), id: 'tp-sug-celestial',
            title: _t(locale, 'dashboard.widget.tripDialer.titleCelestial', 'Celestial Outlook'),
            html: isNew
              ? _t(locale, 'dashboard.widget.tripDialer.sugNewMoon', 'New Moon tonight — optimal dark skies for stargazing.')
              : _t(locale, 'dashboard.widget.tripDialer.sugFullMoon', 'Full Moon tonight — bright moonlight along the route.'),
            actionCls: 'tp-btn-action tp-btn-sec', actionLabel: _t(locale, 'dashboard.widget.tripDialer.actCelestial', 'Sky Outlook'), actionId: 'tp-act-celestial',
            dismissId: 'tp-dsm-celestial', rule: 'celestial_event'
          });
        }
      } catch (_) {}
    }
  } else if (phase === 'active') {
    // next_intake: the TIMELINE's own advice, so the dialer and the timeline
    // tab can never suggest different sips (user request 2026-11-21). The rows,
    // the amounts, the times and the log key are the timeline's; the press
    // writes the same consumption key its row does, so logging here ticks the
    // row there.
    var _tlIntake = [];
    // …AND THE CARD HONOURS ITS OWN ✕ (user report 2026-12-08: "it doesn't allow
    // me to dismiss this suggestion"). This was the ONE card that read the
    // dismissal store nowhere: the press had no handler AND, once handled, the
    // next render would have rebuilt the same card over the rule it just
    // retired. Every other suggestion is guarded this way, so the rule is
    // retired and restorable like every other one (`restoreAllSuggestions`).
    // ONE RECOMMENDATION, THE NEXT ONE (user request 2026-12-08: "only show the
    // next reocmmendation not 3"). The venue handed over one row per kind — a
    // sip, a bite and a tab, all at different times — and the card listed them
    // as a plan: three lines where a walker wants the one thing due next. It asks
    // for ONE now, which is also what makes the Log press honest: with three
    // rows in hand it had to hide the CTA because logging "it" was ambiguous.
    if (isPluginEnabled('hydrationNutrition') && !isSuggestionDismissed('next_intake')) {
      try {
        if (typeof window !== 'undefined' && typeof window.atTimelineNextIntake === 'function') {
          // …and one is all it draws, whatever a seam hands back.
          _tlIntake = (window.atTimelineNextIntake(Date.now(), 1) || []).slice(0, 1);
        }
      } catch (_) { _tlIntake = []; }
    }
    if (_tlIntake.length) {
      _tpSetPendingIntake(_tlIntake[0]);
      var _intakeLines = [];
      for (var _ii = 0; _ii < _tlIntake.length; _ii++) {
        var _ie = _tlIntake[_ii] || {};
        var _ieClock = '';
        try {
          _ieClock = new Date(Number(_ie.at)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        } catch (_) { _ieClock = ''; }
        _intakeLines.push('<span class="tp-sug-line">'
          + (_ieClock ? '<span class="tp-sug-line-time">' + _esc(_ieClock) + '</span>' : '')
          + '<span class="tp-sug-line-body">' + _esc(String(_ie.label || '')) + '</span></span>');
      }
      var _intakeSug = {
        cls: 'tp-tint-emerald', icon: _tpI('svgCloudRain', '\uD83D\uDCA7'), id: 'tp-sug-next-intake',
        title: _t(locale, 'dashboard.widget.tripDialer.titleNextIntake', 'Next on the Trail'),
        html: '<span class="tp-sug-lines">' + _intakeLines.join('') + '</span>',
        action2Cls: 'tp-btn-action tp-btn-sec',
        action2Label: _t(locale, 'dashboard.widget.tripDialer.actIntakeTimeline', 'Timeline'),
        action2Id: 'tp-act-intake-timeline',
        dismissId: 'tp-dsm-next-intake', rule: 'next_intake', weight: 92
      };
      // ONE advice is unambiguous, so the press that logs it is always there.
      _intakeSug.actionCls = 'tp-btn-action';
      _intakeSug.actionLabel = _t(locale, 'dashboard.widget.tripDialer.actIntakeLog', 'Log it');
      _intakeSug.actionId = 'tp-act-intake-log';
      sugs.push(_intakeSug);
    }
    // sunset_pitch: weather + pitch on AND a real sunset within the carry
    // window. Unknown sunset ⇒ no card: the old advisory fired at any hour
    // with no actionable target.
    if (isPluginEnabled('weather') && dialerPitchApplies(draft) && !isSuggestionDismissed('sunset_pitch')) {
      var mins = sunsetMinutes(wData);
      if (mins != null && mins <= SUNSET_PITCH_WINDOW_MINUTES) {
        sugs.push({
          cls: 'tp-sug-warn', icon: _tpI('svgSun', _tpI('svgCloudSun', '🌅')), id: 'tp-sug-sunset',
          title: _t(locale, 'dashboard.widget.tripDialer.titleSunset', 'Sunset Camp Pitch'),
          html: _t(locale, 'dashboard.widget.tripDialer.sugSunset', 'Sunset in {min} min. Check the camp pitch.', { min: mins }),
          actionCls: 'tp-btn-action tp-btn-warn', actionLabel: _t(locale, 'dashboard.widget.tripDialer.actCampPitch', 'Camp Pitch'), actionId: 'tp-act-sunset',
          dismissId: 'tp-dsm-sunset', rule: 'sunset_pitch'
        });
      }
    }
    // behind_pace (audit 2026-09 D9): a real on-trail schedule problem, ranked
    // above packing/logistics but below the physical hazards. Needs two located
    // check-ins, so a trip with no GPS check-ins renders nothing.
    // If pace is not set/calculated or trip distance is 0, do not show it.
    if (!isSuggestionDismissed('behind_pace')) {
      var trailPace = readTrailPace(draft);
      var _paceDist = Number(draft && (draft.distance != null ? draft.distance
        : (draft.routeDistance != null ? draft.routeDistance
        : (draft.distanceKm != null ? draft.distanceKm
        : (draft.route && draft.route.distance)))));
      var _paceKph = trailPace && Number(trailPace.realKph);
      var _paceSet = isFinite(_paceKph) && _paceKph > 0;
      if (trailPace && typeof trailPace.minutesAhead === 'number' &&
          trailPace.minutesAhead <= -PACE_BEHIND_MINUTES &&
          _paceSet && !(isFinite(_paceDist) && _paceDist <= 0)) {
        var _paceTxt = (Math.round(_paceKph * 10) / 10).toFixed(1).replace(/\.0$/, '');
        var _behindMin = Math.abs(Math.round(Number(trailPace.minutesAhead) || 0));
        var _behindTxt = _behindMin >= 60
          ? (Math.floor(_behindMin / 60) + 'h ' + (_behindMin % 60) + 'm')
          : (_behindMin + ' min');
        sugs.push({
          cls: 'tp-sug-warn', icon: _tpI('svgClock', '🐢'), id: 'tp-sug-pace',
          title: _t(locale, 'dashboard.widget.tripDialer.titleBehindPace', 'Behind the Plan'),
          html: _t(locale, 'dashboard.widget.tripDialer.sugBehindPace',
            'Pace {pace} km/h · {behind} behind the planned pace — consider a shorter day or an earlier camp.',
            { pace: _paceTxt, behind: _behindTxt }),
          actionCls: 'tp-btn-action tp-btn-warn', actionLabel: _t(locale, 'dashboard.widget.tripDialer.actReviewRoute', 'Review Route'), actionId: 'tp-act-behind-pace',
          dismissId: 'tp-dsm-behind-pace', rule: 'behind_pace'
        });
      }
    }
    // waypoint_checkin (audit 2026-09 D9): progress-driven — how many of the
    // route's waypoints are actually logged. Data-gated on the real check-in
    // store AND a route that has waypoints; a route-less trip renders nothing.
    if (!isSuggestionDismissed('waypoint_checkin')) {
      var trailWps = readTrailWaypoints(draft);
      if (trailWps.length > 0) {
        // The chain, counted once — route stops PLUS the derived Return stop
        // (trailChainState). Nothing here re-derives progress.
        var _chain = trailChainState(draft);
        // A finished chain is not a dead rule (user request 2026-11: "if
        // detecting that no more check-ins (locations) are left we should say
        // finish instead of just check in"): the card stays and its press is
        // the trip's Finish action instead of another check-in.
        var _allLogged = _chain.allLogged;
        // Only the loop-closing stop is left — the Return check-in is the last
        // one of the chain, so the press names it instead of "Check In" (a
        // generic label on the final press is how a trip gets left open).
        var _returnOnly = _chain.returnOnly;
        // …and the stop the press is about. An unnamed stop keeps the generic
        // sentence rather than printing an empty slot into it. The name is
        // user data, and the card's body is an innerHTML boundary — escape it
        // here, where it enters the template (AGENTS.md §3.6).
        // Raw name for the BUTTON label (the renderer escapes what it prints),
        // escaped copy for the sentence below.
        var _nextStopRaw = _returnOnly ? '' : nextTrailStopName(_chain);
        var _nextStop = _nextStopRaw ? _esc(_nextStopRaw) : '';
        // The break is its OWN record (`js/waypoint-checkins.mjs`,
        // `td_trip_breaks`), never a check-in: a pause must not move the
        // progress pointer or the pace math. One reader answers "is one
        // running", the same one the hero and the mission clock read.
        var _openBreak = null;
        try {
          if (typeof window !== 'undefined' && window.WaypointCheckins
              && typeof window.WaypointCheckins.activeTripBreak === 'function') {
            _openBreak = window.WaypointCheckins.activeTripBreak(window.localStorage, draft) || null;
          }
        } catch (_) { _openBreak = null; }
        // THE DEPARTURE CHECK-IN OUTRANKS A SIP THAT IS STILL AN HOUR AWAY (user
        // request 2026-12-03: "in terms of priorities, it would be better to
        // show [Start · Check in] … before the food or drinks that happens in 1
        // hour"). Until the departure is logged, nothing on the trail can be
        // measured or paced, so it is the trip's first act — but only while
        // nothing is actually DUE to be eaten or drunk: a sip already owed is
        // the more immediate action and keeps its place. 93 sits above the
        // intake advice (92) and every logistics card, and below every physical
        // hazard (heat 94, freezing 96, start passed 100, hazard review 112).
        var _departureDue = false;
        try {
          if (_chain.done === 0 && !_allLogged) {
            var _nextIntakeAt = Number(_tlIntake && _tlIntake[0] && _tlIntake[0].at) || 0;
            _departureDue = !_nextIntakeAt || _nextIntakeAt > Date.now();
          }
        } catch (_) { _departureDue = false; }
        sugs.push({
          cls: _allLogged ? 'tp-sug-succ' : 'tp-tint-sky', icon: _tpI('svgPin', '📍'), id: 'tp-sug-checkin',
          title: _t(locale, 'dashboard.widget.tripDialer.titleWaypoint', 'Waypoint Check-In'),
          html: _allLogged
            ? _t(locale, 'dashboard.widget.tripDialer.sugCheckinDone',
              'Every stop is logged — finish the trip to close it out.')
            : _returnOnly
              ? _t(locale, 'dashboard.widget.tripDialer.sugCheckinReturn',
                'Every route stop is logged — check in at Return to close the loop.')
              : (_nextStop
                ? _t(locale, 'dashboard.widget.tripDialer.sugWaypointAt',
                  '{done} of {total} waypoints logged — check in at {name}.',
                  { done: Math.min(_chain.done, _chain.total), total: _chain.total, name: _nextStop })
                : _t(locale, 'dashboard.widget.tripDialer.sugWaypoint',
                  '{done} of {total} waypoints logged — check in at the next one.',
                  { done: Math.min(_chain.done, _chain.total), total: _chain.total })),
          actionCls: 'tp-btn-action tp-btn-sec',
          actionLabel: _allLogged
            ? _t(locale, 'dashboard.widget.tripDialer.actFinishTrip', 'Finish Trip')
            : _returnOnly
              ? _t(locale, 'dashboard.widget.tripDialer.actCheckinReturn', 'Check in at Return')
              // The press names the place it logs (user request 2026-11):
              // "Check In" above "check in at Ciudad Real" made the reader
              // guess which stop the button would write.
              : (_nextStopRaw
                ? _t(locale, 'dashboard.widget.tripDialer.actCheckinAt', 'Check in at {name}', { name: _nextStopRaw })
                : _t(locale, 'dashboard.widget.tripDialer.actCheckin', 'Check In')),
          actionId: _allLogged ? 'tp-act-checkin-finish'
            : (_returnOnly ? 'tp-act-checkin-return' : 'tp-act-checkin'),
          action2Cls: 'tp-btn-action tp-btn-ghost',
          action2Label: _openBreak
            ? _t(locale, 'dashboard.widget.tripDialer.actEndBreak', '☕ End break')
            : _t(locale, 'dashboard.widget.tripDialer.actBreak', '☕ Take a break'),
          action2Id: 'tp-act-break',
          dismissId: 'tp-dsm-checkin', rule: 'waypoint_checkin',
          weight: _departureDue ? 93 : undefined
        });
      }
    }
    // water_refill: the HYDRATION plugin owns the surface this card's action
    // opens (`slot-hydration` / `slot-hydration-at`, see
    // fixtures/plugin-surfaces.json5), so its owning plugin decides whether the
    // card exists at all (user report: "this is an hydration plugin related. it
    // shouldnt be shown if the plugin is disabled"). The old gate read `weather`
    // — a dependency of hydration, never its owner — so turning hydration off
    // left the card offering a surface that was not mounted. `weather` stays as
    // the declared dependency check (`requires: ['weather']`): the engine reads
    // its targets from the forecast, and a hydration surface on an app with no
    // weather is not a state the catalogue allows either. The action always
    // renders: a nudge with nothing to tap is a dead card.
    // The timeline's own advice stands these two down: a card that invents a
    // "250 ml" beside the plan's "Drink 400 ml at 10:20" is two answers to one
    // question (see the next_intake card above).
    if (isPluginEnabled('hydrationNutrition') && isPluginEnabled('weather')
        && !_tlIntake.length && !isSuggestionDismissed('water_refill')) {
      // LOG-DRIVEN, not a standing nudge. The old copy said "log your next water
      // refill" while nothing in the app could log one, and the card fired on
      // every active trip whether you had drunk anything or not.
      //
      // The comparison is per DAY: the engine's `totalWater` is a TRIP total, so
      // one day's log against it would read as "behind" on every day of a long
      // trip. `waterPerDay` is the service's own per-day local, and the pace is
      // the share of the ACTIVE day that has passed.
      var waterRes = readHydrationResult(draft);
      var perDayL = (waterRes && Number(waterRes.waterPerDay) > 0) ? Number(waterRes.waterPerDay) : 0;
      var loggedMl = 0;
      try {
        var todayLog = readIntake() || [];
        for (var wli = 0; wli < todayLog.length; wli++) {
          if (todayLog[wli] && todayLog[wli].kind === 'water') loggedMl += Number(todayLog[wli].amountMl) || 0;
        }
      } catch (_) { loggedMl = 0; }
      var paceMl = 0;
      if (perDayL > 0) {
        var nowD = new Date();
        var elapsedH = nowD.getHours() + (nowD.getMinutes() / 60);
        var activeH = Number(waterRes && waterRes.activeHours) > 0 ? Number(waterRes.activeHours) : 0;
        paceMl = Math.round(perDayL * 1000 * (activeH > 0 ? Math.min(1, elapsedH / activeH) : 0));
      }
      var behindMl = Math.max(0, paceMl - loggedMl);
      // Nothing logged yet, or behind the pace. With no engine there is no pace
      // to be behind, so the card shows only while the day's log is empty.
      if (loggedMl === 0 || behindMl > 0) {
        var waterHtml = perDayL > 0
          ? _t(locale, 'dashboard.widget.tripDialer.sugWater',
            '{logged} ml logged today · {target} L for the trip.',
            { logged: loggedMl, target: Math.round(perDayL * 10) / 10 })
          : _t(locale, 'dashboard.widget.tripDialer.sugWaterNoTarget',
            '{logged} ml logged today.', { logged: loggedMl });
        if (behindMl > 0) {
          waterHtml += ' ' + _t(locale, 'dashboard.widget.tripDialer.sugWaterBehind',
            'You’re {n} ml behind the pace.', { n: behindMl });
        }
        sugs.push({
          cls: 'tp-tint-emerald', icon: _tpI('svgCloudRain', '💧'), id: 'tp-sug-water',
          title: _t(locale, 'dashboard.widget.tripDialer.titleWater', 'Hydration Log'),
          html: waterHtml,
          actionCls: 'tp-btn-action',
          actionLabel: _t(locale, 'dashboard.widget.tripDialer.actWaterLog', 'Log 250 ml'),
          actionId: 'tp-act-water-log',
          action2Cls: 'tp-btn-action tp-btn-sec',
          action2Label: _t(locale, 'dashboard.widget.tripDialer.actHydration', 'Hydration'),
          action2Id: 'tp-act-water',
          dismissId: 'tp-dsm-water', rule: 'water_refill'
        });
      }
    }
    // food_checkin: the gap between planned meal times, derived (see the action
    // handler). Fires only when the trip actually carries calories and the last
    // food entry is older than that gap.
    // Same owner as the water card above: the meal gap is the HYDRATION plugin's
    // question, so it stands down with that plugin rather than with weather.
    if (isPluginEnabled('hydrationNutrition') && isPluginEnabled('weather')
        && !_tlIntake.length && !isSuggestionDismissed('food_checkin')) {
      var foodRes = readHydrationResult(draft);
      var kcalTrip = foodRes ? Number(foodRes.totalCalories) : 0;
      if (kcalTrip > 0) {
        var foodGapH = 3;
        var activeForGap = Number(foodRes && foodRes.activeHours) || 0;
        if (activeForGap > 0) foodGapH = Math.min(5, Math.max(1.5, activeForGap / 3));
        var lastFoodMins = -1;
        try {
          var foodLog = readIntake() || [];
          for (var fli = 0; fli < foodLog.length; fli++) {
            var fe = foodLog[fli];
            if (!fe || fe.kind !== 'food') continue;
            var bits = String(fe.time || '').split(':');
            var mins = (Number(bits[0]) || 0) * 60 + (Number(bits[1]) || 0);
            if (mins > lastFoodMins) lastFoodMins = mins;
          }
        } catch (_) { lastFoodMins = -1; }
        var nowMins = new Date().getHours() * 60 + new Date().getMinutes();
        var sinceMins = lastFoodMins < 0 ? 100000 : Math.max(0, nowMins - lastFoodMins);
        if (sinceMins >= foodGapH * 60) {
          sugs.push({
            cls: 'tp-tint-navy', icon: _tpI('svgMeal', '🍱'), id: 'tp-sug-food',
            title: _t(locale, 'dashboard.widget.tripDialer.titleFood', 'Food Check-In'),
            html: _t(locale, 'dashboard.widget.tripDialer.sugFood',
              'Nothing logged for {h} — time for a snack.', { h: Math.round(foodGapH * 10) / 10 + ' h' }),
            actionCls: 'tp-btn-action tp-btn-sec',
            actionLabel: _t(locale, 'dashboard.widget.tripDialer.actFoodLog', 'Log a snack'),
            actionId: 'tp-act-food-log',
            dismissId: 'tp-dsm-food', rule: 'food_checkin'
          });
        }
      }
    }
    // resupply_plan: a leg whose need is bigger than you can CARRY. This is the
    // reminder the estimate cannot give you at the trailhead — it only exists
    // once the trip is split into legs, so it fires from the engine's own
    // `resupply.legsNeedingResupply`, and says NOTHING when every leg fits.
    //
    // The copy names WHICH plan it is showing: `source: 'user'` means the legs
    // are the user's tagged stops, `'derived'` means the app split the trip
    // itself. Presenting the fallback as their own choice is the defect the
    // service's own contract warns about.
    if (isPluginEnabled('weather') && !isSuggestionDismissed('resupply_plan')) {
      var resResult = readHydrationResult(draft);
      var resupply = (resResult && resResult.resupply) ? resResult.resupply : null;
      var shortLegs = [];
      if (resupply && Array.isArray(resupply.legsNeedingResupply)) {
        for (var rli = 0; rli < resupply.legsNeedingResupply.length; rli++) {
          var leg = resupply.legsNeedingResupply[rli];
          if (leg && ((Number(leg.waterShortfallL) || 0) > 0 || (Number(leg.foodShortfallKg) || 0) > 0)) {
            shortLegs.push(leg);
          }
        }
      }
      if (shortLegs.length) {
        var waterShort = 0;
        var foodShort = 0;
        for (var sli = 0; sli < shortLegs.length; sli++) {
          waterShort += Number(shortLegs[sli].waterShortfallL) || 0;
          foodShort += Number(shortLegs[sli].foodShortfallKg) || 0;
        }
        var capWater = Math.round((Number(resupply.waterCarryCapacityL) || 0) * 10) / 10;
        var capFood = Math.round((Number(resupply.foodCarryCapacityKg) || 0) * 100) / 100;
        var gatherL = Math.round(waterShort * 10) / 10;
        var gatherKg = Math.round(foodShort * 100) / 100;
        var resHtml = (resupply.source === 'user')
          ? _t(locale, 'dashboard.widget.tripDialer.sugResupply',
            'Carry limit {w} L · {f} kg — you’ll need to gather {g} L between your resupply stops.',
            { w: capWater, f: capFood, g: gatherL })
          : _t(locale, 'dashboard.widget.tripDialer.sugResupplyDerived',
            'Carry limit {w} L · {f} kg — the legs we split this trip into need {g} L gathered on the way. Tag resupply stops on the route to make it yours.',
            { w: capWater, f: capFood, g: gatherL });
        if (gatherKg > 0) {
          resHtml += ' ' + _t(locale, 'dashboard.widget.tripDialer.sugResupplyFood',
            'Food is short by {k} kg too.', { k: gatherKg });
        }
        sugs.push({
          cls: 'tp-tint-sky', icon: _tpI('svgShoppingCart', _tpI('svgBox', '🛒')), id: 'tp-sug-resupply',
          title: _t(locale, 'dashboard.widget.tripDialer.titleResupply', 'Resupply Plan'),
          html: resHtml,
          actionCls: 'tp-btn-action tp-btn-sec',
          actionLabel: _t(locale, 'dashboard.widget.tripDialer.actResupply', 'Resupply plan'),
          actionId: 'tp-act-resupply',
          dismissId: 'tp-dsm-resupply', rule: 'resupply_plan'
        });
      }
    }
  } else if (phase === 'wrap') {
    // Wrap debrief SET (audit 2026-09 recommendation): the wrap phase used to
    // offer a single generic "review your gear" card. A finished trip needs
    // three things — its own numbers, the unpack / dead-weight review, and the
    // journal entry — so each is its own dismissible card and none of them
    // depends on the gear plugin being on.
    //
    // trip_stats: the trip's own numbers from the canonical readTripStats seam
    // (lastApiResult → draft fallback). Always available: unknown values render
    // the honest '—' rather than a fabricated figure.
    if (!isSuggestionDismissed('trip_stats')) {
      var wrapStats = readTripStats(draft);
      sugs.push({
        cls: 'tp-sug-succ', icon: _tpI('svgChart', _tpI('svgTarget', '📊')), id: 'tp-sug-wrap-stats',
        title: _t(locale, 'dashboard.widget.tripDialer.titleWrapStats', 'Trip Numbers'),
        html: _t(locale, 'dashboard.widget.tripDialer.sugWrapStats',
          '{dist} · {time} · {gain}', { dist: wrapStats.dist, time: wrapStats.time, gain: wrapStats.gain }),
        actionCls: 'tp-btn-action tp-btn-succ', actionLabel: _t(locale, 'dashboard.widget.tripDialer.actOpenDebrief', 'Open Debrief'), actionId: 'tp-act-wrap-stats',
        dismissId: 'tp-dsm-wrap-stats', rule: 'trip_stats'
      });
    }
    // dead_weight: gearManager on + real checklist
    if (isPluginEnabled('gearManager') && gc.total > 0 && !isSuggestionDismissed('dead_weight')) {
      sugs.push({
        cls: 'tp-tint-red', icon: _tpI('svgScale', _tpI('svgBox', '⚖️')), id: 'tp-sug-dead',
        title: _t(locale, 'dashboard.widget.tripDialer.titleDeadWeight', 'Pack Debrief'),
        html: _t(locale, 'dashboard.widget.tripDialer.sugDead', 'Review your packed gear for next trip.'),
        actionCls: 'tp-btn-action', actionLabel: _t(locale, 'dashboard.widget.tripDialer.actReviewGear', 'Review Gear'), actionId: 'tp-act-dead',
        dismissId: 'tp-dsm-dead', rule: 'dead_weight'
      });
    }
    // journal_entry: capture the trip while it is fresh.
    if (!isSuggestionDismissed('journal_entry')) {
      sugs.push({
        cls: 'tp-tint-sky', icon: _tpI('svgBook', '📓'), id: 'tp-sug-wrap-journal',
        title: _t(locale, 'dashboard.widget.tripDialer.titleWrapJournal', 'Trip Journal'),
        html: _t(locale, 'dashboard.widget.tripDialer.sugWrapJournal',
          'Write down what you learned while the trip is still fresh.'),
        actionCls: 'tp-btn-action tp-btn-sec', actionLabel: _t(locale, 'dashboard.widget.tripDialer.actWriteJournal', 'Journal Entry'), actionId: 'tp-act-wrap-journal',
        dismissId: 'tp-dsm-wrap-journal', rule: 'journal_entry'
      });
    }
  }

  // Sky/light opportunities that used to live on the Insights card. Both are
  // recommendations, never hazards, so they rank below logistics.
  if (surface !== 'dashboard' && (phase === 'prep' || phase === 'active')) {
    _pushSkyOpportunities(locale, draft, wData, sugs);
  }

  // A hazard card that is the ONLY suggestion must step aside: the tracker's
  // What's-next red confirm row renders exactly when the feed is empty and
  // owns this state there (one hazard prompt, never two). The card exists to
  // outrank COMPETING suggestions — packing, logistics, advisories.
  if (surface !== 'dashboard' && sugs.length === 1 && sugs[0].rule === 'serious_hazard_review') {
    sugs = [];
  }

  // Sort suggestions deterministically according to the priority matrix
  var RULE_PRIORITIES = {
    // An unacknowledged serious hazard is the ONE thing that blocks the trip:
    // the Active Trip's deploy gate stays red until it is reviewed, so its
    // card is first and nothing may outrank it (user request 2026-11).
    serious_hazard_review: 112,
    // Physical hazards first, advisories and logistics after (audit 2026-09
    // rebalance): the score advisory used to outrank a real freezing hazard,
    // and crew trivia outranked permits/prep.
    start_time_passed: 100,
    freezing_hazard: 96,
    heat_hazard: 94,
    weather_shift: 92,
    score_hazard: 90,
    priority_notes: 88,
    sunset_pitch: 86,
    behind_pace: 84,
    // A missing first-aid kit outranks the packing nudge: an unpacked item is
    // a step left, a missing kit is a capability the trip does not have.
    first_aid_kit: 82,
    gear_pack: 80,
    prime_opportunity: 79,
    balanced_light: 42,
    starlink_pass: 38,
    pre_trip_check: 78,
    // The shop is the last prep step: the picks exist, only the buying is left.
    meal_shopping: 76,
    // Below the paperwork card: both are LOGISTICS, and the documents are the
    // one you need before the trailhead.
    meal_plan_check: 77,
    crew_check: 76,
    camp_pitch: 60,
    waypoint_checkin: 52,
    resupply_plan: 51,
    food_checkin: 49,
    water_refill: 50,
    celestial_event: 40,
    dead_weight: 36,
    trip_stats: 34,
    journal_entry: 30
  };
  sugs.sort(function (a, b) {
    var pa = a.weight || RULE_PRIORITIES[a.rule] || 50;
    var pb = b.weight || RULE_PRIORITIES[b.rule] || 50;
    return pb - pa;
  });

  var totalSugs = sugs.length;
  var currIdx = (typeof slotEl._tpSugIndex === 'number') ? slotEl._tpSugIndex : 0;
  if (currIdx >= totalSugs) currIdx = Math.max(0, totalSugs - 1);
  if (currIdx < 0) currIdx = 0;
  slotEl._tpSugIndex = currIdx;

  var sugHtml = '';
  // Dashboard surface (spec §12): the suggestion column is owned by the
  // APP-LEVEL feed — §12 cards when any rule fires; empty when every rule
  // is satisfied/dismissed (the §12 all-clear then renders in the
  // What's-next slot below, §12.8). The idle all-clear and phase all-clears
  // are Active-Trip surface copies and must never override the dashboard
  // feed (a no-trip dashboard is exactly when onboarding fires).
  if (phase === 'idle' && surface !== 'dashboard') {
    sugHtml = '<div class="tp-all-clear">'
      + '<span aria-hidden="true">✨</span>'
      + '<span data-i18n="dashboard.widget.tripDialer.idleSubtitle">No active trip draft loaded. Open Trip Designer to begin.</span>'
      + '</div>';
  } else if (totalSugs === 0 && surface !== 'dashboard') {
    // NOTHING TO SUGGEST IS NOT A SUGGESTION (user request 2026-12-08: "remove
    // [the] Steady on trail. All systems nominal."). A running trip with every
    // rule satisfied said so in the column the next action lives in, so the
    // card grew a status line where it had nothing to offer — the trail is
    // either asking something of the walker or it is not. The wrap keeps its
    // line: that one is the end of the trip, not a quiet minute on it.
    if (phase === 'prep' || phase === 'active') {
      sugHtml = '';
    } else {
      sugHtml = '<div class="tp-all-clear">'
        + '<span aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"></path><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"></path><path d="M6 4h12v7a6 6 0 0 1-12 0V4Z"></path><path d="M12 17v3"></path><path d="M8 20h8"></path></svg></span>'
        + '<span data-i18n="dashboard.widget.tripDialer.allClearWrap">Journey complete. Data synchronized with Lifetime Stats.</span>'
        + '</div>';
    }
  } else if (totalSugs === 0 && surface === 'dashboard') {
    // All §12 rules satisfied/dismissed → no card here; the What's-next
    // slot carries the §12 all-clear (avoids duplicating all-clear copy).
    sugHtml = '';
  } else {
    var sg = sugs[currIdx];
    var _tpDismissIco = '<span aria-hidden="true">' + _tpI('svgX', '✕') + '</span>';
    var counterHtml = totalSugs > 1
      ? '<div class="tp-sug-nav">'
        + '<span class="tp-sug-counter">' + (currIdx + 1) + ' of ' + totalSugs + '</span>'
        + '<button type="button" class="tp-sug-nav-btn" id="tp-sug-prev" title="' + _t(locale, 'dashboard.widget.tripDialer.prevAria', 'Previous suggestion') + '" aria-label="' + _t(locale, 'dashboard.widget.tripDialer.prevAria', 'Previous suggestion') + '"><span aria-hidden="true">' + _tpI('svgChevronLeft', '‹') + '</span></button>'
        + '<button type="button" class="tp-sug-nav-btn" id="tp-sug-next" title="' + _t(locale, 'dashboard.widget.tripDialer.nextAria', 'Next suggestion') + '" aria-label="' + _t(locale, 'dashboard.widget.tripDialer.nextAria', 'Next suggestion') + '"><span aria-hidden="true">' + _tpI('svgChevronRight', '›') + '</span></button>'
        + '<button type="button" class="tp-btn-dismiss" id="' + sg.dismissId + '" title="' + _t(locale, 'dashboard.widget.tripDialer.dismissAria', 'Dismiss suggestion') + '" aria-label="' + _t(locale, 'dashboard.widget.tripDialer.dismissAria', 'Dismiss suggestion') + '">' + _tpDismissIco + '</button>'
        + '</div>'
      : '<div class="tp-sug-nav">'
        + '<button type="button" class="tp-btn-dismiss" id="' + sg.dismissId + '" title="' + _t(locale, 'dashboard.widget.tripDialer.dismissAria', 'Dismiss suggestion') + '" aria-label="' + _t(locale, 'dashboard.widget.tripDialer.dismissAria', 'Dismiss suggestion') + '">' + _tpDismissIco + '</button>'
        + '</div>';

    // Departure-window comparison: when the weather suggestion is in compare
    // mode, swap the action row for Apply Recommended / Keep Original and
    // append the diff panel to the suggestion body. V2 upgrade: when the
    // weather payload has hourly data, the diff panel is replaced by the
    // interactive 12-hour departure ribbon (bars the user can tap to
    // re-target the recommended hour); the text diff remains the fallback.
    var compareActive = !!(sg.compare && slotEl._tpCompare);
    var ribbonHtml = (compareActive && sg.compare)
      ? _buildDepartureRibbon(wData, locale, sg.compare)
      : '';
    // The Apply label names the resolved recommended hour when the ribbon is
    // showing (mockup: "⚡ Lock Recommended Start (05:30)") so the action
    // and the visual never disagree.
    var applyLabel = ribbonHtml
      ? _t(locale, 'dashboard.widget.tripDialer.compare.lock', 'Lock Start {time}', { time: padHour(slotEl._tpCompare.recHour) })
      : _t(locale, 'dashboard.widget.tripDialer.compare.apply', 'Apply Recommended');
    // V2 action bar order (trip_dialer_v2_mockup): secondary/ghost actions
    // render LEFT, the primary glow action renders LAST (rightmost) — the
    // glow is the hierarchy signal. Keep Original is a ghost. (User request:
    // the standalone Maybe Later ghost was removed — the nav ‹/› buttons and
    // the ✕ dismiss already cover "not now", so the ghost only duplicated
    // the next-slide action.)
    var actionsHtml;
    if (compareActive) {
      actionsHtml = '<div class="tp-sug-actions">'
        + '<button type="button" class="tp-btn-ghost" id="tp-act-compare-keep" title="' + _t(locale, 'dashboard.widget.tripDialer.compare.keep', 'Keep Original') + '">' + _t(locale, 'dashboard.widget.tripDialer.compare.keep', 'Keep Original') + '</button>'
        + '<button type="button" class="tp-btn-action tp-btn-warn" id="tp-act-compare-apply" title="' + _esc(applyLabel) + '"><span aria-hidden="true">' + _tpI('svgBolt', _tpI('svgSparkle', '⚡')) + '</span> ' + _esc(applyLabel) + '</button>'
        + '</div>';
    } else {
      function _tpActionIcon(id, label) {
        var s = String(id || '') + ' ' + String(label || '');
        if (/tp-dash-act-gear\b|actAddGear|Add Items|Check Gear|Review gear/i.test(s)) return _tpI('svgBox', '🎒');
        if (/tp-dash-act-import\b|actImportGear|\bImport\b/i.test(s)) return _tpI('svgImport', '⬆️');
        if (/tp-dash-act-profile\b|actCompleteProfile|Complete Profile/i.test(s)) return _tpI('svgUser', '👤');
        if (/tp-dash-act-tips\b|actViewTips|View Tips/i.test(s)) return _tpI('svgSparkle', '💡');
        if (/tp-dash-act-plugins\b|actManagePlugins|Manage Plugins/i.test(s)) return _tpI('svgSettings', '⚙️');
        if (/actUpgradePro|Upgrade to Pro/i.test(s)) return _tpI('svgTrophy', '👑');
        if (/actResumeTrip|actPlanTrip|Plan New Trip|Resume Trip|Continue planning|Continuar planificaci/i.test(s)) return _tpI('svgCompass', '🧭');
        if (/actAddFavourite|Add Favourite/i.test(s)) return _tpI('svgStar', _tpI('svgSparkle', '🌟'));
        if (/actSaveRoute|Save a Route|actReviewRoute|Review Route/i.test(s)) return _tpI('svgMap', '🗺️');
        if (/actViewAchievements|View Achievements/i.test(s)) return _tpI('svgTrophy', '🏅');
        if (/actSkyOutlook|actCelestial|Sky Outlook/i.test(s)) return _tpI('svgTelescope', _tpI('svgMoon', '🔭'));
        if (/actViewActiveTrip|View Active Trip/i.test(s)) return _tpI('svgTarget', '🎯');
        if (/actAddApiKey|Connect API Key/i.test(s)) return _tpI('svgKey', _tpI('svgSettings', '🔑'));
        if (/actSetHome|actChangeLocation|Set Home|Change Location/i.test(s)) return _tpI('svgPin', '📍');
        if (/actAppearance|Customize Look/i.test(s)) return _tpI('svgPalette', _tpI('svgSettings', '🎨'));
        if (/actWeatherWindow|Plan in the Window/i.test(s)) return _tpI('svgClock', '⏱️');
        if (/actTripHistory|View Trip History/i.test(s)) return _tpI('svgBook', '📜');
        if (/actReviewAll|Review Preferences/i.test(s)) return _tpI('svgSettings', '⚙️');
        if (/actShift|Shift|Pack All/i.test(s)) return _tpI('svgBolt', _tpI('svgSparkle', '⚡'));
        if (/actReviewHazard|Review Hazard|actReviewHazards/i.test(s)) return _tpI('svgFlag', '🚩');
        if (/actHydration|Hydration|Resupply plan|Log 250 ml/i.test(s)) return _tpI('svgCloudRain', '💧');
        if (/actAdjust|Adjust/i.test(s)) return _tpI('svgRefresh', _tpI('svgSettings', '🔄'));
        if (/actInsights|View Insights/i.test(s)) return _tpI('svgSearch', _tpI('svgSparkle', '🔍'));
        if (/actReviewNotes|Review Notes|actAddToNotes|Add to My notes/i.test(s)) return _tpI('svgNote', _tpI('svgBook', '📝'));
        if (/actPlanMeals|Plan meals|Log a snack/i.test(s)) return _tpI('svgMeal', '🍱');
        if (/actShopping|Shopping list/i.test(s)) return _tpI('svgShoppingCart', _tpI('svgBox', '🛒'));
        if (/actFirstAid|Build the kit/i.test(s)) return _tpI('svgMedical', _tpI('svgPlus', '🩹'));
        if (/actPitch|Check Pitch|Camp Pitch/i.test(s)) return _tpI('svgCamp', '🏕️');
        if (/actSos|Configure SOS/i.test(s)) return _tpI('svgRadio', _tpI('svgSignal', '📡'));
        if (/actCrew|Manage Crew/i.test(s)) return _tpI('svgUser', '👥');
        if (/actUpdateStart|Update Start/i.test(s)) return _tpI('svgClock', '⏰');
        if (/actEditDate|Edit Date/i.test(s)) return _tpI('svgCalendar', '🗓️');
        if (/actOpenDebrief|Open Debrief/i.test(s)) return _tpI('svgChart', _tpI('svgTarget', '📊'));
        if (/actWriteJournal|Journal Entry/i.test(s)) return _tpI('svgBook', '📓');
        if (/actForecast|View Forecast/i.test(s)) return _tpI('svgForecast', _tpI('svgCloudSun', '🌤️'));
        if (/actBreak|Take a break|End break/i.test(s)) return _tpI('svgCoffee', '☕');
        if (/actCheckin|Check In|Check in at Return/i.test(s)) return _tpI('svgPin', '📍');
        return '';
      }
      function _tpActionHtml(id, label) {
        return _esc(String(label || ''));
      }
      actionsHtml = '<div class="tp-sug-actions">'
        + (sg.action2Label && sg.action2Id ? '<button type="button" class="' + sg.action2Cls + '" id="' + sg.action2Id + '">' + _tpActionHtml(sg.action2Id, sg.action2Label) + '</button>' : '')
        + (sg.actionLabel && sg.actionId ? '<button type="button" class="' + sg.actionCls + '" id="' + sg.actionId + '">' + _tpActionHtml(sg.actionId, sg.actionLabel) + '</button>' : '')
        + '</div>';
    }

    var compareHtml = '';
    if (compareActive && sg.compare) {
      var _cmp = slotEl._tpCompare;
      if (ribbonHtml) {
        compareHtml = ribbonHtml;
      } else {
        var _origTxt = _t(locale, 'dashboard.widget.tripDialer.compare.original', 'Original Start: {time} · {rain}% Rain',
          { time: padHour(_cmp.origHour), rain: Math.round(_cmp.origRain) });
        var _recRainTxt = (_cmp.recRain == null)
          ? _t(locale, 'dashboard.widget.tripDialer.compare.nodata', 'No data')
          : (_cmp.recRain <= 0 ? _t(locale, 'dashboard.widget.tripDialer.compare.clear', 'Clear Skies') : Math.round(_cmp.recRain) + '% Rain');
        var _recTxt = _t(locale, 'dashboard.widget.tripDialer.compare.recommended', 'Recommended Start: {time} · {rainText}',
          { time: padHour(_cmp.recHour), rainText: _recRainTxt });
        compareHtml = '<div class="tp-compare">'
          + '<div class="tp-compare-title">' + _t(locale, 'dashboard.widget.tripDialer.compare.title', 'Departure Window Diff') + '</div>'
          + '<div class="tp-compare-row tp-compare-orig">' + _origTxt + '</div>'
          + '<div class="tp-compare-row tp-compare-rec">' + _recTxt + '</div>'
          + '</div>';
      }
    }

    sugHtml = '<div class="tp-sug-box ' + sg.cls + '" id="' + sg.id + '">'
      + '<div class="tp-sug-head">'
        + '<div class="tp-sug-left">'
          + '<span class="tp-sug-icon" aria-hidden="true">' + _tpGlyphSvg(sg.icon) + '</span>'
          + '<strong class="tp-sug-title">' + (sg.title || '') + '</strong>'
        + '</div>'
        + counterHtml        + '</div>'        + '<div class="tp-sug-body">'
        + '<div class="tp-sug-text">' + sg.html + '</div>'
        + compareHtml
      + '</div>'
      + '<div class="tp-sug-footer">'
        + actionsHtml
      + '</div>'
      + '</div>';
  }

  // ── Tracker column (centerpiece per phase) ──
  // "What's next?" hint (user request): the prep tracker names the single
  // most useful next step with actionable 1-tap buttons.
  // "What's next?" hint (user request): render it ONLY when no suggestions
  // are showing — next-step guidance must not duplicate an active banner
  // (spec §5: no duplicate banners). Dismiss/resolve every suggestion first.
  // Surface gate (same rule as the suggestion feed): the trip-flow "What's
  // next?" hint only belongs on the ACTIVE-TRIP surface (-at). The dashboard
  // surface renders the §12 all-clear copy instead when every app-level
  // suggestion is dismissed.
  var showWhatsNext = totalSugs === 0 && (surface === 'active' || surface === 'dashboard');
  var whatsNext = '';
  var whatsNextClass = '';
  var whatsNextIcon = '';
  var whatsNextActionHtml = '';
  // ONE GLYPH AND ONE TINT WITH THE ROUTE PANE'S FOOTER (user request
  // 2026-12-08: "unify style stroke svg and tint"). The trip route's footer
  // ends a live trip with `.atf-sub-btn` buttons — a neutral rgba surface whose
  // only colour is a tinted 1em `ul-ico-svg` stroke glyph — while this card
  // printed EMOJI inside filled pills, so two surfaces that both offer
  // Check In / Finish / Take a break read as two design systems on one screen.
  // Same surface, same glyph, tint carried by the icon (never by the bubble).
  var WN_ICO = {
    sparkle: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v4"></path><path d="M12 17v4"></path><path d="M5 12H3"></path><path d="M21 12h-2"></path><path d="m6.6 6.6-1.4-1.4"></path><path d="m18.8 18.8-1.4-1.4"></path><path d="m6.6 17.4-1.4 1.4"></path><path d="m18.8 5.2-1.4 1.4"></path></svg>',
    clock: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>',
    pack: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 8h12v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"></path><path d="M9 8V6a3 3 0 0 1 6 0v2"></path><path d="M9 13h6"></path></svg>',
    cloud: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v2"></path><path d="M5.6 5.6 7 7"></path><path d="m18.4 5.6-1.4 1.4"></path><path d="M4 11H2"></path><path d="M17 12a4 4 0 0 1 0 8H8a4 4 0 0 1-1-7.9"></path></svg>',
    check: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"></path></svg>',
    boot: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 19h16"></path><path d="M6 19V9l3-3 3 3 3-2 3 4v8"></path></svg>',
    pin: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"></path><circle cx="12" cy="10" r="2.5"></circle></svg>',
    flag: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 21V4"></path><path d="M5 4h14l-3 4.5 3 4.5H5z"></path></svg>',
    calendar: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M8 3v4"></path><path d="M16 3v4"></path><path d="M3 11h18"></path></svg>',
    bolt: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M13 2 4 14h6l-1 8 9-12h-6z"></path></svg>',
    start: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 15c3.5 0 9-5.5 9-10 0 0 4 0 4 4 0 4-5.5 9.5-9 9.5"></path><path d="m5 15 4 4"></path></svg>',
    trophy: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 4h8v5a4 4 0 0 1-8 0z"></path><path d="M8 5H5v2a3 3 0 0 0 3 3"></path><path d="M16 5h3v2a3 3 0 0 1-3 3"></path><path d="M12 13v5"></path><path d="M9 21h6"></path></svg>',
    compass: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="m15 9-2 4-4 2 2-4z"></path></svg>',
    chart: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 20V10"></path><path d="M10 20V4"></path><path d="M16 20v-7"></path><path d="M22 20H2"></path></svg>'
  };
  // One builder for every press in this card, so the surface cannot drift
  // button by button. `variant` only chooses the ICON's tint.
  var wnBtn = function (variant, icon, id, title, label) {
    return '<button type="button" class="tp-wn-btn' + (variant ? ' tp-wn-btn--' + variant : '') + '" id="' + id + '"'
      + ' title="' + title + '">'
      + '<span class="tp-wn-ico" aria-hidden="true">' + icon + '</span>'
      + '<span>' + label + '</span>'
      + '</button>';
  };
  if (surface === 'dashboard') {
    whatsNextIcon = WN_ICO.sparkle;
    whatsNext = _t(locale, 'dashboard.widget.tripDialerDash.allClearDashboard',
      'All set on the dashboard. Ready to plan your next adventure?');
  } else if (phase === 'prep') {
    if (startPassed) {
      whatsNextClass = 'tp-wn-warn';
      whatsNextIcon = WN_ICO.clock;
      whatsNext = _t(locale, 'dashboard.widget.tripDialer.whatsNextStart',
        'Update your start date to continue.');
      whatsNextActionHtml = '<div class="tp-wn-actions">'
        + wnBtn('checkin', WN_ICO.calendar, 'tp-act-wn-designer',
          _esc(_t(locale, 'dashboard.widget.tripDialer.actEditDateTitle', 'Open Trip Designer')),
          _esc(_t(locale, 'dashboard.widget.tripDialer.actEditDate', 'Edit Date')))
        + wnBtn('start', WN_ICO.bolt, 'tp-act-wn-start',
          _esc(_t(locale, 'dashboard.widget.tripDialer.actSetToNowTitle', 'Set trip start to now')),
          _esc(_t(locale, 'dashboard.widget.tripDialer.actSetToNow', 'Set to Now')))
        + '</div>';
    } else if (needsAttention > 0 && isPluginEnabled('gearManager')) {
      // The pack count comes from the gear checklist, so with the GEAR PLUGIN
      // OFF this branch has nothing to report — it used to render "Pack 2
      // remaining gear item(s)" with a Pack All button for a pack the user had
      // switched off (user report 2026-11: "don't show if gear manager
      // extension is disabled"). The fall-through is the briefing hint, which
      // is also the true next step then.
      whatsNextIcon = WN_ICO.pack;
      whatsNext = _t(locale, 'dashboard.widget.tripDialer.whatsNextGear',
        'Pack {n} remaining gear item(s).', { n: needsAttention });
      whatsNextActionHtml = '<div class="tp-wn-actions">'
        + wnBtn('start', WN_ICO.bolt, 'tp-act-wn-pack',
          _t(locale, 'dashboard.widget.tripDialer.packAllTitle', 'Pack all items'),
          _t(locale, 'dashboard.widget.tripDialer.packAll', 'Pack All'))
        + '</div>';
    } else {
      whatsNextIcon = WN_ICO.cloud;
      whatsNext = _t(locale, 'dashboard.widget.tripDialer.whatsNextBrief',
        'Review the weather briefing and confirm your forecast.');
      // Hazard-review mode (hero CTA is warn-red "REVIEW HAZARDS &
      // CONTINUE"): the trip cannot be started until serious hazards are
      // explicitly acknowledged, so the shortcut Start Trip button is
      // hidden (no bypassing the review gate) and the confirm action
      // adopts the CTA's tint + wording so both surfaces agree (user
      // request 2026-08). This is the ONE mode that keeps a filled button:
      // a hazard review is not a neutral next step.
      var ctaMode = readCtaHazardMode();
      if (ctaMode.red) {
        whatsNextClass = 'tp-wn-warn tp-wn-stack';
        var hazardsLabel = ctaMode.label || _t(locale, 'dashboard.widget.tripDialer.actReviewHazards', 'REVIEW HAZARDS & CONTINUE');
        // Red CTA renders BELOW the "What's next?" text as a full-width row
        // (user request) — the single action in this mode.
        // This press keeps the app's filled red CTA (its own classes and its
        // flag glyph): the neutral sub-button language unifies the ROUTINE
        // steps, and a hazard review is not routine (AGENTS §5.1 tokens, the
        // same `tp-btn-red` the hero and the hazard card wear).
        whatsNextActionHtml = '<div class="tp-wn-below">'
          + '<button type="button" class="tp-btn-action tp-btn-red" id="tp-act-wn-confirm-weather" title="' + _esc(hazardsLabel) + '">' + '\u{1F6A9} ' + _esc(hazardsLabel) + '</button>'
          + '</div>';
      } else {
        // Briefing confirmed? The Active Trip's weather step is satisfied
        // once the user confirms the forecast OR no high/med weather warnings
        // remain (atWeatherStepSatisfied — the same gate the deploy CTA
        // uses). When satisfied (hazards acknowledged + forecast confirmed),
        // the hint must NOT keep saying "review the weather briefing": it
        // reads as a ready-to-start confirmation with just the Start Trip
        // action (user report: the dialer stayed on the review copy after
        // acknowledging hazards + confirming).
        var wxSatisfied = false;
        try {
          if (typeof window !== 'undefined' && typeof window.atWeatherStepSatisfied === 'function') {
            wxSatisfied = !!window.atWeatherStepSatisfied();
          }
        } catch (_) {}
        if (wxSatisfied) {
          whatsNextClass = 'tp-wn-succ';
          whatsNextIcon = WN_ICO.check;
          whatsNext = _t(locale, 'dashboard.widget.tripDialer.whatsNextReady',
            'Briefing confirmed — ready to start when you are.');
          whatsNextActionHtml = '<div class="tp-wn-actions">'
            + wnBtn('start', WN_ICO.start, 'tp-act-wn-start-trip',
              _t(locale, 'dashboard.widget.tripDialer.actStartTrip', 'Start Trip'),
              _t(locale, 'dashboard.widget.tripDialer.actStartTrip', 'Start Trip'))
            + '</div>';
        } else {
          whatsNextClass = 'tp-wn-succ';
          whatsNextActionHtml = '<div class="tp-wn-actions">'
            + wnBtn('confirm', WN_ICO.cloud, 'tp-act-wn-confirm-weather',
              _t(locale, 'dashboard.widget.tripDialer.actConfirmWeather', 'Confirm Forecast'),
              _t(locale, 'dashboard.widget.tripDialer.actConfirmWeather', 'Confirm Forecast'))
            + wnBtn('start', WN_ICO.start, 'tp-act-wn-start-trip',
              _t(locale, 'dashboard.widget.tripDialer.actStartTrip', 'Start Trip'),
              _t(locale, 'dashboard.widget.tripDialer.actStartTrip', 'Start Trip'))
            + '</div>';
        }
      }
    }
  } else if (phase === 'active') {
    // Window-end awareness (user request): the dialer warns BEFORE the
    // planned end (within 30 min) and AFTER it passes (overdue). Same
    // derived source as the hero banner + duration-window widgets
    // (atTripWindowEndInfo in ActiveTripView.mjs — planned end +
    // 60-min grace); falls back to the plain check-in hint when the AT
    // seam isn't loaded (standalone mounts / sandbox). Informational
    // only — nothing is blocked or auto-completed.
    var winEnd = null;
    try {
      if (typeof window !== 'undefined' && typeof window.atTripWindowEndInfo === 'function') {
        winEnd = window.atTripWindowEndInfo();
      }
    } catch (_) {}
    // THE CHAIN IS LOGGED → FINISH IS THE OFFER (user ask 2026-11: "auto-offer
    // finish when the last route waypoint is logged, instead of only swapping
    // the button label"). The check-in card changed its press, but that card
    // lives in a carousel and may not be the visible one; What's-next always
    // is. Same store read (trailChainState), one completion seam.
    var _wnChain = trailChainState(draft);
    var _chainDone = _wnChain.allLogged;
    if (_chainDone) {
      whatsNextClass = 'tp-wn-succ';
      whatsNextIcon = WN_ICO.flag;
      whatsNext = _t(locale, 'dashboard.widget.tripDialer.whatsNextFinish',
        'Every stop is logged — finish the trip to close it out.');
      whatsNextActionHtml = '<div class="tp-wn-actions">'
        + wnBtn('finish', WN_ICO.flag, 'tp-act-wn-finish',
          _esc(_t(locale, 'dashboard.widget.tripDialer.actFinishTrip', 'Finish Trip')),
          _esc(_t(locale, 'dashboard.widget.tripDialer.actFinishTrip', 'Finish Trip')))
        + '</div>';
    } else if (winEnd && winEnd.overdue) {
      whatsNextClass = 'tp-wn-warn';
      whatsNextIcon = WN_ICO.clock;
      whatsNext = _t(locale, 'dashboard.widget.tripDialer.whatsNextOverdue',
        'Trip planned end passed {ago} — the window is over.', { ago: winEnd.overdue.label });
      whatsNextActionHtml = '<div class="tp-wn-actions">'
        + wnBtn('finish', WN_ICO.flag, 'tp-act-wn-finish',
          _t(locale, 'dashboard.widget.tripDialer.actFinishTrip', 'Finish Trip'),
          _t(locale, 'dashboard.widget.tripDialer.actFinishTrip', 'Finish Trip'))
        + '</div>';
    } else if (winEnd && winEnd.endingSoon) {
      whatsNextClass = 'tp-wn-warn';
      whatsNextIcon = WN_ICO.clock;
      whatsNext = _t(locale, 'dashboard.widget.tripDialer.whatsNextEndingSoon',
        'Trip window ends in about {n} min — wrap up or finish.', { n: Math.max(1, winEnd.minsLeft) });
      whatsNextActionHtml = '<div class="tp-wn-actions">'
        + wnBtn('checkin', WN_ICO.pin, 'tp-act-wn-checkin',
          _t(locale, 'dashboard.widget.tripDialer.actCheckin', 'Check In'),
          _t(locale, 'dashboard.widget.tripDialer.actCheckin', 'Check In'))
        + '</div>';
    } else {
      whatsNextClass = 'tp-wn-succ';
      whatsNextIcon = WN_ICO.boot;
      // WHICH PLACE THE PRESS LOGS (user request 2026-12-08: "specify what city
      // or coordinates we will check in"). "Log route check-ins along the trail"
      // named no stop at all, so the reader had to open the route to find out
      // where they were being sent. The name is user data entering an innerHTML
      // boundary — escaped once, where it enters the sentence (AGENTS.md §3.6).
      var _wnPlace = nextTrailStopPlace(_wnChain, locale);
      if (_wnPlace && _wnPlace.label) {
        whatsNext = _t(locale, 'dashboard.widget.tripDialer.whatsNextActiveAt',
          'Next check-in: {place} · {done} of {total} logged.',
          { place: _esc(_wnPlace.label), done: Math.min(_wnChain.done, _wnChain.total), total: _wnChain.total });
      } else {
        whatsNext = _t(locale, 'dashboard.widget.tripDialer.whatsNextActive',
          'Log route check-ins along the trail or finish your trip.');
      }
      var _wnCheckinTitle = (_wnPlace && _wnPlace.name)
        ? _t(locale, 'dashboard.widget.tripDialer.actCheckinAt', 'Check in at {name}', { name: _esc(_wnPlace.name) })
        : _t(locale, 'dashboard.widget.tripDialer.actCheckin', 'Check In');
      whatsNextActionHtml = '<div class="tp-wn-actions">'
        + wnBtn('checkin', WN_ICO.pin, 'tp-act-wn-checkin', _wnCheckinTitle,
          _t(locale, 'dashboard.widget.tripDialer.actCheckin', 'Check In'))
        + '</div>';
    }
  } else if (phase === 'wrap') {
    whatsNextClass = 'tp-wn-succ';
    whatsNextIcon = WN_ICO.trophy;
    whatsNext = _t(locale, 'dashboard.widget.tripDialer.whatsNextWrap',
      'View your trip debrief summary or start a new adventure.');
    whatsNextActionHtml = '<div class="tp-wn-actions">'
      + wnBtn('checkin', WN_ICO.compass, 'tp-act-wn-newtrip',
        _t(locale, 'dashboard.widget.tripDialer.actNewTrip', 'New Trip'),
        _t(locale, 'dashboard.widget.tripDialer.actNewTrip', 'New Trip'))
      + wnBtn('finish', WN_ICO.chart, 'tp-act-wn-summary',
        _t(locale, 'dashboard.widget.tripDialer.actViewSummary', 'View Summary'),
        _t(locale, 'dashboard.widget.tripDialer.actViewSummary', 'View Summary'))
      + '</div>';
  }
  // The "What's next?" hint lives in the suggestion column (sibling of the
  // all-clear / suggestion boxes, NOT inside the tracker) so it stacks with
  // the rest of the column (user request). Rendered as a soft box matching
  // the .tp-all-clear / .tp-sug-box language.
  var whatsNextHtml = '';
  if (whatsNext && showWhatsNext) {
    // User request (2026-08): "What's next?" is its own BOLD label on the
    // first line; the actionable hint text sits on the line BELOW it (the
    // action buttons row after that). The label is a dedicated i18n key so
    // the message strings stay prefix-free.
    var whatsNextTitle = _esc(_t(locale, 'dashboard.widget.tripDialer.whatsNextLabel', 'What\u2019s next?'));
    whatsNextHtml = '<div class="tp-whats-next ' + whatsNextClass + '">'
      + '<div class="tp-wn-left"><span class="tp-wn-ico" aria-hidden="true">' + whatsNextIcon + '</span><span class="tp-wn-title">' + whatsNextTitle + '</span></div>'
      + '<div class="tp-wn-msg" data-bind="tp-whats-next">' + whatsNext + '</div>'
      + whatsNextActionHtml
      + '</div>';
    // The dismiss X is wired by rule name at click time, so the render has to
    // leave the rule it represents on the slot.
  }
  var trackerHtml = '';
  if (surface === 'dashboard') {
    // Dashboard radar block (user request + trip_dialer_v2_mockup §13): the
    // app-level prep telemetry strip — Home Base / Gear Closet / Saved
    // Routes / Favourites. The dashboard surface owns no trip lifecycle, so
    // the strip renders in every phase here; the trip-level trackers
    // (Start/Gear/Wind/SOS grid, elevation stepper, wrap stats) stay on the
    // Active Trip surface.
    trackerHtml = _buildDashboardRadar(locale);
  } else if (phase === 'idle') {
    trackerHtml = '<div class="tp-tracker-box"><div style="font-size:11px;color:var(--text-muted,#64748b);padding:6px 4px;text-align:center;">'
      + _t(locale, 'dashboard.widget.tripDialer.idleTracker', 'Route, weather &amp; packing telemetry will appear here when a trip is planned.')
      + '</div></div>';
  } else if (phase === 'prep') {
    // NO PREP TELEMETRY GRID (user request 2026-11-29: "hide this in the active
    // trip"). The 2×2 strip (Start Hour / Gear Packed / Camp Wind / Emergency
    // SOS) was the mockup's summary of the same facts the Active Trip surface
    // states in its own hero and checklist, so on this surface it was a second
    // reading of one trip — and the strip also carried a state tint
    // (`tp-attention`) that made it the loudest thing in a card whose subject is
    // when you leave. The cells' sources stay where they are owned (the gear
    // bridge, the emergency contact, the weather service); nothing is measured
    // here any more.
    trackerHtml = '';
  } else if (phase === 'active') {
    // V2 Active Elevation Gradient Stepper (trip_dialer_v2_mockup §13) —
    // the waypoint chain sits on a decorative terrain-contour track (SVG
    // climb → crest → descend silhouette, aria-hidden, never real
    // altitudes). Driven by the REAL trip chain (origin → middle stops →
    // destination); a second camp only exists when the route actually has
    // more than one destination/waypoint — never fabricate one. The
    // destination stop carries a 🏕️ marker so the final goal reads at a
    // glance; the departed trailhead is ✓ and the next goal glows ●.
    var wps = readTrailWaypoints(draft);
    var pips = [];
    var _stopList = (draft && Array.isArray(draft.destinations))
      ? draft.destinations.filter(function (s) { return s != null && String(s).trim() !== ''; })
      : [];
    pips.push({ label: _draftPlaceLabel(draft, 'origin') || _t(locale, 'dashboard.widget.tripDialer.pipTrailhead', 'Trailhead'), state: 'done', destIdx: -1, wpIdx: -1 });
    for (var s = 0; s < _stopList.length; s++) {
      var isLastStop = (s === _stopList.length - 1 && !(draft && draft.destination));
      pips.push({ label: String(_stopList[s]), state: '', camp: isLastStop, destIdx: s });
    }
    if (draft && draft.destination) {
      pips.push({ label: String(draft.destination), state: '', camp: true, destIdx: _stopList.length });
    }
    if (pips.length < 2) {
      // Degenerate draft (active but no destination at all): keep a readable
      // two-step shape (trailhead → return) rather than a single dangling pip.
      // "Return" not "Camp" — a short waypoint-less trip (2-3h out-and-back)
      // ends back at the trailhead; fabricating a camp would be dummy data
      // (user request).
      pips.push({ label: _t(locale, 'dashboard.widget.tripDialer.pipReturn', 'Return'), state: '', camp: false, destIdx: -1 });
    }
    if (pips.length < 2) {
      // Degenerate draft (active but no destination at all): keep a readable
      // two-step shape (trailhead → return) rather than a single dangling pip.
      // "Return" not "Camp" — a short waypoint-less trip (2-3h out-and-back)
      // ends back at the trailhead; fabricating a camp would be dummy data
      // (user request).
    }
    var _doneCount = 0;
    var _currentIdx = -1;
    var pipHtml = '';    var resupplyWpIndices = (scen && scen.resupply && Array.isArray(scen.resupply.legsNeedingResupply) && scen.resupply.legsNeedingResupply.length > 0)
      ? scen.resupply.legsNeedingResupply.map(function (leg) { return leg.leg; })
      : null;
    var resupplyWpBadges = (resupplyWpIndices && resupplyWpIndices.length > 0 && wps.length > 0)
      ? resupplyWpIndices.reduce(function (acc, legIdx) {
          // Map each flagged leg to the waypoint that starts it (leg 1 starts at
          // the first destination after the trailhead; a 1-stop trip has no in-
          // trail resupply marker, the live-strip pill already covers it).
          var wpIdx = legIdx - 1;
          if (wpIdx >= 0 && wpIdx < wps.length) acc.push(wpIdx);
          return acc;
        }, [])
      : null;
    // Chain state (start + route stops + derived Return stop when applicable).
    // Used to keep pip progress/check-in state consistent for simple out-and-back
    // round trips where "Return" is a real next/close-loop step.
    var _trailChain = null;
    try { _trailChain = trailChainState(draft); } catch (_) { _trailChain = null; }
    // IS THE TRAILHEAD LOGGED? (user request 2026-11: "I wonder if the user
    // should check in the start location"). The first pip used to be ✓
    // unconditionally — a departure nobody had logged — while the check-in card
    // beside it said "0 of 1 waypoints logged". It is the CURRENT goal until a
    // check-in names it, so the start is a real first check-in; a waypoint-less
    // trip has nothing to log, so it keeps the planned ✓ it always drew.
    var _startLogged = wps.length === 0;
    if (wps.length) {
      var _startId = '';
      try {
        if (typeof window !== 'undefined' && window.WaypointCheckins
            && typeof window.WaypointCheckins.waypointId === 'function') {
          _startId = window.WaypointCheckins.waypointId(wps[0], 0);
        }
      } catch (_) { _startId = ''; }
      if (_startId) {
        var _startCis = readTrailCheckins(draft);
        for (var _sc = 0; _sc < _startCis.length; _sc++) {
          if (_startCis[_sc] && String(_startCis[_sc].wpId) === String(_startId)) { _startLogged = true; break; }
        }
      } else {
        _startLogged = true;
      }
    }
    var _isSimpleReturnTrip = !!(_trailChain && _trailChain.hasReturn && pips.length === 2);
    var _returnLogged = !!(_isSimpleReturnTrip && _trailChain && _trailChain.returnLogged);
    for (var p = 0; p < pips.length; p++) {
      var pip = pips[p];
      // States: logged trailhead (✓), next goal (● glow), rest upcoming (○).
      if (_isSimpleReturnTrip) {
        // Trailhead + derived Return: start check-in means departed (pip 0 done),
        // return becomes the current goal until explicitly checked in.
        if (p === 0) pip.state = _startLogged ? 'done' : 'current';
        else if (p === 1) pip.state = _returnLogged ? 'done' : (_startLogged ? 'current' : '');
        else pip.state = '';
      } else {
        if (p === 0) pip.state = _startLogged ? 'done' : 'current';
        else if (p === 1 && _startLogged) pip.state = 'current';
        else pip.state = '';
      }
      if (pip.state === 'done') _doneCount++;
      if (pip.state === 'current') _currentIdx = p;
    }
    // Fill to the waypoint being walked TO (user request 2026-11: progress read as
    // dead at 0% for the whole first leg). Nothing current → fall back to the
    // legs walked, which is what a finished chain shows.
    //
    // PROGRESS IS MEASURED IN LEGS, and the trailhead is a stop, not a leg
    // (user report 2026-11: "I just started the route. but it says that it is
    // 100% completed (it is a route with just 1 start location)"). Counting
    // logged STOPS over STOPS made the only stop there is — the start you just
    // logged — read as one completed stop out of one, i.e. a finished route
    // before a single step was walked. A one-stop trip has zero legs, so it has
    // zero progress to report until a second stop exists to walk to.
    var _legs = Math.max(0, pips.length - 1);
    var _fillPct = 0;
    if (_currentIdx > 0) {
      // Progress is measured to the previous waypoint/checkpoint reached; while
      // heading toward the current target we haven't completed that leg yet.
      _fillPct = Math.round(((_currentIdx - 1) / Math.max(1, _legs)) * 100);
    } else if (_currentIdx === 0) {
      _fillPct = 0;
    } else if (_legs > 0) {
      // Every stop logged: the legs actually walked (the start is not one).
      _fillPct = Math.round(((_doneCount - 1) / _legs) * 100);
    }
    _fillPct = Math.max(0, Math.min(100, _fillPct));
    // ── The window is the fallback the bar was missing (user request) ─────
    // Legs need check-ins; with none the bar read 0% and looked dead. The trip
    // window needs no GPS at all, so it drives the fill until the first
    // check-in lands — and from then on it is what makes "ahead / behind" a
    // statement about the schedule rather than about the stop count.
    var _win = null;
    try { _win = readTrailWindow(draft); } catch (_) { _win = null; }
    var _clockPct = (_win && typeof _win.pct === 'number') ? _win.pct : null;
    // Legs walked come from the CHAIN (which knows every logged stop), not from
    // the pip dots (which only know the start): the old fill stayed at 0% until
    // the entire route was logged, then jumped to 100 — the reported dead bar.
    var _doneStops = 0;
    var _totalStops = pips.length;
    try {
      if (_trailChain && typeof _trailChain.done === 'number') _doneStops = _trailChain.done;
      if (_trailChain && typeof _trailChain.total === 'number' && _trailChain.total > 0) _totalStops = _trailChain.total;
    } catch (_) {}
    var _legsDone = Math.max(0, _doneStops > 0 ? _doneStops - 1 : 0);
    var _legsTotal = Math.max(0, _totalStops - 1);
    if (_legsTotal > 0) _fillPct = Math.max(0, Math.min(100, Math.round(_legsDone / _legsTotal * 100)));
    // Nothing walked yet → the CLOCK fills the bar (it needs no GPS). Once a
    // leg is done the legs are the honest measure and the clock tints it.
    var _barPct = (_legsDone > 0 || _clockPct == null) ? _fillPct : _clockPct;
    var _pace = 'on';
    if (_clockPct != null && _doneStops > 0) {
      if (_fillPct - _clockPct >= 8) _pace = 'ahead';
      else if (_clockPct - _fillPct >= 8) _pace = 'behind';
    }
    var _paceWord = _pace === 'ahead'
      ? _t(locale, 'widget.activeTrip.status.windowAhead', 'ahead of schedule')
      : (_pace === 'behind'
        ? _t(locale, 'widget.activeTrip.status.windowBehind', 'behind schedule')
        : _t(locale, 'widget.activeTrip.status.windowOn', 'on schedule'));
    var _ticksHtml = '';
    if (_win && Array.isArray(_win.ticks)) {
      for (var _tki = 0; _tki < _win.ticks.length; _tki++) {
        var _tk = _win.ticks[_tki];
        if (!_tk) continue;
        var _tkTitle = (_tk.kind === 'next')
          ? _t(locale, 'widget.activeTrip.status.barTickNext', 'Next stop ~ {time}', { time: _tk.label })
          : _t(locale, 'widget.activeTrip.status.barTickDone', 'Checked in {time}', { time: _tk.label });
        _ticksHtml += '<span class="atf-status-bar-tick' + (_tk.kind === 'next' ? ' atf-status-bar-tick--next' : '')
          + '" style="left:' + _tk.pct + '%;" data-tp-tick="' + _tk.kind + '" title="' + _esc(_tkTitle) + '"></span>';
      }
    }
    var _progressLabel = '';
    if (_currentIdx >= 0 && pips[_currentIdx]) {
      _progressLabel = _t(locale, 'dashboard.widget.tripDialer.waypointProgressTo', 'Heading to {label} · {pct}%').replace('{label}', pips[_currentIdx].label).replace('{pct}', String(_barPct));
    } else if (_legs > 0 && _doneCount >= pips.length) {
      _progressLabel = _t(locale, 'dashboard.widget.tripDialer.waypointProgressDone', 'Route complete · {pct}%').replace('{pct}', String(_barPct));
    } else {
      _progressLabel = _t(locale, 'dashboard.widget.tripDialer.waypointProgress', 'Waypoint progress · {pct}%').replace('{pct}', String(_barPct));
    }
    if (_doneCount === 0 && _clockPct != null) {
      // Nothing logged yet: the sentence states what the bar is measuring.
      _progressLabel = _t(locale, 'dashboard.widget.tripDialer.windowProgress',
        '{pct}% of the trip window · {pace}', { pct: _barPct, pace: _paceWord });
    } else if (_clockPct != null) {
      // The tint always has a word beside it (§5.2 — never colour alone).
      _progressLabel += ' · ' + _paceWord;
    }
    // ── The timeline's NEXT rows ride the bar (user request 2026-11-21) ────
    // The bar counted the route; the timeline knows what happens next in every
    // category. The Active Trip view exposes both the marks and the focus
    // seam, so a mark here is the SAME row the timeline renders — same time,
    // same category tint, same words — and tapping it lands on that row
    // instead of a second surface guessing at it. One mark per category (the
    // timeline's own "Next per category" set), so the bar states the next
    // thing rather than every future thing.
    var _tlMarks = [];
    var _spanMs = (_win && isFinite(_win.endMs) && isFinite(_win.startMs))
      ? (_win.endMs - _win.startMs) : 0;
    if (_spanMs > 0 && typeof window !== 'undefined'
        && typeof window.atTimelineUpcomingMarks === 'function') {
      try { _tlMarks = window.atTimelineUpcomingMarks(Date.now()) || []; } catch (_) { _tlMarks = []; }
    }
    var _marksHtml = '';
    var _markSeen = {};
    var _markOpenHint = _t(locale, 'dashboard.widget.tripDialer.timelineMarkOpen', 'Open this row in the timeline');
    for (var _mi = 0; _mi < _tlMarks.length && _mi < 8; _mi++) {
      var _mk = _tlMarks[_mi] || {};
      var _mkAt = Number(_mk.at);
      if (!isFinite(_mkAt) || _mkAt < _win.startMs || _mkAt > _win.endMs) continue;
      var _mkCat = String(_mk.cat || 'plan');
      if (_markSeen[_mkCat]) continue;
      _markSeen[_mkCat] = true;
      var _mkPct = (Math.round(Math.max(0.5, Math.min(99.5, ((_mkAt - _win.startMs) / _spanMs) * 100)) * 10) / 10);
      var _mkTime = '';
      try { _mkTime = new Date(_mkAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (_) { _mkTime = ''; }
      // The tooltip and the accessible name state the row's own words: a tick
      // with only a time would make the reader open the timeline to find out
      // what it marks.
      var _mkLabel = (_mkTime ? _mkTime + ' · ' : '') + String(_mk.label || '');
      var _mkAria = _mkLabel + ' — ' + _markOpenHint;
      _marksHtml += '<button type="button" class="tp-progress-mark tp-progress-mark--' + _esc(_mkCat) + '"'
        + ' style="left:' + _mkPct + '%;" data-tp-tl-at="' + _mkAt + '"'
        + ' data-tp-tl-kind="' + _esc(String(_mk.kind || '')) + '"'
        + ' title="' + _esc(_mkAria) + '" aria-label="' + _esc(_mkAria) + '"></button>';
    }
    var trackHtml = '<div class="tp-waypoint-progress">'
      + '<div class="tp-progress-track">'
      + '<div class="atf-status-bar atf-status-bar--' + _pace + '" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + _barPct + '" aria-valuetext="' + _esc(_progressLabel) + '" aria-label="' + _esc(_t(locale, 'dashboard.widget.tripDialer.waypointProgressAria', 'Waypoint progress')) + '">'
      + '<span class="atf-status-bar-fill" style="width:' + _barPct + '%;"></span>'
      + '<span class="atf-status-bar-ticks" aria-hidden="true">' + _ticksHtml + '</span>'
      + '</div>'
      + (_marksHtml
        ? '<div class="tp-progress-marks" role="group" aria-label="' + _esc(_t(locale, 'dashboard.widget.tripDialer.timelineMarksAria', 'Next in the timeline')) + '">' + _marksHtml + '</div>'
        : '')
      + '</div>'
      + '<span class="atf-status-bar-lbl">' + _esc(_progressLabel) + '</span>'
      + '</div>';
    // Live on-trail metrics — real data when available, '—' otherwise (never
    // a fabricated pace/sun/water reading).
    var sunState = readSunState(wData, locale);
    var sunTxt = sunState.txt;
    // THE TRIP'S DAY IS OVER, SO IS THIS READING (user report 2026-11-30: the
    // same "NOW is later than the trip window" indication as the on-trail
    // card's return row). A countdown to the next sunrise is about today, not
    // about a trip whose planned window has passed. The seam is the ONE overdue
    // rule (planned end + grace); with no seam the cell makes no claim.
    var sunWindowOver = false;
    try {
      if (typeof window !== 'undefined') {
        if (typeof window.atTripWindowEndInfo === 'function') {
          var _sunWin = window.atTripWindowEndInfo();
          // PAST THE PLANNED END, not the grace: the reading stopped describing
          // the trip the moment its window closed.
          sunWindowOver = !!(_sunWin && (_sunWin.overdue
            || (typeof _sunWin.minsLeft === 'number' && _sunWin.minsLeft < 0)));
        } else if (typeof window.atDeriveTripOverdue === 'function') {
          sunWindowOver = !!window.atDeriveTripOverdue();
        }
      }
    } catch (_) { sunWindowOver = false; }
    var sunTitle = sunState.title;
    if (sunWindowOver) {
      sunTitle += ' · ' + _t(locale, 'dashboard.widget.tripDialer.sunWindowOver',
        'Trip window has passed — this reading is no longer the trip\u2019s day.');
    }
    var scen = readHydrationResult(draft);
    var waterTxt = (!scen || typeof scen.totalWater !== 'number' || !(scen.totalWater > 0)) ? '—' : (Math.round(scen.totalWater * 10) / 10) + 'L';
    // THE LIVE ROW STATES THE HYDRATION PLAN (user request 2026-11-21): water as
    // LOGGED of PACKED — plus the resupply stops the legs need — and meals as
    // logged of the plan's own picks (what the user actually carries).
    var hnpLive = readHnpLive(draft, readCarriedWaterAdjust(draft));
    var _wL = function (v) { return String(Math.round((Number(v) || 0) * 10) / 10); };
    // WHAT IS LEFT, NOT WHAT WAS EATEN (user request 2026-12-14: "instead of
    // saying what we consumed, say we have"). A ratio that only climbs towards
    // the plan answers "how much have I drunk", which is the log's question; the
    // reader in the trail is asking "what have I got". The litres still in the
    // bag are the packed plan minus the intake log.
    var waterLeftL = Math.max(0, (Number(hnpLive.waterPackedL) || 0) - (Number(hnpLive.waterLoggedL) || 0));
    waterTxt = hnpLive.waterPackedL > 0
      ? _t(locale, 'dashboard.widget.tripDialer.waterLeftTxt', '{n}L left').replace('{n}', _wL(waterLeftL))
      : '—';
    var waterResupplyTxt = hnpLive.waterResupply > 0
      ? _t(locale, 'dashboard.widget.tripDialer.waterResupplyAria', '{n} resupply stops on the way')
        .replace('{n}', String(hnpLive.waterResupply))
      : '';
    var waterAria = hnpLive.waterPackedL > 0
      ? _t(locale, 'dashboard.widget.tripDialer.waterLeftAria', 'Water · {left} of {packed} L left')
        .replace('{left}', _wL(waterLeftL)).replace('{packed}', _wL(hnpLive.waterPackedL))
      : _t(locale, 'dashboard.widget.tripDialer.waterLogOnlyAria', 'Water · {logged} L logged')
        .replace('{logged}', _wL(hnpLive.waterLoggedL));
    if (waterResupplyTxt) waterAria += ' · ' + waterResupplyTxt;
    // THE PLAN BESIDE WHAT IS LEFT (user request 2026-12-14: "mention this but
    // also the water planned or resupply later"). "3.1L left" is the bag; the
    // day also needs water the bag cannot hold, which the fuel tile states as
    // "Resupply · 1.9 L water". Both read the engine's ONE split, so the cell
    // and the tile cannot quote two different gaps.
    var waterPlanNote = '';
    try {
      var _hscDial = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
      var _dialPlan = (_hscDial && typeof _hscDial.tripPlanResult === 'function')
        ? (_hscDial.tripPlanResult() || {}) : null;
      if (_dialPlan && _hscDial && typeof _hscDial.waterCarrySplit === 'function') {
        var _dialSplit = _hscDial.waterCarrySplit(_dialPlan) || {};
        var _dialNeedL = Number(_dialSplit.needL) || 0;
        var _dialPackL = Number(_dialSplit.packL) || 0;
        if (_dialNeedL > 0) {
          var _dialGatherL = Math.max(0, Math.round((_dialNeedL - _dialPackL) * 10) / 10);
          waterPlanNote = _dialGatherL > 0
            ? _t(locale, 'dashboard.widget.tripDialer.waterGatherNote', '{n} L to gather')
              .replace('{n}', _wL(_dialGatherL))
            : _t(locale, 'dashboard.widget.tripDialer.waterPlannedNote', 'of {n} L planned')
              .replace('{n}', _wL(_dialNeedL));
        }
      }
    } catch (_) { waterPlanNote = ''; }
    if (!waterPlanNote && waterResupplyTxt) waterPlanNote = waterResupplyTxt;
    if (waterPlanNote) waterAria += ' · ' + waterPlanNote;
    // …and the meals the same way: how many the day still has.
    var mealsLeft = Math.max(0, (Number(hnpLive.mealsTotal) || 0) - (Number(hnpLive.mealsLogged) || 0));
    var mealsTxt = hnpLive.mealsTotal > 0
      ? _t(locale, 'dashboard.widget.tripDialer.mealsLeftTxt', '{n} left').replace('{n}', String(mealsLeft))
      : '—';
    // NO GRAMS BESIDE IT: that span was the food already EATEN, which is the
    // half of the story this cell no longer tells. The remaining mass is not in
    // the engine's live read, and a second number about the other half would
    // read as the one the cell states.
    var mealsAria = _t(locale, 'dashboard.widget.tripDialer.mealsLeftAria', 'Meals · {n} of {t} left')
      .replace('{n}', String(mealsLeft)).replace('{t}', String(hnpLive.mealsTotal));
    // The engine's figure is a SUGGESTION: a stepped Water Carry wins over it,
    // because that is what the reader is actually carrying.
    var waterTitle = _t(locale, 'dashboard.widget.tripDialer.liveWaterTitle', 'Water to carry for the day');
    var waterAdjusted = readCarriedWaterAdjust(draft);
    if (waterAdjusted != null) {
      // The figure above is already logged-of-packed (the packed half IS this
      // step); only the sentence changes, so it says whose number the pack is.
      waterTitle = _t(locale, 'dashboard.widget.tripDialer.liveWaterTitleAdjusted', 'Water you chose to carry');
    }
    var resupplyNote = (!scen || !scen.resupply || scen.resupply.totalResupplyPoints === 0) ? '' : '<span class="tp-resupply-cell-title">' + _esc(_t(locale, 'dashboard.widget.tripDialer.liveResupplyTitle', 'Resupply needed:')) + '</span> ' + _esc(_t(locale, 'dashboard.widget.tripDialer.liveResupplyWarm', 'tag resupply stops on the trip route card'));
    var resupplyLegMd = (!scen || !scen.resupply || !scen.resupply.legsNeedingResupply || !Array.isArray(scen.resupply.legsNeedingResupply) || scen.resupply.legsNeedingResupply.length === 0) ? null : scen.resupply.legsNeedingResupply;
    var resupplyMdRows = (resupplyLegMd && resupplyLegMd.length > 0) ? resupplyLegMd.map(function (leg) {
      var w = (typeof leg.waterShortfallL === 'number' && isFinite(leg.waterShortfallL)) ? (Math.round(leg.waterShortfallL * 10) / 10).toFixed(1) : '0.0';
      var f = (typeof leg.foodShortfallKg === 'number' && isFinite(leg.foodShortfallKg)) ? (Math.round(leg.foodShortfallKg * 100) / 100).toFixed(2) : '0.00';
      return '<div class="tp-resupply-leg">' + _esc(_t(locale, 'dashboard.widget.tripDialer.resupplyLegLabel', 'Leg {n}: {w}L water · {f}kg food').replace('{n}', String(leg.leg)).replace('{w}', w).replace('{f}', f)) + '</div>';
    }).join('') : '';
    var elapsedTxt = fmtClock(readElapsedSecs()) || '—';
    // ── The running break IS a control ────────────────────
    // (audit 2026-11: dismissing the check-in card took the only End-break
    // press with it, leaving a dial that said ON BREAK and offered no way out.)
    // Rendered off `readTrailBreak` — the same store reader the dial label uses —
    // so the bar and the label can never disagree, and it lives outside the
    // suggestion carousel so a dismissal cannot hide it.
    var _breakLive = readTrailBreak(draft);
    var breakBarHtml = _breakLive
      ? '<div class="tp-break-live" role="status">'
        + '<span class="tp-break-live-ico" aria-hidden="true">☕</span>'
        + '<span class="tp-break-live-txt">' + _esc(_t(locale, 'dashboard.widget.tripDialer.miniBreak', 'On break · {n} min', { n: Math.max(0, _breakLive.mins) })) + '</span>'
        + '<button type="button" class="tp-btn-ghost tp-break-live-btn" id="tp-act-break-end">' + _esc(_t(locale, 'dashboard.widget.tripDialer.actEndBreak', '☕ End break')) + '</button>'
        + '</div>'
      : '';
    // Resupply renders UNDER the strip, not inside it (user request 2026-11:
    // too much height, duplicated icons). The warning glyph comes from the row's
    // ::before, so the markup adds none, and the legs wrap inside the row
    // instead of stretching the water/elapsed/sunset cells to two lines.
    var resupplyRowHtml = resupplyNote
      ? '<div class="tp-resupply-row" role="note" title="' + _esc(_t(locale, 'dashboard.widget.tripDialer.liveResupplyAria', 'Resupply plan')) + '">'
        + resupplyNote + (resupplyMdRows || '')
        + '</div>'
      : '';
    var timingHtml = '';
    try {
      var _sMs = 0, _eMs = 0;
      if (draft && draft.startDate) { var _sd2 = new Date(draft.startDate); if (!isNaN(_sd2.getTime())) _sMs = _sd2.getTime(); }
      if (draft && (draft.endDate || draft.end)) { var _ed2 = new Date(draft.endDate || draft.end); if (!isNaN(_ed2.getTime())) _eMs = _ed2.getTime(); }
      var _sLabel = '', _eLabel = '';
      var _fmtT = function(ms){ try { return new Date(ms).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}); } catch(_){ return ''; } };
      var _fmtSched = function(v){ var _sv=(v==null)?'':String(v).trim(); if(!_sv) return ''; var _d=new Date(_sv); if(!isNaN(_d.getTime())){ try { return _d.toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}); } catch(_){} } var _m=/^(\d{1,2}):(\d{2})/.exec(_sv); return _m?((_m[1].length===1?'0':'')+_m[1]+':'+_m[2]):''; };
      try {
        var _sched = (draft && draft.itinerarySchedule && typeof draft.itinerarySchedule === 'object' && !Array.isArray(draft.itinerarySchedule)) ? draft.itinerarySchedule : null;
        var _stops = (_sched && Array.isArray(_sched.stops)) ? _sched.stops : [];
        for (var _si = 0; _si < _stops.length; _si++) {
          var _ss = _stops[_si]; if (!_ss) continue;
          if (!_sLabel && _ss.plannedDepartureAt && (_ss.kind === 'start' || _ss.index === 0 || String(_ss.waypointId||'') === 'wp-0')) _sLabel = _fmtSched(_ss.plannedDepartureAt);
          if (!_eLabel && (_ss.kind === 'return' || _ss.kind === 'destination') && (_ss.plannedArrivalAt || _ss.plannedDepartureAt)) _eLabel = _fmtSched(_ss.plannedArrivalAt || _ss.plannedDepartureAt);
        }
        if (!_sLabel) { for (var _sj = 0; _sj < _stops.length; _sj++) { var _ss2 = _stops[_sj]; if (_ss2 && _ss2.plannedDepartureAt) { _sLabel = _fmtSched(_ss2.plannedDepartureAt); break; } } }
        if (!_eLabel) { for (var _sk = _stops.length - 1; _sk >= 0; _sk--) { var _ss3 = _stops[_sk]; if (_ss3 && (_ss3.plannedArrivalAt || _ss3.plannedDepartureAt)) { _eLabel = _fmtSched(_ss3.plannedArrivalAt || _ss3.plannedDepartureAt); break; } } }
      } catch (_) {}
      // ONE planned return (user report 2026-11-17): the trip's end is the
      // designer's `tdTripEndDate` — the SAME owner the Active Trip window and
      // timeline state. The itinerary schedule is a DERIVED cache and can be
      // stale: the reported trip's overnight plan read "Return: 17 Nov, 14:48"
      // (the schedule's destination arrival) beside a window ending 18 Nov
      // 08:23. The canonical end wins whenever the plan is sized; the schedule
      // stays the fallback for a draft that cannot size one.
      try {
        if (typeof window !== 'undefined' && typeof window.tdTripEndDate === 'function') {
          var _canonEnd = window.tdTripEndDate(draft);
          // Duck-typed, not `instanceof Date`: a seam crossing a realm
          // boundary hands back a Date from another realm.
          if (_canonEnd && typeof _canonEnd.getTime === 'function' && !isNaN(_canonEnd.getTime())) {
            _eLabel = _fmtT(_canonEnd.getTime());
          }
        }
      } catch (_) { /* canonical unavailable — keep the schedule's answer */ }
      if (!_sLabel && _sMs) _sLabel = _fmtT(_sMs);
      if (!_eLabel && _eMs) _eLabel = _fmtT(_eMs);
      if (_sLabel || _eLabel) {
        var parts = [];
        if (_sLabel) parts.push(_t(locale,'widget.activeTrip.route.plannedStartShort','Start') + ': ' + _sLabel);
        if (_eLabel) parts.push(_t(locale,'widget.activeTrip.route.plannedReturnShort','Return') + ': ' + _eLabel);
        if (parts.length) timingHtml = '<div class="tp-trail-timing" style="font-size:9.5px;color:var(--text-tertiary,#64748b);margin:4px 2px 0;display:flex;gap:10px;flex-wrap:wrap;">' + parts.map(function(x){return '<span>'+_esc(x)+'</span>';}).join('') + '</div>';
      }
    } catch (_) {}
    trackerHtml = '<div class="tp-tracker-box">'
      + trackHtml
      + timingHtml
      + '<div class="tp-metrics tp-live-metrics">'
      // MEALS ride to the LEFT of water (user request 2026-11-21): the badge
      // states logged-of-planned for the day, from the store the panel writes.
      // Gated with water on the same plugin — a counter for a feature that is
      // switched off would be a fact about nothing.
      + (isPluginEnabled('hydrationNutrition') ? '<button type="button" class="tp-metric-item" id="tp-metric-meals" title="' + _esc(_t(locale, 'dashboard.widget.tripDialer.mealsBadgeTitle', 'Meals logged today')) + '" aria-label="' + _esc(mealsAria) + '"><span aria-hidden="true">🍽️</span> <strong class="tp-metric-badge" data-bind="tp-meals">' + mealsTxt + '</strong>'
        + '</button>' : '')
      // The water figure is the HYDRATION plugin's number, so the cell goes
      // with the plugin: a user who switched Hydration & Nutrition off must not
      // be shown a bare "0.7L" for a feature they do not have (same rule the
      // radar cells follow — skipped, never shown dangling).
      // THE WATER CELL IS A DOOR (user request 2026-11-21: tapping it should do
      // "the same" as the Trip Dialer card's Water cell). It delegates to the
      // card's own resolver through the bridge the shell already loads, so the
      // two surfaces cannot drift onto different logging surfaces.
      // NO RESUPPLY CHIP ON THE WATER CELL (user request 2026-12-14: "remove")
      // — the resupply row under the strip already states the plan in words, and
      // a bare "⇢1" beside the litres read as another measurement of the water.
      + (isPluginEnabled('hydrationNutrition') ? '<button type="button" id="tp-metric-water" class="tp-metric-item" title="' + _esc(waterTitle) + '" aria-label="' + _esc(waterAria) + '"><span aria-hidden="true">💧</span> <strong data-bind="tp-water">' + waterTxt + '</strong>'
        + (waterPlanNote ? '<span class="tp-metric-note" data-bind="tp-water-note">' + _esc(waterPlanNote) + '</span>' : '')
        + '</button>' : '')
      + '<div class="tp-metric-item" title="' + _esc(_t(locale, 'dashboard.widget.tripDialer.liveElapsedTitle', 'Elapsed since deployment')) + '"><span aria-hidden="true">' + ((window.UL_ICONS || {}).svgClock || '⏱️') + '</span> <strong data-bind="tp-elapsed">' + elapsedTxt + '</strong></div>'
      // Sunrise/sunset are the WEATHER plugin's numbers, so the cell goes with
      // the plugin: a user who switched the forecast off must not be handed an
      // astronomy reading for a surface they do not have (user report 2026-11).
      // THE WEATHER CELL IS A DOOR TOO (user request 2026-11-21: "for the
      // weather do the same") — same affordance as water in the same row, and it
      // opens the Forecast surface through this widget's own conditions row.
      + (isPluginEnabled('weather') ? '<button type="button" id="tp-metric-sun" class="tp-metric-item' + (sunWindowOver ? ' is-stale' : '') + '" title="' + _esc(sunTitle) + '" aria-label="' + _esc(sunTitle) + ' · ' + _esc(_t(locale, 'dashboard.widget.tripDialer.sunDoorAria', 'open the weather forecast')) + '"><span aria-hidden="true">' + _tpSunStateIconSvg(sunState) + '</span> <strong data-bind="tp-sun">' + _esc(sunTxt) + '</strong></button>' : '')
      + '</div>'
      + resupplyRowHtml
      + breakBarHtml
      + '</div>';
  } else { // wrap
    var stats = readTripStats(draft);
    trackerHtml = '<div class="tp-tracker-box">'
      + '<div class="tp-stats">'
      + '<span>🚶 <strong data-bind="tp-dist">' + stats.dist + '</strong></span>'
      + '<span>⏱️ <strong data-bind="tp-time">' + stats.time + '</strong></span>'
      + '<span>' + ((window.UL_ICONS || {}).svgMountain || '') + ' <strong data-bind="tp-gain">' + stats.gain + '</strong></span>'
      + '</div>'
      + '<div class="tp-metrics">'
      + '<div class="tp-metric-item"><span aria-hidden="true">' + ((window.UL_ICONS || {}).svgTrophy || '🏆') + '</span> <strong data-bind="tp-wpts">—</strong></div>'
      + '<div class="tp-metric-item"><span aria-hidden="true">' + ((window.UL_ICONS || {}).svgScale || '⚖️') + '</span> <strong data-bind="tp-unused">—</strong></div>'
      + '<div class="tp-metric-item"><span aria-hidden="true">' + ((window.UL_ICONS || {}).svgBook || '📓') + '</span> <strong data-bind="tp-logs">—</strong></div>'
      + '</div></div>';
  }

  // ── Footer removed (user request): the phase tool row + deep links
  // (Weather / Gear / Pitch / Check-in / Export GPX / Trail Navigator) were
  // redundant with the header dial, the tracker telemetry cells (the 🌤️
  // Conditions cell opens the same Forecast panel) and the What's-next
  // actions — the widget is now a single surface: header + feed + tracker.

  // ── 5-Pillar Readiness Dial (header, trip_dialer_v2_mockup) ──
  // Active-Trip surface only (user request: the dashboard surface has no
  // readiness — its feed is app-level onboarding, so the dial is hidden
  // there) and in EVERY phase with a phase-appropriate label, matching the
  // mockup's scenarios: IDLE / N% READY / ON TRACK / N% WRAP. A single
  // button — tapping it opens the Full 5-pillar breakdown (the drill-down
  // hub), same seam as the card tap. The arc-pips are decorative state
  // spans (aria-hidden; the button carries the accessible name), one per
  // ACTIVE pillar — disabled plugins are filtered out entirely (user
  // request: the dial is plugin-aware and must not show a pillar for an
  // off plugin). Each pip = the pillar's emoji over a state-colored bar:
  // done green / warn amber / crit red.
  // Canonical trip score (the Active Trip hero's MISSION score) — the dial's
  // numeric label adopts it so the dialer and the hero ring can never show
  // two competing numbers (user request: one source of truth, the Trip
  // Dialer wins). Severity + verdict come from the SAME shared band helpers
  // the hero uses (window.atTripScoreBand / atTripScoreVerdict).
  var _dialScore = null;
  try {
    if (typeof window !== 'undefined' && typeof window.atComputeTripScore === 'function' && draft) {
      // The dial's number is the Score widget's number, from the same input:
      // every surface normalises through the shared score-draft resolver, which
      // is what carries the trip's POSITION (see the score_hazard rule above).
      var _dialDraft = (typeof window.tdEnvScoreDraft === 'function')
        ? (window.tdEnvScoreDraft(draft) || draft) : draft;
      var _dialSi = window.atComputeTripScore(_dialDraft);
      if (_dialSi && typeof _dialSi.score === 'number' && isFinite(_dialSi.score)) {
        _dialScore = Math.max(0, Math.min(100, Math.round(_dialSi.score)));
      }
    }
  } catch (_) { /* score unavailable — dial keeps the readiness label */ }
  // The score's BAND no longer tints a header number, because there is none any
  // more (see the prep branch) — but it still names this door for a screen
  // reader, which describes the control rather than headlining a number.
  var _dialScoreAria = (_dialScore != null)
    ? (window.atTripScoreVerdict ? window.atTripScoreVerdict(_dialScore) : (_dialScore + '/100'))
    : '';

  var dialHtml = '';
  if (surface !== 'dashboard') {
    var activePillars = readiness.pillars.filter(function (pl) { return !pl.na; });
    var dialPips = activePillars.map(function (pl) {
      var cls = pl.done ? 'done' : 'warn';
      return '<span class="arc-pip ' + cls + '" data-tp-pillar="' + pl.key + '" title="' + _esc(pl.title + ' — ' + pl.desc) + '">'
        + '<span class="arc-pip-emoji" aria-hidden="true">' + _tpGlyphSvg(pl.icon) + '</span>'
        + '<span class="arc-pip-bar" aria-hidden="true"></span>'
        + '</span>';
    }).join('');
    var dialLabel = '', dialPctCls = '', dialAria = '';
    if (phase === 'idle') {
      dialLabel = _t(locale, 'dashboard.widget.tripDialer.dialIdle', 'IDLE');
      dialAria = dialLabel;
    } else if (phase === 'prep') {
      // NO SCORE IN THIS HEADER (user request 2026-11: "do not show the trip
      // score here"). The number was the canonical mission score — 84/100 — a
      // metric owned by the Trip Score card, and printing it in the dial made
      // the dialer a second score surface. The pips already state the four
      // pillars, and the band still names the door for a screen reader
      // (`_dialScoreAria`), which is the control's accessible name rather than a
      // headline number. No label at all in prep: the pill is the pips.
      dialLabel = '';
      dialPctCls = '';
      dialAria = (_dialScore != null)
        ? _dialScoreAria
        : _t(locale, 'dashboard.widget.tripDialer.dialAria', 'Readiness {pct}% across {n} pillars', { pct: readiness.pct, n: activePillars.length });
    } else if (phase === 'active') {
      // ON TRAIL, not ON TRACK (user request 2026-11: "here we say On track
      // instead of in trail"): the phase IS the on-trail one, so the dial names
      // the state the reader is in. "On track" is a pace judgement, which is the
      // pace rules' job and reads differently from this header label.
      dialLabel = _t(locale, 'dashboard.widget.tripDialer.dialActive', 'ON TRAIL');
      // A RUNNING BREAK IS THE STATE, not a footnote (user ask 2026-11: "show
      // the running break in the dialer itself, so the pause is visible
      // without opening another surface"): the dial names the pause while one
      // is open, and its accessible name carries how long it has run.
      var _breakNowDial = readTrailBreak(draft);
      if (_breakNowDial) dialLabel = _t(locale, 'dashboard.widget.tripDialer.dialBreak', 'ON BREAK');
      dialPctCls = _breakNowDial ? 'is-warn' : 'is-succ';
      dialAria = _breakNowDial
        ? _t(locale, 'dashboard.widget.tripDialer.dialBreakAria', 'On break for {n} min', { n: Math.max(0, _breakNowDial.mins) })
        : dialLabel;
    } else { // wrap
      // The phase WORD stays (it is state, not a score); the number does not.
      dialLabel = _t(locale, 'dashboard.widget.tripDialer.dialWrap', 'WRAP');
      dialPctCls = 'is-succ';
      dialAria = (_dialScore != null) ? _dialScoreAria : dialLabel;
    }
    dialHtml = '<button type="button" class="td-readiness-dial" id="tp-readiness-dial" aria-label="' + _esc(dialAria) + '" title="' + _esc(_t(locale, 'dashboard.widget.tripDialer.dialTitle', 'Click to view readiness breakdown')) + '">'
      + '<span class="arc-pips" aria-hidden="true">' + dialPips + '</span>'
      // The label is a PHASE WORD now (IDLE / ON TRAIL / ON BREAK / WRAP). In
      // prep there is neither a word nor a number, so the pill is the pips.
      + (dialLabel
        ? '<span class="dial-pct-label ' + dialPctCls + '" data-bind="tp-dial-pct">' + dialLabel + '</span>'
        : '')
      + '</button>';
  }

  // ── Help / "I have a problem" (user request 2026-11) ───────────────
  // The door belongs to the Travel Helper plugin (user request 2026-11: "don't
  // show #tp-help-btn if the travel helper is disabled"). It is also hidden on
  // the dashboard surface (TODO 2026-11): the dashboard is planning/status, not
  // an active problem context.
  var helpAria = _t(locale, 'dashboard.widget.tripDialer.helpAria', 'I have a problem — get step-by-step help');
   var helpHtml = (surface !== 'dashboard' && isPluginEnabled('travelHelper'))
    ? '<button type="button" class="tp-help-btn" id="tp-help-btn"'
      + ' aria-label="' + _esc(helpAria) + '" title="' + _esc(helpAria) + '">?</button>'
    : '';

  // ── Mini-preview (collapsed state, user request) ────────────────
  // WidgetActionMenu's collapse calls WidgetRegistry.setWidgetState('mini'),
  // which hides every wrapper child except .w-h and .widget-mini-preview —
  // with no preview the collapsed card showed a BLANK body under the
  // header. One phase-aware summary line fills that slot (surface-aware:
  // the dashboard shows its action/all-set count, the Active Trip the
  // lifecycle state).
  var miniPreviewHtml = '';
  if (surface === 'dashboard') {
    miniPreviewHtml = '<span class="tp-mp-ico" aria-hidden="true">' + _tpGlyphSvg('\u2728') + '</span>'
      + (sugs.length > 0
        ? _t(locale, 'dashboard.widget.tripDialerDash.miniActions', '{n} action(s) available', { n: sugs.length })
        : _t(locale, 'dashboard.widget.tripDialerDash.miniAllSet', 'All set on the dashboard'));
  } else if (phase === 'idle') {
    miniPreviewHtml = '<span class="tp-mp-ico" aria-hidden="true">' + _tpGlyphSvg('\u2728') + '</span>'
      + _t(locale, 'dashboard.widget.tripDialer.miniIdle', 'No draft — open Trip Designer');
  } else if (phase === 'prep') {
    miniPreviewHtml = '<span class="tp-mp-ico" aria-hidden="true">' + _tpGlyphSvg('\u{1F97E}') + '</span>'
      + '<span class="tp-mp-pct">' + ((_dialScore != null) ? (_dialScore + '/100') : (readiness.pct + '% ' + _t(locale, 'dashboard.widget.tripDialer.dialReady', 'READY'))) + '</span>'
      + (departs && departs !== '—' ? ' · ' + departs : '');
  } else if (phase === 'active') {
    // The collapsed line follows the same reader, so a paused trip says so in
    // the one line the dashboard actually shows.
    var _breakNowMini = readTrailBreak(draft);
    var _miniActiveTxt = (_totalDays <= 1)
      ? _t(locale, 'dashboard.widget.tripDialer.miniActiveSingle', 'On trail · Live')
      : _t(locale, 'dashboard.widget.tripDialer.miniActiveDay', 'On trail · Day {n} of {m} Live', { n: _dayNum, m: _totalDays });
    miniPreviewHtml = '<span class="tp-mp-ico" aria-hidden="true">' + _tpGlyphSvg(_breakNowMini ? '\u2615' : '\u{1F97E}') + '</span>'
      + (_breakNowMini
        ? _t(locale, 'dashboard.widget.tripDialer.miniBreak', 'On break · {n} min', { n: Math.max(0, _breakNowMini.mins) })
        : _miniActiveTxt);
  } else { // wrap
    miniPreviewHtml = '<span class="tp-mp-ico" aria-hidden="true">' + _tpGlyphSvg('\u{1F3C6}') + '</span>'
      + _t(locale, 'dashboard.widget.tripDialer.miniWrap', 'Trip complete');
  }

  // ── Assemble template ──
  var tmpl = '<style>' + TP_CSS + '</style>'
    + '<div class="widget trip-dialer-widget tp-widget-shell ' + spanClass + (surface === 'dashboard' ? ' tp-widget-shell--dash' : '') + '" role="region" aria-labelledby="tp-title">'
    + '<div class="w-h">'
    + '<span class="w-emoji" aria-hidden="true"><img class="w-emoji-img" src="assets/svg/support robot.svg" alt="" draggable="false"></span>'
    + '<span class="w-title" id="tp-title" data-i18n="' + headTitleKey + '">' + headTitle + '</span>'
    // The header draws NO open-full control (user request): the action lives on
    // the card itself — a click on the card body opens the full Trip Dialer
    // through `_wireCardInspectorClick` → `_openFullPanel` → the app's one
    // `globalOpenWidgetFullPanel` seam, and every radar cell opens a panel by
    // name through the same seam. A second control for one action is how a
    // header ends up offering something the body already does.
    + helpHtml
    + dialHtml
    + '</div>'
    + '<div class="widget-mini-preview tp-mini-preview" id="tp-mini-preview">' + miniPreviewHtml + '</div>'
    + '<div class="tp-body">'
    + '<div style="display:flex;flex-direction:column;gap:6px;">' + sugHtml + whatsNextHtml + '</div>'
    + trackerHtml
    + '</div>'
    // Hidden test-contract binds (kept for parity).
    // These four are concatenated into `slotEl.innerHTML` below, so anything
    // user- or draft-derived must be escaped HERE — `setBind` uses textContent
    // and is safe, but the template render is an HTML boundary. `trailhead`
    // carries the trip's place names and `baseName` the user's home base, both
    // of which arrive from storage/pickers; unescaped, a place named
    // `<img src=x onerror=…>` executed (measured in the sandbox). milestone
    // and phase are app-computed (month names, enum), so they are left as-is.
    + '<div style="display:none;" data-bind="tp-active-name">' + _esc(trailhead) + '</div>'
    + '<div style="display:none;" data-bind="tp-trailhead">' + _esc(trailhead) + '</div>'
    + '<div style="display:none;" data-bind="tp-milestone">' + milestone + '</div>'
    + '<div style="display:none;" data-bind="tp-base">' + _esc(_t(locale, 'dashboard.widget.tripDialer.base', 'Base: {name}', { name: baseName || '—' })) + '</div>'
    + '<div style="display:none;" data-bind="tp-day">' + (phase === 'active'
      ? (_totalDays > 1
        ? _t(locale, 'dashboard.widget.tripDialer.dayOf', 'Day {n} of {m}', { n: _dayNum, m: _totalDays })
        : _t(locale, 'dashboard.widget.tripDialer.day', 'Day {n}', { n: _dayNum }))
      : phase) + '</div>'
    + '</div>';

  slotEl.innerHTML = applyI18n(tmpl, locale);

  // Card tap → full inspector panel. Wired AFTER the template render: the
  // listener lives on the persistent slot element (survives innerHTML
  // replacement in the real DOM) and is skipped for interactive targets.
  _wireCardInspectorClick(slotEl);
  _wireRadarCellClick(slotEl);
  _wireProgressMarkClick(slotEl);
  _wireWaterDoor(slotEl);
  _wireSunDoor(slotEl);

  // Set bindings explicitly on slot DOM
  setBind(slotEl, 'tp-active-name', trailhead);
  setBind(slotEl, 'tp-departs', departs);
  setBind(slotEl, 'tp-trailhead', trailhead);
  setBind(slotEl, 'tp-milestone', milestone);
  setBind(slotEl, 'tp-gearcheck', gearPkd);
  setBind(slotEl, 'tp-whats-next', whatsNext);
  // Live on-trail metrics (only meaningful in the active phase; '—' otherwise)
  if (isPluginEnabled('weather')) setBind(slotEl, 'tp-sun', (phase === 'active') ? sunTxt : '—');
  if (isPluginEnabled('hydrationNutrition')) setBind(slotEl, 'tp-water', (phase === 'active') ? waterTxt : '—');
  if (isPluginEnabled('hydrationNutrition')) setBind(slotEl, 'tp-meals', (phase === 'active') ? mealsTxt : '—');
  // NO `tp-meals-g` BIND: the eaten-grams span is gone with the logged ratio it
  // sat beside (user request 2026-12-14), so there is no element to repaint.
  setBind(slotEl, 'tp-elapsed', (phase === 'active') ? elapsedTxt : '—');
  setBind(slotEl, 'tp-base', _t(locale, 'dashboard.widget.tripDialer.base', 'Base: {name}', { name: baseName || '—' }));
  setBind(slotEl, 'tp-day', phase === 'active'
    ? (_totalDays > 1
      ? _t(locale, 'dashboard.widget.tripDialer.dayOf', 'Day {n} of {m}', { n: _dayNum, m: _totalDays })
      : _t(locale, 'dashboard.widget.tripDialer.day', 'Day {n}', { n: _dayNum }))
    : phase);

  // ── Wire 1-tap actions ──
  function wireById(id, fn) {
    var el = slotEl.querySelector('#' + id);
    if (el) el.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      fn(ev);
    });
  }

  // Header span toggle (user request): flip between 1-slot compact and
  // 2-slot wide. Persists the preference; the re-mount re-derives the span
  // from it (props.span is dropped so the stored choice wins).
  //
  // The header's open-full control is gone with its writer, not left as dead
  // wiring: the card click below is the whole action.

  // weather shift → open the departure-window comparison (Original vs
  // Recommended start) instead of applying immediately; Apply/Keep resolve it
  // (spec §7.1). The recommendation was resolved at rule-build time and is
  // carried on the suggestion, so the dialog can never disagree with apply.
  wireById('tp-act-shift', function () {
    var sg = sugs[currIdx] || {};
    slotEl._tpCompare = (sg.compare && typeof sg.compare === 'object') ? sg.compare : null;
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-act-compare-apply', function () {
    var cmp = slotEl._tpCompare;
    // Only an actually resolved recommendation applies — never the old 06:00
    // fallback, which could be behind the clock.
    if (cmp && typeof cmp.recHour === 'number') applyWeatherShift(slotEl, props, cmp.recHour);
  });
  wireById('tp-act-compare-keep', function () {
    slotEl._tpCompare = null;
    mountTripDialerWidget(slotEl, props);
  });
  // V2 ribbon: tapping a bar re-targets the recommended departure hour
  // (mockup selectRibbonHour) and re-renders so the is-rec highlight, the
  // delta line, and the Apply label all follow the tapped slot. Only active
  // while the compare panel is open — no-op otherwise.
  (function () {
    var slots = (typeof slotEl.querySelectorAll === 'function')
      ? slotEl.querySelectorAll('.tp-rslot[data-tp-hour]') : [];
    for (var i = 0; i < slots.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          var h = Number(btn.getAttribute('data-tp-hour'));
          if (isNaN(h) || !slotEl._tpCompare) return;
          slotEl._tpCompare.recHour = h;
          slotEl._tpCompare.recRain = rainAtStart(wData, h, dialerForecastDay(wData, slotEl._tpCompare.startMs));
          mountTripDialerWidget(slotEl, props);
        });
      })(slots[i]);
    }
  })();
  // V2 readiness dial (header, trip_dialer_v2_mockup): tapping the dial
  // opens the Full 5-pillar breakdown (the drill-down hub). The dial is a
  // single button (the arc-pips are decorative state spans), so one
  // listener covers it. The card-tap handler skips interactive targets, so
  // the dial never double-fires the panel.
  (function () {
    var dial = (typeof slotEl.querySelector === 'function')
      ? slotEl.querySelector('#tp-readiness-dial') : null;
    if (dial && typeof dial.addEventListener === 'function') {
      dial.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        _openFullPanel();
      });
    }
  })();

  wireById('tp-dsm-weather', function () {
    slotEl._tpCompare = null;
    dismissSuggestionId('weather_shift');
    mountTripDialerWidget(slotEl, props);
  });

  /**
   * Open the Celestial Outlook in the right inspector in its FULL view.
   * D13: the body moved to trip-dialer-facts.mjs as
   * `openCelestialOutlookFullPanel`, because the dashboard rule table needs the
   * same escalation and a second copy of it is how the two surfaces drifted
   * (the full widget opened only the condensed panel for the same suggestion).
   * "Sky Outlook" means the rich outlook, not the condensed overview whose own
   * CTA is one more tap.
   */

  // celestial_event → open the FULL Celestial Outlook (not the condensed
  // overview).
  wireById('tp-act-celestial', function () {
    dismissSuggestionId('celestial_event');
    openCelestialOutlookFullPanel();
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-celestial', function () { dismissSuggestionId('celestial_event'); mountTripDialerWidget(slotEl, props); });

  // Starlink pass: the same FULL Celestial Outlook the celestial_event card
  // opens, with its own dismissal rule.
  wireById('tp-act-starlink', function () {
    dismissSuggestionId('starlink_pass');
    openCelestialOutlookFullPanel();
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-starlink', function () { dismissSuggestionId('starlink_pass'); mountTripDialerWidget(slotEl, props); });

  // Balanced Light: the forecast is the surface that shows the cloud/rain
  // detail behind the recommendation.
  wireById('tp-act-balanced-light', function () {
    dismissSuggestionId('balanced_light');
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
        window.globalOpenWidgetFullPanel('Forecast');
      } else if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('forecast');
      }
    } catch (_) {}
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-balanced-light', function () { dismissSuggestionId('balanced_light'); mountTripDialerWidget(slotEl, props); });

  // crew_check → the merged Crew & SOS card. A solo-no-SOS gap opens
  // Profile → Emergency (same seam as the hero SOS chip's setup flow,
  // _atOpenEmergencySetup in ActiveTripView); any other combination opens the
  // Crew panel (the rail's canonical right-inspector seam). One action, one
  // dismissal, one rule.
  function openCrewPanel() {
    dismissSuggestionId('crew_check');
    try {
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        if (window.globalRightInspector.mountPanel('crew')) {
          mountTripDialerWidget(slotEl, props);
          return;
        }
      }
    } catch (_) {}
    mountTripDialerWidget(slotEl, props);
  }
  wireById('tp-act-crew', function () {
    var contact = readEmergencyContact();
    if (readCrewCount() === 1 && !(contact.name || contact.phone)) {
      dismissSuggestionId('crew_check');
      try {
        if (typeof window !== 'undefined' && window.globalRightInspector &&
            typeof window.globalRightInspector.mountPanel === 'function') {
          if (window.globalRightInspector.mountPanel('profile', { section: 'emergency' })) {
            mountTripDialerWidget(slotEl, props);
            return;
          }
        }
      } catch (_) {}
      if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
        window.globalOpenWidgetFullPanel('Profile');
      }
      mountTripDialerWidget(slotEl, props);
      return;
    }
    openCrewPanel();
  });
  wireById('tp-dsm-crew', function () { dismissSuggestionId('crew_check'); mountTripDialerWidget(slotEl, props); });

  // D13: `openTripDesigner` moved to trip-dialer-facts.mjs — three of the
  // dashboard rules below enter the designer through it, and the full widget
  // needs the same seam.



  // Set the trip start to "now" (⚡ Set to Now): the same shared compare
  // confirm dialog the designer's Fix buttons use (Your start vs Now + the
  // reason tip), so every time the start date changes the user sees the same
  // information (user request: "make the gconfirm dialog standard"). The
  // draft is only written AFTER confirmation — cancelling never mutates the
  // persisted draft. Falls back to applying immediately when the shared
  // dialog isn't available (non-browser / sandbox).
  function setStartDateToNow() {
    var now = new Date(Date.now() + 5 * 60 * 1000);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var nowIso = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + 'T' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    var timeStr = pad(now.getHours()) + ':' + pad(now.getMinutes());
    // Both compare rows go through the designer's ONE date formatter, so
    // "Your start" and "Now" state the same day the same way (user request:
    // "we need to mention TODAY in both"). Without it the rows read
    // "Today 06:54" against a bare "06:59", and the fallback below sliced a
    // "YYYY-MM-DD · HH:MM" string to 16 chars — i.e. mid-time
    // ("2026-09-20 · 06"). It is guarded: the designer's modules may not be
    // loaded on a dashboard-only boot.
    var fmtSmart = (typeof window.tdFormatDateSmart === 'function')
      ? function (iso) { try { return window.tdFormatDateSmart(iso) || ''; } catch (_) { return ''; } }
      : null;
    var nowDisplay = (fmtSmart && fmtSmart(nowIso)) || timeStr;

    var applyNow = function () {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          var draftKey = (typeof window.tdDraftKey === 'function')
          ? window.tdDraftKey()
          : ((typeof window !== 'undefined' && window.AT_DRAFT_KEY) ? window.AT_DRAFT_KEY : 'td_shell_designer_draft');
          var r = window.localStorage.getItem(draftKey);
          // NO blob → NO write: this action corrects the start of a trip that
          // exists, and minting a stub made a trip out of nothing (the
          // created-trip marker contract, js/views/trip-designer/draft.mjs).
          if (r) {
            var dObj = JSON.parse(r);
            dObj.startDate = nowIso;
            dObj.startTime = timeStr;
            dObj.startSource = 'now';
            window.localStorage.setItem(draftKey, JSON.stringify(dObj));
            // Keep both keys in sync if alternate key used
            if (draftKey !== 'td_shell_designer_draft') {
              window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(dObj));
            }
          }
        }
      } catch (_) {}

      // The start changed on THIS tab; `storage` never fires here, so the
      // companions (Trip Prep card, Active Trip card, and this widget's own
      // remount) refresh off the announcement. This replaces a call to
      // `window.globalRefreshActiveTripView`, which is defined NOWHERE in the
      // tree — the guard could only ever be false, so confirming "Start now"
      // left every dialer surface reading the old departure (user report).
      try {
        if (typeof window !== 'undefined' && typeof window.tdAnnounceDraftSaved === 'function') {
          window.tdAnnounceDraftSaved({ source: 'trip-dialer-set-now', startDate: nowIso, startTime: timeStr });
        }
      } catch (_) {}

      if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
        window.showToast(_t(locale, 'widget.tripDialer.toast.startSetNow', 'Start time set to now ({time})', { time: timeStr }));
      }
    };

    // Shared dialog first (user request): identical to the designer's Fix
    // buttons. The tip explains WHY starting now is the honest choice.
    if (typeof window !== 'undefined' && typeof window.tdShowTimeChangeConfirm === 'function') {
      var curStart = '';
      try {
        if (window.localStorage) {
          var _dk = (typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : (window.AT_DRAFT_KEY || 'td_shell_designer_draft');
          var _r = window.localStorage.getItem(_dk);
          var _d = _r ? JSON.parse(_r) : null;
          if (_d && _d.startDate) {
            curStart = (fmtSmart && fmtSmart(_d.startDate))
              || String(_d.startDate).replace('T', ' ').slice(0, 16);
          }
        }
      } catch (_) {}
      if (!curStart) curStart = _t(locale, 'dashboard.widget.tripDialer.confirmNotSet', 'Not set');
      window.tdShowTimeChangeConfirm({
        title: _t(locale, 'dashboard.widget.tripDialer.confirmSetNowTitle', 'Start trip now?'),
        rows: [
          { label: _t(locale, 'dashboard.widget.tripDialer.confirmYourStart', 'Your start'), value: curStart },
          { label: _t(locale, 'dashboard.widget.tripDialer.confirmNow', 'Now'), value: nowDisplay, rec: true }
        ],
        tip: _t(locale, 'dashboard.widget.tripDialer.confirmSetNowTip', 'Your planned start is in the past — starting now keeps the countdown and conditions accurate.'),
        confirmLabel: _t(locale, 'dashboard.widget.tripDialer.confirmSetNowApply', 'Start now'),
        cancelLabel: _t(locale, 'dashboard.widget.tripDialer.confirmCancel', 'Cancel'),
        onConfirm: applyNow
      });
    } else {
      applyNow();
    }
  }

  // start_time_passed → set start date to now in 1-tap. Prefer the shell's
  // shared tdFixPastStart (same action as the Active Trip stale-start banner
  // and the designer's Fix button), falling back to the local copy in
  // sandbox/unit runs where the designer module is not loaded.
  wireById('tp-act-update-start', function () {
    var handledByShared = false;
    if (typeof window !== 'undefined' && typeof window.tdFixPastStart === 'function') {
      try {
        window.tdFixPastStart();
        handledByShared = true;
      } catch (_) { handledByShared = false; }
    }
    if (!handledByShared) setStartDateToNow();
    dismissSuggestionId('start_time_passed');
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-start-passed', function () { dismissSuggestionId('start_time_passed'); mountTripDialerWidget(slotEl, props); });

  // start_time_passed suggestion "Edit Date" secondary action was removed by
  // request; "Update Start" and the "What's next?" designer deep link remain.

  // "What's next?" interactive buttons
  wireById('tp-act-wn-start', function () {
    setStartDateToNow();
    dismissSuggestionId('start_time_passed');
    mountTripDialerWidget(slotEl, props);
  });

  wireById('tp-act-wn-designer', function () {
    openTripDesigner();
  });

  wireById('tp-act-wn-pack', function () {
    var packed = markAllGearPacked();
    if (packed && typeof window.showToast === 'function') {
      window.showToast(_t(locale, 'widget.tripDialer.toast.allPacked', 'All items marked as packed!'));
    }
    dismissSuggestionId('gear_pack');
    mountTripDialerWidget(slotEl, props);
  });

  wireById('tp-act-wn-confirm-weather', function () {
    try {
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        var wxCta = document.getElementById('at-confirm-weather-cta');
        if (wxCta && wxCta.style && wxCta.style.display !== 'none') {
          if (typeof wxCta.click === 'function') {
            wxCta.click();
            return;
          }
          if (typeof wxCta.focus === 'function') {
            if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
              window.globalShowPanel('briefing');
            }
            wxCta.focus();
            return;
          }
        }
      }
    } catch (_) {}
    if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('briefing');
    } else {
      _openFullPanel();
    }
  });

  wireById('tp-act-wn-start-trip', function () {
    // Starting the trip happens in the CANVAS (at-deploy-btn saves the draft
    // and flips the shell to deployed). This card was rendered from the PREP
    // phase and nothing told it the trip had started, so it kept offering
    // "Start Trip" after the trip was live (user report 2026-11). Re-mount
    // once the deploy has had its turn: the mount re-derives the phase from
    // the trip state, which is the only honest source for it.
    var remount = function () {
      try { mountTripDialerWidget(slotEl, props); } catch (_) { /* never break the click */ }
    };
    var scheduleRemount = function () {
      if (typeof setTimeout === 'function') setTimeout(remount, 0);
      else remount();
    };
    // …and keep asking until the deploy has ACTUALLY landed. The click may
    // only open the gear-caution / hazards dialog, whose confirm runs the
    // deploy seconds later with no announcement this card can hear (the
    // `storage` event never fires in the tab that wrote the key), so a single
    // setTimeout(0) remounted a still-PREP card and the "Briefing confirmed —
    // ready to start" hint with its 🚀 Start Trip button outlived the start
    // (user report 2026-11). Bounded: ~30 s, and it stops as soon as the trip
    // reads as started.
    var tries = 0;
    var waitForStart = function () {
      if (hasActiveTripInProgress() || tries >= 40) { remount(); return; }
      tries++;
      if (typeof setTimeout === 'function') setTimeout(waitForStart, 800);
      else remount();
    };
    if (typeof setTimeout === 'function') setTimeout(waitForStart, 800);
    try {
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        var deployBtn = document.getElementById('at-deploy-btn');
        if (deployBtn && typeof deployBtn.click === 'function') {
          // The deploy click may only OPEN a dialog (hazards review, gear
          // caution), whose confirm runs the deploy seconds later — a remount
          // straight after the click repainted a still-PREP card, which is the
          // "tapping Start Trip from the dialer does not switch it to ON trip"
          // report (2026-11). Poll for the state the way the non-deploy path
          // already does, so the card flips when the trip ACTUALLY starts.
          deployBtn.click();
          waitForStart();
          return;
        }
      }
    } catch (_) {}
    if (typeof window !== 'undefined') {
      if (typeof window.globalDeployActiveTrip === 'function') {
        window.globalDeployActiveTrip();
      } else if (typeof window.globalDeployMission === 'function') {
        // THE START ITSELF, not a screen change. Flipping the shell mode used to
        // lock the mission and write the deploy stamp as a side effect of the
        // mirror in `atSyncMissionLockState`, and this fallback leaned on that —
        // so when the mirror stopped starting trips (2026-12-03: "trip is
        // starting without the user manually using the CTA START TRIP"), the
        // press that MEANS start has to ask the start seam directly.
        window.globalDeployMission();
      } else if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('deployed');
      }
    }
    scheduleRemount();
  });

  // THE PRESS IS THE ROUTE'S CHECK-IN, NOT THE MAP (user request 2026-12-08:
  // "make sure it works with the trip route's check-in system"). The
  // suggestion card's Check In already lands on the Trip Route card's
  // current-waypoint row — the app's ONE check-in surface, where
  // `WaypointCheckins.checkIn` writes the position — while this one only opened
  // a map, so two buttons labelled Check In on one screen went to different
  // places. Same destination, same fallback.
  wireById('tp-act-wn-checkin', function () {
    try {
      var landed = false;
      if (typeof window !== 'undefined' && typeof window.globalScrollToCheckIn === 'function') {
        landed = window.globalScrollToCheckIn() === true;
      }
      if (!landed) openOnTrailMap();
    } catch (_) {}
  });

  // ONE completion seam for BOTH Finish buttons — the What's-next one and the
  // last-check-in one — so the app's own completion entry runs once and the
  // wrap phase follows from either press.
  var finishActiveTrip = function () {
    try {
      if (typeof window === 'undefined') return;
      if (typeof window.atCompleteActiveTrip === 'function') {
        window.atCompleteActiveTrip();
      } else if (typeof window.globalCompleteActiveTrip === 'function') {
        window.globalCompleteActiveTrip();
      } else if (window.localStorage) {
        window.localStorage.setItem('mission_completed_at', new Date().toISOString());
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('wrapped');
        }
      }
    } catch (_) {}
  };

  wireById('tp-act-wn-finish', function () {
    finishActiveTrip();
    mountTripDialerWidget(slotEl, props);
  });

  wireById('tp-act-wn-summary', function () {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Debrief');
    } else if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('summary');
    }
  });

  wireById('tp-act-wn-newtrip', function () {
    openTripDesigner();
  });



  // priority_notes → open My Notes right modal panel
  wireById('tp-act-review-notes', function () {
    dismissSuggestionId('priority_notes');
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Notes');
    }
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-notes-prio', function () { dismissSuggestionId('priority_notes'); mountTripDialerWidget(slotEl, props); });

  // pre_trip_check → "Add to My notes" (user request 2026-08): appends the
  // pre-trip checklist suggestion to the user's notes (td_notes — the same
  // key NotesFullWidget owns) so the paperwork/permits/map list lands in
  // their notes instead of just opening an empty panel. Dedupes an
  // identical pending note so repeated taps never stack duplicates.
  // food_checkin: the plan has three meal times a day and the model has no
  // time-of-day per slot, so the honest derived gap is "a third of the active
  // day" (floored at 1.5 h, capped at 5 h). No calories are invented — the
  // reminder is time-based, and the entry is a label, not a figure.
  wireById('tp-act-food-log', function () {
    try { appendIntake({ kind: 'food', label: 'Trail snack' }); } catch (_) { /* no journal here */ }
    dismissSuggestionId('food_checkin');
    mountTripDialerWidget(slotEl, props);
  });

  // Log a drink. NOT a dismissal: the card's whole point is to come back with
  // the new number, so the repaint is the feedback.
  // ONE opener for the hydration actions (the panel is the surface that shows
  // the estimate, the plan and the picks). `globalShowPanel` is canonical; the
  // direct inspector mount is the pre-load fallback, exactly like the meal-plan
  // action beside these.
  function openHydrationPanel() {
    if (typeof window === 'undefined') return false;
    if (typeof window.globalShowPanel === 'function') {
      try { if (window.globalShowPanel('hydration-and-nutrition')) return true; } catch (_) { /* fall through */ }
    }
    if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
      try { window.globalRightInspector.mountPanel('hydration-and-nutrition'); return true; } catch (_) { /* best-effort */ }
    }
    return false;
  }

  wireById('tp-act-water-log', function () {
    try { appendIntake({ kind: 'water', amountMl: 250 }); } catch (_) { /* no journal on this surface */ }
    mountTripDialerWidget(slotEl, props);
  });

  // The timeline's own advice, logged where it was read. The write is the SAME
  // store the timeline's "Log as taken" toggles (`hnpConsumptionStore`), with
  // the SAME key — so the card's press ticks the row in the timeline instead of
  // logging a second, private intake.
  wireById('tp-act-intake-log', function () {
    try {
      var entry = _tpPendingIntake;
      var store = (typeof window !== 'undefined') ? window.hnpConsumptionStore : null;
      if (entry && entry.key && store && typeof store.toggleConsumption === 'function') {
        store.toggleConsumption(_tpTodayISO(), entry.key);
      }
    } catch (_) { /* nothing logged */ }
    mountTripDialerWidget(slotEl, props);
  });

  // …and the row it names is one tap away, in the timeline the advice lives in.
  wireById('tp-act-intake-timeline', function () {
    try {
      if (_tpPendingIntake && typeof window !== 'undefined'
          && typeof window.atTimelineFocusRow === 'function') {
        window.atTimelineFocusRow(Number(_tpPendingIntake.at), 'intakeAdvice');
      }
    } catch (_) { /* best-effort, like every other card action */ }
  });

  // The resupply card's numbers are the estimate's, in the panel's hero and
  // its resupply block; opening it there keeps one surface for the plan.
  wireById('tp-act-resupply', function () {
    dismissSuggestionId('resupply_plan');
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('hydration-and-nutrition');
      }
    } catch (_) { /* best-effort, like every other card action */ }
  });

  // The meal plan lives in the PANEL, not the estimate widget: the panel is
  // the surface with the plan, the picks and the shopping list, and its hero
  // still carries the water/kcal targets — so "Plan meals" lands where the
  // work is and the hydration numbers are one scroll above it.
  wireById('tp-act-mealplan', function () {
    dismissSuggestionId('meal_plan_check');
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('hydration-and-nutrition');
      }
    } catch (_) { /* best-effort, like every other card action */ }
  });


  // The shopping card's action is the panel that OWNS the list (the same one
  // the meal-plan card opens): the derivation, the aisles and the "I own this"
  // toggles are all inside it, so this card never renders a list of its own.
  wireById('tp-act-shopping', function () {
    dismissSuggestionId('meal_shopping');
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('hydration-and-nutrition');
      }
    } catch (_) { /* best-effort, like every other card action */ }
    // The ✕ is not the only way out of a suggestion: pressing the card's own
    // action settles it too (user report 2026-11: the Shopping List card stayed
    // in the carousel after its button opened the panel). The engine reads the
    // dismissal on its next paint, so this repaint is what makes it visible —
    // the same remount the neighbouring actions already do after theirs.
    mountTripDialerWidget(slotEl, props);
  });

  // The kit is Travel Helper's modal (its only surface): call that panel's
  // published door so the modal, its contents and its Add to Closet action stay
  // one implementation. The panel itself is the fallback when the bridge has not
  // loaded, exactly like the panel's own unavailable path.
  wireById('tp-act-firstaid', function () {
    dismissSuggestionId('first_aid_kit');
    try {
      if (typeof window !== 'undefined' && typeof window.travelHelperOpenFirstAidKit === 'function'
          && window.travelHelperOpenFirstAidKit()) return;
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('travel-helper');
      }
    } catch (_) { /* best-effort, like every other card action */ }
  });

  wireById('tp-act-docs', function () {
    dismissSuggestionId('pre_trip_check');
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var noteText = _t(locale, 'dashboard.widget.tripDialer.sugPreTripCheck',
          'Before you start: check documentation, permits/visa, and grab a physical map for offline use.');
        var list = [];
        if (window.TripDialedStorage && typeof window.TripDialedStorage.get === 'function') {
          var v = window.TripDialedStorage.get('td_notes', []);
          if (Array.isArray(v)) list = v;
        }
        if (list.length === 0) {
          var raw = window.localStorage.getItem('td_notes');
          if (raw) { try { var p = JSON.parse(raw); if (Array.isArray(p)) list = p; } catch (_) {} }
        }
        var exists = false;
        for (var i = 0; i < list.length; i++) {
          if (list[i] && String(list[i].text || '').indexOf('documentation') !== -1) { exists = true; break; }
        }
        if (!exists) {
          list.push({
            id: 'nt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            emoji: '📋',
            text: noteText,
            done: false,
            priority: 'medium',
            createdAt: new Date().toISOString()
          });
          if (window.TripDialedStorage && typeof window.TripDialedStorage.set === 'function') {
            window.TripDialedStorage.set('td_notes', list);
          } else {
            window.localStorage.setItem('td_notes', JSON.stringify(list));
          }
        }
      }
    } catch (_) { /* notes write is best-effort — never block the flow */ }
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Notes');
    }
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-docs', function () { dismissSuggestionId('pre_trip_check'); mountTripDialerWidget(slotEl, props); });

  // score_hazard → Edit: open the Trip Designer (the canonical surface for
  // adjusting the route/day/window — its Conditions preview carries the
  // recommended start/return pills). The old globalReturnToDesigner chain
  // resolved nowhere (user report: "the adjust is not working").
  wireById('tp-act-adjust', function () {
    dismissSuggestionId('score_hazard');
    openTripDesigner();
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-score', function () { dismissSuggestionId('score_hazard'); mountTripDialerWidget(slotEl, props); });

  // prime_opportunity → the FULL Trip Insights panel in the right inspector
  // (user request 2026-11: "the CTA should show the full version of the trip
  // insights (right panel) when tapping here"). It used to only scroll the
  // dashboard's compact Insights card into view — a summary of the very
  // suggestion the card had just stated. The full-panel seam is the one
  // InsightsWidget's own CTA and the designer use; the scroll stays as the
  // fallback for a host without an inspector, so the press is never dead.
  wireById('tp-act-insights', function () {
    dismissSuggestionId('prime_opportunity');
    var opened = false;
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
        opened = window.globalOpenWidgetFullPanel('Insights') !== false;
      }
    } catch (_) { opened = false; }
    if (!opened) {
      if (typeof window !== 'undefined' && typeof window.globalScrollToInsights === 'function') {
        window.globalScrollToInsights();
      } else if (typeof document !== 'undefined') {
        var el = document.getElementById('slot-insights-at') || document.querySelector('.insights-widget');
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-opportunity', function () { dismissSuggestionId('prime_opportunity'); mountTripDialerWidget(slotEl, props); });

  // freezing_hazard Check Gear → open GearPack panel
  wireById('tp-act-gear', function () {
    dismissSuggestionId('freezing_hazard');
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('GearPack');
    }
    mountTripDialerWidget(slotEl, props);
  });
  // serious-hazard Review hazard (freeze / rain / heat) → open the Active
  // Trip's canonical review dialog (atReviewHazards — the same one the hero
  // CTA opens), so the dialer and the AT share the identical review +
  // acknowledgment flow. The card is dismissed once the dialog opens (the
  // dialog itself is the review); the AT's own hazard gate keeps the hero
  // CTA red until the user acknowledges there. Falls back to the Forecast
  // panel when the AT view isn't mounted.
  wireById('tp-act-freeze-review', function () {
    openHazardReview(slotEl, props, 'freezing_hazard');
  });
  // serious_hazard_review → the same canonical dialog. This card is NOT
  // dismissed on open (unlike the freeze/rain/heat cards): opening the review
  // is not the same as acknowledging it, and the card disappearing while the
  // gate is still red would hide the one blocking step. It goes away by
  // itself when the hazard state clears.
  wireById('tp-act-hazard-review', function () {
    var opened = false;
    try {
      if (typeof window !== 'undefined' && typeof window.atReviewHazards === 'function') {
        window.atReviewHazards();
        opened = true;
      }
    } catch (_) {}
    if (!opened && typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      try { window.globalOpenWidgetFullPanel('Forecast'); } catch (_) {}
    }
  });
  wireById('tp-dsm-hazard-review', function () {
    dismissSuggestionId('serious_hazard_review');
    mountTripDialerWidget(slotEl, props);
  });
  // weather_shift serious rain → review + acknowledge via the AT's canonical
  // hazard dialog (same flow as freeze).
  wireById('tp-act-rain-review', function () {
    openHazardReview(slotEl, props, 'weather_shift');
  });
  // heat_hazard serious heat → review + acknowledge via the AT's canonical
  // hazard dialog (same flow as freeze/rain).
  wireById('tp-act-heat-review', function () {
    openHazardReview(slotEl, props, 'heat_hazard');
  });
  // freezing_hazard OK → acknowledge the hazard (same dismissal as ✕, exposed
  // as an explicit button; user request).
  wireById('tp-act-freeze-ok', function () {
    dismissSuggestionId('freezing_hazard');
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-freeze', function () { dismissSuggestionId('freezing_hazard'); mountTripDialerWidget(slotEl, props); });

  // gear review → open the gear-checklist FULL PANEL, not a blind bulk tick
  // and not the Gear Pack widget. This is the same route the Active Trip
  // footer's #at-footer-gear-btn takes (`globalShowPanel('gear-checklist')`),
  // so both "review gear" actions land on the surface that packs + confirms
  // the list. The card names what is left; packing stays the user's decision.
  wireById('tp-act-pack-review', function () {
    try {
      if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('gear-checklist');
      } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('gear-checklist'); } catch (_) {}
      }
    } catch (_) { /* best-effort */ }
    mountTripDialerWidget(slotEl, props);
  });

  wireById('tp-dsm-gear', function () { dismissSuggestionId('gear_pack'); mountTripDialerWidget(slotEl, props); });

  function openPitchPanel() {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Pitch');
    } else if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('pitch');
    }
  }

  wireById('tp-act-pitch', function () {
    dismissSuggestionId('camp_pitch'); openPitchPanel(); mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-pitch', function () { dismissSuggestionId('camp_pitch'); mountTripDialerWidget(slotEl, props); });
  wireById('tp-act-sunset', function () {
    dismissSuggestionId('sunset_pitch'); openPitchPanel(); mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-sunset', function () { dismissSuggestionId('sunset_pitch'); mountTripDialerWidget(slotEl, props); });

  // heat_hazard → open the Hydration & Nutrition PANEL and dismiss the HEAT
  // rule (separate id from water_refill's tp-act-water, so the heat card
  // resolves itself instead of silently dismissing the active-phase water
  // rule).
  //
  // The target is the PANEL, not the full widget: the widget's dashboard body is
  // the meal plan now, so a hydration action that opened it would land on a
  // meal overview. The panel's hero carries the estimate AND the plan, which is
  // what both of these actions are asking for.
  wireById('tp-act-hydrate', function () {
    dismissSuggestionId('heat_hazard');
    openHydrationPanel();
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-heat', function () { dismissSuggestionId('heat_hazard'); mountTripDialerWidget(slotEl, props); });

  wireById('tp-act-water', function () {
    dismissSuggestionId('water_refill');
    openHydrationPanel();
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-water', function () { dismissSuggestionId('water_refill'); mountTripDialerWidget(slotEl, props); });

  // EVERY CARD'S ✕ IS WIRED (user report 2026-12-08: "it doesn't allow me to
  // dismiss this suggestion" on "Next on the Trail"). Six cards rendered a
  // dismiss button that no handler answered — the on-trail ones and the
  // plan-side meal/first-aid ones — because the audit fixture only walked the
  // PRE-DEPARTURE carousel, so their ✕ was never pressed by anything. Each rule
  // is the one its own card was built with, so the press retires exactly the
  // card it was drawn on.
  wireById('tp-dsm-next-intake', function () { dismissSuggestionId('next_intake'); mountTripDialerWidget(slotEl, props); });
  wireById('tp-dsm-food', function () { dismissSuggestionId('food_checkin'); mountTripDialerWidget(slotEl, props); });
  wireById('tp-dsm-resupply', function () { dismissSuggestionId('resupply_plan'); mountTripDialerWidget(slotEl, props); });
  wireById('tp-dsm-mealplan', function () { dismissSuggestionId('meal_plan_check'); mountTripDialerWidget(slotEl, props); });
  wireById('tp-dsm-shopping', function () { dismissSuggestionId('meal_shopping'); mountTripDialerWidget(slotEl, props); });
  wireById('tp-dsm-firstaid', function () { dismissSuggestionId('first_aid_kit'); mountTripDialerWidget(slotEl, props); });

  // On-trail progress cards (audit 2026-09 D9). THE PRESS IS THE CHECK-IN (user
  // request 2026-12-09: tapping the card's CTA "should do the same as when we
  // tap" the Trip Route card's row). It used to only scroll to that row, so the
  // card said "Check in at X" and the act still belonged to another card — the
  // reader pressed the same button twice. It now writes through the store's ONE
  // check-in seam (`WaypointCheckins.checkIn`), the same call the row makes, and
  // then lands on that card so the press shows the tick it just recorded.
  wireById('tp-act-checkin', function () {
    var wrote = false;
    var stopName = '';
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var WCi = window.WaypointCheckins;
        var chainI = trailChainState(draft);
        var idxI = nextTrailStopIndex(chainI);
        if (WCi && typeof WCi.checkIn === 'function' && idxI >= 0) {
          stopName = nextTrailStopName(chainI);
          var sinceI = 0;
          try { sinceI = (typeof WCi.tripStartMs === 'function') ? Number(WCi.tripStartMs(draft)) : 0; } catch (_) { sinceI = 0; }
          if (!isFinite(sinceI) || sinceI <= 0) sinceI = 0;
          var resI = WCi.checkIn(window.localStorage, draft || {}, {
            waypoints: (chainI && chainI.waypoints) || [],
            index: idxI,
            roundTrip: !!(draft && draft.roundTrip),
            since: sinceI
          });
          wrote = !!(resI && resI.ok && !resI.skipped);
        }
      }
    } catch (_) { wrote = false; }
    if (wrote) {
      // The same confirmation the Trip Route card gives: a sound (when enabled)
      // and a toast naming the stop the press just logged.
      try {
        if (typeof window !== 'undefined' && window.NotificationCenter
            && typeof window.NotificationCenter.playSound === 'function') {
          window.NotificationCenter.playSound('checkin');
        }
      } catch (_) { /* sound is best-effort */ }
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function' && stopName) {
          window.globalShowToast(_t(locale, 'widget.tripRoute.checkInDone', 'Checked in \u00b7 {name}')
            .replace('{name}', stopName), 'success');
        }
      } catch (_) { /* a toast is never worth a failed press */ }
    }
    dismissSuggestionId('waypoint_checkin');
    mountTripDialerWidget(slotEl, props);
    // NO AUTO-SCROLL AND NO MAP HOP (user request 2026-12-11: "we don't need to
    // scroll to the trip route automatically anymore when tapping here"). The
    // press now records the stop itself and this card repaints in place — the
    // CTA advances to the next one and the hero footer's bar moves — so the
    // reader is already looking at the result. Jumping them to another surface
    // was the second half of the old two-step, and it also hid a failed write
    // behind a map they never asked for.
    if (!wrote) {
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t(locale, 'widget.tripRoute.checkInFail', 'Could not record the check-in'), 'error');
        }
      } catch (_) { /* a toast is never worth a failed press */ }
    }
  });
  // The last check-in is the END of the chain (user request 2026-11: "if
  // detecting that no more check-ins (locations) are left we should say finish
  // instead of just check in"). Same destination as the What's-next Finish.
  wireById('tp-act-checkin-finish', function () {
    dismissSuggestionId('waypoint_checkin');
    finishActiveTrip();
    mountTripDialerWidget(slotEl, props);
  });
  // A break is a PAUSE, not progress: it writes the store's own break record
  // (`js/waypoint-checkins.mjs` → td_trip_breaks, the same API the Trip Route
  // card's rest toggle calls), so the progress pointer, the pace math and the
  // hero's "☕ On break" line keep telling one story. Absent store → the press
  // does nothing rather than inventing a pause.
  wireById('tp-act-break', function () {
    try {
      if (typeof window !== 'undefined') {
        var WC = window.WaypointCheckins;
        // The store owns the write (toggleTripBreak): one implementation for
        // both surfaces that offer a pause, and its own lockout when the store
        // is unavailable.
        if (WC && typeof WC.toggleTripBreak === 'function') {
          WC.toggleTripBreak(window.localStorage, draft || {});
        }
      }
    } catch (_) { /* a blocked store must never break the click */ }
    mountTripDialerWidget(slotEl, props);
  });
  // The RUNNING BREAK's own control (user ask 2026-11). The break state is
  // stated on the dial, so it must be closable from there too: dismissing the
  // suggestion card used to take the only End-break press with it, leaving a
  // dial that said ON BREAK with no way out. Idempotent — a press after the
  // break has already ended changes nothing.
  wireById('tp-act-break-end', function () {
    try {
      if (typeof window !== 'undefined' && window.WaypointCheckins
          && typeof window.WaypointCheckins.endTripBreak === 'function') {
        window.WaypointCheckins.endTripBreak(window.localStorage, draft || {});
      }
    } catch (_) { /* a blocked store must never break the click */ }
    mountTripDialerWidget(slotEl, props);
  });
  // Check in at the RETURN stop: an ordinary check-in keyed by the store's own
  // Return id (`WaypointCheckins.RETURN_WP_ID`), written through the store's
  // ONE check-in writer — the same call the Active Trip route tab and the Trip
  // Route panel make, so the route key, the id and the announcement are the
  // store's rules rather than a third copy here (user request 2026-11-20).
  wireById('tp-act-checkin-return', function () {
    try {
      if (typeof window !== 'undefined') {
        var WC = window.WaypointCheckins;
        if (WC && typeof WC.checkIn === 'function') {
          WC.checkIn(window.localStorage, draft || {}, { wpId: WC.RETURN_WP_ID || 'wp-return' });
        }
      }
    } catch (_) { /* a blocked store must never break the click */ }
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-checkin', function () { dismissSuggestionId('waypoint_checkin'); mountTripDialerWidget(slotEl, props); });
  wireById('tp-act-behind-pace', function () {
    dismissSuggestionId('behind_pace');
    try { openOnTrailMap(); } catch (_) {}
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-behind-pace', function () { dismissSuggestionId('behind_pace'); mountTripDialerWidget(slotEl, props); });

  wireById('tp-act-dead', function () {
    dismissSuggestionId('dead_weight');
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('GearPack');
    }
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-dead', function () { dismissSuggestionId('dead_weight'); mountTripDialerWidget(slotEl, props); });

  // Wrap debrief set companions (audit 2026-09): trip_stats opens the Debrief
  // surface (same seam as the What's-next summary), journal_entry opens the
  // Journal tool. Each dismisses only its own rule.
  wireById('tp-act-wrap-stats', function () {
    dismissSuggestionId('trip_stats');
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Debrief');
    } else if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('summary');
    }
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-wrap-stats', function () { dismissSuggestionId('trip_stats'); mountTripDialerWidget(slotEl, props); });
  wireById('tp-act-wrap-journal', function () {
    dismissSuggestionId('journal_entry');
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('journal', { tool: true });
      } else if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
        window.globalOpenWidgetFullPanel('JournalFull');
      }
    } catch (_) {}
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-dsm-wrap-journal', function () { dismissSuggestionId('journal_entry'); mountTripDialerWidget(slotEl, props); });

  // Suggestion Carousel navigation (1-by-1 focused view)
  wireById('tp-sug-prev', function () {
    var cur = (typeof slotEl._tpSugIndex === 'number') ? slotEl._tpSugIndex : 0;
    var len = sugs.length || 1;
    slotEl._tpSugIndex = (cur - 1 + len) % len;
    mountTripDialerWidget(slotEl, props);
  });
  wireById('tp-sug-next', function () {
    var cur = (typeof slotEl._tpSugIndex === 'number') ? slotEl._tpSugIndex : 0;
    var len = sugs.length || 1;
    slotEl._tpSugIndex = (cur + 1) % len;
    mountTripDialerWidget(slotEl, props);
  });

  // 📡 Emergency SOS telemetry cell → the emergency-contact editor (user
  // request 2026-11). The Profile panel is the one owner of `td_user_profile`'s
  // emergency fields, so this opens IT rather than growing a second form; the
  // inspector panel wins when it is mounted, the app panel is the fallback.
  // The help door: ask the Travel Helper panel for its triage flow and let it
  // reveal the sheet. When an older panel copy is on the page (no seam), the
  // sheet still opens on its own triage button — never a dead control.
  wireById('tp-help-btn', function () {
    try {
      if (typeof window !== 'undefined' && typeof window.travelHelperRunTriage === 'function') {
        window.travelHelperRunTriage();
        return;
      }
      if (typeof window !== 'undefined' && window.globalRightInspector
          && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('travelHelper');
        return;
      }
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('travelHelper');
      }
    } catch (_) { /* the inspector reports its own failures */ }
  });

  wireById('tp-metric-sos', function () {
    try {
      if (typeof window === 'undefined') return;
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function'
          && window.globalRightInspector.mountPanel('profile')) return;
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('profile');
    } catch (_) {}
  });

  // Apply the recommended start hour to the draft (1-tap from the
  // departure-window comparison dialog) and refresh the AT view.
  function applyWeatherShift(slotEl, props, clearHour) {
    clearHour = Number(clearHour);
    if (isNaN(clearHour)) clearHour = 6;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var r = window.localStorage.getItem('td_shell_designer_draft');
        if (r) {
          var dObj = JSON.parse(r);
          dObj.startTime = (clearHour < 10 ? '0' + clearHour : clearHour) + ':00';
          if (dObj.startDate) {
            try {
            var _applyMs = dialerStartMs(dObj);
            var sDate = new Date(_applyMs != null ? _applyMs : dObj.startDate);
            sDate.setHours(clearHour, 0, 0, 0);
              var pad = function (n) { return String(n).padStart(2, '0'); };
              dObj.startDate = sDate.getFullYear() + '-' + pad(sDate.getMonth() + 1) + '-' + pad(sDate.getDate()) + 'T' + pad(clearHour) + ':00';
            } catch (_) {}
          }
          window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(dObj));
          if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
            window.showToast(_t(locale, 'widget.tripDialer.toast.startShifted', 'Start shifted to {time} (avoids rain)', { time: dObj.startTime }));
          }
          // Same announcement as the Set-now action above (and for the same
          // reason: this is a same-tab draft write, so nothing else on this
          // tab hears it). Replaces the undefined `globalRefreshActiveTripView`
          // call this block used to make.
          if (typeof window !== 'undefined' && typeof window.tdAnnounceDraftSaved === 'function') {
            window.tdAnnounceDraftSaved({ source: 'trip-dialer-shift-start', startTime: dObj.startTime });
          }
        }
      }
    } catch (_) {}
    dismissSuggestionId('weather_shift');
    mountTripDialerWidget(slotEl, props);
  }

  // ── Dashboard-surface actions (spec §12.4 — app-level suggestions) ──
  // D13: these were EIGHTEEN hand-written `wireById` blocks, one per rule, each
  // restating the same three lines (dismiss my rule, call my seam, remount) —
  // and the full widget kept a second copy of the same table, which fell four
  // rules behind. Both are now one owner: the wiring is derived from the
  // suggestions actually rendered, and "where does this rule's button go" is
  // asked of trip-dialer-facts.mjs. Adding a rule to the engine above is
  // therefore all it takes for its card to become actionable here.
  //
  // The action ids are still emitted by the engine (`actionId` / `action2Id`),
  // and the dismiss id is derived from the rule — so a rule whose id the
  // engine forgot to name still wires, rather than rendering a dead ✕.
  for (var dsg = 0; dsg < sugs.length; dsg++) {
    (function (sg) {
      if (!sg || sg.dashRule !== true || !sg.rule) return;
      if (sg.actionId) {
        wireById(sg.actionId, function () {
          runDashboardAdvisorAction(sg.rule);
          mountTripDialerWidget(slotEl, props);
        });
      }
      if (sg.action2Id) {
        wireById(sg.action2Id, function () {
          runDashboardAdvisorAction(sg.rule, 'secondary');
          mountTripDialerWidget(slotEl, props);
        });
      }
      if (sg.dismissId) {
        wireById(sg.dismissId, function () {
          dismissDashboardSuggestionId(sg.rule);
          mountTripDialerWidget(slotEl, props);
        });
      }
    })(sugs[dsg]);
  }


  // Live elapsed clock (active phase): tick just the bound tp-elapsed node
  // every second — a full re-mount per second would be wasteful, so the
  // seconds readout updates in place while the 30s timer below still drives
  // the slower readiness/startPassed refresh.
  if (slotEl) {
    if (slotEl._tpClock) { try { clearInterval(slotEl._tpClock); } catch (_) {} slotEl._tpClock = null; }
    if (phase === 'active' && typeof setInterval === 'function') {
      slotEl._tpClock = setInterval(function () {
        if (!slotEl || !slotEl.isConnected) {
          if (slotEl && slotEl._tpClock) { try { clearInterval(slotEl._tpClock); } catch (_) {} slotEl._tpClock = null; }
          return;
        }
        try {
          var el = slotEl.querySelector('[data-bind="tp-elapsed"]');
          if (el) el.textContent = fmtClock(readElapsedSecs()) || '—';
        } catch (_) {}
      }, 1000);
    }
  }

  // Set up live timer so readiness and startPassed update live as time passes
  if (slotEl) {
    if (slotEl._tpTimer) { try { clearInterval(slotEl._tpTimer); } catch (_) {} slotEl._tpTimer = null; }
    if (typeof setInterval === 'function') {
      slotEl._tpTimer = setInterval(function () {
        if (!slotEl || !slotEl.isConnected) {
          if (slotEl._tpTimer) { try { clearInterval(slotEl._tpTimer); } catch (_) {} slotEl._tpTimer = null; }
          return;
        }
        mountTripDialerWidget(slotEl, props);
      }, 30000);
    }
  }
}

function _wireLiveSync(slotEl, props) {
  if (!slotEl || slotEl.__tpSyncWired || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  slotEl.__tpSyncWired = true;

  var onSync = function () {
    if (!slotEl || (typeof slotEl.isConnected === 'boolean' && !slotEl.isConnected)) {
      _cleanupLiveSync(slotEl);
      return;
    }
    mountTripDialerWidget(slotEl, props);
  };

  var onStorage = function (e) {
    if (!e || !e.key || e.key === 'td_shell_designer_draft' || e.key === 'td_active_trip_confirm_state' ||
        e.key === 'td_gear_checklist' || e.key === 'td_notes' || e.key === 'mission_deployed_at' ||
        e.key === 'mission_completed_at' || e.key === 'lastApiResult' || e.key === 'td_guide_dismissed_suggestions' ||
        e.key === 'td_user_profile' || e.key === 'crew_explorers_list' || e.key === 'crew_partners_list' ||
        e.key === 'td_waypoint_checkins') {
      onSync();
    }
  };

  slotEl.__tpSyncHandler = onSync;
  slotEl.__tpStorageHandler = onStorage;

  try {
    window.addEventListener('storage', onStorage);
    window.addEventListener('trip:changed', onSync);
    window.addEventListener('trip:updated', onSync);
    window.addEventListener('td:trip-changed', onSync);
    window.addEventListener('at:draft_saved', onSync);
    window.addEventListener('at:confirm-state-changed', onSync);
    window.addEventListener('at:active_trip_cleared', onSync);
    window.addEventListener('notes:changed', onSync);
    window.addEventListener('td:gear-closet-changed', onSync);
    window.addEventListener('weather:updated', onSync);
    window.addEventListener('td:weather-updated', onSync);
    // `td_user_profile` is in the storage key list above, but the `storage`
    // event only reaches OTHER tabs — so a same-tab save from ProfilePanel
    // (the emergency contact) left this card still reporting the SOS pillar
    // as unmet (user report). ProfilePanel announces that write explicitly.
    window.addEventListener('td:user-profile-changed', onSync);
    // A LOGGED DRINK CHANGES THIS CARD (user report 2026-12-04: "0.8/1.2L but
    // this is not updated after I logged water"). The water cell states what
    // the intake log holds, and the hydration surfaces announce every log on
    // this event — which this card did not listen to, so the ratio kept the
    // previous drink until something else repainted it.
    window.addEventListener('td:hnp-consumption-changed', onSync);
    // A check-in recorded ANYWHERE (the AT hero band, the Trip Route card, the
    // full panel) changes this card's own copy ("0 of 2 waypoints logged"), so
    // the store's announcement re-renders it: the `storage` event above only
    // reaches OTHER tabs, and a check-in in this tab left the suggestion
    // stating progress that had already moved (user request 2026-11-20).
    window.addEventListener(
      (window.WaypointCheckins && window.WaypointCheckins.EVENT) || 'td:waypoint-checkin',
      onSync);
    // Plugin gates are read at RENDER time, so a plugin switched OFF after this
    // widget mounted kept its cells on screen until a reload — the 📡 Emergency
    // SOS cell went on warning "Not set" for a travelHelper the user had just
    // switched off (user report 2026-11). PluginsManager announces every apply
    // from globalApplyPlugins on the DOCUMENT (the same signal the chrome's
    // achievements pill re-reads), so the mounted card re-asks the gate there.
    if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
      document.addEventListener('td:plugins-applied', onSync);
    }
  } catch (_) {}
}

function _cleanupLiveSync(slotEl) {
  if (!slotEl || !slotEl.__tpSyncWired || typeof window === 'undefined' || typeof window.removeEventListener !== 'function') return;
  try {
    if (slotEl.__tpStorageHandler) window.removeEventListener('storage', slotEl.__tpStorageHandler);
    if (slotEl.__tpSyncHandler) {
      window.removeEventListener('trip:changed', slotEl.__tpSyncHandler);
      window.removeEventListener('trip:updated', slotEl.__tpSyncHandler);
      window.removeEventListener('td:trip-changed', slotEl.__tpSyncHandler);
      window.removeEventListener('at:draft_saved', slotEl.__tpSyncHandler);
      window.removeEventListener('at:confirm-state-changed', slotEl.__tpSyncHandler);
      window.removeEventListener('at:active_trip_cleared', slotEl.__tpSyncHandler);
      window.removeEventListener('notes:changed', slotEl.__tpSyncHandler);
      window.removeEventListener('td:hnp-consumption-changed', slotEl.__tpSyncHandler);
      window.removeEventListener('td:gear-closet-changed', slotEl.__tpSyncHandler);
      window.removeEventListener('weather:updated', slotEl.__tpSyncHandler);
      window.removeEventListener('td:weather-updated', slotEl.__tpSyncHandler);
      window.removeEventListener('td:user-profile-changed', slotEl.__tpSyncHandler);
      window.removeEventListener(
        (window.WaypointCheckins && window.WaypointCheckins.EVENT) || 'td:waypoint-checkin',
        slotEl.__tpSyncHandler);
      if (typeof document !== 'undefined' && document && typeof document.removeEventListener === 'function') {
        document.removeEventListener('td:plugins-applied', slotEl.__tpSyncHandler);
      }
    }
  } catch (_) {}
  slotEl.__tpSyncWired = false;
  slotEl.__tpSyncHandler = null;
  slotEl.__tpStorageHandler = null;
}

function refreshTripDialerWidget(slotEl, props) {
  mountTripDialerWidget(slotEl, props);
}

function unmountTripDialerWidget(slotEl) {
  if (slotEl) {
    if (slotEl._tpTimer) {
      try { clearInterval(slotEl._tpTimer); } catch (_) {}
      slotEl._tpTimer = null;
    }
    if (slotEl._tpClock) {
      try { clearInterval(slotEl._tpClock); } catch (_) {}
      slotEl._tpClock = null;
    }
    if (slotEl.__tpFullWired) {
      try {
        if (typeof slotEl.removeEventListener === 'function') {
          slotEl.removeEventListener('click', slotEl.__tpFullClick);
        }
      } catch (_) {}
      slotEl.__tpFullWired = false;
      slotEl.__tpFullClick = null;
    }
    _cleanupLiveSync(slotEl);
    slotEl.innerHTML = '';
  }
}

if (typeof window !== 'undefined') {
  window.buildTripDialerDashboardSuggestions = buildDashboardSuggestions;
  window.mountTripDialerWidget = mountTripDialerWidget;
  window.refreshTripDialerWidget = refreshTripDialerWidget;
  window.unmountTripDialerWidget = unmountTripDialerWidget;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('TripDialer', {
      mount: mountTripDialerWidget,
      refresh: refreshTripDialerWidget,
      unmount: unmountTripDialerWidget
    });
  }
}


// The widget's small marks (readiness pillars, suggestion badge, mini preview)
// still arrive as emoji from their data sources. Resolve each to a stroke icon
// so no icon position depends on the platform's emoji font. Unknown glyphs
// render no icon rather than a boxed placeholder; the label beside them still
// names the thing.
function _tpI(name, fallback) {
  var icons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
  return icons[name] || fallback || '';
}
function _tpGlyphSvg(glyph) {
  var raw = String(glyph || '');
  if (raw.indexOf('<svg') !== -1) return raw;
  var key = raw.replace(/\uFE0F/g, '').trim();
  var name = {
    [String.fromCodePoint(0x1F5FA)]: 'svgRoute',
    [String.fromCodePoint(0x1F324)]: 'svgCloudSun',
    '\u{1F392}': 'svgBox',
    [String.fromCodePoint(0x1F3D5)]: 'svgCamp',
    '\u{1F465}': 'svgUser',
    '\u26A0': 'svgAlert',
    '\u{1F4A1}': 'svgSparkle',
    '\u{1F97E}': 'svgMountain',
    '\u2728': 'svgSparkle',
    '\u2615': 'svgCoffee',
    '\u{1F3C6}': 'svgTrophy',
    '\u{1F4CD}': 'svgPin',
    '\u{1F31F}': 'svgStar',
    '\u{1F3C5}': 'svgTrophy',
    '\u{1F315}': 'svgMoon',
    '\u{1F50C}': 'svgSettings',
    '\u{1F451}': 'svgTrophy',
    '\u{1F3AF}': 'svgTarget',
    '\u{1F511}': 'svgKey',
    '\u{1F3A8}': 'svgPalette',
    '\u23F1': 'svgClock',
    '\u{1F4DC}': 'svgBook',
    '\u2795': 'svgPlus',
    '\u{1F9ED}': 'svgCompass',
    '\u{1F52D}': 'svgTelescope',
    '\u2699': 'svgSettings',
    '\u2B06': 'svgUpload'
  }[key];
  return (name && (window.UL_ICONS || {})[name]) || '';
}
