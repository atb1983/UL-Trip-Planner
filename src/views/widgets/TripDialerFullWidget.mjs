/**
 * TripDialerFullWidget.mjs — Extended Mission Navigator & Readiness Inspector.
 * ==============================================================================
 *
 * Rich right-inspector panel for the Trip Dialer. The rendered surface is
 * selected from the caller context: dashboard opens the app-level dashboard
 * logic hub; Active Trip opens the mission navigator/readiness inspector.
 * (The original proposal mockup was removed from the repo as obsolete —
 * docs/trip-guide-widget-spec.md §11 is the contract.)
 *
 * Dashboard mount — four tabs:
 *   1. Dashboard Logic         — telemetry cards + quick-action tiles
 *   2. Readiness & Data Gaps   — app-level foundation rows (home / crew /
 *                                gear / routes / SOS / rules), each undone row
 *                                drilling into the surface that resolves it
 *   3. Logic Rules             — the live Logic Rules list (gearManager-gated)
 *   4. Active Mission          — re-mounts this panel with surface: 'active'
 *
 * Active-Trip mount — phase-aware sections:
 *   1. Foundation Telemetry Radar (gear closet, saved routes, favourites,
 *      Logic Rules engine status)
 *   2. 5-Pillar Go / No-Go Radar — Route & Timing, Weather Window,
 *      Gear Checklist, Campsite Pitch, Crew & SOS
 *   3. Actionable drill-down buttons — each undone pillar drills into its
 *      resolving surface (Trip Designer / Forecast / GearPack / Pitch /
 *      Profile / Map / Closet / Routes / Favourites)
 *   4. Proactive Advisor Feed & restore controls for dismissed rules
 *
 * Canonical rules:
 *   - Design tokens only; shared panel chrome owned by the shell.
 *   - No inline onclick — every control wires via addEventListener.
 *   - i18n via flat-key window.i18nDict / window.globalT (EN + ES), plain
 *     text values with {var} interpolation — no HTML in the dict.
 *   - Plugin gating via globalIsPluginEnabled; no fabricated facts.
 */

'use strict';

// D13 (audit PR-SEP-9): the dashboard rule table and the two dismissal
// accessors are owned by ONE module, shared with the compact dialer that owns
// the rule engine. This widget used to carry its own copy of both tables and
// had fallen four rules behind — the symptom was a card labelled with its own
// machine id, and an action button that dismissed the card and opened nothing.
import {
  readDismissed,
  restoreAllSuggestions,
  readDashboardDismissed,
  dismissDashboardSuggestionId,
  restoreAllDashboardSuggestions,
  advisorMeta,
  runDashboardAdvisorAction,
  isBadgeEarned,
  readAchievements,
  readHnpPlanSummary,
  readDashboardRadarFacts,
  readRadarGearCount,
  readRadarRouteSummary,
  readRadarFavouriteCount,
  readRadarEmergencyContact,
} from '/js/widgets/trip-dialer-facts.mjs';

var FULL_CSS = ''
  + '.tp-full-panel{display:flex;flex-direction:column;gap:12px;padding:14px 16px;font-family:Inter,sans-serif;color:var(--text-primary,#f8fafc);background:transparent;border:none;border-radius:0}'
  + '.tp-full-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--border-subtle,rgba(255,255,255,0.08))}'
  + '.tp-full-title{font-family:Sora,sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);display:flex;align-items:center;gap:8px;letter-spacing:-0.2px}'
  + '.tp-full-badge{font-family:JetBrains Mono,monospace;font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;padding:2px 8px;border-radius:99px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);color:var(--text-secondary,#94a3b8);display:inline-flex;align-items:center;gap:4px}'
  + '.tp-full-badge.tp-badge-warn{background:rgba(245,158,11,0.10);border-color:rgba(245,158,11,0.25);color:var(--text-warning,#fbbf24)}'
  + '.tp-full-badges{display:flex;align-items:center;gap:6px;flex-shrink:0}'
  + '.tp-full-surface{display:none !important}'
  + '.tp-full-tabs{display:flex;align-items:center;gap:2px;border-bottom:1px solid var(--border-subtle,rgba(255,255,255,0.08));padding-bottom:0;margin-bottom:8px;overflow-x:auto}'
  + '.tp-full-tab{background:transparent;border:none;border-bottom:2px solid transparent;color:var(--text-secondary,#94a3b8);font-family:Sora,sans-serif;font-size:11.5px;font-weight:700;padding:8px 12px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;transition:color 0.15s ease,border-color 0.15s ease,background 0.15s ease;border-radius:8px 8px 0 0;width:auto;margin:0;box-sizing:border-box}'
  + '.tp-full-tab:hover{color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.03)}'
  + '.tp-full-tab.active{color:var(--accent,#06b6d4);border-bottom-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.06)}'
  + '.tp-full-tab-ico{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;flex-shrink:0;opacity:.9}'
  + '.tp-full-tab-ico svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}'
  + '.tp-full-tab .tp-mono{font-size:10px;opacity:.8}'
  + '.tp-full-box{background:rgba(255,255,255,0.02);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-md,12px);padding:12px 14px;display:flex;flex-direction:column;gap:10px;margin-bottom:12px}'
  + '.tp-full-box.highlight{border-color:var(--border-subtle,rgba(255,255,255,0.10));background:rgba(255,255,255,0.03)}'
  + '.tp-full-box-head{font-family:Sora,sans-serif;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;justify-content:space-between;gap:8px}'
  + '.tp-full-box-head .tp-mono{font-family:JetBrains Mono,monospace;font-size:10px;color:var(--text-tertiary,#64748b);letter-spacing:0;display:inline-flex;align-items:center;gap:5px;font-weight:700}'
  + '.tp-full-telemetry-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}'
  + '.tp-full-tele-card{background:rgba(255,255,255,0.02);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);padding:8px 10px;min-height:44px;display:flex;flex-direction:column;gap:2px;cursor:pointer;transition:border-color 0.15s ease,background 0.15s ease;text-align:left;font-family:inherit;color:inherit;margin:0}'
  + '.tp-full-tele-card:hover{background:rgba(255,255,255,0.04);border-color:var(--border-medium,rgba(255,255,255,0.14))}'
  + '.tp-full-tele-top{display:flex;align-items:center;justify-content:space-between;gap:4px}'
  + '.tp-full-tele-label{font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:4px}'
  + '.tp-full-tele-ico{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;flex-shrink:0}'
  + '.tp-full-tele-ico svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}'
  + '.tp-full-tele-dot{width:6px;height:6px;border-radius:50%;background:var(--success,#10b981)}'
  + '.tp-full-tele-dot.warn{background:var(--warning,#f59e0b)}'
  + '.tp-full-tele-val{font-family:Sora,sans-serif;font-size:13px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tp-full-tele-sub{font-size:9.5px;color:var(--text-tertiary,#64748b);font-family:JetBrains Mono,monospace}'
  + '.tp-full-list{display:flex;flex-direction:column;gap:6px}'
  + '.tp-full-item{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));transition:border-color 0.15s ease}'
  + '.tp-full-item.na{opacity:.95;border-style:dashed;border-color:rgba(245,158,11,0.35);background:rgba(245,158,11,0.05)}'
  + '.tp-full-item-act{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;min-height:44px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));width:100%;box-sizing:border-box;text-align:left;font-family:inherit;color:inherit;cursor:pointer;transition:border-color 0.15s ease,background 0.15s ease;margin:0}'
  + '.tp-full-item-act:hover{border-color:var(--border-medium,rgba(255,255,255,0.14));background:rgba(255,255,255,0.04)}'
  + '.tp-full-item-act:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-item-act.na{cursor:pointer}'
  + '.tp-full-item-act.na:hover{border-color:rgba(245,158,11,0.35);background:rgba(245,158,11,0.08)}'
  + '.tp-full-item-act.na:focus-visible{outline:2px solid var(--warning,#f59e0b);outline-offset:2px}'
  + '.tp-full-item-na-tag{font-family:JetBrains Mono,monospace;font-size:8px;font-weight:700;letter-spacing:0.4px;color:var(--text-warning,#fbbf24);border:1px solid rgba(245,158,11,0.30);border-radius:99px;padding:2px 6px;margin-top:4px;display:inline-block;align-self:flex-start;max-width:100%;line-height:1.4}'
  + '.tp-full-item-na-arrow{margin-left:auto;align-self:center;color:var(--text-tertiary,#64748b);font-size:12px;flex-shrink:0}'
  + '.tp-full-row-main{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}'
  + '.tp-full-go{flex-shrink:0;font-size:12px;color:var(--text-tertiary,#64748b);align-self:center;margin-left:4px}'
  + '.tp-full-check{width:16px;height:16px;border-radius:4px;border:1.5px solid var(--border-medium,rgba(255,255,255,0.18));display:inline-flex;align-items:center;justify-content:center;font-size:9.5px;font-weight:800;color:transparent;flex-shrink:0;margin-top:1px;background:transparent;font-family:inherit}'
  + '.tp-full-item.done .tp-full-check{background:rgba(16,185,129,0.18);border-color:rgba(16,185,129,0.45);color:var(--text-success,#34d399)}'
  + '.tp-full-item-title{font-size:11.5px;font-weight:700;color:var(--text-primary,#f8fafc)}'
  + '.tp-full-item-desc{font-size:10.5px;color:var(--text-secondary,#94a3b8);margin-top:1px;line-height:1.35}'
  + '.tp-full-restore{background:transparent;border:none;color:var(--text-secondary,#94a3b8);font-family:inherit;font-size:10.5px;font-weight:700;cursor:pointer;padding:2px 4px;border-radius:4px;width:auto;margin:0;box-sizing:border-box}'
  + '.tp-full-restore:hover{color:var(--text-primary,#f8fafc);text-decoration:underline}'
  + '.tp-full-restore:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-body-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;display:flex;flex-direction:column;gap:4px}'
  + '.tp-full-start-passed{border-color:rgba(245,158,11,0.30);background:rgba(245,158,11,0.05)}'
  + '.tp-full-start-passed .tp-full-box-head{color:var(--text-warning,#fbbf24)}'
  + '.tp-full-sp-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}'
  + '.tp-full-sug{background:rgba(255,255,255,0.02);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-left:2px solid rgba(148,163,184,0.35);border-radius:var(--radius-sm,8px);padding:10px 12px;display:flex;flex-direction:column;gap:7px}'
  + '.tp-full-sug-warn{background:rgba(245,158,11,0.04);border-color:rgba(245,158,11,0.18);border-left-color:rgba(251,191,36,0.55)}'
  + '.tp-full-sug-succ{background:rgba(16,185,129,0.04);border-color:rgba(16,185,129,0.18);border-left-color:rgba(52,211,153,0.55)}'
  + '.tp-full-sug-red{background:rgba(239,68,68,0.04);border-color:rgba(239,68,68,0.18);border-left-color:rgba(248,113,113,0.55)}'
  + '.tp-full-sug-slate{background:rgba(255,255,255,0.02);border-color:var(--border-subtle,rgba(255,255,255,0.08));border-left-color:rgba(148,163,184,0.35)}'
  + '.tp-full-sug-top{display:flex;align-items:center;justify-content:space-between;gap:8px}'
  + '.tp-full-sug-title-row{display:flex;align-items:center;gap:6px;flex:1;min-width:0}'
  + '.tp-full-sug-tag{font-family:JetBrains Mono,monospace;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;padding:1px 6px;border-radius:4px;background:rgba(255,255,255,0.05);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.10);white-space:nowrap}'
  + '.tp-full-sug-warn .tp-full-sug-tag{background:rgba(245,158,11,0.10);color:var(--text-warning,#fbbf24);border-color:rgba(245,158,11,0.22)}'
  + '.tp-full-sug-red .tp-full-sug-tag{background:rgba(239,68,68,0.10);color:var(--text-critical,#f87171);border-color:rgba(239,68,68,0.22)}'
  + '.tp-full-sug-succ .tp-full-sug-tag{background:rgba(16,185,129,0.10);color:var(--text-success,#34d399);border-color:rgba(16,185,129,0.22)}'
  + '.tp-full-sug-slate .tp-full-sug-tag{background:rgba(255,255,255,0.05);color:var(--text-secondary,#94a3b8);border-color:rgba(255,255,255,0.10)}'
  + '.tp-full-sug-heading{font-size:11.5px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tp-full-sug-body{font-size:11.5px;color:var(--text-secondary,#94a3b8);line-height:1.45}'
  + '.tp-full-sug-body strong{color:var(--text-primary,#f8fafc);font-weight:600}'
  + '.tp-full-sug-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:2px;flex-wrap:wrap}'
  + '.tp-full-sug-btn{font-family:Sora,sans-serif;font-size:11px;font-weight:700;padding:6px 12px;border-radius:8px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;border:1px solid transparent;transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease;white-space:nowrap;width:auto;margin:0;box-sizing:border-box}'
  + '.tp-full-sug-btn-primary{background:rgba(6,182,212,0.12);color:var(--accent-cyan,#22d3ee);border-color:rgba(6,182,212,0.28)}'
  + '.tp-full-sug-btn-primary:hover{background:rgba(6,182,212,0.18);border-color:rgba(6,182,212,0.40)}'
  + '.tp-full-sug-btn-warn{background:rgba(245,158,11,0.12);color:var(--text-warning,#fbbf24);border-color:rgba(245,158,11,0.28)}'
  + '.tp-full-sug-btn-warn:hover{background:rgba(245,158,11,0.18);border-color:rgba(245,158,11,0.40)}'
  + '.tp-full-sug-btn-red{background:rgba(239,68,68,0.12);color:var(--text-critical,#f87171);border-color:rgba(239,68,68,0.28)}'
  + '.tp-full-sug-btn-red:hover{background:rgba(239,68,68,0.18);border-color:rgba(239,68,68,0.40)}'
  + '.tp-full-sug-btn-succ{background:rgba(16,185,129,0.12);color:var(--text-success,#34d399);border-color:rgba(16,185,129,0.28)}'
  + '.tp-full-sug-btn-succ:hover{background:rgba(16,185,129,0.18);border-color:rgba(16,185,129,0.40)}'
  + '.tp-full-sug-btn-ghost{background:transparent;border-color:var(--border-medium,rgba(255,255,255,0.14));color:var(--text-secondary,#cbd5e1)}'
  + '.tp-full-sug-btn-ghost:hover{background:rgba(255,255,255,0.05);color:var(--text-primary,#f8fafc)}'
  + '.tp-full-sug-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-sug-dismiss{background:transparent;border:none;color:var(--text-muted,#64748b);cursor:pointer;font-size:12px;padding:2px 4px;border-radius:4px;width:auto;margin:0;box-sizing:border-box;flex-shrink:0;line-height:1;font-family:inherit}'
  + '.tp-full-sug-dismiss:hover{color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.08)}'
  + '.tp-full-sug-dismiss:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-rule-list{display:flex;flex-direction:column;gap:8px}'
  + '.tp-full-rule-card{background:rgba(255,255,255,0.02);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);padding:8px 10px;display:flex;align-items:center;justify-content:space-between;gap:10px}'
  + '.tp-full-rule-info{display:flex;align-items:center;gap:8px;min-width:0}'
  + '.tp-full-rule-icon{font-size:15px;flex-shrink:0}'
  + '.tp-full-rule-text{display:flex;flex-direction:column;gap:1px;min-width:0}'
  + '.tp-full-rule-name{font-size:11.5px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tp-full-rule-trigger{font-size:10px;font-family:JetBrains Mono,monospace;color:var(--text-tertiary,#64748b)}'
  + '.tp-full-rule-status{font-family:JetBrains Mono,monospace;font-size:9.5px;font-weight:700;padding:2px 7px;border-radius:99px;text-transform:uppercase;white-space:nowrap;background:rgba(255,255,255,0.05);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.10)}'
  + '.tp-full-rule-status.triggered{background:rgba(245,158,11,0.10);color:var(--text-warning,#fbbf24);border-color:rgba(245,158,11,0.22)}'
  + '.tp-full-rules-open{width:100%;justify-content:center;margin-top:4px}'
  + '.tp-full-ach-list{display:flex;flex-direction:column;gap:8px}'
  + '.tp-full-ach-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;color:var(--text-secondary,#94a3b8)}'
  + '.tp-full-ach-val{color:var(--text-success,#34d399);font-weight:700;font-family:JetBrains Mono,monospace;font-size:10px;white-space:nowrap}'
  + '.tp-full-ach-progress{color:var(--text-secondary,#94a3b8);font-weight:700;font-family:JetBrains Mono,monospace;font-size:10px;white-space:nowrap}'
  + '.tp-full-advisor-feed{display:flex;flex-direction:column;gap:8px}'
  + '.tp-full-advisor-empty{padding:12px;background:rgba(255,255,255,0.02);border:1px dashed var(--border-subtle,rgba(255,255,255,0.10));border-radius:var(--radius-sm,8px);font-size:11.5px;color:var(--text-tertiary,#64748b);text-align:center}'
  + '@media (prefers-reduced-motion:reduce){.tp-full-check,.tp-full-tele-card,.tp-full-sug-btn{transition:none}}';
