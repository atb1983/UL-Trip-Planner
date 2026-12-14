/**
 * HydrationTrackerWidget.mjs — dashboard hydration tracker.
 * ==========================================================
 *
 * Quick hydration overview for the dashboard. Shows daily water
 * target, rate, electrolytes, and sources. Reads from trip draft
 * or uses sensible defaults.
 *
 * Mount: window.mountHydrationTrackerWidget(slotEl, props)
 *
 * Loaded by the shell as a real module (`import '/js/widgets/
 * HydrationTrackerWidget.mjs'`), so the effort grade comes straight from the
 * shared service — the ONE resolver (js/services/EffortGrade.mjs), never the
 * draft's `intensity` mirror. Same read the full planner's scenario math uses.
 *
 * On the ACTIVE TRIP (and only there) the card states whether the plan's
 * hydration & nutrition rows are in the Gear Pack (user request). That line
 * reads the SAME shared seams the pack does — the rows from the scenario
 * service, the verdict from GearPackCore, which owns the checklist and the
 * pack-sync mode key — so the card and the pack list cannot disagree.
 */

import { effortGrade } from '/js/services/EffortGrade.mjs';
// Row NAMES are the checklist keys, so they come from the same derivation the
// pack renders (`deriveHydrationRows`) — a private derivation would track a
// different set and the "in your gear pack" claim would be about nothing.
import { deriveHydrationRows, resolveTripTempC, DEFAULT_TRIP_TEMP_C, calculateScenario, tripDraftScenario, sandboxScenario, readDashboardScenario, frozenTripResult, tripPlanResult, readPlanAdjust } from '/js/services/HydrationScenario.mjs';
// How far the MEAL plan has got (servings picked + coverage of the day), from
// the ONE summary the full widget reads too. It calls the panel's own planner
// over the store's own picks, so this card can state the planner's progress
// without growing a second opinion about it.
import { mealPlanBrief } from '/js/services/MealPlanBrief.mjs';
// The line that states it and the door it opens — shared with the full widget
// (one opener, one wiring contract, no second copy to fall behind).
import { mealPlanLineHtml, wireMealPlanLine } from '/js/widgets/MealPlanDoorway.mjs';
// The card's ON-TRAIL surface: one dialog that logs the day's water carries and
// meals (and hands a meal to the planner's step-by-step). It reads the
// planner's own row list and the consumption store, so the card's count and the
// dialog's ticks are one log.
import { openOnTrailDialog, onTrailCardSummary, logOnTrailUse, undoOnTrailUse, onTrailQuickAmounts, toggleOnTrailItem, logOnTrailUnits, logOnTrailPart, todayISO } from '/js/widgets/HydrationOnTrailDialog.mjs';
import { openResupplyDialog } from '/js/widgets/ResupplyDialog.mjs';
import { renderTripFuelSummary } from '/js/widgets/TripFuelSummary.mjs';
// The verdict (AUTO owns the rows / MANUAL = checklist presence) and the
// plugin gate are owned with the keys they read: GearPackCore.
import { gearPackPlanSyncState, gearPackPlanRowNames, _isPluginEnabled } from '/js/widgets/GearPackCore.mjs';
// HNP Consumption Store: single owner for td_hnp_consumption_state. The widget
// reads consumption totals through the published seam (ESM import here since
// this module is a real ESM module, not a classic include).
import { getConsumptionCount, getConsumptionState, subscribe as _consumeSubscribe } from '/js/stores/hnpConsumptionStore.mjs';

  'use strict';

  // THE TRIP SUMMARY'S OWN RULES (moved with the block, user instruction
// 2026-12-12: "move here: class=widget hydration-tracker-widget"). The
// classes keep their `wr-` names so the markup, the tests and the
// tile-by-tile contract did not have to be renamed with the move.
var FUEL_CSS = ''
  + '.wr-fuel{display:flex;flex-direction:column;gap:6px;background:linear-gradient(160deg,rgba(6,182,212,0.10),rgba(15,23,42,0.55));border:1px solid var(--border-subtle,rgba(255,255,255,0.10));border-radius:12px;padding:10px;}'
  + '.wr-fuel-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;}'
  + '.wr-fuel-title{font-size:9px;font-weight:850;letter-spacing:.6px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
  + '.wr-fuel-sub{font-size:9.5px;color:var(--text-tertiary,#64748b);}'
  // ONE ROW, NOT TWO (user request 2026-12-12: "condense this … so we don't use
  // that much height"). The four facts are one line each, so they fit across a
  // desktop card; `auto-fit` drops to two columns only when the card is too
  // narrow to hold four, which is the same information at a smaller width.
  + '.wr-fuel-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(84px,1fr));gap:6px;}'
  + '.wr-fuel-tile{display:flex;flex-direction:column;gap:1px;padding:6px 8px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));}'
  + '.wr-fuel-top{display:flex;align-items:center;gap:6px;min-width:0;}'
  + '.wr-fuel-ico{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:14px;height:14px;color:var(--text-secondary,#94a3b8);}'
  + '.wr-fuel-ico svg{width:14px;height:14px;}'
  + '.wr-fuel-val{font-family:var(--font-display,Sora,sans-serif);font-size:15px;font-weight:850;color:var(--text-primary,#f8fafc);line-height:1.2;overflow-wrap:anywhere;}'
  + '.wr-fuel-lbl{font-size:9px;color:var(--text-secondary,#94a3b8);line-height:1.2;}'
  + '.wr-fuel-prog{font-size:9.5px;color:var(--text-tertiary,#64748b);line-height:1.25;font-variant-numeric:tabular-nums;}'
  + '.wr-fuel-tile--water{position:relative;}'
  + '.wr-fuel-badge{position:absolute;top:6px;right:6px;padding:1px 5px;border-radius:999px;font:850 9px/1.4 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:.2px;border:1px solid transparent;pointer-events:none;}'
  + '.wr-fuel-badge--in{color:#6ee7b7;background:rgba(16,185,129,.18);border-color:rgba(16,185,129,.45);}'
  + '.wr-fuel-badge--out{color:#fca5a5;background:rgba(239,68,68,.16);border-color:rgba(239,68,68,.42);}'
  + '.wr-fuel-tile--press{appearance:none;-webkit-appearance:none;font:inherit;text-align:left;color:inherit;cursor:pointer;min-height:44px;box-sizing:border-box;}'
  + '.wr-fuel-tile--press:hover{background:rgba(255,255,255,0.07);border-color:rgba(56,189,248,0.38);}'
  + '.wr-fuel-tile--press:active{background:rgba(255,255,255,0.03);}'
  + '.wr-fuel-tile--press:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
  + '.wr-fuel-tile--water .wr-fuel-val{color:#67e8f9;}'
  + '.wr-fuel-tile--salt .wr-fuel-val{color:#c4b5fd;}'
  + '.wr-fuel-tile--food .wr-fuel-val{color:#fcd34d;}'
  + '.wr-fuel-tile--resupply .wr-fuel-val{color:#7dd3fc;}'
  + '.wr-fuel-tile--water .wr-fuel-ico{color:#67e8f9;}'
  + '.wr-fuel-tile--salt .wr-fuel-ico{color:#c4b5fd;}'
  + '.wr-fuel-tile--food .wr-fuel-ico{color:#fcd34d;}'
  + '.wr-fuel-tile--resupply .wr-fuel-ico{color:#7dd3fc;}'
  + '.wr-empty-cat{text-align:center;padding:10px;font-size:10px;color:var(--text-tertiary,#64748b);border:1px dashed var(--border-subtle,rgba(255,255,255,0.10));border-radius:8px;}';

