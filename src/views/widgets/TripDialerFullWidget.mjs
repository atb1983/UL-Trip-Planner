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

var FULL_CSS = ''
  + '.tp-full-panel{display:flex;flex-direction:column;gap:12px;padding:14px 16px;font-family:Inter,sans-serif;color:var(--text-primary,#f8fafc);background:var(--card-glass,rgba(13,20,36,0.85));backdrop-filter:blur(20px);border-radius:var(--radius-lg,16px);border:1px solid var(--border-subtle,rgba(255,255,255,0.08))}'
  + '.tp-full-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--border-medium,rgba(255,255,255,0.12))}'
  + '.tp-full-title{font-family:Sora,sans-serif;font-size:15px;font-weight:850;color:#fff;display:flex;align-items:center;gap:8px;letter-spacing:-0.2px}'
  + '.tp-full-badge{font-family:JetBrains Mono,monospace;font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;padding:3px 9px;border-radius:99px;background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.35);color:var(--text-success,#34d399);display:inline-flex;align-items:center;gap:4px}'
  + '.tp-full-badge.tp-badge-warn{background:rgba(245,158,11,0.15);border-color:rgba(245,158,11,0.35);color:var(--text-warning,#fbbf24)}'
  + '.tp-full-badges{display:flex;align-items:center;gap:6px;flex-shrink:0}'
  + '.tp-full-surface{font-family:JetBrains Mono,monospace;font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;padding:3px 8px;border-radius:99px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);color:var(--accent-cyan,#22d3ee);white-space:nowrap}'
  + '.tp-full-tabs{display:flex;align-items:center;gap:6px;border-bottom:1px solid var(--border-subtle,rgba(255,255,255,0.08));padding-bottom:6px;margin-bottom:4px;overflow-x:auto}'
  // Tab + restore are <button>s — neutralize the legacy unscoped _forms.css
  // leak (`input, select, button { width:100%; padding:20px; margin-top:10px }
  // ` and `button { margin-top:25px }`) the same way .tp-full-tele-card does
  // (AGENTS.md §5.2 / user report: tp-full-tab + tp-full-restore were pushed
  // downwards). width:auto/margin:0/box-sizing keep them in-flow.
  + '.tp-full-tab{background:transparent;border:none;border-bottom:2px solid transparent;color:var(--text-secondary,#94a3b8);font-family:Sora,sans-serif;font-size:11.5px;font-weight:700;padding:6px 4px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;transition:all 0.15s ease;width:auto;margin:0;box-sizing:border-box}'
  + '.tp-full-tab:hover{color:#fff}'
  + '.tp-full-tab.active{color:var(--accent-cyan,#22d3ee);border-bottom-color:var(--accent,#06b6d4)}'
  + '.tp-full-box{background:rgba(255,255,255,0.025);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-md,12px);padding:12px 14px;display:flex;flex-direction:column;gap:10px;margin-bottom:12px}'
  + '.tp-full-box.highlight{border-color:rgba(6,182,212,0.3);background:linear-gradient(145deg,rgba(6,182,212,0.05) 0%,rgba(0,0,0,0.3) 100%)}'
  + '.tp-full-box-head{font-family:Sora,sans-serif;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.7px;color:var(--accent-cyan,#22d3ee);display:flex;align-items:center;justify-content:space-between;gap:8px}'
  + '.tp-full-box-head .tp-mono{font-family:JetBrains Mono,monospace;font-size:10px;color:var(--accent-cyan,#22d3ee);letter-spacing:0;display:inline-flex;align-items:center;gap:5px}'
  // Live-data dot: a real circle (not a text glyph) so it stays perfectly
  // centered against the mono label regardless of font metrics (user
  // request: the ● was off-center).
  + '.tp-live-dot{width:6px;height:6px;border-radius:50%;background:var(--success,#10b981);box-shadow:0 0 5px rgba(16,185,129,0.5);flex-shrink:0}'
  + '.tp-live-live{color:var(--accent-cyan,#22d3ee)}'
  + '.tp-live-muted{color:var(--text-muted,#64748b);font-weight:700}'
  + '.tp-full-telemetry-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}'
  + '.tp-full-tele-card{background:rgba(0,0,0,0.35);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));border-radius:var(--radius-sm,8px);padding:8px 10px;display:flex;flex-direction:column;gap:2px;cursor:pointer;transition:all 0.15s ease;text-align:left;font-family:inherit;color:inherit;margin:0}'
  + '.tp-full-tele-card:hover{background:rgba(255,255,255,0.06);border-color:var(--border-medium,rgba(255,255,255,0.18));transform:translateY(-1px)}'
  + '.tp-full-tele-top{display:flex;align-items:center;justify-content:space-between;gap:4px}'
  + '.tp-full-tele-label{font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:4px}'
  + '.tp-full-tele-dot{width:6px;height:6px;border-radius:50%;background:var(--success,#10b981);box-shadow:0 0 5px rgba(16,185,129,0.4)}'
  + '.tp-full-tele-dot.warn{background:var(--warning,#f59e0b);box-shadow:0 0 5px rgba(245,158,11,0.4)}'
  + '.tp-full-tele-val{font-family:Sora,sans-serif;font-size:13px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tp-full-tele-sub{font-size:9.5px;color:var(--text-muted,#64748b);font-family:JetBrains Mono,monospace}'
  + '.tp-full-list{display:flex;flex-direction:column;gap:7px}'
  + '.tp-full-item{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:var(--radius-sm,8px);background:rgba(0,0,0,0.25);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));transition:border-color 0.15s ease}'
  + '.tp-full-item.na{opacity:.95;border-style:dashed;border-color:rgba(245,158,11,0.45);background:rgba(245,158,11,0.07)}'
  + '.tp-full-item-act{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:var(--radius-sm,8px);background:rgba(0,0,0,0.25);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));width:100%;box-sizing:border-box;text-align:left;font-family:inherit;color:inherit;cursor:pointer;transition:border-color 0.15s ease;margin:0}'
  + '.tp-full-item-act:hover{border-color:var(--accent,#06b6d4);background:rgba(255,255,255,0.04)}'
  + '.tp-full-item-act:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-item-act.na{cursor:pointer}'
  + '.tp-full-item-act.na:hover{border-color:var(--warning,#f59e0b);background:rgba(245,158,11,0.12)}'
  + '.tp-full-item-act.na:focus-visible{outline:2px solid var(--warning,#f59e0b);outline-offset:2px}'
  + '.tp-full-item-na-tag{font-family:JetBrains Mono,monospace;font-size:8px;font-weight:800;letter-spacing:0.4px;color:var(--text-warning,#fbbf24);border:1px solid rgba(245,158,11,0.4);border-radius:99px;padding:2px 6px;margin-top:4px;display:inline-block;align-self:flex-start;max-width:100%;line-height:1.4}'
  + '.tp-full-item-na-arrow{margin-left:auto;align-self:center;color:var(--text-warning,#fbbf24);font-size:12px;flex-shrink:0}'
  + '.tp-full-row-main{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}'
  + '.tp-full-go{flex-shrink:0;font-size:12px;color:var(--accent-cyan,#22d3ee);align-self:center;margin-left:4px}'
  + '.tp-full-check{width:16px;height:16px;border-radius:4px;border:1.5px solid var(--border-strong,rgba(255,255,255,0.25));display:inline-flex;align-items:center;justify-content:center;font-size:9.5px;font-weight:800;color:transparent;flex-shrink:0;margin-top:1px;background:transparent;font-family:inherit}'
  + '.tp-full-item.done .tp-full-check{background:var(--success,#10b981);border-color:var(--text-success,#34d399);color:#000}'
  + '.tp-full-item-title{font-size:11.5px;font-weight:700;color:#fff}'
  + '.tp-full-item-desc{font-size:10.5px;color:var(--text-secondary,#94a3b8);margin-top:1px;line-height:1.35}'
  + '.tp-full-restore{background:transparent;border:none;color:var(--accent-cyan,#22d3ee);font-family:inherit;font-size:10.5px;font-weight:800;cursor:pointer;padding:2px 4px;border-radius:4px;width:auto;margin:0;box-sizing:border-box}'
  + '.tp-full-restore:hover{text-decoration:underline}'
  + '.tp-full-restore:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-body-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;display:flex;flex-direction:column;gap:4px}'
  // Start-passed warning banner (user request): a prominent amber alert when
  // the trip start datetime is in the past — 1-tap Edit Date / Set to Now.
  // Buttons reuse .tp-full-sug-btn chrome (which already neutralizes the
  // legacy _forms.css button leak with width:auto/margin:0).
  + '.tp-full-start-passed{border-color:rgba(245,158,11,0.4);background:linear-gradient(145deg,rgba(245,158,11,0.10) 0%,rgba(0,0,0,0.3) 100%)}'
  + '.tp-full-start-passed .tp-full-box-head{color:var(--text-warning,#fbbf24)}'
  + '.tp-full-sp-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}'
  // Proactive Dashboard Advisor suggestion cards (trip_dialer_full_widget_mockup
  // §SECTION 2): tag chip + heading + dismiss + body + 1/2 action buttons. Tint
  // follows the rule's severity (warn/red/succ/slate); the base card is cyan.
  + '.tp-full-sug{background:linear-gradient(135deg,rgba(6,182,212,0.08) 0%,rgba(0,0,0,0.35) 100%);border:1px solid rgba(6,182,212,0.3);border-left:3px solid rgba(6,182,212,0.85);border-radius:var(--radius-sm,8px);padding:10px 12px;display:flex;flex-direction:column;gap:7px}'
  + '.tp-full-sug-warn{background:linear-gradient(135deg,rgba(245,158,11,0.08) 0%,rgba(0,0,0,0.35) 100%);border-color:rgba(245,158,11,0.3);border-left-color:rgba(251,191,36,0.9)}'
  + '.tp-full-sug-succ{background:linear-gradient(135deg,rgba(16,185,129,0.08) 0%,rgba(0,0,0,0.35) 100%);border-color:rgba(16,185,129,0.3);border-left-color:rgba(52,211,153,0.9)}'
  + '.tp-full-sug-red{background:linear-gradient(135deg,rgba(239,68,68,0.08) 0%,rgba(0,0,0,0.35) 100%);border-color:rgba(239,68,68,0.3);border-left-color:rgba(248,113,113,0.9)}'
  + '.tp-full-sug-slate{background:linear-gradient(135deg,rgba(100,116,139,0.08) 0%,rgba(0,0,0,0.35) 100%);border-color:rgba(100,116,139,0.3);border-left-color:rgba(148,163,184,0.9)}'
  + '.tp-full-sug-top{display:flex;align-items:center;justify-content:space-between;gap:8px}'
  + '.tp-full-sug-title-row{display:flex;align-items:center;gap:6px;flex:1;min-width:0}'
  + '.tp-full-sug-tag{font-family:JetBrains Mono,monospace;font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.4px;padding:1px 6px;border-radius:4px;background:rgba(6,182,212,0.18);color:var(--accent-cyan,#22d3ee);border:1px solid rgba(6,182,212,0.35);white-space:nowrap}'
  + '.tp-full-sug-warn .tp-full-sug-tag{background:rgba(245,158,11,0.18);color:var(--text-warning,#fbbf24);border-color:rgba(245,158,11,0.35)}'
  + '.tp-full-sug-red .tp-full-sug-tag{background:rgba(239,68,68,0.18);color:var(--text-critical,#f87171);border-color:rgba(239,68,68,0.35)}'
  + '.tp-full-sug-succ .tp-full-sug-tag{background:rgba(16,185,129,0.18);color:var(--text-success,#34d399);border-color:rgba(16,185,129,0.35)}'
  + '.tp-full-sug-slate .tp-full-sug-tag{background:rgba(100,116,139,0.18);color:var(--text-secondary,#94a3b8);border-color:rgba(100,116,139,0.35)}'
  + '.tp-full-sug-heading{font-size:11.5px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tp-full-sug-body{font-size:11.5px;color:var(--text-secondary,#94a3b8);line-height:1.4}'
  + '.tp-full-sug-body strong{color:var(--text-primary,#f8fafc);font-weight:600}'
  + '.tp-full-sug-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:2px}'
  // width:auto/margin:0/box-sizing neutralize the legacy _forms.css button leak.
  + '.tp-full-sug-btn{font-family:Sora,sans-serif;font-size:11px;font-weight:800;padding:5px 12px;border-radius:99px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;border:none;transition:all 0.15s ease;white-space:nowrap;width:auto;margin:0;box-sizing:border-box}'
  + '.tp-full-sug-btn-primary{background:linear-gradient(135deg,var(--accent,#06b6d4),#3b82f6);color:#fff;box-shadow:0 3px 12px rgba(6,182,212,0.35)}'
  + '.tp-full-sug-btn-primary:hover{transform:translateY(-1px);box-shadow:0 5px 16px rgba(6,182,212,0.5)}'
  + '.tp-full-sug-btn-warn{background:linear-gradient(135deg,var(--warning,#f59e0b),#d97706);color:#fff;box-shadow:0 3px 12px rgba(245,158,11,0.35)}'
  + '.tp-full-sug-btn-warn:hover{transform:translateY(-1px);box-shadow:0 5px 16px rgba(245,158,11,0.5)}'
  + '.tp-full-sug-btn-red{background:linear-gradient(135deg,#ef4444,#b91c1c);color:#fff;box-shadow:0 3px 12px rgba(239,68,68,0.35)}'
  + '.tp-full-sug-btn-red:hover{transform:translateY(-1px);box-shadow:0 5px 16px rgba(239,68,68,0.55)}'
  + '.tp-full-sug-btn-succ{background:linear-gradient(135deg,var(--success,#10b981),#059669);color:#fff;box-shadow:0 3px 12px rgba(16,185,129,0.35)}'
  + '.tp-full-sug-btn-succ:hover{transform:translateY(-1px);box-shadow:0 5px 16px rgba(16,185,129,0.5)}'
  + '.tp-full-sug-btn-ghost{background:rgba(255,255,255,0.06);border:1px solid var(--border-medium,rgba(255,255,255,0.15));color:var(--text-secondary,#cbd5e1)}'
  + '.tp-full-sug-btn-ghost:hover{background:rgba(255,255,255,0.12);color:#fff}'
  + '.tp-full-sug-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.tp-full-sug-dismiss{background:transparent;border:none;color:var(--text-muted,#64748b);cursor:pointer;font-size:12px;padding:2px 4px;border-radius:4px;width:auto;margin:0;box-sizing:border-box;flex-shrink:0;line-height:1;font-family:inherit}'
  + '.tp-full-sug-dismiss:hover{color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.08)}'
  + '.tp-full-sug-dismiss:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  // Active Automations & Triggers rule cards (mockup §Logic Rules tab).
  + '.tp-full-rule-list{display:flex;flex-direction:column;gap:8px}'
  + '.tp-full-rule-card{background:rgba(0,0,0,0.35);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);padding:8px 10px;display:flex;align-items:center;justify-content:space-between;gap:10px}'
  + '.tp-full-rule-info{display:flex;align-items:center;gap:8px;min-width:0}'
  + '.tp-full-rule-icon{font-size:15px;flex-shrink:0}'
  + '.tp-full-rule-text{display:flex;flex-direction:column;gap:1px;min-width:0}'
  + '.tp-full-rule-name{font-size:11.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.tp-full-rule-trigger{font-size:10px;font-family:JetBrains Mono,monospace;color:var(--text-muted,#64748b)}'
  + '.tp-full-rule-status{font-family:JetBrains Mono,monospace;font-size:9.5px;font-weight:800;padding:2px 7px;border-radius:99px;text-transform:uppercase;white-space:nowrap;background:rgba(16,185,129,0.15);color:var(--text-success,#34d399);border:1px solid rgba(16,185,129,0.35)}'
  + '.tp-full-rule-status.triggered{background:rgba(245,158,11,0.15);color:var(--text-warning,#fbbf24);border:1px solid rgba(245,158,11,0.35)}'
  + '.tp-full-rules-open{width:100%;justify-content:center;margin-top:4px}'
  // Knowledge & Achievements rows (mockup §Readiness tab): name + state.
  + '.tp-full-ach-list{display:flex;flex-direction:column;gap:8px}'
  + '.tp-full-ach-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;color:var(--text-secondary,#94a3b8)}'
  + '.tp-full-ach-val{color:var(--text-success,#34d399);font-weight:700;font-family:JetBrains Mono,monospace;font-size:10px;white-space:nowrap}'
  + '.tp-full-ach-progress{color:var(--accent-cyan,#22d3ee);font-weight:700;font-family:JetBrains Mono,monospace;font-size:10px;white-space:nowrap}'
  + '.tp-full-advisor-feed{display:flex;flex-direction:column;gap:8px}'
  // Direct Dashboard Actions (mockup §Quick Launch): 2×2 ghost-button grid.
  + '.tp-full-action-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}'
  + '.tp-full-action-grid .tp-full-sug-btn{width:100%;justify-content:center}'
  + '.tp-full-advisor-empty{padding:12px;background:rgba(0,0,0,0.25);border:1px dashed var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);font-size:11.5px;color:var(--text-muted,#64748b);text-align:center}'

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