var TEMPLATE =
  '<style>' + FULL_CSS + '</style>' +
  '<div class="at-insp-panel tp-full-panel" data-panel-name="trip-dialer" id="at-insp-trip-dialer" role="region" aria-labelledby="at-insp-trip-dialer-title">' +
    '<div class="tp-full-head">' +
      '<div class="tp-full-title" id="at-insp-trip-dialer-title">' +
        '<span aria-hidden="true">🤖</span>' +
        '<span data-bind="tp-full-title">Trip Dialer</span>' +
      '</div>' +
      '<span class="tp-full-badges">' +
        '<span class="tp-full-surface" data-bind="at-insp-trip-dialer-surface">—</span>' +
        '<span class="tp-full-badge" data-bind="at-insp-trip-dialer-badge">—</span>' +
      '</span>' +
    '</div>' +
    '<div class="tp-full-tabs" data-bind="tp-full-tabs"></div>' +
    '<div id="at-insp-trip-dialer-body"></div>' +
  '</div>';

function setBind(slotEl, key, value) {
  if (!slotEl || !key || value == null) return;
  try {
    var el = slotEl.querySelector('[data-bind="' + key + '"]');
    if (el) el.textContent = String(value);
  } catch (_) {}
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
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

function _t(locale, key, fallback, vars) {
  var out = (fallback != null) ? fallback : key;
  try {
    if (typeof window !== 'undefined') {
      // Resolution order: the flat bridge dict (globalT) wins, then the
      // per-locale object dict (window.i18nDict). They are populated from
      // different sources (js/i18n-dict.mjs vs the view-local dicts), so a
      // key present in only one of them must still resolve — the old `else if`
      // made every window.i18nDict-only key unreachable the moment
      // window.globalT existed (audit 2026-09: the dashboard-surface labels
      // stayed English for `es` users despite being translated).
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

function applyI18n(rootHtml, locale) {
  if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
  return rootHtml.replace(
    /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
    function (_m, tag, b, key, a, inner) {
      return '<' + tag + b + a + '>' + _t(locale, key, inner) + '</' + tag + '>';
    }
  );
}

// Did the reader START the trip themselves? The deploy press writes
// `mission_deployed_at`, and that press — not the clock — is what puts a trip
// on trail. Truthiness is all this needs: a stamp that exists means the action
// happened (the phase only refines an answer that is already 'active').
function _startStampPresent() {
  try {
    if (typeof window === 'undefined') return false;
    if (typeof window.atLoadConfirmState === 'function') {
      var cs = window.atLoadConfirmState();
      if (cs && cs.mission_deployed_at) return true;
    }
    return !!(window.localStorage && window.localStorage.getItem('mission_deployed_at'));
  } catch (_) { return false; }
}

function detectPhase(draft) {
  // STARTED BY THE USER IS THE TRIGGER (user request 2026-11: "it should do it
  // when the user Starts the trip (hence on trail mode)"). The state machine
  // says 'active' the moment the mission is deployed, and that press IS the
  // reader's Start — it writes `mission_deployed_at`. So a started trip is on
  // trail even when its scheduled hour is still minutes away; starting early is
  // normal and the Start button must not come back afterwards.
  //
  // DEPLOYED IS NOT STARTED still holds for an active state with NO start
  // stamp — a lock the clock put there, never one the reader chose, where
  // "🟢 On Trail" / "📍 Live Trail Milestones" would be claims about a trip
  // nobody has left for. A draft with no start datetime keeps the deployed
  // answer: an unknown departure is not a FUTURE one, so this cannot silently
  // demote a live trip whose draft never recorded a start.
  var startMs = _startAtMs(draft);
  var startsLater = startMs != null && startMs > Date.now();
  var userStarted = _startStampPresent();
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = window.atDeriveTripState();
      if (st === 'active') return (startsLater && !userStarted) ? 'prep' : 'active';
      if (st === 'complete') return 'wrap';
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined') {
      if (window.isMissionCompleted === true ||
          (window.localStorage && window.localStorage.getItem('mission_completed_at'))) return 'wrap';
      if (window.isMissionLocked === true ||
          (window.localStorage && window.localStorage.getItem('mission_deployed_at'))) {
        return (startsLater && !userStarted) ? 'prep' : 'active';
      }
    }
  } catch (_) {}
  return draft ? 'prep' : 'idle';
}

function _isPluginEnabled(id) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      return !!window.globalIsPluginEnabled(id);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('plugin_' + id) !== 'false';
    }
  } catch (_) {}
  return true;
}

function _readDraft() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem('td_shell_designer_draft');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && (parsed.origin || parsed.activity || parsed.destination || parsed.startDate)) return parsed;
    }
  } catch (_) {}
  return null;
}

function _startAtMs(draft) {
  try {
    if (draft && draft.startDate) {
      var ms = Date.parse(draft.startDate);
      if (!isNaN(ms)) return ms;
    }
  } catch (_) {}
  return null;
}

function _isStartPassed(draft) {
  try {
    if (draft && draft.startDate) {
      var ms = Date.parse(draft.startDate);
      if (!isNaN(ms) && ms < Date.now()) return true;
    }
  } catch (_) {}
  return false;
}

function _readGearChecklist() {
  if (typeof window === 'undefined' || !window.localStorage) return { packed: 0, total: 0 };
  try {
    var raw = window.localStorage.getItem('td_gear_checklist');
    if (!raw) return { packed: 0, total: 0 };
    var data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return { packed: 0, total: 0 };
    var packed = 0;
    if (Array.isArray(data)) {
      for (var i = 0; i < data.length; i++) {
        var entry = data[i];
        if (entry && typeof entry === 'object') { if (entry.packed) packed++; }
        else if (entry) { packed++; }
      }
      return { packed: packed, total: data.length };
    }
    var keys = Object.keys(data);
    for (var k = 0; k < keys.length; k++) {
      if (data[keys[k]]) packed++;
    }
    return { packed: packed, total: keys.length };
  } catch (_) { return { packed: 0, total: 0 }; }
}

// Owned by trip-dialer-facts.mjs, so the compact dialer's SOS cell and this
// widget's readiness row cannot read the profile differently.
function _readEmergencyContact() {
  return readRadarEmergencyContact();
}

function _readCrewStats() {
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
  var humans = 0, pets = 0;
  if (Array.isArray(members)) {
    for (var i = 0; i < members.length; i++) {
      var cm = members[i];
      if (!cm || cm.isActive === false) continue;
      if (cm.type === 'partner') pets++; else humans++;
    }
  }
  return { humans: humans, pets: pets };
}

function _fullWeatherData(draft) {
  try {
    if (!_isPluginEnabled('weather')) return null;
    var ws = (typeof window !== 'undefined' &&
      (window.__tdWeatherService || window.WeatherInteractor));
    if (ws && typeof ws.getWeatherData === 'function') {
      var origin = (draft && draft.origin) || 'Mock City';
      var src = (draft && draft.forecastSource) || 'live';
      return ws.getWeatherData(origin, false, src) || null;
    }
  } catch (_) {}
  return null;
}

function _fullPeakWind(wData) {
  if (!wData) return null;
  try {
    if (wData.days && wData.days[0] && typeof wData.days[0].wind === 'number') {
      return wData.days[0].wind;
    }
    if (wData.current && typeof wData.current.wind === 'number') return wData.current.wind;
  } catch (_) {}
  return null;
}

function _hazardsNeedAck() {
  try {
    if (typeof window !== 'undefined' && typeof window.atHazardsNeedAcknowledgement === 'function') {
      if (window.atHazardsNeedAcknowledgement()) return true;
    }
  } catch (_) {}
  try {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      var cta = document.getElementById('at-confirm-weather-cta');
      if (cta && cta.className && String(cta.className).indexOf('warn-red') !== -1) return true;
    }
  } catch (_) {}
  return false;
}

// The trip's stops, named through the ONE owner of place naming
// (RouteUiHelpers.tripPlaceLabel — js/route-ui-helpers.mjs). This used to read
// `draft.origin` / `draft.destination` directly, which is the picker's LABEL:
// a start or end chosen by coordinates came out as "38.9840,-3.9298" while the
// name sat in the same draft under `originName`. The compact Trip Dialer card
// was already fixed this way, so the same trip could be named two ways across
// the widget and its inspector — the same class of disagreement the mini-state
// and gear-parity gates exist to prevent.
// With no bridge (the module is loaded ahead of this file in index-shell.html)
// the raw label is shown: degraded, never a second opinion.
function _tripPlaceLabel(draft, role) {
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (RU && typeof RU.tripPlaceLabel === 'function') {
    try { return RU.tripPlaceLabel(draft, role); } catch (_) {}
  }
  return String((draft && draft[role]) || '');
}

// ONLY real stops. This used to fabricate `[{label:'Trailhead'}, {label:'Camp'}]`
// when there was no draft, and to append a 'Camp' whenever the chain resolved to
// a single leg — which is how the live trail list came to show a campsite for a
// trip that camps nowhere, under labels no part of the trip ever had (user
// report 2026-11: "it looks like placeholders … camping is not enabled for the
// trip"). An empty chain is a fact this list can state; a made-up stop is not.
function _readTripStops(draft) {
  var out = [];
  if (!draft) return out;
  var origin = _tripPlaceLabel(draft, 'origin');
  var destination = _tripPlaceLabel(draft, 'destination');
  if (origin) out.push({ label: origin, done: true });
  if (Array.isArray(draft.destinations)) {
    for (var i = 0; i < draft.destinations.length; i++) {
      var s = draft.destinations[i];
      if (s == null) continue;
      var lbl = typeof s === 'string' ? s : (s.name || s.label || 'Waypoint ' + (i + 1));
      if (lbl) out.push({ label: String(lbl), done: false });
    }
  }
  if (destination) out.push({ label: destination, done: false });
  return out;
}

// The trip's own clock, for the milestone rows. Date-only values carry NO time
// (the same rule atComputeSafetyPenalty follows), so a date-only trip must not
// gain a fabricated 00:00 here.
function _tripWhenLabel(raw, locale) {
  try {
    if (!raw) return '';
    var d = new Date(raw);
    if (isNaN(d.getTime())) return '';
    var tag = (String(locale || '').toLowerCase().indexOf('es') === 0) ? 'es-ES' : 'en-US';
    var datePart = d.toLocaleDateString(tag, { month: 'short', day: 'numeric' });
    if (!/\d{4}-\d{2}-\d{2}[T ]/.test(String(raw))) return datePart;
    var hh = d.getHours(), mm = d.getMinutes();
    return datePart + ' ' + (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  } catch (_) { return ''; }
}

// D13: the dismissal accessors now come from trip-dialer-facts.mjs (imported
// above). The local `_dismissedList` / `_restoreDismissed` and the advisor's
// `_dashboardAdvisorDismissed` / `_dashboardAdvisorDismiss` /
// `_dashboardAdvisorRestoreAll` were byte-identical copies of the compact
// widget's, so a change to the store's shape had to land twice.

// Canonical storage readers (audit 2026-08): the dashboard telemetry and
// readiness counts must agree with the compact dialer and every other
// surface, so they read the canonical keys — td_gear_closet (GearClosetPanel
// / appDataStore), td_saved_routes (SavedRoutesPanel), td_favourite_places
// (FavouritesPanel / SetLocationPicker). The old non-canonical keys are kept
// as legacy fallbacks only (no surface writes them today).
// PR-SEP-9 (audit D12): this counted ONE FACT four ways, and the longer chain
// was not a better answer — only a second one. `td_gear_closet_items` and
// `gear_items` are written by NOTHING in src/ or js/, so reaching for them could
// only ever return a fossil, and the dashboard dialer (TripDialerWidget's
// `readGearItemCount`) resolved the same fact through a different chain. Two
// surfaces could therefore print different counts for the same user, and this
// one could report a count from a cache nothing has written since the closet was
// rewritten.
//
// It now resolves through the SAME seams as the compact dialer, in the same
// order: the canonical `appDataStore.getGearCount()`, then the closet store's
// own `count()`, then the single canonical key. The two dead keys are gone —
// the old comment claiming they were "kept as legacy fallbacks" described a
// fallback to keys that do not exist.
function _readGearClosetCount() {
  return readRadarGearCount();
}

function _readSavedRoutesCount() {
  return readRadarRouteSummary().count;
}

function _readFavouritesCount() {
  return readRadarFavouriteCount();
}

function _sharedReadiness(draft, wData, gc) {
  var contact = _readEmergencyContact();
  var enabled = function (id) { return _isPluginEnabled(id); };
  var wind = _fullPeakWind(wData);
  var hazards = _hazardsNeedAck();
  // The shared verdict owns the pillar KEY + STATUS only. Each row keeps its
  // own icon/title/desc, so a row can be re-worded without touching the model.
  // (The former icon/title fields here were never rendered, and their copy had
  // already drifted from the rows that do render — audit 2026-09.)
  var items = [
    { key: 'route', done: !!(draft && (draft.origin || draft.destination) && !_isStartPassed(draft)), na: false },
    { key: 'weather', done: !!wData && !hazards, na: !enabled('weather') },
    { key: 'gear', done: gc.total > 0 && gc.packed === gc.total, na: !enabled('gearManager') },
    { key: 'pitch', done: wind != null && wind <= 20, na: !enabled('pitch') },
    { key: 'sos', done: !!(contact.name || contact.phone), na: false }
  ];
  var active = items.filter(function (item) { return !item.na; });
  var done = active.filter(function (item) { return item.done; }).length;
  return { pct: active.length ? Math.round(done * 100 / active.length) : 0, items: items };
}

/**
 * Open the MAP for the ACTIVE TRIP: the trip's own route as a READ-ONLY
 * viewer, through the seam the deployed rail's Map tab uses
 * (globalOpenActiveTripMap — it owns route seeding AND the view-only
 * decision). On trail the map is something to read; an editable route canvas
 * is the wrong surface for a trip record that is not a draft. The generic
 * full-panel map stays the fallback for the dashboard / pre-boot.
 */
function _openTripMap() {
  if (typeof window === 'undefined') return false;
  var deployed = false;
  try {
    deployed = !!(window.globalShellMode && window.globalShellMode.currentMode === 'deployed');
  } catch (_) { deployed = false; }
  if (deployed && typeof window.globalOpenActiveTripMap === 'function') {
    try { window.globalOpenActiveTripMap(); return true; } catch (_) { /* fall through */ }
  }
  if (typeof window.globalOpenWidgetFullPanel === 'function') {
    try { window.globalOpenWidgetFullPanel('Map'); return true; } catch (_) { /* best-effort */ }
  }
  return false;
}

// The crew roster editor — CrewPanel, registered as the `crew` inspector panel
// (adventureTeam's own surface). ONE opener so every crew drill-down in this
// widget lands on the roster instead of the SOS contact form.
function _openCrewPanel() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
      if (window.globalRightInspector.mountPanel('crew')) return true;
    }
  } catch (_) { /* fall through to the full panel */ }
  return false;
}

