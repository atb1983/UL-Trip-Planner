/**
 * HydrationTrackerFullWidget.mjs — the full surface of the hydration & nutrition
 * widget, in its TWO modes.
 *
 *   ACTIVE TRIP — the trip's own estimate: water, kcal, tabs, food, the
 *   per-person breakdown, the resupply plan, the packing math and the Gear Pack
 *   sync strip. It reads the trip draft and writes nothing.
 *
 *   DASHBOARD — the MEAL plan: the meal store's counts, this trip's picks and
 *   the shopping list (one derivation), with one door into the planner.
 *
 * There is no scenario editor here any more. The dashboard scenario — its
 * stored patch, its builder and its `td:hydration-changed` signal — belongs to
 * `services/HydrationScenario.mjs`, and the Hydration & Nutrition panel is its
 * only writer. This module publishes that API on
 * `window.HydrationScenarioCalculator` for the classic include, and renders it
 * on neither surface.
 *
 * Mount: window.mountHydrationTrackerFull(slotEl, props)
 */

  'use strict';

  // Single source of truth for the scenario math (AGENTS.md §8 services):
  // the planner, the Gear Pack companion card and the pack's derived
  // Water/Food/Electrolytes rows all consume HydrationScenario.mjs.
  import { DEFAULTS, ACTIVITIES, INTENSITIES, TEMPERATURES, toNumber, clamp, normalizeScenario, calculateScenario, tripDraftScenario, readTripDraftScenario, readProfileBody, readCrewMembers, deriveHydrationRows, dashboardScenario, readDashboardScenario, writeDashboardScenario, subscribeDashboardScenario, frozenTripResult, freezeTripResult, tripPlanResult, tripRunning, sandboxScenario, sandboxPlanResult, readPlanAdjust, applyPlanAdjust, recalculateTripPlan, resetPlanAdjust, resetTripPlan, planAdjustKey, carryPlanAdjustIdentity, pruneLegacyPlanAdjust, draftWindowHours, tripConditions, resultFromRows, readCarryLimits, writeCarryLimits, CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, CREW_WEIGHT_STEP, waterStatement, resupplySummary } from '/js/services/HydrationScenario.mjs';

  // Canonical gear-checklist write seam: persists, invalidates a confirmed
  // gear pack, re-hydrates the Active Trip chrome and announces
  // td:gear-closet-changed. Packing a derived Water/Food/Electrolyte row is a
  // real pack mutation, so it must invalidate like every other one.
  // The pack-sync mode (AUTO/MANUAL) is owned by the same module: the Gear
  // Pack READS it when deciding whether to render a derived row, so the chip
  // that writes it goes through the one owner rather than restating the key.
  import { _writeChecklist, _getPackedState, _readHydrationPackMode } from '/js/widgets/GearPackCore.mjs';
  // How far the MEAL plan has got — the same summary the compact card reads, so
  // the two surfaces state one progress figure (the panel's own coverage) — and
  // the ONE sentence that states it (the dashboard badge and the compact card's
  // meal line both call it, instead of each wording the numbers itself).
  import { mealPlanBrief, mealPlanSummaryText } from '/js/services/MealPlanBrief.mjs';
  // The meal planner's doorway (canonical opener + pre-load fallback), shared
  // with the compact card — one opener, not one per surface.
  import { openMealsPanel } from '/js/widgets/MealPlanDoorway.mjs';
  // The dashboard mode states the meal store's own facts (counts, the trip's
  // picks, the shopping list). Read through the store's seams — never a second
  // copy of the library or of the key rules (`surfaceTripKey`, `getSelection`).
  import * as MealLibrary from '/js/stores/mealLibraryStore.mjs';
  // Locale-aware meal words + the ONE shopping-list derivation (E-2). The
  // widget's "To buy" stat and the panel's shopping tab cannot disagree because
  // they are the same call.
  import { mealText } from '/js/services/MealPlanner.mjs';
  import { deriveShoppingItems, countToBuy, aisleOf, AISLE_ICON } from '/js/services/MealShoppingList.mjs';
  // The two scenario-consequence blocks (the resupply plan and the Adventure
  // Crew editor). They live in their own module because the Hydration &
  // Nutrition panel shows the same blocks: the panel is a classic include, so
  // it reaches them through this widget's bridge, but the MARKUP and its
  // arithmetic have exactly one home.
  import { resupplyPlanHtml, carryLimitsHtml, adventureCrewHtml, crewSelectionFrom } from '/js/widgets/HydrationScenarioBlocks.mjs';
  // HNP Consumption Store — single owner for td_hnp_consumption_state, shared
  // with the Active Trip panel and the compact card.
  // `getConsumption` is the PER-DAY read: indexing the whole
  // `{ '2026-06-15': {...} }` document by item name asks it for a key called
  // "Water Carry 0.7L", so every row reads as unlogged and the totals count
  // DAYS, not items. Read the day.
  import { getConsumption, getConsumptionCount, toggleConsumption, subscribe as _consumeSubscribe } from '/js/stores/hnpConsumptionStore.mjs';

  var CSS = ''
    // Root padding (user request): the section blocks get an even inset so
    // they don't sit flush against the slot edge. The header's own padding
    // is dropped (the root owns the horizontal inset now).
    + '.htfp{--htfp-blue:#38bdf8;--htfp-green:#34d399;--htfp-orange:#fbbf24;display:flex;flex-direction:column;gap:12px;padding:12px 14px 16px;color:var(--text-primary,#f8fafc);font-family:Inter,system-ui,sans-serif;}'
    + '.htfp-head{display:flex;align-items:center;gap:10px;padding:0;}'
    + '.htfp-head-icon{display:grid;place-items:center;width:32px;height:32px;border-radius:10px;background:linear-gradient(145deg,rgba(56,189,248,.2),rgba(14,116,144,.18));border:1px solid rgba(56,189,248,.3);font-size:17px;box-shadow:0 8px 20px rgba(14,116,144,.14);}'
    + '.htfp-head-copy{min-width:0;flex:1}.htfp-title{font:850 14px/1.15 Sora,Inter,sans-serif;letter-spacing:-.2px}.htfp-subtitle{margin-top:2px;color:var(--text-secondary,#94a3b8);font-size:10px;line-height:1.35;}'
    // Condensed scenario card (user request): tighter card padding, label
    // and controls-grid spacing, and a slightly shorter pill (40px min
    // height — documented exception to the 44px touch-target baseline:
    // the user asked to compact this dense simulator; the pills are
    // 4-across in a narrow widget and remain generous tap targets).
    + '.htfp-scenario{border:1px solid var(--border-mockup,rgba(255,255,255,.08));border-radius:14px;background:linear-gradient(145deg,rgba(255,255,255,.055),rgba(255,255,255,.018));padding:10px 10px 8px;box-shadow:0 10px 26px rgba(0,0,0,.15)}'
    + ''
    + '.htfp-section-label strong{color:var(--text-secondary,#94a3b8);font-size:10px;letter-spacing:0;text-transform:none;}'
    // Collapse/expand toggle for the scenario controls (user request). The
    // label row's right side becomes a chevron button; collapsed hides the
    // controls grid so users can keep the results visible without the pills.
    + '.htfp-label-right{display:flex;align-items:center;gap:6px}.htfp-collapse-btn{width:22px;height:22px;margin:0;padding:0;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:var(--text-secondary,#94a3b8);font-size:9px;line-height:1;cursor:pointer;font-family:inherit;transition:transform .18s ease,background .15s ease,border-color .15s ease}.htfp-collapse-btn:hover{background:rgba(56,189,248,.14);border-color:rgba(56,189,248,.4);color:#bae6fd}.htfp-collapse-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}.htfp-scenario.collapsed .htfp-collapse-btn{transform:rotate(180deg)}.htfp-scenario.collapsed .htfp-controls{display:none}'
    + '.htfp-controls{display:grid;gap:8px}.htfp-control{min-width:0}.htfp-control-label{display:block;margin-bottom:3px;color:var(--text-secondary,#94a3b8);font-size:10px;font-weight:750}'
    // Pickers (user request): each attribute is a compact pill showing the
    // current value; clicking opens a small option menu below it. Options
    // are real buttons (keyboard-operable), the menu is a listbox, and the
    // pill carries aria-expanded + aria-haspopup.
    + '.htfp-pickers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.htfp-picker{position:relative;min-width:0}.htfp-picker-pill{width:100%;min-height:40px;padding:5px 8px;display:flex;align-items:center;justify-content:center;gap:5px;border:1px solid rgba(255,255,255,.09);border-radius:9px;background:rgba(255,255,255,.035);color:var(--text-secondary,#94a3b8);font:750 9.5px/1.1 Inter,system-ui,sans-serif;cursor:pointer;transition:background .16s ease,border-color .16s ease,color .16s ease;margin:0;}.htfp-picker-pill:hover{color:var(--text-primary,#f8fafc);border-color:rgba(56,189,248,.4)}.htfp-picker-pill[aria-expanded="true"]{background:rgba(56,189,248,.13);border-color:rgba(56,189,248,.55);color:#e0f2fe;box-shadow:0 0 0 1px rgba(56,189,248,.08) inset}.htfp-picker-ico{font-size:14px;line-height:1;flex-shrink:0}.htfp-picker-val{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.htfp-picker-caret{margin-left:auto;font-size:8px;opacity:.75;flex-shrink:0}.htfp-picker-menu{position:absolute;top:calc(100% + 6px);left:0;right:0;z-index:30;display:grid;gap:3px;padding:5px;border:1px solid rgba(56,189,248,.35);border-radius:10px;background:#0d1526;box-shadow:0 12px 30px rgba(0,0,0,.45);animation:htfpMenuIn .18s cubic-bezier(.22,1,.36,1) both;transition:opacity .18s ease,max-height .18s ease}.htfp-picker-menu[hidden]{display:none;animation:none}.htfp-opt{width:100%;padding:7px 8px;display:flex;align-items:center;gap:7px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--text-secondary,#94a3b8);font:750 10px/1.15 Inter,system-ui,sans-serif;text-align:left;cursor:pointer;transition:background .14s ease,color .14s ease,transform .14s ease;margin:0;}.htfp-opt:hover{transform:translateX(3px);background:rgba(56,189,248,.1);color:var(--text-primary,#f8fafc)}.htfp-opt.is-active{background:rgba(56,189,248,.13);color:#e0f2fe}.htfp-opt span{font-size:13px;line-height:1;flex-shrink:0}.htfp-opt-ico{display:inline-flex;align-items:center}.htfp-opt-label{display:inline-flex;align-items:center;flex:1;min-width:0}.htfp-picker-pill:focus-visible,.htfp-opt:focus-visible,.htfp-member input:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '@keyframes htfpMenuIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:translateY(0)}}'
    + '.htfp-duration{display:grid;grid-template-columns:1fr auto;align-items:center;gap:10px}.htfp-duration input{width:100%;accent-color:var(--htfp-blue);cursor:pointer}.htfp-duration-value{min-width:54px;padding:4px 8px;border-radius:8px;background:rgba(56,189,248,.1);color:#e0f2fe;text-align:center;font:850 12px Sora,Inter,sans-serif;transition:background .2s ease,border-color .2s ease,transform .2s ease,box-shadow .2s ease}.htfp-duration-value:hover{background:rgba(56,189,248,.18);border-color:rgba(56,189,248,.4);transform:translateY(-1px);box-shadow:0 4px 12px rgba(56,189,248,.2)}'
    + ''
    + '.htfp-results{position:relative;overflow:hidden;border:1px solid rgba(56,189,248,.25);border-radius:16px;background:radial-gradient(circle at 90% 0%,rgba(56,189,248,.16),transparent 42%),linear-gradient(145deg,rgba(14,116,144,.16),rgba(255,255,255,.025));padding:14px}.htfp-result-head{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;margin-bottom:12px}.htfp-result-kicker{color:#bae6fd;font-size:9px;font-weight:850;letter-spacing:1px;text-transform:uppercase}.htfp-result-context{margin-top:4px;color:var(--text-secondary,#94a3b8);font-size:10px}.htfp-total{text-align:right}.htfp-total-value{font:900 29px/.9 Sora,Inter,sans-serif;color:#e0f2fe;letter-spacing:-1px}.htfp-total-unit{margin-top:4px;color:#bae6fd;font-size:9px;font-weight:800;letter-spacing:.7px;text-transform:uppercase}.htfp-stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:6px}.htfp-stat{min-width:0;padding:8px 6px;border:1px solid rgba(255,255,255,.07);border-radius:9px;background:rgba(0,0,0,.13);text-align:center;transition:transform .25s cubic-bezier(.34,1.56,.64,1),box-shadow .25s ease,border-color .25s ease}.htfp-stat:hover{transform:translateY(-3px);box-shadow:0 8px 22px rgba(0,0,0,.4),0 0 14px rgba(56,189,248,.18);border-color:rgba(56,189,248,.3)}.htfp-stat-value{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:850 13px/1.1 Sora,Inter,sans-serif}.htfp-stat-label{margin-top:4px;color:var(--text-tertiary,#64748b);font-size:8px;font-weight:750;line-height:1.15;transition:color .25s ease}.htfp-stat:hover .htfp-stat-label{color:var(--text-secondary,#94a3b8)}.htfp-stat--green .htfp-stat-value{color:var(--htfp-green)}.htfp-stat--orange .htfp-stat-value{color:var(--htfp-orange)}.htfp-stat--blue .htfp-stat-value{color:var(--htfp-blue)}'
    + '.htfp-warning{display:flex;gap:7px;align-items:flex-start;margin-top:10px;padding:8px 9px;border-radius:9px;background:rgba(251,191,36,.1);border:1px solid rgba(251,191,36,.22);color:#fde68a;font-size:9px;line-height:1.35}.htfp-warning[hidden]{display:none}.htfp-results .htfp-result-context{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}.htfp-ctx-pill{display:inline-flex;align-items:center;padding:2px 8px;border-radius:99px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);color:var(--text-secondary,#94a3b8);font-size:8.5px;font-weight:700;line-height:1.5}.htfp-footnote{margin-top:10px;color:var(--text-tertiary,#64748b);font-size:8px;line-height:1.4}.htfp-more{display:none!important;margin-top:10px}.htfp-more>summary{display:flex;align-items:center;gap:6px;min-height:44px;cursor:pointer;list-style:none;font-size:9px;font-weight:850;letter-spacing:.6px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}.htfp-more>summary::-webkit-details-marker{display:none}.htfp-more>summary::after{content:"▾";margin-left:auto;font-size:10px}.htfp-more-title{color:var(--text-secondary,#94a3b8)}.htfp-more-meta{margin-left:2px;color:var(--text-tertiary,#64748b);font-weight:750}.htfp-error{padding:12px;border:1px solid rgba(248,113,113,.25);border-radius:10px;color:#fecaca;background:rgba(127,29,29,.14);font-size:10px}.htfp-hidden{display:none!important}.htfp-packmath{margin-top:10px;padding:10px 11px;border-radius:10px;background:rgba(56,189,248,0.07);border:1px solid rgba(56,189,248,0.2)}.htfp-packmath-rows{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:6px;margin-top:7px}.htfp-pm-cell{min-width:0;padding:7px 8px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.07)}.htfp-pm-val{font:850 13px/1.2 Sora,Inter,sans-serif;color:#e0f2fe;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.htfp-pm-lbl{margin-top:2px;color:var(--text-tertiary,#64748b);font-size:8px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.htfp-packmath-note{margin-top:7px;font-size:8.5px;color:var(--text-tertiary,#64748b);line-height:1.4}.htfp-breakdown{margin-top:10px;padding:10px 11px;border-radius:10px;background:rgba(148,163,184,.07);border:1px solid rgba(148,163,184,.16)}.htfp-pmbr-rows{display:flex;flex-direction:column;gap:4px;margin-top:6px}.htfp-pmbr-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;font-size:9.5px}.htfp-pmbr-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:750;color:var(--text-primary,#f8fafc)}.htfp-pmbr-val{font-weight:750;color:#bae6fd;white-space:nowrap;font-variant-numeric:tabular-nums}.htfp-cov{margin-top:10px;padding:10px 11px;border-radius:10px;background:rgba(148,163,184,.07);border:1px solid rgba(148,163,184,.16);display:flex;flex-direction:column;gap:8px}.htfp-cov-row{display:grid;grid-template-columns:auto minmax(60px,1fr) auto;align-items:center;gap:8px}.htfp-cov-tag{font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);white-space:nowrap}.htfp-cov-bar{display:block;height:6px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden}.htfp-cov-bar>span{display:block;height:100%;width:var(--htfp-cov-pct,0%);background:linear-gradient(90deg,#34d399,#22d3ee);border-radius:999px}.htfp-cov-bar.is-water>span{background:linear-gradient(90deg,#38bdf8,#22d3ee)}.htfp-cov-meta{font-size:9px;color:var(--text-tertiary,#64748b);white-space:nowrap}.htfp-cov-meta b{color:var(--text-primary,#f8fafc)}.htfp-cov-meta strong{color:var(--text-secondary,#cbd5e1);font-weight:700}'
    // Meal planner doorway (see _mealsCtaHtml): a plain card that states the
    // one food figure this panel already owns and hands the workflow over.
    + '.htfp-meals{display:flex;align-items:center;gap:10px;margin-top:10px;padding:10px 11px;border:1px solid rgba(251,191,36,.22);border-radius:12px;background:linear-gradient(145deg,rgba(251,191,36,.09),rgba(255,255,255,.02))}'
    + '.htfp-meals-ico{display:grid;place-items:center;width:32px;height:32px;border-radius:10px;background:rgba(251,191,36,.14);font-size:16px;flex-shrink:0}'
    + '.htfp-meals-main{min-width:0;flex:1}'
    + '.htfp-meals-title{font:850 11px/1.2 Sora,Inter,sans-serif;color:#fde68a}'
    + '.htfp-meals-copy{margin-top:3px;color:var(--text-secondary,#94a3b8);font-size:9.5px;line-height:1.4}'
    + '.htfp-meals-btn{flex-shrink:0;width:auto;margin:0;padding:6px 11px;min-height:32px;border-radius:8px;border:1px solid rgba(251,191,36,.42);background:rgba(251,191,36,.14);color:#fde68a;font:800 9.5px/1.2 Inter,system-ui,sans-serif;cursor:pointer;transition:background .15s ease,transform .15s ease}'
    + '.htfp-meals-btn:hover{background:rgba(251,191,36,.24);transform:translateY(-1px)}'
    + '.htfp-meals-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    // ── Dashboard mode: the meal plan ────────────────────────────────────
    // The stat strip is the Gear Closet's (three labelled cells), and each
    // section is a native `<details>`: `<summary>` is keyboard-operable and
    // announced as a disclosure, so there is no custom expander to keep in
    // sync with aria-expanded. The 44px summary / CTA heights are the touch
    // baseline, not a decoration.
    + '.htfp-dash-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}'
    // Each tile owns its accent through --tile: the icon sits in a tinted chip
    // (an emoji and a 13px SVG otherwise have different optical weights and
    // baselines in the same slot), and a 2px top edge names the metric without
    // colouring the number itself.
    + '.htfp-dash-stat{--tile:#38bdf8;min-width:0;padding:9px 6px 8px;border:1px solid rgba(255,255,255,.07);border-top:2px solid color-mix(in srgb,var(--tile) 42%,transparent);border-radius:10px;background:linear-gradient(180deg,color-mix(in srgb,var(--tile) 8%,transparent),rgba(0,0,0,.13));text-align:center}'
    + '.htfp-dash-stat--amber{--tile:#fbbf24}'
    + '.htfp-dash-stat--green{--tile:#34d399}'
    + '.htfp-dash-stat .ico{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;margin-bottom:4px;border-radius:8px;background:color-mix(in srgb,var(--tile) 14%,transparent);color:var(--tile);font-size:12px;line-height:1}'
    + '.htfp-dash-stat .ico svg{display:block;width:13px;height:13px}'
    + '.htfp-dash-stat .v{display:block;font:900 16px/1.1 Sora,Inter,sans-serif;color:#e0f2fe;font-variant-numeric:tabular-nums}'
    + '.htfp-dash-stat .k{display:block;margin-top:4px;color:var(--text-tertiary,#64748b);font-size:8.5px;font-weight:800;letter-spacing:.04em;line-height:1.15}'
    + '.htfp-dash-sec{border:1px solid var(--border-mockup,rgba(255,255,255,.08));border-radius:12px;background:linear-gradient(145deg,rgba(255,255,255,.05),rgba(255,255,255,.018));transition:border-color .15s ease}'
    + '.htfp-dash-sec:hover{border-color:rgba(255,255,255,.14)}'
    + '.htfp-dash-sec>summary{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 11px;cursor:pointer;list-style:none;border-radius:12px;color:var(--text-primary,#f8fafc);font:800 11px/1.2 Sora,Inter,sans-serif;transition:background .15s ease}'
    + '.htfp-dash-sec>summary:hover{background:rgba(255,255,255,.035)}'
    + '.htfp-dash-sec>summary::-webkit-details-marker{display:none}'
    // The shared gear sheet still ships a bare `summary::after` chevron, so
    // every <details> on the page got a second one beside the widget's own
    // `.htfp-dash-chev` circle (user: "remove the duplicated ::after button").
    // The section owns its chevron, so the inherited one is cancelled HERE
    // rather than by editing a global legacy rule other surfaces still use.
    + '.htfp-dash-sec>summary::after{content:none;display:none}'
    + '.htfp-dash-sec>summary:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.htfp-dash-sec-ico{flex-shrink:0;font-size:13px;line-height:1}'
    + '.htfp-dash-sec-count{margin-left:auto;min-width:20px;padding:1px 8px;border-radius:99px;color:#bae6fd;font:800 10px Inter,system-ui,sans-serif;text-align:center;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.28);font-variant-numeric:tabular-nums}'
    // The disclosure mark is the app's own chevron chip (WidgetsPanel's
    // `.wg-sec-chevron` shape): a 24px round chip that rotates with the open
    // state, so a collapsed section reads as collapsed before you click it.
    // `<details>` already announces the state; the chip is the visual half.
    + '.htfp-dash-chev{flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;font-size:12px;font-weight:800;line-height:1;color:#7dd3fc;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.3);transition:transform .2s ease,background .15s ease,border-color .15s ease}'
    + '.htfp-dash-sec[open] > summary .htfp-dash-chev{transform:rotate(180deg)}'
    + '.htfp-dash-sec > summary:hover .htfp-dash-chev{background:rgba(56,189,248,.24);border-color:rgba(56,189,248,.48)}'
    + '@media (prefers-reduced-motion:reduce){.htfp-dash-chev{transition:none}}'
    + '.htfp-dash-sec-body{padding:0 11px 9px}'
    + '.htfp-dash-row{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid rgba(255,255,255,.06);font-size:10px}'
    + '.htfp-dash-ico{flex-shrink:0;font-size:12px;line-height:1}'
    + '.htfp-dash-name{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:750}'
    + '.htfp-dash-meta{flex-shrink:0;color:var(--text-secondary,#94a3b8);font-size:9px;white-space:nowrap}'
    + '.htfp-dash-empty{margin-top:2px;padding:10px;border:1px dashed rgba(255,255,255,.13);border-radius:9px;background:rgba(255,255,255,.015);color:var(--text-secondary,#94a3b8);font-size:9.5px;line-height:1.45}'
    + '.htfp-dash-more{padding-top:6px;color:var(--text-tertiary,#64748b);font-size:8.5px}'
    + '.htfp-dash-foot{padding-top:7px;margin-top:2px;border-top:1px dashed rgba(255,255,255,.1);color:var(--text-tertiary,#64748b);font-size:8.5px}'
    + '.htfp-dash-cta{display:flex;align-items:center;justify-content:center;gap:7px;width:100%;min-height:44px;margin:0;padding:10px 12px;border-radius:11px;border:1px solid rgba(251,191,36,.45);background:linear-gradient(180deg,rgba(251,191,36,.2),rgba(251,191,36,.11));color:#fde68a;box-shadow:0 6px 18px rgba(251,191,36,.1);font:800 11px/1.2 Inter,system-ui,sans-serif;cursor:pointer;transition:background .15s ease,transform .15s ease,box-shadow .15s ease}'
    + '.htfp-dash-cta:hover{background:linear-gradient(180deg,rgba(251,191,36,.3),rgba(251,191,36,.16));box-shadow:0 8px 22px rgba(251,191,36,.18)}'
    + '.htfp-dash-cta:active{transform:translateY(1px)}'
    + '@media (prefers-reduced-motion:reduce){.htfp-dash-sec,.htfp-dash-sec>summary,.htfp-dash-chev,.htfp-dash-cta{transition:none}.htfp-dash-cta:active{transform:none}}'
    + '.htfp-dash-cta:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '@media (max-width:390px){.htfp-pickers{grid-template-columns:repeat(2,minmax(0,1fr))}.htfp-picker--wide{grid-column:1/-1}.htfp-stat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.htfp-result-head{align-items:flex-start;flex-direction:column}.htfp-total{text-align:left}.htfp-member{grid-template-columns:auto 28px minmax(0,1fr) 58px auto}.htfp-member-weight{width:58px}}'
    + '@media (prefers-reduced-motion:reduce){.htfp-results{animation:none!important}}'
    // ── HNP consumption (PR 4) ───────────────────────────────────────────
    + '.htfp-targets{display:flex;align-items:center;gap:9px;width:100%;margin-top:9px;padding:7px 10px;border-radius:9px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07)}'
    + '.htfp-target-row{display:flex;align-items:center;gap:7px;min-width:0}'
    + '.htfp-target-label{font:700 9px/1.3 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8);min-width:78px}'
    + '.htfp-target-input{width:72px;padding:4px 6px;border-radius:6px;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.18);color:var(--text-primary,#f8fafc);font:700 10px/1.3 Inter,system-ui,sans-serif}'
    + '.htfp-target-input:focus{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;border-color:transparent}'
    + '.htfp-target-unit{font:700 9px/1.3 Inter,system-ui,sans-serif;color:var(--text-tertiary,#64748b)}'
    // ── On-trip consumption: the DAY first, then what is left of it, then the
    // lists. The nav used to sit under the groups (choose the day after reading
    // it) and the totals counted the store's document instead of the day.
    + '.htfp-consume-block{display:none!important;margin-top:9px;padding:9px 10px;border-radius:11px;border:1px solid rgba(148,163,184,.16);background:rgba(255,255,255,.02)}'
    + '.htfp-consume-date-nav{display:flex;align-items:center;gap:7px;margin:0 0 7px}'
    + '.htfp-consume-arrow{display:grid;place-items:center;width:28px;height:28px;margin:0;padding:0;border-radius:8px;border:1px solid rgba(56,189,248,.26);background:rgba(56,189,248,.1);color:#bae6fd;font:800 14px/1 Sora,Inter,sans-serif;cursor:pointer;transition:background .15s ease,border-color .15s ease}'
    + '.htfp-consume-arrow:hover{background:rgba(56,189,248,.2);border-color:rgba(56,189,248,.45)}'
    + '.htfp-consume-arrow:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.htfp-consume-date-label{flex:1;min-width:0;padding:4px 9px;border-radius:99px;border:1px solid rgba(56,189,248,.26);background:linear-gradient(90deg,rgba(56,189,248,.14),rgba(167,139,250,.1));color:#e0f2fe;font:800 9.5px/1.35 Sora,Inter,sans-serif;letter-spacing:.02em;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.htfp-consume-totals{display:flex;align-items:center;gap:8px;margin:0 0 8px}'
    + '.htfp-consume-total-bar{position:relative;flex:0 0 54px;height:6px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden}'
    + '.htfp-consume-total-bar>span{display:block;height:100%;width:var(--htfp-consume-pct,0%);border-radius:inherit;background:linear-gradient(90deg,#38bdf8,#34d399)}'
    + '.htfp-consume-total-txt{display:flex;flex-direction:column;gap:1px;min-width:0}'
    + '.htfp-consume-total-txt b{font:800 9.5px/1.35 Sora,Inter,sans-serif;color:#e0f2fe}'
    + '.htfp-consume-total-txt span{font:600 8.5px/1.35 Inter,system-ui,sans-serif;color:var(--text-tertiary,#64748b)}'
    + '.htfp-consume-group{margin-top:8px}'
    + '.htfp-consume-group:first-child{margin-top:0}'
    + '.htfp-consume-group-head{display:flex;align-items:center;gap:6px;margin-bottom:4px}'
    + '.htfp-consume-group-ico{flex:0 0 auto;font-size:11px;line-height:1}'
    + '.htfp-consume-group-count{margin-left:auto;flex:0 0 auto;font:800 8.5px/1 Inter,system-ui,sans-serif;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums}'
    + '.htfp-consume-group-count b{color:#bae6fd}'
    + '.htfp-consumption{display:flex;flex-direction:column;gap:0}'
    + '.htfp-consumption-category{font:700 8.5px/1.3 Inter,system-ui,sans-serif;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:.6px}'
    + '.htfp-consumption-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:3px}'
    + '.htfp-consumption-item{display:flex;align-items:center;gap:7px;padding:0;border-radius:8px;border:1px solid transparent;background:rgba(255,255,255,0.02);transition:background .15s ease,border-color .15s ease}'
    + '.htfp-consumption-item:hover{background:rgba(56,189,248,.12);border-color:rgba(56,189,248,.35)}'
    + '.htfp-consumption-item.is-done{background:rgba(52,211,153,.1);border-color:rgba(52,211,153,.3)}'
    // The row IS the control: the button spans it, so a tap anywhere on the
    // line logs the item — the 34px inner button used to be the only target.
    + '.htfp-consume-toggle{display:flex;align-items:center;gap:7px;width:100%;min-height:34px;margin:0;padding:5px 8px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}'
    + '.htfp-consume-toggle:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:0}'
    + '.htfp-consume-ico{flex:0 0 auto;width:18px;text-align:center;font-size:13px;line-height:1}'
    + '.htfp-consume-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:700 10.5px/1.25 Inter,system-ui,sans-serif}'
    + '.htfp-consumption-item.is-done .htfp-consume-label{color:#d1fae5}'
    + '.htfp-consume-state{flex:0 0 auto;font-size:8.5px;font-weight:700;color:#86efac;white-space:nowrap}'
    + '.htfp-btn--quiet{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:6px;background:none;border:1px solid rgba(255,255,255,0.12);color:var(--accent,#06b6d4);font:700 9px/1.3 Inter,system-ui,sans-serif;cursor:pointer;transition:background .15s ease,border-color .15s ease}'
    + '.htfp-btn--quiet:hover{background:rgba(56,189,248,0.1);border-color:rgba(56,189,248,0.35)}'
    + '.htfp-btn--quiet:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.htfp-btn-ico{font-size:11px;line-height:1;flex:0 0 auto}';

  function _esc(value) {
    return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _pluginEnabled(id) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
        return !!window.globalIsPluginEnabled(id);
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem('plugin_' + id) === 'true';
      }
    } catch (_) {}
    return false;
  }

  // The crew roster is no longer read here: the Adventure Crew editor lives in
  // `HydrationScenarioBlocks.mjs`, and the panel draws it through this widget's
  // bridge (`readCrewMembers` is the scenario service's own reader, published
  // there). This surface is the Active Trip's estimate and contributes no
  // scenario input of its own.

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
  // NO inline onclick — the badge carries role=button + tabindex and the
  // widget's delegated click/keydown handler opens the shared DemoDataDialog
  // explainer (confirm dialog) whose "Add API key" action deep-links to the
  // OpenWeather key config. Fallback: straight to the API-key config.
  function _demoBadgeHtml() {
    if (!_isDemoMode()) return '';
    return '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"' +
      ' aria-label="' + _esc(_t('widget.forecastFull.demoAria', 'DEMO — add API key')) + '"' +
      ' title="' + _esc(_t('widget.forecastFull.demoTitle', 'Weather API key required for live data — showing demo data. Click to manage API keys')) + '">' +
      '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> ' + _esc(_t('widget.forecast.demo.badge', 'DEMO')) + '</span>';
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

  function _t(key, fallback, vars) {
    var out = fallback || key;
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') {
        var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
        out = entry[locale] || entry.en || fallback || key;
      }
    } catch (_) {}
    // {placeholder} slots are plain text in window.i18nDict, so the values a
    // call passes in `vars` are what fills them: the pack-conflict line names
    // the plan's row, and ignoring `vars` shipped the literal token instead.
    if (vars && typeof out === 'string') {
      for (var vk in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, vk)) {
          out = out.split('{' + vk + '}').join(String(vars[vk]));
        }
      }
    }
    return out;
  }

  // The dashboard scenario's state and its collapse key are GONE: the scenario
  // lives in the service (`td_hydration_scenario`, migrated once from
  // `htfp_scenario_state`), the Hydration & Nutrition panel is its only writer,
  // and this widget has no scenario card left to collapse.

  function _getDraft(props) {
    if (props && props.draft) return props.draft;
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  // In-trip mode (user request): while the Active Trip is live (shell mode
  // 'deployed') the planner's interactive "Try a scenario" + Adventure Crew
  // controls are hidden — the estimate comes straight from the trip plan, so
  // there is nothing to tweak. Falls back to the localStorage mode key when
  // globalShellMode isn't wired yet (boot order / sandbox).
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

  // ── Gear Pack sync · TWO-WAY bridge (user request) ─────────────────
  // In the Active Trip (with the Gear Pack plugin enabled) the planner's
  // derived rows (Water Carry / Food Rations / Electrolyte Tabs) belong in
  // the LIVE checklist (td_gear_checklist) so the pack and the planner
  // agree. Nothing is auto-PACKED (user rule): rows are written as UNPACKED
  // (false) checklist entries the user ticks in the pack.
  //
  // Two modes (persisted in htfp_pack_mode, chip toggles it):
  //  · AUTO (default): the planner keeps the derived rows in the checklist
  //    in sync automatically — adds the plan's current rows (unpacked) and
  //    prunes stale plan-amount names when the plan changes.
  //  · MANUAL: the planner never writes by itself; the user adjusts the
  //    amounts with steppers, then taps "Add to gear checklist" to write
  //    the rows (unpacked). Once added, the strip reports packed status and
  //    a button reveals the list of added elements.
  //
  // Reverse direction (pack → planner): every pack mutation goes through
  // GearPackCore._writeChecklist, which dispatches td:gear-closet-changed;
  // this widget listens and re-reads the checklist, so packing a row in the
  // pack immediately updates the strip's packed count (and the AUTO sync
  // reconciles any stale plan names).

  // Derived-row name pattern — used to prune stale plan-amount names from the
  // checklist without touching user inventory, and to recognize a row the user
  // has taken ownership of. It is built from the SAME labels the rows are
  // WRITTEN with (`_t` over the five bases, each + its amount suffix), so it
  // follows the active locale. A hardcoded English pattern was fine only while
  // the checklist keys were English too; the keys are the row names, so an
  // English-only pattern on a Spanish device could neither prune a stale amount
  // nor notice a row the user had packed.
  //
  // The two PET rows are here for the same reason the other three are: they are
  // derived from the trip's party, so leaving the dog at home makes them stale
  // exactly as a changed water figure does. Without them the checklist kept
  // "Pet Water 0.3L" for an animal that is no longer on the trip — the one
  // derived row family that outlived the reason it existed.
  function _derivedNameRe() {
    var base = function (key, fallback) {
      return String(_t(key, fallback)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    };
    return new RegExp('^(' + base('widget.gearPack.waterCarry', 'Water Carry') + ' \\d+(\\.\\d+)?L'
      + '|' + base('widget.gearPack.foodRations', 'Food Rations') + ' \\d+(\\.\\d+)?kg'
      + '|' + base('widget.gearPack.electrolyteTabs', 'Electrolyte Tabs') + ' x\\d+'
      + '|' + base('widget.gearPack.petWater', 'Pet Water') + ' \\d+(\\.\\d+)?L'
      + '|' + base('widget.gearPack.petFood', 'Pet Food') + ' \\d+(\\.\\d+)?kg)$');
  }

  // TWO-WAY (pack → planner): every pack mutation funnels through
  // GearPackCore._writeChecklist, which dispatches td:gear-closet-changed;
  // re-render the live planner so its packed-status strip + AUTO sync follow
  // the pack without a refresh. Bound ONCE per load (GearPack pattern); the
  // current slot's refresh fn is swapped in on every mount. AUTO re-syncs on
  // the event too — it terminates because the sync only writes when the plan
  // actually changed (no write → no second dispatch).
  //
  // Listens on WINDOW, not document: every producer of this signal (TripDialer
  // Pack All, GearOptimizer closet refresh, GearPackCore._writeChecklist, this
  // widget's own _writeGearChecklist) fires window.dispatchEvent, and an event
  // dispatched on window only reaches window listeners — a document listener
  // would silently miss the pack's live toggles (same trap as the hydration
  // event; see the compact widget's live-sync bridge).
  var _htfpPackWired = false;
  var _htfpLiveRefresh = null;
  var _htfpConsumeDocWired = false;
  var _htfpSlot = null;
  var _htfpProps = null;
  var _htfpLastDispatchSig = null;
  function _wirePackLiveSync(refresh) {
    _htfpLiveRefresh = refresh;
    if (typeof window !== 'undefined' && window.addEventListener && !_htfpPackWired) {
      _htfpPackWired = true;
      window.addEventListener('td:gear-closet-changed', function () {
        if (typeof _htfpLiveRefresh === 'function') {
          try { _htfpLiveRefresh(); } catch (_) { /* best-effort */ }
        }
      });
    }
  }

  // Thin delegates: GearPackCore owns `htfp_pack_mode` (see the note there).
  function _readPackMode() { return _readHydrationPackMode(); }

  // Read through the OWNER, which heals the legacy array shape IN PLACE. This
  // reader had its own `!Array.isArray` guard and turned the array into `{}` —
  // but every caller of this map then hands the WHOLE map to `_writeChecklist`,
  // so a device still carrying `["Tent","Stove","Filter"]` lost those three
  // rows the moment the planner synced its derived water/food lines. The guard
  // was reading "this shape is not an object" as "there is nothing here", when
  // GearPackCore had already established that an array checklist is a
  // SUPPORTED state with a canonical normalization.
  function _readGearChecklist() {
    try { return _getPackedState(); } catch (_) { return {}; }
  }

  // Persist the checklist through the ONE canonical seam. This used to write
  // td_gear_checklist directly and announce td:gear-closet-changed itself: the
  // announcement happened, but the gear confirmation was never invalidated, so
  // a pack confirmed on the Active Trip could change (derived water/food rows
  // being packed) while the trip stayed "Gear Confirmed ✓". _writeChecklist
  // persists + invalidates + re-hydrates the AT chrome + announces the change.
  function _writeGearChecklist(map) {
    try { _writeChecklist(map); } catch (_) {}
  }

  // The derived rows' NAMES are the checklist KEYS this widget writes, and the
  // Gear Pack derives the same rows to decide whether they are in the pack —
  // so both sides must resolve the label through the SAME resolver (`_t` here,
  // `_tGp` there, one dict + one locale). Without it a Spanish device wrote
  // 'Water Carry 1.0L' keys while its pack asked for 'Agua para llevar 1.0L',
  // and a MANUAL add would never show up in the pack.
  function _recommendedHydrationNames(result) {
    return deriveHydrationRows(result || {}, _t).map(function (r) { return r.name; })
      .filter(function (n) { return !!n; });
  }

  // True when the user has taken OWNERSHIP of a derived recommendation — a
  // derived-name row that is PACKED (true). AUTO only ever writes false, so a
  // true on a derived name can only come from the user ticking it in the pack.
  // (The former `_hasOwnedDerivedRows` latch is gone: it decided that ANY
  // packed derived row cancelled the user's AUTO choice and rewrote the stored
  // mode to MANUAL behind their back. The per-row protection that actually
  // matters lives in `_syncDerivedRowsToChecklist` — "never delete a PACKED
  // derived row" — and the case the latch could not express (a packed row the
  // plan no longer names) is now `_packedDerivedConflicts`.)

  // Write the plan's derived rows into the LIVE checklist as UNPACKED (false)
  // entries and prune stale plan-amount names. Returns true when the map
  // changed (so AUTO sync only writes/dispatches on an actual change — no
  // event loops). PACKED rows (true) are never pruned: the user owns them.
  function _syncDerivedRowsToChecklist(names) {
    if (!names || !names.length) return false;
    var map = _readGearChecklist();
    var inSet = {};
    var changed = false;
    names.forEach(function (n) {
      inSet[n] = true;
      if (map[n] === undefined) { map[n] = false; changed = true; }
    });
    var re = _derivedNameRe();
    Object.keys(map).forEach(function (key) {
      // Never delete a PACKED derived row — the user owns it (their tick).
      if (re.test(key) && !inSet[key] && map[key] !== true) { delete map[key]; changed = true; }
    });
    if (!changed) return false;
    _writeGearChecklist(map);
    return true;
  }

  // The AUTO-mode management step (user request: "if the user changes the
  // auto recommendation, the auto becomes MANUAL"). When the user has packed
  // a derived row, they own the recommendation — flip the persisted mode to
  // MANUAL (one-way hand-over), toast, and leave their pack exactly as it is.
  // Otherwise keep the plan's rows in sync as before. Guards: trip + pack
  // plugin + AUTO mode only; MANUAL mode (and the MANUAL Add button, which
  // calls _syncDerivedRowsToChecklist directly) never runs this.
  // Packed derived rows the CURRENT plan no longer names — the honest reason
  // AUTO cannot fully reconcile. A derived row's amount is baked into its name
  // ("Water Carry 2.5L"), so when the plan's figure changes the old name stops
  // being the plan's row. `_syncDerivedRowsToChecklist` already refuses to
  // delete a PACKED row, so the pack is safe; what it leaves behind is a row
  // the plan no longer vouches for. That is a CONFLICT TO SHOW, not a reason to
  // take the mode away from the user.
  function _packedDerivedConflicts(names) {
    var out = [];
    try {
      var map = _readGearChecklist();
      var re = _derivedNameRe();
      var inPlan = {};
      (names || []).forEach(function (n) { inPlan[n] = true; });
      var planBases = {};
      (names || []).forEach(function (n) { var b = _derivedBase(n); if (b) planBases[b] = n; });
      Object.keys(map || {}).forEach(function (key) {
        if (map[key] !== true) return;          // only a PACKED row is the user's
        if (!re.test(key)) return;
        if (inPlan[key]) return;                // it IS the plan's row: no conflict
        var base = _derivedBase(key);
        if (base && planBases[base]) out.push({ packed: key, plan: planBases[base] });
      });
    } catch (_) {}
    return out;
  }

  // The base label of a derived row, or null. The amount suffix is written by
  // `_recommendedHydrationNames`, so the base is whatever precedes it.
  function _derivedBase(name) {
    var s = String(name || '');
    var bases = [
      _t('widget.gearPack.waterCarry', 'Water Carry'),
      _t('widget.gearPack.foodRations', 'Food Rations'),
      _t('widget.gearPack.electrolyteTabs', 'Electrolyte Tabs'),
    ];
    for (var i = 0; i < bases.length; i++) {
      var b = String(bases[i] || '');
      if (b && s.indexOf(b) === 0) return b;
    }
    return null;
  }

  // AUTO honours the user's choice. It used to REFUSE to run at all when any
  // derived row was packed, write the mode back to MANUAL and toast about it —
  // so tapping the chip to AUTO looked like a dead control (user report: the
  // switch does not persist, "especially when switching to auto"), and the
  // stored mode ended up disagreeing with what the user had just chosen.
  //
  // The safety the latch was protecting is still here, one level down and
  // where it belongs: `_syncDerivedRowsToChecklist` never deletes or rewrites
  // a packed row. What remains for AUTO to report is the conflict, and the
  // strip says so with a button that resolves it — the user decides, rather
  // than a rule deciding for them.
  function _autoManageChecklist(result) {
    if (!_pluginEnabled('gearManager')) return null;
    if (_readPackMode() !== 'AUTO') return null;
    var names = _recommendedHydrationNames(result || {});
    if (!names.length) return null;
    var wrote = _syncDerivedRowsToChecklist(names);
    return { wrote: !!wrote, conflicts: _packedDerivedConflicts(names) };
  }

  /**
   * The meal planner's doorway.
   *
   * The food half of this panel — the plan, this trip's picks, the pantry and
   * the shopping list — is a PANEL (`hydration-and-nutrition`,
   * src/panels/HydrationAndNutritionTrackerPanel.mjs), not a section in here:
   * it is a workflow with its own state ("I own this" / "got it"), and a
   * workflow inside a read-only estimate card cannot be left open beside the
   * thing it is planning against.
   *
   * So this card states the ONE food figure it already computes and offers the
   * door. `globalShowPanel` is the canonical opener; the direct mount is the
   * pre-load fallback (the panel is registered in index-shell.html, so both
   * paths land on the same surface).
   */
  /** The draft the brief keys the meal list by (the same seam the plan uses). */
  function _mealDraft() {
    try {
      if (typeof window !== 'undefined' && window.draftTripData) return window.draftTripData;
      var key = (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey() : 'td_shell_designer_draft';
      var raw = typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : {};
    } catch (_) { return {}; }
  }

  function _carryCoverageHtml(result, t, esc) {
    var tr = typeof t === 'function' ? t : function (k, fb) { return fb; };
    var escFn = typeof esc === 'function' ? esc : function (v) { return String(v == null ? '' : v); };
    var brief = null; try { brief = mealPlanBrief(_mealDraft(), result); } catch (_) { brief = null; }
    var mealPct = brief && brief.pct != null ? Math.round(Number(brief.pct) || 0) : null;
    var mealCovered = brief && brief.coveredKcal != null ? Math.round(Number(brief.coveredKcal) || 0) : null;
    var mealTarget = Math.round(Number(result && result.totalCalories) || 0);
    var waterCarried = (result && (result.waterToCarryL != null
      ? Number(result.waterToCarryL)
      : (Number(result.totalWater) || 0) + (Number(result.cookWaterL) || 0))) || 0;
    var mealPctW = mealPct == null ? 0 : Math.max(0, Math.min(100, mealPct));
    var mealTxt = (mealPct == null) ? '—' : (mealPct + '%');
    var mealMeta = (mealCovered != null && mealTarget > 0)
      ? (mealCovered.toLocaleString() + ' / ' + mealTarget.toLocaleString() + ' kcal')
      : (mealTarget > 0 ? (mealTarget.toLocaleString() + ' kcal') : '');
    var waterMeta = escFn(waterCarried.toFixed(1) + ' L') + ' <span>' + escFn(tr('widget.hydration.plannedCarry', 'planned carry')) + '</span>';
    return '<div class="htfp-cov" role="group" aria-label="' + escFn(tr('widget.hydration.coverageLabel', 'Plan coverage')) + '">'
      + '<div class="htfp-cov-row">'
        + '<span class="htfp-cov-tag">🍱 ' + escFn(tr('panel.hydrationNutrition.coverageMeals', 'Meals')) + '</span>'
        + '<span class="htfp-cov-bar" role="img" aria-label="' + escFn(mealTxt) + '"><span style="--htfp-cov-pct:' + mealPctW + '%"></span></span>'
        + '<span class="htfp-cov-meta"><b>' + escFn(mealTxt) + '</b> <span>' + escFn(tr('panel.hydrationNutrition.coverageOfDay', 'of the day')) + '</span>' + (mealMeta ? ' <strong>' + escFn(mealMeta) + '</strong>' : '') + '</span>'
      + '</div>'
      + '<div class="htfp-cov-row">'
        + '<span class="htfp-cov-tag">💧 ' + escFn(tr('panel.hydrationNutrition.coverageWater', 'Water')) + '</span>'
        + '<span class="htfp-cov-bar is-water" role="img" aria-label="' + escFn(waterCarried.toFixed(1) + ' L') + '"><span style="--htfp-cov-pct:100%"></span></span>'
        + '<span class="htfp-cov-meta"><b>' + escFn(waterCarried.toFixed(1) + ' L') + '</b> ' + waterMeta + '</span>'
      + '</div>'
      + '</div>';
  }

  function _mealsCtaHtml(result) {
    // The card states the PLAN'S PROGRESS, not the estimate again. It used to
    // repeat this card's own headline ("3,240 kcal and 1.8 kg of food to cover")
    // one block lower, so the same two numbers appeared twice on one surface —
    // and the progress it did state was the plan's, which is the only fact here
    // the estimate above does not already carry. The wording is the ONE sentence
    // (`mealPlanSummaryText`), measured against THIS result's own scenario, so it
    // agrees with the panel's coverage bar and with the dashboard badge.
    var brief = null;
    try { brief = mealPlanBrief(_mealDraft(), result); } catch (_) { brief = null; }
    var lead = brief
      ? mealPlanSummaryText(brief, _t)
      : _t('widget.hydration.mealsCtaNoTrip', 'Plan the meals this trip needs, then shop for them and tick them off.');
    return '<div class="htfp-meals">'
      + '<div class="htfp-meals-ico" aria-hidden="true">🍱</div>'
      + '<div class="htfp-meals-main">'
      + '<div class="htfp-meals-title">' + _esc(_t('widget.hydration.mealsCtaTitle', 'Meal plan & shopping list')) + '</div>'
      + '<div class="htfp-meals-copy">' + _esc(lead) + '</div>'
      + '</div>'
      + '<button type="button" class="htfp-meals-btn" data-htfp-meals-open'
      + ' aria-label="' + _esc(_t('widget.hydration.mealsCtaAria', 'Open the Hydration & Nutrition meal planner')) + '"'
      + ' title="' + _esc(_t('widget.hydration.mealsCtaAria', 'Open the Hydration & Nutrition meal planner')) + '">'
      + _esc(_t('widget.hydration.mealsCtaOpen', 'Open meal planner')) + '</button>'
      + '</div>';
  }

  // ── HNP Consumption (PR 4) ─────────────────────────────────────────────
  // Reads/writes td_hnp_consumption_state through the single-owner store seam.
  // The widget is an ESM module, so it imports the store directly.

  function _locale() {
    if (typeof window !== 'undefined' && window.localStorage) {
      try { var s = window.localStorage.getItem('td_locale'); if (s === 'en' || s === 'es') return s; } catch (_) {}
    }
    return 'en';
  }

  var _CONSUME_CATEGORIES = [
    { key: 'meals', labelKey: 'panel.hydrationNutrition.consumeCategoryMeals', stateTrueKey: 'panel.hydrationNutrition.consumeEaten', stateFalseKey: 'panel.hydrationNutrition.consumeNotEaten' },
    { key: 'water', labelKey: 'panel.hydrationNutrition.consumeCategoryWater', stateTrueKey: 'panel.hydrationNutrition.consumeDrank', stateFalseKey: 'panel.hydrationNutrition.consumeNotDrank' },
    { key: 'food', labelKey: 'panel.hydrationNutrition.consumeCategoryFood', stateTrueKey: 'panel.hydrationNutrition.consumeEaten', stateFalseKey: 'panel.hydrationNutrition.consumeNotEaten' },
    { key: 'electrolytes', labelKey: 'panel.hydrationNutrition.consumeCategoryElectrolytes', stateTrueKey: 'panel.hydrationNutrition.consumeTaken', stateFalseKey: 'panel.hydrationNutrition.consumeNotTaken' },
  ];

  // Session-only date the on-trip card is showing; lazily set to today.
  var _consumeDate = null;
  // The scenario result the consumption rows were built from — the day-nav
  // repaint needs it to rebuild the same list for another date.
  var _consumeLastResult = null;

  function _consumeToday() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function _consumeDateIso() {
    if (!_consumeDate) _consumeDate = _consumeToday();
    return _consumeDate;
  }

  function _consumeDateLabel(dateISO) {
    try {
      var d = new Date(dateISO + 'T00:00:00');
      var opts = { weekday: 'short', month: 'short', day: 'numeric' };
      return d.toLocaleDateString(_locale(), opts);
    } catch (_) { return String(dateISO); }
  }

  // The emoji a category wears, and the one its rows fall back to. A meal
  // brings its own; a pack row has only a name, and a bare checkbox beside
  // "Water Carry 0.7L" says nothing a reader can scan.
  var _CONSUME_ICON = { meals: '🍱', water: '💧', food: '🥫', electrolytes: '⚡' };

  // Which category a row belongs to — ONE classifier for the groups and the
  // counts. A picked meal is a meal whatever its name mentions; a pack row is
  // read by what it is called (electrolytes first: "Electrolyte Tabs" is
  // neither water nor food).
  function _consumeCategoryOf(item) {
    if (item && item.isMeal) return 'meals';
    var lower = String((item && item.name) || '').toLowerCase();
    if (lower.indexOf('electrolyte') !== -1 || lower.indexOf('tab') !== -1) return 'electrolytes';
    if (lower.indexOf('water') !== -1) return 'water';
    if (lower.indexOf('food') !== -1) return 'food';
    return 'meals';
  }

  // Derived consumable rows from the scenario result (water, food, electrolytes,
  // pet water, pet food), plus the trip's picked meals — the same union the
  // Active Trip panel renders from.
  //
  // Each item is `{ name, icon, isMeal }`. It used to be a bare name, so the
  // rows had no emoji to wear and the category test re-parsed the name string.
  function _consumeItems(result) {
    var items = [];
    var seen = {};
    // The rows come from the SAME derivation the gear pack uses
    // (`deriveHydrationRows`): the result object carries totals, not rows, so
    // reading `result.rows` here left this list permanently empty — the reason
    // "the list" had nothing clickable in the first place.
    var rows = [];
    try { rows = deriveHydrationRows(result, _t) || []; } catch (_) { rows = []; }
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || !row.name) continue;
      var n = String(row.name);
      if (!seen[n]) { seen[n] = true; items.push({ name: n, icon: '', isMeal: false }); }
    }
    // Meals: read through the library's own picks, same as the panel does.
    try {
      var M = (typeof window !== 'undefined' && window.MealLibrary) || null;
      if (M && typeof M.listLibrary === 'function') {
        var lib = M.listLibrary() || [];
        // WHICH BUCKET the picks live in is the store's own rule
        // (`surfaceTripKey`): it answers the simulator on the dashboard and the
        // created trip everywhere else. Reading the draft's STORAGE key here
        // meant `getSelection('td_shell_designer_draft')` — a bucket nothing
        // ever wrote — so no picked meal ever reached this list.
        var _draftForKey = null;
        try { _draftForKey = (typeof _getDraft === 'function') ? _getDraft(null) : null; } catch (_) { _draftForKey = null; }
        var tripKey = (typeof M.surfaceTripKey === 'function')
          ? M.surfaceTripKey(_draftForKey || {})
          : ((typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
            ? window.tdDraftKey() : 'td_shell_designer_draft');
        var chosen = {};
        if (tripKey && typeof M.getSelection === 'function') {
          chosen = M.getSelection(tripKey) || {};
        }
        var byId = {};
        for (var j = 0; j < lib.length; j++) {
          if (lib[j] && lib[j].id) byId[lib[j].id] = lib[j];
        }
        var ids = Object.keys(chosen).filter(function (id) { return Number(chosen[id]) > 0 && !!byId[id]; });
        for (var k = 0; k < ids.length; k++) {
          var mn = byId[ids[k]];
          if (!mn) continue;
          var mname = mealText(mn, _locale(), 'name') || mn.name || '';
          if (!seen[mname]) { seen[mname] = true; items.push({ name: mname, icon: mn.icon || '', isMeal: true }); }
        }
      }
    } catch (_) { /* best-effort */ }
    return items;
  }

  /** The trip's calendar window — the same draft fields the panel reads, so
   *  the two surfaces cannot print different day numbers for one trip. */
  function _consumeTripWindow() {
    var d = null;
    try { d = (typeof _getDraft === 'function') ? _getDraft(null) : null; } catch (_) { d = null; }
    d = d || {};
    var startISO = String(d.startDate || d.endDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startISO)) return null;
    var days = Math.round(Number(d.durationDays) || 0);
    var endISO = String(d.endDate || '').slice(0, 10);
    if (!(days > 0) && /^\d{4}-\d{2}-\d{2}$/.test(endISO)) {
      days = Math.round((Date.parse(endISO + 'T00:00:00') - Date.parse(startISO + 'T00:00:00')) / 86400000) + 1;
    }
    return { startISO: startISO, days: days > 0 ? days : 1 };
  }

  /** Which day of the trip `dateISO` is, or 0 when it lies outside the window. */
  function _consumeDayNumber(dateISO, win) {
    if (!win) return 0;
    var n = Math.round((Date.parse(dateISO + 'T00:00:00') - Date.parse(win.startISO + 'T00:00:00')) / 86400000) + 1;
    return (n >= 1 && n <= win.days) ? n : 0;
  }

  /** One category: a header line with its own count, then its rows.
   *
   *  Every row is a button that spans the row, wears the item's own emoji and
   *  states its state — a list you READ is not a list you can LOG, and the old
   *  rows were `☐ Water Carry 0.7L` with no picture to scan for and no count to
   *  see. The stray `</div>` that closed the parent block early is gone with
   *  the rewrite: the groups were leaking out of `.htfp-consumption`, which is
   *  why the date nav ended up below them in the first place. */
  function _consumeCategoryHtml(cat, result, dateISO) {
    var all = _consumeItems(result);
    var catItems = all.filter(function (item) { return _consumeCategoryOf(item) === cat.key; });
    if (!catItems.length) return '';
    var state = {};
    try { state = getConsumption(dateISO) || {}; } catch (_) { state = {}; }
    var done = 0;
    var lis = '';
    for (var i = 0; i < catItems.length; i++) {
      var item = catItems[i];
      var name = item.name;
      var pressed = state[name] === true;
      if (pressed) done++;
      var ico = item.icon || _CONSUME_ICON[cat.key] || '•';
      var stateLabel = _t(pressed ? cat.stateTrueKey : cat.stateFalseKey,
        pressed ? (cat.key === 'water' ? 'Drank today' : 'Taken today')
          : (cat.key === 'water' ? 'Not drunk today' : 'Not taken today'));
      var aria = pressed
        ? _t('panel.hydrationNutrition.consumeUnmarkAria', 'Mark {item} as not consumed today').replace('{item}', name)
        : _t('hnp.consumption.consumeAria', 'Mark {item} consumed today').replace('{item}', name);
      lis += '<li class="htfp-consumption-item' + (pressed ? ' is-done' : '') + '" data-htfp-consume-item="' + _esc(name) + '">' +
        '<button type="button" class="htfp-consume-toggle" ' +
        'data-htfp-consume="item:' + _esc(name) + '" aria-pressed="' + (pressed ? 'true' : 'false') + '"' +
        ' aria-label="' + _esc(aria) + '">' +
        '<span class="htfp-consume-ico" aria-hidden="true">' + _esc(ico) + '</span>' +
        '<span class="htfp-consume-label">' + _esc(name) + '</span>' +
        '<span class="htfp-consume-state">' + _esc(pressed ? stateLabel : '') + '</span>' +
        '</button>' +
        '</li>';
    }
    var label = _t(cat.labelKey, cat.key.charAt(0).toUpperCase() + cat.key.slice(1));
    return '<section class="htfp-consume-group is-' + cat.key + '" data-htfp-consume-group="' + cat.key + '">' +
      '<div class="htfp-consume-group-head">' +
        '<span class="htfp-consume-group-ico" aria-hidden="true">' + _esc(_CONSUME_ICON[cat.key] || '•') + '</span>' +
        '<span class="htfp-consumption-category">' + _esc(label) + '</span>' +
        '<span class="htfp-consume-group-count"><b>' + done + '</b>/' + catItems.length + '</span>' +
      '</div>' +
      '<ul class="htfp-consumption-list">' + lis + '</ul>' +
      '</section>';
  }

  /** The on-trip consumption card: the day you are logging FIRST, then what is
   *  left of it, then one section per category.
   *
   *  The date nav used to sit UNDER the groups — you chose a day after reading
   *  the day — and it printed a hardcoded "Day 1 of 1" whatever the trip's
   *  length, while the totals counted the store's DOCUMENT instead of the day's
   *  items (so "2 of 2" described two days, not two rows). Those three are the
   *  whole of this rewrite: nav before the list, the trip's real day number, and
   *  totals over the items the list actually shows. */
  function _consumptionOnTripHtml(result, dateISO) {
    var items = _consumeItems(result);
    var state = {};
    try { state = getConsumption(dateISO) || {}; } catch (_) { state = {}; }
    var consumed = 0;
    for (var i = 0; i < items.length; i++) if (state[items[i].name] === true) consumed++;
    var total = items.length;
    var totalsLabel = _t('hnp.totals.consumedToday', '{x} of {y} items consumed today')
      .replace('{x}', String(consumed)).replace('{y}', String(total));
    var win = _consumeTripWindow();
    var dayNo = _consumeDayNumber(dateISO, win);
    var dayLabel = dayNo
      ? _t('hnp.totals.dayTotal', 'Day {n} of {m}').replace('{n}', String(dayNo)).replace('{m}', String(win.days))
      : _consumeDateLabel(dateISO);
    var pct = total > 0 ? Math.round((consumed / total) * 100) : 0;
    var groups = '';
    for (var c = 0; c < _CONSUME_CATEGORIES.length; c++) {
      groups += _consumeCategoryHtml(_CONSUME_CATEGORIES[c], result, dateISO);
    }
    var prevLabel = _t('widget.hydration.prevDayAria', 'Previous day');
    var nextLabel = _t('widget.hydration.nextDayAria', 'Next day');
    return '<div class="htfp-consume-block">' +
      // THE NAV COMES FIRST (user request): choose the day, then read it.
      '<div class="htfp-consume-date-nav">' +
        '<button type="button" class="htfp-consume-arrow" data-htfp-consume-date="prev" aria-label="' + _esc(prevLabel) + '" title="' + _esc(prevLabel) + '"><span aria-hidden="true">‹</span></button>' +
        '<span class="htfp-consume-date-label" data-bind="htfp-consumption-date">' + _esc(dayLabel) + '</span>' +
        '<button type="button" class="htfp-consume-arrow" data-htfp-consume-date="next" aria-label="' + _esc(nextLabel) + '" title="' + _esc(nextLabel) + '"><span aria-hidden="true">›</span></button>' +
      '</div>' +
      // The count IS the day's progress: the note that used to sit beside it
      // ("8 still to log", "Everything for this day is logged.") restated the
      // same arithmetic the "x of y" already carries. An empty day is the one
      // case the count cannot speak for itself — "0 of 0 items consumed today"
      // counts nothing — so it states why instead (user request: "simplify
      // this, remove duplications").
      (total === 0
        ? '<div class="htfp-consume-totals"><span class="htfp-consume-total-txt">' +
            _esc(_t('panel.hydrationNutrition.consumeEmptyNote', 'Nothing to log yet — pick meals or plan a trip and the day fills in.')) +
          '</span></div>'
        : '<div class="htfp-consume-totals">' +
            '<span class="htfp-consume-total-bar" role="img" aria-label="' + _esc(totalsLabel) + '"><span style="--htfp-consume-pct:' + pct + '%"></span></span>' +
            '<span class="htfp-consume-total-txt"><b data-bind="htfp-consumption-count">' + _esc(totalsLabel) + '</b></span>' +
          '</div>') +
      '<div class="htfp-consumption">' + groups + '</div>' +
      '</div>';
  }

  // Briefing: inline editable targets (water L, kcal, electrolytes tabs).
  function _consumptionTargetsHtml(draft) {
    var water = draft && draft.waterTargetL != null ? Number(draft.waterTargetL) : null;
    var kcal = draft && draft.kcalTarget != null ? Number(draft.kcalTarget) : null;
    var lyte = draft && draft.electrolyteTarget != null ? Number(draft.electrolyteTarget) : null;
    var parts = [];
    if (water != null && isFinite(water)) {
      parts.push('<div class="htfp-target-row">' +
        '<label class="htfp-target-label">' + _esc(_t('hnp.targets.water', 'Water target')) + '</label>' +
        '<input type="number" class="htfp-target-input" data-htfp-target="water" min="0" step="0.1" value="' + water.toFixed(1) + '" aria-label="' + _esc(_t('hnp.targets.water', 'Water target')) + '">' +
        '<span class="htfp-target-unit">' + _esc(_t('hnp.targets.unit.water', 'L')) + '</span>' +
        '</div>');
    }
    if (kcal != null && isFinite(kcal)) {
      parts.push('<div class="htfp-target-row">' +
        '<label class="htfp-target-label">' + _esc(_t('hnp.targets.kcal', 'kcal target')) + '</label>' +
        '<input type="number" class="htfp-target-input" data-htfp-target="kcal" min="0" step="100" value="' + kcal.toLocaleString() + '" aria-label="' + _esc(_t('hnp.targets.kcal', 'kcal target')) + '">' +
        '<span class="htfp-target-unit">' + _esc(_t('hnp.targets.unit.kcal', 'kcal')) + '</span>' +
        '</div>');
    }
    if (lyte != null && isFinite(lyte)) {
      parts.push('<div class="htfp-target-row">' +
        '<label class="htfp-target-label">' + _esc(_t('hnp.targets.electrolytes', 'Electrolytes target')) + '</label>' +
        '<input type="number" class="htfp-target-input" data-htfp-target="electrolytes" min="0" step="1" value="' + Math.round(lyte) + '" aria-label="' + _esc(_t('hnp.targets.electrolytes', 'Electrolytes target')) + '">' +
        '<span class="htfp-target-unit">' + _esc(_t('hnp.targets.unit.electrolytes', 'tabs')) + '</span>' +
        '</div>');
    }
    if (!parts.length) return '';
    return '<div class="htfp-targets">' + parts.join('') + '</div>';
  }

  // Export consumption PDF — best-effort, opens the full widget panel.
  function _printConsumptionPdf() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
        window.globalOpenWidgetFullPanel('HydrationTracker');
      }
    } catch (_) { /* no full panel surface */ }
  }

  function _wireConsumePdf(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var btn = null;
    try { btn = slotEl.querySelector('[data-htfp-export-consumption-pdf]'); } catch (_) { btn = null; }
    if (!btn || btn._wired || typeof btn.addEventListener !== 'function') return;
    btn._wired = true;
    btn.addEventListener('click', function (e) {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      _printConsumptionPdf();
    });
  }

  function _wireConsumeToggles(slotEl) {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    try {
      var toggles = slotEl.querySelectorAll('[data-htfp-consume]');
      for (var i = 0; i < toggles.length; i++) {
        var btn = toggles[i];
        if (btn._wired || typeof btn.addEventListener !== 'function') continue;
        btn._wired = true;
        btn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          var target = ev.target.closest ? ev.target.closest('[data-htfp-consume]') : null;
          if (!target) return;
          var key = target.getAttribute('data-htfp-consume');
          if (!key || key.indexOf('item:') !== 0) return;
          var itemName = key.slice(5);
          var dateISO = _consumeDateIso();
          var pressed = target.getAttribute('aria-pressed') === 'true';
          try { toggleConsumption(dateISO, itemName); } catch (_) { /* best-effort */ }
          target.setAttribute('aria-pressed', String(!pressed));
          // The row tints like the panel's does and the state reads only once
          // it is logged — the emoji is the row's picture now, not its state.
          var li = target.closest ? target.closest('.htfp-consumption-item') : null;
          if (li && li.classList) {
            if (pressed) li.classList.remove('is-done');
            else li.classList.add('is-done');
          }
          var stateSpan = target.querySelector('.htfp-consume-state');
          if (stateSpan) {
            var isWater = itemName.toLowerCase().indexOf('water') !== -1;
            var catKey = !pressed
              ? (isWater ? 'panel.hydrationNutrition.consumeDrank' : 'panel.hydrationNutrition.consumeTaken')
              : (isWater ? 'panel.hydrationNutrition.consumeNotDrank' : 'panel.hydrationNutrition.consumeNotTaken');
            stateSpan.textContent = pressed ? ''
              : _t(catKey, isWater ? 'Drank today' : 'Taken today');
          }
          // The day's numbers move with the row, IN PLACE: repainting the block
          // would drop keyboard focus onto <body> on every tick, and a
          // thirty-row day means thirty focus jumps.
          _syncConsumeCounts(slotEl);
        });
      }
    } catch (_) { /* best-effort */ }
  }

  /** Refresh the visible counts after a row was toggled: each group's n/m and
   *  the day's "x of y" beside its bar. Reads the DOM the user is looking at,
   *  so the header can never disagree with the tick that just moved. */
  function _syncConsumeCounts(slotEl) {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    var groups = slotEl.querySelectorAll('[data-htfp-consume-group]');
    var total = 0, done = 0;
    for (var g = 0; g < groups.length; g++) {
      var rows = groups[g].querySelectorAll('[data-htfp-consume-item]');
      var gd = 0;
      for (var r = 0; r < rows.length; r++) {
        if (rows[r].classList && rows[r].classList.contains('is-done')) gd++;
      }
      var countEl = groups[g].querySelector('.htfp-consume-group-count');
      if (countEl) countEl.innerHTML = '<b>' + gd + '</b>/' + rows.length;
      total += rows.length;
      done += gd;
    }
    var label = _t('hnp.totals.consumedToday', '{x} of {y} items consumed today')
      .replace('{x}', String(done)).replace('{y}', String(total));
    var txt = slotEl.querySelector('[data-bind="htfp-consumption-count"]');
    if (txt) txt.textContent = label;
    var bar = slotEl.querySelector('.htfp-consume-total-bar');
    if (bar) {
      bar.setAttribute('aria-label', label);
      var fill = bar.firstChild;
      if (fill && fill.style) fill.style.setProperty('--htfp-consume-pct', (total > 0 ? Math.round((done / total) * 100) : 0) + '%');
    }
  }

  /** Re-render the consumption block in place and re-wire what it contains.
   *  One seam for "the day moved" and "a row was logged": both change the nav,
   *  the totals and the lists, so both replace the same element. */
  function _repaintConsumeBlock(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var block = null;
    try { block = slotEl.querySelector('.htfp-consume-block'); } catch (_) { block = null; }
    if (!block || !block.parentNode || typeof document === 'undefined') return;
    var replacement = document.createElement('div');
    replacement.innerHTML = _consumptionOnTripHtml(_consumeLastResult, _consumeDateIso());
    var nextEl = replacement.firstChild;
    if (!nextEl) return;
    block.parentNode.replaceChild(nextEl, block);
    _wireConsumeToggles(slotEl);
    _wireConsumeDateNav(slotEl);
  }

  function _wireConsumeDateNav(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var prev = null, next = null;
    try { prev = slotEl.querySelector('[data-htfp-consume-date="prev"]'); } catch (_) { prev = null; }
    try { next = slotEl.querySelector('[data-htfp-consume-date="next"]'); } catch (_) { next = null; }
    if (!prev && !next) return;
    var step = function (dir) {
      return function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var cur = _consumeDateIso();
        var d = new Date(cur + 'T00:00:00');
        d.setDate(d.getDate() + dir);
        var y = d.getFullYear();
        var m = String(d.getMonth() + 1).padStart(2, '0');
        var day = String(d.getDate()).padStart(2, '0');
        _consumeDate = y + '-' + m + '-' + day;
        // Re-render the whole block — nav + totals + lists. The nav is a
        // SIBLING of `.htfp-consumption` now (it comes first), so replacing the
        // list alone would leave yesterday's day chip above today's rows.
        _repaintConsumeBlock(slotEl);
      };
    };
    if (prev && !prev._wired) { prev._wired = true; prev.addEventListener('click', step(-1)); }
    if (next && !next._wired) { next._wired = true; next.addEventListener('click', step(1)); }
  }

  function _resultsHtml(result) {
    // The day-nav repaint re-renders the consumption block on its own; it needs
    // the same `result` the rows were derived from, or stepping a day would
    // empty the list until the next full render.
    _consumeLastResult = result;
    var activityLabel = _t('widget.hydration.activity.' + result.scenario.activity, result.activity.label);
    var intensityLabel = _t('widget.hydration.intensity.' + result.scenario.intensity, result.intensity.label);
    var temperatureLabel = _t('widget.hydration.temperature.' + result.scenario.temperature, result.temperature.label);
    var personLabel = _t('widget.hydration.person', 'Person');
    var petLabel = _t('widget.hydration.pet', 'Pet');
    var groupLabel = result.people.length + ' ' + personLabel + (result.people.length === 1 ? '' : 's') + (result.pets.length ? ' · ' + result.pets.length + ' ' + petLabel + (result.pets.length === 1 ? '' : 's') : '');
    // Context pills (user request): the trip-context line renders as small
    // chips — activity, intensity, duration, conditions, group — instead of
    // one long dot-separated sentence.
    // An overnight/multi-day trip states its LENGTH, not the day window: the
    // scenario's hours are the walking window (12h), and printing that beside
    // "7 days" would read as though the trip were half a day long.
    var lengthPill = (result.tripDays >= 2)
      ? _t('widget.hydration.tripDaysPill', '{n} days').replace('{n}', String(result.tripDays))
      : result.scenario.duration + 'h';
    // A ROUTE-PRICED estimate says where it came from (user request: the card
    // must state that the effort is the route's moving time, not the window the
    // trip sits in). Only present when the engine priced a route — a trip with
    // no distance is planned from its window and claims nothing else.
    var routeKm = Number(result.distanceKm) || 0;
    var routePill = routeKm > 0
      ? _t('widget.hydration.routeTimePill', 'Route time · {km} km').replace('{km}', routeKm.toFixed(1))
      : '';
    var ctxPills = [
      result.activity.icon + ' ' + activityLabel,
      intensityLabel,
      lengthPill,
      routePill,
      temperatureLabel,
      groupLabel
    ].filter(function (p) { return !!p; }).map(function (p) {
      return '<span class="htfp-ctx-pill">' + _esc(p) + '</span>';
    }).join('');
    // This body only renders in a trip now; the dashboard states the meal plan
    // instead, so the kicker has one value (no mode ternary).
    var kicker = _t('widget.hydration.tripEstimate', 'Trip estimate');
    // The water meter that used to sit here is gone (user request: "simplify
    // this, remove duplications"): its fill was the CARRY-LIMIT bar's number
    // (1.6 / 3 L = 53%, both bars on one card reading 53%), and the head above
    // already states the total it visualised. Ask the limits block what a bar
    // is worth - it is the block that owns the caps.
    var _totalFluidsL = (result && (result.waterToCarryL != null
      ? Number(result.waterToCarryL)
      : (Number(result.totalWater) || 0) + (Number(result.cookWaterL) || 0))) || 0;
    return '<div class="htfp-results" data-results="true">' +
      '<div class="htfp-result-head"><div><div class="htfp-result-kicker">' + _esc(kicker) + '</div><div class="htfp-result-context">' + ctxPills + '</div></div><div class="htfp-total"><div class="htfp-total-value">' + _totalFluidsL.toFixed(1) + 'L</div><div class="htfp-total-unit">' + _esc(_t('widget.hydration.totalFluids', 'Total fluids')) + '</div></div></div>' +
      // Two tiles: pace and tabs. The kcal tile was the SAME number the
      // nutrition row prints directly underneath it (once as "3,550" in a box,
      // once as "3,550" beside its bar), and two boxes stating one figure taught
      // the reader to check whether they agree (user: "can we remove duplicated
      // info?") — that row owns it, with its bar, its protein and its unit. The
      // food tile went the same way: its kilogramme is the numerator of the FOOD
      // CARRY bar below, which states it against the cap (user: "simplify this,
      // remove duplications").
      '<div class="htfp-stat-grid">' +
        '<div class="htfp-stat htfp-stat--blue"><div class="htfp-stat-value">' + result.perPersonWaterRate.toFixed(2) + ' L/h</div><div class="htfp-stat-label">' + _esc(_t('widget.hydration.perPersonPace', 'Per-member pace')) + '</div></div>' +
        '<div class="htfp-stat htfp-stat--orange"><div class="htfp-stat-value">' + result.electrolytes + '</div><div class="htfp-stat-label">' + _esc(_t('widget.hydration.electrolyteTabs', 'Electrolyte tabs')) + '</div></div>' +
        // THE KCAL TILE REPLACED THE NUTRITION ROW (user request 2026-11-20:
        // "simplify this and only show the important things"): the row was an
        // icon, a decorative bar and the same number in a third box. The tile
        // states the figure and its unit beside the two it belongs with — and
        // no protein, which the plan never modelled (user request 2026-11-20:
        // "remove the made up protein row").
        '<div class="htfp-stat htfp-stat--green"><div class="htfp-stat-value" data-htfp-kcal="' + result.totalCalories + '">' + result.totalCalories.toLocaleString() + '</div><div class="htfp-stat-label">' + _esc(_t('widget.hydration.kcalUnit', 'kcal')) + '</div></div>' +
      '</div>' +
      _memberBreakdownHtml(result) +
      '<div class="htfp-warning"' + (result.warning ? '' : ' hidden') + '>⚠️ <span>' + _esc(result.warning ? _t('widget.hydration.demandWarning', result.warning) : '') + '</span></div>' +
      // Coverage (meals + water) instead of carry-limit caps — clearer for this card.
      _carryCoverageHtml(result, _t, _esc) +
      resupplyPlanHtml(result, _t, _esc) +
      _mealsCtaHtml(result) +
      // PACKING MATH IS A DISCLOSURE NOW, NOT A SECTION (user request
      // 2026-11-20: "simplify this and only show the important things"): three
      // estimate cells and a disclaimer sat in the card's flow under the meal
      // door that is the card's actual action. Native <details>, so the row is
      // one tap away and the open/closed state needs no wiring.
      (function () {
        var pm = _packingMathHtml(result);
        if (!pm) return '';
        return '<details class="htfp-more"><summary>'
          + '<span class="htfp-more-title">\u{1F9FA} ' + _esc(_t('widget.hydration.packMath', 'Packing math')) + '</span>'
          + '<span class="htfp-more-meta">' + _esc(_t('widget.hydration.packEstimate', 'estimates')) + '</span>'
          + '</summary>' + pm + '</details>';
      })()
      // ── HNP consumption (PR 4) ─────────────────────────────────────────
      // Briefing phase: inline editable targets (below pack sync).
      + _consumptionTargetsHtml(_getDraft({}))
      // On Trip phase: per-item consumption list grouped by category.
      + _consumptionOnTripHtml(result, _consumeDateIso())
      // Summary phase: days × items table (renders empty when no data).
      + '<div class="htfp-footnote">' + _esc(_t('widget.hydration.estimateNote', 'Estimate for planning, not a medical prescription. Drink to thirst, adjust for conditions, and carry an emergency reserve. Pet needs vary by species, health, and heat.')) + '</div>' +
    '</div>';
  }

  /**
   * "Per member" — what each person and each animal on the trip needs.
   *
   * The headline figures are the GROUP's, and a group packs against the
   * per-member ones: "We need 11 litres" does not tell Alex how much of it is
   * his, and a pet's needs are its OWN (its own rate profile, its own weight),
   * so folding them into one number hides the animal entirely. Rendered only
   * when there is more than one head — a solo trip is already fully described by
   * its totals — and from the engine's own per-member figures, never re-derived
   * here (a second derivation is how two surfaces come to disagree).
   */
  function _memberBreakdownHtml(result) {
    var people = (result && Array.isArray(result.people)) ? result.people : [];
    var pets = (result && Array.isArray(result.pets)) ? result.pets : [];
    var cookL = (result && typeof result.cookWaterL === 'number') ? result.cookWaterL : 0;
    if (people.length + pets.length < 2 && !(cookL > 0.0001)) return '';
    var rows = [];
    people.concat(pets).forEach(function (m) {
      if (!m || typeof m.waterL !== 'number') return;
      rows.push('<div class="htfp-pmbr-row">'
        + '<span class="htfp-pmbr-name">' + _esc((m.icon ? m.icon + ' ' : '') + m.name) + '</span>'
        + '<span class="htfp-pmbr-val">' + m.waterL.toFixed(1) + ' L · ' + Math.round(m.calories || 0).toLocaleString() + ' kcal</span>'
        + '</div>');
    });
    if (cookL > 0.0001) {
      rows.push('<div class="htfp-pmbr-row">'
        + '<span class="htfp-pmbr-name">🔥 ' + _esc(_t('widget.hydration.cookSoakWater', 'Cook & soak water')) + '</span>'
        + '<span class="htfp-pmbr-val">' + (Math.round(cookL * 10) / 10).toFixed(1) + ' L</span>'
        + '</div>');
    }
    if (!rows.length) return '';
    return '<div class="htfp-breakdown">'
      + '<div class="htfp-section-label"><span>\u{1F465} ' + _esc(_t('widget.hydration.perPerson', 'Per member')) + '</span>'
      + '<strong>' + _esc(_t('widget.hydration.tripTotal', 'Trip total')) + '</strong></div>'
      + '<div class="htfp-pmbr-rows">' + rows.join('') + '</div>'
      + '</div>';
  }

  /**
   * "Packing math" — what the kcal target weighs PACKED, and which gas canister
   * carries the trip.
   *
   * Everything here is an ESTIMATE over the heuristics in js/packing-math.mjs
   * (packed-food density, grams per boil), and the block says so in its own
   * note — a food weight derived from a kcal target is a useful planning
   * figure, not a measurement, and the card must not imply otherwise.
   *
   * Renders nothing when the module is absent or the scenario states no
   * calories, so a partial boot loses the section rather than inventing zeros.
   */
  function _packingMathHtml(result) {
    var PM = (typeof window !== 'undefined') ? window.PackingMath : null;
    if (!PM || typeof PM.packingMath !== 'function') return '';
    var kcal = result && typeof result.totalCalories === 'number' ? result.totalCalories : 0;
    var days = (result && result.resupply && typeof result.resupply.days === 'number')
      ? result.resupply.days
      : ((result && result.scenario && typeof result.scenario.duration === 'number') ? result.scenario.duration / 8 : 1);
    var out;
    try { out = PM.packingMath({ kcal: kcal, days: days }); } catch (_) { return ''; }
    if (!out) return '';
    if (!(out.food && out.food.grams) && !(out.fuel && out.fuel.grams)) return '';

    var U = (typeof window !== 'undefined') ? window.Units : null;
    function fmtGrams(g) {
      if (U && typeof U.formatWeight === 'function') {
        try { return U.formatWeight(g); } catch (_) { /* fall through */ }
      }
      return g >= 1000 ? (g / 1000).toFixed(2) + ' kg' : Math.round(g) + ' g';
    }
    var cells = [];
    cells.push('<div class="htfp-pm-cell"><div class="htfp-pm-val">' + _esc(fmtGrams(out.food.grams))
      + '</div><div class="htfp-pm-lbl">' + _esc(_t('widget.hydration.packFood', 'Food (packed)')) + '</div></div>');
    cells.push('<div class="htfp-pm-cell"><div class="htfp-pm-val">' + _esc(fmtGrams(out.fuel.grams))
      + '</div><div class="htfp-pm-lbl">' + _esc(_t('widget.hydration.packFuel', 'Fuel')) + '</div></div>');
    if (out.canister && out.canister.sizeGrams != null) {
      cells.push('<div class="htfp-pm-cell"><div class="htfp-pm-val">' + _esc(fmtGrams(out.canister.sizeGrams))
        + '</div><div class="htfp-pm-lbl">' + _esc(_t('widget.hydration.packCanister', 'Canister to buy')) + '</div></div>');
    }
    // A need beyond every listed canister must SAY SO rather than presenting
    // the largest size as though it covered the trip.
    var note = (out.canister && out.canister.fitsAllSizes === false)
      ? _t('widget.hydration.packTooMuch', 'More fuel than a standard canister holds — plan a refill or a larger stove fuel.')
      : _t('widget.hydration.packNote', 'Estimates from packed-food density and fuel per boil — your meals and stove will differ.');

    // Rows and note only: the CALLER owns the title. The section is one
    // collapsed disclosure now, and a "Packing math · estimates" header inside
    // a "Packing math" summary is the same words twice in 10px of space.
    return '<div class="htfp-packmath" role="region" aria-label="' + _esc(_t('widget.hydration.packMathAria', 'Packing math')) + '">'
      + '<div class="htfp-packmath-rows">' + cells.join('') + '</div>'
      + '<div class="htfp-packmath-note">' + _esc(note) + '</div>'
      + '</div>';
  }

  // ═══ Dashboard mode: the meal plan ══════════════════════════════════════
  //
  // Outside a trip this widget used to render a SECOND scenario surface — five
  // pickers, two sliders and the Adventure Crew editor over a private saved
  // state. That is what made the compact card, the panel and this widget able
  // to disagree about one "what if", and the panel has since become the only
  // scenario surface (`services/HydrationScenario.mjs` owns the state, its
  // builder and its signal).
  //
  // The dashboard mode therefore states the MEAL plan: the store's own counts,
  // this trip's picks and the shopping list — the ONE derivation
  // (`services/MealShoppingList.mjs`) the panel's Shopping tab renders, so the
  // "To buy" stat here cannot disagree with the list there. Every figure is a
  // count of stored rows, and the only measure is the shared scenario's own
  // coverage line (the same sentence the compact card states).

  /** The locale the meal words are read in (the store keeps bilingual meals). */
  function _mealLocale() {
    try {
      var loc = (typeof window !== 'undefined' && window.localStorage)
        ? window.localStorage.getItem('td_locale') : null;
      return loc === 'es' ? 'es' : 'en';
    } catch (_) { return 'en'; }
  }

  /**
   * Everything the dashboard mode states, read through the store's seams.
   *
   * `surfaceTripKey` is the store's own bucket rule (the one the panel's
   * `_tripKey()` uses), so the picks listed here are the picks the planner
   * opens. Nothing is computed twice: the brief is `mealPlanBrief` over the
   * shared scenario, the list is `deriveShoppingItems`, the split is
   * `countToBuy`.
   */
  function _dashboardMeals(draft) {
    var locale = _mealLocale();
    var out = {
      locale: locale,
      key: '',
      brief: null,
      picks: [],
      mine: [],
      favCount: 0,
      items: [],
      counts: { total: 0, toBuy: 0, owned: 0 },
    };
    var M = MealLibrary;
    if (!M || typeof M.listLibrary !== 'function') return out;
    var lib = [];
    try { lib = M.listLibrary() || []; } catch (_) { lib = []; }
    var byId = {};
    for (var i = 0; i < lib.length; i++) {
      if (lib[i] && lib[i].id) byId[lib[i].id] = lib[i];
    }
    try { out.key = M.surfaceTripKey(draft) || ''; } catch (_) { out.key = ''; }
    var chosen = {};
    if (out.key && typeof M.getSelection === 'function') {
      try { chosen = M.getSelection(out.key) || {}; } catch (_) { chosen = {}; }
    }
    var pantry = {};
    if (out.key && typeof M.getPantry === 'function') {
      try { pantry = M.getPantry(out.key) || {}; } catch (_) { pantry = {}; }
    }

    // This trip's picks, in the library's own order so the list does not jump
    // between paints (the selection is a map; its key order is not a promise).
    var ids = Object.keys(chosen).filter(function (id) { return !!byId[id]; });
    for (var p = 0; p < lib.length; p++) {
      var meal = lib[p];
      if (!meal || ids.indexOf(meal.id) === -1) continue;
      out.picks.push({
        id: meal.id,
        icon: meal.icon || '🍽️',
        name: mealText(meal, locale, 'name') || '',
        servings: Math.max(1, Math.round(Number(chosen[meal.id]) || 1)),
        kcal: Math.round(Number(meal.kcal) || 0),
      });
    }

    // The user's own meals: theirs, editable, and never hidden as a
    // recommendation (the store's own rule).
    var mine = [];
    try { mine = (typeof M.listUserMeals === 'function') ? (M.listUserMeals() || []) : []; } catch (_) { mine = []; }
    for (var u = 0; u < mine.length; u++) {
      var own = mine[u];
      if (!own) continue;
      out.mine.push({
        id: own.id,
        icon: own.icon || '🍽️',
        name: mealText(own, locale, 'name') || '',
        kcal: Math.round(Number(own.kcal) || 0),
        grams: Math.round(Number(own.grams) || 0),
      });
    }
    try { out.favCount = Object.keys((typeof M.favorites === 'function') ? (M.favorites() || {}) : {}).length; } catch (_) { out.favCount = 0; }

    // The shopping list's ONE derivation (E-2). The resolvers are the store's
    // and the meal's own bilingual words, exactly as the panel passes them.
    var extras = {};
    if (out.key && typeof M.getExtras === 'function') {
      try { extras = M.getExtras(out.key) || {}; } catch (_) { extras = {}; }
    }
    try {
      out.items = deriveShoppingItems({
        chosen: chosen,
        extras: extras,
        mealById: function (id) { return byId[id] || null; },
        ingredientLines: function (m) { return mealText(m, locale, 'ingredients') || []; },
        mealName: function (m) { return mealText(m, locale, 'name') || ''; },
        normalizeItemKey: (typeof M.normalizeItemKey === 'function') ? M.normalizeItemKey : null,
      }) || [];
    } catch (_) { out.items = []; }
    try {
      out.counts = countToBuy(out.items, pantry);
    } catch (_) {
      out.counts = { total: out.items.length, toBuy: out.items.length, owned: 0 };
    }

    // The progress line's numbers, measured against the SHARED scenario — the
    // same one the panel's coverage bar measures against, so the badge and the
    // panel cannot state two different percentages for one plan.
    var scen = null;
    try {
      // A STARTED TRIP MEASURES AGAINST ITS OWN PLAN, never the sandbox (user
      // instruction 2026-11-22: "never carry the dashboard hydration simulation
      // data into the active trip"). This tab is reachable from inside a
      // running trip, and a coverage bar measured against the dialled dashboard
      // scenario would be a percentage of a plan the trip does not carry.
      // `frozenTripResult` is the plan a started trip states; with no trip, the
      // shared dialled scenario is this dashboard tab's own question.
      var hscSnap = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
      scen = (hscSnap && typeof hscSnap.frozenTripResult === 'function') ? hscSnap.frozenTripResult() : null;
      if (!scen) scen = sandboxPlanResult(draft);
    } catch (_) { scen = null; }
    try { out.brief = mealPlanBrief(draft, scen || undefined); } catch (_) { out.brief = null; }
    if (!out.brief) out.brief = { servings: out.picks.length, coveragePct: 0, hasPicks: out.picks.length > 0 };
    return out;
  }

  /** One row of a section: an icon, a name, and the row's own two figures. */
  function _dashRow(icon, name, meta) {
    return '<div class="htfp-dash-row">'
      + '<span class="htfp-dash-ico" aria-hidden="true">' + _esc(icon) + '</span>'
      + '<span class="htfp-dash-name">' + _esc(name) + '</span>'
      + '<span class="htfp-dash-meta">' + _esc(meta) + '</span>'
      + '</div>';
  }

  // ── Section open/closed persistence ─────────────────────────────────────
  // The dashboard rebuilds its HTML on every repaint (innerHTML), so the
  // <details> open state must be read from storage before paint and written
  // back on every toggle. KEY: td_htfp_dash_sec_open → JSON { mine: bool, shop: bool }.
  // Returns only the STORED state (caller applies its own fallback defaults).
  function _htfpSecOpen() {
    try {
      if (window.localStorage) {
        var raw = window.localStorage.getItem('td_htfp_dash_sec_open');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return { mine: !!parsed.mine, shop: !!parsed.shop };
          }
        }
      }
    } catch (_) {}
    return {};
  }

  function _htfpSecOpenSet(id, open) {
    try {
      if (!window.localStorage) return;
      var cur = _htfpSecOpen();
      cur[id] = !!open;
      window.localStorage.setItem('td_htfp_dash_sec_open', JSON.stringify(cur));
    } catch (_) {}
  }

  /**
   * A `<details>` section: icon, title, count, and the chevron chip.
   *
   * Native disclosure, not a custom expander — `<summary>` is keyboard-operable
   * and announced as expanded/collapsed, so the chevron is the visual half of a
   * state the element already states (AGENTS.md §5.2: native semantics first).
   */
  function _dashSection(id, icon, title, count, open, bodyHtml) {
    return '<details class="htfp-dash-sec" data-htfp-dash-sec="' + id + '"' + (open ? ' open' : '') + '>'
      + '<summary><span class="htfp-dash-sec-ico" aria-hidden="true">' + _esc(icon) + '</span>'
      + '<span class="htfp-dash-sec-title">' + _esc(title) + '</span>'
      // A zero pill beside two sections that are both empty is noise: the
      // count appears only when there is something to count.
      + (count > 0 ? '<span class="htfp-dash-sec-count">' + _esc(String(count)) + '</span>' : '')
      + '<span class="htfp-dash-chev" aria-hidden="true">\u25BE</span></summary>'
      + '<div class="htfp-dash-sec-body">' + bodyHtml + '</div>'
      + '</details>';
  }

  function _dashboardHtml(meals, secOpen) {
    secOpen = secOpen || {};
    var shopDefault = meals.counts.toBuy > 0;
    var summary = mealPlanSummaryText(meals.brief, _t) || _t('widget.hydration.mealsNone', 'No meals picked yet');
    // ── No "Meals for this trip" section here ───────────────────────────
    // The dashboard is the SIMULATOR surface, and that section listed the
    // picks of a trip that does not exist there (user request: "hide this if
    // dashboard mode"). The chosen meals are already stated twice on this
    // card — the head's summary line counts the servings, and the shopping
    // list below is their ingredients — so a third list of them, under a
    // heading naming a trip, is the one statement that belongs to the OTHER
    // mode.
    // ── The user's own meals ────────────────────────────────────────────
    var mineBody = meals.mine.length
      ? meals.mine.map(function (row) {
        var meta = _t('widget.hydration.dashKcalPer', '{n} kcal per serving').replace('{n}', String(row.kcal))
          + (row.grams > 0 ? ' · ' + _t('widget.hydration.dashGramsPer', '{n} g dry').replace('{n}', String(row.grams)) : '');
        return _dashRow(row.icon, row.name, meta);
      }).join('')
      : '<div class="htfp-dash-empty">' + _esc(_t('widget.hydration.dashMineEmpty', 'No meals of your own yet — build one in the meal planner.')) + '</div>';
    // ── What is left to buy ─────────────────────────────────────────────
    var shopBody;
    if (meals.items.length) {
      // The aisle glyph, from the shopping-list service's one classifier —
      // the same table the planner's list groups under, so a bottle of oil is
      // the same picture on both surfaces (user report: "it is not using the
      // right emojis"). A bare 🧾 on all 23 rows said nothing about any of them.
      var rows = meals.items.slice(0, 8).map(function (it) {
        var ico = AISLE_ICON[aisleOf(it.label)] || AISLE_ICON.other;
        return _dashRow(ico, it.label, it.meal || '');
      });
      var more = meals.items.length - 8;
      if (more > 0) {
        rows.push('<div class="htfp-dash-more">' + _esc(_t('widget.hydration.dashMore', '+{n} more in the planner').replace('{n}', String(more))) + '</div>');
      }
      shopBody = rows.join('')
        + '<div class="htfp-dash-foot">' + _esc(_t('widget.hydration.dashShopOwned', '{n} already on the shelf').replace('{n}', String(meals.counts.owned))) + '</div>';
    } else {
      shopBody = '<div class="htfp-dash-empty">' + _esc(_t('widget.hydration.dashShopEmpty', 'Nothing to buy yet — the ingredients of the meals you pick appear here.')) + '</div>';
    }

    return '<div class="htfp" id="htfp-root" role="region" aria-labelledby="htfp-title">'
      + '<div class="htfp-head"><div class="htfp-head-icon" aria-hidden="true">🍱</div>'
      + '<div class="htfp-head-copy"><div class="htfp-title" id="htfp-title">'
      + _esc(_t('widget.hydration.mealPlannerTitle', 'Meal Planner')) + '</div>'
      + '<div class="htfp-subtitle">' + _esc(summary) + '</div></div></div>'
      + '<div class="htfp-dash-stats">'
      // INLINE SVG, NOT THE GLYPH — the same rule the panel's Meals stage
      // follows. U+1F37D is Emoji_Presentation=No, so a 12px icon slot can get
      // the text glyph, which no ordinary font carries: the platform answers
      // with a boxed code and the tile reads as a broken icon (user report,
      // screenshot: the plate in the "My meals" tile). `svgMeal` is the same
      // mark the Meals stage wears and strokes with `currentColor`, so it
      // follows the tile's colour. The emoji stays as the fallback for a
      // surface that never loaded the UiKit registry.
      + '<div class="htfp-dash-stat htfp-dash-stat--sky"><span class="ico" aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS.svgMeal : '') || '\u{1F37D}\uFE0F') + '</span><span class="v">' + _esc(String(meals.mine.length)) + '</span><span class="k">' + _esc(_t('widget.hydration.dashMyMeals', 'My meals')) + '</span></div>'
      + '<div class="htfp-dash-stat htfp-dash-stat--amber"><span class="ico" aria-hidden="true">\u2B50</span><span class="v">' + _esc(String(meals.favCount)) + '</span><span class="k">' + _esc(_t('widget.hydration.dashFavourites', 'Favourites')) + '</span></div>'
      + '<div class="htfp-dash-stat htfp-dash-stat--green"><span class="ico" aria-hidden="true">\u{1F6D2}</span><span class="v">' + _esc(String(meals.counts.toBuy)) + '</span><span class="k">' + _esc(_t('widget.hydration.dashToBuy', 'To buy')) + '</span></div>'
      + '</div>'
      + _dashSection('mine', '\u{1F4DA}', _t('widget.hydration.dashMyMealsSection', 'My meals'), meals.mine.length, secOpen.mine !== undefined ? secOpen.mine : false, mineBody)
      + _dashSection('shop', '\u{1F9FE}', _t('widget.hydration.dashShopping', 'Shopping list'), meals.counts.toBuy, secOpen.shop !== undefined ? secOpen.shop : shopDefault, shopBody)
      // The door closes the CARD'S OWN BODY, directly under the sections it
      // opens (user request: "move this just below the .htfp-dash-sec"). It
      // used to be handed to the sheet's footer strip, which put it in the
      // chrome instead of under the rows it is a door to — so on a sheet the
      // card's content ended and the button appeared detached from it.
      + _dashCtaHtml()
      + '</div>';
  }

  /**
   * The card's ONE door — "Open the meal planner".
   *
   * It renders at the end of the card's body, immediately after the sections
   * (user request). `data-htfp-meals-panel` is the click contract, and the
   * body's delegated handler owns it.
   */
  function _dashCtaHtml() {
    return '<button type="button" class="htfp-dash-cta" data-htfp-meals-panel="1"'
      + ' aria-label="' + _esc(_t('widget.hydration.dashOpenAria', 'Open the meal planner — meals, picks and shopping list')) + '">'
      + '<span aria-hidden="true">🍱</span> ' + _esc(_t('widget.hydration.dashOpen', 'Open the meal planner')) + '</button>';
  }

  /**
   * The dashboard body. It paints, wires its ONE door, and repaints when the
   * store changes (`td:meals-changed`) or the shared scenario does — the two
   * things every figure here reads.
   */
  function _mountDashboardBody(slotEl, props) {
    // LIVE FLAG. The rail reuses ONE body element for every panel it mounts, so
    // a store listener left behind by a previous mount does not paint into a
    // detached node — it paints into whatever panel is on screen now (measured:
    // the planner's first pick dispatched `td:meals-changed`, this card's
    // listener answered, and the sheet showed the card instead of the planner,
    // reading as "Add best closes the planner"). `__htfpCleanup` clears it, so
    // the guard also covers a teardown that arrives with no slot argument.
    slotEl.__htfpLive = true;
    var paint = function () {
      if (slotEl.__htfpLive !== true) return;
      var meals = _dashboardMeals(_mealDraft());
      var secOpen = _htfpSecOpen();
      // The door is part of this string, so it is repainted with the body for
      // the same reason: a store write changes what sits above it.
      slotEl.innerHTML = '<style>' + CSS + '</style>' + _dashboardHtml(meals, secOpen);
    };
    paint();
    var onClick = function (event) {
      var target = event && event.target;
      if (!target || typeof target.closest !== 'function') return;
      if (!target.closest('[data-htfp-meals-panel]')) return;
      // The card's door is the SHARED doorway (one opener, one wiring
      // contract), not a second copy of the panel lookup.
      if (event.stopPropagation) event.stopPropagation();
      openMealsPanel();
    };
    slotEl.addEventListener('click', onClick);
    // Persist <details> open/closed state across repaints. toggle fires on
    // the element itself (does not bubble), so capture at the slot root.
    var onToggle = function (event) {
      var target = event && event.target;
      if (!target || !target.classList || !target.classList.contains('htfp-dash-sec')) return;
      var id = target.getAttribute('data-htfp-dash-sec');
      if (!id) return;
      _htfpSecOpenSet(id, target.open === true);
    };
    slotEl.addEventListener('toggle', onToggle, true);
    // ONE PAINT PER FRAME. One planner press announces on several of these
    // signals; rebuilding the whole card for each one flashed and repeated the
    // work. A host without rAF (Node suites) paints at once.
    var repaintQueued = false;
    var repaintFrame = null;
    var repaint = function () {
      if (repaintQueued) return;
      repaintQueued = true;
      var run = function () {
        repaintQueued = false;
        repaintFrame = null;
        paint();
      };
      try {
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          repaintFrame = window.requestAnimationFrame(run);
          return;
        }
      } catch (_) { /* no frame clock — paint now */ }
      run();
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('td:meals-changed', repaint);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('td:hydration-changed', repaint);
      // A stepped Water Carry is a NEW PLAN FIGURE, and the resupply plan is
      // measured from it: repaint on the planner's own announcement instead of
      // keeping the pre-step shortfall until the next unrelated change (user
      // report 2026-11-22: the block "needs to be updated if I change").
      document.addEventListener('td:hnp-plan-adjust-changed', repaint);
    }
    slotEl.__htfpCleanup = function () {
      slotEl.__htfpLive = false;
      if (repaintFrame != null) {
        try {
          if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(repaintFrame);
          }
        } catch (_) { /* the frame may already be gone */ }
        repaintFrame = null;
      }
      repaintQueued = false;
      slotEl.removeEventListener('click', onClick);
      slotEl.removeEventListener('toggle', onToggle, true);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('td:meals-changed', repaint);
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('td:hydration-changed', repaint);
        document.removeEventListener('td:hnp-plan-adjust-changed', repaint);
      }
      slotEl.__htfpCleanup = null;
    };
  }

  /**
   * The widget's ENTRY POINT: ONE explicit mode branch (E-4).
   *
   * The two modes share this file, its stylesheet and its bridge, and differ by
   * which body is composed — the Active Trip states the trip's estimate, the
   * dashboard states the meal plan. There is no `inTrip ? … : …` scattered below:
   * a third mode (or a mode that grows) has exactly one place to live.
   */
  function mountHydrationTrackerFull(slotEl, props) {
    if (!slotEl) return;
    if (typeof slotEl.__htfpCleanup === 'function') slotEl.__htfpCleanup();
    props = props || {};
    _htfpSlot = slotEl;
    _htfpProps = props;
    // THE BODY IS CHOSEN FROM THE SHELL'S MODE AT MOUNT (E-4), so a RESUME that
    // lands on the dashboard first — the dashboard's own mount normalises the
    // workspace to 'dashboard' — composed this card as the DASHBOARD body, and
    // it kept the simulator's meal plan until something unrelated re-mounted
    // it (user request 2026-11-30: "when we resume the trip we initiate
    // correctly the hydration and simulator active trip mode"). The Active
    // Trip's mount flips the mode to 'deployed' right after, so the card now
    // follows the flip: the body it was composed for is recorded here and the
    // shell's own mode change re-composes it in the right one.
    var wantsTrip = _inActiveTrip();
    slotEl.__htfpBody = wantsTrip ? 'trip' : 'dashboard';
    _htfpFollowShellMode(slotEl);
    return wantsTrip ? _mountTripBody(slotEl, props) : _mountDashboardBody(slotEl, props);
  }

  /**
   * Re-compose this card when the workspace crosses dashboard ⇄ deploy.
   *
   * ONE subscription per slot, re-armed by every mount (the previous one is
   * released first), so a card that is re-mounted for any other reason does
   * not accumulate listeners. The body tag is the guard: a torn-down slot has
   * none, so a mode flip after unmount cannot paint into a dead node.
   */
  function _htfpFollowShellMode(slotEl) {
    if (typeof slotEl.__htfpModeOff === 'function') {
      try { slotEl.__htfpModeOff(); } catch (_) { /* already unsubscribed */ }
    }
    slotEl.__htfpModeOff = null;
    try {
      var sm = (typeof window !== 'undefined') ? window.globalShellMode : null;
      if (!sm || typeof sm.onChange !== 'function') return;
      slotEl.__htfpModeOff = sm.onChange(function () {
        if (!slotEl.__htfpBody) return;
        if ((_inActiveTrip() ? 'trip' : 'dashboard') === slotEl.__htfpBody) return;
        try { mountHydrationTrackerFull(slotEl, slotEl.__htfpProps || {}); } catch (_) { /* the next paint still states the trip */ }
      });
    } catch (_) { slotEl.__htfpModeOff = null; }
  }

  /**
   * The Active Trip's body — UNCHANGED (E-4): the trip's own estimate, the
   * resupply plan, the packing math and the Gear Pack sync strip. It reads the
   * trip draft, writes nothing, and carries no simulator.
   */
  /**
   * The trip scenario with the user's stepped Water Carry as its LOAD.
   *
   * The engine prices the trip's REQUIREMENT from the body, so a stepped Water
   * Carry row used to change a pack row and nothing else: the resupply block
   * kept measuring the body's need against the cap while the bag held a
   * different load (user report 2026-11-22: the block "needs to be updated if I
   * change"). `carriedWaterL` raises the per-leg need to the load, which is the
   * same input the planner's own card hands over.
   */
  function _withCarriedWater(scenario) {
    try {
      if (!scenario || typeof scenario !== 'object') return scenario;
      var adj = readPlanAdjust(_getDraft({})) || {};
      var litres = Number(adj.water);
      if (!(litres > 0)) return scenario;
      var out = {};
      for (var k in scenario) {
        if (Object.prototype.hasOwnProperty.call(scenario, k)) out[k] = scenario[k];
      }
      out.carriedWaterL = litres;
      return out;
    } catch (_) { return scenario; }
  }

  function _mountTripBody(slotEl, props) {
    // In the Active Trip the planner shows REAL trip data (durationDays,
    // designed intensity, live weather temp, profile weight): the trip is the
    // authority here, and this body writes nothing.
    var scenario = tripDraftScenario(_getDraft(props), { weatherPrimary: true });
    // ONE PLAN, STATED ONCE (user question 2026-11-23: "if the total fluids is
    // set as 1.1 L then we carry 3.3 L ?? which one is correct?"). The step was
    // applied to the LOAD only — the legs were measured against the carried 3.3 L
    // while the headline went on stating the 1.1 L requirement, so one card
    // printed two plans. A stepped amount is a plan figure (see
    // `applyPlanAdjust`): the headline states the load the trip really carries.
    var _tripAdjust = readPlanAdjust(_getDraft({})) || {};
    var result = applyPlanAdjust(calculateScenario(_withCarriedWater(scenario)), _tripAdjust);
    var _hydResultSig = function (res) {
      try { return JSON.stringify(res || null) || ''; } catch (_) { return ''; }
    };
    var _lastHydDispatchSig = _hydResultSig(result);
    // Single source of truth bridge: announce the computed scenario so the
    // Gear Pack checklist can sync its derived Water/Food/Electrolytes rows.
    _dispatchHydrationChanged(result);
    // AUTO mode keeps the derived rows in the LIVE checklist automatically
    // (unpacked). Ownership: if the user already packed a derived row, AUTO
    // hands over to MANUAL (one-way) so this planner never prunes or
    // overwrites their pack. The rows themselves — and the switch — are the
    // meal planner's UI now (the pack-sync block is gone from this card).
    _autoManageChecklist(result);
    slotEl.innerHTML = '<style>' + CSS + '</style><div class="htfp" id="htfp-root" role="region" aria-labelledby="htfp-title">' +
      '<div class="htfp-head"><div class="htfp-head-icon" aria-hidden="true">💧</div><div class="htfp-head-copy"><div class="htfp-title" id="htfp-title">' + _esc(_t('widget.hydration.plannerTitle', 'Hydration & Nutrition Planner')) + '</div><div class="htfp-subtitle">' + _esc(_t('widget.hydration.plannerSubtitle', 'Build a realistic outing plan and see how each choice changes your load.')) + '</div>' + _demoBadgeHtml() + '</div></div>' +
      // Results first (user request): the estimate answers the question
      // before the simulator controls, so the numbers sit above the
      // scenario card instead of buried under it.
      // ONLY the results: the estimate reflects the trip plan as-is. The
      // scenario card, its pickers and the Adventure Crew editor are the
      // PANEL's now (the dashboard body does not render a scenario at all).
      _resultsHtml(result) +
      '</div>';

    function update() {
      var next = normalizeScenario(scenario);
      // ONE-WAY ownership first (user request: "if the user changes the auto
      // recommendation, the auto becomes MANUAL"): a user-packed derived row
      // flips AUTO → MANUAL BEFORE the strip renders, so the UI shows the
      // handed-over MANUAL state immediately. The pack hears the plan via
      // td:hydration-changed below (idempotent).
      // The repaint states the same plan the mount did: a step applied to the
      // load alone made the first paint and the first slide disagree.
      var nextResult = applyPlanAdjust(calculateScenario(_withCarriedWater(next)), readPlanAdjust(_getDraft({})) || {});
      _autoManageChecklist(nextResult);
      var resultEl = slotEl.querySelector('[data-results="true"]');
      if (resultEl) {
        var replacement = document.createElement('div');
        replacement.innerHTML = _resultsHtml(nextResult);
        var nextEl = replacement.firstChild;
        if (nextEl) {
          resultEl.parentNode.replaceChild(nextEl, resultEl);
        }
      }
      // Announce the recomputed scenario to the Gear Pack checklist only when
      // the plan actually changed. A checklist write (packing a tent, Pack All)
      // re-enters here through `td:gear-closet-changed`; re-announcing the same
      // plan made every Gear Pack listener remount its whole card, so one bulk
      // press re-rendered it several times for no new plan.
      var nextSig = _hydResultSig(nextResult);
      if (!nextSig || nextSig !== _lastHydDispatchSig) {
        if (nextSig) _lastHydDispatchSig = nextSig;
        _dispatchHydrationChanged(nextResult);
      }
    }

    // Emits the canonical hydration result on a document-level event so the
    // Gear Pack can re-derive its AUTO rows. No-op when the host has no
    // CustomEvent support (test sandboxes).
    // Emits the recomputed scenario on a document-level event so consumers
    // (the Gear Pack AUTO rows, the dashboard HydrationTracker compact card
    // + mini) can re-derive LIVE, without a refresh. Deliberately fired on
    // `document`, not `window`: a window-dispatched event only reaches window
    // listeners, while every current consumer (and the full widget's own
    // once-per-load handlers) binds on document — window listeners also see
    // a document-dispatched event, so document is the strictly more
    // compatible target. No-op when the host has no CustomEvent support
    // (test sandboxes).
    function _dispatchHydrationChanged(result) {
      try {
        // ONE announcement per answer: two cards (hidden inspector + side
        // card) mount the same plan, and each local mount used to dispatch its
        // own event. Every event remounted Gear Pack and the compact card on
        // the next frame for the same figures. Keep the last announced result
        // at module scope so the second mount is silent.
        var sig = '';
        try { sig = JSON.stringify(result || null) || ''; } catch (_e) { sig = ''; }
        if (sig && sig === _htfpLastDispatchSig) return;
        if (sig) _htfpLastDispatchSig = sig;
        if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function' &&
            typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
          document.dispatchEvent(new window.CustomEvent('td:hydration-changed', { detail: { result: result, trip: true } }));
        }
      } catch (_) { /* best-effort */ }
    }
    var onClick = function (event) {
      // THE MEALS DOOR (user report 2026-11-20: "fix the open meal planner that
      // it doesn't seem to do anything that CTA"). The button rendered with no
      // handler at all — every other control here is delegated from this one
      // listener, and this one was missed. Delegated, so it survives a repaint,
      // and routed through the SHARED doorway (one opener, one panel id).
      var mealsDoor = event.target.closest ? event.target.closest('[data-htfp-meals-open]') : null;
      if (mealsDoor) {
        if (event.stopPropagation) event.stopPropagation();
        if (event.preventDefault) event.preventDefault();
        openMealsPanel();
        return;
      }
      // Canonical demo badge → shared demo-data dialog (confirm + API-key
      // deep link), never the card's other actions.
      var demoBadge = event.target.closest ? event.target.closest('[data-gp-action="demo-api-keys"]') : null;
      if (demoBadge) {
        if (event.stopPropagation) event.stopPropagation();
        if (event.preventDefault) event.preventDefault();
        _openDemoDialog();
        return;
      }
      // THE RESUPPLY BLOCK'S SHORTCUT (user request 2026-11-22: "we need a short
      // cut to the preferences->hydratation->configuration"). The carry limits
      // ARE that configuration and this block is their consequence, so the press
      // opens Preferences at Extensions and then the extension's own detail card
      // (`globalOpenPluginDetail` — the same door the Configure CTA uses).
      var hnpConfig = event.target.closest ? event.target.closest('[data-htfp-hnp-config]') : null;
      if (hnpConfig) {
        if (event.stopPropagation) event.stopPropagation();
        if (event.preventDefault) event.preventDefault();
        try {
          if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
            window.globalOpenPreferencesModal('sec-plugins');
          }
          if (typeof window !== 'undefined' && typeof window.globalOpenPluginDetail === 'function') {
            window.globalOpenPluginDetail('hydrationNutrition');
          }
        } catch (_) { /* the block still states the plan */ }
        return;
      }
    };
    // The demo badge is the only keyboard-activated control in this body
    // (role=button): Enter/Space opens the shared demo dialog.
    var onKeyDown = function (event) {
      if (event && (event.key === 'Enter' || event.key === ' ') &&
          event.target && typeof event.target.closest === 'function' &&
          event.target.closest('[data-gp-action="demo-api-keys"]')) {
        if (event.preventDefault) event.preventDefault();
        _openDemoDialog();
      }
    };
    slotEl.addEventListener('click', onClick);
    slotEl.addEventListener('keydown', onKeyDown);
    // TWO-WAY (pack → planner): register this mount's refresh so a
    // td:gear-closet-changed from any pack mutation re-reads the checklist
    // live (packed counts + AUTO stale-name reconciliation). Bound once per
    // load; the refresh target is swapped on every mount.
    _wirePackLiveSync(update);
    // Live-sync: re-mount when the consumption store changes, so the card
    // stays in sync with toggles from the panel / compact card.
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !_htfpConsumeDocWired) {
      _htfpConsumeDocWired = true;
      document.addEventListener('td:hnp-consumption-changed', function () {
        if (_htfpSlot) mountHydrationTrackerFull(_htfpSlot, _htfpProps);
      });
    }
    _wireConsumeToggles(slotEl);
    _wireConsumeDateNav(slotEl);
    _wireConsumePdf(slotEl);
    // The same announcement the dashboard body answers: a stepped amount moves
    // the plan (and therefore the resupply legs), so this body re-renders with
    // it rather than stating the pre-step shortfall.
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('td:hnp-plan-adjust-changed', update);
    }
    slotEl.__htfpCleanup = function () {
      slotEl.removeEventListener('click', onClick);
      slotEl.removeEventListener('keydown', onKeyDown);
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('td:hnp-plan-adjust-changed', update);
      }
      slotEl.__htfpCleanup = null;
    };
  }

  function unmountHydrationTrackerFull(slotEl) {
    if (!slotEl) return;
    if (typeof slotEl.__htfpModeOff === 'function') {
      try { slotEl.__htfpModeOff(); } catch (_) { /* already unsubscribed */ }
    }
    slotEl.__htfpModeOff = null;
    // No body: a later mode flip must not re-mount what the host has torn down.
    slotEl.__htfpBody = null;
    if (typeof slotEl.__htfpCleanup === 'function') slotEl.__htfpCleanup();
    slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    // Single source of truth bridge (AGENTS.md §8 HydrationScenario): the
    // trip-draft mapping + reader ride the SAME existing bridge so classic
    // surfaces (the Active Trip companion's mission-status card) derive the
    // exact same real-trip estimate as the planner and the Gear Pack.
    window.HydrationScenarioCalculator = {
      calculate: calculateScenario,
      normalizeScenario: normalizeScenario,
      activities: ACTIVITIES,
      intensities: INTENSITIES,
      temperatures: TEMPERATURES,
      tripDraftScenario: tripDraftScenario,
      readTripDraftScenario: readTripDraftScenario,
      // The rows the plan DERIVES (Water Carry / Food Rations / Electrolyte
      // Tabs), on the same bridge because they are the same module's output.
      // The Hydration & Nutrition panel is a classic include and cannot import
      // the service, so it needs the derivation FROM the engine — a private
      // re-derivation there is the second answer that drifts the moment a rate
      // changes (it names the pack's derived rows and their verdict).
      deriveHydrationRows: deriveHydrationRows,
      // The plan a STARTED trip recommends, frozen at deploy (user request
      // 2026-11-21): the planner records it and the Gear Pack reads it, so the
      // checklist cannot state a plan the card already moved past.
      frozenTripResult: frozenTripResult,
      freezeTripResult: freezeTripResult,
      // The one way a DEPLOYED trip's frozen plan is re-derived (corrected
      // engine numbers). The planner owns the action; every other surface
      // follows the announcement it dispatches.
      recalculateTripPlan: recalculateTripPlan,
      // THE BAG'S WATER, ONE STATEMENT (user request 2026-12-14: "audit the
      // whole thing … so it is not too complex"). Every surface that says a
      // water figure reads this: it answers the three shares, the whole bag and
      // what a stretch can carry, so no surface has to add the same figures its
      // own way (`waterCarrySplit` is still absent from this bridge — its three
      // callers read the same numbers through this one).
      waterStatement: waterStatement,
      // …and WHAT THE STOPS MUST SUPPLY, from the same module: the Gear Pack's
      // plan band states "gather 8.9 L" beside the bag it mirrors (user request
      // 2026-12-14: "we need to mention the resupply plan here"), and a second
      // reading of `result.resupply` there would be the drift this bridge exists
      // to stop.
      resupplySummary: resupplySummary,
      // Forget the stepped amounts: a NEW trip starts from the engine's own
      // figures (the bucket name is shared, so the figures are not). Exposed on
      // the owner's bridge for the CREATE TRIP path, which must not name the key
      // itself (see `audit:hydration-plan-readers`).
      resetPlanAdjust: resetPlanAdjust,
      // …and the snapshot itself: a discarded trip's plan must not answer the
      // next one (the discard lists name this key through the owner's call).
      resetTripPlan: resetTripPlan,
      // …and the bucket the steps are filed under, so a surface never names it
      // privately: `planAdjustKey` scopes a created trip by its own identity,
      // and a second copy of that rule is how the stepper and the reader drift.
      planAdjustKey: planAdjustKey,
      // The hours the draft's own WINDOW spans (start → end, with the app's
      // canonical end preferred). Exposed because it is a RULE, not a figure:
      // a developer view that re-derived "start to end" from the two fields
      // would state a different window the moment the canonical end changes.
      draftWindowHours: draftWindowHours,
      // THE TRIP'S CONDITIONS, one derivation (2026-12-05: "1 composer … 1 source
      // of trip"). The Active Trip's conditions card and this panel's developer
      // view state the same facts because they call the same function; a surface
      // that re-derived them from the draft's raw fields is how "Distance: Not
      // set" appeared beside an engine that had priced 22.3 km.
      tripConditions: tripConditions,
      // The migrations: a trip that gained an id takes its steps with it on its
      // next edit, and the fingerprint buckets nothing can read any more are
      // dropped with the create that proves the id is live.
      carryPlanAdjustIdentity: carryPlanAdjustIdentity,
      pruneLegacyPlanAdjust: pruneLegacyPlanAdjust,
      // THE trip's plan, one answer: the frozen plan a started trip recommends,
      // else the engine on the trip draft. Every surface that quotes the plan
      // asks this, so none of them can choose a different precedence.
      tripPlanResult: tripPlanResult,
      // Is a trip running? The surface that wants the SANDBOX asks this first —
      // `sandboxPlanResult` refuses on its own, and these two members are the
      // explicit form for a caller that would rather not call it at all.
      tripRunning: tripRunning,
      // THE sandbox (user instruction 2026-11-22: "never carry the dashboard
      // hydration simulation data into the active trip"). ONE home: the dialled
      // scenario through the engine, marked and refused while a trip runs, so a
      // surface cannot build its own copy of it.
      sandboxPlanResult: sandboxPlanResult,
      sandboxScenario: sandboxScenario,
      // The user's CARRY LIMITS (how much water / food they can carry at once,
      // `null` = unlimited). They are the caps the resupply plan measures a leg
      // against; the extension's configuration card is the one editor and this
      // module owns the stored key.
      readCarryLimits: readCarryLimits,
      writeCarryLimits: writeCarryLimits,
      // The user's stepped amounts, so a classic surface (the dialer's live
      // water cell) reads them through the plan's owner instead of opening
      // `td_hnp_plan_adjust` itself — the private read that let the card say
      // 1,1 L while the pack drew 4.4 L (user report 2026-11-22).
      readPlanAdjust: readPlanAdjust,
      // …and the plan with those steps ON TOP (`applyPlanAdjust`), plus the
      // dialled-scenario pair the card resolves before the trip draft. The
      // planner's freeze asks all four, because it must record the plan the
      // CARD is showing — freezing `tripPlanResult()` alone recorded the draft
      // plan over a dialled one (user report 2026-11-22: a confirmed trip
      // restarted at 4.4 L / x7 / no pet rows over the 2.7 L / x5 / two pet
      // rows the card had stated).
      applyPlanAdjust: applyPlanAdjust,
      dashboardScenario: dashboardScenario,
      readDashboardScenario: readDashboardScenario,
      resultFromRows: resultFromRows,
      // Does this trip's MEAL PLAN cook? The Gear Pack asks (Ultralight drops the
      // stove, the fuel and the pot because its premise is "nothing is cooked",
      // and a planned hot dinner is the fact that premise cannot survive). The
      // answer is the shared `mealPlanBrief`'s — the PICKS, never the offers —
      // so the pack and the planner's own doorway cannot disagree about whether
      // this trip needs a stove.
      mealCooks: function (draft) {
        try {
          var brief = mealPlanBrief(draft);
          return !!(brief && brief.cooks);
        } catch (_) { return false; }
      },
      // The user's own body profile (weight/height/age/sex). The meal planner's
      // simulator reads it so a sandbox scenario plans the SAME body as a real
      // trip; a bridge without it silently planned a 70 kg stranger.
      readProfileBody: readProfileBody,
      // ── The SHARED dashboard scenario (Part B) ──────────────────────────
      // One stored patch (`td_hydration_scenario`, migrated once from the
      // widget's old key), one builder and one change signal, owned by the
      // service. The Hydration & Nutrition panel is a classic include and its
      // pills are the only WRITER; the compact card, Nearby Trails, the Active
      // Trip and the Gear Pack read the same answer through these members.
      // Each is the imported service function — never a bare global — because
      // a bridge member that resolves to nothing throws in the browser and is
      // swallowed by the panel's own `catch` (a silent failure).
      dashboardScenario: dashboardScenario,
      readDashboardScenario: readDashboardScenario,
      writeDashboardScenario: writeDashboardScenario,
      subscribeDashboardScenario: subscribeDashboardScenario,
      // ── The scenario's consequence BLOCKS (Part C) ──────────────────────
      // The carry bars, the resupply plan and the Adventure Crew editor are
      // rendered by `HydrationScenarioBlocks.mjs` and shown by two surfaces (the
      // panel is the second). Publishing the renderers — imported above, never
      // reached for as a bare global — is what lets the classic include draw the
      // same markup instead of a copy that drifts. `readCrewMembers` comes from
      // the scenario service: the panel needs the roster to draw the rows, and a
      // second reader of the crew stores is exactly the duplication this
      // module removes.
      resupplyPlanHtml: resupplyPlanHtml,
      carryLimitsHtml: carryLimitsHtml,
      adventureCrewHtml: adventureCrewHtml,
      crewSelectionFrom: crewSelectionFrom,
      readCrewMembers: readCrewMembers,
      crewWeightMin: CREW_WEIGHT_MIN,
      crewWeightMax: CREW_WEIGHT_MAX,
      crewWeightStep: CREW_WEIGHT_STEP
    };
    window.mountHydrationTrackerFull = mountHydrationTrackerFull;
    window.unmountHydrationTrackerFull = unmountHydrationTrackerFull;
    // AT inspector panel shell (user request: the active trip uses the
    // official hydration tracker; its full planner lives in the right
    // inspector). The planner renders its OWN header chrome (`.htfp-head`),
    // so the template is a plain panel card the widget mounts into — same
    // boot contract as the other `window.*FullTemplate` inspector panels
    // (ActiveTripView mounts each into its `at-insp-*` div at AT boot).
    window.HydrationTrackerFullTemplate = '<div class="at-insp-panel" id="at-insp-hydration-tracker" role="region" aria-label="' + _esc(_t('widget.hydration.plannerTitle', 'Hydration & Nutrition Planner')) + '"></div>';
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('HydrationTrackerFull', { mount: mountHydrationTrackerFull, unmount: unmountHydrationTrackerFull });
    }
  }

export { DEFAULTS, ACTIVITIES, INTENSITIES, TEMPERATURES, calculateScenario, mountHydrationTrackerFull, unmountHydrationTrackerFull };