function detectPhase(draft) {
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = window.atDeriveTripState();
      if (st === 'active') return 'active';
      if (st === 'complete') return 'wrap';
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined') {
      if (window.isMissionCompleted === true ||
          (window.localStorage && window.localStorage.getItem('mission_completed_at'))) return 'wrap';
      if (window.isMissionLocked === true ||
          (window.localStorage && window.localStorage.getItem('mission_deployed_at'))) return 'active';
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

function _readEmergencyContact() {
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

function _readTripStops(draft) {
  var out = [];
  if (!draft) return [{ label: 'Trailhead', done: true }, { label: 'Camp', done: false }];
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
  if (out.length < 2) {
    out = [{ label: 'Trailhead', done: true }, { label: destination || 'Camp', done: false }];
  }
  return out;
}

function _dismissedList() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    var raw = window.localStorage.getItem('td_guide_dismissed_suggestions');
    if (!raw) return [];
    var list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (_) { return []; }
}

function _restoreDismissed() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try { window.localStorage.removeItem('td_guide_dismissed_suggestions'); } catch (_) {}
}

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
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getGearCount === 'function') {
      var c = window.appDataStore.getGearCount();
      if (typeof c === 'number') return c;
    }
  } catch (_) {}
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

function _readSavedRoutesCount() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_saved_routes')
        || window.localStorage.getItem('saved_routes_list')
        || window.localStorage.getItem('saved_routes');
      if (raw) {
        var p = JSON.parse(raw);
        if (Array.isArray(p)) return p.length;
        if (p && typeof p === 'object') return Object.keys(p).length;
      }
    }
  } catch (_) {}
  return 0;
}