var CSS = ''
    // Demo badge in the header: push it to the right edge, flush before the
    // WAM ⋯ trigger. The shared `.widget .w-h .wam-trigger` pushes the ⋯
    // right with margin-left:auto; to keep the badge directly to its left
    // instead of splitting the free space, the badge takes the auto margin
    // and the trigger that follows it gets a fixed gap (same pattern as the
    // `.widget .w-h .w-meta + .widget-actions` chrome).
    + '.hydration-tracker-widget .w-h .plugin-demo-badge{margin-left:auto}'
    + '.hydration-tracker-widget .w-h .plugin-demo-badge + .wam-trigger{margin-left:6px}'
    // The title mark and every icon slot on the card are STROKE drawings
    // (UL_ICONS, plus the local droplet/pack below), so each holder is a flex
    // box rather than a font-size on a glyph.
    + '.hydration-tracker-widget .w-h .w-emoji{display:inline-flex;align-items:center;font-size:16px;line-height:1;color:var(--accent,#06b6d4)}'
    + '.ht-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    // The row's own layout lives here, NOT on the mini-scoped rule: the
    // preview row's BOX (height, padding, flex, gap) is owned by _widgets.css,
    // so a `[data-widget-state="mini"] .ht-mini-preview{…gap:8px}` restated a
    // box property on the same element — the collapse guard in
    // src/styles/styles.tests.js catches it now. These declarations are what
    // the visible row renders either way (the shared global
    // `.widget-mini-preview{display:none!important}` is what keeps it off the
    // expanded card), so the mini rule below only has to show it.
    + '.ht-mini-preview{display:flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:8px}'
    + '.ht-mini-preview .mp-ico{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:rgba(6,182,212,0.14);box-shadow:inset 0 0 0 1px rgba(125,211,252,0.18);font-size:14px;line-height:1;color:var(--accent,#06b6d4)}'
    // Dashboard "Your scenario" badge — same right-aligned slot as the demo
    // pill (mirrors .plugin-demo-badge chrome) but informational (no click).
    + '.hydration-tracker-widget .w-h .ht-scenario-badge{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:99px;background:rgba(34,197,94,0.14);border:1px solid rgba(34,197,94,0.38);color:#6ee7b7;font-size:8.5px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;margin-left:auto;line-height:1.5;white-space:nowrap}'
    + '.hydration-tracker-widget .w-h .ht-scenario-badge + .wam-trigger{margin-left:6px}'
    + '.ht-mini-row{display:flex;align-items:center;gap:8px;min-width:0;overflow:hidden;white-space:nowrap}'
    // The collapsed headline is the VOLUME, in the same formatted pair the
    // orb prints. It used to be a bare percentage (`{n}%`) fed by the orb's
    // decorative fill level — the pace × 100, floored at 20 — so the loudest
    // number on the collapsed card measured nothing while reading as progress
    // against the plan (a 0.13 L/h pace showed "20%"). One real figure now,
    // and the line beside it says the pace it came from.
    + '.ht-mini-fig{display:inline-flex;align-items:baseline;gap:3px;font-family:var(--font-display,Sora,sans-serif);font-weight:850;font-size:20px;letter-spacing:-0.5px;color:var(--accent,#06b6d4);line-height:1;min-width:56px;font-variant-numeric:tabular-nums}'
    + '.ht-mini-fig-unit{font-size:11px;font-weight:800;color:var(--text-secondary,#94a3b8);letter-spacing:0}'
    // …and the NEEDED total beside it ("3,0 L / 4,3 L"), in the same tabular
    // figures the big number uses so the pair never shifts as it changes.
    + '.ht-mini-need{font-size:11px;font-weight:800;color:var(--text-secondary,#94a3b8);letter-spacing:0;white-space:nowrap}'
    // The badge is drawn only when the card is COLLAPSED: the open card states
    // the same fact in its own resupply row, and two badges for one shortage
    // would read as two shortages.
    + '.ht-mini-resupply{display:none}'
    + '[data-widget-state="mini"] .ht-mini-resupply{display:inline-flex;flex:0 0 auto;margin-top:0}'
    + '[data-widget-state="mini"] .ht-mini-resupply .ht-resupply-badge{margin-top:0}'
    + '.ht-mini-info{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}'
    + '[data-widget-state="mini"] .ht-mini-info{flex-direction:row;align-items:center;gap:8px;min-width:0;overflow:hidden}'
    + '.ht-mini-label{font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.3}'
    + '[data-widget-state="mini"] .ht-mini-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1 1 auto}'
    + '.ht-mini-sub{font-size:9px;color:var(--text-secondary,#94a3b8);font-weight:700;margin-top:0}'
    // The collapsed progress bar is GONE, with its shimmer: it was never on
    // screen in any state (the mini state hid it, and the expanded card hides
    // the whole preview), it drew the same unbacked fill the percentage above
    // did, and the shimmer existed only for the animation pass that switched
    // itself off on mount (`_wireMiniAnimations`).
    // Collapsed (mini) state — left-justified and only the crucial line
    // (the water figure + the pace it came from). The show/hide rules are
    // SLOT-scoped ([data-widget-state],
    // not .widget[data-widget-state]): the AT step layout stamps the slot
    // BEFORE the widget mounts and setWidgetState short-circuits on the
    // re-run (state unchanged), so the inner .widget wrapper never receives
    // the mirrored attribute — wrapper-scoped rules would hide BOTH the body
    // and the preview, leaving a blank mini card (AT mini-blank bug). Same
    // slot-scoped pattern as TripRoute / NearbyTrails / Alpine. The global
    // [data-widget-state=mini] rule forces the preview into a single nowrap
    // row, so the secondary nutrition line + progress bar are hidden instead
    // of being ellipsis-clipped (user request: "justify left, only crucial
    // info when condensed"). !important beats the global
    // .widget-mini-preview{display:none!important} hide rule when the slot is
    // collapsed, while expanded cards keep the preview hidden.
    + '[data-widget-state="mini"] .ht-mini-preview{display:flex!important}'
    + '[data-widget-state="mini"] .ht-mini-sub{display:none}'
    + '.widget-mini-preview .ht-body{display:none}'
    + '[data-widget-state="mini"] .ht-body{display:none!important}'
    // ── Compact visual summary ────────────────────────────────────────────
    // RE-LAID OUT 2026-11-20 (user request: "re layout the whole widget …
    // especially the CTAs and the fuel to carry … simplify it"). Before: a 96px
    // orb with a fuel block squeezed beside it, then FOUR full-width rows
    // stacked under it. Now: two EQUAL stat tiles (water, fuel), one caption
    // line, the two doorways side by side, and the facts beneath them. Same
    // hooks and data attributes — only the geometry and the surface changed.
    + '.ht-body{padding-top:4px;display:flex;flex-direction:column;gap:10px}'
    // THE TWO NUMBERS the card exists for, as peers. Fuel used to be a column
    // squeezed beside a big orb, which made the calorie figure look secondary
    // to the water even though both are what you carry.
    + '.ht-visual{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;align-items:stretch}'
    + '.ht-stat{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:11px 9px 10px;border-radius:16px;border:1px solid rgba(96,165,250,0.26);background:radial-gradient(120% 90% at 18% 0%,rgba(125,211,252,0.16),transparent 62%),linear-gradient(170deg,rgba(56,189,248,0.13),rgba(15,23,42,0.5) 70%);box-shadow:inset 0 1px 0 rgba(255,255,255,0.07),0 10px 24px rgba(2,8,23,0.28);min-width:0;overflow:hidden}'
    + '.ht-stat--fuel{border-color:rgba(16,185,129,0.28);background:radial-gradient(120% 90% at 18% 0%,rgba(110,231,183,0.15),transparent 62%),linear-gradient(170deg,rgba(16,185,129,0.13),rgba(15,23,42,0.5) 70%)}'
    + '.ht-stat-lbl{font-size:9px;font-weight:850;letter-spacing:0.85px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);text-align:center;line-height:1.2}'
    // The "to restock" pill under a carry label. It states a FACT about the
    // plan, so it is not a control: no press, no focus ring, amber only because
    // the same shortfall paints the warning line below the tiles.
    + '.ht-resupply-badge{display:inline-flex;align-items:center;gap:4px;margin-top:5px;padding:2px 7px;max-width:100%;border-radius:99px;background:rgba(251,191,36,0.13);border:1px solid rgba(251,191,36,0.3);color:#fde68a;font-size:9px;font-weight:800;line-height:1.25;letter-spacing:0.2px}'
    + '.ht-resupply-badge-ico{display:inline-flex;align-items:center;font-size:10px;flex-shrink:0}'
    + '.ht-resupply-badge-txt{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ht-water-orb{--ht-water-pct:85%;position:relative;width:72px;height:72px;border-radius:50%;display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:default;background:radial-gradient(circle at 32% 22%,rgba(255,255,255,0.32),transparent 18%),linear-gradient(145deg,rgba(96,165,250,0.26),rgba(14,116,144,0.22));border:1px solid rgba(125,211,252,0.5);box-shadow:inset 0 0 24px rgba(14,165,233,0.2),inset 0 -12px 22px rgba(2,8,23,0.35),0 12px 28px rgba(8,47,73,0.42);isolation:isolate;transition:transform .35s cubic-bezier(.22,1,.36,1),box-shadow .35s ease,border-color .35s ease}'
    + '.ht-water-orb::before{content:"";position:absolute;inset:6px;border-radius:50%;border:1px solid rgba(186,230,253,0.18);z-index:2;pointer-events:none;transition:border-color .35s ease}'
    + '.ht-water-fill{position:absolute;left:-12%;right:-12%;bottom:-22%;height:var(--ht-water-pct);border-radius:46% 54% 0 0/18% 18% 0 0;background:linear-gradient(180deg,rgba(56,189,248,0.82),rgba(14,116,144,0.94));box-shadow:0 -5px 18px rgba(56,189,248,0.25);z-index:1;animation:ht-water-rise 1.1s cubic-bezier(0.22,1,0.36,1) both;transition:height .5s cubic-bezier(.22,1,.36,1),transform .5s cubic-bezier(.22,1,.36,1)}'
    // Hover still makes the orb feel alive — gentle scale-up, the water rises,
    // the crest brightens and the number pops. Reduced-motion kills the wave.
    + '.ht-water-orb:hover{transform:scale(1.06);box-shadow:inset 0 0 26px rgba(56,189,248,0.32),0 10px 34px rgba(56,189,248,0.34);border-color:rgba(125,211,252,0.7)}'
    + '.ht-water-orb:hover::before{border-color:rgba(186,230,253,0.4)}'
    + '.ht-water-orb:hover .ht-water-fill{height:calc(var(--ht-water-pct) + 10%);transform:translateY(-5px)}'
    + '.ht-water-orb:hover .ht-water-fill::before{animation-duration:1.6s;height:18px;background:rgba(186,230,253,0.55)}'
    + '.ht-water-orb:hover .ht-water-content{transform:translateY(-2px);text-shadow:0 2px 10px rgba(7,10,19,0.6)}'
    + '.ht-water-fill::before{content:"";position:absolute;top:-7px;left:0;width:100%;height:14px;border-radius:50%;background:rgba(186,230,253,0.4);animation:ht-wave 2.8s ease-in-out infinite;transition:height .35s ease,background .35s ease}'
    + '.ht-water-content{position:relative;z-index:3;display:flex;flex-direction:column;align-items:center;gap:1px;color:#f0f9ff;text-shadow:0 2px 8px rgba(7,10,19,0.45);transition:transform .35s cubic-bezier(.22,1,.36,1),text-shadow .35s ease}'
    // The figure and its unit share ONE baseline row — a volume is one number,
    // not a number above a letter.
    + '.ht-water-fig{display:inline-flex;align-items:baseline;gap:2px;line-height:1}'
    // Carry / needed, quiet and small: a fact about the trip, under the figure
    // it qualifies.
    + '.ht-water-pair{font-family:Inter,system-ui,sans-serif;font-size:8.5px;font-weight:850;letter-spacing:0.2px;color:#bae6fd;opacity:0.92;white-space:nowrap;font-variant-numeric:tabular-nums}'
    + '.ht-amt{font-family:Sora,sans-serif;font-weight:850;font-size:22px;line-height:0.95;letter-spacing:-0.7px;font-variant-numeric:tabular-nums}'
    + '.ht-unit{font-size:11px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;opacity:0.86}'
    // FUEL: the number, its unit and the word that places it (total vs per day).
    // No bar and no gauge — the figure is stated, not measured against a scale
    // the plan never modelled.
    + '.ht-fuel{display:flex;flex-direction:column;align-items:center;gap:1px;min-width:0}'
    + '.ht-fuel-icon{display:inline-flex;align-items:center;font-size:17px;line-height:1;color:var(--success,#10b981)}'
    + '.ht-fuel-value{font-family:Sora,sans-serif;font-size:23px;line-height:1.05;color:var(--text-primary,#f8fafc);letter-spacing:-0.5px;white-space:nowrap;font-variant-numeric:tabular-nums}'
    + '.ht-fuel-unit{font-family:Inter,system-ui,sans-serif;font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);letter-spacing:0.6px;text-transform:uppercase;margin-left:3px}'
    + '.ht-fuel-caption{font-size:8.5px;color:var(--text-tertiary,#64748b);font-weight:850;letter-spacing:0.85px;text-transform:uppercase}'
    + '.ht-fuel-kg{align-self:center;margin-top:1px;padding:2px 9px;border-radius:999px;background:rgba(16,185,129,0.13);border:1px solid rgba(16,185,129,0.3);font-family:Inter,system-ui,sans-serif;font-size:10px;font-weight:800;color:#a7f3d0;letter-spacing:0.2px;white-space:nowrap;font-variant-numeric:tabular-nums}'
    // The scenario line is a CAPTION, not a control: it names the activity,
    // duration and pace the two numbers were computed from.
    // THE TWO DOORWAYS, SIDE BY SIDE. They were four full-width rows sharing a
    // box; the pack and the meal plan are peers (both are "the plan, made
    // real"), so they get one row of equal cards. `grid-auto-flow: column`
    // means a card on its own (the dashboard has no pack line) still spans the
    // row instead of sitting in half of it.
    + '.ht-actions{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:8px}'
    + '.ht-meals,.htw-consumption-row{display:flex;align-items:center;gap:9px;width:100%;margin-top:0;padding:10px 11px;border-radius:13px;border:1px solid rgba(255,255,255,0.08);background:linear-gradient(180deg,rgba(255,255,255,0.055),rgba(255,255,255,0.015));color:var(--text-secondary,#94a3b8);font:750 10.5px/1.35 Inter,system-ui,sans-serif;text-align:left}'
    + '.ht-meals-ico,.htw-consume-ico{display:inline-flex;align-items:center;justify-content:center;flex:0 0 26px;width:26px;height:26px;border-radius:9px;background:rgba(255,255,255,0.07);box-shadow:inset 0 0 0 1px rgba(255,255,255,0.06);font-size:14px;line-height:1}'
    + '.ht-actions .ht-meals{min-height:52px;align-items:center}'
    + '.ht-meals-txt{min-width:0;flex:1;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}'
    + '.ht-meals{cursor:pointer;transition:background .15s ease,border-color .15s ease,transform .15s ease}'
    + '.ht-meals:hover{transform:translateY(-1px)}'
    + '.ht-meals-chev{flex:0 0 auto;align-self:center;font-size:14px;line-height:1;opacity:.55;transition:transform .15s ease,opacity .15s ease}'
    + '.ht-meals:hover .ht-meals-chev{transform:translateX(2px);opacity:1}'
    + '.ht-meals:hover{background:rgba(251,146,60,0.1);border-color:rgba(251,146,60,0.36)}'
    + '.ht-meals:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.ht-meals-ico{background:rgba(251,146,60,0.15);box-shadow:inset 0 0 0 1px rgba(253,186,116,0.22);color:#fdba74}'

    + '.ht-meals.is-planned .ht-meals-ico{background:rgba(16,185,129,0.2);box-shadow:inset 0 0 0 1px rgba(110,231,183,0.28);color:#a7f3d0}'
    + '.ht-meals.is-shopping .ht-meals-ico,.ht-meals.is-empty .ht-meals-ico{background:rgba(245,158,11,0.2);box-shadow:inset 0 0 0 1px rgba(252,211,77,0.28);color:#fcd34d}'

    + '.ht-meals.is-planned{background:rgba(16,185,129,0.09);border-color:rgba(16,185,129,0.34);color:#6ee7b7}'
    // `is-shopping`: planned, ingredients still to buy — amber, not green.
    + '.ht-meals.is-empty,.ht-meals.is-shopping{background:rgba(245,158,11,0.09);border-color:rgba(245,158,11,0.32);color:#fcd34d}'
    + '@media (pointer:coarse){.ht-meals,.htw-consumption-row{min-height:44px}}'
    // READINESS — the facts a trip is packed and shopped against (user request
    // 2026-11-20): quiet pills under the doorways.
    + '.ht-ready{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:0}'
    + '.ht-ready-fact{display:inline-flex;align-items:center;gap:5px;min-height:24px;padding:2px 9px;border-radius:999px;border:1px solid rgba(255,255,255,0.09);background:rgba(255,255,255,0.03);font-size:9.5px;font-weight:800;color:var(--text-secondary,#94a3b8)}'
    // The consumption line stays a FACT (no chevron, no hover); the ACTIVE-TRIP
    // count is the card's On-trail door, so only it leans in.
    + '.htw-consumption-row{cursor:default}'
    + '.htw-consumption-row--log{cursor:pointer;transition:background .15s ease,border-color .15s ease}'
    + '.htw-consumption-row--log:hover{background:rgba(56,189,248,0.1);border-color:rgba(56,189,248,0.35)}'
    + '.htw-consumption-row--log:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.htw-consume-chev{flex:0 0 auto;font-size:13px;line-height:1;opacity:.7;transition:transform .15s ease,opacity .15s ease}'
    + '.htw-consumption-row--log:hover .htw-consume-chev{transform:translateX(2px);opacity:1}'
    + '.htw-consumption-row--summary{background:rgba(16,185,129,0.09);border-color:rgba(16,185,129,0.34);color:#6ee7b7}'
    + '.htw-consume-count{min-width:0;flex:1}'
    + '.htw-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:99px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.08);color:var(--text-tertiary,#64748b);font:700 9px/1.3 Inter,system-ui,sans-serif;text-transform:uppercase;letter-spacing:0.4px}'
    + '.htw-chip--target{background:rgba(56,189,248,0.08);border-color:rgba(56,189,248,0.2);color:#7dd3fc}'
    + '.htw-btn--quiet{display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:6px;background:none;border:1px solid rgba(255,255,255,0.12);color:var(--accent,#06b6d4);font:700 9px/1.3 Inter,system-ui,sans-serif;cursor:pointer;transition:background .15s ease,border-color .15s ease}'
    + '.htw-btn--quiet:hover{background:rgba(56,189,248,0.1);border-color:rgba(56,189,248,0.35)}'
    + '.htw-btn--quiet:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.htw-btn-ico{font-size:11px;line-height:1;flex:0 0 auto}'
    + '.htw-btn-txt{min-width:0}'
    // ── ON TRAIL ─────────────────────────────────────────────────────────
    // A started trip is a different question from a briefing. The carry tiles
    // and the pack/meal doorways state what was PACKED; on trail the walker
    // needs what is NEXT, what is LEFT, and when to restock (user request
    // 2026-11-25). Same data owners as the timeline and the On-trail dialog.
    + '.ht-trail{display:flex;flex-direction:column;gap:9px}'
    // THE SUPPLY METER (user request 2026-12-02): the card used to state "what
    // is left" in a line beside the advice and send the walker to a separate
    // planner for the portion. The bar IS the pack — the track is what is
    // carried, the fill is what is left, the hatched slice is the part the press
    // would take — so the question and its supply are one object.
    + '.ht-next-meter{display:block;margin:4px 0 1px}'
    + '.ht-meter{position:relative;display:block;height:7px;border-radius:999px;overflow:hidden;background:rgba(255,255,255,.10);box-shadow:inset 0 1px 2px rgba(0,0,0,.35)}'
    + '.ht-meter-fill{position:absolute;top:0;bottom:0;left:0;border-radius:inherit;background:linear-gradient(90deg,rgba(6,182,212,.9),rgba(34,211,238,.95));transition:width .25s ease}'
    + '.ht-next--food .ht-meter-fill{background:linear-gradient(90deg,rgba(245,158,11,.9),rgba(251,191,36,.95))}'
    + '.ht-meter-ask{position:absolute;top:0;bottom:0;border-radius:inherit;background:repeating-linear-gradient(135deg,rgba(248,250,252,.92) 0 3px,rgba(248,250,252,.35) 3px 6px)}'
    // A hovered/focused amount PREVIEWS the drop: the fill becomes what would be
    // left and the hatched "next" slice steps aside (user request 2026-12-04).
    // !important overrides the inline default width on .ht-meter-fill.
    + '.ht-meter.is-preview .ht-meter-fill{width:var(--ht-preview-w,0%) !important}'
    + '.ht-meter.is-preview .ht-meter-ask{display:none}'
    + '.ht-meter--low .ht-meter-fill{background:linear-gradient(90deg,rgba(248,113,113,.9),rgba(252,165,165,.95))}'
    + '.ht-meter-cap{display:flex;justify-content:space-between;gap:8px;font-size:9.5px;font-weight:750;color:var(--text-secondary,#94a3b8);font-variant-numeric:tabular-nums}'
    // THE TABS AS MARKS (user request 2026-12-14): one pip per tablet the plan
    // carries, filled for the ones already taken. A discrete supply is not a
    // tank — an even bar would read as "70% of the water" — so each tablet has
    // its own mark and the count is legible without arithmetic.
    + '.ht-pips{display:flex;gap:3px;align-items:center;margin:2px 0 1px}'
    + '.ht-pip{flex:1 1 0;min-width:6px;height:5px;border-radius:999px;background:rgba(255,255,255,.14);transition:background .2s ease}'
    + '.ht-pip.is-on{background:linear-gradient(90deg,#22d3ee,#67e8f9)}'
    // The mark a press would take, dimmed while the pointer is on the card (user
    // request 2026-12-14). Declared AFTER `.is-on` so it wins on the same weight.
    + '.ht-pip.is-preview-off{background:rgba(255,255,255,.14);box-shadow:inset 0 0 0 1px rgba(255,255,255,.18)}'
    + '@media (prefers-reduced-motion:reduce){.ht-pip{transition:none}}'
    + '.ht-next-low{display:block;margin-top:3px;font-size:9.5px;font-weight:800;line-height:1.35;color:#fca5a5}'
    + '.ht-next-low--stop{color:#fcd34d}'
    + '@media (prefers-reduced-motion:reduce){.ht-meter-fill{transition:none}}'
    + '.ht-next-stack{display:flex;flex-direction:column;gap:8px}'
    + '.ht-next{display:flex;flex-wrap:wrap;align-items:stretch;gap:6px;border-radius:12px;border:1px solid rgba(6,182,212,.32);background:linear-gradient(135deg,rgba(6,182,212,.14),rgba(15,23,42,.35));overflow:hidden}'
    + '.ht-next--food{border-color:rgba(245,158,11,.32);background:linear-gradient(135deg,rgba(245,158,11,.13),rgba(15,23,42,.35))}'
    + '.ht-next-main{display:flex;align-items:center;gap:10px;flex:1 1 auto;min-width:0;min-height:56px;padding:9px 11px;margin:0;border:0;background:none;color:var(--text-primary,#f8fafc);font-family:inherit;text-align:left;cursor:pointer}'
    + '.ht-next-main:hover{background:rgba(255,255,255,.05)}'
    + '.ht-next-main:focus-visible,.ht-quick-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-2px}'
    + '.ht-next-ico{display:inline-flex;align-items:center;justify-content:center;flex:0 0 30px;width:30px;height:30px;border-radius:9px;background:rgba(6,182,212,.18);color:#fff;font-size:15px;line-height:1}'
    + '.ht-next--food .ht-next-ico{background:rgba(245,158,11,.18)}'
    + '.ht-next-body{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}'
    + '.ht-next-kicker{font-size:8.5px;font-weight:850;letter-spacing:.55px;text-transform:uppercase;color:var(--text-secondary,#94a3b8)}'
    + '.ht-next-title{font-family:Sora,sans-serif;font-size:12.5px;font-weight:850;line-height:1.25;color:var(--text-primary,#f8fafc);overflow-wrap:anywhere}'
    // The kicker and the clock share ONE line (user request 2026-12-04: "a bit
    // more condensed"): "Next water … in 18 min · 20:50" was two lines stating
    // two facts about the same moment.
    + '.ht-next-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0}'
    + '.ht-next-when{font-size:9.5px;font-weight:800;color:var(--text-secondary,#94a3b8);font-variant-numeric:tabular-nums;white-space:nowrap}'
    // NO `.ht-next-act`: the card carries no "Log" word (user request
    // 2026-12-14). The whole surface is the press.
    // TAKE BACK A DRINK THAT IS ALREADY LOGGED (user request 2026-12-04: "if
    // logged water add a little stroke svg undo cta"): one 44px stroke-arrow
    // beside the Log chip, so a mis-tapped drink is one press away from undone
    // without opening the amounts menu to find the undo row in it.
    + '.ht-next-undo{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;align-self:center;width:44px;height:44px;margin:0 8px 0 0;padding:0;border-radius:10px;border:1px solid rgba(248,113,113,.42);background:rgba(248,113,113,.1);color:#fca5a5;cursor:pointer}'
    // The meal's recipe, beside its Log: a 44px press with one stroke icon and
    // its word, so the row states both choices in one line (user request
    // 2026-12-12).
    + '.ht-next-steps{display:inline-flex;align-items:center;justify-content:center;gap:4px;flex:0 0 auto;align-self:center;min-height:44px;margin:0 8px 0 0;padding:0 10px;border-radius:10px;border:1px solid rgba(245,158,11,.4);background:rgba(245,158,11,.1);color:#fde68a;font:800 11px/1.2 Inter,system-ui,sans-serif;cursor:pointer}'
    + '.ht-next-steps:hover{background:rgba(245,158,11,.18);border-color:rgba(245,158,11,.6)}'
    + '.ht-next-steps:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.ht-next-steps-txt{font-size:11px;letter-spacing:.2px}'
    + '.ht-next-undo:hover{background:rgba(248,113,113,.2);border-color:rgba(248,113,113,.72)}'
    + '.ht-next-undo:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.ht-next-undo .ul-ico-svg{width:16px;height:16px}'

    // ── A drink in ONE press: the small door under the card's own Log ────
    // User request 2026-12-03: "allow me to consume the water directly …
    // a small CTA that tapping there shows a quick menu with the
    // recommended consumption but also some other alternatives, the user taps
    // and it logs directly". The menu is the recommendation first, then the
    // sizes a day really drinks; each row IS the log, not a step towards it.
    // THE AMOUNTS DOOR IS A CARET BESIDE THE ROW now: the row press IS the log,
    // so a full-width "Drank 400 ml" button stated the same amount a second time
    // and left two CTAs that both read as "log" (user request 2026-12-04).
    // `display:contents` makes the caret and its menu flex items of the card, so
    // the menu spans the full width in flow (the card clips its own overflow).
    + '.ht-quick-wrap{display:contents}'
    + '.ht-quick-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;flex:0 0 auto;min-width:44px;min-height:44px;margin:0 8px 0 0;align-self:center;padding:0 8px;border-radius:10px;border:1px dashed rgba(6,182,212,.45);background:rgba(6,182,212,.08);color:#fff;font:800 11px/1.2 Inter,system-ui,sans-serif;cursor:pointer}'
    + '.ht-quick-btn svg{width:16px;height:16px}'
    + '.ht-quick-btn--food{border-color:rgba(245,158,11,.45);background:rgba(245,158,11,.10);color:#fff}'
    + '.ht-quick-btn:hover{background:rgba(6,182,212,.16);border-color:rgba(6,182,212,.7)}'
    + '.ht-quick-btn[aria-expanded="true"]{border-style:solid;background:rgba(6,182,212,.18)}'
    + '.ht-quick-caret{font-size:10px;opacity:.8}'
    + '.ht-quick-menu{display:grid;grid-template-columns:1fr 1fr;gap:6px;flex:1 0 100%;margin:0 8px 8px}'
    + '.ht-steps-ico{display:inline-flex;align-items:center;margin-right:4px}'
    + '.ht-steps-ico .ul-ico-svg{width:13px;height:13px}'
    + '.ht-quick-menu[hidden]{display:none}'
    + '.ht-quick-item{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:44px;padding:6px 10px;border-radius:10px;border:1px solid rgba(6,182,212,.3);background:rgba(2,6,23,.5);color:#e0f2fe;font:800 12px/1.2 Inter,system-ui,sans-serif;cursor:pointer}'
    + '.ht-quick-item:hover{background:rgba(6,182,212,.18);border-color:rgba(6,182,212,.6)}'
    + '.ht-quick-item-num{font-variant-numeric:tabular-nums}'
    + '.ht-quick-item-tag{font-size:8px;font-weight:850;letter-spacing:.5px;text-transform:uppercase;color:#67e8f9}'
    + '.ht-quick-item--more{grid-column:1 / -1;justify-content:center;border-style:dashed;color:#bae6fd}'
    + '.ht-quick-item--undo{grid-column:1 / -1;justify-content:center;color:#fca5a5;border-color:rgba(248,113,113,.4);background:rgba(248,113,113,.08)}'
    + '.ht-quick-item--undo:hover{background:rgba(248,113,113,.16);border-color:rgba(248,113,113,.65)}'
    + '.ht-quick-btn:focus-visible,.ht-quick-item:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '@keyframes ht-water-rise{from{height:0;transform:translateY(10px)}to{height:var(--ht-water-pct);transform:translateY(0)}}'
    + '@keyframes ht-wave{0%,100%{transform:translateX(-3%)}50%{transform:translateX(3%)}}'
    + '@media (max-width:360px){.ht-visual{gap:8px}.ht-stat{padding:12px 7px 10px}.ht-water-orb{width:72px;height:72px}.ht-amt{font-size:19px}.ht-fuel-value{font-size:20px}.ht-meals{font-size:10px;padding:9px 9px}.ht-meals-ico{flex:0 0 22px;width:22px;height:22px;border-radius:8px}}'
    + '@media (prefers-reduced-motion:reduce){.ht-water-fill,.ht-water-fill::before{animation:none!important}.ht-water-fill{height:var(--ht-water-pct)}.ht-meals-chev,.ht-meals:hover{transition:none;transform:none}}';

  // Canonical escape helper (matches the sibling widgets' module-scope
  // `_esc` pattern — the widget interpolates user/draft-derived strings
  // into innerHTML at the output boundary, so escaping is mandatory).
  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Stroke marks for this card. UL_ICONS owns the shared set; the droplet and
  // the pack are local because the registry deliberately has no backpack mark
  // (its old one read as a clipboard). Every icon position here is a stroke
  // drawing — none may fall back to a platform emoji.
  var HT_ICONS = {
    droplet: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.5s6 6.4 6 10.3A6 6 0 0 1 6 13.8c0-3.9 6-10.3 6-10.3z"></path></svg>',
    pack: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 7V5a4 4 0 0 1 8 0v2"></path><rect x="5" y="7" width="14" height="13" rx="3"></rect><path d="M9 12h6"></path><path d="M9 16h4"></path></svg>'
  };

  function _ico(key) {
    if (key === 'svgDroplet') return HT_ICONS.droplet;
    if (key === 'svgPack') return HT_ICONS.pack;
    try {
      var U = (typeof window !== 'undefined') ? window.UL_ICONS : null;
      if (U && U[key]) return U[key];
    } catch (_) {}
    return '';
  }

  function _fmtNum(n) {
    if (n == null || isNaN(n)) return '--';
    return String(n);
  }

  /**
   * A water VOLUME split into { amount, unit } so the orb's own markup (a big
   * number with a small unit beside it) keeps its shape while the numbers follow
   * the user's unit preference.
   *
   * The widget hardcoded "L" beside a bare litre figure, which is meaningless to
   * a US hiker — and the plan/rate lines said "L/h" for the same reason. Values
   * are litres here, so `Units.formatVolume` gets `inLitres`.
   *
   * Falls back to the historical `{ amount: <litres>, unit: 'L' }` when
   * `window.Units` has not loaded (partial boot, Node suites): the card degrades
   * to the units it always showed, never to a missing value.
   */
  function _volumeParts(litres) {
    var n = Number(litres);
    if (n == null || !isFinite(n)) return { amount: '--', unit: 'L' };
    var U = (typeof window !== 'undefined') ? window.Units : null;
    if (U && typeof U.formatVolume === 'function') {
      try {
        return {
          amount: U.formatVolume(n, { inLitres: true, noUnit: true }),
          unit: U.formatVolume(n, { inLitres: true }).replace(/^[\d.,\s]+/, '').trim() || 'L',
        };
      } catch (_) { /* fall through to the historical pair */ }
    }
    return { amount: _fmtNum(Math.round(n * 10) / 10), unit: 'L' };
  }

  /**
   * A PACE (litres per hour) as text, through the same formatter the volumes
   * use — with the same precision rules (two decimals under a litre, one
   * above) and the same locale decimal separator.
   *
   * The card printed its litres formatted and its rate raw (`toFixed(2)`), so
   * one line read "0,50 L · 0.13 L/h" in a comma-decimal locale: two numbers,
   * two styles, one sentence. The rate is a volume per hour, not a volume, so
   * it is built from the formatter's parts rather than from `formatVolume`'s
   * one-string output (which would end in "L" — a different unit).
   */
  function _rateText(rate) {
    var n = Number(rate);
    if (!isFinite(n) || n <= 0) return '--';
    var U = (typeof window !== 'undefined') ? window.Units : null;
    if (U && typeof U.formatVolume === 'function') {
      try {
        var amount = U.formatVolume(n, { inLitres: true, noUnit: true, decimals: 2 });
        var unit = U.formatVolume(n, { inLitres: true }).replace(/^[\d.,\s]+/, '').trim() || 'L';
        if (amount) return amount + ' ' + unit + '/h';
      } catch (_) { /* fall through to the fixed pair */ }
    }
    // No formatter (partial boot, Node suites): two decimals, which is the
    // pace's own precision. A pace is not a volume, so it must not inherit the
    // volume fallback's rounding to a tenth (0.42 L/h became "0.4 L/h").
    return n.toFixed(2) + ' L/h';
  }

  /** A volume as ONE string (for a title / aria-label). */
  function _volumeText(litres) {
    var n = Number(litres);
    var U = (typeof window !== 'undefined') ? window.Units : null;
    if (U && typeof U.formatVolume === 'function') {
      try { return U.formatVolume(n, { inLitres: true }); } catch (_) { /* fall through */ }
    }
    return _fmtNum(Math.round(n * 10) / 10) + ' L';
  }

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

  // Canonical trip-draft key — resolved through the ONE seam (tdDraftKey).
  // D32: never hardcode the draft key on a new read.
  function readTripDraft() {
    try {
      var dsKey = (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : (window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft');
      var raw = window.localStorage && window.localStorage.getItem(dsKey);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  // Inline flat-key i18n (AGENTS.md §5.5): `window.i18nDict` entries are
  // `{ en, es }` objects; falls back to the English string when the key or
  // locale is absent (same pattern as the full planner's `_t`).
  function _t(key, fallback) {
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') {
        var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
        return entry[locale] || entry.en || fallback || key;
      }
    } catch (_) {}
    return fallback || key;
  }

  // Mirrors the full planner's `_inActiveTrip`: shell mode 'deployed' (or
  // the localStorage mode key before globalShellMode is wired).
  function _inActiveTrip() {
    try {
      if (typeof window !== 'undefined' && window.globalShellMode && window.globalShellMode.currentMode) {
        return window.globalShellMode.currentMode === 'deployed';
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem('td_shell_mode') === 'deployed';
      }
    } catch (_) {}
    return false;
  }

  // Has the trip actually STARTED? The shell's mode says which screen is up, not
  // whether the user deployed — a card in deployed mode with no start recorded
  // must not offer on-trail logging (user request: "if trip hasn't started yet
  // we cannot log anything"). Treat as started only when the trip state or an
  // explicit start stamp says so; deployment alone is not a start.
  function _tripHasStarted() {
    try {
      if (typeof window === 'undefined') return false;
      if (typeof window.atDeriveTripState === 'function') {
        if (window.atDeriveTripState() === 'active') return true;
      }
      if (window.localStorage) {
        var raw = window.localStorage.getItem('td_active_trip_confirm_state');
        if (raw) {
          var st = JSON.parse(raw);
          if (st && st.tripState === 'active') return true;
          if (st && st.startedAt) return true;
        }
      }
    } catch (_) {}
    return false;
  }

  // The trip's temperature, in °C, as a NUMBER this card can threshold on.
  //
  // This used to be a private second copy of the planner's resolver, and the
  // two disagreed twice: the copy always honoured the draft's temperature
  // picker (the planner skips it in Active Trip mode), and it answered "no
  // weather anywhere" with a hard-coded 20 °C while the planner used the mild
  // band's 22. So a trip with no weather produced two different environment
  // multipliers — and this card is required to state the SAME number as the
  // full planner and the Gear Pack's Water Carry row.
  //
  // One owner now (HydrationScenario.resolveTripTempC), which also means this
  // card inherits the trip's worst hour across the route rather than the
  // origin's temperature right now. DEFAULT_TRIP_TEMP_C is that owner's
  // "nothing stated" value — not a second opinion.
  function _resolveWeatherTemp(draft) {
    var t = resolveTripTempC(draft || {});
    return (typeof t === 'number' && isFinite(t)) ? t : DEFAULT_TRIP_TEMP_C;
  }

  function _isDemoMode() {
    try {
      if (typeof window !== 'undefined' && window.WeatherDemoState &&
          typeof window.WeatherDemoState.isWeatherDemo === 'function') {
        return window.WeatherDemoState.isWeatherDemo();
      }
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        return !!(st && (st.available === false || st.demo === true));
      }
    } catch (_) {}
    return false;
  }

  // Canonical demo badge (Alpine/Forecast/GearPack parity — user request):
  // NO inline onclick — role=button + tabindex and the widget's delegated
  // click/keydown handler opens the shared DemoDataDialog explainer whose
  // "Add API key" action deep-links to the OpenWeather key config.
  function _demoBadgeHtml() {
    if (!_isDemoMode()) return '';
    return '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"' +
      ' aria-label="' + _esc(_t('widget.forecastFull.demoAria', 'DEMO — add API key')) + '"' +
      ' title="' + _esc(_t('widget.forecastFull.demoTitle', 'Weather API key required for live data — showing demo data. Click to manage API keys')) + '">' +
      '<span class="plugin-demo-badge-icon" aria-hidden="true">' + _ico('svgAlert') + '</span> ' + _esc(_t('widget.forecast.demo.badge', 'DEMO')) + '</span>';
  }

  // Informational dashboard pill (user request): when the compact widget
  // reflects a persisted dashboard mock scenario, the header badge says
  // "Your scenario" instead of the weather demo-data pill — the numbers come
  // from the user's own sandbox settings, not from a demo provider. Opens
  // nothing (informational); tooltip points at the full planner.
  function _scenarioBadgeHtml() {
    return '<span class="ht-scenario-badge" role="img"' +
      ' aria-label="' + _esc(_t('widget.hydration.yourScenarioBadgeAria', 'Your scenario — customize it in the full planner')) + '"' +
      ' title="' + _esc(_t('widget.hydration.yourScenarioBadgeTitle', 'Custom scenario from the Hydration & Nutrition planner')) + '">' +
      '<span aria-hidden="true">' + _ico('svgSparkle') + '</span> ' + _esc(_t('widget.hydration.yourScenario', 'Your scenario')) + '</span>';
  }

  function _openDemoDialog() {
    if (typeof window === 'undefined') return;
    if (typeof window.DemoDataDialog === 'object' && typeof window.DemoDataDialog.open === 'function') {
      try {
        window.DemoDataDialog.open({
          providerKey: 'openweather',
          icon: '💧',
          accent: '#38bdf8',
          accent2: '#0e7490',
          accentSoft: 'rgba(56,189,248,0.14)',
          accentBorder: 'rgba(56,189,248,0.4)',
          titleKey: 'widget.demoData.dialog.title',
          titleFallback: 'Demo data',
          bodyKey: 'widget.demoData.dialog.body',
          bodyFallback: 'This is a preview, not live data, because an API key isn\u2019t connected yet. Add your free key to unlock real conditions at your destination.',
          actionKey: 'widget.demoData.dialog.action.apiKey',
          actionFallback: 'Add API key',
          dismissKey: 'widget.demoData.dialog.dismiss',
          dismissFallback: 'Maybe later'
        });
        return;
      } catch (_) { /* fall through */ }
    }
    if (typeof window !== 'undefined' && window.DemoDataDialog &&
        typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      try { window.DemoDataDialog.openApiKeyConfig('openweather'); } catch (_) {}
    }
  }

  function _getEnvMultiplier(tempC) {
    if (tempC >= 35) return 1.5;
    if (tempC >= 28) return 1.3;
    if (tempC > 25) return 1.1;
    if (tempC < 5) return 0.9;
    return 1.0;
  }

  function getHydrationData(draft) {
    draft = draft || {};
    // The trip's ONE shared effort grade (js/services/EffortGrade.mjs) — this
    // read used to be `draft.intensity || 'mod'`, so a run whose mirror was
    // never written was watered as a moderate hike, and a stale mirror
    // over-watered the activity that replaced it.
    var intensity = effortGrade(draft);
    var activity = draft.activity || 'Hiking';
    var crew = draft.crew || 'Solo';
    var tempC = _resolveWeatherTemp(draft);
    var envMult = _getEnvMultiplier(tempC);

    var baseWater;
    if (intensity === 'low') baseWater = 2.5;
    else if (intensity === 'high') baseWater = 5.5;
    else baseWater = 3.5;
    if (activity === 'Hiking' || activity === 'hike') baseWater += 0.5;
    if (crew === 'Solo' || crew === 'solo') baseWater *= 0.85;

    var water = Math.round(baseWater * envMult * 10) / 10;
    var rate = (water / 12).toFixed(2);
    var baseLytes = intensity === 'high' ? 10 : (intensity === 'mod' ? 7 : 4);
    var lytes = envMult >= 1.3 ? baseLytes + 3 : (envMult >= 1.1 ? baseLytes + 1 : baseLytes);
    var sources = 'Streams, lakes';

    var hasExplicitWeather = (typeof draft.tempC === 'number') || (typeof draft.temperature !== 'undefined') ||
      (typeof window !== 'undefined' && !!(window.__tdWeatherService || window.lastApiResult));
    var label;
    if (hasExplicitWeather && tempC >= 35) {
      label = _t('widget.hydration.label.heatWarning', 'Heat warning') + ' · ' + Math.round(tempC) + '°C';
    } else if (hasExplicitWeather && tempC >= 28) {
      label = _t('widget.hydration.label.heatAdvisory', 'Heat advisory') + ' · ' + Math.round(tempC) + '°C';
    } else if (hasExplicitWeather && tempC > 25) {
      label = _t('widget.hydration.label.warmWeather', 'Warm weather') + ' · ' + Math.round(tempC) + '°C';
    } else if (hasExplicitWeather && tempC <= 5) {
      label = _t('widget.hydration.label.coldWeather', 'Cold weather') + ' · ' + Math.round(tempC) + '°C';
    } else {
      label = intensity === 'high' ? _t('widget.hydration.label.highExertion', 'High exertion') : (intensity === 'low' ? _t('widget.hydration.label.mildActivity', 'Mild activity') : _t('widget.hydration.label.moderateActivity', 'Moderate activity'));
    }
    // `vol` / `volText` are the SAME litres through the ONE unit formatter
    // (the scenario branch above adds them too) — both paths feed one orb.
    return {
      water: water,
      vol: _volumeParts(water),
      volText: _volumeText(water),
      rate: rate, lytes: lytes, sources: sources, label: label, tempC: tempC, envMult: envMult,
    };
  }

  // Nutrition heuristic — mirrors the hydration model so the widget can
  // present water + fuel side by side from the same trip draft.
  function getNutritionData(draft, hData) {
    draft = draft || {};
    var intensity = effortGrade(draft);   // the shared grade — same read as the hydration model above
    var activity = draft.activity || 'Hiking';
    var crew = draft.crew || 'Solo';
    var tempC = (hData && typeof hData.tempC === 'number') ? hData.tempC : _resolveWeatherTemp(draft);
    var baseCals;
    if (intensity === 'low') baseCals = 2200;
    else if (intensity === 'high') baseCals = 3600;
    else baseCals = 2800;
    if (activity === 'Hiking' || activity === 'hike') baseCals += 400;
    if (crew === 'Solo' || crew === 'solo') baseCals = Math.round(baseCals * 0.9);
    if (tempC < 5) baseCals = Math.round(baseCals * 1.1);
    else if (tempC >= 32) baseCals = Math.round(baseCals * 1.05);

    // Round to the nearest 50 kcal for a stable display value.
    var cals = Math.round(baseCals / 50) * 50;
    // ~4000 kcal/kg of packed food (nutrition-config consumables.kcalPerKg).
    var foodKg = Math.round((cals / 4000) * 100) / 100;
    // No protein: the plan never modelled it. This file derived 15% of the
    // calorie figure and printed it as the trip's requirement (user report
    // 2026-11-20: "remove the made up protein row").
    return { cals: cals, foodKg: foodKg };
  }

  // Active-trip scenario data (user request: the AT compact card must say
  // the SAME number as the full planner + the Gear Pack's Water Carry row —
  // the card showed the generic 3.4 L daily heuristic while the planner
  // said 0.7 L trip total). Uses the shared HydrationScenarioCalculator
  // bridge (same math the full planner and the pack run) and labels the
  // result explicitly: total to carry + per-hour pace.
  // The water and tabs the user CHOSE to carry, when they stepped the plan's
  // own figures (+/− on Water Carry / electrolytes).
  //
  // The card used to state the engine's recommendation and nothing else, so a
  // reader who had raised Water Carry to 1.0 L in the planner still saw the
  // engine's 0.7 L on the collapsed card (user report 2026-11: "here … still
  // shows the old values"). The stepped amounts are persisted per trip under
  // `td_hnp_plan_adjust`, whose ONLY writer is the planner and which is keyed by
  // the same trip bucket its picks use — so this reads that record rather than
  // keeping a second copy of the number. `null` means the plan's figure stands.
  // ONE reader of the stepped amounts: the service's own (see
  // `HydrationScenario.readPlanAdjust`), which is also what `tripPlanResult`
  // applies — so this card and the pack state one figure whether the planner is
  // open or closed. A private copy here is how the pack came to draw 4.4 L
  // beside this card's 1,1 L (user report 2026-11-22).
  function _readPlanAdjust(draft) {
    try { return readPlanAdjust(draft); } catch (_) { return { water: null, tabs: null, petWater: null, petFood: null }; }
  }

  function _scenarioData(scen, div, adj) {
    var d = Math.max(1, Number(div) || 1);
    // The user's stepped amount REPLACES the engine's figure (it is the trip's
    // plan row, the number the Gear Pack and the planner both draw), so the
    // card cannot state a volume the plan itself has already moved past.
    // WITHOUT a stepped amount the card states what the BAG HOLDS on its
    // heaviest leg, not the trip's whole need: over a carry cap the plan packs
    // the cap and gathers the rest, so "Water to carry 5.0 L" beside a row
    // saying "pack 3 L · gather 2 L" was the card disagreeing with the plan it
    // sits above (user report 2026-12-11: "we only carry 3 L. not 3.8 L. 3.8 L
    // is the total planned water"). The packed figure comes from the engine
    // that split the legs (`resupply.waterPackedL`); a payload that predates
    // it still reads its own total.
    var packedWater = (scen && scen.resupply) ? Number(scen.resupply.waterPackedL) : NaN;
    var planWater = (adj && adj.water != null)
      ? adj.water
      : ((isFinite(packedWater) && packedWater > 0) ? packedWater : (Number(scen.totalWater) || 0));
    var water = Math.round((planWater / d) * 10) / 10;
    var rate = Number(scen.perPersonWaterRate) || 0;
    // The pace is derived from the volume and the activity hours, so a stepped
    // total carries its pace with it — otherwise the headline (1.0 L) and the
    // line beside it (0.23 L/h · 3h) would contradict each other on the same
    // row.
    if (adj && adj.water != null) {
      var engineWater = Number(scen.totalWater) || 0;
      if (engineWater > 0) rate = rate * (planWater / engineWater);
    }
    var planTabs = (adj && adj.tabs != null) ? adj.tabs : (Number(scen.electrolytes) || 0);
    var act = scen.activity || {};
    var scenObj = scen.scenario || {};
    var actLabel = _t('widget.hydration.activity.' + scenObj.activity, act.label || 'Activity');
    var label = actLabel
      + (scenObj.duration ? ' · ' + scenObj.duration + 'h' : '')
      + ' · ' + _rateText(rate);
    return {
      water: water,
      // The same litres, through the ONE unit formatter (amount+unit for the
      // orb's split markup, one string for titles/aria). Kept beside `water`
      // because the scenario math itself stays metric — conversion is display
      // only (the TF.23 contract).
      vol: _volumeParts(water),
      volText: _volumeText(water),
      rate: rate,
      // Tabs are a trip total; a per-day card asks for a day's share of them.
      lytes: Math.round(planTabs / d),
      sources: '',
      label: label,
      tempC: null,
      envMult: 1,
      mode: 'scenario'
    };
  }

  // "Is the plan's hydration & nutrition in the Gear Pack?" — ACTIVE TRIP
  // only (user request), and only while the Gear Manager plugin is on: with
  // the plugin off there is no pack for those rows to be in, so the line
  // would be a statement about nothing.
  //
  // Nothing here decides the answer: the rows come from the shared scenario
  // derivation and the verdict (AUTO owns the rows; MANUAL = presence in the
  // checklist) from GearPackCore — the same two seams the pack itself reads,
  // so this line can never claim "in your gear pack" over an empty pack list.
  // A missing state names the action the whole-card tap already performs
  // (the full planner's ➕ Add to gear checklist).
  /** The pack's verdict for this trip's plan rows — ONE seam, two callers.
   *
   *  The rows are the recipe GearPackWidget's `_gpHydResult()` runs
   *  (`readTripDraftScenario()` → `calculateScenario`), deliberately WITHOUT
   *  the headline scenario's `weatherPrimary` temperature preference — the row
   *  NAMES carry the amounts, so the status has to speak about the rows the pack
   *  actually lists, not about the number the card happens to show. A bridge
   *  without the reader states nothing rather than guessing. */
  function _planSync() {
    try {
      if (!_isPluginEnabled('gearManager')) return null;
      // Prefer the Gear Pack's own plan-row names (authoritative list of rows
      // the Hydration & Nutrition plan wrote into the checklist). Deriving rows
      // from a recalculated scenario can drift in name/amount from actual
      // checklist rows, making packed items report 0/N.
      var names = gearPackPlanRowNames() || [];
      var rows = [];
      if (names.length) {
        for (var i = 0; i < names.length; i++) rows.push({ name: names[i] });
      } else {
        // Fallback: compute from the same plan result as Gear Pack when no
        // stored plan rows exist yet (fresh plan / tests / migration edge).
        var plan = tripPlanResult();
        if (!plan) return null;
        rows = deriveHydrationRows(plan, _t) || [];
      }
      return gearPackPlanSyncState(rows);
    } catch (_) { return null; }
  }

  function _shoppingInfo(draft) {
    try {
      var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
      var shop = (M && typeof M.shoppingToBuy === 'function') ? M.shoppingToBuy(draft || {}) : null;
      if (!shop || Number(shop.total) <= 0) return null;
      return {
        toBuy: Math.max(0, Math.round(Number(shop.toBuy) || 0)),
        total: Math.max(0, Math.round(Number(shop.total) || 0))
      };
    } catch (_) { return null; }
  }

  /**
   * READINESS: the two facts a trip is packed and shopped against, stated on
   * EVERY surface (user request 2026-11-20).
   *
   * The dashboard card used to say neither — it knew the water and the fuel to
   * carry, but not whether the plan's rows were in the pack or whether the
   * meals still needed ingredients bought. Both facts already have owners:
   * `gearPackPlanSyncState` (the pack's own verdict) and `MealLibrary`'s
   * `shoppingToBuy` (the shopping list's ONE projection, pantry-derived). This
   * row only states them; it never counts anything itself.
   *
   * The pack's verdict is stated HERE and only here: the Active Trip's own pack
   * line was removed (user request 2026-12-12), so this row is the card's one
   * statement of how much of the plan is packed.
   */
  function _buildReadinessHtml(draft, shopInfo, hideBuy) {
    var facts = [];
    if (!_inActiveTrip()) {
      var sync = _planSync();
      if (sync && sync.total > 0) {
        var packedTxt = _t('widget.hydration.readyPacked', '{packed}/{total} packed')
          .replace('{packed}', String(sync.packed)).replace('{total}', String(sync.total));
        facts.push('<span class="ht-ready-fact" data-ht-ready="packed">' + _esc(packedTxt) + '</span>');
      }
    }
    if (!hideBuy && shopInfo && Number(shopInfo.total) > 0) {
      var toBuy = Math.max(0, Math.round(Number(shopInfo.toBuy) || 0));
      var buyTxt = toBuy > 0
        ? _t('widget.hydration.readyIngredientsToBuy', '{n} ingredients to buy').replace('{n}', String(toBuy))
        : _t('widget.hydration.readyIngredientsBought', 'All ingredients bought');
      facts.push('<span class="ht-ready-fact" data-ht-ready="buy">' + _esc(buyTxt) + '</span>');
    }
    if (!facts.length) return '';
    return '<div class="ht-ready" role="group" aria-label="'
      + _esc(_t('widget.hydration.readyAria', 'Trip readiness')) + '">' + facts.join('') + '</div>';
  }

  // ── HNP consumption (PR 3) ─────────────────────────────────────────────
  // Reads td_hnp_consumption_state through the single-owner store seam. The
  // widget is an ESM module, so it imports the store directly rather than
  // reaching through a window global.

  // Live-sync for consumption changes: re-mount so the chip reflects the
  // latest toggles from the panel or full widget.
  var _htConsumeDocWired = false;
  var _htConsumeSlot = null;
  var _htConsumeProps = null;

  /** Consumed / total count for a given dateISO, read from the store. */
  function _consumptionCountForToday(dateISO) {
    try {
      var c = getConsumptionCount(dateISO || '');
      return { consumed: Number(c && c.consumed) || 0, total: Number(c && c.total) || 0 };
    } catch (_) { return { consumed: 0, total: 0 }; }
  }

  /** Briefing phase: read-only target pill below the existing water/kcal chips. */
  function _targetsPillHtml(draft) {
    var water = draft && draft.waterTargetL != null ? Number(draft.waterTargetL) : null;
    var kcal = draft && draft.kcalTarget != null ? Number(draft.kcalTarget) : null;
    var ariaParts = [];
    var htmlParts = [];
    if (water != null && isFinite(water)) {
      var waterTxt = water.toFixed(1) + ' L ' + _t('hnp.targets.water');
      ariaParts.push(waterTxt);
      htmlParts.push(_ico('svgDroplet') + ' ' + _esc(waterTxt));
    }
    if (kcal != null && isFinite(kcal)) {
      var kcalTxt = kcal.toLocaleString() + ' ' + _t('hnp.targets.kcal');
      ariaParts.push(kcalTxt);
      htmlParts.push(_ico('svgFlame') + ' ' + _esc(kcalTxt));
    }
    if (!ariaParts.length) return '';
    return '<span class="htw-chip htw-chip--target" role="status" aria-label="' + _esc(ariaParts.join(' · ')) + '">'
      + htmlParts.join(' · ') + '</span>';
  }

  /** On-trip phase: the day's log count, as the door into the On-trail dialog.
   *
   *  It used to be a read-only fact — the card could say "2 of 5 consumed" and
   *  offer no way to add the third from where the reader was standing. The count
   *  is the same figure; the row is now a button that opens the dialog where the
   *  logging happens, with a › like the card's other doors. */
  function _consumptionChipHtml(dateISO) {
    var c = _consumptionCountForToday(dateISO);
    var label = c.total > 0
      ? _t('hnp.totals.consumedToday', '{x} of {y} items consumed today')
        .replace('{x}', String(c.consumed)).replace('{y}', String(c.total))
      : _t('widget.hydration.nothingLoggedToday', 'Nothing logged today yet');
    // The row is a DOOR into the log dialog; when none of today's plan has been
    // logged yet it also ASKS (user request 2026-11-21: "mention something
    // about, do you want to log something?"). The count stays — it is the
    // reason to press — the invitation leads it, and both live in the same
    // bound node so a repaint cannot update one without the other.
    if (c.total > 0 && c.consumed === 0) {
      label = _t('widget.hydration.wantToLog', 'Want to log something?') + ' · ' + label;
    }
    var openLabel = _t('widget.hydration.onTrailOpenAria', 'Log what you eat and drink today');
    return '<button type="button" class="htw-consumption-row htw-consumption-row--log" data-ht-on-trail="1"'
      + ' title="' + _esc(openLabel) + '" aria-label="' + _esc(label) + ' — ' + _esc(openLabel) + '">'
      + '<span class="htw-consume-ico" aria-hidden="true">' + _ico('svgChart') + '</span>'
      + '<span class="htw-consume-count" data-bind="htw-consumption-count">' + _esc(label) + '</span>'
      + '<span class="htw-consume-chev" aria-hidden="true">›</span>'
      + '</button>';
  }

  /** Summary phase: read-only chip "Consumed X of Y days on plan" + PDF export. */
  function _summaryChipHtml(tripKey) {
    try {
      var state = getConsumptionState() || {};
      var days = Object.keys(state);
      var totalDays = days.length;
      var consumedDays = 0;
      for (var i = 0; i < days.length; i++) {
        var day = state[days[i]];
        if (day && typeof day === 'object') {
          var any = false;
          for (var k in day) { if (day[k] === true) { any = true; break; } }
          if (any) consumedDays++;
        }
      }
      var label = _t('hnp.summary.allDays', 'Consumed {x} of {y} days on plan')
        .replace('{x}', String(consumedDays)).replace('{y}', String(totalDays));
      return '<div class="htw-consumption-row htw-consumption-row--summary" role="status" aria-label="' + _esc(label) + '">'
        + '<span class="htw-consume-ico" aria-hidden="true">' + _ico('svgChart') + '</span>'
        + '<span class="htw-consume-count" data-bind="htw-consumption-summary">' + _esc(label) + '</span>'
        + '<button type="button" class="htw-btn htw-btn--quiet" data-htw-export-consumption-pdf="1"'
        + ' aria-label="' + _esc(_t('hnp.export.consumePdf', 'Export consumption PDF')) + '"'
        + ' title="' + _esc(_t('hnp.export.consumePdf', 'Export consumption PDF')) + '">'
        + '<span class="htw-btn-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9V4h12v5"></path><rect x="3" y="9" width="18" height="7" rx="2"></rect><path d="M6 16h12v4H6z"></path></svg></span>'
        + '<span class="htw-btn-txt">' + _esc(_t('hnp.export.consumePdf', 'Export consumption PDF')) + '</span>'
        + '</button>'
        + '</div>';
    } catch (_) { return ''; }
  }

  /** Export consumption PDF — best-effort, reuses the panel's print path when available. */
  function _printConsumptionPdf(tripKey) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
        window.globalOpenWidgetFullPanel('HydrationTracker');
      }
    } catch (_) { /* no full panel surface */ }
  }

  /** The card's On-trail door: the consumption row opens the logging dialog. */
  function _wireOnTrail(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var btn = null;
    try { btn = slotEl.querySelector('[data-ht-on-trail]'); } catch (_) { btn = null; }
    if (!btn || btn._wired || typeof btn.addEventListener !== 'function') return;
    btn._wired = true;
    btn.addEventListener('click', function (e) {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      openOnTrailDialog();
    });
  }

  function _wireConsumePdf(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var btn = null;
    try { btn = slotEl.querySelector('[data-htw-export-consumption-pdf]'); } catch (_) { btn = null; }
    if (!btn || btn._wired || typeof btn.addEventListener !== 'function') return;
    btn._wired = true;
    btn.addEventListener('click', function (e) {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      _printConsumptionPdf(null);
    });
  }

  // Live-sync: re-mount when the consumption store changes, so the chip stays
  // in sync with toggles from the panel / full widget.
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !_htConsumeDocWired) {
    _htConsumeDocWired = true;
    document.addEventListener('td:hnp-consumption-changed', function () {
      if (_htConsumeSlot) mountHydrationTrackerWidget(_htConsumeSlot, _htConsumeProps);
    });
  }

  // Live-sync bridge (user request: the compact card + mini must follow the
  // planner in real time, not only after a refresh). The scenario service emits
  // td:hydration-changed on every dashboard-scenario write; we re-mount the live
  // slot so it re-reads the shared scenario (or re-derives the trip scenario).
  // Bound once per load like the Gear Pack's hydration bridge
  // (_gpHydDocWired); the current slot/props are refreshed on every mount so
  // the handler always targets the live card. Re-mounting recomputes through the
  // same service a fresh mount uses, so the card and the planner can never
  // disagree.
  var _htHydDocWired = false;
  var _htHydSlot = null;

  // ONE PAINT PER BURST (user report 2026-12-14: a press on the card flashed the
  // dashboard "twice" instead of animating). A press writes the day's log, and
  // the log, the consumption store and the planner each announce their own
  // write — so the card rebuilt itself three or four times inside one tick, and
  // every rebuild replaces the whole subtree. The remounts now coalesce to the
  // next frame, so a press paints once.
  var _htRemountQueued = false;
  function _remountSoon() {
    if (_htRemountQueued) return;
    _htRemountQueued = true;
    var run = function () {
      _htRemountQueued = false;
      try { mountHydrationTrackerWidget(_htHydSlot, _htHydProps); } catch (_) { /* no slot */ }
    };
    try {
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(run);
        return;
      }
    } catch (_) { /* no frame clock — paint now */ }
    run();
  }
  var _htHydProps = null;

  // ── ON TRAIL — the card's second layout ────────────────────────────────
  // Every figure has an owner: the timeline's `atTimelineNextIntake` makes the
  // recommendation, the On-trail dialog's own totals state what is left, and
  // the planner owns whether a meal HAS a step-by-step. This block composes
  // them; it never derives a second plan (user request 2026-11-25).

  /**
   * THE TRIP'S NEXT INTAKE, WHATEVER IT IS (user request 2026-12-13: "instead of
   * having next water and next food at the same time, let's have just a NEXT
   * element that could be water, food, electrolytes, pet water etc. based on the
   * timeline").
   *
   * The TIMELINE owns the order: this reads the earliest row it states and never
   * re-ranks the kinds itself, so the card and the trip's own timeline cannot
   * point at two different moments. The kinds are the timeline's own names
   * (`intakeAdvice` rows carry `water` / `food` / `electrolyte` / `petWater` /
   * `petFood`).
   */
  var _NEXT_ADVICE_KINDS = {
    water: 'water',
    food: 'food',
    electrolyte: 'electrolyte',
    electrolytes: 'electrolyte',
    petwater: 'petWater',
    petfood: 'petFood'
  };
  function _adviceKind(row) {
    return _NEXT_ADVICE_KINDS[String((row && row.kind) || '').toLowerCase()] || '';
  }
  function _nextAdviceAny() {
    var best = null;
    try {
      if (typeof window === 'undefined' || typeof window.atTimelineNextIntake !== 'function') return null;
      var rows = window.atTimelineNextIntake(Date.now(), 12) || [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r || !(Number(r.at) > 0)) continue;
        if (!_adviceKind(r)) continue;
        if (!best || Number(r.at) < Number(best.at)) best = r;
      }
    } catch (_) { /* no timeline on this page — no invented advice */ }
    return best;
  }

  /** The advice row's clock, worded for a card line ("in 47 min · 17:45"). */
  function _adviceWhen(row) {
    var at = Number(row && row.at) || 0;
    if (!(at > 0)) return '';
    var clock = '';
    try { clock = new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); } catch (_) { clock = ''; }
    if (!clock) return '';
    var mins = Math.round((at - Date.now()) / 60000);
    if (mins > 0 && mins <= 120) {
      return _t('widget.hydration.onTrailInMins', 'in {mins} min').replace('{mins}', String(mins))
        + ' · ' + clock;
    }
    return _t('widget.hydration.onTrailAtTime', 'at {time}').replace('{time}', clock);
  }

  /** The row's own wording without its "Recommended · " prefix. */
  function _adviceTitle(row) {
    var label = String((row && row.label) || '').trim();
    var cut = label.indexOf(' · ');
    return cut > 0 ? label.slice(cut + 3) : label;
  }

  /**
   * THE TABS LEFT, AS TWO NUMBERS (`{ left, total }`), or null.
   *
   * The advice row states its count in its own wording — "Take an electrolyte
   * tab · 4/5" — and that string is what the card prints, so it is the one
   * statement of the fraction. Both spellings the engine ships are read: the
   * compact one the card shows and the spoken one ("4 of 5 left").
   */
  function _tabsFraction(text) {
    var t = String(text || '');
    var m = /(\d+)\s*\/\s*(\d+)/.exec(t);
    if (!m) m = /(\d+)\s+of\s+(\d+)/i.exec(t);
    if (m) {
      var left = Number(m[1]);
      var total = Number(m[2]);
      if (!isFinite(left) || !isFinite(total) || !(total > 0)) return null;
      if (left > total) left = total;
      return { left: Math.max(0, left), total: total };
    }
    // "Take 1 electrolyte tab · 4 left" (the row's wording since 2026-12-14):
    // it states what stays in the pack and no total, so the pack's own count
    // comes from the summary and this only says how many the plan leaves.
    m = /(\d+)\s+left\b/i.exec(t);
    if (!m) return null;
    var only = Number(m[1]);
    if (!isFinite(only) || only < 0) return null;
    return { left: Math.max(0, only), total: 0 };
  }

  /** The meal a food recommendation names, ONLY when its guide has steps. */
  function _mealNameForAdvice(row, requireSteps) {
    try {
      var title = _adviceTitle(row).toLowerCase();
      if (!title) return '';
      var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
      if (!panel || typeof panel.itemsFor !== 'function') return '';
      var items = panel.itemsFor('') || [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it || !it.isMeal || !it.name) continue;
        if (title.indexOf(String(it.name).toLowerCase()) === -1) continue;
        if (requireSteps) {
          var steps = 0;
          try { steps = (typeof panel.mealStepsFor === 'function') ? Number(panel.mealStepsFor(it.name)) || 0 : 0; } catch (_) { steps = 0; }
          if (!(steps > 0)) continue;
        }
        return String(it.name);
      }
    } catch (_) { /* no planner → no meal door, never a dead one */ }
    return '';
  }

  /** The meal a food recommendation names, ONLY when its guide has steps. */
  function _mealForAdvice(row) {
    return _mealNameForAdvice(row, true);
  }

  /** The litres an advice title asks for ("Drink 400 ml …"), or 0. Both units a
   *  plan writes are read; a title that states none gets no asked slice. */
  function _askedLitres(title) {
    var s = String(title || '');
    var ml = s.match(/(\d+(?:[.,]\d+)?)\s*ml\b/i);
    if (ml) return (parseFloat(String(ml[1]).replace(',', '.')) || 0) / 1000;
    var l = s.match(/(\d+(?:[.,]\d+)?)\s*l\b/i);
    if (l) return parseFloat(String(l[1]).replace(',', '.')) || 0;
    return 0;
  }

  /**
   * THE SUPPLY METER: the track is what the pack carries, the fill is what is
   * left, and the hatched slice is the part the press would take. It replaces the
   * standalone "what is left" line — the question and its supply are one object
   * (user request 2026-12-02). Purely visual: the figures ride the caption and
   * the button's own accessible name, so nothing is colour-only.
   */
  /**
   * THE CARD'S WATER SUPPLY. The summary's own figure, or — when there is no
   * summary at all (a partial boot) — the panel's plan carry. Either way the
   * card states a figure somebody measured, and a total it does not have draws
   * no bar instead of an empty gauge (user report 2026-12-04: "where is the
   * progress bar?" over "0,00 L of 0,00 L in pack").
   */
  function _packCarriedWaterL() {
    try {
      var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
      /* THE DOG'S BOTTLE IS IN THE SAME BAG (user report 2026-12-05: "we need to
         count the dog water too here"): the caption says "in pack", so the
         pack's pet-water row belongs in the figure beside the person's Water
         Carry. The bridge answers both questions — `carriedWaterL` is the human
         row the planner compares against, `carriedWaterWithPetL` is the whole
         bag this card states. */
      if (bridge && typeof bridge.carriedWaterWithPetL === 'function') {
        var withPet = Number(bridge.carriedWaterWithPetL());
        if (isFinite(withPet) && withPet > 0) return withPet;
      }
      if (bridge && typeof bridge.carriedWaterL === 'function') {
        var n = Number(bridge.carriedWaterL());
        if (isFinite(n) && n > 0) return n;
      }
    } catch (_) { /* no pack → the summary's figure stands */ }
    return 0;
  }

  function _carriedWaterL(s) {
    var carry = Number(s && s.waterCarryL) || 0;
    // THE PLAN STATES THE BAG (user report 2026-12-12: the card said "2,7 L of
    // 2,7 L in pack" beside a plan of 0,70 L, so the pack looked twice as full
    // as the trip needs). The pack's pet-water row is a SHARE of the carry the
    // plan already states, not a second bottle beside it, so adding it again
    // double counts the same litres. The summary wins; the pack's own figure
    // answers only when the summary has none.
    if (carry > 0) return carry;
    // THE PLAN'S CARRY NEXT — the panel's door, which answers the ONE split
    // (`waterCarrySplit().packL`) the fuel tile beside this card states.
    //
    // The pack's rows are that carry's SHARES: the meals' water and the animals'
    // bottle are lines inside Water Carry, so summing the rows states a bag
    // bigger than the trip carries. Measured 2026-12-13: this card said "1,4 L
    // of 1,4 L in pack" beside the fuel tile's 1.1 L for the same trip.
    try {
      var panelPlan = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
      if (panelPlan && typeof panelPlan.planWaterCarryL === 'function') {
        var planN = Number(panelPlan.planWaterCarryL());
        if (isFinite(planN) && planN > 0) return planN;
      }
    } catch (_) { /* no plan → the pack's own figure answers */ }
    var packL = _packCarriedWaterL();
    if (packL > carry) carry = packL;
    if (carry > 0) return carry;
    return 0;
  }

  /**
   * THE ANIMALS' BOTTLE, read from the row's own sentence. "Give your pet 200 ml
   * of water · 200 ml left" states the drink and what stays after it, so the
   * bottle is both together — the figure the card needs when the planner's row
   * is not on hand to be read (user report 2026-12-14: the pet water card drew
   * no progress bar at all).
   */
  function _petBottleFromTitle(text) {
    var s = String(text || '');
    var re = /(\d+(?:[.,]\d+)?)\s*(ml|cl|l)\b/gi;
    var found = [];
    var m;
    while ((m = re.exec(s)) !== null) {
      if (found.length >= 4) break;
      var n = parseFloat(String(m[1]).replace(',', '.'));
      if (!isFinite(n) || n < 0) continue;
      var unit = String(m[2] || '').toLowerCase();
      var litres = unit === 'ml' ? n / 1000 : (unit === 'cl' ? n / 100 : n);
      // The word follows the figure: "200 ml left" / "200 ml quedan". The
      // space after the unit is not part of the figure, so it is trimmed first.
      var tail = s.slice(m.index + m[0].length, m.index + m[0].length + 12).toLowerCase().replace(/^\s+/, '');
      found.push({ litres: litres, isLeft: tail.indexOf('left') === 0 || tail.indexOf('qued') === 0 });
      // "… · quedan 200 ml" puts the word FIRST, so the second figure of the
      // sentence is the one that stays.
      if (!found[found.length - 1].isLeft) {
        var lead = s.slice(Math.max(0, m.index - 12), m.index).toLowerCase();
        if (/qued\w*\s*$/.test(lead)) found[found.length - 1].isLeft = true;
      }
    }
    if (!found.length) return null;
    var giveL = found[0].litres;
    var leftL = 0;
    for (var i = 1; i < found.length; i++) {
      if (found[i].isLeft) { leftL = found[i].litres; break; }
    }
    if (!(leftL > 0) && found.length > 1 && found[1].litres > 0) leftL = found[1].litres;
    var totalL = Math.round((giveL + leftL) * 1000) / 1000;
    if (!(totalL > 0)) return null;
    return { totalL: totalL, giveL: giveL };
  }

  function _supplyMeterHtml(left, total, ask, low) {
    if (!(Number(total) > 0)) return '';
    var t = Number(total);
    var l = Math.max(0, Number(left) || 0);
    var a = Math.max(0, Math.min(Number(ask) || 0, l));
    var pct = Math.max(0, Math.min(100, (l / t) * 100));
    var askPct = Math.max(0, Math.min(pct, (a / t) * 100));
    return '<span class="ht-next-meter" aria-hidden="true">'
      + '<span class="ht-meter' + (low ? ' ht-meter--low' : '') + '"'
        + ' data-ht-meter data-ht-left="' + (Math.round(l * 1000) / 1000) + '"'
        + ' data-ht-total="' + (Math.round(t * 1000) / 1000) + '">'
        + '<span class="ht-meter-fill" style="width:' + pct.toFixed(1) + '%"></span>'
        + (askPct > 0
          ? '<span class="ht-meter-ask" style="left:' + (pct - askPct).toFixed(1) + '%;width:' + askPct.toFixed(1) + '%"></span>'
          : '')
      + '</span>'
    + '</span>';
  }

  /** The next tagged resupply stop AFTER the stop the walker is standing at, by
   *  name, or '' when the plan tags none. The store resolves the route and the
   *  stops; this only chooses the one ahead. */
  function _nextResupplyLabel() {
    try {
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      if (!WC || typeof WC.resupplyPlanFor !== 'function') return '';
      var plan = WC.resupplyPlanFor(readTripDraft());
      var stops = (plan && plan.stops) || [];
      if (!stops.length) return '';
      var cur = 0;
      try {
        var cks = (window.localStorage && typeof WC.loadCheckins === 'function')
          ? (WC.loadCheckins(window.localStorage, plan.routeKey) || []) : [];
        var curWp = (typeof WC.currentWaypoint === 'function') ? WC.currentWaypoint(plan.waypoints, cks) : null;
        var at = (curWp && Array.isArray(plan.waypoints)) ? plan.waypoints.indexOf(curWp) : -1;
        if (at > 0) cur = at;
      } catch (_) { cur = 0; }
      for (var i = 0; i < stops.length; i++) {
        if (Number(stops[i].index) > cur) return String(stops[i].label || '');
      }
    } catch (_) { /* no route → no claim */ }
    return '';
  }

  /** The line a running-low card states: the resupply that will fix it, or the
   *  honest admission that none is tagged (the route card owns the tagging). */
  function _lowLineHtml(low, resupplyName) {
    if (!low) return '';
    if (resupplyName) {
      return '<span class="ht-next-low ht-next-low--stop">'
        + _esc(_t('widget.hydration.lowResupply', 'Running low · resupply at {stop}')
          .replace('{stop}', resupplyName)) + '</span>';
    }
    return '<span class="ht-next-low">'
      + _esc(_t('widget.hydration.lowNoResupply', 'Running low · tag a resupply stop on the route')) + '</span>';
  }

  function _nextAdviceCardHtml(kind, row, s, resupplyName) {
    var isWater = kind === 'water';
    var isFood = kind === 'food';
    var isTabs = kind === 'electrolyte';
    var isPet = kind === 'petWater' || kind === 'petFood';
    var title = _adviceTitle(row);
    var when = _adviceWhen(row);
    // A meal is the one kind with a recipe to open.
    var stepsMeal = isFood ? _mealForAdvice(row) : '';
    // The meal this advice names, whether or not it carries steps: the row press
    // LOGS it, and a press that logs nothing is the "unknown CTA" it fixes.
    var mealName = isFood ? _mealNameForAdvice(row, false) : '';
    // The log GROUP this kind lives in, so a press that cannot log on the card's
    // face opens the sheet ON the item's own list. The animals' food is Food,
    // their bottle is the water card.
    var group = isWater ? 'water'
      : isFood ? 'meals'
      : isTabs ? 'electrolytes'
      : (kind === 'petFood' ? 'food' : 'water');
    var kicker = isWater ? _t('widget.hydration.onTrailNextWater', 'Next water')
      : isFood ? _t('widget.hydration.onTrailNextFood', 'Next food')
      : _t('widget.hydration.onTrailNext', 'Next');
    var aria = _t('widget.hydration.onTrailNextWaterAria', 'Log {what} as taken').replace('{what}', title);
    // THE MARK IS THE LOG'S, NOT THE ITEM'S (user report 2026-12-13: the next
    // element's mark and the log door beside it "use different icon and they must
    // be stroke svgs and white"). Two emoji glyphs sat one above the other — a
    // paw on the press and a plate on the door — for one act: logging. One
    // stroke mark, drawn by `_htLogIconSvg`, in white, so the card has one icon
    // vocabulary and the two controls read as the same action.
    var nextIco = _htLogIconSvg();
    // ── The supply, in the card that asks for it ───────────────────────
    var meter = '';
    var capLeft = '';
    var capRight = '';
    var low = false;
    var recMl = 0;
    if (isWater) {
      var carry = _carriedWaterL(s);
      var leftL = Number(s && s.waterLeftL) || 0;
      // Without a summary there is no "left" of its own: the pack's carry is
      // all the card knows, so it states exactly that (one figure, twice the
      // same fact, never a zero beside a litre).
      if (!s && carry > 0) leftL = carry;
      // The part of the pack the day's rows never counted is still full: the
      // left figure grows by the same difference the total did, so the bar and
      // its caption state one bottle, not two.
      var rowsCarry = Number(s && s.waterCarryL) || 0;
      if (carry > rowsCarry) leftL = Math.min(carry, leftL + (carry - rowsCarry));
      var ask = _askedLitres(title);
      // The press on the row logs THIS amount: the advice's own, else the one
      // its title states. Never a second recommendation.
      recMl = Math.round(Number(row && row.amountMl) || 0) || Math.round(ask * 1000);
      low = carry > 0 && (leftL / carry) <= 0.25;
      meter = _supplyMeterHtml(leftL, carry, ask, low);
      // The volumes arrive WITH their units, so the label adds none of its own
      // — it used to read "1,2 L of 1,2 L L in pack" (user report 2026-12-04).
      capLeft = _t('widget.hydration.meterWaterLeft', '{left} of {total} in pack')
        .replace('{left}', _volumeText(leftL)).replace('{total}', _volumeText(carry));
      // The asked amount is stated ONCE, in the title ("Drink 400 ml …"). Its
      // "0,40 L next" was a third statement of it, and hovering an amount in the
      // menu previews the drop instead (user request 2026-12-04).
      capRight = '';
    } else if (isTabs) {
      // FIVE TABS, FIVE MARKS (user request 2026-12-14: "we need the progress bar
      // in this case with 5 elements"). A pip is a tablet STILL IN THE PACK, so
      // the bar is full until the day's log takes one (user request 2026-12-14:
      // "the progress bar should be full … until we start logging items"). Drawn
      // from the row's own countdown it lit a tablet nobody had taken, and a card
      // that said "4/5" over a full pack read as a bar that did not move.
      var tabsFrac = _tabsFraction(title);
      var tabsTotal = Math.round(Number(s && s.tabsTotal) || 0) || (tabsFrac ? tabsFrac.total : 0);
      if (tabsTotal > 0 && tabsTotal <= 20) {
        var tabsLogged = Math.max(0, Math.round(Number(s && s.tabsLogged) || 0));
        var tabsInPack = (Number(s && s.tabsTotal) > 0)
          ? Math.max(0, tabsTotal - tabsLogged)
          : (tabsFrac ? tabsFrac.left : tabsTotal);
        var pips = '';
        for (var tp = 0; tp < tabsTotal; tp++) {
          pips += '<i class="ht-pip' + (tp < tabsInPack ? ' is-on' : '') + '"></i>';
        }
        var pipsAria = _t('widget.hydration.pipsTabsAria', '{left} of {total} electrolyte tabs left')
          .replace('{left}', String(tabsInPack)).replace('{total}', String(tabsTotal));
        // A bar is not read aloud: the marks are PICTURES, so the sentence rides
        // the group's own name and the class carries the state for CSS only.
        meter = '<span class="ht-pips" data-ht-pips="' + tabsInPack + ':' + tabsTotal + '" role="img"'
          + ' aria-label="' + _esc(pipsAria) + '">' + pips + '</span>';
        low = tabsInPack <= 0;
      }
    } else if (kind === 'petWater') {
      // A TANK FOR THE ANIMALS' BOTTLE (user request 2026-12-14: "we need a
      // progressbar or something like similar to what we did with the
      // electrolytes"). Tabs are counted, so they read as pips; water is a
      // volume, so it reads as the tank the water card already draws — one
      // shape for each kind of supply. The bar states the pack, so it is full
      // until the day gives the animal a drink.
      recMl = Math.round(Number(row && row.amountMl) || 0);
      var petTotalL = Math.max(0, Number(s && s.petWaterTotalL) || 0);
      var petLoggedL = Math.max(0, Number(s && s.petWaterLoggedL) || 0);
      // THE ROW'S OWN SENTENCE IS THE FALLBACK BOTTLE (user report 2026-12-14,
      // twice: the card still drew no bar). The summary can miss the planner's
      // row; "Give your pet 200 ml of water · 200 ml left" cannot, because the
      // card is printing it.
      if (!(petTotalL > 0)) {
        var _petFromTitle = _petBottleFromTitle(title);
        if (_petFromTitle && _petFromTitle.totalL > 0) {
          petTotalL = _petFromTitle.totalL;
          petLoggedL = 0;
          if (!(recMl > 0) && _petFromTitle.giveL > 0) recMl = Math.round(_petFromTitle.giveL * 1000);
        }
      }
      var petLeftL = Math.max(0, Math.round((petTotalL - petLoggedL) * 100) / 100);
      low = petTotalL > 0 && petLeftL <= 0;
      meter = _supplyMeterHtml(petLeftL, petTotalL, recMl / 1000, low);
      if (petTotalL > 0) {
        // LITRES, spelled once: `_volumeText` can answer "400 ml", and the
        // sentence already says "L", so the numbers ride without a unit.
        capLeft = _t('widget.hydration.meterPetWater', '{left} of {total} L for the pet')
          .replace('{left}', _fmtNum(Math.round(petLeftL * 100) / 100))
          .replace('{total}', _fmtNum(Math.round(petTotalL * 100) / 100));
      }
    } else {
      // THE ANIMALS' SUPPLY IS NOT THE WALKER'S (user report 2026-12-13: a
      // "Feed your pet" card stated "3 of 3 meals left · 2,090 kcal left" — the
      // HUMAN plan's figures, because the else-branch read one pair of counters
      // for every food row). The summary carries the pet's own pair
      // (`petMeals…` / `petKcal…`); a pet row reads that, and when the summary
      // has no pet figures yet it states NONE of its own rather than borrowing
      // numbers about the walker's meals.
      var petRow = kind === 'petFood';
      // A WATER ROW STATES NO MEALS (user report 2026-12-14: "if water we don't
      // need to mention meals here" — the animals' bottle read "2 of 2 meals
      // left · 3.200 kcal left", which is the food card's business). The pet's
      // water lives on the water card; its FOOD keeps its own counters.
      var mealRow = kind !== 'petWater';
      var mealsTotal = mealRow ? (Number(s && (petRow ? s.petMealsTotal : s.mealsTotal)) || 0) : 0;
      var mealsLeft = mealRow ? (Number(s && (petRow ? s.petMealsLeft : s.mealsLeft)) || 0) : 0;
      low = mealsTotal > 0 && mealsLeft === 0;
      // A MEAL IS A COUNT, SO IT READS AS MARKS (user request 2026-12-14: "add a
      // progressbar or similar as we did with water. in this case it would be 2
      // steps progressbar" — for "2 of 2 meals left"). The old rule drew none
      // because "a 3→0 count is not a tank", but the electrolyte card answers
      // the same question with pips: one mark per meal, lit while it is still to
      // eat, so the two cards speak one language.
      meter = '';
      if (mealsTotal > 0 && mealsTotal <= 20) {
        var mealPips = '';
        for (var mp = 0; mp < mealsTotal; mp++) {
          mealPips += '<i class="ht-pip' + (mp < mealsLeft ? ' is-on' : '') + '"></i>';
        }
        var mealPipsAria = _t('widget.hydration.pipsMealsAria', '{left} of {total} meals left')
          .replace('{left}', String(mealsLeft)).replace('{total}', String(mealsTotal));
        meter = '<span class="ht-pips" data-ht-pips="' + mealsLeft + ':' + mealsTotal + '" role="img"'
          + ' aria-label="' + _esc(mealPipsAria) + '">' + mealPips + '</span>';
      }
      if (mealsTotal > 0) {
        capLeft = (petRow
          ? _t('widget.hydration.meterPetMeals', '{n} of {total} pet meals left')
          : _t('widget.hydration.meterMeals', '{n} of {total} meals left'))
          .replace('{n}', String(mealsLeft)).replace('{total}', String(mealsTotal));
      }
      // The energy the old left-hand line stated ("1.300 kcal left") rides here
      // now: it is the food card's own figure, so it belongs in its caption.
      var kcalTotal = mealRow ? (Number(s && (petRow ? s.petKcalTotal : s.kcalTotal)) || 0) : 0;
      var kcalLogged = mealRow ? (Number(s && (petRow ? s.petKcalLogged : s.kcalLogged)) || 0) : 0;
      if (kcalTotal > 0) {
        var kcalLeft = Math.max(0, Math.round(kcalTotal - kcalLogged));
        capRight = (petRow
          ? _t('widget.hydration.meterPetKcal', '{n} kcal left for the pet')
          : _t('widget.hydration.meterKcal', '{n} kcal left'))
          .replace('{n}', kcalLeft.toLocaleString());
      }
    }
    var caption = (capLeft || capRight)
      ? '<span class="ht-meter-cap">'
          + '<span data-ht-meter-cap>' + _esc(capLeft) + '</span>'
          + (capRight ? '<span>' + _esc(capRight) + '</span>' : '')
        + '</span>'
      : '';
    // The button's own name carries the supply too: a bar is not read aloud.
    if (capLeft) aria += ' \u00b7 ' + capLeft;
    var out = '<div class="ht-next ht-next--' + kind + '">'
      + '<button type="button" class="ht-next-main" data-ht-next="' + kind + '"'
        + ' data-ht-next-group="' + _esc(group) + '"'
        + (((isWater || kind === 'petWater') && recMl > 0) ? ' data-ht-next-ml="' + recMl + '"' : '')
        + (isFood && mealName ? ' data-ht-next-meal="' + _esc(mealName) + '"' : '')
        // THE ADVICE'S OWN KEY, so the press can answer the recommendation it
        // belongs to (user report 2026-12-14: "I consumed [it] but [the card] …
        // is not updated"). The day's flag lives under this key; without it the
        // press wrote the water or the tablet and the card asked for it again.
        + ((row && row.key) ? ' data-ht-next-key="' + _esc(String(row.key)) + '"' : '')
        + ' aria-label="' + _esc(aria) + '">'
        + '<span class="ht-next-ico" aria-hidden="true">' + nextIco + '</span>'
        + '<span class="ht-next-body">'
          + '<span class="ht-next-head">'
            + '<span class="ht-next-kicker">' + _esc(kicker) + '</span>'
            + (when ? '<span class="ht-next-when">' + _esc(when) + '</span>' : '')
          + '</span>'
          // THE TANK STATES WHAT STAYS, so the pet water title states the act
          // alone. A bare "· 200 ml left" beside the trip's own water figures
          // read as the trip's remainder (user report 2026-12-14: "it says 200ml
          // left but it disagrees with [the water tile]").
          + '<span class="ht-next-title">' + _esc(kind === 'petWater'
            ? String(title).split(' \u00b7 ')[0] : title) + '</span>'
          + meter
          + caption
          + _lowLineHtml(low, resupplyName)
        + '</span>'
      // NO "Log" WORD ON THE CARD (user request 2026-12-14: "remove"). The
      // whole card is the press and the icon says what it does; the word made a
      // second label for one act and squeezed the title.
      + '</button>'
      // A DRINK ALREADY IN THE LOG GETS ITS TAKE-BACK BESIDE THE LOG CHIP.
      + ((isWater && _waterLogged(s)) ? _nextUndoHtml() : '')
      // A MEAL WITH A RECIPE GETS ITS STEPS BESIDE THE LOG (user request
      // 2026-12-12: "for meals add to the right of Log another cta saying
      // steps"). It is a sibling of the row's press, never a button inside a
      // button.
      + ((isFood && stepsMeal) ? _nextStepsHtml(stepsMeal) : '')
      + _logDoorHtml(kind)
      + '</div>';
    return out;
  }

  /** Has the day logged any water at all — a bottle row, or a drink press? */
  function _waterLogged(s) {
    if (!s || typeof s !== 'object') return false;
    return (Number(s.waterLoggedL) || 0) > 0 || (Number(s.usedL) || 0) > 0;
  }

  /** The take-back: one stroke arrow, its words in the accessible name. */
  function _nextUndoHtml() {
    var label = _t('widget.hydration.nextUndo', 'Take back the last drink');
    return '<button type="button" class="ht-next-undo" data-ht-next-undo="1"'
      + ' aria-label="' + _esc(label) + '" title="' + _esc(label) + '">'
      + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M9 7H15a5 5 0 0 1 0 10H8"></path><path d="m12 4-3 3 3 3"></path></svg>'
      + '</button>';
  }

  /**
   * THE ONE SHORTCUT BESIDE THE NEXT ELEMENT: the on-trail log.
   *
   * User request 2026-12-13: "add a shortcut to the [log] so the user can
   * manually consume or resupply elements". The card's face logs the one item the
   * trip asks for next; this door opens the whole sheet, where every group is
   * listed — log a drink or a meal, take a tab, or restock a bottle by hand. It
   * used to be a door per card (💧 / 🍽) while two cards sat side by side; with ONE
   * next element there is ONE door, wearing that element's own mark.
   */
  function _logDoorHtml() {
    var label = _t('widget.hydration.openLogAria', 'Open the on-trail log');
    return '<button type="button" class="ht-quick-btn" data-ht-quick="log"'
      + ' aria-haspopup="dialog" aria-label="' + _esc(label) + '" title="' + _esc(label) + '">'
      + _htLogIconSvg() + '</button>';
  }

  /**
   * THE LOG'S OWN MARK — one stroke SVG, white, for the two controls that log.
   *
   * Both the next element's press and the log door beside it call THIS, so the
   * pair can never again wear two glyphs for one act (user report 2026-12-13).
   * A clipboard with a tick: the sheet it opens records what the trip took.
   */
  function _htLogIconSvg() {
    return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M9 3h6v3H9z"></path>'
      + '<path d="M15 4.5h2.5A1.5 1.5 0 0 1 19 6v14.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20.5V6a1.5 1.5 0 0 1 1.5-1.5H9"></path>'
      + '<path d="m8.5 13.5 2.2 2.2 4.3-4.6"></path>'
      + '</svg>';
  }

  /**
   * THE MEAL'S RECIPE, ONE PRESS (user request 2026-12-12: "another cta saying
   * steps (if available) it should show a dialog with the step by step of that
   * meal"). The same stroke footprints the menu used, so the card keeps one
   * icon vocabulary.
   */
  function _nextStepsHtml(mealName) {
    var label = _t('widget.hydration.onTrailStepsAria', 'Show the step-by-step for {name}')
      .replace('{name}', String(mealName || ''));
    return '<button type="button" class="ht-next-steps" data-ht-steps="' + _esc(mealName) + '"'
      + ' aria-label="' + _esc(label) + '">'
      + '<span class="ht-steps-ico" aria-hidden="true">' + _ico('svgFootprints') + '</span>'
      + '<span class="ht-next-steps-txt">' + _esc(_t('widget.hydration.onTrailStepsShort', 'Steps')) + '</span>'
      + '</button>';
  }

  /**
   * HOVER/FOCUS PREVIEW: pointing at "500 ml" shows what the pack would read
   * afterwards — the bar shrinks and the caption states the remainder — so the
   * amount is a fact BEFORE it is a press (user request 2026-12-04). Focus runs
   * the same path as the pointer: a hover-only preview is invisible to a
   * keyboard and on touch.
   */
  function _previewQuickAmount(ev, on) {
    try {
      var target = ev && ev.target;
      if (!target || typeof target.closest !== 'function') return;
      // THE CELL ITSELF PREVIEWS TOO (user request 2026-12-04: "show the
      // progress bar 'full' but when we hover over the drink cell we reduce it
      // so the user knows that if he clicks we will reduce the amount of
      // water"). The card's own press states the amount it logs, so pointing at
      // it shows the pack afterwards — the same preview the quick-menu amounts
      // have always had, on the control that actually logs.
      var item = target.closest('[data-ht-quick-ml]') || target.closest('[data-ht-next-ml]')
        || target.closest('[data-ht-next]');
      if (!item) return;
      var card = (typeof item.closest === 'function') ? item.closest('.ht-next') : null;
      if (!card || typeof card.querySelector !== 'function') return;
      // A COUNTED CARD PREVIEWS ONE MARK SHORT (user request 2026-12-14: "when
      // hover … show one element left as it would happen if we click on it … the
      // progressbar should show 4 bars full and 1 empty"). The press takes one
      // tab or one meal, so pointing at the card dims the last lit mark and
      // leaving lights it again — the same preview the water card gives its
      // bottle, on the control that actually logs.
      var pips = card.querySelector('[data-ht-pips]');
      if (pips) {
        var marks = (typeof pips.querySelectorAll === 'function') ? pips.querySelectorAll('.ht-pip') : [];
        if (!on) {
          // Moving between the card's own spans is not leaving the card.
          var relPip = ev && ev.relatedTarget;
          if (relPip && typeof item.contains === 'function' && item.contains(relPip)) return;
          for (var mi = 0; mi < marks.length; mi++) {
            if (marks[mi] && marks[mi].classList) marks[mi].classList.remove('is-preview-off');
          }
          return;
        }
        var lastLit = -1;
        for (var mj = 0; mj < marks.length; mj++) {
          var mark = marks[mj];
          if (!mark || !mark.classList) continue;
          mark.classList.remove('is-preview-off');
          if (mark.classList.contains('is-on')) lastLit = mj;
        }
        if (lastLit >= 0 && marks[lastLit] && marks[lastLit].classList) {
          marks[lastLit].classList.add('is-preview-off');
        }
        return;
      }
      var meter = card.querySelector('[data-ht-meter]');
      var cap = card.querySelector('[data-ht-meter-cap]');
      if (!meter) return;
      if (!on) {
        // Moving between an item's own spans is not leaving the item.
        var rel = ev && ev.relatedTarget;
        if (rel && typeof item.contains === 'function' && item.contains(rel)) return;
        meter.classList.remove('is-preview');
        if (meter._htCapBase != null && cap) cap.textContent = meter._htCapBase;
        return;
      }
      var left = Number(meter.getAttribute('data-ht-left'));
      var total = Number(meter.getAttribute('data-ht-total'));
      var ml = Number(item.getAttribute('data-ht-quick-ml') || item.getAttribute('data-ht-next-ml'));
      if (!(total > 0) || !isFinite(left) || !(ml > 0)) return;
      var after = Math.max(0, left - ml / 1000);
      var pct = Math.max(0, Math.min(100, (after / total) * 100));
      if (cap && meter._htCapBase == null) meter._htCapBase = cap.textContent;
      meter.style.setProperty('--ht-preview-w', pct.toFixed(1) + '%');
      meter.classList.add('is-preview');
      if (cap) {
        cap.textContent = _t('widget.hydration.meterAfter', '{n} after')
          .replace('{n}', _volumeText(after));
      }
    } catch (_) { /* a preview that cannot paint changes nothing */ }
  }

  /** Close every quick menu in the card, or all but the one named. */
  function _closeQuickMenus(host, except) {
    if (!host || typeof host.querySelectorAll !== 'function') return;
    var menus = host.querySelectorAll('[data-ht-quick-menu]');
    for (var i = 0; i < menus.length; i++) {
      var menu = menus[i];
      if (!menu || menu === except) continue;
      menu.hidden = true;
      var wrap = (typeof menu.closest === 'function') ? menu.closest('.ht-quick-wrap') : null;
      var btn = (wrap && typeof wrap.querySelector === 'function')
        ? wrap.querySelector('[data-ht-quick]') : null;
      if (btn && typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', 'false');
    }
  }

  function _onTrailHtml(nData) {
    // ONE NEXT ELEMENT (user request 2026-12-13): the trip's earliest intake, of
    // whatever kind. Two cards answered "what do I do now" twice with two
    // different times, and the reader had to work out which was sooner — the
    // timeline already knows.
    var next = _nextAdviceAny();
    var s = null;
    try { s = (typeof onTrailCardSummary === 'function') ? onTrailCardSummary() : null; } catch (_) { s = null; }
    // One resupply answer: it is one route and one next stop.
    var resupplyName = next ? _nextResupplyLabel() : '';
    // The cards ARE the log and the supply now, so the standalone "what is left"
    // line, the "Plan & portions" pill and the day's log row are gone from this
    // layout (user request 2026-12-02). The planner is still one press away on
    // the widget's own expand control, and the full view still prints it.
    return '<div class="ht-trail">'
      + (next
        ? '<div class="ht-next-stack">'
            + _nextAdviceCardHtml(_adviceKind(next), next, s, resupplyName)
          + '</div>'
        : '')
      + '</div>';
  }

  /** The on-trail block's doors: a recommendation opens the log on its group, a
   *  meal's Steps opens the guide directly, and the quiet link is the planner. */
  function _wireOnTrailNext(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var host = null;
    try { host = slotEl.querySelector('.ht-trail'); } catch (_) { host = null; }
    if (!host || host._wired || typeof host.addEventListener !== 'function') return;
    host._wired = true;
    host.addEventListener('click', function (e) {
      var target = e && e.target;
      if (!target || typeof target.closest !== 'function') return;
      var steps = target.closest('[data-ht-steps]');
      if (steps) {
        var meal = steps.getAttribute('data-ht-steps');
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        _closeQuickMenus(host, null);
        try { openOnTrailDialog({ guide: meal }); } catch (_) { /* no dialog seam */ }
        return;
      }
      // A press inside the quick menu: the row IS the log.
      var quickPick = target.closest('[data-ht-quick-ml]');
      if (quickPick) {
        var pickMl = Number(quickPick.getAttribute('data-ht-quick-ml'));
        var logged = 0;
        try {
          logged = (typeof logOnTrailUse === 'function') ? (logOnTrailUse(pickMl) || 0) : 0;
        } catch (_) { logged = 0; }
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        _closeQuickMenus(host, null);
        if (logged > 0) {
          try {
            if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
              window.globalShowToast(_t('widget.hydration.quickDone', '\u{1F4A7} Logged {n} ml of water')
                .replace('{n}', String(logged)));
            }
          } catch (_) { /* no toast seam */ }
          try { _remountSoon(); } catch (_) { /* no slot */ }
        }
        return;
      }
      // Take the last drink back: the dialog's own undo, one ledger.
      var quickUndo = target.closest('[data-ht-quick-undo]') || target.closest('[data-ht-next-undo]');
      if (quickUndo) {
        var tookBack = 0;
        try {
          tookBack = (typeof undoOnTrailUse === 'function') ? (undoOnTrailUse() || 0) : 0;
        } catch (_) { tookBack = 0; }
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        _closeQuickMenus(host, null);
        if (tookBack > 0) {
          try {
            if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
              window.globalShowToast(_t('widget.hydration.quickUndone', '\u21A9 Took back {n} ml of water')
                .replace('{n}', String(tookBack)));
            }
          } catch (_) { /* no toast seam */ }
          try { _remountSoon(); } catch (_) { /* no slot */ }
        }
        return;
      }
      // The way to the full list — the dialog's own water card.
      var quickMore = target.closest('[data-ht-quick-more]');
      if (quickMore) {
        // The item names its own group: the food card's door opens the meals.
        var moreGroup = String(quickMore.getAttribute('data-ht-quick-more') || 'water');
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        _closeQuickMenus(host, null);
        try { openOnTrailDialog({ group: moreGroup }); } catch (_) { /* no dialog seam */ }
        return;
      }
      // The small door itself: open its menu, close the other card's.
      var quickBtn = target.closest('[data-ht-quick]');
      if (quickBtn) {
        var wrapEl = (typeof quickBtn.closest === 'function') ? quickBtn.closest('.ht-quick-wrap') : null;
        var menuEl = (wrapEl && typeof wrapEl.querySelector === 'function')
          ? wrapEl.querySelector('[data-ht-quick-menu]') : null;
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        // A DOOR WITH NO MENU IS A DOOR TO THE LOG: the dialog owns every
        // amount AND every group, so `log` opens it unfiltered — the shortcut
        // for logging anything or restocking a bottle by hand (user request
        // 2026-12-13).
        if (!menuEl) {
          var doorKind = String(quickBtn.getAttribute('data-ht-quick') || 'log');
          var doorOpts = doorKind === 'log' ? {}
            : { group: doorKind === 'food' ? 'meals' : (doorKind === 'water' ? 'water' : doorKind) };
          try { openOnTrailDialog(doorOpts); } catch (_) { /* no dialog seam */ }
          return;
        }
        if (menuEl) {
          var opening = !!menuEl.hidden;
          _closeQuickMenus(host, menuEl);
          menuEl.hidden = !opening;
          quickBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
          if (opening && typeof menuEl.querySelector === 'function') {
            var first = menuEl.querySelector('[data-ht-quick-ml]');
            if (first && typeof first.focus === 'function') {
              try { first.focus(); } catch (_) { /* focus is a nicety */ }
            }
          }
        }
        return;
      }
      // Any other press closes the menus: one open menu at a time.
      _closeQuickMenus(host, null);
      var next = target.closest('[data-ht-next]');
      if (!next) return;
      var group = next.getAttribute('data-ht-next-group') || '';
      if (e.preventDefault) e.preventDefault();
      if (e.stopPropagation) e.stopPropagation();
      // THE ROW IS THE LOG (user request 2026-12-04): the press records the
      // amount/meal the card is asking for. The full sheet is one press behind
      // the caret beside it, so a fast drink no longer costs a dialog — and
      // "Log" now says what it does.
      var rowMl = Number(next.getAttribute('data-ht-next-ml'));
      // ANSWERING THE RECOMMENDATION IS PART OF LOGGING IT. The day's flag is
      // keyed by the advice row, and the timeline reads the same flag to tick
      // its row and to stop offering it — so the card marks the key it pressed
      // (user report 2026-12-14: "I consumed [it] but [the card] … is not
      // updated"). A press that could not write the flag still logged its item.
      var nextKey = String((next.getAttribute && next.getAttribute('data-ht-next-key')) || '');
      var markAdviceDone = function () {
        if (!nextKey) return;
        try {
          var st = (typeof window !== 'undefined') ? window.hnpConsumptionStore : null;
          if (!st || typeof st.setConsumption !== 'function') return;
          var iso = (typeof todayISO === 'function') ? todayISO() : '';
          if (iso) st.setConsumption(iso, nextKey, true);
        } catch (_) { /* no store → the item is still logged */ }
      };
      if (group === 'water' && rowMl > 0) {
        var used = 0;
        // THE ANIMALS' DRINK IS THEIRS (user request 2026-12-14: the pet water
        // card needed a bar). A pet press writes the pet's own row, so the tank
        // it asks from moves; the walker's own drink stays in the day's ledger.
        var nextKind = String((next.getAttribute && next.getAttribute('data-ht-next')) || '');
        if (nextKind === 'petWater') {
          var petRowName = '';
          try { petRowName = String((onTrailCardSummary() || {}).petWaterRowName || ''); } catch (_) { petRowName = ''; }
          try {
            used = (petRowName && typeof logOnTrailPart === 'function')
              ? (logOnTrailPart(petRowName, rowMl) || 0) : 0;
          } catch (_) { used = 0; }
          // NO ROW NAME, STILL A DRINK (user report 2026-12-14: the pet card
          // answered the press with "Cannot log — try again"). The card draws its
          // tank from the advice's own sentence when the planner's row is not in
          // the pack list, and in that case there is no row name to write — so
          // the day's water ledger takes the amount instead of the press failing.
          if (!(used > 0) && typeof logOnTrailUse === 'function') {
            try { used = logOnTrailUse(rowMl) || 0; } catch (_) { used = 0; }
          }
        } else {
          try { used = (typeof logOnTrailUse === 'function') ? (logOnTrailUse(rowMl) || 0) : 0; } catch (_) { used = 0; }
          // THE PACK'S BOTTLE IS THE SECOND LEDGER (user request 2026-12-14: the
          // press "should use / consume the 240 ml of water directly, without
          // opening any dialogs"). When the day's own water entry refuses the
          // amount, the row the card draws its bar from takes it — the same row
          // the sheet would have written — instead of the sheet opening.
          if (!(used > 0)) {
            var waterRow = '';
            try { waterRow = String((onTrailCardSummary() || {}).waterRowName || ''); } catch (_) { waterRow = ''; }
            try {
              if (waterRow && typeof logOnTrailPart === 'function') used = logOnTrailPart(waterRow, rowMl) || 0;
            } catch (_) { used = 0; }
          }
        }
        if (used > 0) {
          markAdviceDone();
          try {
            if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
              window.globalShowToast(_t('widget.hydration.quickDone', '\u{1F4A7} Logged {n} ml of water')
                .replace('{n}', String(used)));
            }
          } catch (_) { /* no toast seam */ }
          try { _remountSoon(); } catch (_) { /* no slot */ }
          return;
        }
        // NEITHER SEAM COULD WRITE: say so, and keep the sheet shut. A drink is
        // not a form, so opening the dialog was a second press for the same act
        // (user request 2026-12-14).
        try {
          if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('widget.hydration.logFailed', 'Could not log {n} ml — try again')
              .replace('{n}', String(rowMl)));
          }
        } catch (_) { /* no toast seam */ }
        return;
      }
      var rowMeal = String(next.getAttribute('data-ht-next-meal') || '');
      if (group === 'meals' && rowMeal) {
        var ate = false;
        try {
          ate = (typeof toggleOnTrailItem === 'function') ? (toggleOnTrailItem(rowMeal) === true) : false;
        } catch (_) { ate = false; }
        if (ate) {
          markAdviceDone();
          try {
            if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
              window.globalShowToast(_t('widget.hydration.mealDone', '\u{1F37D} Logged {name}')
                .replace('{name}', rowMeal));
            }
          } catch (_) { /* no toast seam */ }
          try { _remountSoon(); } catch (_) { /* no slot */ }
          return;
        }
      }
      // A TAB IS CONSUMED, NOT EXPLAINED (user request 2026-12-14: "the log cta
      // should 'consume' the item"). The press writes the pack's own row through
      // the log's ONE owner, so the pips, the plan's count and the timeline row
      // all move together — the sheet was an extra step for a one-tablet act.
      if (group === 'electrolytes') {
        var tabRow = '';
        try { tabRow = String((onTrailCardSummary() || {}).tabsRowName || ''); } catch (_) { tabRow = ''; }
        var tookTab = 0;
        try {
          tookTab = (tabRow && typeof logOnTrailUnits === 'function')
            ? (logOnTrailUnits(tabRow, 1) || 0) : 0;
        } catch (_) { tookTab = 0; }
        if (tookTab > 0) {
          markAdviceDone();
          try {
            if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
              window.globalShowToast(_t('widget.hydration.tabDone', '\u26A1 Logged {n} electrolyte tab')
                .replace('{n}', String(tookTab)));
            }
          } catch (_) { /* no toast seam */ }
          try { _remountSoon(); } catch (_) { /* no slot */ }
          return;
        }
      }
      // No seam to log with, or an advice that names no planner item: the sheet
      // is the honest fallback, never a press that does nothing.
      try { openOnTrailDialog({ group: group }); } catch (_) { /* no dialog seam */ }
    });
    // The amount preview follows the pointer AND the keyboard.
    host.addEventListener('pointerover', function (e) { _previewQuickAmount(e, true); });
    host.addEventListener('pointerout', function (e) { _previewQuickAmount(e, false); });
    host.addEventListener('focusin', function (e) { _previewQuickAmount(e, true); });
    host.addEventListener('focusout', function (e) { _previewQuickAmount(e, false); });
  }

  function mountHydrationTrackerWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    // Refresh the live-sync targets and bind the document listener on first
    // mount (Gear Pack pattern) — later mounts only update the target slot.
    _htHydSlot = slotEl;
    _htHydProps = props;
    _htConsumeSlot = slotEl;
    _htConsumeProps = props;
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !_htHydDocWired) {
      _htHydDocWired = true;
      document.addEventListener('td:hydration-changed', function () {
        _remountSoon();
      });
      // WHAT THE DAY TOOK, FROM ANY SURFACE (user report 2026-12-14: "I consumed
      // [the tab in the timeline] but [the card] … is not updated"). The next
      // card asks the timeline for the day's first open item, and the day's log
      // is the consumption store — which announces every write. Nothing was
      // bound to it, so the card kept asking for the tablet already taken until
      // the panel remounted.
      document.addEventListener('td:hnp-consumption-changed', function () {
        _remountSoon();
      });
      document.addEventListener('td:intake-changed', function () {
        _remountSoon();
      });
      // …and when the PLANNER steps Water Carry / electrolytes: those are plan
      // figures this card states, so the same re-mount applies (user report:
      // the collapsed card kept the engine's 0.7 L after the planner said 1.0).
      document.addEventListener('td:hnp-plan-adjust-changed', function () {
        _remountSoon();
      });
      // THE START IS THE ONE CHANGE THIS CARD MUST HEAR (user report
      // 2026-12-03: "the trip started, but this doesn't seem to be notified").
      // Before the start the card states the plan's targets; after it, the day's
      // log. The start writes the confirm state and announces it on this event
      // (`atSaveConfirmState`), the same signal the Trip Dialer follows — so a
      // card mounted while the trip was still pre-deploy follows the start
      // instead of keeping its pre-start layout until the next navigation.
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('at:confirm-state-changed', function () {
          _remountSoon();
        });
      }
    }

    var draft = props.draft || readTripDraft() || {};
    // WHICH scenario this card states:
    //
    //   • 'trip'  — the trip's OWN PLAN: while in the Active Trip it is the
    //               trip's total and nothing is dialled; once a trip is
    //               deployed it stays the answer on the dashboard too, because
    //               the dashboard card and the trip must state ONE plan (user
    //               request 2026-11-22). It is the plan the planner, the Gear
    //               Pack and the Active Trip already state:
    //               `frozenTripResult()` — the plan the trip STARTED with;
    //   • 'saved' — replaced above, plus the ONE shared dashboard scenario
    //               (`dashboardScenario`: this draft + the profile + the stored
    //               patch), stated per day like every other dashboard figure;
    //   • 'draft' — no dialled scenario: the draft through the same engine,
    //               per day;
    //   • 'none'  — no engine on the page (partial boot): the heuristic below.
    //
    // Every branch runs the SAME `calculateScenario`. Only the input differs,
    // which is what stops the card, the panel and the widget disagreeing.
    var scen = null;
    var scenScope = 'none';   // none | trip | saved | draft
    var engineReady = false;
    try {
      engineReady = typeof window !== 'undefined' && !!window.NUTRITION_CONFIG;
    } catch (_) { engineReady = false; }
    // The plan this trip states, if it has started. Read here (not inside a
    // branch) because BOTH the Active Trip and the dashboard card answer with
    // it: a dialled dashboard scenario is a sandbox question, and it must not
    // restate the trip's figures while that trip is running.
    var frozenPlan = null;
    try { frozenPlan = frozenTripResult(); } catch (_) { frozenPlan = null; }
    if (engineReady) {
      try {
        if (_inActiveTrip() || frozenPlan) {
          // THE TRIP'S PLAN, via the SAME function the planner, the pack, the
          // Active Trip chips, the dialer and the radar ask: `tripPlanResult`
          // (frozen plan, else the engine on the trip draft). This used to
          // answer `tripDraftScenario(draft, { weatherPrimary: true })` here
          // while the planner answered `readTripDraftScenario()` — two
          // temperature resolutions of one draft, which is how this card could
          // read 1.1 L beside the planner's 0.4 L for the same day out (user
          // report 2026-11-22).
          scen = tripPlanResult(draft);
          scenScope = 'trip';
        } else if (readDashboardScenario()) {
          // The user dialled a scenario in the planner: state THAT one. It used
          // to be rebuilt here from the raw saved object (no draft base, no
          // profile), so the card and the panel could answer the same "what if"
          // with different numbers.
          //
          // The scenario comes from the ONE sandbox resolver, which refuses
          // while a trip runs (user instruction 2026-11-22: "never carry the
          // dashboard hydration simulation data into the active trip"). This
          // branch only runs with no trip, so a refusal here is unreachable —
          // and if it ever became reachable, the card states the draft's own
          // plan rather than a simulation.
          var sandboxScen = sandboxScenario(draft);
          scen = calculateScenario(sandboxScen || tripDraftScenario(draft));
          scenScope = sandboxScen ? 'saved' : 'draft';
        } else {
          // Dashboard with no dialled scenario: the user's own DRAFT, through
          // the SAME engine the planner runs, expressed per day.
          //
          // Before this branch the dashboard fell through to a private model
          // (`getHydrationData`/`getNutritionData`) whose bases were invented
          // here: 2.5/3.5/5.5 L by effort grade, ×0.85 for solo, kcal on a
          // separate 2,200/2,800/3,600 table. Measured against the planner for
          // one ordinary hiking draft, the two disagreed (3.4 L/day here vs the
          // planner's own per-day figure) — on the same screen, about the same
          // draft. The heuristic is now the FALLBACK for a page without the
          // engine (partial boot, Node suites), never a second model in the app.
          scen = calculateScenario(tripDraftScenario(draft));
          scenScope = 'draft';
        }
      } catch (_) { scen = null; scenScope = 'none'; }
    }
    // Dashboard scenario badge — the numbers come from the user's dialled
    // scenario, not demo data, so the weather demo pill is never shown there
    // (user request: "if dashboard don't show the demo data badge, instead use
    // a Your scenario badge"). The badge is informational only.
    var hasSavedScen = scenScope === 'saved';
    // A trip's scenario is a TRIP TOTAL; this card is a dashboard card, so a
    // dashboard scenario is shown per day — the same arithmetic the planner's
    // own per-day figures use, not a different model's answer.
    var perDay = scenScope === 'draft' || scenScope === 'saved';
    var scenDiv = perDay ? Math.max(1, Number(scen && scen.tripDays) || 1) : 1;
    var planAdj = _readPlanAdjust(draft);
    var hData = scen ? _scenarioData(scen, scenDiv, planAdj) : getHydrationData(draft);
    var nData = scen
      ? {
          cals: Math.round((Number(scen.totalCalories) || 0) / scenDiv),
          foodKg: (Number(scen.foodKg) || 0) / scenDiv
        }
      : getNutritionData(draft, hData);
    // The draft-derived per-day card keeps the CONTEXT line the heuristic used to
    // own (the heat/cold advisory or the effort band): the scenario's label is a
    // pace, and losing "Heat advisory · 30 °C" to gain a consistent number would
    // trade one missing fact for another. A DIALED scenario states its own
    // opposition ("hot", "easy"), so it keeps the scenario's label.
    if (scenScope === 'draft') {
      var ctx = getHydrationData(draft);
      hData.label = ctx.label;
      hData.tempC = ctx.tempC;
      hData.envMult = ctx.envMult;
    }
    var scenTotals = scenScope === 'trip';
    // The meal half, from the ONE summary the full widget also reads. The
    // dashboard scenarios are handed over — `saved` is now built from the same
    // draft base and profile as `draft`, so it IS the panel's own input (it was
    // a bare sandbox before Part B). The Active Trip scenario is left out: it is
    // weather-primary (the card's headline choice) while the panel measures
    // coverage against the standard resolution, and passing it would let the
    // card's percentage differ from the panel's for the same picks.
    var brief = null;
    try { brief = mealPlanBrief(draft, (scenScope === 'draft' || scenScope === 'saved') ? scen : null); } catch (_) { brief = null; }
    // The orb is a RESERVOIR of the amount planned, not a progress meter:
    // until consumption is logged there is no done share to draw, and the old
    // pace×100 fill read as progress against a scale it never measured (a
    // 0.13 L/h pace showed 20%). A plan with water is a full orb; the
    // consumption row below is the card's only progress statement.
    var waterPct = Number(hData.water) > 0 ? 100 : 0;
    // The water the trip needs beyond the carry: the plan's own shortfall, so
    // the pair under the figure is measured by the same rule as the resupply
    // badge and the warning line below.
    var waterShortL = 0;
    try { waterShortL = Number(_resupplyShortfalls(scen).waterL) || 0; } catch (_) { waterShortL = 0; }
    var waterPairHtml = '';
    if (waterShortL > 0 && Number(hData.water) > 0) {
      var _capPair = Number(scen && scen.resupply && scen.resupply.waterCarryCapacityL) || 0;
      var _carryPairL = Number(hData.water);
      var _needPairL = _carryPairL + waterShortL;
      if (_capPair > 0 && _carryPairL > _capPair) { _needPairL = _carryPairL; _carryPairL = _capPair; }
      var carryParts = _volumeParts(_carryPairL);
      var needParts = _volumeParts(_needPairL);
      if (carryParts.unit === needParts.unit) {
        var pairTxt = carryParts.amount + ' / ' + needParts.amount + ' ' + needParts.unit;
        var pairTitle = _t('widget.hydration.waterCarryNeedTitle',
          'Water to carry {carry} — {need} needed with the restock on the way')
          .replace('{carry}', carryParts.amount + ' ' + carryParts.unit)
          .replace('{need}', needParts.amount + ' ' + needParts.unit);
        waterPairHtml = '<span class="ht-water-pair" title="' + _esc(pairTitle) + '" aria-label="' + _esc(pairTitle) + '">'
          + _esc(pairTxt) + '</span>';
      }
    }

    // Collapsed (mini) headline: the two numbers a hiker scans for at a
    // glance — total water to carry and the per-hour pace. The headline is the
    // VOLUME (the same formatted pair the orb states, so the collapsed and open
    // cards can never spell one figure two ways); the line beside it is the
    // pace plus the scenario the pace came from. It used to be a bare `{n}%`
    // fed by the orb's decorative fill, so the biggest thing on the collapsed
    // card was a number with no scale.
    var rateTxt = _rateText(hData.rate);
    var labelTxt = hData.label;
    if (scen && rateTxt) {
      // The scenario label embeds the pace; the line beside the headline states
      // it (formatted) already, so drop the copy the label carries — matched by
      // BUILDING the same text rather than by a digit pattern, so a pace that
      // renders with one decimal (1.2 L/h) dedupes exactly like one with two.
      labelTxt = String(labelTxt).replace(' · ' + rateTxt, '');
    }
    // The collapsed line is the pace FIRST and then the scenario or weather it
    // was derived from — the same order the open card's caption uses, and the
    // only place either appears while the card is collapsed (the sub line is
    // hidden in that state).
    var miniName = rateTxt + (labelTxt ? ' · ' + labelTxt : '');
    // Electrolyte tabs: the widget's own promise is "water target,
    // electrolytes, and calorie estimate" — the tabs were computed but
    // never rendered. Surface them in the collapsed card so the mini
    // carries the same 3 facts as the full planner (user request: "mini
    // mode needs improvements").
    // AGREE IN NUMBER: "1 tabs" was the mini's own grammar (user report:
    // "duplicated data. we need the meals/nutrition too" — the line read
    // "725 kcal · 1 tabs · 3 servings · 3 ingredients to buy · total").
    var lytesCount = Math.round(Number(hData.lytes) || 0);
    var lytesTxt = (lytesCount > 0)
      ? ' · ' + lytesCount + ' ' + (lytesCount === 1
          ? _t('widget.hydration.tabShort', 'tab')
          : _t('widget.hydration.tabsShort', 'tabs'))
      : '';
    // The mini also says how much FOOD the trip is adding (user request: "mention
    // also how many meals we are adding"): the servings the planner's own line
    // counts, so the collapsed card and the plan cannot disagree about the number.
    var miniServings = (brief && brief.hasPicks) ? Number(brief.servings) || 0 : 0;
    var mealsTxt = miniServings > 0
      ? ' · ' + miniServings + ' ' + (miniServings === 1
          ? _t('widget.hydration.servingShort', 'serving')
          : _t('widget.hydration.servingsShort', 'servings'))
      : '';
    // …AND HOW MUCH OF THE DAY THOSE MEALS COVER. A serving count says how many
    // bags are in the plan; the coverage is the nutrition half of the question
    // the card exists to answer, and it is the planner's own figure (MealPlanBrief)
    // so the mini and the panel cannot state two percentages for one plan.
    var coverageTxt = '';
    if (brief && brief.hasPicks) {
      var covPct = Math.round(Number(brief.coveragePct) || 0);
      if (covPct > 0) {
        coverageTxt = ' · ' + _t('widget.hydration.planCoverage', '{pct}% of the day')
          .replace('{pct}', String(covPct));
      }
    }
    var shopInfo = _shoppingInfo(draft);
    var buyTxt = '';
    if (shopInfo && Number(shopInfo.total) > 0) {
      buyTxt = shopInfo.toBuy > 0
        ? ' · ' + _t('widget.hydration.readyIngredientsToBuy', '{n} ingredients to buy').replace('{n}', String(shopInfo.toBuy))
        : ' · ' + _t('widget.hydration.readyIngredientsBought', 'All ingredients bought');
    }
    // THE SCOPE WORD QUALIFIES THE KCAL, IT DOES NOT CLOSE THE LINE. It used to
    // trail every other fact, so the collapsed card ended on "… 3 ingredients to
    // buy · total", which reads as a fragment and repeats what the kcal beside
    // it already meant (user report). Now: "725 kcal total · 1 tab · 3 servings
    // · 124% of the day · 3 ingredients to buy".
    var scopeTxt = scenTotals
      ? ' ' + _t('widget.hydration.compactTotal', 'total')
      : (scen ? ' ' + _t('widget.hydration.perDay', 'per day') : '');
    var miniSub = nData.cals.toLocaleString() + ' kcal' + scopeTxt
      + lytesTxt
      + mealsTxt
      + coverageTxt
      + buyTxt
      + ((scenTotals || scen) ? '' : ' · est. nutrition');

    // THE COLLAPSED CARD STATES THE WHOLE WATER FIGURE (user request 2026-12-12:
    // "we show 3.0L. but we also need to add the total water needed for the
    // trip. 3.0L/4.3L in this case. and a resupply needed badge"). The big number
    // is what the bag CARRIES; the pair beside it is what the trip NEEDS, and the
    // badge names what has to be collected on the way. All three read the plan's
    // own shortfall, so the mini, the orb's pair and the warning line cannot
    // state three answers for one trip.
    var miniNeedHtml = '';
    var miniResupplyHtml = '';
    var _miniCarryL = Number(hData.water) || 0;
    var _miniTotalL = _miniCarryL + waterShortL;
    var _miniCap = Number(scen && scen.resupply && scen.resupply.waterCarryCapacityL) || 0;
    if (_miniCap > 0 && _miniCarryL > _miniCap && waterShortL > 0) {
      // Over cap: carry is cap, total is adjusted need.
      _miniTotalL = _miniCarryL;
      _miniCarryL = _miniCap;
    }
    if (waterShortL > 0 && _miniCarryL > 0) {
      var miniNeed = _volumeParts(_miniTotalL);
      var miniCarryParts = _volumeParts(_miniCarryL);
      hData.vol = miniCarryParts;
      hData.volText = _volumeText(_miniCarryL);
      miniNeedHtml = '<span class="ht-mini-need"> / ' + _esc(miniNeed.amount + ' ' + miniNeed.unit) + '</span>';
      // The collapsed copy wears its OWN modifier, so a surface counting the
      // two carry-tile pills cannot mistake this one for a third tile.
      miniResupplyHtml = '<span class="ht-mini-resupply">'
        + String(_resupplyBadgeHtml('water', scen)).replace('class="ht-resupply-badge"', 'class="ht-resupply-badge ht-mini-badge"')
        + '</span>';
    }
    var miniPreview = '<div class="widget-mini-preview ht-mini-preview">'
      + '<div class="ht-mini-row">'
        + '<span class="mp-ico" aria-hidden="true">' + _ico('svgDroplet') + '</span>'
        + '<span class="ht-mini-fig">'
          + '<span class="ht-mini-fig-num">' + _esc(hData.vol.amount) + '</span>'
          + '<span class="ht-mini-fig-unit">' + _esc(hData.vol.unit) + '</span>'
          + miniNeedHtml
        + '</span>'
        + miniResupplyHtml
        + '<div class="ht-mini-info">'
          + '<span class="ht-mini-label">' + _esc(miniName) + '</span>'
          + '<span class="ht-mini-sub">' + miniSub + '</span>'
        + '</div>'
      + '</div>'
    + '</div>';

    // The log row is the SAME door in both layouts (briefing: the targets pill;
    // on trail: the On-trail log), so it is built once and placed by each
    // branch — no second copy to drift.
    var logRowHtml = (function () {
      if (_inActiveTrip()) {
        // A LOG ROW NEEDS A STARTED TRIP (user request 2026-11-20). Before
        // the start the card states the plan's targets instead.
        if (!_tripHasStarted()) {
          return (draft && (draft.waterTargetL != null || draft.kcalTarget != null))
            ? _targetsPillHtml(draft) : '';
        }
        var today = new Date();
        var y = today.getFullYear();
        var m = String(today.getMonth() + 1).padStart(2, '0');
        var d = String(today.getDate()).padStart(2, '0');
        return _consumptionChipHtml(y + '-' + m + '-' + d);
      }
      if (draft && (draft.waterTargetL != null || draft.kcalTarget != null)) {
        return _targetsPillHtml(draft);
      }
      return '';
    })();
    // ON TRAIL's own layout: next advice + what is left + resupply, instead of
    // the briefing's carry targets and pack/meal doorways (user request
    // 2026-11-25). The log row and the resupply warning are shared by both.
    var onTrail = _inActiveTrip() && _tripHasStarted();
    // THE TRIP'S FUELLING SUMMARY (user instruction 2026-12-12: "move here:
    // class=widget hydration-tracker-widget"). Read from the plan the trip
    // holds and the day's log — never re-derived here — so this card states the
    // same water, food and tabs the rest of the app does. A surface that cannot
    // read the plan draws nothing rather than an empty frame.
    var fuelHtml = '';
    try { fuelHtml = renderTripFuelSummary() || ''; } catch (_) { fuelHtml = ''; }
    var bodyHtml = onTrail
      // On trail the CARDS are the log: the day's log row that used to sit beside
      // them repeated the press the water and food cards already offer (user
      // request 2026-12-02). The plan's own resupply warning still follows.
      // THE NEXT ELEMENT LEADS, THE TRIP SUMMARY FOLLOWS (user request
      // 2026-12-13: "move the class=\"wr-fuel\" to be below class=\"ht-trail\"").
      // On trail the question is "what do I do now"; what the day holds is the
      // context under it.
      ? ('<div class="ht-body">' + _onTrailHtml(nData) + fuelHtml + '</div>')
      : '<div class="ht-body">'
      // ── THE TWO NUMBERS, AS PEERS ───────────────────────────────────────
      // Water and fuel are both "what you carry", so they get equal tiles
      // instead of a big orb with a column squeezed beside it (user request
      // 2026-11-20: "re layout the whole widget … especially the CTAs and the
      // fuel to carry … simplify it"). Each tile states its figure, its unit
      // and the one word that places it (to carry / per day).
      + '<div class="ht-visual" role="img" aria-label="' + _esc(scenTotals
          ? _t('widget.hydration.tripWaterAria', 'Trip fuel {cals} calories and water {water} liters total ({rate})')
            .replace('{water}', hData.water).replace('{rate}', _rateText(hData.rate)).replace('{cals}', nData.cals)
          : _t('widget.hydration.waterTargetAria', 'Fuel target {cals} calories and water target {water} liters')
            .replace('{water}', hData.water).replace('{cals}', nData.cals)) + '">'
        // FUEL LEADS (user request 2026-11-22: "swap the cells so we show the
        // fuel before the water to carry"): the energy figure is the one a
        // reader checks against the meals, and the water tile follows it. The
        // grid is two equal columns, so the markup order IS the reading order —
        // no CSS `order` games.
        + '<div class="ht-stat ht-stat--fuel">'
          + '<div class="ht-fuel">'
            + '<span class="ht-fuel-icon" aria-hidden="true">' + _ico('svgFlame') + '</span>'
            // A STATED figure, not a gauge (same trim as the planner's trip
            // estimate): no bar, no percentage scale, no protein estimate.
            + '<strong class="ht-fuel-value" id="ht-cals" data-bind="ht-cals">' + nData.cals.toLocaleString() + '<span class="ht-fuel-unit"> kcal</span></strong>'
            + '<div class="ht-fuel-caption"><span>' + _esc(scenTotals ? _t('widget.hydration.compactTotal', 'total') : _t('widget.hydration.perDay', 'per day')) + '</span></div>'
            // THE WEIGHT OF THAT FUEL. "Fuel to carry" is a question about the
            // pack, and the gear checklist answers it in kilograms ("0.25 kg"),
            // so a tile stating kilocalories alone was the one surface that
            // named energy and never the load — a reader had to convert
            // (~4 kcal/g) to know what goes in the bag (user report 2026-11-22:
            // "mentioned here the kgs or grams"). Units only, so no locale
            // string is needed; it is the scenario's own `foodKg`, so it moves
            // with the same plan the kcal figure does.
            + '<span class="ht-fuel-kg">≈ ' + _esc(String(Math.round((Number(nData.foodKg) || 0) * 100) / 100)) + ' kg</span>'
          + '</div>'
          + '<span class="ht-stat-lbl">' + _esc(scenTotals
            ? _t('widget.hydration.fuelToCarry', 'Fuel to carry')
            : _t('widget.hydration.fuelPerDay', 'Fuel per day')) + '</span>'
          // NO RESTOCK BADGE BESIDE THE HERO (user report 2026-12-12: "we are
          // showing duplicated info"). The trip summary's resupply tile states
          // the shortfall, and the collapsed mini keeps its own badge because
          // the summary is not on screen there.
        + '</div>'
        + '<div class="ht-stat ht-stat--water">'
          + '<div class="ht-water-orb" style="--ht-water-pct:' + waterPct + '%" title="' + _esc(hData.volText + ' ' + (scenTotals ? _t('widget.hydration.compactTotal', 'total') : _t('widget.hydration.perDay', 'per day'))) + '">'
            + '<div class="ht-water-fill" aria-hidden="true"></div>'
            // ONE LINE: the amount and its unit used to stack in a column, so
            // "3,0" sat over a lone "L" and the orb read as two figures (user
            // report 2026-12-12: "1 line instead of 2"). They are one figure,
            // so they are one baseline row.
            + '<div class="ht-water-content">'
              + '<span class="ht-water-fig">'
                + '<span class="ht-amt" id="ht-amt" data-bind="ht-amt">' + _esc(hData.vol.amount) + '</span>'
                + '<span class="ht-unit">' + _esc(hData.vol.unit) + '</span>'
              + '</span>'
              // CARRY / NEEDED (user request 2026-12-12: "include the carry and
              // the resupply needed i.e. 3L/4.2L"). The number above is what
              // goes in the bag; this states the whole of the trip's water —
              // the carry plus what has to be collected on the way — on ONE
              // line, and only when there IS a restock, so a plan that carries
              // everything is never given "3,0 L / 3,0 L".
              + waterPairHtml
            + '</div>'
          + '</div>'
          + '<span class="ht-stat-lbl">' + _esc(scenTotals
            ? _t('widget.hydration.waterToCarry', 'Water to carry')
            : _t('widget.hydration.waterPerDay', 'Water per day')) + '</span>'
          // (the restock is the trip summary tile's statement — see above)
        + '</div>'
      + '</div>'
      // THE TRIP SUMMARY FOLLOWS THE TWO NUMBERS (user request 2026-12-14:
      // "show class=\"wr-fuel\" below class=\"ht-visual\""). The tiles answer what
      // the trip holds; they read as the context under the figures they explain,
      // not as a heading over them.
      + fuelHtml
      // The scenario caption ("Hike · 2h · 0,11 L/h") is not rendered (user
      // request 2026-11-22: hide it). The figures it described still come from
      // that scenario — it was only a restatement of the inputs under them.
      // ── THE TWO DOORWAYS, SIDE BY SIDE ──────────────────────────────────
      // They used to be four full-width rows stacked under the numbers. The
      // meal plan and the gear pack are peers ("the plan, made real"), so they
      // get one row of equal cards; a card on its own (the dashboard has no
      // pack line) spans that row instead of sitting in half of it.
      + (function () {
          var mealsCard = mealPlanLineHtml(brief, _t, _esc, shopInfo);
          if (!mealsCard) return '';
          return '<div class="ht-actions">' + mealsCard + '</div>';
        })()
      // Readiness (packed progress on the dashboard, ingredients to buy
      // everywhere) — the two gaps a reader hit before starting.
      + _buildReadinessHtml(draft, shopInfo, !!mealPlanLineHtml(brief, _t, _esc, shopInfo))
      // ── HNP consumption (PR 3) ─────────────────────────────────────────
      // On-trip: consumption chip "X of Y items consumed today".
      // Briefing: read-only targets pill below the water/kcal chips.
      + logRowHtml
    + '</div>';

    // Dashboard: the weather demo-data badge is NEVER shown (user request:
    // "if dashboard don't show the demo data badge") — the numbers come
    // from the heuristic or the user's own mocked scenario, so a demo
    // provider flag would be misleading. When a saved mock scenario drives
    // the card, an informational "Your scenario" pill replaces it. Live-trip
    // keeps the demo badge (it genuinely flags provider demo data there).
    var metaHtml = _inActiveTrip() ? _demoBadgeHtml() : (hasSavedScen ? _scenarioBadgeHtml() : '');
    // Pass the badge as opts.metaHtml, NOT the positional `meta` arg:
    // BaseWidget.header wraps the positional meta in <span class="w-meta">,
    // and the global .w-meta rule paints that wrapper cyan — so the gold
    // .plugin-demo-badge pill showed inside a blue capsule (user report).
    // metaHtml renders raw (same as WeatherTimeline).
    var h = window.BaseWidget.header(_ico('svgDroplet'), 'Hydration & Nutrition', null, {
      titleId: 'ht-widget-title',
      i18nKey: 'widget.title.hydration',
      metaHtml: metaHtml
    });

    // miniPreview must be a DIRECT child of the .widget wrapper — the
    // registry hides every other direct child in mini mode, so wrapping it
    // inside .ht-root made the collapsed card blank.
    slotEl.innerHTML = '<style>' + CSS + FUEL_CSS + '</style>'
      + window.BaseWidget.container(
        h + miniPreview + '<div class="ht-root">' + bodyHtml + '</div>',
        'hydration-tracker-widget',
        { labelledBy: 'ht-widget-title' }
      );

    // ── Card tap → FULL hydration planner in the modal right panel ──────
    // User request: "in the active trip we got ov-hydration-card, replace it
    // with the official hydration-tracker-widget". The official card is now
    // used everywhere (AT slot-hydration-at included); whole-card tap opens
    // the interactive planner (HydrationTrackerFull registry variant) via
    // the canonical globalOpenWidgetFullPanel route — the same pattern as
    // the Score / Insights / Forecast / legacy Hydration widgets.
    _wireTrackerFullTap(slotEl);
    wireMealPlanLine(slotEl);
    _wireConsumePdf(slotEl);
    _wireOnTrail(slotEl);
    _wireOnTrailNext(slotEl);

    // HOW MUCH HAS TO BE COLLECTED ON THE WAY, per axis — the shortfall the
  // plan's own legs already price. ONE reader, so the tile's badge and the
  // warning line below it can never state different amounts.
  function _resupplyShortfalls(scen) {
    var out = { waterL: 0, foodKg: 0, hasPlan: false };
    try {
      if (!scen || !scen.resupply || !(scen.resupply.totalResupplyPoints > 0)) return out;
      out.hasPlan = true;
      var legs = scen.resupply.legsNeedingResupply || [];
      for (var i = 0; i < legs.length; i++) {
        out.waterL += Number(legs[i] && legs[i].waterShortfallL) || 0;
        out.foodKg += Number(legs[i] && legs[i].foodShortfallKg) || 0;
      }
      /*
       * THE PLAN'S OWN SPLIT WINS (user report 2026-12-12: this card's pill said
       * "1.3 L to restock" while the planner said 3.1 L for the same trip, and
       * asked for one source of truth). This card prices its own scenario — which
       * does not carry the meals' cooking water — so summing its legs lost that
       * water. `waterCarrySplit` reads the TRIP's plan, the same figure the
       * planner's Water Carry row states.
       */
      try {
        var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
        if (hsc && typeof hsc.waterCarrySplit === 'function' && typeof hsc.tripPlanResult === 'function') {
          var split = hsc.waterCarrySplit(hsc.tripPlanResult() || {});
          // Only a CAP answers here: a plan that says the bag covers every leg
          // while this card's own legs are short is a plan priced without the
          // picks, so the card keeps its own shortfall rather than printing 0.
          if (split && split.capped && Number(split.gatherL) > 0) {
            out.waterL = Number(split.gatherL) || 0;
          }
        }
      } catch (_) { /* keep the scenario's own legs */ }
    } catch (_) { /* no plan → no badge */ }
    return out;
  }

  /**
   * THE SMALL "TO RESTOCK" BADGE on a carry tile (user request 2026-12-11:
   * "here … mention how many liters we need to resupply later during the trip
   * as well maybe a small badge or something? do something similar with the
   * food as well").
   *
   * The tile states what goes in the bag; this states the part of it that runs
   * out and has to be gathered again mid-trip. Absent when the plan needs no
   * restock, so a trip whose carry covers every leg is never given an amber
   * badge that says 0 — and the title carries the sentence the badge is too
   * small to print.
   */
  function _resupplyBadgeHtml(kind, scen) {
    var shortfall = _resupplyShortfalls(scen);
    var isWater = kind === 'water';
    var n = isWater ? shortfall.waterL : shortfall.foodKg;
    if (!(n > 0)) return '';
    var amount = isWater ? (n.toFixed(1) + ' L') : (n.toFixed(2) + ' kg');
    var label = isWater
      ? _t('widget.hydration.resupplyBadgeWater', '{n} L to restock').replace('{n}', n.toFixed(1))
      : _t('widget.hydration.resupplyBadgeFood', '{n} kg to restock').replace('{n}', n.toFixed(2));
    var title = isWater
      ? _t('widget.hydration.resupplyBadgeTitleWater', '{n} L of the carry is used up before the trip ends — collect it on the way').replace('{n}', n.toFixed(1))
      : _t('widget.hydration.resupplyBadgeTitleFood', '{n} kg of food is eaten before the trip ends — resupply it on the way').replace('{n}', n.toFixed(2));
    return '<span class="ht-resupply-badge" title="' + _esc(title) + '" aria-label="' + _esc(title) + '">'
      + '<span class="ht-resupply-badge-ico" aria-hidden="true">' + _ico('svgAlert') + '</span>'
      + '<span class="ht-resupply-badge-txt">' + _esc(label) + '</span></span>';
  }


  }

  // Open the FULL hydration planner in the right inspector. Canonical route
  // first (globalOpenWidgetFullPanel → HydrationTrackerFull variant); falls
  // back to a direct mount of mountHydrationTrackerFull when the shared
  // opener isn't wired yet (pre-load race / sandbox).
  function _openTrackerFullPanel() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
        if (window.globalOpenWidgetFullPanel('HydrationTracker')) return;
      }
    } catch (_) { /* fall through */ }
    try {
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function' &&
          typeof window.mountHydrationTrackerFull === 'function') {
        var fullName = 'HydrationTrackerFull';
        if (typeof window.globalRightInspector.getPanel !== 'function' ||
            !window.globalRightInspector.getPanel(fullName)) {
          window.globalRightInspector.registerPanel(fullName, {
            mount: function (slotEl2, props2) { window.mountHydrationTrackerFull(slotEl2, props2 || {}); },
            unmount: function (slotEl2) { if (typeof window.unmountHydrationTrackerFull === 'function') window.unmountHydrationTrackerFull(slotEl2); }
          });
        }
        window.globalRightInspector.mountPanel(fullName);
      }
    } catch (_) { /* best-effort */ }
  }

  /**
   * The carry-limit advisory's ONE control: open the route card.
   *
   * The route card OWNS resupply tagging (js/waypoint-checkins.mjs is its
   * store), so the advisory points AT it rather than offering a second place to
   * tag stops. Canonical opener first (`globalOpenWidgetFullPanel('TripRoute')`
   * → the TripRouteFull registry variant) — the same pattern the route widget's
   * own expand control uses — with a direct mount as the pre-load fallback.
   */
  function _openTripRouteCard() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
        if (window.globalOpenWidgetFullPanel('TripRoute')) return;
      }
    } catch (_) { /* fall through */ }
    try {
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('TripRouteFull');
      }
    } catch (_) { /* best-effort */ }
  }

  function _clearTrackerFullTap(slotEl) {
    if (slotEl && slotEl.__htFullTap && typeof slotEl.removeEventListener === 'function') {
      try { slotEl.removeEventListener('click', slotEl.__htFullTap); } catch (_) {}
    }
    try { delete slotEl.__htFullTap; } catch (_) { slotEl.__htFullTap = null; }
  }

  // Whole-card tap → full planner. Interactive controls (⋯ menu trigger,
  // links) own their taps — only card-background taps open the full
  // version, mirroring the Score/Insights/Hydration widget contract.
  function _wireTrackerFullTap(slotEl) {
    _clearTrackerFullTap(slotEl);
    if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
    var handler = function (event) {
      var target = event && event.target;
      var interactive = target && target.closest
        ? target.closest('button, input, a, select, textarea, .wam-trigger, [role="button"]')
        : null;
      if (interactive) return;
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
      _openTrackerFullPanel();
    };
    slotEl.__htFullTap = handler;
    slotEl.addEventListener('click', handler);

    // Canonical demo badge (user request): the header's "Demo data" pill
    // opens the shared demo-data dialog — never the full-panel tap. The
    // badge is re-rendered with the header on every mount, so delegate on
    // the slot (idempotent per mount).
    var badge = slotEl.querySelector('[data-gp-action="demo-api-keys"]');
    if (badge && badge.addEventListener) {
      badge.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (ev && ev.preventDefault) ev.preventDefault();
        _openDemoDialog();
      });
      badge.addEventListener('keydown', function (ev) {
        if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
        if (ev.preventDefault) ev.preventDefault();
        _openDemoDialog();
      });
    }
  }

  function unmountHydrationTrackerWidget(slotEl) {
    // Drop the live-sync target so a late td:hydration-changed can't
    // re-mount a torn-down card.
    if (_htHydSlot === slotEl) _htHydSlot = null;
    _clearTrackerFullTap(slotEl);
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountHydrationTrackerWidget = mountHydrationTrackerWidget;
    window.unmountHydrationTrackerWidget = unmountHydrationTrackerWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('HydrationTracker', {
        mount: mountHydrationTrackerWidget,
        unmount: unmountHydrationTrackerWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountHydrationTrackerWidget, unmountHydrationTrackerWidget };