// Telemetry cards drill into the same seams the pillar rows do.
//
// ONE wiring function for BOTH hosts that render the grid: the inspector mount
// and the dashboard mount. The dashboard host built the very same cards and
// wired only its advisor / readiness / rules rows, so its cards kept the CSS
// pointer cursor while nothing happened on a press (user report 2026-11: "those
// items are showing a hand when hovering over. but those aren't tappable, so
// don't do that"). The affordance was right and the behaviour was missing — so
// the press works instead of the cursor being taken away. Idempotent per card,
// because a repaint can re-run a mount over nodes it already wired.
function _wireTelemetryCards(slotEl) {
  if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
  var cards = slotEl.querySelectorAll('.tp-full-tele-card');
  for (var i = 0; i < cards.length; i++) (function (cardEl) {
    if (!cardEl) return;
    if (typeof cardEl.getAttribute === 'function'
        && cardEl.getAttribute('data-tp-tele-wired') === '1') return;
    if (typeof cardEl.setAttribute === 'function') cardEl.setAttribute('data-tp-tele-wired', '1');
    if (typeof cardEl.addEventListener !== 'function') return;
    cardEl.addEventListener('click', function (ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      var act = (typeof cardEl.getAttribute === 'function') ? cardEl.getAttribute('data-tp-tele-act') : null;
      if (act) _runFullAction(act);
    });
  })(cards[i]);
}

function _runFullAction(act) {
  if (typeof window === 'undefined') return;
  try {
    if (act === 'route') {
      if (typeof document !== 'undefined') {
        var btn = document.getElementById('at-btn-back-designer');
        if (btn && typeof btn.click === 'function') { btn.click(); return; }
      }
      window.__tdEditActivePending = true;
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    } else if (act === 'crew') {
      // The crew ROSTER is its own surface (CrewPanel, adventureTeam's
      // `crew` inspector panel) — the emergency-contact form belongs to a
      // different plugin and must not stand in for it (user request 2026-11).
      if (_openCrewPanel()) return;
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try {
          if (window.globalRightInspector.mountPanel('profile')) return;
        } catch (_) {}
      }
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        window.globalOpenWidgetFullPanel('Profile');
      }
    } else if (act === 'sos') {
      if (window.ProfilePanel && typeof window.ProfilePanel.openEmergencyEditor === 'function') {
        try { window.ProfilePanel.openEmergencyEditor(); return; } catch (_) {}
      }
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try {
          if (window.globalRightInspector.mountPanel('profile', { section: 'emergency' })) return;
        } catch (_) {}
      }
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        window.globalOpenWidgetFullPanel('Profile');
      }
    } else if (act === 'map') {
      _openTripMap();
    } else if (act === 'gear') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('GearPack');
    } else if (act === 'pitch') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Pitch');
    } else if (act === 'weather') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Forecast');
    } else if (act === 'closet') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('GearCloset');
      else if (typeof window.globalShowPanel === 'function') window.globalShowPanel('gearcloset');
    } else if (act === 'routes') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('SavedRoutes');
      else if (typeof window.globalShowPanel === 'function') window.globalShowPanel('saved-routes');
    } else if (act === 'favourites') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Favourites');
      else if (typeof window.globalShowPanel === 'function') window.globalShowPanel('favourites');
    } else if (act === 'rules') {
      _openLogicRules();
    } else if (act === 'home') {
      // Home Base telemetry card: open the canonical set-location panel in
      // the right inspector (same entry point the no_home_location readiness
      // rule uses — 'set-location' is the registered panel id; the old
      // 'location' id was unregistered and silently did nothing).
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('set-location'); } catch (_) {}
      } else if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('set-location');
      }
    }
  } catch (_) { /* best-effort drill-down */ }
}

// Set the draft start to the current time (1-tap from the start-passed
// banner) — mirrors the compact TripDialerWidget's setStartDateToNow: writes
// startDate/startTime (+5 min so the trip isn't ALREADY past by the time it
// saves), keeps both draft keys in sync, fixes any past-start flags and
// refreshes the AT view.
function _setStartToNow() {
  if (typeof window === 'undefined') return;
  try {
    var now = new Date(Date.now() + 5 * 60 * 1000);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var nowIso = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + 'T' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    var timeStr = pad(now.getHours()) + ':' + pad(now.getMinutes());
    if (window.localStorage) {
      var draftKey = (typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : (window.AT_DRAFT_KEY || 'td_shell_designer_draft');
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
        if (draftKey !== 'td_shell_designer_draft') {
          window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(dObj));
        }
      }
    }
  } catch (_) {}
  try {
    if (typeof window.tdFixPastStart === 'function') window.tdFixPastStart();
  } catch (_) {}
  // Announce the same-tab draft write so the Trip Dialer widget, the Trip
  // Prep card and the Active Trip companion card all re-read the departure.
  // This replaces a call to `window.globalRefreshActiveTripView`, which is
  // defined nowhere in the tree (the guard was always false).
  try {
    if (typeof window !== 'undefined' && typeof window.tdAnnounceDraftSaved === 'function') {
      window.tdAnnounceDraftSaved({ source: 'trip-dialer-full-set-now', startDate: nowIso, startTime: timeStr });
    }
  } catch (_) {}
  try {
    if (typeof window.showToast === 'function') window.showToast(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.tripDialer.toast.startSetNow', 'Start time set to now ({time})', { time: timeStr })) || ('Start time set to now (' + timeStr + ')')).replace('{time}', String(timeStr || '')));
  } catch (_) {}
}