function _readFavouritesCount() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_favourite_places')
        || window.localStorage.getItem('saved_favorite_places')
        || window.localStorage.getItem('favourite_locations')
        || window.localStorage.getItem('favourites');
      if (raw) {
        var p = JSON.parse(raw);
        if (Array.isArray(p)) return p.length;
        if (p && typeof p === 'object') return Object.keys(p).length;
      }
    }
  } catch (_) {}
  return 0;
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
      } else if (typeof window.globalReturnToDesigner === 'function') {
        window.globalReturnToDesigner();
      }
    } else if (act === 'crew') {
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
      var draftKey = window.AT_DRAFT_KEY || 'td_shell_designer_draft';
      var r = window.localStorage.getItem(draftKey);
      var dObj = r ? JSON.parse(r) : {};
      dObj.startDate = nowIso;
      dObj.startTime = timeStr;
      dObj.startSource = 'now';
      window.localStorage.setItem(draftKey, JSON.stringify(dObj));
      if (draftKey !== 'td_shell_designer_draft') {
        window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(dObj));
      }
    }
  } catch (_) {}
  try {
    if (typeof window.tdFixPastStart === 'function') window.tdFixPastStart();
  } catch (_) {}
  try {
    if (typeof window.globalRefreshActiveTripView === 'function') window.globalRefreshActiveTripView();
  } catch (_) {}
  try {
    if (typeof window.showToast === 'function') window.showToast('Start time set to now (' + timeStr + ')');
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
  // Rows keep their own copy; the shared verdict supplies the STATUS per
  // pillar key (line ~773) plus the aggregate percentage, so a row can never
  // disagree with the badge about whether that pillar is satisfied.
  var sharedByKey = {};
  for (var si = 0; si < shared.items.length; si++) sharedByKey[shared.items[si].key] = shared.items[si];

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
    var crewReady = !!(contact.name || contact.phone);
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
    var crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.crewDesc', 'Crew synced · satellite emergency check ready.');
    if (crewReady) {
      if (crewStats.humans > 1 && crewStats.pets > 0) {
        crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.crewDescCrewPets',
          'Crew of {n} · {pets} · emergency contact ready.',
          { n: crewStats.humans, pets: petWord(crewStats.pets) });
      } else if (crewStats.humans > 1) {
        crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.crewDescCrew',
          'Crew of {n} synced · satellite emergency check ready.',
          { n: crewStats.humans });
      } else if (crewStats.pets > 0) {
        crewDesc = _t(locale, 'dashboard.widget.tripDialerFull.crewDescPets',
          'Crew synced · {pets} on the trip · satellite emergency check ready.',
          { pets: petWord(crewStats.pets) });
      }
    }
    rows.push({
      icon: '👥', title: _t(locale, 'dashboard.widget.tripDialerFull.crewTitle', 'Crew & Emergency SOS Protocol'),
      desc: crewReady
        ? crewDesc
        : _t(locale, 'dashboard.widget.tripDialerFull.crewDescPending', 'No emergency contact set — configure one in Profile.'),
      done: crewReady, na: false, act: 'crew'
    });
  } else if (phase === 'active') {
    var stops = _readTripStops(draft);
    rows.push({
      icon: '🥾', title: _t(locale, 'dashboard.widget.tripDialerFull.actTrailheadTitle', 'Trailhead Departure'),
      desc: _t(locale, 'dashboard.widget.tripDialerFull.actTrailheadDesc', 'Departed from the trailhead. Trip is live.'),
      done: true, noCheck: true
    });
    var wptDesc = _t(locale, 'dashboard.widget.tripDialerFull.actWptDesc', 'Progress tracked on the trail navigator.');
    for (var si = 1; si < stops.length; si++) {
      rows.push({ icon: '⛰️', title: stops[si].label, desc: wptDesc, done: false, act: 'map' });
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
    if (row.key && sharedByKey[row.key]) row.done = sharedByKey[row.key].done;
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
  doneCount = shared.items.filter(function (item) { return !item.na && item.done; }).length;
  applicable = shared.items.filter(function (item) { return !item.na; }).length;
  var section1Html = '<div class="tp-full-box highlight" data-box="radar">'
    + '<div class="tp-full-box-head"><span>' + sectionHead + '</span>'
    + '<span class="tp-mono">' + doneCount + ' / ' + applicable + '</span></div>'
    + '<div class="tp-full-list">' + itemsHtml + '</div></div>';

  // ── Section 2: Dashboard Foundation & Telemetry ──
  var closetCount = _readGearClosetCount();
  var routesCount = _readSavedRoutesCount();
  var favCount = _readFavouritesCount();
  var sectionDashboardHtml = '<div class="tp-full-box" data-box="telemetry">'
    + '<div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripDialerFull.dashLogicHead', '📊 Foundation & Dashboard Telemetry') + '</span>'
    + '<span class="tp-mono">LIVE</span></div>'
    + '<div class="tp-full-telemetry-grid">'
    +   '<button type="button" class="tp-full-tele-card" data-tp-tele-act="closet">'
    +     '<div class="tp-full-tele-top"><span class="tp-full-tele-label">' + _t(locale, 'dashboard.widget.tripDialerFull.teleGear', '🎒 Gear Closet') + '</span><span class="tp-full-tele-dot' + (closetCount > 0 ? '' : ' warn') + '"></span></div>'
    +     '<div class="tp-full-tele-val">' + (closetCount > 0 ? _t(locale, 'dashboard.widget.tripDialerFull.teleGearItems', '{n} Items', { n: closetCount }) : _t(locale, 'dashboard.widget.tripDialerFull.teleGearZero', '0 Items')) + '</div>'
    +     '<div class="tp-full-tele-sub">' + (closetCount > 0 ? _t(locale, 'dashboard.widget.tripDialerFull.teleGearSynced', 'Catalog synced') : _t(locale, 'dashboard.widget.tripDialerFull.teleGearEmpty', 'Empty closet')) + '</div>'
    +   '</button>'
    +   '<button type="button" class="tp-full-tele-card" data-tp-tele-act="routes">'
    +     '<div class="tp-full-tele-top"><span class="tp-full-tele-label">' + _t(locale, 'dashboard.widget.tripDialerFull.teleRoutes', '🗺️ Saved Routes') + '</span><span class="tp-full-tele-dot' + (routesCount > 0 ? '' : ' warn') + '"></span></div>'
    +     '<div class="tp-full-tele-val">' + (routesCount > 0 ? _t(locale, 'dashboard.widget.tripDialerFull.teleRoutesCount', '{n} Routes', { n: routesCount }) : _t(locale, 'dashboard.widget.tripDialerFull.teleRoutesZero', '0 Routes')) + '</div>'
    +     '<div class="tp-full-tele-sub">' + (routesCount > 0 ? _t(locale, 'dashboard.widget.tripDialerFull.teleRoutesReady', 'Library ready') : _t(locale, 'dashboard.widget.tripDialerFull.teleRoutesNone', 'No routes saved')) + '</div>'
    +   '</button>'
    +   '<button type="button" class="tp-full-tele-card" data-tp-tele-act="favourites">'
    +     '<div class="tp-full-tele-top"><span class="tp-full-tele-label">' + _t(locale, 'dashboard.widget.tripDialerFull.teleFavs', '📍 Favourites') + '</span><span class="tp-full-tele-dot' + (favCount > 0 ? '' : ' warn') + '"></span></div>'
    +     '<div class="tp-full-tele-val">' + (favCount > 0 ? _t(locale, 'dashboard.widget.tripDialerFull.teleFavsCount', '{n} Spots', { n: favCount }) : _t(locale, 'dashboard.widget.tripDialerFull.teleFavsZero', '0 Spots')) + '</div>'
    +     '<div class="tp-full-tele-sub">' + (favCount > 0 ? _t(locale, 'dashboard.widget.tripDialerFull.teleFavsReady', 'Peaks & camps') : _t(locale, 'dashboard.widget.tripDialerFull.teleFavsNone', 'No saved pins')) + '</div>'
    +   '</button>'
    +   '<button type="button" class="tp-full-tele-card" data-tp-tele-act="rules">'
    +     '<div class="tp-full-tele-top"><span class="tp-full-tele-label">' + _t(locale, 'dashboard.widget.tripDialerFull.teleRules', '⚙️ Rules Engine') + '</span><span class="tp-full-tele-dot"></span></div>'
    +     '<div class="tp-full-tele-val" style="color:var(--text-success,#34d399);">' + _t(locale, 'dashboard.widget.tripDialerFull.teleRulesActive', 'Active') + '</div>'
    +     '<div class="tp-full-tele-sub">' + _t(locale, 'dashboard.widget.tripDialerFull.teleRulesTriggers', 'Real-time triggers') + '</div>'
    +   '</button>'
    + '</div>'
    + '</div>';

  // ── Section 3: advisor controls (restore dismissed) ──
  var dismissed = _dismissedList();
  var section2Html = '<div class="tp-full-box" data-box="advisor">'
    + '<div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripDialerFull.advisorHead', '💡 Proactive Advisor Controls') + '</span>'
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

  var badgeText = phase === 'prep'
    ? (startPassed
      ? _t(locale, 'dashboard.widget.tripDialerFull.startPassedBadge', '⏰ Start passed')
      : _t(locale, 'dashboard.widget.tripDialerFull.readyPct', pct + '% Ready', { pct: pct }))
    : (phase === 'active'
      ? _t(locale, 'dashboard.widget.tripDialerFull.onTrail', '🟢 On Trail')
      : _t(locale, 'dashboard.widget.tripDialerFull.complete', '✅ Complete'));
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

  // Wire the telemetry card actions.
  var teleCards = slotEl.querySelectorAll('.tp-full-tele-card');
  for (var tci = 0; tci < teleCards.length; tci++) {
    (function (cardEl) {
      cardEl.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var act = (typeof cardEl.getAttribute === 'function') ? cardEl.getAttribute('data-tp-tele-act') : null;
        if (act) _runFullAction(act);
      });
    })(teleCards[tci]);
  }

  var restoreBtn = slotEl.querySelector('#tp-full-restore');
  if (restoreBtn) {
    restoreBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _restoreDismissed();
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
function _dashboardTab(label, tab, badge, active) {
  return '<button type="button" class="tp-full-tab' + (active ? ' active' : '') + '" data-dashboard-tab="' + tab + '" aria-selected="' + (active ? 'true' : 'false') + '">' + label + (badge ? ' <span class="tp-mono">' + badge + '</span>' : '') + '</button>';
}

// ── Proactive Dashboard Advisor feed (trip_dialer_full_widget_mockup §2) ──
// Renders the dashboard widget's canonical rule-engine output as a real feed
// of dismissible suggestion cards (tag / heading / ✕ / body / actions). The
// rule engine lives in the compact TripDialerWidget (window.buildTripDialer-
// DashboardSuggestions); the full widget only renders + wires it — no
// duplicated rules. Dismissals use the same dashboard-only key
// (td_guide_dashboard_dismissed) the rule engine already reads.
function _dashboardAdvisorDismissed() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    var raw = window.localStorage.getItem('td_guide_dashboard_dismissed');
    if (!raw) return [];
    var list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (_) { return []; }
}

