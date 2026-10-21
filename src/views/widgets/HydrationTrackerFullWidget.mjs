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
  import { DEFAULTS, ACTIVITIES, INTENSITIES, TEMPERATURES, toNumber, clamp, normalizeScenario, calculateScenario, tripDraftScenario, readTripDraftScenario, readProfileBody, readCrewMembers, deriveHydrationRows, splitConsumables, dashboardScenario, readDashboardScenario, writeDashboardScenario, subscribeDashboardScenario } from '/js/services/HydrationScenario.mjs';

  // Canonical gear-checklist write seam: persists, invalidates a confirmed
  // gear pack, re-hydrates the Active Trip chrome and announces
  // td:gear-closet-changed. Packing a derived Water/Food/Electrolyte row is a
  // real pack mutation, so it must invalidate like every other one.
  // The pack-sync mode (AUTO/MANUAL) is owned by the same module: the Gear
  // Pack READS it when deciding whether to render a derived row, so the chip
  // that writes it goes through the one owner rather than restating the key.
  import { _writeChecklist, _getPackedState, _readHydrationPackMode, _writeHydrationPackMode, gearPackPlanSyncState } from '/js/widgets/GearPackCore.mjs';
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
  import { deriveShoppingItems, countToBuy } from '/js/services/MealShoppingList.mjs';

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
    + '.htfp-section-label{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;color:var(--text-tertiary,#64748b);font-size:9px;font-weight:850;letter-spacing:1px;text-transform:uppercase;}'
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
    + '.htfp-members{display:grid;gap:6px}.htfp-member{display:grid;grid-template-columns:auto 28px minmax(0,1fr) 64px auto;align-items:center;gap:7px;padding:7px 8px;border:1px solid rgba(255,255,255,.07);border-radius:9px;background:rgba(255,255,255,.025);line-height:1;transition:transform .25s cubic-bezier(.34,1.56,.64,1),box-shadow .25s ease,border-color .25s ease,background .15s ease;border-color .25s ease}.htfp-member:hover{transform:translateY(-2px);box-shadow:0 6px 18px rgba(0,0,0,.35),0 0 10px rgba(56,189,248,.15);border-color:rgba(56,189,248,.3);background:rgba(255,255,255,.045)}.htfp-member.is-off{opacity:.48}.htfp-member.is-off:hover{transform:none;box-shadow:none;transform:none}.htfp-member input[type=checkbox]{width:16px;height:16px;margin:0;padding:0;accent-color:var(--htfp-green);flex-shrink:0}.htfp-member-avatar{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:linear-gradient(145deg,rgba(56,189,248,.2),rgba(167,139,250,.2));font-size:15px;transition:transform .25s cubic-bezier(.34,1.56,.64,1)}.htfp-member:hover .htfp-member-avatar{transform:scale(1.1)}.htfp-member-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;font-weight:800;line-height:1.2}.htfp-member-type{display:block;margin-top:1px;color:var(--text-tertiary,#64748b);font-size:8px;font-weight:650}.htfp-member-weight{width:64px;padding:4px 5px;margin:0;border:1px solid rgba(255,255,255,.1);border-radius:6px;background:rgba(0,0,0,.16);color:var(--text-primary,#f8fafc);font:750 10px Inter,system-ui,sans-serif;text-align:right;line-height:1.1;transition:background .2s ease,border-color .2s ease,transform .2s ease}.htfp-member:hover .htfp-member-weight{background:rgba(56,189,248,.08);border-color:rgba(56,189,248,.3);transform:translateY(-1px)}.htfp-member-unit{color:var(--text-tertiary,#64748b);font-size:8px}.htfp-crew-note{margin-top:7px;color:var(--text-tertiary,#64748b);font-size:9px;line-height:1.35}.htfp-crew-note strong{color:var(--htfp-green);}'
    + '.htfp-results{position:relative;overflow:hidden;border:1px solid rgba(56,189,248,.25);border-radius:16px;background:radial-gradient(circle at 90% 0%,rgba(56,189,248,.16),transparent 42%),linear-gradient(145deg,rgba(14,116,144,.16),rgba(255,255,255,.025));padding:14px}.htfp-result-head{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;margin-bottom:12px}.htfp-result-kicker{color:#bae6fd;font-size:9px;font-weight:850;letter-spacing:1px;text-transform:uppercase}.htfp-result-context{margin-top:4px;color:var(--text-secondary,#94a3b8);font-size:10px}.htfp-total{text-align:right}.htfp-total-value{font:900 29px/.9 Sora,Inter,sans-serif;color:#e0f2fe;letter-spacing:-1px}.htfp-total-unit{margin-top:4px;color:#bae6fd;font-size:9px;font-weight:800;letter-spacing:.7px;text-transform:uppercase}.htfp-meter{height:11px;margin:10px 0 13px;border-radius:99px;background:rgba(0,0,0,.23);border:1px solid rgba(255,255,255,.08);overflow:hidden}.htfp-meter-fill{height:100%;width:var(--htfp-water-pct);border-radius:inherit;background:linear-gradient(90deg,#38bdf8,#34d399);box-shadow:0 0 16px rgba(56,189,248,.3);transform-origin:left}.htfp-stat-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.htfp-stat{min-width:0;padding:8px 6px;border:1px solid rgba(255,255,255,.07);border-radius:9px;background:rgba(0,0,0,.13);text-align:center;transition:transform .25s cubic-bezier(.34,1.56,.64,1),box-shadow .25s ease,border-color .25s ease}.htfp-stat:hover{transform:translateY(-3px);box-shadow:0 8px 22px rgba(0,0,0,.4),0 0 14px rgba(56,189,248,.18);border-color:rgba(56,189,248,.3)}.htfp-stat-value{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:850 13px/1.1 Sora,Inter,sans-serif}.htfp-stat-label{margin-top:4px;color:var(--text-tertiary,#64748b);font-size:8px;font-weight:750;line-height:1.15;transition:color .25s ease}.htfp-stat:hover .htfp-stat-label{color:var(--text-secondary,#94a3b8)}.htfp-stat--green .htfp-stat-value{color:var(--htfp-green)}.htfp-stat--orange .htfp-stat-value{color:var(--htfp-orange)}.htfp-stat--blue .htfp-stat-value{color:var(--htfp-blue)}'
    + '.htfp-fuel{display:grid;grid-template-columns:42px minmax(0,1fr) auto;align-items:center;gap:9px;margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,.08)}.htfp-fuel-icon{display:grid;place-items:center;width:38px;height:38px;border-radius:11px;background:rgba(52,211,153,.12);font-size:20px}.htfp-fuel-label{color:var(--text-secondary,#94a3b8);font-size:9px;font-weight:800;letter-spacing:.7px;text-transform:uppercase}.htfp-fuel-bar{height:7px;margin-top:6px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden}.htfp-fuel-fill{height:100%;width:var(--htfp-fuel-pct);border-radius:inherit;background:linear-gradient(90deg,#34d399,#a3e635)}.htfp-fuel-value{font:850 15px Sora,Inter,sans-serif;color:#d1fae5;white-space:nowrap}.htfp-warning{display:flex;gap:7px;align-items:flex-start;margin-top:10px;padding:8px 9px;border-radius:9px;background:rgba(251,191,36,.1);border:1px solid rgba(251,191,36,.22);color:#fde68a;font-size:9px;line-height:1.35}.htfp-warning[hidden]{display:none}.htfp-results .htfp-result-context{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}.htfp-ctx-pill{display:inline-flex;align-items:center;padding:2px 8px;border-radius:99px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);color:var(--text-secondary,#94a3b8);font-size:8.5px;font-weight:700;line-height:1.5}.htfp-pack-sync{position:relative;display:flex;align-items:flex-start;gap:9px;margin-top:10px;padding:9px 10px;border-radius:10px;background:rgba(6,182,212,.08);border:1px solid rgba(6,182,212,.2)}.htfp-pack-ico{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:rgba(56,189,248,.14);font-size:15px;flex-shrink:0}.htfp-pack-main{min-width:0;flex:1}.htfp-pack-title{font-size:10px;font-weight:850;letter-spacing:.5px;text-transform:uppercase;color:#7dd3fc}.htfp-pack-rows{margin-top:2px;font-size:9.5px;color:var(--text-secondary,#94a3b8);line-height:1.35;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.htfp-pack-chip{flex-shrink:0;width:auto;margin:0;padding:3px 8px;border-radius:5px;font:850 8.5px/1.2 Inter,sans-serif;letter-spacing:.6px;cursor:pointer;background:rgba(6,182,212,.14);border:1px solid rgba(6,182,212,.35);color:#7dd3fc;transition:background .15s ease,border-color .15s ease,color .15s ease}.htfp-pack-chip.ok{background:rgba(6,182,212,.14);border-color:rgba(6,182,212,.35);color:#7dd3fc}.htfp-pack-chip.manual{background:rgba(251,191,36,.12);border-color:rgba(251,191,36,.35);color:#fbbf24}.htfp-pack-chip:hover{filter:brightness(1.15)}.htfp-pack-chip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}.htfp-pack-action{display:inline-flex;align-items:center;gap:5px;width:auto;max-width:100%;margin-top:7px;padding:5px 10px;border-radius:7px;background:rgba(52,211,153,.14);border:1px solid rgba(52,211,153,.35);color:#d1fae5;font:800 9.5px/1.2 Inter,sans-serif;cursor:pointer;transition:background .15s ease,border-color .15s ease,transform .15s ease}.htfp-pack-action:hover{background:rgba(52,211,153,.24);transform:translateY(-1px)}.htfp-pack-action:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}.htfp-pack-adjust{margin-top:7px;padding:6px 7px;border-radius:8px;background:rgba(251,191,36,.06);border:1px dashed rgba(251,191,36,.28);display:grid;gap:4px}.htfp-pack-adjust-title{color:#fbbf24;font-size:8px;font-weight:850;letter-spacing:.6px;text-transform:uppercase}.htfp-pack-adj-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;align-items:center;gap:7px;font-size:9.5px;color:var(--text-secondary,#94a3b8)}.htfp-pack-adj-ico{font-size:12px;line-height:1}.htfp-pack-adj-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}.htfp-pack-adj-val{font-weight:850;color:var(--text-primary,#f8fafc);white-space:nowrap}.htfp-pack-adj-btns{display:inline-flex;gap:4px}.htfp-pack-adj-btn{display:grid;place-items:center;width:20px;height:20px;margin:0;padding:0;border-radius:5px;background:rgba(251,191,36,.12);border:1px solid rgba(251,191,36,.3);color:#fde68a;font:800 11px/1 Inter,sans-serif;cursor:pointer;transition:background .15s ease,transform .15s ease}.htfp-pack-adj-btn:hover{background:rgba(251,191,36,.22);transform:translateY(-1px)}.htfp-pack-adj-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}.htfp-footnote{margin-top:10px;color:var(--text-tertiary,#64748b);font-size:8px;line-height:1.4}.htfp-error{padding:12px;border:1px solid rgba(248,113,113,.25);border-radius:10px;color:#fecaca;background:rgba(127,29,29,.14);font-size:10px}.htfp-empty{padding:12px;border:1px dashed rgba(255,255,255,.12);border-radius:10px;color:var(--text-secondary,#94a3b8);font-size:10px;line-height:1.4}.htfp-pack-conflict{display:flex;align-items:center;gap:5px;margin-top:6px;font-size:9px;font-weight:700;line-height:1.4;color:var(--text-warning,#fbbf24)}.htfp-pack-adopt{width:auto;margin:0;padding:2px 7px;border-radius:5px;font:800 8.5px/1.2 Inter,sans-serif;cursor:pointer;background:rgba(251,191,36,.16);border:1px solid rgba(251,191,36,.42);color:#fde68a;transition:background .15s ease}.htfp-pack-adopt:hover{background:rgba(251,191,36,.26)}.htfp-pack-adopt:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}.htfp-hidden{display:none!important}.htfp-resupply{margin-top:10px;padding:10px 11px;border-radius:10px;background:rgba(251,191,36,0.08);border:1px solid rgba(251,191,36,0.2)}.htfp-resupply-lines{display:flex;flex-direction:column;gap:4px;margin-top:6px}.htfp-resupply-line{font-size:9.5px;color:#fde68a;line-height:1.4;padding-left:14px;position:relative}.htfp-resupply-line::before{content:"";position:absolute;left:0;top:5px;width:5px;height:5px;border-radius:50%;background:#fbbf24}.htfp-resupply-note{margin-top:7px;font-size:8.5px;color:var(--text-tertiary,#64748b);line-height:1.4;padding-left:14px}.htfp-packmath{margin-top:10px;padding:10px 11px;border-radius:10px;background:rgba(56,189,248,0.07);border:1px solid rgba(56,189,248,0.2)}.htfp-packmath-rows{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:6px;margin-top:7px}.htfp-pm-cell{min-width:0;padding:7px 8px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.07)}.htfp-pm-val{font:850 13px/1.2 Sora,Inter,sans-serif;color:#e0f2fe;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.htfp-pm-lbl{margin-top:2px;color:var(--text-tertiary,#64748b);font-size:8px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.htfp-packmath-note{margin-top:7px;font-size:8.5px;color:var(--text-tertiary,#64748b);line-height:1.4}.htfp-breakdown{margin-top:10px;padding:10px 11px;border-radius:10px;background:rgba(148,163,184,.07);border:1px solid rgba(148,163,184,.16)}.htfp-pmbr-rows{display:flex;flex-direction:column;gap:4px;margin-top:6px}.htfp-pmbr-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;font-size:9.5px}.htfp-pmbr-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:750;color:var(--text-primary,#f8fafc)}.htfp-pmbr-val{font-weight:750;color:#bae6fd;white-space:nowrap;font-variant-numeric:tabular-nums}'
    // User request: scenario/stepper edits must NOT re-animate the results
    // card (the old pulse resize + bar re-fill on EVERY update was a
    // blink/grow effect). The meter/fuel fill animation plays exactly once —
    // gated behind .htfp-fill-init, which only the FIRST mount adds. All
    // later updates swap values with zero animation.
    + '.htfp-results.htfp-fill-init .htfp-meter-fill{animation:htfp-fill .7s cubic-bezier(.22,1,.36,1) both}.htfp-results.htfp-fill-init .htfp-fuel-fill{animation:htfp-fill .8s .08s cubic-bezier(.22,1,.36,1) both}'
    + '@keyframes htfp-fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}'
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
    + '.htfp-dash-stat{min-width:0;padding:9px 6px;border:1px solid rgba(255,255,255,.07);border-radius:10px;background:rgba(0,0,0,.13);text-align:center}'
    + '.htfp-dash-stat .v{display:block;font:850 15px/1.1 Sora,Inter,sans-serif;color:#e0f2fe}'
    + '.htfp-dash-stat .k{display:block;margin-top:4px;color:var(--text-tertiary,#64748b);font-size:8.5px;font-weight:750;line-height:1.15}'
    + '.htfp-dash-sec{border:1px solid var(--border-mockup,rgba(255,255,255,.08));border-radius:12px;background:linear-gradient(145deg,rgba(255,255,255,.05),rgba(255,255,255,.018))}'
    + '.htfp-dash-sec>summary{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 11px;cursor:pointer;list-style:none;border-radius:12px;color:var(--text-primary,#f8fafc);font:800 11px/1.2 Sora,Inter,sans-serif}'
    + '.htfp-dash-sec>summary::-webkit-details-marker{display:none}'
    + '.htfp-dash-sec>summary:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.htfp-dash-sec-count{margin-left:auto;color:#bae6fd;font:800 10px Inter,system-ui,sans-serif;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.28);border-radius:99px;padding:1px 8px}'
    + '.htfp-dash-sec-body{padding:0 11px 9px}'
    + '.htfp-dash-row{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid rgba(255,255,255,.06);font-size:10px}'
    + '.htfp-dash-ico{flex-shrink:0;font-size:12px;line-height:1}'
    + '.htfp-dash-name{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:750}'
    + '.htfp-dash-meta{flex-shrink:0;color:var(--text-secondary,#94a3b8);font-size:9px;white-space:nowrap}'
    + '.htfp-dash-empty{padding:8px 0;color:var(--text-secondary,#94a3b8);font-size:9.5px;line-height:1.4}'
    + '.htfp-dash-more{padding-top:6px;color:var(--text-tertiary,#64748b);font-size:8.5px}'
    + '.htfp-dash-foot{padding-top:7px;margin-top:2px;border-top:1px dashed rgba(255,255,255,.1);color:var(--text-tertiary,#64748b);font-size:8.5px}'
    + '.htfp-dash-cta{display:flex;align-items:center;justify-content:center;gap:7px;width:100%;min-height:44px;margin:0;padding:10px 12px;border-radius:11px;border:1px solid rgba(251,191,36,.42);background:rgba(251,191,36,.14);color:#fde68a;font:800 11px/1.2 Inter,system-ui,sans-serif;cursor:pointer;transition:background .15s ease,transform .15s ease}'
    + '.htfp-dash-cta:hover{background:rgba(251,191,36,.24)}'
    + '.htfp-dash-cta:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '@media (max-width:390px){.htfp-pickers{grid-template-columns:repeat(2,minmax(0,1fr))}.htfp-picker--wide{grid-column:1/-1}.htfp-stat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.htfp-result-head{align-items:flex-start;flex-direction:column}.htfp-total{text-align:left}.htfp-member{grid-template-columns:auto 28px minmax(0,1fr) 58px auto}.htfp-member-weight{width:58px}}'
    + '@media (prefers-reduced-motion:reduce){.htfp-meter-fill,.htfp-fuel-fill,.htfp-results{animation:none!important}}'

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

  /**
   * The trip's roster members, for the planner's own member controls.
   *
   * The mapping (which stores, who is excluded, how a pet differs from a person,
   * how the optional stature/life-stage fields ride along) lives in the
   * service's `readCrewMembers` — ONE owner, because the real-trip mapper now
   * resolves the same party the same way. This wrapper keeps only what is
   * genuinely THIS surface's: the plugin gate and the localized fallback name
   * for a member stored without one.
   */
  function _readCrewMembers() {
    if (!_pluginEnabled('adventureTeam')) return [];
    return readCrewMembers().map(function (member) {
      if (member.name) return member;
      var isPet = member.type === 'pet';
      return Object.assign({}, member, {
        name: _t('widget.hydration.' + (isPet ? 'trailPartner' : 'crewMember'), isPet ? 'Trail partner' : 'Crew member')
      });
    });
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
  // NO inline onclick — the badge carries role=button + tabindex and the
  // widget's delegated click/keydown handler opens the shared DemoDataDialog
  // explainer (confirm dialog) whose "Add API key" action deep-links to the
  // OpenWeather key config. Fallback: straight to the API-key config.
  function _demoBadgeHtml() {
    if (!_isDemoMode()) return '';
    return '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"' +
      ' aria-label="' + _esc(_t('widget.forecastFull.demoAria', 'Demo data — add API key')) + '"' +
      ' title="' + _esc(_t('widget.forecastFull.demoTitle', 'Weather API key required for live data — showing demo data. Click to manage API keys')) + '">' +
      '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> ' + _esc(_t('widget.forecast.demo.badge', 'Demo data')) + '</span>';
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
  function _writePackMode(mode) { _writeHydrationPackMode(mode); }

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

  // Override the scenario result's consumable amounts with the user's MANUAL
  // stepper adjustments (null / undefined = follow the plan).
  function _packEffectiveResult(result, adjust) {
    if (!adjust || (!adjust.water && !adjust.food && !adjust.tabs)) return result;
    var eff = {};
    for (var k in result) {
      if (Object.prototype.hasOwnProperty.call(result, k)) eff[k] = result[k];
    }
    var base = splitConsumables(result);
    // The steppers adjust the HUMAN rows, because those are the ones the user
    // chooses: the animals' water and food are computed from their weight and
    // the trip, so a human hand-adjusting their own carry must not silently
    // rescale what the dog drinks. The aggregate moves with the human row and
    // the pet row keeps its own share.
    if (adjust.water != null) {
      eff.humanWater = adjust.water;
      eff.totalWater = Math.round((adjust.water + base.petWaterL) * 10) / 10;
    }
    if (adjust.food != null) {
      eff.humanFoodKg = adjust.food;
      eff.foodKg = Math.round((adjust.food + base.petFoodKg) * 100) / 100;
    }
    if (adjust.tabs != null) eff.electrolytes = adjust.tabs;
    return eff;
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

  function _packStatusHtml(result, adjust) {
    if (!_pluginEnabled('gearManager')) return '';
    var eff = _packEffectiveResult(result, adjust);
    var names = _recommendedHydrationNames(eff);
    if (!names.length) return '';
    // The verdict (mode + presence + packed) is owned by GearPackCore — the
    // same call the compact Active Trip card makes, so the planner's bar and
    // that card can never state different things about one checklist.
    var sync = gearPackPlanSyncState(names.map(function (n) { return { name: n }; }));
    var mode = sync.mode;
    var packed = sync.packed;
    var added = sync.added;
    // Single CTA. User requests: no separate status line (the CTA label
    // already carries the packed count) and no compact popover — the CTA
    // opens the Gear Pack FULL surface directly.
    var actionHtml;
    if (!added && mode === 'MANUAL') {
      actionHtml = '<button type="button" class="htfp-pack-action" data-htfp-pack-add aria-label="' + _esc(_t('widget.hydration.packAddCta', 'Add to gear checklist')) + '">➕ ' + _esc(_t('widget.hydration.packAddCta', 'Add to gear checklist')) + '</button>';
    } else {
      var listLabel = _t('widget.hydration.packAddedCta', 'Already added · {packed} of {total} packed')
        .replace('{packed}', packed).replace('{total}', names.length);
      actionHtml = '<button type="button" class="htfp-pack-action" data-htfp-open-gear aria-label="' + _esc(_t('widget.hydration.packOpenPackAria', 'Open the Gear Pack')) + '" title="' + _esc(_t('widget.hydration.packOpenPackAria', 'Open the Gear Pack')) + '">🎒 ' + _esc(listLabel) + '</button>';
    }
    var chipCls = mode === 'MANUAL' ? ' manual' : ' ok';
    var chipTxt = mode === 'MANUAL' ? 'MANUAL' : 'AUTO';
    var chipAria = _t('widget.hydration.packModeAria', 'Hydration pack sync mode — click to switch between AUTO and MANUAL');
    // AUTO that cannot fully reconcile, stated where the user is looking. The
    // chip still reads AUTO — that is what the user chose and what is stored —
    // and the exception is one click from being resolved.
    var conflicts = (mode === 'AUTO') ? _packedDerivedConflicts(names) : [];
    var conflictHtml = '';
    if (conflicts.length) {
      // The label is BUILT first and escaped once: a text attribute is text
      // (AGENTS.md §3.6), and the plan's row name is a checklist key, so it can
      // carry anything the user's gear names carry.
      var adoptLabel = _t('widget.hydration.packAutoAdopt', 'Use the plan · unpacks 1 row')
        + ' (' + conflicts[0].plan + ')';
      conflictHtml = '<div class="htfp-pack-conflict"><span aria-hidden="true">⚠️</span> '
        + '<span>' + _esc(_t('widget.hydration.packAutoConflict', 'AUTO left your packed row alone — the plan now says {new}', {
            new: conflicts[0].plan
          })) + ' '
        + '<button type="button" class="htfp-pack-adopt" data-htfp-pack-adopt="' + _esc(conflicts[0].packed) + '"'
        + ' aria-label="' + _esc(adoptLabel) + '">'
        + _esc(_t('widget.hydration.packAutoAdopt', 'Use the plan · unpacks 1 row')) + '</button></span></div>';
    }
    return '<div class="htfp-pack-sync">'
      + '<div class="htfp-pack-ico" aria-hidden="true">🎒</div>'
      + '<div class="htfp-pack-main">'
      + '<div class="htfp-pack-title">' + _esc(_t('widget.hydration.packSyncTitle', 'Gear Pack sync')) + '</div>'
      + '<div class="htfp-pack-rows">' + _esc(names.join(' · ')) + '</div>'
      + conflictHtml
      + (mode === 'MANUAL'
        // MANUAL steppers: tune the amounts BEFORE they land in the checklist.
        ? '<div class="htfp-pack-adjust"><div class="htfp-pack-adjust-title">' + _esc(_t('widget.hydration.packAdjustTitle', 'Adjust before adding')) + '</div>'
          // The rows these steppers name are the HUMAN rows (the animals have
          // their own), so they read and write the human share.
          + _packAdjustStepper('water', '💧', _t('widget.gearPack.waterCarry', 'Water Carry'), splitConsumables(eff).humanWaterL, 0.25)
          + _packAdjustStepper('food', '🍎', _t('widget.gearPack.foodRations', 'Food Rations'), splitConsumables(eff).humanFoodKg, 0.1)
          + _packAdjustStepper('tabs', '🧂', _t('widget.gearPack.electrolyteTabs', 'Electrolyte Tabs'), eff.electrolytes, 1)
        + '</div>'
        : '')
      + actionHtml
      + '</div>'
      + '<button type="button" class="htfp-pack-chip' + chipCls + '" data-htfp-pack-mode aria-pressed="' + (mode === 'AUTO' ? 'true' : 'false') + '" title="' + _esc(chipAria) + '" aria-label="' + _esc(chipAria) + '">' + chipTxt + '</button>'
      + '</div>';
  }

  function _fmtAdjustValue(key, value) {
    if (key === 'water') return Number(value).toFixed(1) + ' L';
    if (key === 'food') return Number(value).toFixed(2) + ' kg';
    return Math.round(value) + ' tabs';
  }

  function _packAdjustStepper(key, icon, label, value, step) {
    var fmt = _fmtAdjustValue(key, value);
    var minus = _t('widget.hydration.packDecreaseAria', 'Decrease {item}').replace('{item}', label);
    var plus = _t('widget.hydration.packIncreaseAria', 'Increase {item}').replace('{item}', label);
    return '<div class="htfp-pack-adj-row" data-htfp-adj="' + key + '">'
      + '<span class="htfp-pack-adj-ico" aria-hidden="true">' + icon + '</span>'
      + '<span class="htfp-pack-adj-label">' + _esc(label) + '</span>'
      + '<span class="htfp-pack-adj-val" data-htfp-adj-val="' + key + '">' + fmt + '</span>'
      + '<span class="htfp-pack-adj-btns">'
      + '<button type="button" class="htfp-pack-adj-btn" data-htfp-adj-dir="-1" aria-label="' + _esc(minus) + '">−</button>'
      + '<button type="button" class="htfp-pack-adj-btn" data-htfp-adj-dir="1" aria-label="' + _esc(plus) + '">+</button>'
      + '</span>'
    + '</div>';
  }

  function _resultsHtml(result, adjust, animFirst) {
    var activityLabel = _t('widget.hydration.activity.' + result.scenario.activity, result.activity.label);
    var intensityLabel = _t('widget.hydration.intensity.' + result.scenario.intensity, result.intensity.label);
    var temperatureLabel = _t('widget.hydration.temperature.' + result.scenario.temperature, result.temperature.label);
    var waterPct = clamp(Math.round((result.waterRate / 1) * 100), 20, 100);
    var fuelPct = clamp(Math.round((result.totalCalories / (result.scenario.duration * 700)) * 100), 20, 100);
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
    var ctxPills = [
      result.activity.icon + ' ' + activityLabel,
      intensityLabel,
      lengthPill,
      temperatureLabel,
      groupLabel
    ].map(function (p) {
      return '<span class="htfp-ctx-pill">' + _esc(p) + '</span>';
    }).join('');
    // This body only renders in a trip now; the dashboard states the meal plan
    // instead, so the kicker has one value (no mode ternary).
    var kicker = _t('widget.hydration.tripEstimate', 'Trip estimate');
    // animFirst (first mount only): the meter/fuel bars play their fill
    // animation exactly once. Later updates (scenario picks, steppers) swap
    // values with NO animation — user request (no blink / pulse resize).
    return '<div class="htfp-results' + (animFirst ? ' htfp-fill-init' : '') + '" style="--htfp-water-pct:' + waterPct + '%;--htfp-fuel-pct:' + fuelPct + '%" data-results="true">' +
      '<div class="htfp-result-head"><div><div class="htfp-result-kicker">' + _esc(kicker) + '</div><div class="htfp-result-context">' + ctxPills + '</div></div><div class="htfp-total"><div class="htfp-total-value">' + result.totalWater.toFixed(1) + 'L</div><div class="htfp-total-unit">' + _esc(_t('widget.hydration.totalFluids', 'Total fluids')) + '</div></div></div>' +
      '<div class="htfp-meter" role="progressbar" aria-valuenow="' + waterPct + '" aria-valuemin="0" aria-valuemax="100" aria-label="' + _esc(_t('widget.hydration.estimatedDemand', 'Estimated fluid demand {litres} litres').replace('{litres}', result.totalWater.toFixed(1))) + '"><div class="htfp-meter-fill"></div></div>' +
      '<div class="htfp-stat-grid">' +
        '<div class="htfp-stat htfp-stat--blue"><div class="htfp-stat-value">' + result.perPersonWaterRate.toFixed(2) + ' L/h</div><div class="htfp-stat-label">' + _esc(_t('widget.hydration.perPersonPace', 'Per-person pace')) + '</div></div>' +
        '<div class="htfp-stat htfp-stat--green"><div class="htfp-stat-value">' + result.totalCalories.toLocaleString() + '</div><div class="htfp-stat-label">' + _esc(_t('widget.hydration.totalKcal', 'Total kcal')) + '</div></div>' +
        '<div class="htfp-stat htfp-stat--orange"><div class="htfp-stat-value">' + result.electrolytes + '</div><div class="htfp-stat-label">' + _esc(_t('widget.hydration.electrolyteTabs', 'Electrolyte tabs')) + '</div></div>' +
        '<div class="htfp-stat"><div class="htfp-stat-value">' + result.foodKg.toFixed(2) + ' kg</div><div class="htfp-stat-label">' + _esc(_t('widget.hydration.foodToPack', 'Food to pack')) + '</div></div>' +
      '</div>' +
      '<div class="htfp-fuel"><div class="htfp-fuel-icon" aria-hidden="true">🍎</div><div><div class="htfp-fuel-label">' + _esc(_t('widget.hydration.nutritionLoad', 'Nutrition load')) + ' · ' + result.protein + _esc(_t('widget.hydration.proteinPeople', 'g protein for people')) + '</div><div class="htfp-fuel-bar" role="progressbar" aria-valuenow="' + fuelPct + '" aria-valuemin="0" aria-valuemax="100" aria-label="' + _esc(_t('widget.hydration.estimatedNutrition', 'Estimated nutrition load')) + '"><div class="htfp-fuel-fill"></div></div></div><div class="htfp-fuel-value">' + result.totalCalories.toLocaleString() + '</div></div>' +
      _memberBreakdownHtml(result) +
      '<div class="htfp-warning"' + (result.warning ? '' : ' hidden') + '>⚠️ <span>' + _esc(result.warning ? _t('widget.hydration.demandWarning', result.warning) : '') + '</span></div>' +
      _resupplyHtml(result) +
      _mealsCtaHtml(result) +
      _packingMathHtml(result) +
      _packStatusHtml(result, adjust) +
      '<div class="htfp-footnote">' + _esc(_t('widget.hydration.estimateNote', 'Estimate for planning, not a medical prescription. Drink to thirst, adjust for conditions, and carry an emergency reserve. Pet needs vary by species, health, and heat.')) + '</div>' +
    '</div>';

  /**
   * "Per person" — what each person and each animal on the trip needs.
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
    if (people.length + pets.length < 2) return '';
    var rows = [];
    people.concat(pets).forEach(function (m) {
      if (!m || typeof m.waterL !== 'number') return;
      rows.push('<div class="htfp-pmbr-row">'
        + '<span class="htfp-pmbr-name">' + _esc((m.icon ? m.icon + ' ' : '') + m.name) + '</span>'
        + '<span class="htfp-pmbr-val">' + m.waterL.toFixed(1) + ' L · ' + Math.round(m.calories || 0).toLocaleString() + ' kcal</span>'
        + '</div>');
    });
    if (!rows.length) return '';
    return '<div class="htfp-breakdown">'
      + '<div class="htfp-section-label"><span>\u{1F465} ' + _esc(_t('widget.hydration.perPerson', 'Per person')) + '</span>'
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

    return '<div class="htfp-packmath" role="region" aria-label="' + _esc(_t('widget.hydration.packMathAria', 'Packing math')) + '">'
      + '<div class="htfp-section-label"><span>\u{1F9FA} ' + _esc(_t('widget.hydration.packMath', 'Packing math')) + '</span>'
      + '<strong>' + _esc(_t('widget.hydration.packEstimate', 'estimates')) + '</strong></div>'
      + '<div class="htfp-packmath-rows">' + cells.join('') + '</div>'
      + '<div class="htfp-packmath-note">' + _esc(note) + '</div>'
      + '</div>';
  }

  function _resupplyHtml(result) {
    if (!result || !result.resupply || result.resupply.totalResupplyPoints === 0) return '';
    var rs = result.resupply;
    var waterShort = 0, foodShort = 0;
    for (var i = 0; i < rs.legsNeedingResupply.length; i++) {
      waterShort += rs.legsNeedingResupply[i].waterShortfallL || 0;
      foodShort += rs.legsNeedingResupply[i].foodShortfallKg || 0;
    }
    // Nothing to gather is still "no block": the section exists to state a
    // shortfall, and the cap alone is already on the sliders that own it.
    if (waterShort <= 0 && foodShort <= 0) return '';
    // The LIMIT first (user request): a plan that says "gather 2 L" while
    // silently shrinking the load is only honest if it states the cap the leg
    // exceeded — the sliders in this card own that number, so the block reports
    // what they are set to rather than describing a limit of its own.
    var lines = [_t('widget.hydration.resupplyLimit', 'carry limit {water}L \u00b7 {food}kg')
      .replace('{water}', String(rs.waterCarryCapacityL))
      .replace('{food}', String(rs.foodCarryCapacityKg))];
    if (waterShort > 0) lines.push(_t('widget.hydration.resupplyWaterPlan', 'You\u2019ll need to gather {n} L of water between resupply stops').replace('{n}', waterShort.toFixed(1)));
    if (foodShort > 0) lines.push(_t('widget.hydration.resupplyFoodPlan', 'You\u2019ll need to gather {n} kg of food between resupply stops').replace('{n}', foodShort.toFixed(2)));
    // WHERE, leg by leg (user request: "maybe some integration with the trip
    // dialer or waypoint widget so the user knows that needs to get more
    // water"): a leg that ends at a TAGGED stop names it, so the shortfall has
    // an address. Legs running to the trip's own end have no stop to name and
    // add nothing here — the totals above already state them.
    for (var li = 0; li < rs.legsNeedingResupply.length; li++) {
      var leg = rs.legsNeedingResupply[li];
      if (!leg || !leg.nextStopLabel) continue;
      var items = [];
      if (leg.waterShortfallL > 0) items.push(_t('widget.hydration.resupplyLegWater', '{n}L water').replace('{n}', leg.waterShortfallL.toFixed(1)));
      if (leg.foodShortfallKg > 0) items.push(_t('widget.hydration.resupplyLegFood', '{n}kg food').replace('{n}', leg.foodShortfallKg.toFixed(2)));
      if (!items.length) continue;
      lines.push(_t('widget.hydration.resupplyLegLine', 'Leg {n} ({days}d) \u2014 gather {items} before {stop}')
        .replace('{n}', String(leg.leg))
        .replace('{days}', String(leg.days))
        .replace('{items}', items.join(' \u00b7 '))
        .replace('{stop}', leg.nextStopLabel));
    }
    // Which plan is on screen, by name when the user's own stops made it: their
    // plan is not a request for tags they already saved.
    var stopNames = [];
    for (var si = 0; si < (rs.stops || []).length; si++) {
      if (rs.stops[si] && rs.stops[si].label) stopNames.push(rs.stops[si].label);
    }
    var note = stopNames.length
      ? _t('widget.hydration.resupplyStopsNamed', 'restock at {stops}').replace('{stops}', stopNames.join(' \u00b7 '))
      : _t('widget.hydration.resupplyNote', 'Tag your resupply stops on the trip route card \u2014 each tagged stop ends a leg, and the plan above then keys off it.');
    return '<div class="htfp-resupply" role="region" aria-label="' + _esc(_t('widget.hydration.resupplyAria', 'Resupply plan')) + '">' +
      '<div class="htfp-section-label"><span>&#9888;&#65039; ' + _esc(_t('widget.hydration.resupplyTitle', 'Resupply plan')) + '</span></div>' +
      '<div class="htfp-resupply-lines">' + lines.map(function (l) { return '<div class="htfp-resupply-line">' + _esc(l) + '</div>'; }).join('') + '</div>' +
      '<div class="htfp-resupply-note">' + _esc(note) + '</div>' +
    '</div>';
  }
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
    try { scen = calculateScenario(dashboardScenario(draft)); } catch (_) { scen = null; }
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

  /** A `<details>` section with its count in the summary (native, keyboard-operable). */
  function _dashSection(id, title, count, open, bodyHtml) {
    return '<details class="htfp-dash-sec" data-htfp-dash-sec="' + id + '"' + (open ? ' open' : '') + '>'
      + '<summary><span class="htfp-dash-sec-title">' + _esc(title) + '</span>'
      + '<span class="htfp-dash-sec-count">' + _esc(String(count)) + '</span></summary>'
      + '<div class="htfp-dash-sec-body">' + bodyHtml + '</div>'
      + '</details>';
  }

  function _dashboardHtml(meals) {
    var summary = mealPlanSummaryText(meals.brief, _t) || _t('widget.hydration.mealsNone', 'No meals picked yet');
    // ── This trip's picks ───────────────────────────────────────────────
    var picksBody = meals.picks.length
      ? meals.picks.map(function (row) {
        var meta = _t('widget.hydration.dashServings', '{n} servings').replace('{n}', String(row.servings))
          + ' · ' + _t('widget.hydration.dashKcalPer', '{n} kcal per serving').replace('{n}', String(row.kcal));
        return _dashRow(row.icon, row.name, meta);
      }).join('')
      : '<div class="htfp-dash-empty">' + _esc(_t('widget.hydration.dashPicksEmpty', 'No meals picked yet.')) + '</div>';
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
      var rows = meals.items.slice(0, 8).map(function (it) { return _dashRow('🧾', it.label, it.meal || ''); });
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
      + '<div class="htfp-dash-stat"><span class="v">' + _esc(String(meals.mine.length)) + '</span><span class="k">' + _esc(_t('widget.hydration.dashMyMeals', 'My meals')) + '</span></div>'
      + '<div class="htfp-dash-stat"><span class="v">' + _esc(String(meals.favCount)) + '</span><span class="k">' + _esc(_t('widget.hydration.dashFavourites', 'Favourites')) + '</span></div>'
      + '<div class="htfp-dash-stat"><span class="v">' + _esc(String(meals.counts.toBuy)) + '</span><span class="k">' + _esc(_t('widget.hydration.dashToBuy', 'To buy')) + '</span></div>'
      + '</div>'
      + _dashSection('picks', _t('widget.hydration.dashTripPicks', 'Meals for this trip'), meals.picks.length, true, picksBody)
      + _dashSection('mine', _t('widget.hydration.dashMyMealsSection', 'My meals'), meals.mine.length, false, mineBody)
      + _dashSection('shop', _t('widget.hydration.dashShopping', 'Shopping list'), meals.counts.toBuy, meals.counts.toBuy > 0, shopBody)
      + '<button type="button" class="htfp-dash-cta" data-htfp-meals-panel="1"'
      + ' aria-label="' + _esc(_t('widget.hydration.dashOpenAria', 'Open the meal planner — meals, picks and shopping list')) + '">'
      + '<span aria-hidden="true">🍱</span> ' + _esc(_t('widget.hydration.dashOpen', 'Open the meal planner')) + '</button>'
      + '</div>';
  }

  /**
   * The dashboard body. It paints, wires its ONE door, and repaints when the
   * store changes (`td:meals-changed`) or the shared scenario does — the two
   * things every figure here reads.
   */
  function _mountDashboardBody(slotEl, props) {
    props = props || {};
    var paint = function () {
      var meals = _dashboardMeals(_mealDraft());
      slotEl.innerHTML = '<style>' + CSS + '</style>' + _dashboardHtml(meals);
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
    var repaint = function () { paint(); };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('td:meals-changed', repaint);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('td:hydration-changed', repaint);
    }
    slotEl.__htfpCleanup = function () {
      slotEl.removeEventListener('click', onClick);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('td:meals-changed', repaint);
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('td:hydration-changed', repaint);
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
    return _inActiveTrip() ? _mountTripBody(slotEl, props) : _mountDashboardBody(slotEl, props);
  }


  /**
   * The Active Trip's body — UNCHANGED (E-4): the trip's own estimate, the
   * resupply plan, the packing math and the Gear Pack sync strip. It reads the
   * trip draft, writes nothing, and carries no simulator.
   */
  function _mountTripBody(slotEl, props) {
    // In the Active Trip the planner shows REAL trip data (durationDays,
    // designed intensity, live weather temp, profile weight): the trip is the
    // authority here, and this body writes nothing.
    var scenario = tripDraftScenario(_getDraft(props), { weatherPrimary: true });
    var result = calculateScenario(scenario);
    // Single source of truth bridge: announce the computed scenario so the
    // Gear Pack checklist can sync its derived Water/Food/Electrolytes rows.
    _dispatchHydrationChanged(result);
    // MANUAL stepper adjustments (module-scoped per mount so the strip can
    // represent them; null = follow the plan).
    var packAdjust = { water: null, food: null, tabs: null };
    // AUTO mode keeps the derived rows in the LIVE checklist automatically
    // (unpacked); the strip below then reads it back. MANUAL never writes by
    // itself — the user taps "Add to gear checklist" instead. Ownership:
    // if the user already packed a derived row, AUTO hands over to MANUAL
    // (one-way) so the planner never prunes/overwrites their pack.
    _autoManageChecklist(result);
    slotEl.innerHTML = '<style>' + CSS + '</style><div class="htfp" id="htfp-root" role="region" aria-labelledby="htfp-title">' +
      '<div class="htfp-head"><div class="htfp-head-icon" aria-hidden="true">💧</div><div class="htfp-head-copy"><div class="htfp-title" id="htfp-title">' + _esc(_t('widget.hydration.plannerTitle', 'Hydration & Nutrition Planner')) + '</div><div class="htfp-subtitle">' + _esc(_t('widget.hydration.plannerSubtitle', 'Build a realistic outing plan and see how each choice changes your load.')) + '</div>' + _demoBadgeHtml() + '</div></div>' +
      // Results first (user request): the estimate answers the question
      // before the simulator controls, so the numbers sit above the
      // scenario card instead of buried under it.
      // ONLY the results: the estimate reflects the trip plan as-is. The
      // scenario card, its pickers and the Adventure Crew editor are the
      // PANEL's now (the dashboard body does not render a scenario at all).
      _resultsHtml(result, packAdjust, true) +
      '</div>';

    function update() {
      var next = normalizeScenario(scenario);
      // ONE-WAY ownership first (user request: "if the user changes the auto
      // recommendation, the auto becomes MANUAL"): a user-packed derived row
      // flips AUTO → MANUAL BEFORE the strip renders, so the UI shows the
      // handed-over MANUAL state immediately. The pack hears the plan via
      // td:hydration-changed below (idempotent).
      var nextResult = calculateScenario(next);
      _autoManageChecklist(nextResult);
      var resultEl = slotEl.querySelector('[data-results="true"]');
      if (resultEl) {
        var replacement = document.createElement('div');
        replacement.innerHTML = _resultsHtml(nextResult, packAdjust);
        var nextEl = replacement.firstChild;
        if (nextEl) {
          resultEl.parentNode.replaceChild(nextEl, resultEl);
        }
      }
      // Announce the recomputed scenario to the Gear Pack checklist. The trip
      // estimate is the thing being announced here; the DASHBOARD scenario is
      // announced by the service itself (`writeDashboardScenario`), so this
      // body never speaks for a scenario it does not own.
      _dispatchHydrationChanged(nextResult);
    }

    // MANUAL steppers: IN-PLACE refresh so a +/− click never re-renders the
    // whole results card (user request — the old update() rebuild triggered
    // the htfp-pulse resize + the meter/fuel bar re-fill on every tap). Only
    // the touched amount label and the derived-rows names line can change:
    // amounts tune what gets ADDED to the checklist, not the metabolic
    // estimate above, so there is nothing else to refresh — no pulse, no bar
    // re-animation, no focus loss, no scenario write/dispatch spam.
    function _refreshAdjustView() {
      if (!slotEl || !slotEl.querySelector) return;
      var eff = _packEffectiveResult(calculateScenario(normalizeScenario(scenario)), packAdjust);
      var names = _recommendedHydrationNames(eff);
      if (names.length) {
        var rowsEl = slotEl.querySelector('.htfp-pack-rows');
        if (rowsEl) rowsEl.textContent = names.join(' · ');
      }
      ['water', 'food', 'tabs'].forEach(function (key) {
        if (packAdjust[key] == null) return;
        var valEl = slotEl.querySelector('[data-htfp-adj-val="' + key + '"]');
        if (valEl) valEl.textContent = _fmtAdjustValue(key, packAdjust[key]);
      });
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
        if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function' &&
            typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
          document.dispatchEvent(new window.CustomEvent('td:hydration-changed', { detail: { result: result } }));
        }
      } catch (_) { /* best-effort */ }
    }
    var onClick = function (event) {
      // Canonical demo badge → shared demo-data dialog (confirm + API-key
      // deep link), never the card's other actions.
      var demoBadge = event.target.closest ? event.target.closest('[data-gp-action="demo-api-keys"]') : null;
      if (demoBadge) {
        if (event.stopPropagation) event.stopPropagation();
        if (event.preventDefault) event.preventDefault();
        _openDemoDialog();
        return;
      }
      // Gear Pack sync — mode chip (AUTO ⇄ MANUAL). The choice is PERSISTED
      // through the owning seam and is never rewritten behind the user's back:
      // this handler used to force MANUAL again whenever a derived row was
      // packed, so tapping the chip to AUTO read as a dead control and the
      // stored mode ended up disagreeing with the choice just made (user
      // report: the switch does not persist, "especially switching to auto").
      // AUTO now keeps the choice and reports what it could not reconcile —
      // a packed row the plan no longer names — next to a button that
      // resolves it. `htfp_pack_mode` is GearPackCore's key (storage-ownership
      // gate); this file only asks the owner to read and write it.
      var modeBtn = event.target.closest ? event.target.closest('[data-htfp-pack-mode]') : null;
      if (modeBtn) {
        var nextMode = _readPackMode() === 'MANUAL' ? 'AUTO' : 'MANUAL';
        _writePackMode(nextMode);
        if (nextMode === 'AUTO') {
          // Resync what the plan states right now, so switching to AUTO has a
          // visible effect immediately rather than at the next plan change.
          _autoManageChecklist(calculateScenario(normalizeScenario(scenario)));
        }
        update();
        return;
      }
      // AUTO's exception: replace the packed row the plan no longer names with the
      // plan's row. It un-packs ONE checklist row — a local, reversible change
      // (the user can tick it again in the pack) — so the button names that
      // consequence in its own label rather than hiding it behind a dialog, and
      // the write goes through the canonical checklist writer so every gear
      // surface re-reads the pack.
      var adoptBtn = event.target.closest ? event.target.closest('[data-htfp-pack-adopt]') : null;
      if (adoptBtn) {
        var staleName = adoptBtn.getAttribute('data-htfp-pack-adopt');
        try {
          var map = _readGearChecklist();
          if (Object.prototype.hasOwnProperty.call(map, staleName)) {
            delete map[staleName];
            _writeGearChecklist(map);
          }
          var effNames = _recommendedHydrationNames(_packEffectiveResult(calculateScenario(normalizeScenario(scenario)), packAdjust));
          _syncDerivedRowsToChecklist(effNames);
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('✓ ' + _t('widget.hydration.packAddToast', 'Added to your gear checklist'), 'success');
          }
        } catch (_) { /* never break the strip */ }
        update();
        return;
      }
      // Gear Pack sync — MANUAL "Add" CTA: writes the (possibly adjusted)
      // derived rows into the live checklist as UNPACKED entries. The pack
      // hears the plan through td:hydration-changed (update()); the checklist
      // write itself announces td:gear-closet-changed so every gear surface
      // re-reads it.
      var addBtn = event.target.closest ? event.target.closest('[data-htfp-pack-add]') : null;
      if (addBtn) {
        var addEff = _packEffectiveResult(calculateScenario(normalizeScenario(scenario)), packAdjust);
        _syncDerivedRowsToChecklist(_recommendedHydrationNames(addEff));
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('✓ ' + _t('widget.hydration.packAddToast', 'Added to your gear checklist'), 'success');
        }
        update();
        return;
      }
      // Gear Pack sync — the already-added CTA opens the SAME surface as
      // the Active Trip hero's Gear chip (sc-gear → gear-checklist tool):
      // globalShowPanel('gear-checklist', { tool: true }) routes to the
      // deployed AT gear-checklist panel. NOT the GearPackFull inspector
      // widget (user request: "same as when we click on the Gear chip"). The
      // CTA also stands in as the panel's opener for back-focus. Right-
      // inspector + deployed-tab fallbacks stay for non-AT mounts.
      // Meal planner doorway → the hydration-and-nutrition inspector panel.
      var mealsBtn = event.target.closest ? event.target.closest('[data-htfp-meals-open]') : null;
      if (mealsBtn) {
        openMealsPanel();
        return;
      }
      var openGearBtn = event.target.closest ? event.target.closest('[data-htfp-open-gear]') : null;
      if (openGearBtn) {
        if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          try {
            window.__atHeroToolOpener = openGearBtn;
            window.globalShowPanel('gear-checklist', { tool: true, opener: openGearBtn });
            return;
          } catch (_) {}
        }
        if (typeof window !== 'undefined' && window.globalRightInspector &&
            typeof window.globalRightInspector.mountPanel === 'function') {
          try { window.globalRightInspector.mountPanel('gear-checklist'); return; } catch (_) {}
        }
        if (typeof window.globalShowPanel === 'function') {
          try { window.globalShowPanel('gear'); return; } catch (_) {}
        }
        return;
      }
      // Gear Pack sync — MANUAL steppers adjust the amount BEFORE it lands in
      // the checklist. Steppers refresh IN PLACE (_refreshAdjustView) — the
      // plan result is unchanged, so the numbers above stay put and nothing
      // re-animates (user request).
      var adjBtn = event.target.closest ? event.target.closest('[data-htfp-adj-dir]') : null;
      if (adjBtn && adjBtn.parentNode) {
        var row = adjBtn.parentNode.parentNode || null;
        var key = row && row.getAttribute ? row.getAttribute('data-htfp-adj') : null;
        if (key && packAdjust) {
          var dir = Number(adjBtn.getAttribute('data-htfp-adj-dir')) || 0;
          var step = key === 'water' ? 0.25 : (key === 'food' ? 0.1 : 1);
          var cur = packAdjust[key];
          var base = calculateScenario(normalizeScenario(scenario));
          // The water/food steppers adjust the HUMAN rows (see
          // _packEffectiveResult), so they start from that share.
          var splitBase = splitConsumables(base);

          var start = cur != null ? cur : (key === 'water' ? splitBase.humanWaterL : (key === 'food' ? splitBase.humanFoodKg : base.electrolytes));
          var next = Math.round((start + dir * step) * 100) / 100;
          packAdjust[key] = Math.max(key === 'tabs' ? 0 : 0.1, next);
          _refreshAdjustView();
        }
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
    slotEl.__htfpCleanup = function () {
      slotEl.removeEventListener('click', onClick);
      slotEl.removeEventListener('keydown', onKeyDown);
      slotEl.__htfpCleanup = null;
    };
  }

  function unmountHydrationTrackerFull(slotEl) {
    if (!slotEl) return;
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
      subscribeDashboardScenario: subscribeDashboardScenario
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