function mountTripDialerFull(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var locale = props.locale || detectLocale();
  var surface = props.surface || props.context || 'active';
  // Dashboard opens the app-level logic hub. Active Trip keeps the existing
  // mission/readiness inspector. The dashboard widget passes this explicitly;
  // the default remains active for legacy Active Trip callers.
  if (surface === 'dashboard') {
    return mountTripDialerDashboard(slotEl, props);
  }
  slotEl.innerHTML = applyI18n(TEMPLATE, locale);

  var draft = props.draft || _readDraft();
  var phase = detectPhase(draft);
  // Legacy full-panel mounts may omit the draft while lifecycle flags still
  // identify the completed/active mission. Only treat the state as prep when
  // no lifecycle flag is present; completed and active always win.
  if (!draft && phase === 'idle') {
    try {
      if (window.localStorage && window.localStorage.getItem('mission_completed_at')) phase = 'wrap';
      else if (window.localStorage && window.localStorage.getItem('mission_deployed_at')) phase = 'active';
      else phase = 'prep';
    } catch (_) { phase = 'prep'; }
  }
  // Start-time-passed (user request): the AT surface must be aware when the
  // trip's start datetime is in the past — the badge flags it, a warning
  // banner offers 1-tap Update Start / Set to Now, and the route pillar
  // counts as NOT done. Same parse the compact widget uses.
  var startPassed = _isStartPassed(draft);
  var gc = _readGearChecklist();
  var isGearDone = gc.total > 0 && gc.packed === gc.total;
  var shared = _sharedReadiness(draft, _fullWeatherData(draft), gc);
  // The shared model owns ONE thing on this mount: the prep `pct` the header
  // badge shows. It does NOT supply the radar box's per-pillar status any
  // more — its keys are the PREP pillars (route/weather/gear/pitch/sos) while
  // the box renders whatever rows THIS phase has, so keying one off the other
  // is how the box came to head a two-row milestone list with the prep ratio
  // (user report: the live box read "2 / 4" over two rows). Each row carries
  // its own verdict and the box counts the rows it renders (below).

  var rows = [];
  if (phase === 'idle') {
    rows.push({ icon: '🧭', title: _t(locale, 'dashboard.widget.tripDialerFull.idleTitle', 'No active trip'), desc: _t(locale, 'dashboard.widget.tripDialerFull.idleDesc', 'Open Trip Designer to start planning.'), done: false, na: false });
  } else if (phase === 'prep') {
    var weatherOn = _isPluginEnabled('weather');
    var gearOn = _isPluginEnabled('gearManager');
    var pitchOn = _isPluginEnabled('pitch');
    var hasRoute = !!(draft && (draft.origin || draft.destination));
    var wData = _fullWeatherData(draft);
    var wind = _fullPeakWind(wData);
    var hazNeedAck = _hazardsNeedAck();
    var contact = _readEmergencyContact();
    var hasSos = !!(contact.name || contact.phone);
    var routeDesc = startPassed
      ? _t(locale, 'dashboard.widget.tripDialerFull.routeDescPassed', 'Start date passed — update it to continue.')
      : hasRoute
        ? _t(locale, 'dashboard.widget.tripDialerFull.routeDescReady', 'Route ready with waypoints, elevation & campsites.')
        : _t(locale, 'dashboard.widget.tripDialerFull.routeDescMissing', 'Add an origin or destination.');
    rows.push({ icon: '🗺️', title: _t(locale, 'dashboard.widget.tripDialerFull.routeTitle', 'Route & Waypoint GPS Loaded'), desc: routeDesc, done: hasRoute && !startPassed, na: false, act: 'route' });
    rows.push({
      icon: '🌤️', title: _t(locale, 'dashboard.widget.tripDialerFull.weatherTitle', 'Atmospheric Departure Window'),
      desc: weatherOn
        ? (hazNeedAck
          ? _t(locale, 'dashboard.widget.tripDialerFull.weatherDescHazards', 'Serious hazards need review — confirm in the forecast.')
          : (wData
            ? _t(locale, 'dashboard.widget.tripDialerFull.weatherDescLoaded', 'Forecast loaded for your departure window.')
            : _t(locale, 'dashboard.widget.tripDialerFull.weatherDesc', 'Review the forecast for your planned departure hour.')))
        : _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.'),
      done: !!wData && !hazNeedAck, na: !weatherOn, act: 'weather'
    });
    rows.push({
      icon: '🎒', title: _t(locale, 'dashboard.widget.tripDialerFull.gearTitle', 'Gear Checklist & Pack Weight'),
      desc: gearOn
        ? (gc.total > 0
          ? _t(locale, 'dashboard.widget.tripDialerFull.gearDescPacked', gc.packed + '/' + gc.total + ' items packed', { packed: gc.packed, total: gc.total })
          : _t(locale, 'dashboard.widget.tripDialerFull.gearDescVerify', 'Verify all essential pack items'))
        : _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.'),
      done: isGearDone, na: !gearOn, act: 'gear'
    });
    rows.push({
      icon: '🏕️', title: _t(locale, 'dashboard.widget.tripDialerFull.pitchTitle', 'Campsite Pitch Guide & Wind Model'),
      desc: pitchOn
        ? (wind != null
          ? _t(locale, 'dashboard.widget.tripDialerFull.pitchDescWind', 'Wind {wind} km/h at camp — verify the pitch.', { wind: wind })
          : _t(locale, 'dashboard.widget.tripDialerFull.pitchDesc', 'Verify wind orientation and pitch quality score at camp.'))
        : _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.'),
      done: wind != null && wind <= 20, na: !pitchOn, act: 'pitch'
    });
    var crewStats = _readCrewStats();
    // Pet pluralisation comes from the dict — never hand-rolled Spanish
    // string math (audit 2026-09 D7).
    var petWord = function (count) {
      return count === 1
        ? _t(locale, 'dashboard.widget.tripDialerFull.crewPet', '{n} pet', { n: count })
        : _t(locale, 'dashboard.widget.tripDialerFull.crewPets', '{n} pets', { n: count });
    };
    // The crew roster (adventureTeam) and the emergency contact / SOS channel
    // (travelHelper) are TWO plugins, so they are two rows. They used to share
    // one "Crew & Emergency SOS Protocol" row that demanded an emergency
    // contact even with travelHelper switched off, and could never show the
    // "Plugin disabled — n/a." state for either owner (user report 2026-11).
    var crewOn = _isPluginEnabled('adventureTeam');
    var sosOn = _isPluginEnabled('travelHelper');
    var crewTotal = (crewStats.humans || 0) + (crewStats.pets || 0);
    var crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.radarCrewDescCrew',
      'Crew of {n} synced', { n: crewStats.humans });
    if (crewStats.humans > 1 && crewStats.pets > 0) {
      crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.radarCrewDescCrewPets',
        'Crew of {n} · {pets}',
        { n: crewStats.humans, pets: petWord(crewStats.pets) });
    } else if (crewStats.pets > 0) {
      crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.radarCrewDescPets',
        '{pets} on the trip', { pets: petWord(crewStats.pets) });
    }
    rows.push({
      icon: '👥', title: _t(locale, 'dashboard.widget.tripDialerFull.radarCrewTitle', 'Adventure Crew Ready'),
      desc: !crewOn
        ? _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.')
        : (crewTotal > 0
          ? crewDesc
          : _t(locale, 'dashboard.widget.tripDialerFull.radarCrewDescPending', 'Add crew members in Profile.')),
      done: crewOn && crewTotal > 0, na: !crewOn, act: 'crew'
    });
    rows.push({
      icon: '🆘', title: _t(locale, 'dashboard.widget.tripDialerFull.radarSosTitle', 'Emergency SOS Protocol'),
      desc: !sosOn
        ? _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.')
        : (hasSos
          ? _t(locale, 'dashboard.widget.tripDialerFull.radarSosDescReady', 'Emergency contact ready — call them from the SOS button.')
          : _t(locale, 'dashboard.widget.tripDialerFull.radarSosDescPending', 'No emergency contact set — configure one in Profile.')),
      done: sosOn && hasSos, na: !sosOn, act: 'sos'
    });
  } else if (phase === 'active') {
    var stops = _readTripStops(draft);
    var startWhen = _tripWhenLabel(draft && draft.startDate, locale);
    if (!stops.length) {
      // A deployed trip with no chain says exactly that and points at the
      // surface that can create one — the alternative was inventing a
      // "Trailhead → Camp" pair for a trip that has neither.
      rows.push({
        icon: '🧭',
        title: _t(locale, 'dashboard.widget.tripDialerFull.actNoChainTitle', 'No route chain recorded'),
        desc: _t(locale, 'dashboard.widget.tripDialerFull.actNoChain', 'Add an origin and stops in the Trip Designer to follow them here.'),
        done: false, act: 'route'
      });
    } else {
    rows.push({
      icon: '🥾',
      title: _t(locale, 'dashboard.widget.tripDialerFull.actTrailheadTitle', 'Trailhead Departure') + ' · ' + stops[0].label,
      desc: startWhen
        ? _t(locale, 'dashboard.widget.tripDialerFull.actTrailheadStarted', 'Departed {when} — on the trail.', { when: startWhen })
        : _t(locale, 'dashboard.widget.tripDialerFull.actTrailheadDesc', 'On the trail — no start time recorded.'),
      done: true, noCheck: true
    });
    // One sentence for every stop read as a placeholder, because it WAS the
    // same sentence for every stop: a row that says "progress tracked on the
    // trail navigator" tells the reader nothing about the row they are on. So
    // each row now states WHICH stop it is in the real chain — the trailhead
    // is stop 1 — which makes the list a readout of the chain rather than N
    // copies of one caption. Nothing is invented: the position comes from the
    // chain `_readTripStops` already resolved.
    for (var si = 1; si < stops.length; si++) {
      // The last stop in the chain IS the destination, so it wears the finish
      // mark instead of a generic waypoint one, and the copy states which stop
      // this is — the ONE sentence every row used to share was the reason the
      // list read as placeholder text.
      var isLast = si === stops.length - 1;
      rows.push({
        icon: isLast ? '🏁' : '⛰️',
        title: stops[si].label,
        desc: isLast
          ? _t(locale, 'dashboard.widget.tripDialerFull.actStopFinal', 'Destination · {i} of {n} in the route', { i: si + 1, n: stops.length })
          : _t(locale, 'dashboard.widget.tripDialerFull.actStopPos', 'Waypoint {i} of {n} · opens the trail navigator', { i: si + 1, n: stops.length }),
        done: false, act: 'map'
      });
    }
    }
  } else {
    rows.push({
      icon: '🎒', title: _t(locale, 'dashboard.widget.tripDialerFull.wrapGearTitle', 'Packed Gear Review'),
      desc: gc.total > 0
        ? _t(locale, 'dashboard.widget.tripDialerFull.wrapGearDesc', gc.packed + '/' + gc.total + ' items carried this trip', { packed: gc.packed, total: gc.total })
        : _t(locale, 'dashboard.widget.tripDialerFull.wrapGearNone', 'No gear checklist recorded.'),
      done: isGearDone, na: false, act: 'gear'
    });
    rows.push({
      icon: '📓', title: _t(locale, 'dashboard.widget.tripDialerFull.wrapJournalTitle', 'Trip Journal Sync'),
      desc: _t(locale, 'dashboard.widget.tripDialerFull.wrapJournalDesc', 'Journey data synchronized with lifetime stats.'),
      done: true, noCheck: true
    });
  }

  var sectionHead = _t(locale, 'dashboard.widget.tripDialerFull.secPrep', '🛡️ Pre-Trail Go / No-Go Radar');
  if (phase === 'active') sectionHead = _t(locale, 'dashboard.widget.tripDialerFull.secActive', '📍 Live Trail Milestones');
  else if (phase === 'wrap') sectionHead = _t(locale, 'dashboard.widget.tripDialerFull.secWrap', '⚖️ Dead-Weight Gear Review');

  var doneCount = 0, applicable = 0, itemsHtml = '';
  for (var ri = 0; ri < rows.length; ri++) {
    var row = rows[ri];
    if (row.na) {
      itemsHtml += '<div class="tp-full-item na">'
        + '<span class="tp-full-check" aria-hidden="true">–</span>'
        + '<div class="tp-full-row-main"><div class="tp-full-item-title">' + row.icon + ' ' + _esc(row.title) + '</div>'
        + '<div class="tp-full-item-desc">' + _esc(row.desc) + '</div></div></div>';
      continue;
    }
    applicable++;
    if (row.done) doneCount++;
    if (row.act && !row.done) {
      itemsHtml += '<button type="button" class="tp-full-item tp-full-item-act" data-tp-full-act="' + row.act + '" aria-label="' + _esc(_t(locale, 'dashboard.widget.tripDialerFull.fixAria', 'Fix: {title}', { title: row.title })) + '">'
        + '<span class="tp-full-check" aria-hidden="true"></span>'
        + '<span class="tp-full-row-main"><span class="tp-full-item-title">' + row.icon + ' ' + _esc(row.title) + '</span>'
        + '<span class="tp-full-item-desc">' + _esc(row.desc) + '</span></span>'
        + '<span class="tp-full-go" aria-hidden="true">→</span></button>';
    } else {
      itemsHtml += '<div class="tp-full-item' + (row.done ? ' done' : '') + '">'
        + (row.noCheck ? '' : '<span class="tp-full-check" aria-hidden="true">✓</span>')
        + '<div class="tp-full-row-main"><div class="tp-full-item-title">' + row.icon + ' ' + _esc(row.title) + '</div>'
        + '<div class="tp-full-item-desc">' + _esc(row.desc) + '</div></div></div>';
    }
  }

  var pct = shared.pct;
  // The counter is the tally the loop above already made over `rows` — the
  // milestones this box is heading. It used to be overwritten with the prep
  // readiness ratio, so an ACTIVE box titled "Live Trail Milestones" counted
  // route/weather/gear/pitch/sos instead of the trailhead and the stops under
  // it: the header described a list the reader was not looking at. One tally,
  // made over the rows this box rendered.
  // The pre-trail Go / No-Go radar is DASHBOARD-mode planning content (user
  // request 2026-11: "do not show this unless we are in the dashboard mode").
  // Once the shell is deployed the same checklist heads a live trip with plan
  // pillars (route, forecast, pack, pitch) — e.g. "Atmospheric Departure
  // Window … Forecast loaded for your departure window" beside a trip already
  // on the trail. Shell mode is the gate, not the phase: a deployed mission
  // whose start is still ahead correctly reads 'prep', and that is exactly the
  // case the user was looking at. The live milestones box (phase 'active') is
  // trail content and stays.
  var _shellModeNow = '';
  try {
    var _sm = (typeof window !== 'undefined') ? window.globalShellMode : null;
    if (_sm) {
      _shellModeNow = (typeof _sm.check === 'function')
        ? String(_sm.check() || '')
        : String(_sm.currentMode || '');
    }
  } catch (_) { _shellModeNow = ''; }
  var _onTrailShell = (_shellModeNow === 'deployed' || _shellModeNow === 'wrapped');
  var section1Html = (phase === 'prep' && _onTrailShell) ? '' : '<div class="tp-full-box highlight" data-box="radar">'
    + '<div class="tp-full-box-head"><span>' + sectionHead + '</span>'
    + '<span class="tp-mono">' + doneCount + ' / ' + applicable + '</span></div>'
    + '<div class="tp-full-list">' + itemsHtml + '</div></div>';

  // ── Section 2: Dashboard Foundation & Telemetry ──
  // EVERY card in this grid reports a plugin's data, so the card goes with the
  // plugin (user report 2026-11: a user who switched the Gear Closet off was
  // still shown "🎒 Gear Closet — 0 Items" wearing a warning dot, i.e. a gap to
  // act on for a surface they do not have). The readings come from the shared
  // descriptor, so no count is passed in here.
  var _teleGrid = _telemetryGridHtml(locale, { rules: true });
  var sectionDashboardHtml = _teleGrid
    ? '<div class="tp-full-box" data-box="telemetry">'
      + '<div class="tp-full-box-head"><span style="display:inline-flex;align-items:center;gap:6px;"><span class="tp-full-tab-ico" aria-hidden="true" style="color:#06b6d4"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><path d="M14 17.5h7M17.5 14v7"></path></svg></span>' + _esc(_t(locale, 'dashboard.widget.tripDialerFull.dashLogicHead', 'Foundation & Dashboard Telemetry')) + '</span></div>'
      + _teleGrid
      + '</div>'
    : '';

  // ── Section 3: advisor controls (restore dismissed) ──
  var dismissed = readDismissed();
  var section2Html = '<div class="tp-full-box" data-box="advisor">'
    + '<div class="tp-full-box-head"><span><span aria-hidden="true">' + _tdfI('svgSparkle', '💡') + '</span> ' + _t(locale, 'dashboard.widget.tripDialerFull.advisorHead', 'Proactive Advisor Controls') + '</span>'
    + (dismissed.length > 0
      ? '<button type="button" class="tp-full-restore" id="tp-full-restore">' + _t(locale, 'dashboard.widget.tripDialerFull.restore', 'Restore ({n})', { n: dismissed.length }) + '</button>'
      : '<span style="font-size:10px;color:var(--text-muted,#64748b);">' + _t(locale, 'dashboard.widget.tripDialerFull.advisorAuto', 'AUTO') + '</span>')
    + '</div>'
    + '<div class="tp-full-body-text">'
    + (dismissed.length > 0
      ? _t(locale, 'dashboard.widget.tripDialerFull.advisorDismissed', 'You have dismissed {n} suggestion(s). Click Restore to review them again.', { n: dismissed.length })
      : _t(locale, 'dashboard.widget.tripDialerFull.advisorRunning', 'All active rule engines are running. Suggestions adapt dynamically to live weather, gear checklist, and trip progress.'))
    + '</div></div>';

  // Start-passed warning banner (user request): when the trip start is in
  // the past, surface it as a prominent alert with 1-tap Update Date / Set
  // to Now actions (mirrors the compact widget's start_time_passed
  // suggestion). Rendered above the radar, always visible.
  var startPassedBanner = '';
  if (phase === 'prep' && startPassed) {
    startPassedBanner = '<div class="tp-full-box tp-full-start-passed" role="alert">'
      + '<div class="tp-full-box-head"><span>⏰ ' + _t(locale, 'dashboard.widget.tripDialerFull.startPassedHead', 'Departure Time Passed') + '</span></div>'
      + '<div class="tp-full-body-text">' + _t(locale, 'dashboard.widget.tripDialerFull.startPassedMsg', 'Your trip start is in the past. Update the start time to continue planning.') + '</div>'
      + '<div class="tp-full-sp-actions">'
      + '<button type="button" class="tp-full-sug-btn tp-full-sug-btn-ghost" id="tp-full-act-edit-date">🗓️ ' + _t(locale, 'dashboard.widget.tripDialerFull.actEditDate', 'Edit Date') + '</button>'
      + '<button type="button" class="tp-full-sug-btn tp-full-sug-btn-warn" id="tp-full-act-set-now">⚡ ' + _t(locale, 'dashboard.widget.tripDialerFull.actSetNow', 'Set to Now') + '</button>'
      + '</div>'
      + '</div>';
  }

  var bodyEl = slotEl.querySelector('#at-insp-trip-dialer-body');
  // A LIVE trip renders ONLY live trail content — the Foundation &
  // Dashboard Telemetry + Proactive Advisor boxes are pre-deploy planning
  // noise once the trip is on the trail (user request: "if we are in the
  // active trip we only should show active trip related tabs and content").
  // Pre-deploy (prep) and finished (wrap) keep them: the user still fills
  // closet/routes/favourites from the AT canvas before starting, and the
  // wrap review compares carried gear against the closet.
  if (bodyEl) bodyEl.innerHTML = startPassedBanner + section1Html + (phase === 'active' ? '' : sectionDashboardHtml + section2Html);

  // Start-passed banner actions: Edit Date → Trip Designer (same seam as the
  // route pillar drill-down); Set to Now → rewrite the draft start to the
  // current time (mirrors the compact widget's setStartDateToNow) and
  // refresh the panel + AT view.
  var editDateBtn = slotEl.querySelector('#tp-full-act-edit-date');
  if (editDateBtn) {
    editDateBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _runFullAction('route');
    });
  }
  var setNowBtn = slotEl.querySelector('#tp-full-act-set-now');
  if (setNowBtn) {
    setNowBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _setStartToNow();
      mountTripDialerFull(slotEl, props);
    });
  }

  var _startMs = _startAtMs(draft);
  var _tripStartsLater = _startMs != null && _startMs > Date.now();
  var _showOnTrail = phase === 'active' && (!_tripStartsLater || _startStampPresent());
  var badgeText = phase === 'prep'
    ? (startPassed
      ? _t(locale, 'dashboard.widget.tripDialerFull.startPassedBadge', '⏰ Start passed')
      : _t(locale, 'dashboard.widget.tripDialerFull.readyPct', pct + '% Ready', { pct: pct }))
    : (_showOnTrail
      ? _t(locale, 'dashboard.widget.tripDialerFull.onTrail', '🟢 On Trail')
      : (phase === 'wrap' || phase === 'complete'
        ? _t(locale, 'dashboard.widget.tripDialerFull.complete', '✅ Complete')
        : _t(locale, 'dashboard.widget.tripDialerFull.readyPct', pct + '% Ready', { pct: pct })));
  setBind(slotEl, 'at-insp-trip-dialer-surface', 'ACTIVE TRIP');
  setBind(slotEl, 'at-insp-trip-dialer-badge', badgeText);
  var badge = slotEl.querySelector('.tp-full-badge');
  if (badge && badge.classList) {
    if ((phase === 'prep' && pct < 100) || (phase === 'prep' && startPassed)) badge.classList.add('tp-badge-warn');
  }

  // Wire Tab Switches
  var tabs = slotEl.querySelectorAll('.tp-full-tab');
  for (var ti = 0; ti < tabs.length; ti++) {
    (function (tabEl) {
      tabEl.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var tabKey = tabEl.getAttribute('data-tab');
        for (var j = 0; j < tabs.length; j++) tabs[j].classList.toggle('active', tabs[j] === tabEl);
        var boxes = slotEl.querySelectorAll('.tp-full-box');
        for (var bi = 0; bi < boxes.length; bi++) {
          var bKey = boxes[bi].getAttribute('data-box');
          if (!tabKey || tabKey === 'all') {
            boxes[bi].style.display = 'flex';
          } else {
            boxes[bi].style.display = (bKey === tabKey || !bKey) ? 'flex' : 'none';
          }
        }
      });
    })(tabs[ti]);
  }

  // Wire the pillar drill-downs.
  var actRows = slotEl.querySelectorAll('.tp-full-item-act');
  for (var ai = 0; ai < actRows.length; ai++) {
    (function (rowEl) {
      rowEl.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var act = (typeof rowEl.getAttribute === 'function') ? rowEl.getAttribute('data-tp-full-act') : null;
        if (act) _runFullAction(act);
      });
    })(actRows[ai]);
  }

  // Wire the telemetry card actions (the ONE shared wiring — the dashboard host
  // calls the same function).
  _wireTelemetryCards(slotEl);

  var restoreBtn = slotEl.querySelector('#tp-full-restore');
  if (restoreBtn) {
    restoreBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      restoreAllSuggestions();
      mountTripDialerFull(slotEl, props);
    });
  }
}

// Dashboard health verdict. This returns only the draft; the header badge
// percentage is composed by mountTripDialerDashboard from the SAME readiness
// ratio its own Readiness & Gaps tab shows (`readiness.done/applicable`), so
// the header can never contradict the tab (audit 2026-09: these three were
// hardcoded 68% / 94% / 25% literals that always disagreed with the tab).
function _dashboardState() {
  return { draft: _readDraft() };
}

// Compose the dashboard header badge from the real readiness ratio. Returns
// { label, warn } so the caller can tint the chip without re-deriving state.
function _dashboardBadgeLabel(locale, draft, readiness) {
  var pct = (readiness && readiness.applicable > 0)
    ? Math.round((readiness.done / readiness.applicable) * 100) : 0;
  var label = draft
    ? _t(locale, 'dashboard.widget.tripDialerFull.badgeInProgress', '{pct}% In progress', { pct: pct })
    : (pct >= 100
      ? _t(locale, 'dashboard.widget.tripDialerFull.badgeDialed', '{pct}% Dialed', { pct: pct })
      : _t(locale, 'dashboard.widget.tripDialerFull.badgeSetup', '{pct}% Setup', { pct: pct }));
  return { label: label, warn: pct < 100 };
}

// The temporary Suggestion Debug tab (and its _dashboardDebugHtml /
// _dashboardSuggestionsForDebug helpers) was REMOVED per user request
// (2026-09): the Proactive Advisor is the real surface for suggestions.
function _dashboardAdvisorSuggestions(locale, draft) {
  // The dashboard widget owns the canonical rule engine; this widget just
  // calls the exposed builder (no duplicate rules maintained here). No
  // opts.all — the advisor is the real surface, so the spec §12.4
  // draft-collapse applies (only the draft card while a draft is active).
  try {
    if (typeof window.buildTripDialerDashboardSuggestions === 'function') {
      return window.buildTripDialerDashboardSuggestions(locale, draft).sugs || [];
    }
  } catch (_) {}
  return [];
}
function _tdfI(name, fallback) {
  var icons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
  return icons[name] || fallback || '';
}

function _dashboardTab(icon, label, tab, badge, active) {
  return '<button type="button" class="tp-full-tab' + (active ? ' active' : '') + '" data-dashboard-tab="' + tab + '" aria-selected="' + (active ? 'true' : 'false') + '">'
    + (icon ? '<span class="tp-full-tab-ico" aria-hidden="true">' + icon + '</span>' : '')
    + '<span>' + _esc(label) + '</span>'
    + (badge ? ' <span class="tp-mono">' + badge + '</span>' : '')
    + '</button>';
}