function _dashboardAdvisorDismiss(rule) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    var list = _dashboardAdvisorDismissed();
    if (list.indexOf(rule) === -1) {
      list.push(rule);
      window.localStorage.setItem('td_guide_dashboard_dismissed', JSON.stringify(list));
    }
  } catch (_) {}
}

function _dashboardAdvisorRestoreAll() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try { window.localStorage.removeItem('td_guide_dashboard_dismissed'); } catch (_) {}
}

function _advisorTintClass(cls) {
  var c = String(cls || '');
  if (c.indexOf('red') !== -1) return ' tp-full-sug-red';
  if (c.indexOf('warn') !== -1) return ' tp-full-sug-warn';
  if (c.indexOf('succ') !== -1) return ' tp-full-sug-succ';
  if (c.indexOf('slate') !== -1) return ' tp-full-sug-slate';
  return '';
}

function _advisorMeta(sug) {
  var meta = {
    draft_in_progress:      { tag: 'TRIP DRAFT',      heading: 'Trip Draft in Progress' },
    no_home_location:       { tag: 'SETUP BASE',      heading: 'No Home Location' },
    gear_closet_empty:      { tag: 'GEAR CLOSET',     heading: 'Gear Closet Empty' },
    favourites_empty:       { tag: 'FAVOURITES',      heading: 'No Favourites Saved' },
    no_saved_routes:        { tag: 'SAVED ROUTES',    heading: 'No Saved Routes' },
    tips_not_started:       { tag: 'TIPS',            heading: 'Travel Tips' },
    achievements_unlocked:  { tag: 'ACHIEVEMENTS',    heading: 'Achievements Unlocked' },
    nearby_celestial_event: { tag: 'CELESTIAL',       heading: 'Stargazing Window' },
    plugins_discover:       { tag: 'PLUGINS',         heading: 'Plugins Switched Off' },
    active_trip_inprogress: { tag: 'ACTIVE TRIP',     heading: 'Trip is Live' },
    weather_planning_window: { tag: 'WEATHER WINDOW', heading: 'Clear Weather Window' },
    trip_history:           { tag: 'TRIP HISTORY',    heading: 'Past Trips' },
    all_set_ready:          { tag: 'ALL SET',         heading: 'Ready for Your Next Trip' }
  }[sug.rule];
  if (meta) {
    return {
      // Tag stays English/mono like the mockup's code-style chips (TRIP DRAFT,
      // CELESTIAL, GEAR RADAR); only the heading is localized.
      tag: meta.tag,
      heading: _t(detectLocale(), 'dashboard.widget.tripDialerFull.advisorHead_' + sug.rule, meta.heading)
    };
  }
  var r = String(sug.rule || '').replace(/[_-]+/g, ' ').trim();
  return {
    tag: r ? r.toUpperCase() : 'SYSTEM',
    heading: r || 'Suggestion'
  };
}

