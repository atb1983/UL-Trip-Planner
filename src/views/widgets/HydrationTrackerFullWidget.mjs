/**
 * HydrationTrackerFullWidget.mjs — interactive hydration & nutrition planner.
 *
 * The compact widget is intentionally a glanceable summary. This full view is
 * the sandbox: users can try realistic outing scenarios (1–12 hours), compare
 * activity/intensity/temperature combinations, and include Adventure Crew
 * people or pets when that plugin is enabled.
 *
 * Mount: window.mountHydrationTrackerFull(slotEl, props)
 */

  'use strict';

  // Single source of truth for the scenario math (AGENTS.md §8 services):
  // the planner, the Gear Pack companion card and the pack's derived
  // Water/Food/Electrolytes rows all consume HydrationScenario.mjs.
  import { DEFAULTS, ACTIVITIES, INTENSITIES, TEMPERATURES, toNumber, clamp, normalizeScenario, calculateScenario, tripDraftScenario, readTripDraftScenario, readProfileBody, readCrewMembers, deriveHydrationRows, splitConsumables } from '/js/services/HydrationScenario.mjs';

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

  /**
   * The user's own stature from the Profile panel, shaped for the scenario.
   *
   * The sandbox's body WEIGHT stays the sandbox's own control (`_getDraft`),
   * which is why only these three are merged: there is no sandbox control for
   * height/age/sex, and a trip estimate for "You" has to use the same resting
   * rate in the sandbox as it does on the real trip.
   */
  function _profileStatureFields() {
    var body = readProfileBody();
    var out = {};
    if (body.height !== null) out.userHeight = body.height;
    if (body.age !== null) out.userAge = body.age;
    if (body.sex) out.userSex = body.sex;
    return out;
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

  // Persisted collapse state for the scenario controls on the dashboard.
  var SCENARIO_COLLAPSE_KEY = 'htfp_scenario_collapsed';
  function _readScenarioCollapse() {
    try { return window.localStorage && window.localStorage.getItem(SCENARIO_COLLAPSE_KEY) === '1'; } catch (_) { return false; }
  }
  function _writeScenarioCollapse(collapsed) {
    try { if (window.localStorage) window.localStorage.setItem(SCENARIO_COLLAPSE_KEY, collapsed ? '1' : '0'); } catch (_) {}
  }

  // Persisted dashboard scenario state (user request: the mock scenario's
  // settings survive remounts and the compact widget + mini show the SAME
  // scenario). Owned by this widget; flat JSON of the normalized scenario's
  // user-tweakable fields (participants stay live from the crew store). Only
  // written in dashboard (non-trip) mode — the Active Trip derives its
  // scenario from real trip data and must never be clobbered by a sandbox
  // setting left behind on the dashboard.
  var SCENARIO_STATE_KEY = 'htfp_scenario_state';
  function _readScenarioState() {
    try {
      if (!window.localStorage) return null;
      var raw = window.localStorage.getItem(SCENARIO_STATE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }
  function _writeScenarioState(scenario) {
    try {
      if (!window.localStorage || !scenario) return;
      window.localStorage.setItem(SCENARIO_STATE_KEY, JSON.stringify({
        duration: scenario.duration,
        activity: scenario.activity,
        intensity: scenario.intensity,
        temperature: scenario.temperature,
        userWeight: scenario.userWeight
      }));
    } catch (_) { /* storage full/blocked — scenario survives for this render only */ }
  }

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

  // Shared option label lookup for the pickers (also used when refreshing
  // a picker pill after a selection).
  function _pickerItemLabel(attr, key, fallback) {
    return _t('widget.hydration.' + attr + '.' + key, fallback);
  }

  function _scenarioControls(scenario) {
    function picker(attr, items, selected, wide) {
      var selectedItem = items[selected];
      var options = Object.keys(items).map(function (key) {
        var item = items[key];
        var on = key === selected;
        return '<button type="button" class="htfp-opt' + (on ? ' is-active' : '') + '" role="option" aria-selected="' + on + '" data-scenario-' + attr + '="' + key + '"><span aria-hidden="true" class="htfp-opt-ico">' + item.icon + '</span><span class="htfp-opt-label">' + _esc(_pickerItemLabel(attr, key, item.label)) + '</span></button>';
      }).join('');
      return '<div class="htfp-control' + (wide ? ' htfp-picker--wide' : '') + '">' +
        '<label class="htfp-control-label" id="htfp-label-' + attr + '">' + _esc(_t('widget.hydration.' + attr, attr)) + '</label>' +
        '<div class="htfp-picker">' +
          '<button type="button" class="htfp-picker-pill" data-htfp-picker="' + attr + '" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="htfp-label-' + attr + '">' +
            '<span class="htfp-picker-ico" aria-hidden="true">' + selectedItem.icon + '</span>' +
            '<span class="htfp-picker-val" data-bind="htfp-picker-' + attr + '">' + _esc(_pickerItemLabel(attr, selected, selectedItem.label)) + '</span>' +
            '<span class="htfp-picker-caret" aria-hidden="true">&#9662;</span>' +
          '</button>' +
          '<div class="htfp-picker-menu" role="listbox" aria-labelledby="htfp-label-' + attr + '" data-htfp-menu="' + attr + '" hidden>' + options + '</div>' +
        '</div>' +
      '</div>';
    }
    return '<div class="htfp-scenario" aria-labelledby="htfp-scenario-title">' +
      '<div class="htfp-section-label"><span id="htfp-scenario-title">' + _esc(_t('widget.hydration.tryScenario', '🎛️ Try a scenario')) + '</span>' +
        '<span class="htfp-label-right"><strong>' + _esc(_t('widget.hydration.updatesLive', 'Updates live')) + '</strong>' +
        '<button type="button" class="htfp-collapse-btn" data-htfp-scenario-toggle="1" aria-expanded="true" aria-controls="htfp-scenario-controls" aria-label="' + _esc(_t('widget.hydration.collapseScenario', 'Collapse scenario controls')) + '">&#9650;</button></span>' +
      '</div>' +
      '<div class="htfp-controls" id="htfp-scenario-controls">' +
        '<div class="htfp-pickers">' +
          picker('activity', ACTIVITIES, scenario.activity, false) +
          picker('intensity', INTENSITIES, scenario.intensity, false) +
          picker('temperature', TEMPERATURES, scenario.temperature, true) +
        '</div>' +
        '<div class="htfp-control"><label class="htfp-control-label" for="htfp-duration">' + _esc(_t('widget.hydration.duration', 'Outing duration')) + '</label><div class="htfp-duration"><input id="htfp-duration" type="range" min="1" max="12" step="1" value="' + scenario.duration + '"><output class="htfp-duration-value" data-bind="htfp-duration-value">' + scenario.duration + 'h</output></div></div>' +
        '<div class="htfp-control"><label class="htfp-control-label" for="htfp-user-weight">' + _esc(_t('widget.hydration.yourWeight', 'Your weight')) + '</label><div class="htfp-duration"><input id="htfp-user-weight" type="range" min="35" max="200" step="1" value="' + scenario.userWeight + '"><output class="htfp-duration-value" data-bind="htfp-user-weight-value">' + scenario.userWeight + ' kg</output></div></div>' +
      '</div>' +
    '</div>';
  }

  function _membersControls(scenario, members) {
    if (!_pluginEnabled('adventureTeam')) return '';
    if (!members.length) {
      return '<div class="htfp-scenario"><div class="htfp-section-label"><span>👥 ' + _esc(_t('widget.hydration.adventureCrew', 'Adventure Crew')) + '</span></div><div class="htfp-empty">' + _esc(_t('widget.hydration.noCrew', 'Adventure Crew is enabled, but no additional active people or pets are configured. Add them in the Crew panel to include their weights.')) + '</div></div>';
    }
    var selected = {};
    (scenario.participants || []).forEach(function (member) { if (member && member.selected) selected[member.id] = true; });
    return '<div class="htfp-scenario"><div class="htfp-section-label"><span>👥 ' + _esc(_t('widget.hydration.adventureCrew', 'Adventure Crew')) + '</span><strong>' + _esc(_t('widget.hydration.includeCrew', 'Include in estimate')) + '</strong></div><div class="htfp-members">' + members.map(function (member) {
      var on = selected[member.id];
      return '<label class="htfp-member' + (on ? '' : ' is-off') + '">' +
        '<input type="checkbox" data-crew-id="' + _esc(member.id) + '"' + (on ? ' checked' : '') + ' aria-label="' + _esc(_t('widget.hydration.includeMember', 'Include')) + ' ' + _esc(member.name) + '">' +
        '<span class="htfp-member-avatar" aria-hidden="true">' + _esc(member.icon) + '</span>' +
        '<span class="htfp-member-name">' + _esc(member.name) + '<span class="htfp-member-type">' + (member.type === 'pet' ? _t('widget.hydration.pet', 'Pet') : _t('widget.hydration.person', 'Person')) + '</span></span>' +
        '<input class="htfp-member-weight" type="number" min="1" max="300" step="0.5" value="' + member.weight + '" data-crew-weight="' + _esc(member.id) + '" aria-label="' + _esc(member.name) + ' ' + _esc(_t('widget.hydration.weightKg', 'weight in kilograms')) + '">' +
        '<span class="htfp-member-unit">kg</span>' +
      '</label>';
    }).join('') + '</div><div class="htfp-crew-note">💡 ' + _esc(_t('widget.hydration.crewNote', 'People use human rates; pets use a separate companion rate. The solo path stays unchanged.')) + '</div></div>';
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
  function _autoManageChecklist(result, inTrip) {
    if (!inTrip) return null;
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
    var kcal = result && typeof result.totalCalories === 'number' ? Math.round(result.totalCalories) : 0;
    var foodKg = result && typeof result.foodKg === 'number' ? Number(result.foodKg).toFixed(2) + ' kg' : '';
    // The card states the REQUIREMENT and the PROGRESS. It used to state only
    // the requirement ("3,240 kcal and 1.8 kg to cover") — which is the
    // planner's target, not the user's work — so a trip with every meal picked
    // and a finished shopping list looked identical to an empty one. The
    // numbers are `mealPlanBrief`'s, measured against THIS result's own scenario,
    // so they agree with the panel's coverage bar.
    var brief = null;
    try { brief = mealPlanBrief(_mealDraft(), result); } catch (_) { brief = null; }
    var picked = !!(brief && brief.hasPicks);
    var lead;
    if (picked && kcal > 0) {
      lead = _t('widget.hydration.mealsCtaPicked', '{kcal} kcal and {kg} of food to cover — {n} servings picked, {pct}% of the day.')
        .replace('{kcal}', kcal.toLocaleString()).replace('{kg}', foodKg)
        .replace('{n}', String(brief.servings)).replace('{pct}', String(brief.coveragePct));
    } else if (picked) {
      lead = _t('widget.hydration.mealsCtaPickedNoTrip', 'Plan the meals this trip needs — {n} servings picked, {pct}% of the day.')
        .replace('{n}', String(brief.servings)).replace('{pct}', String(brief.coveragePct));
    } else if (kcal > 0) {
      lead = _t('widget.hydration.mealsCtaBasis', '{kcal} kcal and {kg} of food to cover — plan the meals, shop for them, and tick them off.')
        .replace('{kcal}', kcal.toLocaleString()).replace('{kg}', foodKg);
    } else {
      lead = _t('widget.hydration.mealsCtaNoTrip', 'Plan the meals this trip needs, then shop for them and tick them off.');
    }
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

  function _packStatusHtml(result, inTrip, adjust) {
    if (!inTrip) return '';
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

  function _resultsHtml(result, inTrip, adjust, animFirst) {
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
    var kicker = inTrip
      ? _t('widget.hydration.tripEstimate', 'Trip estimate')
      : _t('widget.hydration.yourScenario', 'Your scenario');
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
      _packStatusHtml(result, inTrip, adjust) +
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

  /** Phase 3 (reactive badge system): re-render the Adventure Crew section
   *  + results when the Crew panel announces 'crew'. Preserves the user's
   *  per-member selections by id and drops members that no longer exist.
   *  The crew block is always the LAST .htfp-scenario (results render
   *  above the simulator; the scenario card comes before the crew block)
   *  when the adventureTeam plugin is enabled, so it is targeted by
   *  position rather than translated label text. */
  function _refreshCrewSection(slotEl, scenario) {
    if (!slotEl || typeof document === 'undefined' || !document.createElement) return;
    var inTrip = _inActiveTrip();
    var members = _readCrewMembers();
    var selected = {};
    (scenario.participants || []).forEach(function (member) {
      if (member && member.selected) selected[member.id] = true;
    });
    scenario.participants = members.map(function (member) {
      return Object.assign({}, member, { selected: !!selected[member.id] });
    });
    var blocks = slotEl.querySelectorAll ? slotEl.querySelectorAll('.htfp-scenario') : null;
    if (blocks && blocks.length > 1) {
      var crewBlock = blocks[blocks.length - 1];
      var holder = document.createElement('div');
      holder.innerHTML = _membersControls(scenario, members);
      var next = holder.firstChild;
      if (next) crewBlock.parentNode.replaceChild(next, crewBlock);
    }
    var resultEl = slotEl.querySelector('[data-results="true"]');
    if (resultEl) {
      var holder2 = document.createElement('div');
      holder2.innerHTML = _resultsHtml(calculateScenario(scenario), inTrip);
      var nextResult = holder2.firstChild;
      if (nextResult) resultEl.parentNode.replaceChild(nextResult, resultEl);
    }
  }

  function mountHydrationTrackerFull(slotEl, props) {
    if (!slotEl) return;
    if (typeof slotEl.__htfpCleanup === 'function') slotEl.__htfpCleanup();
    props = props || {};
    var inTrip = _inActiveTrip();
    // In the Active Trip the planner shows REAL trip data (durationDays,
    // designed intensity, live weather temp, profile weight) instead of the
    // interactive sandbox defaults — user request. Outside the trip the
    // draft may already be scenario-shaped, so normalize directly; a
    // PERSISTED dashboard scenario (user request: the mock scenario's
    // settings survive remounts) then overlays the draft so the planner
    // reopens at the user's last picks. The saved state only carries the
    // user-tweakable fields, so draft defaults still fill the rest.
    var scenario = inTrip
      ? tripDraftScenario(_getDraft(props), { weatherPrimary: true })
      : normalizeScenario(Object.assign({}, _getDraft(props), _profileStatureFields(), _readScenarioState() || {}));
    var members = _readCrewMembers();
    if (!scenario.participants.length) {
      scenario.participants = members.map(function (member) { return Object.assign({}, member, { selected: false }); });
    }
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
    _autoManageChecklist(result, inTrip);
    slotEl.innerHTML = '<style>' + CSS + '</style><div class="htfp" id="htfp-root" role="region" aria-labelledby="htfp-title">' +
      '<div class="htfp-head"><div class="htfp-head-icon" aria-hidden="true">💧</div><div class="htfp-head-copy"><div class="htfp-title" id="htfp-title">' + _esc(_t('widget.hydration.plannerTitle', 'Hydration & Nutrition Planner')) + '</div><div class="htfp-subtitle">' + _esc(_t('widget.hydration.plannerSubtitle', 'Build a realistic outing plan and see how each choice changes your load.')) + '</div>' + _demoBadgeHtml() + '</div></div>' +
      // Results first (user request): the estimate answers the question
      // before the simulator controls, so the numbers sit above the
      // scenario card instead of buried under it.
      _resultsHtml(result, inTrip, packAdjust, true) +
      // In the Active Trip the .htfp-scenario simulators ("Try a scenario"
      // + Adventure Crew) are NOT rendered (user request) — the estimate
      // reflects the trip plan as-is; only the results stay.
      (inTrip ? '' : _scenarioControls(scenario) + _membersControls(scenario, members)) +
      '</div>';

    // Persist collapse state (dashboard): restore the user's last collapse
    // preference for the scenario controls so it survives remounts.
    if (!inTrip) {
      var persistedCollapsed = _readScenarioCollapse();
      if (persistedCollapsed) {
        var scenBlock = slotEl.querySelector('.htfp-scenario');
        var scenBtn = scenBlock && scenBlock.querySelector('[data-htfp-scenario-toggle]');
        if (scenBlock) {
          scenBlock.classList.add('collapsed');
          if (scenBtn) {
            scenBtn.setAttribute('aria-expanded', 'false');
            scenBtn.setAttribute('aria-label', _t('widget.hydration.expandScenario', 'Expand scenario controls'));
          }
        }
      }
    }

    function update() {
      var next = normalizeScenario(scenario);
      // ONE-WAY ownership first (user request: "if the user changes the auto
      // recommendation, the auto becomes MANUAL"): a user-packed derived row
      // flips AUTO → MANUAL BEFORE the strip renders, so the UI shows the
      // handed-over MANUAL state immediately. The pack hears the plan via
      // td:hydration-changed below (idempotent).
      var nextResult = calculateScenario(next);
      _autoManageChecklist(nextResult, inTrip);
      var resultEl = slotEl.querySelector('[data-results="true"]');
      if (resultEl) {
        var replacement = document.createElement('div');
        replacement.innerHTML = _resultsHtml(nextResult, inTrip, packAdjust);
        var nextEl = replacement.firstChild;
        if (nextEl) {
          resultEl.parentNode.replaceChild(nextEl, resultEl);
        }
      }
      var durationOutput = slotEl.querySelector('[data-bind="htfp-duration-value"]');
      var weightOutput = slotEl.querySelector('[data-bind="htfp-user-weight-value"]');
      if (durationOutput) durationOutput.textContent = next.duration + 'h';
      if (weightOutput) weightOutput.textContent = next.userWeight + ' kg';
      // Persist the dashboard mock scenario on every change (user request:
      // the normal widget + mini must show the same scenario the next time
      // the dashboard mounts). Never persisted on a live trip — the Active
      // Trip scenario derives from real trip data.
      if (!inTrip) _writeScenarioState(next);
      // Announce the recomputed scenario to the Gear Pack checklist.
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

    // ── Phase 3 (reactive badge system): reactive Adventure Crew ────────
    // When crew members change in the Crew panel, re-read the crew list and
    // re-render the members section + results without wiping the user's
    // scenario selections. Detached in __htfpCleanup (mount re-calls it,
    // so a re-mount never stacks a duplicate subscription).
    var crewUnsub = null;
    // Gate on the plugin: with adventureTeam disabled there is no crew section
    // to refresh, so subscribing would only recompute results pointlessly.
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.subscribe === 'function' && _pluginEnabled('adventureTeam')) {
      try {
        crewUnsub = window.appDataStore.subscribe('crew', function () {
          _refreshCrewSection(slotEl, scenario);
        });
      } catch (_) { /* best-effort */ }
    }

    // Close every open picker menu + reset the pills' aria-expanded. Shared
    // by the pill toggle, option selection, outside-click and Escape paths.
    function _closePickers() {
      if (!slotEl || !slotEl.querySelectorAll) return;
      Array.prototype.forEach.call(slotEl.querySelectorAll('.htfp-picker-menu'), function (menu) { menu.hidden = true; });
      Array.prototype.forEach.call(slotEl.querySelectorAll('[data-htfp-picker]'), function (pill) { pill.setAttribute('aria-expanded', 'false'); });
    }
    // Refresh the three picker pills' value labels after a selection (the
    // menu options + result card are re-rendered by update(); the pills are
    // static in the initial innerHTML, so their value text must follow).
    function _refreshPickerPills() {
      if (!slotEl || !slotEl.querySelectorAll) return;
      var sets = [
        ['activity', ACTIVITIES, scenario.activity],
        ['intensity', INTENSITIES, scenario.intensity],
        ['temperature', TEMPERATURES, scenario.temperature]
      ];
      sets.forEach(function (set) {
        var item = set[1][set[2]];
        if (!item) return;
        var valEl = slotEl.querySelector('[data-bind="htfp-picker-' + set[0] + '"]');
        if (valEl) valEl.textContent = _pickerItemLabel(set[0], set[2], item.label);
        var icoEl = valEl && valEl.parentNode && valEl.parentNode.querySelector('.htfp-picker-ico');
        if (icoEl) icoEl.textContent = item.icon;
      });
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
          _autoManageChecklist(calculateScenario(normalizeScenario(scenario)), inTrip);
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
      // Scenario controls collapse/expand toggle (user request).
      var collapseBtn = event.target.closest ? event.target.closest('[data-htfp-scenario-toggle]') : null;        if (collapseBtn) {
          var scenarioBlock = collapseBtn.closest ? collapseBtn.closest('.htfp-scenario') : null;
          if (scenarioBlock) {
            var collapsed = scenarioBlock.classList.toggle('collapsed');
            collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
            collapseBtn.setAttribute('aria-label', collapsed
              ? _t('widget.hydration.expandScenario', 'Expand scenario controls')
              : _t('widget.hydration.collapseScenario', 'Collapse scenario controls'));
            _writeScenarioCollapse(collapsed);
          }
          return;
        }
      // Picker pill toggle (user request): clicking a pill opens its option
      // menu; clicking it again (or another pill) closes/re-opens. Options
      // are rendered inside the menu, so only one menu is open at a time.
      var pill = event.target.closest ? event.target.closest('[data-htfp-picker]') : null;
      if (pill) {
        var attr = pill.getAttribute('data-htfp-picker');
        var menu = slotEl.querySelector ? slotEl.querySelector('[data-htfp-menu="' + attr + '"]') : null;
        var wasOpen = menu && !menu.hidden;
        _closePickers();
        if (!wasOpen && menu) {
          menu.hidden = false;
          pill.setAttribute('aria-expanded', 'true');
        }
        return;
      }
      var button = event.target.closest ? event.target.closest('[data-scenario-activity],[data-scenario-intensity],[data-scenario-temperature]') : null;
      if (!button) {
        // Click anywhere else in the card closes any open picker menu.
        _closePickers();
        return;
      }
      if (button.hasAttribute('data-scenario-activity')) scenario.activity = button.getAttribute('data-scenario-activity');
      if (button.hasAttribute('data-scenario-intensity')) scenario.intensity = button.getAttribute('data-scenario-intensity');
      if (button.hasAttribute('data-scenario-temperature')) scenario.temperature = button.getAttribute('data-scenario-temperature');
      var group = button.parentNode;
      if (group) Array.prototype.forEach.call(group.querySelectorAll('.htfp-opt'), function (item) { item.classList.toggle('is-active', item === button); item.setAttribute('aria-selected', item === button ? 'true' : 'false'); });
      _closePickers();
      _refreshPickerPills();
      update();
    };
    var onKeyDown = function (event) {
      if (event && (event.key === 'Escape' || event.key === 'Esc')) _closePickers();
      // Canonical demo badge keyboard contract (role=button): Enter/Space
      // opens the shared demo dialog.
      if (event && (event.key === 'Enter' || event.key === ' ') &&
          event.target && typeof event.target.closest === 'function' &&
          event.target.closest('[data-gp-action="demo-api-keys"]')) {
        if (event.preventDefault) event.preventDefault();
        _openDemoDialog();
      }
    };
    var onDocClick = function (event) {
      var t = event && event.target;
      if (t && t.nodeType === 1 && slotEl && slotEl.contains && !slotEl.contains(t)) _closePickers();
    };
    slotEl.addEventListener('keydown', onKeyDown);
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('click', onDocClick);
    }
    var onInput = function (event) {
      var target = event.target;
      if (target.id === 'htfp-duration') scenario.duration = clamp(toNumber(target.value, DEFAULTS.duration), 1, 12);
      if (target.id === 'htfp-user-weight') scenario.userWeight = clamp(toNumber(target.value, DEFAULTS.userWeight), 35, 200);
      if (target.hasAttribute('data-crew-weight')) {
        var crewId = target.getAttribute('data-crew-weight');
        scenario.participants.forEach(function (member) { if (String(member.id) === String(crewId)) member.weight = clamp(toNumber(target.value, member.weight), 1, 300); });
      }
      if (target.hasAttribute('data-crew-id')) {
        var id = target.getAttribute('data-crew-id');
        scenario.participants.forEach(function (member) { if (String(member.id) === String(id)) member.selected = target.checked; });
        var row = target.closest('.htfp-member');
        if (row) row.classList.toggle('is-off', !target.checked);
      }
      update();
    };
    slotEl.addEventListener('click', onClick);
    slotEl.addEventListener('input', onInput);
    // TWO-WAY (pack → planner): register this mount's refresh so a
    // td:gear-closet-changed from any pack mutation re-reads the checklist
    // live (packed counts + AUTO stale-name reconciliation). Bound once per
    // load; the refresh target is swapped on every mount.
    _wirePackLiveSync(update);
    slotEl.__htfpCleanup = function () {
      slotEl.removeEventListener('click', onClick);
      slotEl.removeEventListener('input', onInput);
      slotEl.removeEventListener('keydown', onKeyDown);
      if (typeof document !== 'undefined' && document.removeEventListener) {
        document.removeEventListener('click', onDocClick);
      }
      if (typeof crewUnsub === 'function') { try { crewUnsub(); } catch (_) { /* best-effort */ } }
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
      // Persisted dashboard mock scenario (user request): returns the saved
      // {duration, activity, intensity, temperature, userWeight} the user
      // last set in the dashboard planner, or null when never customized.
      // The compact widget + mini consume this so the whole surface agrees.
      readSavedScenario: _readScenarioState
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