// ── Proactive Dashboard Advisor feed (trip_dialer_full_widget_mockup §2) ──
// Renders the dashboard widget's canonical rule-engine output as a real feed
// of dismissible suggestion cards (tag / heading / ✕ / body / actions). The
// rule engine lives in the compact TripDialerWidget (window.buildTripDialer-
// DashboardSuggestions); the full widget only renders + wires it — no
// duplicated rules, and (D13) no duplicated rule TABLE either: what a rule is
// called and what its button opens is asked of trip-dialer-facts.mjs, the one
// owner the compact dialer reads too. Dismissals use the same dashboard-only
// key (td_guide_dashboard_dismissed) the rule engine already reads, through
// the same accessors.

function _advisorTintClass(cls) {
  var c = String(cls || '');
  if (c.indexOf('red') !== -1) return ' tp-full-sug-red';
  if (c.indexOf('warn') !== -1) return ' tp-full-sug-warn';
  if (c.indexOf('succ') !== -1) return ' tp-full-sug-succ';
  if (c.indexOf('slate') !== -1) return ' tp-full-sug-slate';
  return '';
}

function _advisorMeta(sug) {
  // D13: the rule's tag/heading is asked of the one owner, not read out of a
  // private map. The tag stays English/mono like the mockup's code-style chips
  // (TRIP DRAFT, CELESTIAL, GEAR RADAR); only the heading is localized. A rule
  // with no entry in that table is a BUG, and `advisorMeta` flags it — the old
  // copy could not tell the difference and rendered the rule id uppercased,
  // which is what a reader sees as a deliberate label.
  var locale = detectLocale();
  return advisorMeta(sug.rule, function (key, fallback) {
    return _t(locale, key, fallback);
  });
}

function _dashboardAdvisorHtml(locale, draft) {
  var sugs = _dashboardAdvisorSuggestions(locale, draft);
  var dismissed = readDashboardDismissed();
  var visible = [];
  for (var i = 0; i < sugs.length; i++) {
    if (dismissed.indexOf(sugs[i].rule) === -1) visible.push(sugs[i]);
  }

  var headRight = dismissed.length > 0
    ? '<button type="button" class="tp-full-restore" id="tp-full-advisor-restore">' + _t(locale, 'dashboard.widget.tripDialerFull.restore', 'Restore ({n})', { n: dismissed.length }) + '</button>'
    : '<span style="font-size:10px;color:var(--text-muted,#64748b);">' + _t(locale, 'dashboard.widget.tripDialerFull.advisorAuto', 'AUTO') + '</span>';

  var body = '';
  if (!visible.length) {
    body = '<div class="tp-full-advisor-empty">'
      + (dismissed.length > 0
        ? _t(locale, 'dashboard.widget.tripDialerFull.advisorDismissed', 'You have dismissed {n} suggestion(s). Click Restore to review them again.', { n: dismissed.length })
        : _t(locale, 'dashboard.widget.tripDialerFull.advisorRunning', 'All active rule engines are running. Suggestions adapt dynamically to live weather, gear checklist, and trip progress.'))
      + '</div>';
  } else {
    body = '<div class="tp-full-advisor-feed">';
    for (var j = 0; j < visible.length; j++) {
      body += _advisorCardHtml(visible[j]);
    }
    body += '</div>';
  }

  return '<div class="tp-full-box" data-dashboard-view="advisor">'
    + '<div class="tp-full-box-head"><span><span aria-hidden="true">' + _tdfI('svgSparkle', '💡') + '</span> ' + _t(locale, 'dashboard.widget.tripDialerFull.advisorDashHead', 'Proactive Dashboard Advisor') + '</span>' + headRight + '</div>'
    + body
    + '</div>';
}

function _advisorActionIcon(label, rule) {
  var s = String(label || '') + ' ' + String(rule || '');
  if (/\bAdd Items\b|Check Gear|Review gear/i.test(s) || /actAddGear|gear_closet_empty/i.test(s)) return _tdfI('svgBox', '🎒');
  if (/\bImport\b/i.test(s) || /actImportGear/i.test(s)) return _tdfI('svgImport', '⬆️');
  if (/\bComplete Profile\b/i.test(s) || /profile_incomplete|actCompleteProfile/i.test(s)) return _tdfI('svgUser', '👤');
  if (/\bView Tips\b/i.test(s) || /tips_not_started|actViewTips/i.test(s)) return _tdfI('svgSparkle', '💡');
  if (/\bManage Plugins\b|Review Preferences/i.test(s) || /plugins_discover|actManagePlugins|actReviewAll/i.test(s)) return _tdfI('svgSettings', '⚙️');
  if (/\bUpgrade to Pro\b/i.test(s) || /actUpgradePro/i.test(s)) return _tdfI('svgTrophy', '👑');
  if (/\bResume Trip\b|\bPlan New Trip\b/i.test(s) || /draft_in_progress|all_set_ready/i.test(s)) return _tdfI('svgCompass', '🧭');
  if (/\bAdd Favourite\b/i.test(s) || /favourites_empty/i.test(s)) return _tdfI('svgStar', _tdfI('svgSparkle', '🌟'));
  if (/\bSave a Route\b|\bReview Route\b/i.test(s) || /no_saved_routes/i.test(s)) return _tdfI('svgMap', '🗺️');
  if (/\bView Achievements\b/i.test(s) || /achievements_unlocked/i.test(s)) return _tdfI('svgTrophy', '🏅');
  if (/\bSky Outlook\b/i.test(s) || /nearby_celestial_event|actCelestial|actSkyOutlook/i.test(s)) return _tdfI('svgTelescope', _tdfI('svgMoon', '🔭'));
  if (/\bView Active Trip\b/i.test(s) || /active_trip_inprogress/i.test(s)) return _tdfI('svgTarget', '🎯');
  if (/\bConnect API Key\b/i.test(s) || /api_key_missing/i.test(s)) return _tdfI('svgKey', _tdfI('svgSettings', '🔑'));
  if (/\bSet Home\b|\bChange Location\b/i.test(s) || /no_home_location|default_home_location/i.test(s)) return _tdfI('svgPin', '📍');
  if (/\bCustomize Look\b/i.test(s) || /appearance_personalize/i.test(s)) return _tdfI('svgPalette', _tdfI('svgSettings', '🎨'));
  if (/\bPlan in the Window\b/i.test(s) || /weather_planning_window/i.test(s)) return _tdfI('svgClock', '⏱️');
  if (/\bView Trip History\b/i.test(s) || /trip_history/i.test(s)) return _tdfI('svgBook', '📜');
  if (/\bShift\b|Pack All/i.test(s)) return _tdfI('svgBolt', _tdfI('svgSparkle', '⚡'));
  if (/\bReview Hazard\b/i.test(s)) return _tdfI('svgFlag', '🚩');
  if (/\bHydration\b|Resupply plan|Log 250 ml/i.test(s)) return _tdfI('svgCloudRain', '💧');
  if (/\bAdjust\b/i.test(s)) return _tdfI('svgRefresh', _tdfI('svgSettings', '🔄'));
  if (/\bView Insights\b/i.test(s)) return _tdfI('svgSearch', _tdfI('svgSparkle', '🔍'));
  if (/\bReview Notes\b|Add to My notes/i.test(s)) return _tdfI('svgNote', _tdfI('svgBook', '📝'));
  if (/\bPlan meals\b|Log a snack/i.test(s)) return _tdfI('svgMeal', '🍱');
  if (/\bShopping list\b/i.test(s)) return _tdfI('svgShoppingCart', _tdfI('svgBox', '🛒'));
  if (/\bBuild the kit\b/i.test(s)) return _tdfI('svgMedical', _tdfI('svgPlus', '🩹'));
  if (/\bCheck Pitch\b|Camp Pitch/i.test(s)) return _tdfI('svgCamp', '🏕️');
  if (/\bConfigure SOS\b/i.test(s)) return _tdfI('svgRadio', _tdfI('svgSignal', '📡'));
  if (/\bManage Crew\b/i.test(s)) return _tdfI('svgUser', '👥');
  if (/\bUpdate Start\b/i.test(s)) return _tdfI('svgClock', '⏰');
  if (/\bEdit Date\b/i.test(s)) return _tdfI('svgCalendar', '🗓️');
  if (/\bOpen Debrief\b/i.test(s)) return _tdfI('svgChart', _tdfI('svgTarget', '📊'));
  if (/\bJournal Entry\b/i.test(s)) return _tdfI('svgBook', '📓');
  if (/\bView Forecast\b/i.test(s)) return _tdfI('svgForecast', _tdfI('svgCloudSun', '🌤️'));
  return '';
}

function _advisorCardHtml(sug) {
  var meta = _advisorMeta(sug);
  var tag = meta.tag;
  var iconHtml = sug.icon ? ('<span aria-hidden="true">' + sug.icon + '</span> ') : '';
  var headingText = meta.heading || '';
  var bodyText = sug.html || '';
  var actions = '';
  var primaryCls = _advisorBtnClass(sug.actionCls);
  if (sug.actionLabel) {
    var aIco = _advisorActionIcon(sug.actionLabel, sug.rule);
    actions += '<button type="button" class="tp-full-sug-btn ' + primaryCls + '" data-tp-advisor-act="' + _esc(sug.rule) + '">' + (aIco ? '<span aria-hidden="true">' + aIco + '</span> ' : '') + _esc(sug.actionLabel) + '</button>';
  }
  if (sug.action2Label) {
    var a2Ico = _advisorActionIcon(sug.action2Label, sug.rule);
    actions += '<button type="button" class="tp-full-sug-btn tp-full-sug-btn-ghost" data-tp-advisor-act2="' + _esc(sug.rule) + '">' + (a2Ico ? '<span aria-hidden="true">' + a2Ico + '</span> ' : '') + _esc(sug.action2Label) + '</button>';
  }
  return '<div class="tp-full-sug' + _advisorTintClass(sug.cls) + '" data-tp-advisor-rule="' + _esc(sug.rule) + '">'
    + '<div class="tp-full-sug-top"><div class="tp-full-sug-title-row"><span class="tp-full-sug-tag">' + _esc(tag) + '</span><span class="tp-full-sug-heading">' + iconHtml + _esc(headingText) + '</span></div>'
    + '<button type="button" class="tp-full-sug-dismiss" data-tp-advisor-dismiss="' + _esc(sug.rule) + '" aria-label="' + _esc(_t(detectLocale(), 'dashboard.widget.tripDialerFull.dismissAria', 'Dismiss')) + '"><span aria-hidden="true">' + _tdfI('svgX', '✕') + '</span></button></div>'
    + '<div class="tp-full-sug-body">' + bodyText + '</div>'
    + (actions ? '<div class="tp-full-sug-actions">' + actions + '</div>' : '')
    + '</div>';
}

function _advisorBtnClass(cls) {
  var c = String(cls || '');
  if (c.indexOf('warn') !== -1) return 'tp-full-sug-btn-warn';
  if (c.indexOf('red') !== -1) return 'tp-full-sug-btn-red';
  if (c.indexOf('succ') !== -1) return 'tp-full-sug-btn-succ';
  if (c.indexOf('sec') !== -1 || c.indexOf('ghost') !== -1) return 'tp-full-sug-btn-ghost';
  return 'tp-full-sug-btn-primary';
}

// Dashboard advisor drill-down: routes the canonical action label to the same
// seams the compact widget's action wiring uses — through the ONE rule table
// both read (D13), rather than this file's own copy of it.
//
// That copy is what broke: it covered 13 of the 17 rules the engine emits, so
// `api_key_missing`, `appearance_personalize`, `more_items` and
// `profile_incomplete` fell off the end of this chain. The click still
// DISMISSED the card (the first line, before the chain), and then opened
// nothing — a silent, permanent loss of a suggestion the user could act on.
// It also had drifted for rules it DID cover: `nearby_celestial_event` opened
// only the condensed sky panel here while the compact widget escalated to the
// full view, and the secondary action of a two-button card routed to the same
// branch as the primary, so "Import" opened the closet.
function _runDashboardAdvisorAction(rule, slotEl, props, slot) {
  try {
    runDashboardAdvisorAction(rule, slot);
  } catch (_) { /* best-effort drill-down */ }
  mountTripDialerDashboard(slotEl, props);
}

// ── System Readiness & Data Gaps (trip_dialer_full_widget_mockup §Readiness) ──
// The mockup's Tab 2 is a real checklist of 5 data-gated foundations (Home
// / Gear Closet / Routes / Emergency SOS / Logic Rules) — each row reflects
// live app data, carries a check state, and drills into its resolving
// surface. Reuses the .tp-full-item row chrome from the active-trip radar.
// ── ONE telemetry grid for both dashboard surfaces ─────────────────────────
// The active view's "Foundation & Dashboard Telemetry" box and the dashboard
// logic view's "App Telemetry & Foundation" grid are the same facts rendered
// twice — and they had already drifted: Favourites wore 📍 in one and 🌟 in the
// other, and only one of them gated its cards on the owning plugin. One
// descriptor list plus one renderer, parameterised by the surface's own
// readings, so a card can never describe the same plugin two ways.
//
// Every card here reports a PLUGIN's data, so the card goes with the plugin;
// Home Base is core and is passed in by the surface that shows it.
function _telemetryCards(locale, opts) {
  opts = opts || {};
  var out = [];
  // The facts — icon, label, value, plugin gate — come from the ONE descriptor
  // in trip-dialer-facts.mjs, the same list the compact dialer's radar strip
  // renders. This grid keeps only its own chrome and its own secondary copy,
  // so the two surfaces can no longer describe the same fact two ways.
  var facts = readDashboardRadarFacts({
    t: function (key, fallback, vars) { return _t(locale, key, fallback, vars); },
    isPluginEnabled: _isPluginEnabled
  });
  var byKey = {};
  for (var fi = 0; fi < facts.length; fi++) byKey[facts[fi].key] = facts[fi];
  var card = function (key, act, subOf) {
    var f = byKey[key];
    // No fact means the owning plugin is off: the card goes with the plugin.
    if (!f) return;
    out.push({
      key: key,
      act: act,
      label: f.label,
      val: _esc(f.value),
      sub: subOf(f),
      warn: !f.ok
    });
  };
  if (opts.withHome) {
    card('home', 'home', function (f) {
      return f.ok
        ? _t(locale, 'dashboard.widget.tripDialerFull.teleHomeSet', 'Location configured')
        : _t(locale, 'dashboard.widget.tripDialerFull.teleHomeMissing', 'No base location');
    });
  }
  card('gear', 'closet', function (f) {
    return f.count > 0
      ? _t(locale, 'dashboard.widget.tripDialerFull.teleGearSynced', 'Catalog synced')
      : _t(locale, 'dashboard.widget.tripDialerFull.teleGearEmpty', 'Empty closet');
  });
  card('routes', 'routes', function (f) {
    return f.count > 0
      ? _t(locale, 'dashboard.widget.tripDialerFull.teleRoutesReady', 'Library ready')
      : _t(locale, 'dashboard.widget.tripDialerFull.teleRoutesNone', 'No routes saved');
  });
  card('favourites', 'favourites', function (f) {
    return f.count > 0
      ? _t(locale, 'dashboard.widget.tripDialerFull.teleFavsReady', 'Peaks & camps')
      : _t(locale, 'dashboard.widget.tripDialerFull.teleFavsNone', 'No saved pins');
  });
  if (opts.rules && _isPluginEnabled('gearManager')) {
    out.push({
      key: 'rules',
      act: 'rules',
      label: _t(locale, 'dashboard.widget.tripDialerFull.teleRules', 'Rules Engine'),
      val: _t(locale, 'dashboard.widget.tripDialerFull.teleRulesActive', 'Active'),
      sub: _t(locale, 'dashboard.widget.tripDialerFull.teleRulesTriggers', 'Real-time triggers'),
      warn: false,
      succ: true
    });
  }
  return out;
}