function _dashboardAdvisorHtml(locale, draft) {
  var sugs = _dashboardAdvisorSuggestions(locale, draft);
  var dismissed = _dashboardAdvisorDismissed();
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
    + '<div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripDialerFull.advisorDashHead', '💡 Proactive Dashboard Advisor') + '</span>' + headRight + '</div>'
    + body
    + '</div>';
}

function _advisorCardHtml(sug) {
  var meta = _advisorMeta(sug);
  var tag = meta.tag;
  var heading = (sug.icon ? sug.icon + ' ' : '') + meta.heading;
  var bodyText = sug.html || '';
  var actions = '';
  var primaryCls = _advisorBtnClass(sug.actionCls);
  if (sug.actionLabel) {
    actions += '<button type="button" class="tp-full-sug-btn ' + primaryCls + '" data-tp-advisor-act="' + _esc(sug.rule) + '">' + _esc(sug.actionLabel) + '</button>';
  }
  if (sug.action2Label) {
    actions += '<button type="button" class="tp-full-sug-btn tp-full-sug-btn-ghost" data-tp-advisor-act2="' + _esc(sug.rule) + '">' + _esc(sug.action2Label) + '</button>';
  }
  return '<div class="tp-full-sug' + _advisorTintClass(sug.cls) + '" data-tp-advisor-rule="' + _esc(sug.rule) + '">'
    + '<div class="tp-full-sug-top"><div class="tp-full-sug-title-row"><span class="tp-full-sug-tag">' + _esc(tag) + '</span><span class="tp-full-sug-heading">' + _esc(heading) + '</span></div>'
    + '<button type="button" class="tp-full-sug-dismiss" data-tp-advisor-dismiss="' + _esc(sug.rule) + '" aria-label="' + _esc(_t(detectLocale(), 'dashboard.widget.tripDialerFull.dismissAria', 'Dismiss')) + '">✕</button></div>'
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
// seams the compact widget's action wiring uses (no duplicated business logic).
function _runDashboardAdvisorAction(rule, slotEl, props) {
  _dashboardAdvisorDismiss(rule);
  try {
    if (rule === 'draft_in_progress' || rule === 'all_set_ready') {
      if (typeof document !== 'undefined') {
        var btn = document.getElementById('at-btn-back-designer');
        if (btn && typeof btn.click === 'function') { btn.click(); return; }
      }
      window.__tdEditActivePending = true;
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      } else if (typeof window.globalReturnToDesigner === 'function') {
        window.globalReturnToDesigner();
      }
    } else if (rule === 'active_trip_inprogress') {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('deployed');
      } else if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('activetrip');
      }
    } else if (rule === 'no_home_location') {
      // Canonical home-base entry point: mount the set-location panel in the
      // right inspector (registered as 'set-location' — the old 'location'
      // id was unregistered and silently did nothing).
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('set-location'); } catch (_) {}
      } else if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('set-location');
      }
    } else if (rule === 'gear_closet_empty') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('GearCloset');
    } else if (rule === 'favourites_empty') {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('favourites');
      else if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Favourites');
    } else if (rule === 'no_saved_routes') {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('saved-routes');
      else if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('SavedRoutes');
    } else if (rule === 'tips_not_started') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Tips');
    } else if (rule === 'achievements_unlocked') {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('achievements');
      else if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Achievements');
    } else if (rule === 'nearby_celestial_event') {
      // The dedicated CelestialOutlook full panel was retired; the Celestial Outlook
      // inspector is the single sky surface for this suggestion.
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('celestial');
    } else if (rule === 'plugins_discover') {
      if (typeof window.globalOpenPreferencesModal === 'function') window.globalOpenPreferencesModal('plugins');
      else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') window.globalRightInspector.mountPanel('preferences', { section: 'plugins' });
      else if (typeof window.globalShowPanel === 'function') window.globalShowPanel('preferences');
    } else if (rule === 'weather_planning_window') {
      // Plan in the Window → the Trip Designer (same forward seam as
      // all_set_ready — the card points at a clear window to start in).
      if (typeof document !== 'undefined') {
        var btn = document.getElementById('at-btn-back-designer');
        if (btn && typeof btn.click === 'function') { btn.click(); return; }
      }
      window.__tdEditActivePending = true;
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      } else if (typeof window.globalReturnToDesigner === 'function') {
        window.globalReturnToDesigner();
      }
    } else if (rule === 'trip_history') {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('history');
      else if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('TripHistory');
    }
  } catch (_) { /* best-effort drill-down */ }
  mountTripDialerDashboard(slotEl, props);
}

// ── System Readiness & Data Gaps (trip_dialer_full_widget_mockup §Readiness) ──
// The mockup's Tab 2 is a real checklist of 5 data-gated foundations (Home
// / Gear Closet / Routes / Emergency SOS / Logic Rules) — each row reflects
// live app data, carries a check state, and drills into its resolving
// surface. Reuses the .tp-full-item row chrome from the active-trip radar.
function _dashboardReadinessRows(locale, home, gear, routes, contact) {
  var gearEnabled = _isPluginEnabled('gearManager');
  var routesEnabled = _isPluginEnabled('map');
  var hasSos = !!(contact.name || contact.phone);
  // Adventure crew / profile completion as a dashboard readiness row
  // (optional UX from TODO): the row is green when the profile has an
  // emergency contact AND crew members are synced (appDataStore or the
  // legacy crew_*_list keys). Tapping it opens Profile → Emergency (the
  // same 'crew' action the trip-level readiness row uses).
  var crewStats = _readCrewStats();
  var crewCount = (crewStats && typeof crewStats.humans === 'number')
    ? (crewStats.humans + (typeof crewStats.pets === 'number' ? crewStats.pets : 0)) : 0;
  var crewDone = hasSos && crewCount > 0;
  return [
    { key: 'home', icon: '📍', title: _t(locale, 'dashboard.widget.tripDialerFull.readinessHome', 'Home Location Configured'),
      desc: home
        ? _t(locale, 'dashboard.widget.tripDialerFull.readinessHomeDescSet', '{home} · base coordinates ready', { home: home })
        : _t(locale, 'dashboard.widget.tripDialerFull.readinessHomeDescMissing', 'No home location set'),
      done: !!home, na: false },
    { key: 'crew', icon: '👥', title: _t(locale, 'dashboard.widget.tripDialerFull.readinessCrew', 'Adventure Crew & Profile Ready'),
      desc: crewDone
        ? _t(locale, 'dashboard.widget.tripDialerFull.readinessCrewDescSet', '{n} crew synced · emergency contact ready', { n: crewCount })
        : _t(locale, 'dashboard.widget.tripDialerFull.readinessCrewDescMissing', 'Add crew members and an emergency contact in Profile'),
      done: crewDone, na: false },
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
      desc: hasSos
        ? _t(locale, 'dashboard.widget.tripDialerFull.readinessSosDescSet', 'Emergency contact + satellite protocol ready')
        : _t(locale, 'dashboard.widget.tripDialerFull.readinessSosDescMissing', 'No emergency contact configured'),
      done: hasSos, na: false },
    { key: 'rules', icon: '⚙️', title: _t(locale, 'dashboard.widget.tripDialerFull.readinessRules', 'Logic Rules Baseline Enabled'),
      desc: _t(locale, 'dashboard.widget.tripDialerFull.readinessRulesDesc', 'Safety temperature thresholds & water alerts active'),
      done: true, na: false }
  ];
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
function _dashboardAchievementsHtml(locale) {
  var earned = 0, total = 0, earnedNames = [];
  try {
    if (typeof window !== 'undefined' && window.AchievementRepository) {
      var badges = null;
      if (typeof window.AchievementRepository.getAll === 'function') badges = window.AchievementRepository.getAll();
      if ((!badges || !badges.length) && typeof window.AchievementRepository.getDefinitions === 'function') badges = window.AchievementRepository.getDefinitions();
      if (Array.isArray(badges)) {
        total = badges.length;
        for (var i = 0; i < badges.length; i++) {
          var b = badges[i] || {};
          if (b.earned === true || b.unlocked === true || b.completed === true || b.date != null) {
            earned++;
            earnedNames.push(String(b.name || b.title || 'Badge'));
          }
        }
      }
    }
  } catch (_) {}
  if (!total && typeof window !== 'undefined' && window.localStorage) {
    try {
      var raw = window.localStorage.getItem('td_achievements');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          total = parsed.length;
          for (var k = 0; k < parsed.length; k++) {
            var a = parsed[k];
            if (a && (a.unlocked === true || a.completed === true || a.date)) { earned++; earnedNames.push(String(a.name || a.title || 'Badge')); }
          }
        } else if (parsed && typeof parsed === 'object') {
          total = Object.keys(parsed).length; earned = total;
        }
      }
    } catch (_) {}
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
    window.globalShowToast('Gear Optimizer could not be opened. Please reload the page.', 'error');
  }
  return false;
}