function _telemetryGridHtml(locale, opts) {
  var cards = _telemetryCards(locale, opts);
  if (!cards.length) return '';
  var iconFor = function (key) {
    var map = {
      home:       { c: '#38bdf8', s: '<svg viewBox="0 0 24 24"><path d="M3 10.5L12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>' },
      gear:       { c: '#a78bfa', s: '<svg viewBox="0 0 24 24"><path d="M9 5a3 3 0 0 1 6 0"/><rect x="4" y="6" width="16" height="14" rx="3"/><path d="M8 12h8"/></svg>' },
      routes:     { c: '#34d399', s: '<svg viewBox="0 0 24 24"><path d="M4 6h6a4 4 0 0 1 0 8H8a4 4 0 0 0 0 8h12"/><circle cx="4" cy="6" r="1.5"/><circle cx="20" cy="22" r="1.5"/></svg>' },
      favourites: { c: '#fbbf24', s: '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 18.3l-5.8 3.1 1.1-6.5L2.6 10.3l6.5-.9L12 3.5z"/></svg>' },
      rules:      { c: '#06b6d4', s: '<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 7a2 2 0 1 0 0 .01M8 17a2 2 0 1 0 0 .01"/></svg>' }
    };
    return map[key] || { c: '#94a3b8', s: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>' };
  };
  var html = '<div class="tp-full-telemetry-grid">';
  for (var i = 0; i < cards.length; i++) {
    var c = cards[i];
    var ico = iconFor(c.key);
    html += '<button type="button" class="tp-full-tele-card" data-tp-tele-act="' + c.act + '">'
      + '<div class="tp-full-tele-top"><span class="tp-full-tele-label"><span class="tp-full-tele-ico" style="color:' + ico.c + '" aria-hidden="true">' + ico.s + '</span>' + _esc(c.label) + '</span>'
      + '<span class="tp-full-tele-dot' + (c.warn ? ' warn' : '') + '"></span></div>'
      + '<div class="tp-full-tele-val"' + (c.succ ? ' style="color:var(--text-success,#34d399);"' : '') + '>' + c.val + '</div>'
      + '<div class="tp-full-tele-sub">' + _esc(c.sub) + '</div></button>';
  }
  return html + '</div>';
}

// Hydration & Nutrition readiness — the two facts the plan owns, read through
// the bridges that already serve them (never a second reader of the plan
// stores): the canonical water target and the planner's planned servings. An
// unreadable half is ZERO here on purpose: this row states what is planned, and
// "nothing read" is not a plan.
// The plan facts are owned by trip-dialer-facts.mjs (readHnpPlanSummary), so
// this widget and any other summarising surface cannot disagree about what the
// same trip plans to eat and drink.
function _readHnpReadiness(draft) {
  return readHnpPlanSummary(draft || {});
}

function _dashboardReadinessRows(locale, home, gear, routes, contact, draft) {
  var gearEnabled = _isPluginEnabled('gearManager');
  var routesEnabled = _isPluginEnabled('map');
  // Each of these foundations is OWNED by a plugin: the crew roster by
  // `adventureTeam`, the emergency contact by `travelHelper`, the rules engine by
  // `gearManager` and the meal/water plan by `hydrationNutrition`. With the owner
  // off the row is not a gap the user can fix — it is a surface they do not have
  // — so it renders as the same tappable Enable row the gear/routes rows use
  // instead of sitting on the checklist demanding an emergency contact from a
  // user who switched the plugin off (user report 2026-11).
  var crewEnabled = _isPluginEnabled('adventureTeam');
  var sosEnabled = _isPluginEnabled('travelHelper');
  var rulesEnabled = _isPluginEnabled('gearManager');
  var hnpEnabled = _isPluginEnabled('hydrationNutrition');
  // The forecast is its own plugin's data (user request 2026-11: "let's have
  // another entry … about the weather forecast as it is really useful").
  var weatherEnabled = _isPluginEnabled('weather');
  var hasSos = !!(contact.name || contact.phone);
  // Adventure crew / profile completion as a dashboard readiness row
  // (optional UX from TODO): the row is green when the profile has an
  // emergency contact AND crew members are synced (appDataStore or the
  // legacy crew_*_list keys). Tapping it opens Profile → Emergency (the
  // same 'crew' action the trip-level readiness row uses).
  var crewStats = _readCrewStats();
  var crewCount = (crewStats && typeof crewStats.humans === 'number')
    ? (crewStats.humans + (typeof crewStats.pets === 'number' ? crewStats.pets : 0)) : 0;
  // The emergency contact is a travelHelper capability, so this row — which is
  // owned by adventureTeam — may only require it while that plugin is on. It
  // used to require it unconditionally, which made the row permanently
  // unsatisfiable for a user who switched Emergency Contact off: a "Fix" line
  // asking for a field their Profile no longer shows (user report 2026-11).
  var crewDone = (!sosEnabled || hasSos) && crewCount > 0;
  // The HNP row states what the plan actually holds, in the plan's own units.
  var hnpInfo = _readHnpReadiness(draft);
  var hnpParts = [];
  if (hnpInfo.water > 0) hnpParts.push(_t(locale, 'dashboard.widget.tripDialerFull.readinessHnpWater', '{n} L water', { n: hnpInfo.water }));
  if (hnpInfo.meals > 0) hnpParts.push(_t(locale, 'dashboard.widget.tripDialerFull.readinessHnpMeals', '{n} servings planned', { n: hnpInfo.meals }));
  var hnpSummary = hnpParts.join(' \u00b7 ');
  var rowsOut = [
    { key: 'weather', icon: '🌤️', title: _t(locale, 'dashboard.widget.tripDialerFull.readinessWeather', 'Weather Forecast Ready'),
      desc: weatherEnabled
        ? _t(locale, 'dashboard.widget.tripDialerFull.readinessWeatherDescSet', 'Hourly forecast & departure window ready')
        : _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.'),
      // Setup completeness, like the rules row — not "a payload is cached":
      // an offline or not-yet-fetched forecast is not a user gap.
      done: weatherEnabled, na: !weatherEnabled },
    { key: 'home', icon: '📍', title: _t(locale, 'dashboard.widget.tripDialerFull.readinessHome', 'Home Location Configured'),
      desc: home
        ? _t(locale, 'dashboard.widget.tripDialerFull.readinessHomeDescSet', '{home} · base coordinates ready', { home: home })
        : _t(locale, 'dashboard.widget.tripDialerFull.readinessHomeDescMissing', 'No home location set'),
      done: !!home, na: false },
    { key: 'crew', icon: '👥', title: _t(locale, 'dashboard.widget.tripDialerFull.readinessCrew', 'Adventure Crew & Profile Ready'),
      desc: !crewEnabled
        ? _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.')
        : (crewDone
          ? (sosEnabled
            ? _t(locale, 'dashboard.widget.tripDialerFull.readinessCrewDescSet', '{n} crew synced · emergency contact ready', { n: crewCount })
            : _t(locale, 'dashboard.widget.tripDialerFull.readinessCrewDescSetNoSos', '{n} crew synced', { n: crewCount }))
          : (sosEnabled
            ? _t(locale, 'dashboard.widget.tripDialerFull.readinessCrewDescMissing', 'Add crew members and an emergency contact in Profile')
            : _t(locale, 'dashboard.widget.tripDialerFull.readinessCrewDescMissingNoSos', 'Add crew members in Profile'))),
      done: crewEnabled && crewDone, na: !crewEnabled },
    { key: 'gear', icon: '🎒', title: _t(locale, 'dashboard.widget.tripDialerFull.readinessGear', 'Gear Closet Initialized'),
      desc: gearEnabled
        ? (gear > 0
          ? _t(locale, 'dashboard.widget.tripDialerFull.readinessGearDescSet', '{n} catalog items', { n: gear })
          : _t(locale, 'dashboard.widget.tripDialerFull.readinessGearDescMissing', 'Empty closet — add or import gear'))
        : _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.'),
      done: gearEnabled && gear > 0, na: !gearEnabled },
    { key: 'routes', icon: '🗺️', title: _t(locale, 'dashboard.widget.tripDialerFull.readinessRoutes', 'Trail & Route Hub Active'),
      desc: routesEnabled
        ? (routes > 0
          ? _t(locale, 'dashboard.widget.tripDialerFull.readinessRoutesDescSet', '{n} saved routes', { n: routes })
          : _t(locale, 'dashboard.widget.tripDialerFull.readinessRoutesDescMissing', 'No saved routes yet'))
        : _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.'),
      done: routesEnabled && routes > 0, na: !routesEnabled },
    { key: 'sos', icon: '🆘', title: _t(locale, 'dashboard.widget.tripDialerFull.readinessSos', 'Emergency SOS Contact Set'),
      desc: !sosEnabled
        ? _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.')
        : (hasSos
          ? _t(locale, 'dashboard.widget.tripDialerFull.readinessSosDescSet', 'Emergency contact + satellite protocol ready')
          : _t(locale, 'dashboard.widget.tripDialerFull.readinessSosDescMissing', 'No emergency contact configured')),
      done: sosEnabled && hasSos, na: !sosEnabled },
    { key: 'rules', icon: '⚙️', title: _t(locale, 'dashboard.widget.tripDialerFull.readinessRules', 'Logic Rules Baseline Enabled'),
      desc: !rulesEnabled
        ? _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.')
        : _t(locale, 'dashboard.widget.tripDialerFull.readinessRulesDesc', 'Safety temperature thresholds & water alerts active'),
      done: rulesEnabled, na: !rulesEnabled },
    { key: 'hnp', icon: '💧', title: _t(locale, 'dashboard.widget.tripDialerFull.readinessHnp', 'Hydration & Nutrition Planned'),
      desc: !hnpEnabled
        ? _t(locale, 'dashboard.widget.tripDialerFull.pluginNa', 'Plugin disabled — n/a.')
        : (hnpSummary
          ? _t(locale, 'dashboard.widget.tripDialerFull.readinessHnpDescSet', '{summary} · plan ready', { summary: hnpSummary })
          : _t(locale, 'dashboard.widget.tripDialerFull.readinessHnpDescMissing', 'No water target or meals planned yet')),
      done: hnpEnabled && (hnpInfo.water > 0 || hnpInfo.meals > 0), na: !hnpEnabled }
  ];
  // Sorted by TITLE (user request): the checklist reads as a list of
  // foundations, not as the order this file happens to build them in.
  rowsOut.sort(function (a, b) {
    try { return String(a.title).localeCompare(String(b.title), locale); }
    catch (_) { return String(a.title) < String(b.title) ? -1 : 1; }
  });
  return rowsOut;
}

function _dashboardReadinessHtml(locale, rows) {
  var doneCount = 0, applicable = 0, items = '';
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r.na) {
      // Disabled-plugin readiness rows are TAPPABLE: they open the
      // Preferences modal on the Extensions section and flash the owning
      // plugin tile, so the user can re-enable it without hunting (user
      // request). The row keeps the muted na look but gains the dashed
      // amber border + Enable tag so it reads as actionable, not dead.
      items += '<button type="button" class="tp-full-item tp-full-item-act na" data-tp-readiness-na-act="' + r.key + '" aria-label="' + _esc(_t(locale, 'dashboard.widget.tripDialerFull.enableAria', 'Enable: {title} (opens Preferences)', { title: r.title })) + '">'
        + '<span class="tp-full-check" aria-hidden="true">–</span>'
        + '<span class="tp-full-row-main"><span class="tp-full-item-title">' + r.icon + ' ' + _esc(r.title) + '</span>'
        + '<span class="tp-full-item-desc">' + _esc(r.desc) + '</span>'
        + '<span class="tp-full-item-na-tag">' + _esc(_t(locale, 'dashboard.widget.tripDialerFull.enableTag', 'Do you want to enable it?')) + '</span></span>'
        + '<span class="tp-full-item-na-arrow" aria-hidden="true">→</span></button>';
      continue;
    }
    applicable++;
    if (r.done) doneCount++;
    var aria = r.done
      ? _esc(r.title)
      : _esc(_t(locale, 'dashboard.widget.tripDialerFull.fixAria', 'Fix: {title}', { title: r.title }));
    items += '<button type="button" class="tp-full-item tp-full-item-act' + (r.done ? ' done' : '') + '" data-tp-readiness-act="' + r.key + '" aria-label="' + aria + '">'
      + '<span class="tp-full-check" aria-hidden="true">' + (r.done ? '✓' : '') + '</span>'
      + '<span class="tp-full-row-main"><span class="tp-full-item-title">' + r.icon + ' ' + _esc(r.title) + '</span>'
      + '<span class="tp-full-item-desc">' + _esc(r.desc) + '</span></span>'
      + '<span class="tp-full-go" aria-hidden="true">→</span></button>';
  }
  return { items: items, done: doneCount, applicable: applicable };
}

// Knowledge & Achievements (mockup §Readiness tab): a defensive count + a few
// earned badge rows from the AchievementRepository seam (with a localStorage
// fallback), never fabricating a badge when the repository is absent.
//
// D15 (PR-SEP-10): both branches used to ask for `unlocked` / `completed` /
// `date` — three fields AchievementRepository never writes (its rows are
// `{ …, earned, earnedAt }`, `AchievementRepository.mjs:251-252`). So this
// telemetry reported "0 / 18 Badges" for every user in the app, and the
// dashboard's `achievements_unlocked` rule could never fire. Both branches now
// ask the ONE predicate in trip-dialer-facts.mjs, and the localStorage branch
// reads the cache through the same owner rather than a second raw read of
// `td_achievements` (which also retires its `Object.keys` fallback: the cache
// is an array, so that branch could only ever report a wrong total).
function _dashboardAchievementsHtml(locale) {
  var earned = 0, total = 0, earnedNames = [];
  var rows = null;
  try {
    if (typeof window !== 'undefined' && window.AchievementRepository) {
      var badges = null;
      if (typeof window.AchievementRepository.getAll === 'function') badges = window.AchievementRepository.getAll();
      if ((!badges || !badges.length) && typeof window.AchievementRepository.getDefinitions === 'function') badges = window.AchievementRepository.getDefinitions();
      if (Array.isArray(badges) && badges.length) rows = badges;
    }
  } catch (_) {}
  // The repository seam is the owner; the cached rows are its own output, so
  // the fallback reads exactly what the owner wrote.
  if (!rows) rows = readAchievements();
  if (rows.length) {
    total = rows.length;
    for (var i = 0; i < rows.length; i++) {
      var b = rows[i] || {};
      if (isBadgeEarned(b)) {
        earned++;
        earnedNames.push(String(b.name || b.title || 'Badge'));
      }
    }
  }
  var meta = total > 0
    ? _t(locale, 'dashboard.widget.tripDialerFull.achMeta', '{n} / {m} Badges', { n: earned, m: total })
    : _t(locale, 'dashboard.widget.tripDialerFull.achMetaNone', '— Badges');
  var body = '';
  if (earnedNames.length) {
    body = '<div class="tp-full-ach-list">';
    for (var e = 0; e < earnedNames.length; e++) {
      body += '<div class="tp-full-ach-row"><span>' + _esc(earnedNames[e]) + '</span>'
        + '<span class="tp-full-ach-val">' + _t(locale, 'dashboard.widget.tripDialerFull.achUnlocked', 'Unlocked 🏅') + '</span></div>';
    }
    body += '</div>';
  } else {
    body = '<div class="tp-full-body-text">' + _t(locale, 'dashboard.widget.tripDialerFull.achNone', 'No badges earned yet — complete trips to unlock.') + '</div>';
  }
  return '<div class="tp-full-box" data-dashboard-view="readiness"><div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripDialerFull.achHead', '💡 Knowledge &amp; Achievements') + '</span><span class="tp-mono">' + _esc(meta) + '</span></div>' + body + '</div>';
}