// Direct Dashboard Actions (mockup §Quick Launch & Plugin Bridges): a 2×2
// grid of 1-tap ghost buttons — New Trip Plan / Import GPX Route / Manage
// Closet / Rules Engine — each drilling into its canonical surface. The
// grid is plugin-aware: Manage Closet needs gearManager, Import GPX needs
// the map plugin — those buttons are omitted when the owning plugin is
// disabled so the grid never offers a dead tap target (user request).
function _dashboardActionsHtml(locale) {
  var gearOn = _isPluginEnabled('gearManager');
  var mapOn = _isPluginEnabled('map');
  return '<div class="tp-full-box" data-dashboard-view="actions">'
    + '<div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripDialerFull.actDashHead', '⚡ Direct Dashboard Actions') + '</span>'
    + '<span class="tp-mono">' + _t(locale, 'dashboard.widget.tripDialerFull.actOneTapSeams', '1-Tap Seams') + '</span></div>'
    + '<div class="tp-full-action-grid">'
    + '<button type="button" class="tp-full-sug-btn tp-full-sug-btn-ghost" data-tp-dash-act="new-trip">' + _t(locale, 'dashboard.widget.tripDialerFull.actNewTrip', '➕ New Trip Plan') + '</button>'
    + (mapOn ? '<button type="button" class="tp-full-sug-btn tp-full-sug-btn-ghost" data-tp-dash-act="import">' + _t(locale, 'dashboard.widget.tripDialerFull.actImportGpx', '📁 Import GPX Route') + '</button>' : '')
    + (gearOn ? '<button type="button" class="tp-full-sug-btn tp-full-sug-btn-ghost" data-tp-dash-act="closet">' + _t(locale, 'dashboard.widget.tripDialerFull.actManageCloset', '🎒 Manage Closet') + '</button>' : '')
    + (gearOn ? '<button type="button" class="tp-full-sug-btn tp-full-sug-btn-ghost" data-tp-dash-act="rules">' + _t(locale, 'dashboard.widget.tripDialerFull.actRulesEngine', '⚙️ Rules Engine') + '</button>' : '')
    + '</div></div>';
}

// 1-tap drill-down for the Direct Dashboard Actions grid. Reuses the same
// seams as the advisor rules + telemetry cards — no duplicated navigation.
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
      window.globalShowToast('That action is not available right now. Please try again.', 'error');
    }
  }
}

function _wireDashboardActions(slotEl) {
  if (!slotEl) return;
  var btns = slotEl.querySelectorAll('[data-tp-dash-act]');
  for (var i = 0; i < btns.length; i++) (function (b) {
    b.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _runDashboardAction(b.getAttribute('data-tp-dash-act'));
    });
  })(btns[i]);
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
      // Adventure Crew & Profile: open the emergency-contact editor as a
      // sub-panel (same seam as 'sos') — the crew list and the emergency
      // contact live in the same Profile surface.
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
    } else if (key === 'rules') {
      _openLogicRules();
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
  var pluginId = key === 'gear' ? 'gearManager' : (key === 'routes' ? 'map' : null);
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
      _dashboardAdvisorDismiss(b.getAttribute('data-tp-advisor-dismiss'));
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
      _runDashboardAdvisorAction(b.getAttribute('data-tp-advisor-act2'), slotEl, props);
    });
  })(act2Btns[a2]);
  var restore = slotEl.querySelector('#tp-full-advisor-restore');
  if (restore) {
    restore.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _dashboardAdvisorRestoreAll();
      mountTripDialerDashboard(slotEl, props);
    });
  }
}