// Logic Rules (trip_dialer_full_widget_mockup §Logic Rules): a live list of
// the user's SAVED rules.
//
// WHERE THE COUNT COMES FROM. The owner already exists and is already
// allowlisted: the `getUserLogicRules` RPC (server/rpc/gear-logic.js —
// user-scoped, `z.tuple([])`, DTO-projected, `getUserLogicRules` in
// js/rpc-cache-policy.mjs). The tuner caches this panel used to read are NOT a
// source: the server's `getGearLogicHtml` render no longer emits
// `#glm-rules-data` (it returns a "Rules Engine Under Reconstruction"
// placeholder since the interactive table was removed), so those globals are
// either absent or `[]` — which is exactly how this box came to say
// "0 Active" to users who have rules. The cache is kept ONLY as the offline /
// no-API-seam fallback, and a cache that is present and non-empty is still
// shown (it is the same data, one render earlier).
function _fetchRuleList() {
  return new Promise(function (resolve) {
    var api = (typeof window !== 'undefined' && window.API) || null;
    if (!api || typeof api.rpc !== 'function') return resolve(null);
    var pending;
    try {
      pending = api.rpc('getUserLogicRules');
    } catch (_) { return resolve(null); }
    if (!pending || typeof pending.then !== 'function') return resolve(null);
    // `null` = "could not read it" (offline, no transport, malformed payload) —
    // never "there are none". The caller must not turn this into a zero.
    pending.then(function (data) { resolve(_ruleRowsFromDto(data)); }, function () { resolve(null); });
  });
}

// Map the RPC DTO onto the row shape the renderer draws, so the panel and the
// tuner's cache produce IDENTICAL markup (one row shape, two sources).
// A rule with `active === false` is a real, saved rule that is switched off:
// it is listed, carries the INACTIVE chip, and is NOT counted as active.
function _ruleRowsFromDto(data) {
  var out = [];
  if (!data || typeof data !== 'object') return out;
  var add = function (rows, kind) {
    if (!Array.isArray(rows)) return;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i] || {};
      var temp = r.temp || '';
      var activity = r.activity || '';
      var loadout = r.loadout || '';
      out.push({
        icon: kind === 'sleep' ? '🛏️' : '🧥',
        name: kind === 'sleep'
          ? 'Sleep · ' + (temp || 'any temp')
          : (activity || 'Activity') + (temp ? ' · ' + temp : ''),
        trigger: kind === 'sleep'
          ? 'IF ' + (temp || 'any temp') + ' → ' + (loadout || 'comfort') + ' sleep system'
          : 'IF ' + (temp || 'any temp') + ' AND ' + (activity || 'activity') + ' → ' + (loadout || 'standard') + ' loadout',
        active: r.active !== false,
        triggered: false,
      });
    }
  };
  add(data.clothing, 'clothing');
  add(data.sleep, 'sleep');
  return out;
}

function _activeRuleCount(list) {
  var n = 0;
  for (var i = 0; i < list.length; i++) if (list[i].active !== false) n++;
  return n;
}

function _cachedRuleList() {
  if (typeof window === 'undefined') return [];
  var out = [];
  try {
    var logic = window.cachedLogicRules;
    if (Array.isArray(logic)) {
      for (var i = 0; i < logic.length; i++) {
        var r = logic[i] || {};
        out.push({
          icon: '🧥',
          name: (r.activity || 'Activity') + (r.temp ? ' · ' + r.temp : ''),
          trigger: 'IF ' + (r.temp || 'any temp') + ' AND ' + (r.activity || 'activity') + ' → ' + (r.loadout || 'standard') + ' loadout',
          active: true,
          triggered: !!r.override
        });
      }
    }
  } catch (_) {}
  try {
    var sleep = window.cachedSleepRules;
    if (Array.isArray(sleep)) {
      for (var j = 0; j < sleep.length; j++) {
        var s = sleep[j] || {};
        out.push({
          icon: '🛏️',
          name: 'Sleep · ' + (s.temp || 'any temp'),
          trigger: 'IF ' + (s.temp || 'any temp') + ' → ' + (s.loadout || 'comfort') + ' sleep system',
          active: true,
          triggered: !!s.override
        });
      }
    }
  } catch (_) {}
  return out;
}

// `state`: 'loading' (the count is still being read — a fact we do not have
// yet), 'unavailable' (the read failed / there is no transport — again NOT a
// zero), or undefined (loaded; `rules` is the real list). The badge is the whole
// point of this box, so it must never state a number the widget has not read:
// the old code collapsed all three cases into "0 Active" and told users with
// rules they had none.
function _dashboardRulesHtml(locale, rules, state) {
  var list = rules || _cachedRuleList();
  var meta;
  var body = '';
  if (state === 'loading') {
    meta = _t(locale, 'dashboard.widget.tripDialerFull.rulesLoading', '…');
    body = '<div class="tp-full-body-text">' + _t(locale, 'dashboard.widget.tripDialerFull.rulesLoadingBody', 'Reading your saved rules…') + '</div>';
  } else if (state === 'unavailable') {
    meta = _t(locale, 'dashboard.widget.tripDialerFull.rulesUnavailable', '—');
    body = '<div class="tp-full-body-text">' + _t(locale, 'dashboard.widget.tripDialerFull.rulesUnavailableBody', "Couldn't read your saved rules — open the configurator to review them.") + '</div>';
  } else {
    // The count is the ACTIVE rules: a saved rule with `active === false` is
    // switched off, so counting it would answer a different question than the
    // box's own head ("Active Automations & Triggers").
    var active = _activeRuleCount(list);
    meta = active
      ? _t(locale, 'dashboard.widget.tripDialerFull.rulesActive', '{n} Active', { n: active })
      : _t(locale, 'dashboard.widget.tripDialerFull.rulesNoneActive', '0 Active');
    if (!list.length) {
      body = '<div class="tp-full-body-text">' + _t(locale, 'dashboard.widget.tripDialerFull.rulesNone', 'Open the Logic Rules configurator to load and review your automation rules.') + '</div>';
    } else {
      body = '<div class="tp-full-rule-list">';
      var shown = Math.min(list.length, 6);
      for (var i = 0; i < shown; i++) {
        var r = list[i];
        var off = r.active === false;
        var label = r.triggered ? 'TRIGGERED' : (off ? 'INACTIVE' : 'ACTIVE');
        body += '<div class="tp-full-rule-card"><div class="tp-full-rule-info"><span class="tp-full-rule-icon" aria-hidden="true">' + r.icon + '</span>'
          + '<div class="tp-full-rule-text"><span class="tp-full-rule-name">' + _esc(r.name) + '</span>'
          + '<span class="tp-full-rule-trigger">' + _esc(r.trigger) + '</span></div></div>'
          + '<span class="tp-full-rule-status' + (r.triggered ? ' triggered' : (off ? ' inactive' : '')) + '">' + label + '</span></div>';
      }
      body += '</div>';
    }
  }
  return '<div class="tp-full-box" data-dashboard-view="rules">'
    + '<div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripDialerFull.rulesHead', '⚡ Active Automations & Triggers') + '</span><span class="tp-mono">' + meta + '</span></div>'
    + body
    + '<button type="button" class="tp-full-sug-btn tp-full-sug-btn-ghost tp-full-rules-open" data-tp-rules-open>' + _t(locale, 'dashboard.widget.tripDialerFull.rulesOpen', '⚙️ Open Full Logic Rules Configurator') + '</button>'
    + '</div>';
}

function _wireDashboardRules(slotEl) {
  if (!slotEl) return;
  var btn = slotEl.querySelector('[data-tp-rules-open]');
  if (btn) {
    btn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _runDashboardAction('rules');
    });
  }
}

// THE Logic Rules surface — one seam, three call sites (the advisor rules
// card, the Direct Actions grid, the readiness checklist).
//
// All three used to call `globalRightInspector.mountPanel('logicrules')`, and
// that id is registered NOWHERE: `index-shell.html` registers 30+ panels and
// 'logicrules' is not one of them, so the mount was a silent no-op and the
// button did nothing at all. It is the same bug the Home Base case next to it
// already carries a comment about ('location' was unregistered and did
// nothing) — an id invented at the call site instead of read off the registry.
//
// They were then repointed at `globalOpenGearConfigurationDirect`, the
// fullscreen shared modal `smc-pack-optimizer`. THAT modal is now GONE: the
// RPC behind it fetched the clothing/sleep rules and then discarded them,
// returning a hardcoded "Rules Engine Under Reconstruction" placeholder, so the
// best it could ever show was a notice that it was being rebuilt. The
// `logic-tuner` fragment behind it, the server RPC and its client cache-policy
// entry are all removed with it, and its own action layer had already recorded
// that `loadGearLogicManager` "no longer works (logic-manager-root doesn't
// exist in the new panel architecture)". The Gear Optimizer already IS the
// gear-logic surface (user request: "remove this ... we have already the gear
// optimizer"), so all three call sites now open THAT.

// The seam itself stays, because a dead tap target with no diagnostic is the
// failure this function was written to end: the three callers (the quick-launch
// "Rules Engine" tile, the dashboard readiness row and the dashboard action
// grid) now land on the Gear Optimizer, and a genuinely missing opener still
// reports itself instead of reading as "nothing happened".
function _openLogicRules() {
  if (typeof window === 'undefined') return false;
  // `gear-optimizer` is the registered panel id (index-shell registry; the same
  // id the Rail panel list carries), not one invented at this call site.
  if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
    try { if (window.globalRightInspector.mountPanel('gear-optimizer')) return true; } catch (err) {
      console.error('[TripDialer] Gear Optimizer panel mount threw:', err);
    }
  }
  if (typeof window.globalShowPanel === 'function') {
    try { window.globalShowPanel('gear-optimizer'); return true; } catch (err) {
      console.error('[TripDialer] Gear Optimizer panel open threw:', err);
    }
  }
  console.warn('[TripDialer] Gear Optimizer could not be opened — no inspector or panel seam available.');
  if (typeof window.globalShowToast === 'function') {
    window.globalShowToast((window.globalT&&window.globalT('toast.tripDialer.gearOptimizerUnavailable','Gear Optimizer could not be opened. Please reload the page.'))||'Gear Optimizer could not be opened. Please reload the page.', 'error');
  }
  return false;
}

// 1-tap drill-down for the Trip Dialer's dashboard surfaces. Reuses the same
// seams as the advisor rules + telemetry cards — no duplicated navigation.
//
// The Direct Dashboard Actions grid (mockup §Quick Launch — New Trip Plan /
// Import GPX Route / Manage Closet / Rules Engine) was REMOVED: it restated
// four entry points the surrounding surfaces already own, so the panel had
// two routes to the same destination. This function stays because the Logic
// Rules box (`data-tp-rules-open`) and the readiness checklist still drill
// through it — a grid that vanished must not take its seam with it.
function _runDashboardAction(act) {
  if (typeof window === 'undefined') return;
  // A grid tile that reaches nothing is a dead tap target: no error, no
  // navigation, and the user is left guessing. This was the Logic Rules bug
  // (an invented panel id) and the Import bug below (a global that is only
  // ever READ, never defined). So a branch that cannot open anything says so
  // instead of falling off the end of the function in silence.
  var opened = false;
  try {
    if (act === 'new-trip') {
      if (typeof document !== 'undefined') {
        var btn = document.getElementById('at-btn-back-designer');
        if (btn && typeof btn.click === 'function') { btn.click(); return; }
      }
      window.__tdEditActivePending = true;
      // `globalShellMode.set('designing')` is the real seam ('designing' is a
      // declared VALID_MODE). The old `globalReturnToDesigner` fallback is
      // GONE: it is read in three places and defined in none — it could never
      // have run, and a branch that cannot fire is what let the dead Logic
      // Rules id hide in plain sight beside it.
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
        opened = true;
      }
    } else if (act === 'import') {
      // The GPX route importer is `_importRoute` INSIDE the Map panel (its
      // More → Import route action); there is no standalone "open the GPX
      // picker" global, and MapPanel's public contract has no imperative
      // trigger for it. So the tile opens the surface that owns it.
      //
      // What it used to call was `window.globalOpenImportDialog`, which is
      // never defined anywhere — the only `globalOpenImportDialog` in the
      // codebase is a METHOD on `window.globalBucketActions` (the favourites
      // list's own CSV/JSON import), so the `typeof` guard was false and the
      // tile did nothing. It also wanted the wrong thing: the tile says GPX,
      // that method imports favourites CSV/JSON.
      //
      // `'Map'` → panel id `map` via `globalOpenWidgetFullPanel`'s own map,
      // which is registered, and the tile is already gated on the `map`
      // plugin — so the gate and the target finally agree.
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        opened = window.globalOpenWidgetFullPanel('Map') !== false;
      } else if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('map');
        opened = true;
      }
    } else if (act === 'closet') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        opened = window.globalOpenWidgetFullPanel('GearCloset') !== false;
      } else if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('gearcloset');
        opened = true;
      }
    } else if (act === 'rules') {
      opened = _openLogicRules();
    }
  } catch (err) {
    console.error('[TripDialer] dashboard action failed (' + act + '):', err);
    opened = false;
  }
  if (!opened) {
    console.warn('[TripDialer] dashboard action "' + act + '" could not open its surface.');
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast((window.globalT&&window.globalT('toast.tripDialer.actionUnavailable','That action is not available right now. Please try again.'))||'That action is not available right now. Please try again.', 'error');
    }
  }
}

// Readiness checklist drill-down: each foundation row opens its resolving
// surface (location picker / GearCloset / Saved Routes / Profile → emergency
// / Logic Rules). Mirrors the advisor + telemetry seams.
function _runReadinessAction(key) {
  if (typeof window === 'undefined') return;
  try {
    if (key === 'home') {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('set-location'); } catch (_) {}
      } else if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('set-location');
      }
    } else if (key === 'gear') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('GearCloset');
      else if (typeof window.globalShowPanel === 'function') window.globalShowPanel('gearcloset');
    } else if (key === 'routes') {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('saved-routes');
      else if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('SavedRoutes');
    } else if (key === 'sos') {
      // Open the Emergency Contact editor as a SUB-PANEL over the current
      // sheet (the Trip Dialer), not by replacing the whole inspector with
      // the Profile panel (user request: closing the emergency panel used to
      // dismiss the trip dialer sheet underneath). ProfilePanel.openEmergency-
      // Editor opens the exact same form without mounting a base panel, so
      // the trip dialer stays mounted below and closing the sub-panel
      // returns to it. Falls back to the old profile-mount path when the
      // seam isn't loaded.
      if (window.ProfilePanel && typeof window.ProfilePanel.openEmergencyEditor === 'function') {
        try {
          window.ProfilePanel.openEmergencyEditor();
          return;
        } catch (_) {}
      }
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { if (window.globalRightInspector.mountPanel('profile', { section: 'emergency' })) return; } catch (_) {}
      }
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Profile');
    } else if (key === 'crew') {
      // The crew ROSTER editor (CrewPanel), not the emergency-contact form:
      // the row states a crew gap, so its Fix must land where a member is
      // added (user request 2026-11).
      if (_openCrewPanel()) return;
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { if (window.globalRightInspector.mountPanel('profile')) return; } catch (_) {}
      }
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Profile');
    } else if (key === 'rules') {
      _openLogicRules();
    } else if (key === 'hnp') {
      // The Hydration & Nutrition planner is the surface this row summarises —
      // its own inspector panel first, then the widget's full panel (the route
      // every other HNP entry point uses).
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        // …on the MEAL planner stage. The panel's active stage is sticky for the
        // session, so a bare mount lands on whatever the last visit left behind
        // (Shop, Log) rather than the plan this row summarises.
        try { if (window.globalRightInspector.mountPanel('hydration-and-nutrition', { tab: 'plan' })) return; } catch (_) {}
      }
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('HydrationTracker');
    }
  } catch (_) { /* best-effort drill-down */ }
}