function mountTripDialerDashboard(slotEl, props) {
  var locale = props.locale || detectLocale();
  var state = _dashboardState();
  var draft = state.draft;
  var home = '';
  try { home = window.localStorage && (window.localStorage.getItem('user_location_name') || ''); } catch (_) {}
  var gearEnabled = _isPluginEnabled('gearManager');
  var routesEnabled = _isPluginEnabled('map');
  var favouritesEnabled = _isPluginEnabled('locations');
  var gear = gearEnabled ? _readGearClosetCount() : 0;
  var routes = routesEnabled ? _readSavedRoutesCount() : 0;
  var favourites = favouritesEnabled ? _readFavouritesCount() : 0;
  slotEl.innerHTML = applyI18n(TEMPLATE, locale);
  var tabs = slotEl.querySelector('[data-bind="tp-full-tabs"]');
  var body = slotEl.querySelector('#at-insp-trip-dialer-body');
  if (!tabs || !body) return;

  var dashboardHtml = '<div class="tp-full-box highlight" data-dashboard-view="logic">'
    + '<div class="tp-full-box-head"><span>' + _t(locale, 'dashboard.widget.tripDialerFull.teleHead', '📡 App Telemetry & Foundation') + '</span><span class="tp-mono"><span class="tp-live-dot" aria-hidden="true"></span><span class="tp-live-live">' + _t(locale, 'dashboard.widget.tripDialerFull.teleLiveLive', 'LIVE') + '</span> <span class="tp-live-muted">' + _t(locale, 'dashboard.widget.tripDialerFull.teleLiveMuted', 'LOCAL CACHE') + '</span></span></div>'
    + '<div class="tp-full-telemetry-grid">'
    + '<button type="button" class="tp-full-tele-card" data-tp-tele-act="home"><div class="tp-full-tele-top"><span class="tp-full-tele-label">' + _t(locale, 'dashboard.widget.tripDialerFull.teleHome', '📍 Home Base') + '</span><span class="tp-full-tele-dot' + (home ? '' : ' warn') + '"></span></div><div class="tp-full-tele-val">' + _esc(home || _t(locale, 'dashboard.widget.tripDialerFull.teleNotSet', 'Not Set')) + '</div><div class="tp-full-tele-sub">' + (home ? _t(locale, 'dashboard.widget.tripDialerFull.teleHomeSet', 'Location configured') : _t(locale, 'dashboard.widget.tripDialerFull.teleHomeMissing', 'No base location')) + '</div></button>'
    + (gearEnabled ? '<button type="button" class="tp-full-tele-card" data-tp-tele-act="closet"><div class="tp-full-tele-top"><span class="tp-full-tele-label">' + _t(locale, 'dashboard.widget.tripDialerFull.teleGear', '🎒 Gear Closet') + '</span><span class="tp-full-tele-dot' + (gear ? '' : ' warn') + '"></span></div><div class="tp-full-tele-val">' + _t(locale, 'dashboard.widget.tripDialerFull.teleGearItems', '{n} Items', { n: gear }) + '</div><div class="tp-full-tele-sub">' + (gear ? _t(locale, 'dashboard.widget.tripDialerFull.teleGearSynced', 'Catalog synced') : _t(locale, 'dashboard.widget.tripDialerFull.teleGearEmpty', 'Empty closet')) + '</div></button>' : '')
    + (routesEnabled ? '<button type="button" class="tp-full-tele-card" data-tp-tele-act="routes"><div class="tp-full-tele-top"><span class="tp-full-tele-label">' + _t(locale, 'dashboard.widget.tripDialerFull.teleRoutes', '🗺️ Saved Routes') + '</span><span class="tp-full-tele-dot' + (routes ? '' : ' warn') + '"></span></div><div class="tp-full-tele-val">' + _t(locale, 'dashboard.widget.tripDialerFull.teleRoutesCount', '{n} Routes', { n: routes }) + '</div><div class="tp-full-tele-sub">' + (routes ? _t(locale, 'dashboard.widget.tripDialerFull.teleRoutesReady', 'Library ready') : _t(locale, 'dashboard.widget.tripDialerFull.teleRoutesNone', 'No routes saved')) + '</div></button>' : '')
    + (favouritesEnabled ? '<button type="button" class="tp-full-tele-card" data-tp-tele-act="favourites"><div class="tp-full-tele-top"><span class="tp-full-tele-label">' + _t(locale, 'dashboard.widget.tripDialerFull.teleFavs', '🌟 Favourites') + '</span><span class="tp-full-tele-dot' + (favourites ? '' : ' warn') + '"></span></div><div class="tp-full-tele-val">' + _t(locale, 'dashboard.widget.tripDialerFull.teleFavsCount', '{n} Spots', { n: favourites }) + '</div><div class="tp-full-tele-sub">' + (favourites ? _t(locale, 'dashboard.widget.tripDialerFull.teleFavsReady', 'Peaks & camps') : _t(locale, 'dashboard.widget.tripDialerFull.teleFavsNone', 'No saved pins')) + '</div></button>' : '')
    + '</div></div>'
    + _dashboardAdvisorHtml(locale, draft)
    + _dashboardActionsHtml(locale);
  var contact = _readEmergencyContact();
  // Order the readiness checklist by enabled: active (non-n/a) foundations
  // first, disabled-plugin rows pushed to the bottom so the actionable state
  // reads top-down (user request).
  var readinessRows = _dashboardReadinessRows(locale, home, gear, routes, contact);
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
  var rulesHtml = rulesOn ? _dashboardRulesHtml(locale, rulesList, rulesState) : '';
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
  tabs.innerHTML = _dashboardTab(_t(locale, 'dashboard.widget.tripDialerFull.tabLogic', '📊 Dashboard Logic'), 'logic', draft ? '1' : '4', true) + _dashboardTab(_t(locale, 'dashboard.widget.tripDialerFull.tabReadiness', '🛡️ Readiness & Gaps'), 'readiness', readiness.done + '/' + readiness.applicable, false) + (rulesOn ? _dashboardTab(_t(locale, 'dashboard.widget.tripDialerFull.tabRules', '⚡ Logic Rules'), 'rules', rulesBadge(rulesList, rulesState), false) : '') + _dashboardTab(_t(locale, 'dashboard.widget.tripDialerFull.tabActive', '🏕️ Active Mission'), 'active', '', false);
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
    for (var i = 0; i < views.length; i++) views[i].style.display = (tab === 'logic' && ['logic','advisor','actions'].indexOf(views[i].getAttribute('data-dashboard-view')) !== -1) || views[i].getAttribute('data-dashboard-view') === tab ? 'flex' : 'none';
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
  _wireDashboardActions(slotEl);
  _wireDashboardReadiness(slotEl);
  _wireDashboardRules(slotEl);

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