// Disabled-plugin readiness row → Preferences modal on the Extensions
// section, flashing the owning plugin tile so the user can re-enable it
// without hunting (user request). Uses the same canonical seam as the
// advisor 'plugins_discover' rule; the flash reuses the PreferencesPanel's
// existing .plugin-jump-flash affordance on [data-plugin-card].
function _runReadinessNaAction(key) {
  if (typeof window === 'undefined') return;
  var pluginId = key === 'gear' ? 'gearManager'
    : key === 'routes' ? 'map'
      : key === 'crew' ? 'adventureTeam'
        : key === 'sos' ? 'travelHelper'
          : key === 'rules' ? 'gearManager'
            : key === 'hnp' ? 'hydrationNutrition' : null;
  try {
    if (typeof window.globalOpenPreferencesModal === 'function') {
      window.globalOpenPreferencesModal('plugins');
    } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('preferences', { section: 'plugins' });
    } else if (typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('preferences');
    }
  } catch (_) { /* best-effort */ }
  // Flash the matching plugin tile once the Preferences modal mounts
  // (it renders async). Best-effort; the flash is cosmetic only.
  if (!pluginId || typeof document === 'undefined' || typeof setTimeout !== 'function') return;
  try {
    setTimeout(function () {
      var tile = document.querySelector('[data-plugin-card="' + pluginId + '"]');
      if (!tile) return;
      if (typeof tile.scrollIntoView === 'function') {
        try { tile.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
      }
      if (tile.classList) {
        tile.classList.add('plugin-jump-flash');
        setTimeout(function () {
          try { tile.classList.remove('plugin-jump-flash'); } catch (_) {}
        }, 2200);
      }
    }, 160);
  } catch (_) { /* best-effort */ }
}

function _wireDashboardReadiness(slotEl) {
  if (!slotEl) return;
  var rows = slotEl.querySelectorAll('[data-tp-readiness-act]');
  for (var i = 0; i < rows.length; i++) (function (b) {
    b.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _runReadinessAction(b.getAttribute('data-tp-readiness-act'));
    });
  })(rows[i]);
  var naRows = slotEl.querySelectorAll('[data-tp-readiness-na-act]');
  for (var j = 0; j < naRows.length; j++) (function (b) {
    b.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _runReadinessNaAction(b.getAttribute('data-tp-readiness-na-act'));
    });
  })(naRows[j]);
}

function _wireDashboardAdvisor(slotEl, props) {
  if (!slotEl) return;
  var dismissBtns = slotEl.querySelectorAll('[data-tp-advisor-dismiss]');
  for (var i = 0; i < dismissBtns.length; i++) (function (b) {
    b.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      dismissDashboardSuggestionId(b.getAttribute('data-tp-advisor-dismiss'));
      mountTripDialerDashboard(slotEl, props);
    });
  })(dismissBtns[i]);
  var actBtns = slotEl.querySelectorAll('[data-tp-advisor-act]');
  for (var a = 0; a < actBtns.length; a++) (function (b) {
    b.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _runDashboardAdvisorAction(b.getAttribute('data-tp-advisor-act'), slotEl, props);
    });
  })(actBtns[a]);
  var act2Btns = slotEl.querySelectorAll('[data-tp-advisor-act2]');
  for (var a2 = 0; a2 < act2Btns.length; a2++) (function (b) {
    b.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _runDashboardAdvisorAction(b.getAttribute('data-tp-advisor-act2'), slotEl, props, 'secondary');
    });
  })(act2Btns[a2]);
  var restore = slotEl.querySelector('#tp-full-advisor-restore');
  if (restore) {
    restore.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      restoreAllDashboardSuggestions();
      mountTripDialerDashboard(slotEl, props);
    });
  }
}

function mountTripDialerDashboard(slotEl, props) {
  var locale = props.locale || detectLocale();
  var state = _dashboardState();
  var draft = state.draft;
  // The home label is the store's answer, not this file's. It used to read the
  // raw `user_location_name` key, which is one of the four private copies
  // AGENTS.md §8 retired: with reverse-geocoding unresolved the key holds a
  // coordinate pair, so this card printed `38.9838, -3.9305` under a "📍 Home
  // Base" label (user: this "shoudl match" the radar block, which reads the
  // store). `homeLabel()` has the three branches this needs — `''` when no home
  // is set (so the "Not Set" copy below stays truthful), the resolved name, and
  // the caller's localized word for a nameless home, because the store holds no
  // copy of its own. Fails OPEN to `''` without the bridge: this is telemetry,
  // and a missing store must not print a raw key.
  var home = '';
  try {
    var _homeStore = window.globalLocationStore;
    if (_homeStore && typeof _homeStore.homeLabel === 'function') {
      home = String(_homeStore.homeLabel({ fallback: _t(locale, 'location.home.label', 'Home') }) || '').trim();
    }
  } catch (_) {}
  var gearEnabled = _isPluginEnabled('gearManager');
  var routesEnabled = _isPluginEnabled('map');
  var gear = gearEnabled ? _readGearClosetCount() : 0;
  var routes = routesEnabled ? _readSavedRoutesCount() : 0;
  slotEl.innerHTML = applyI18n(TEMPLATE, locale);
  var tabs = slotEl.querySelector('[data-bind="tp-full-tabs"]');
  var body = slotEl.querySelector('#at-insp-trip-dialer-body');
  if (!tabs || !body) return;

  var dashboardHtml = '<div class="tp-full-box highlight" data-dashboard-view="logic">'
    + '<div class="tp-full-box-head"><span style="display:inline-flex;align-items:center;gap:6px;"><span class="tp-full-tab-ico" aria-hidden="true" style="color:#06b6d4"><svg viewBox="0 0 24 24"><path d="M4.5 16.5c-1.5 0-2.7-1.2-2.7-2.7s1.2-2.7 2.7-2.7c.4-2.3 2.4-4.1 4.8-4.1 1.5 0 2.9.7 3.8 1.8.5-.3 1.1-.4 1.7-.4 1.9 0 3.5 1.4 3.8 3.2 1.6.1 2.9 1.4 2.9 3 0 1.7-1.3 3-3 3H4.5z"/><path d="M8 20l2-2M12 20l2-2M16 20l2-2"/></svg></span>' + _esc(_t(locale, 'dashboard.widget.tripDialerFull.teleHead', 'App Telemetry & Foundation')) + '</span></div>'
    + _telemetryGridHtml(locale, { withHome: true })
    + '</div>'
    + _dashboardAdvisorHtml(locale, draft);
  var contact = _readEmergencyContact();
  // Order the readiness checklist by enabled: active (non-n/a) foundations
  // first, disabled-plugin rows pushed to the bottom so the actionable state
  // reads top-down (user request).
  var readinessRows = _dashboardReadinessRows(locale, home, gear, routes, contact, draft);
  readinessRows = readinessRows.filter(function (r) { return !r.na; }).concat(readinessRows.filter(function (r) { return r.na; }));
  var readiness = _dashboardReadinessHtml(locale, readinessRows);
  var readinessHtml = '<div class="tp-full-box highlight" data-dashboard-view="readiness"><div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripDialerFull.readinessHead', '🛡️ System Readiness & Data Gaps') + '</span><span class="tp-mono">' + readiness.done + ' / ' + readiness.applicable + '</span></div><div class="tp-full-list">' + readiness.items + '</div></div>';
  // Knowledge & Achievements is an achievements-plugin surface — hidden when
  // the plugin is off (user request).
  var achHtml = _isPluginEnabled('achievements') ? _dashboardAchievementsHtml(locale) : '';
  // Logic Rules is a gearManager (Gear Optimizer) surface — its tab + box
  // only exist when the plugin is enabled (user request).
  var rulesOn = _isPluginEnabled('gearManager');
  // `props.rules` is the owner's answer, handed back by the async repaint below;
  // `props.rulesFailed` is a read that could not happen at all — which is NOT
  // the same as an answer of zero, and must not be phrased as one.
  var rulesFromOwner = (props && Array.isArray(props.rules)) ? props.rules : null;
  var rulesFailed = !!(props && props.rulesFailed);
  var rulesList = rulesOn ? (rulesFromOwner || _cachedRuleList()) : [];
  // First paint uses the cache when it has something (the tuner may have run
  // in this session); otherwise the count is genuinely unknown, so the box
  // says "…" until the owner's answer lands. Never "0" by default.
  var rulesLoaded = rulesOn && (rulesFromOwner !== null || rulesList.length > 0);
  var rulesState = rulesFailed ? 'unavailable'
    : (rulesLoaded ? undefined : 'loading');
  // Rules tab/box removed from the dashboard widget UI.
  var rulesHtml = '';
  // The tab badge and the box head must state the SAME thing about the same
  // count, so both read one `rulesState`. (Checking `loaded` before `failed`
  // made the failed branch unreachable: a failed read leaves the list empty,
  // so the tab would say "…" while the head said "—" — two statements of one
  // unknown in one card.)
  var rulesBadge = function (list, state) {
    if (state === 'unavailable') return _t(locale, 'dashboard.widget.tripDialerFull.rulesUnavailable', '—');
    if (state === 'loading') return _t(locale, 'dashboard.widget.tripDialerFull.rulesLoading', '…');
    var n = _activeRuleCount(list);
    return n ? _t(locale, 'dashboard.widget.tripDialerFull.rulesActive', '{n} Active', { n: n }) : _t(locale, 'dashboard.widget.tripDialerFull.rulesNoneActive', '0 Active');
  };
  var _tabIcoLogic = '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><path d="M14 17.5h7M17.5 14v7"></path></svg>';
  var _tabIcoReady = '<svg viewBox="0 0 24 24"><path d="M12 3l7 3v5c0 5-3 7.5-7 10-4-2.5-7-5-7-10V6l7-3z"></path><path d="M9 12l2 2 4-4"></path></svg>';
  tabs.innerHTML = _dashboardTab(_tabIcoLogic, _t(locale, 'dashboard.widget.tripDialerFull.tabLogic', 'Dashboard Logic'), 'logic', draft ? '1' : '4', true)
    + _dashboardTab(_tabIcoReady, _t(locale, 'dashboard.widget.tripDialerFull.tabReadiness', 'Readiness & Gaps'), 'readiness', readiness.done + '/' + readiness.applicable, false);
  // The Active Mission tab is a DEPLOYED-phase surface. This is the dashboard
  // mount, where there is no mission to show, so the tab is not offered (user
  // report 2026-11: "don't show the active mission tab if we are in dashboard
  // mode"). The AT inspector reaches the navigator through its own mount.
  body.innerHTML = dashboardHtml + readinessHtml + achHtml + rulesHtml;
  // The badge reports the real readiness ratio shown in the Readiness & Gaps
  // tab, never a fabricated constant.
  var badgeState = _dashboardBadgeLabel(locale, draft, readiness);
  setBind(slotEl, 'tp-full-title', _t(locale, 'dashboard.widget.tripDialerDash.title', 'Trip Dialer'));
  setBind(slotEl, 'at-insp-trip-dialer-surface', 'DASHBOARD');
  setBind(slotEl, 'at-insp-trip-dialer-badge', badgeState.label);
  var badge = slotEl.querySelector('.tp-full-badge');
  if (badge && badge.classList && badgeState.warn) badge.classList.add('tp-badge-warn');
  var showDashboard = function (tab) {
    // Remembered so the async rules repaint can put the user back on the tab
    // they were reading instead of bouncing them to the default one.
    slotEl.__tpActiveDashboardTab = tab;
    var views = slotEl.querySelectorAll('[data-dashboard-view]');
    for (var i = 0; i < views.length; i++) views[i].style.display = (tab === 'logic' && ['logic','advisor'].indexOf(views[i].getAttribute('data-dashboard-view')) !== -1) || views[i].getAttribute('data-dashboard-view') === tab ? 'flex' : 'none';
    if (tab === 'active') mountTripDialerFull(slotEl, Object.assign({}, props, { surface: 'active' }));
  };
  var dashboardTabs = slotEl.querySelectorAll('[data-dashboard-tab]');
  for (var i = 0; i < dashboardTabs.length; i++) (function (tabEl) { tabEl.addEventListener('click', function () { var tab = tabEl.getAttribute('data-dashboard-tab'); if (tab === 'active') return showDashboard(tab); for (var j = 0; j < dashboardTabs.length; j++) dashboardTabs[j].classList.toggle('active', dashboardTabs[j] === tabEl); showDashboard(tab); }); })(dashboardTabs[i]);
  // The header health badge doubles as a shortcut: tapping it jumps to the
  // Readiness & Gaps tab so "how do I complete the rest?" is one tap away
  // (user request). Keyboard-operable (role=button + Enter/Space).
  if (badge) {
    try {
      badge.setAttribute('role', 'button');
      badge.setAttribute('tabindex', '0');
      badge.setAttribute('aria-label', _t(locale, 'dashboard.widget.tripDialerFull.badgeReadinessAria', 'Open readiness & gaps'));
    } catch (_) {}
    badge.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      for (var k = 0; k < dashboardTabs.length; k++) dashboardTabs[k].classList.toggle('active', dashboardTabs[k].getAttribute('data-dashboard-tab') === 'readiness');
      showDashboard('readiness');
    });
    badge.addEventListener('keydown', function (ev) {
      if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
        if (ev.preventDefault) ev.preventDefault();
        for (var m = 0; m < dashboardTabs.length; m++) dashboardTabs[m].classList.toggle('active', dashboardTabs[m].getAttribute('data-dashboard-tab') === 'readiness');
        showDashboard('readiness');
      }
    });
  }
  showDashboard('logic');
  _wireDashboardAdvisor(slotEl, props);
  _wireDashboardReadiness(slotEl);
  // The telemetry grid is part of THIS host too — without this the Home Base /
  // Gear Closet cards showed a hand and did nothing.
  _wireTelemetryCards(slotEl);

  // The rule count is read from its owner (getUserLogicRules) and lands AFTER
  // first paint, so the box repaints once the answer arrives. It repaints by
  // re-running this mount with the answer in `props.rules` — not by patching
  // one node: every listener in this panel is attached by this mount, so a
  // second pass rebuilds AND re-wires the whole dashboard coherently, where a
  // targeted node swap would leave the replaced box's button unwired. The
  // `props.rules` hand-off is what stops the fetch from looping.
  // The token guards a late answer landing after the panel was remounted or
  // closed (`isConnected` is false once the inspector drops the slot).
  // Gate on "the owner has not answered yet": `rulesLoaded` alone is not enough,
  // because a FAILED read leaves the list empty and would send this back to the
  // network forever (fetch → repaint → fetch → …).
  if (rulesOn && !rulesLoaded && !rulesFailed) {
    var rulesToken = slotEl._tpRulesToken = (slotEl._tpRulesToken || 0) + 1;
    var keepTab = slotEl.__tpActiveDashboardTab;
    _fetchRuleList().then(function (rows) {
      if (!slotEl || slotEl._tpRulesToken !== rulesToken) return;
      if (slotEl.isConnected === false) return;
      if (rows === null && _cachedRuleList().length) {
        // Offline with a warm cache: that cache is real data, so the first paint
        // already told the truth — repainting would only replace it with "—".
        return;
      }
      var next = rows === null
        ? Object.assign({}, props, { rulesFailed: true })
        : Object.assign({}, props, { rules: rows });
      mountTripDialerDashboard(slotEl, next);
      if (keepTab && keepTab !== 'logic' && slotEl.querySelector) {
        var tabBtn = slotEl.querySelector('[data-dashboard-tab="' + keepTab + '"]');
        if (tabBtn && tabBtn.click) tabBtn.click();
      }
    });
  }
}

function unmountTripDialerFull(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  window.TripDialerFullTemplate = TEMPLATE;
  window.mountTripDialerFull = mountTripDialerFull;
  window.mountTripDialerDashboard = mountTripDialerDashboard;
  // Standalone fallback ONLY: the compact TripDialerWidget owns the canonical
  // rule engine (window.buildTripDialerDashboardSuggestions) and loads before
  // this module in index-shell.html — overwriting it with this empty stub
  // would starve the advisor feed + Debug tab in the real app (audit 2026-08).
  // The debug seam already guards on typeof, so a missing stub is safe too.
  if (typeof window.buildTripDialerDashboardSuggestions !== 'function') {
    window.buildTripDialerDashboardSuggestions = function (locale, draft) {
      return { sugs: [], total: 0 };
    };
  }
  window.unmountTripDialerFull = unmountTripDialerFull;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('TripDialerFull', { mount: mountTripDialerFull, unmount: unmountTripDialerFull });
  }
}

export { TEMPLATE, mountTripDialerFull, unmountTripDialerFull };
