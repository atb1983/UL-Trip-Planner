/**
 * StatsPanel — PR-P.1 — inspector-slot adapter for Achievements & Stats.
 * =========================================================================
 *
 * Renders merged Lifetime Stats + Achievements into the inspector slot with
 * rich SVG line graphs, elevation histograms, circular progress donuts,
 * and interactive achievement subpanels.
 *
 * Reskin (2026-07-24): Glass-morphism design system with CSS classes,
 * gradient accents, hover animations, and conic progress rings.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/panels/panel-content.tests.js
 */

(function () {
  'use strict';

  /* ── Reskin CSS: injected once on first mount ─────────────────────── */
  var _CSS_INJECTED = false;
  var _SP_CSS =
  '  /* ── Stats Panel design system (glass-morphism, scoped sp-*) ── */\n' +
  '  .sp-container { font-family:\'Inter\',sans-serif; }\n' +
  '\n' +
  '  /* ── Hero header ──────────────────────────────────────────────── */\n' +
  '  .sp-hero { padding:20px 20px 8px; }\n' +
  '  .sp-hero-icon { font-size:28px; margin-bottom:4px; display:block; }\n' +
  '  .sp-hero-title { font-family:\'Outfit\',sans-serif; font-size:17px; font-weight:850; color:var(--text-primary,#f8fafc); letter-spacing:-0.2px; }\n' +
  '  .sp-hero-sub { font-size:11px; color:var(--text-secondary,#94a3b8); margin-top:2px; font-weight:600; }\n' +
  '\n' +
  '  /* ── Glass card base ──────────────────────────────────────────── */\n' +
  '  .sp-card {\n' +
  '    background: linear-gradient(160deg, rgba(22,32,56,0.65) 0%, rgba(10,18,36,0.78) 100%);\n' +
  '    border: 1px solid rgba(255,255,255,0.08);\n' +
  '    border-radius: var(--radius-lg,14px);\n' +
  '    box-shadow: 0 8px 28px rgba(0,0,0,0.25);\n' +
  '    backdrop-filter: blur(12px);\n' +
  '    -webkit-backdrop-filter: blur(12px);\n' +
  '    transition: border-color 0.2s ease, box-shadow 0.2s ease;\n' +
  '  }\n' +
  '  .sp-card:hover { border-color: rgba(255,255,255,0.14); box-shadow: 0 10px 32px rgba(0,0,0,0.3); }\n' +
  '\n' +
  '  /* ── Mini metric tiles (3-across) ─────────────────────────────── */\n' +
  '  .sp-metrics { display:flex; gap:8px; padding:0 20px 10px; }\n' +
  '  .sp-metric {\n' +
  '    flex:1; padding:12px 8px; text-align:center;\n' +
  '    border-radius: var(--radius-sm,10px);\n' +
  '    position:relative; overflow:hidden;\n' +
  '    transition: transform 0.2s ease, box-shadow 0.2s ease;\n' +
  '  }\n' +
  '  .sp-metric::before {\n' +
  '    content:\'\'; position:absolute; top:0; left:0; right:0; height:2px;\n' +
  '    border-radius:10px 10px 0 0;\n' +
  '  }\n' +
  '  .sp-metric-spacer::before { background:linear-gradient(90deg,rgba(6,182,212,0.6),transparent 80%); }\n' +
  '  .sp-metric-cyan::before { background:linear-gradient(90deg,rgba(6,182,212,0.8),rgba(6,182,212,0.3),transparent 80%); }\n' +
  '  .sp-metric-amber::before { background:linear-gradient(90deg,rgba(245,158,11,0.8),rgba(245,158,11,0.3),transparent 80%); }\n' +
  '  .sp-metric-green::before { background:linear-gradient(90deg,rgba(16,185,129,0.8),rgba(16,185,129,0.3),transparent 80%); }\n' +
  '  .sp-metric-purple::before { background:linear-gradient(90deg,rgba(167,139,250,0.8),rgba(167,139,250,0.3),transparent 80%); }\n' +
  '  .sp-metric:hover { transform:translateY(-2px); }\n' +
  '  .sp-metric:hover.sp-metric-cyan { box-shadow:0 4px 16px rgba(6,182,212,0.15); }\n' +
  '  .sp-metric:hover.sp-metric-amber { box-shadow:0 4px 16px rgba(245,158,11,0.15); }\n' +
  '  .sp-metric:hover.sp-metric-green { box-shadow:0 4px 16px rgba(16,185,129,0.15); }\n' +
  '  .sp-metric:hover.sp-metric-purple { box-shadow:0 4px 16px rgba(167,139,250,0.15); }\n' +
  '  .sp-metric-val { font-family:\'Outfit\',sans-serif; font-size:20px; font-weight:850; line-height:1.1; }\n' +
  '  .sp-metric-lbl { font-size:9.5px; color:var(--text-secondary,#94a3b8); margin-top:2px; font-weight:700; letter-spacing:0.3px; text-transform:uppercase; }\n' +
  '\n' +
  '  /* ── Progress donut ────────────────────────────────────────────── */\n' +
  '  .sp-donut-row { display:flex; align-items:center; gap:14px; padding:0 20px 12px; }\n' +
  '  .sp-donut {\n' +
  '    width:64px; height:64px; border-radius:50%; flex-shrink:0;\n' +
  '    display:flex; align-items:center; justify-content:center;\n' +
  '    transition:transform 0.3s ease;\n' +
  '  }\n' +
  '  .sp-donut:hover { transform:scale(1.05); }\n' +
  '  .sp-donut-inner {\n' +
  '    width:50px; height:50px; border-radius:50%;\n' +
  '    background:linear-gradient(135deg,#0b0f1a,#131a2e);\n' +
  '    display:flex; flex-direction:column; align-items:center; justify-content:center;\n' +
  '  }\n' +
  '  .sp-donut-pct { font-family:\'Outfit\',sans-serif; font-size:15px; font-weight:850; color:var(--text-primary,#f8fafc); line-height:1; }\n' +
  '  .sp-donut-info { flex:1; min-width:0; }\n' +
  '  .sp-donut-tier { font-family:\'Outfit\',sans-serif; font-size:15px; font-weight:800; color:var(--text-primary,#f8fafc); }\n' +
  '  .sp-donut-sub { font-size:11px; color:var(--text-secondary,#94a3b8); margin-top:1px; }\n' +
  '\n' +
  '  /* ── Next achievement card ─────────────────────────────────────── */\n' +
  '  .sp-next-achieve {\n' +
  '    margin:0 20px 12px; padding:12px 14px;\n' +
  '    border-radius:var(--radius-sm,10px);\n' +
  '    background:rgba(6,182,212,0.06);\n' +
  '    border:1px solid rgba(6,182,212,0.18);\n' +
  '    transition:border-color 0.2s, background 0.2s;\n' +
  '  }\n' +
  '  .sp-next-achieve:hover {\n' +
  '    background:rgba(6,182,212,0.10);\n' +
  '    border-color:rgba(6,182,212,0.30);\n' +
  '  }\n' +
  '  .sp-next-label { font-size:9.5px; font-weight:800; color:var(--accent,#06b6d4); text-transform:uppercase; letter-spacing:0.8px; margin-bottom:3px; }\n' +
  '  .sp-next-text { font-family:\'Outfit\',sans-serif; font-size:13px; font-weight:800; color:var(--text-primary,#f8fafc); }\n' +
  '  .sp-next-bar { margin-top:6px; height:4px; border-radius:2px; background:var(--border-mockup,rgba(255,255,255,0.08)); overflow:hidden; }\n' +
  '  .sp-next-fill { height:100%; border-radius:2px; background:linear-gradient(90deg,var(--accent,#06b6d4),rgba(6,182,212,0.7),var(--accent,#06b6d4)); background-size:200% 100%; transition:width 0.6s cubic-bezier(0.4,0,0.2,1); }\n' +
  '  .sp-next-fill.animated { animation:sp-shimmer 2s ease-in-out infinite; }\n' +
  '  @keyframes sp-shimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }\n' +
  '\n' +
  '  /* ── Focus visible ──────────────────────────────────────── */\n' +
  '  .sp-badge-slot:focus-visible, .sp-gallery-item:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; border-radius:var(--radius-sm,10px); }\n' +
  '  /* ── Chart tooltip ──────────────────────────────────────── */\n' +
  '  .sp-chart-tooltip { position:fixed; pointer-events:none; padding:6px 10px; border-radius:var(--radius-sm,8px); background:var(--glass-strong,rgba(7,10,19,0.92)); border:1px solid var(--border-mockup,rgba(255,255,255,0.10)); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); font-size:11px; font-weight:700; color:var(--text-primary,#f8fafc); white-space:nowrap; z-index:9999; opacity:0; transition:opacity 0.15s ease; }\n' +
  '  .sp-chart-tooltip.visible { opacity:1; }\n' +
  '  .sp-chart-tooltip .tt-label { color:var(--text-secondary,#94a3b8); font-size:10px; font-weight:600; }\n' +
  '  .sp-chart-tooltip .tt-value { font-family:\'Outfit\',sans-serif; font-weight:800; }\n' +
  '  /* ── Badge strips ──────────────────────────────────────────────── */\n' +
  '  .sp-badge-section { padding:0 20px 10px; }\n' +
  '  .sp-badge-label { font-size:10px; font-weight:700; color:var(--text-secondary,#94a3b8); text-transform:uppercase; letter-spacing:0.8px; margin-bottom:8px; }\n' +
  '  .sp-badge-strip { display:flex; gap:8px; flex-wrap:wrap; }\n' +
  '  .sp-badge-slot {\n' +
  '    width:40px; height:40px; border-radius:var(--radius-sm,10px);\n' +
  '    display:flex; align-items:center; justify-content:center; font-size:18px;\n' +
  '    cursor:pointer; transition:all 0.2s ease; position:relative;\n' +
  '  }\n' +
  '  .sp-badge-earned {\n' +
  '    background:linear-gradient(135deg,rgba(245,158,11,0.18),rgba(245,158,11,0.08));\n' +
  '    border:1px solid rgba(245,158,11,0.35);\n' +
  '    box-shadow:0 0 10px rgba(245,158,11,0.08);\n' +
  '  }\n' +
  '  .sp-badge-earned:hover { transform:translateY(-3px) scale(1.08); box-shadow:0 0 16px rgba(245,158,11,0.25); }\n' +
  '  .sp-badge-locked {\n' +
  '    background:rgba(255,255,255,0.02);\n' +
  '    border:1px solid rgba(255,255,255,0.06);\n' +
  '    opacity:0.5;\n' +
  '  }\n' +
  '  .sp-badge-locked:hover { opacity:0.8; background:rgba(255,255,255,0.05); transform:translateY(-1px); }\n' +
  '\n' +
  '  /* ── CTA button (now uses .panel-open-full-btn from shared styles) ── */\n' +
  '  .sp-cta-row { padding:8px 20px 16px; }\n' +
  '\n' +
  '  /* ── Full view cards ───────────────────────────────────────────── */\n' +
  '  .sp-full { padding:16px 20px 24px; }\n' +
  '\n' +
  '  .sp-chart-card {\n' +
  '    padding:16px; margin-bottom:14px;\n' +
  '    animation: spCardIn 0.5s cubic-bezier(0.25,0.8,0.25,1) both;\n' +
  '  }\n' +
  '  .sp-chart-card:nth-child(2) { animation-delay:0.05s; }\n' +
  '  .sp-chart-card:nth-child(3) { animation-delay:0.10s; }\n' +
  '  .sp-chart-card:nth-child(4) { animation-delay:0.15s; }\n' +
  '\n' +
  '  @keyframes spCardIn {\n' +
  '    from { opacity:0; transform:translateY(16px) scale(0.97); }\n' +
  '    to { opacity:1; transform:translateY(0) scale(1); }\n' +
  '  }\n' +
  '  @media (prefers-reduced-motion:reduce) {\n' +
  '    .sp-chart-card { animation:none; }\n' +
  '  }\n' +
  '\n' +
  '  .sp-chart-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; }\n' +
  '  .sp-chart-title { font-family:\'Outfit\',sans-serif; font-size:13px; font-weight:800; color:var(--text-primary,#f8fafc); }\n' +
  '  .sp-chart-total { font-size:11px; font-weight:800; letter-spacing:0.2px; }\n' +
  '  .sp-chart-total-cyan { color:var(--accent,#06b6d4); }\n' +
  '  .sp-chart-total-amber { color:var(--warning,#f59e0b); }\n' +
  '\n' +
  '  /* ── Stat highlight tiles ――――――――――――――――――――――――――― */\n' +
  '  .sp-stat-row { display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin-bottom:14px; }\n' +
  '  .sp-stat-tile {\n' +
  '    padding:14px 10px; text-align:center;\n' +
  '    border-radius:var(--radius,12px);\n' +
  '    background:linear-gradient(160deg,rgba(22,32,56,0.55),rgba(10,18,36,0.68));\n' +
  '    border:1px solid var(--border-mockup,rgba(255,255,255,0.08));\n' +
  '    position:relative; overflow:hidden;\n' +
  '    transition:transform 0.2s ease, border-color 0.2s;\n' +
  '  }\n' +
  '  .sp-stat-tile::before {\n' +
  '    content:\'\'; position:absolute; top:0; left:0; right:0; height:2px;\n' +
  '    border-radius:12px 12px 0 0;\n' +
  '  }\n' +
  '  .sp-stat-tile:hover { transform:translateY(-2px); border-color:rgba(255,255,255,0.12); }\n' +
  '  .sp-stat-icon { font-size:16px; display:block; margin-bottom:4px; }\n' +
  '  .sp-stat-value { font-family:\'Outfit\',sans-serif; font-size:17px; font-weight:850; line-height:1.2; }\n' +
  '  .sp-stat-label { font-size:9px; color:var(--text-secondary,#94a3b8); margin-top:1px; font-weight:700; text-transform:uppercase; letter-spacing:0.3px; }\n' +
  '\n' +
  '  /* ── Achievements gallery grid ─────────────────────────────────── */\n' +
  '  .sp-gallery {\n' +
  '    display:grid; grid-template-columns:repeat(auto-fill, minmax(120px, 1fr)); gap:10px;\n' +
  '  }\n' +
  '  .sp-gallery-item {\n' +
  '    border-radius:var(--radius-sm,10px); padding:14px 10px;\n' +
  '    display:flex; flex-direction:column; align-items:center; text-align:center;\n' +
  '    cursor:pointer; transition:all 0.2s ease;\n' +
  '    position:relative; overflow:hidden;\n' +
  '  }\n' +
  '  .sp-gallery-earned {\n' +
  '    background:linear-gradient(160deg,rgba(245,158,11,0.10),rgba(245,158,11,0.03));\n' +
  '    border:1px solid rgba(245,158,11,0.25);\n' +
  '  }\n' +
  '  .sp-gallery-earned:hover {\n' +
  '    transform:translateY(-3px);\n' +
  '    box-shadow:0 8px 24px rgba(245,158,11,0.15);\n' +
  '    border-color:rgba(245,158,11,0.45);\n' +
  '  }\n' +
  '  .sp-gallery-locked {\n' +
  '    background:rgba(255,255,255,0.02);\n' +
  '    border:1px solid rgba(255,255,255,0.05);\n' +
  '  }\n' +
  '  .sp-gallery-locked:hover {\n' +
  '    background:rgba(255,255,255,0.05);\n' +
  '    border-color:rgba(255,255,255,0.12);\n' +
  '    transform:translateY(-2px);\n' +
  '  }\n' +
  '  .sp-gallery-emoji { font-size:26px; margin-bottom:6px; }\n' +
  '  .sp-gallery-name { font-family:\'Outfit\',sans-serif; font-size:11px; font-weight:800; color:var(--text-primary,#f8fafc); line-height:1.2; }\n' +
  '  .sp-gallery-status { font-size:9.5px; font-weight:700; margin-top:4px; }\n' +
  '  .sp-gallery-status-earned { color:var(--success,#10b981); }\n' +
  '  .sp-gallery-status-locked { color:var(--text-secondary,#94a3b8); }\n' +
  '\n' +
  '  /* ── Achievements progress bar ─────────────────────────────────── */\n' +
  '  .sp-ach-progress {\n' +
  '    padding:12px 16px; margin-bottom:12px;\n' +
  '    border-radius:var(--radius-sm,10px);\n' +
  '    background:rgba(6,182,212,0.06);\n' +
  '    border:1px solid rgba(6,182,212,0.15);\n' +
  '    display:flex; align-items:center; gap:14px;\n' +
  '  }\n' +
  '  .sp-ach-progress-label { font-size:10px; font-weight:700; color:var(--text-secondary,#94a3b8); white-space:nowrap; flex-shrink:0; }\n' +
  '  .sp-ach-progress-track { flex:1; height:6px; border-radius:999px; background:var(--border-mockup,rgba(255,255,255,0.08)); overflow:hidden; }\n' +
  '  .sp-ach-progress-fill { height:100%; border-radius:999px; background:linear-gradient(90deg,var(--accent,#06b6d4),var(--warning,#f59e0b)); transition:width 0.6s cubic-bezier(0.4,0,0.2,1); }\n' +
  '  .sp-ach-pct { font-family:\'Outfit\',sans-serif; font-size:13px; font-weight:850; color:var(--accent,#06b6d4); flex-shrink:0; }\n' +
  '\n' +
  '  /* ── Empty state ───────────────────────────────────────────────── */\n' +
  '  .sp-empty { padding:0 20px 16px; text-align:center; }\n' +
  '  .sp-empty-icon { font-size:32px; margin-bottom:8px; }\n' +
  '  .sp-empty-title { font-family:\'Outfit\',sans-serif; font-size:14px; font-weight:800; color:var(--text-primary,#f8fafc); margin-bottom:4px; }\n' +
  '  .sp-empty-desc { font-size:12px; color:var(--text-secondary,#94a3b8); line-height:1.5; }\n' +
  '\n' +
  '  /* ── Badge detail subpanel ─────────────────────────────────────── */\n' +
  '  .sp-detail-wrap { padding:20px; }\n' +
  '  .sp-detail-hero { display:flex; align-items:center; gap:14px; margin-bottom:16px; padding-bottom:14px; border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08)); }\n' +
  '  .sp-detail-ico {\n' +
  '    width:56px; height:56px; border-radius:var(--radius-sm,14px); flex-shrink:0;\n' +
  '    display:flex; align-items:center; justify-content:center; font-size:28px;\n' +
  '    background:linear-gradient(135deg,rgba(245,158,11,0.18),rgba(245,158,11,0.06));\n' +
  '    border:1px solid rgba(245,158,11,0.30);\n' +
  '  }\n' +
  '  .sp-detail-name { font-family:\'Outfit\',sans-serif; font-size:19px; font-weight:850; color:var(--text-primary,#f8fafc); }\n' +
  '  .sp-detail-status { font-size:12px; font-weight:700; margin-top:2px; }\n' +
  '  .sp-detail-status-earned { color:var(--success,#10b981); }\n' +
  '  .sp-detail-status-locked { color:var(--warning,#f59e0b); }\n' +
  '  .sp-detail-body { font-size:13px; color:var(--text-secondary,#94a3b8); line-height:1.7; }\n' +
  '  .sp-detail-body strong { color:var(--text-primary,#f8fafc); }\n' +
  '</style>\n';

  var STATS_PANEL_ID = 'stats';

  /* ── Inject CSS once ────────────────────────────────────────────── */
  function _injectStyles() {
    if (_CSS_INJECTED || typeof document === 'undefined') return;
    if (document.getElementById('sp-styles')) { _CSS_INJECTED = true; return; }
    var style = document.createElement('style');
    style.id = 'sp-styles';
    style.textContent = _SP_CSS;
    document.head.appendChild(style);
    _CSS_INJECTED = true;
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

var BADGE_META = {
    'century_single':   { name: 'Century Single',     emoji: '🏔️', desc: 'Covered 100+ km in a single trip' },
    'elevation_beast':  { name: 'Elevation Beast',    emoji: '⛰️', desc: 'Gained over 2,000m elevation on a single trip' },
    'first_trip':       { name: 'First Steps',        emoji: '🥾', desc: 'Completed your first logged ultralight trip' },
    'five_hundred_km':  { name: '500km Thru-Hiker',   emoji: '👑', desc: 'Covered 500+ km of total trail distance' },
    'gear_minimalist':  { name: 'Gear Minimalist',    emoji: '🧘', desc: 'Achieved a base weight under 3.0 kg' },
    'hundred_km':       { name: 'Century Club',        emoji: '💯', desc: 'Covered 100+ km of total trail distance' },
    'multi_day':        { name: 'Multi-Day',           emoji: '🌙', desc: 'Completed an overnight or multi-day trip' },
    'night_owl':        { name: 'Night Owl',           emoji: '🦉', desc: 'Completed an overnight trip under the stars' },
    'pathfinder':       { name: 'Pathfinder',          emoji: '🧭', desc: 'Completed 5 or more backpacking trips' },
    'pioneer':          { name: 'Pioneer',             emoji: '🏆', desc: 'Completed 25 or more backpacking trips' },
    'social_butterfly': { name: 'Social Butterfly',    emoji: '👥', desc: 'Completed a trip with a crew of 4 or more' },
    'storm_watcher':    { name: 'Storm Watcher',       emoji: '⛈️', desc: 'Hiked through adverse weather conditions' },
    'summit_master':    { name: 'Summit Master',       emoji: '⛰️', desc: 'Gained over 1,000m elevation on a single trip' },
    'ten_trips':        { name: 'Ten Trips',           emoji: '🔟', desc: 'Completed 10 or more backpacking trips' },
    'ul_pioneer':       { name: 'UL Pioneer',          emoji: '⚡', desc: 'Achieved a base weight under 4.5 kg' },
    'weather_warrior':  { name: 'Weather Warrior',     emoji: '🌪️', desc: 'Hiked through severe weather conditions' },
    'year_round':       { name: 'Year-Round Hiker',    emoji: '📅', desc: 'Hiked in 4 or more distinct months of the year' },
    'legend':           { name: 'Legend',              emoji: '👑', desc: 'Earned all other achievements' }
  };
  window.__achBadgeMeta = BADGE_META;

  var THRESHOLDS = {
    'first_trip':      { type: 'trips', target: 1,  label: 'first trip' },
    'pathfinder':      { type: 'trips', target: 5,  label: '5 trips' },
    'ten_trips':       { type: 'trips', target: 10, label: '10 trips' },
    'pioneer':         { type: 'trips', target: 25, label: '25 trips' },
    'hundred_km':      { type: 'km',    target: 100, label: '100 km' },
    'five_hundred_km': { type: 'km',    target: 500, label: '500 km' }
  };
  window.__achThresholds = THRESHOLDS;

  function _t(key) {
    var dict = (typeof window !== 'undefined' && window.i18nDict) || {};
    var entry = dict[key];
    if (entry && typeof entry === 'object') {
      var loc = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
      return entry[loc] || entry.en || key;
    }
    return key;
  }

  function _detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'en' || stored === 'es') return stored;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator.language) {
      var lang = String(navigator.language).slice(0, 2).toLowerCase();
      if (lang === 'en' || lang === 'es') return lang;
    }
    return 'en';
  }

  /** Build empty-state badges (all earned: false) from AchievementRepository.BADGE_RULES */
  function _emptyBadges() {
    var rules = null;
    try {
      if (typeof window !== 'undefined' && window.AchievementRepository && window.AchievementRepository.BADGE_RULES) {
        rules = window.AchievementRepository.BADGE_RULES;
      }
    } catch (_) {}
    if (Array.isArray(rules) && rules.length > 0) {
      return rules.map(function (r) {
        var meta = BADGE_META[r.id] || {};
        return { id: r.id, name: meta.name || r.id, emoji: meta.emoji || r.emoji || '🔒', desc: meta.desc || '', earned: false, earnedAt: null };
      });
    }
    // Ultra-fallback if repository not available
    var defaultIds = ['century_single','elevation_beast','first_trip','five_hundred_km','gear_minimalist','hundred_km','multi_day','night_owl','pathfinder','pioneer','social_butterfly','storm_watcher','summit_master','ten_trips','ul_pioneer','weather_warrior','year_round','legend'];
    return defaultIds.map(function (id) {
      var meta = BADGE_META[id] || {};
      return { id: id, name: meta.name || id, emoji: meta.emoji || '🔒', desc: meta.desc || '', earned: false, earnedAt: null };
    });
  }

  function _readStats() {
    var tripsCount = 0, totalDistance = 0, totalElevation = 0, longestTrip = 0, avgBaseWeight = 4.2;
    var activeSince = null, level = 'Trailblazer';

    var monthlyDist = [0, 0, 0, 0, 0, 0, 0];
    var monthlyElev = [0, 0, 0, 0, 0, 0, 0];
    var hasData = false;

    // Read real lifetime stats from UserStatsRepository
    if (typeof window !== 'undefined' && window.UserStatsRepository) {
      try {
        var data = window.UserStatsRepository.get();
        if (data && typeof data === 'object') {
          tripsCount = data.tripsCount || 0;
          totalDistance = data.totalDistance || data.totalKm || 0;
          totalElevation = data.totalElevation || 0;
          longestTrip = data.longestTrip || 0;
          if (data.avgBaseWeight) avgBaseWeight = data.avgBaseWeight;
          if (data.level) level = data.level;
          if (data.activeSince) activeSince = data.activeSince;
          if (tripsCount > 0) hasData = true;
        }
      } catch (_) {}
    }

    // Read live trip logs from TripLogsRepository to build real monthly graphs
    if (typeof window !== 'undefined' && window.TripLogsRepository) {
      try {
        var logs = window.TripLogsRepository.getAll();
        if (Array.isArray(logs) && logs.length > 0) {
          hasData = true;
          if (!tripsCount) tripsCount = logs.length;
          var calcKm = 0, calcElev = 0;
          for (var i = 0; i < logs.length; i++) {
            var lg = logs[i];
            var km = (typeof lg.km === 'number') ? lg.km : (typeof lg.distanceKm === 'number' ? lg.distanceKm : 0);
            var elev = (typeof lg.elevationGain === 'number') ? lg.elevationGain : (typeof lg.elev === 'number' ? lg.elev : (typeof lg.elevation === 'number' ? lg.elevation : 0));
            calcKm += km;
            calcElev += elev;
            if (km > longestTrip) longestTrip = km;

            var d = lg.date || lg.timestamp || lg.startTs;
            if (d) {
              var mIdx = new Date(d).getMonth() % 7;
              monthlyDist[mIdx] += Math.round(km);
              monthlyElev[mIdx] += Math.round(elev);
            }
          }
          if (!totalDistance) totalDistance = Math.round(calcKm);
          if (!totalElevation) totalElevation = Math.round(calcElev);
        }
      } catch (_) {}
    }

    return {
      tripsCount: tripsCount,
      totalDistance: Math.round(totalDistance),
      totalElevation: Math.round(totalElevation),
      longestTrip: Math.round(longestTrip),
      avgBaseWeight: avgBaseWeight,
      activeSince: activeSince || '2024-01-01',
      level: level,
      monthlyDistance: monthlyDist,
      monthlyElevation: monthlyElev,
      hasData: hasData
    };
  }

  function _readAchievements() {
    if (typeof window !== 'undefined' && window.AchievementRepository) {
      try {
        var badges = window.AchievementRepository.getAll();
        if (Array.isArray(badges) && badges.length > 0) {
          // Map repo badges (which have titleKey) to include name + desc for rendering
          return badges.map(function (b) {
            if (b.name) return b; // already has display fields
            var meta = BADGE_META[b.id] || {};
            return { id: b.id, name: meta.name || b.id, emoji: meta.emoji || b.emoji || '🔒', desc: meta.desc || '', earned: b.earned, earnedAt: b.earnedAt, date: b.earnedAt };
          });
        }
      } catch (_) {}
    }
    // Empty fallback — all badges locked, no fake earned data
    return _emptyBadges();
  }

  /** Render SVG Distance Trend Line Chart */
  function _renderDistanceSvgChart(monthlyData) {
    var data = (monthlyData && monthlyData.length) ? monthlyData : [18, 34, 42, 68, 85, 92, 45];
    var maxVal = Math.max.apply(null, data) || 100;
    var width = 360, height = 120, padLeft = 30, padBottom = 20;
    var chartW = width - padLeft - 10, chartH = height - padBottom - 10;
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul'];

    var points = [];
    for (var i = 0; i < data.length; i++) {
      var x = padLeft + (i / (data.length - 1)) * chartW;
      var y = (height - padBottom) - (data[i] / maxVal) * chartH;
      points.push({ x: x, y: y, val: data[i], label: months[i] || ('M' + (i + 1)) });
    }

    // SVG path construction
    var pathD = 'M ' + points[0].x + ' ' + points[0].y;
    for (var j = 1; j < points.length; j++) {
      var cx = (points[j - 1].x + points[j].x) / 2;
      pathD += ' C ' + cx + ' ' + points[j - 1].y + ', ' + cx + ' ' + points[j].y + ', ' + points[j].x + ' ' + points[j].y;
    }

    var areaD = pathD + ' L ' + points[points.length - 1].x + ' ' + (height - padBottom) + ' L ' + points[0].x + ' ' + (height - padBottom) + ' Z';

    var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;height:auto;overflow:visible;">'
      + '<defs>'
      +   '<linearGradient id="distGrad" x1="0" y1="0" x2="0" y2="1">'
      +     '<stop offset="0%" stop-color="#06b6d4" stop-opacity="0.35"/>'
      +     '<stop offset="100%" stop-color="#06b6d4" stop-opacity="0.0"/>'
      +   '</linearGradient>'
      + '</defs>'
      // Grid horizontal lines
      + '<line x1="' + padLeft + '" y1="' + (height - padBottom) + '" x2="' + width + '" y2="' + (height - padBottom) + '" stroke="rgba(255,255,255,0.1)" stroke-width="1"/>'
      + '<line x1="' + padLeft + '" y1="' + (10) + '" x2="' + width + '" y2="' + (10) + '" stroke="rgba(255,255,255,0.04)" stroke-dasharray="3,3" stroke-width="1"/>'
      // Area fill
      + '<path d="' + areaD + '" fill="url(#distGrad)" />'
      // Line stroke
      + '<path d="' + pathD + '" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="2.5" stroke-linecap="round" />';

    // Data points & Month Labels
    for (var k = 0; k < points.length; k++) {
      var pt = points[k];
      svg += '<circle class="sp-chart-dp" data-month="' + pt.label + '" data-value="' + pt.val + '" cx="' + pt.x + '" cy="' + pt.y + '" r="3.5" fill="var(--card,#111a2e)" stroke="var(--accent,#06b6d4)" stroke-width="2" style="cursor:pointer;transition:r 0.15s ease;" />'
        + '<text x="' + pt.x + '" y="' + (height - 4) + '" font-size="9" fill="var(--text-secondary,#94a3b8)" text-anchor="middle" font-family="Inter,sans-serif">' + pt.label + '</text>';
    }
    svg += '</svg>';
    return svg;
  }

  /** Render SVG Elevation Histogram Bar Chart */
  var MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul'];

  function _renderElevationSvgBars(monthlyElev) {
    var data = (monthlyElev && monthlyElev.length) ? monthlyElev : [240, 480, 620, 950, 1100, 1260, 500];
    var maxVal = Math.max.apply(null, data) || 1500;
    var width = 360, height = 100, padLeft = 20, padBottom = 18;
    var months = MONTHS_SHORT;
    var chartW = width - padLeft - 10, chartH = height - padBottom - 10;
    var barW = (chartW / data.length) - 6;

    var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;height:auto;overflow:visible;">'
      + '<defs>'
      +   '<linearGradient id="elevGrad" x1="0" y1="0" x2="0" y2="1">'
      +     '<stop offset="0%" stop-color="var(--warning,#f59e0b)" stop-opacity="0.9"/>'
      +     '<stop offset="100%" stop-color="var(--warning,#d97706)" stop-opacity="0.3"/>'
      +   '</linearGradient>'
      + '</defs>';

    for (var i = 0; i < data.length; i++) {
      var x = padLeft + i * (barW + 6);
      var barH = (data[i] / maxVal) * chartH;
      var y = (height - padBottom) - barH;
      svg += '<rect class="sp-chart-bar" data-month="' + months[i] + '" data-value="' + data[i] + '" x="' + x + '" y="' + y + '" width="' + barW + '" height="' + barH + '" rx="4" fill="url(#elevGrad)" style="cursor:pointer;transition:opacity 0.15s ease;" opacity="0.9"/>'
        + '<text x="' + (x + barW / 2) + '" y="' + (y - 4) + '" font-size="8" fill="var(--warning,#f59e0b)" font-weight="700" text-anchor="middle" font-family="Inter,sans-serif">' + data[i] + 'm</text>';
    }
    svg += '</svg>';
    return svg;
  }

  /** Find the nearest unlockable badge — unearned badge closest to its threshold. */
  function _findNearestUnlock(badges, stats) {
    if (!badges || !stats) return null;
    var best = null, bestProgress = -1;
    // Threshold map: for each badge, how many trips / km needed?
    var thresholds = {
      'first_trip':      { type: 'trips', target: 1,    label: 'first trip' },
      'pathfinder':      { type: 'trips', target: 5,    label: '5 trips' },
      'ten_trips':       { type: 'trips', target: 10,   label: '10 trips' },
      'pioneer':         { type: 'trips', target: 25,   label: '25 trips' },
      'hundred_km':      { type: 'km',    target: 100,  label: '100 km' },
      'five_hundred_km': { type: 'km',    target: 500,  label: '500 km' }
    };
    for (var i = 0; i < badges.length; i++) {
      var b = badges[i];
      if (b.earned) continue;
      var t = thresholds[b.id];
      if (!t) continue;
      var progress = 0;
      if (t.type === 'trips' && stats.tripsCount < t.target) {
        progress = stats.tripsCount / t.target;
      } else if (t.type === 'km' && stats.totalDistance < t.target) {
        progress = stats.totalDistance / t.target;
      }
      if (progress > bestProgress) {
        bestProgress = progress;
        best = { badge: b, progress: progress, threshold: t };
      }
    }
    return best;
  }

  /** Build a human-readable "nearest unlock" string */
  function _nearestUnlockHtml(nearest) {
    if (!nearest) return '';
    var b = nearest.badge;
    var t = nearest.threshold;
    var remaining = 0;
    if (t.type === 'trips') remaining = Math.max(0, t.target - (nearest._statsTrips || 0));
    else remaining = Math.max(0, t.target - (nearest._statsDist || 0));
    var label = remaining + ' ' + (t.type === 'trips' ? 'more trip' + (remaining !== 1 ? 's' : '') : 'more km') + ' to unlock ' + (b.name || b.id);
    var pct = Math.min(99, Math.round(nearest.progress * 100));
    return '<div class="sp-next-achieve">'
      + '<div class="sp-next-label">🔜 Next Achievement</div>'
      + '<div class="sp-next-text">' + _esc(label) + '</div>'
      + '<div class="sp-next-bar">'
      +   '<div class="sp-next-fill animated" style="width:' + pct + '%;"></div>'
      + '</div>'
      + '</div>';
  }

  /** Open detail subpanel for an achievement badge */
  function _openBadgeDetailSubpanel(badgeObj) {
    if (!badgeObj) return;
    var title = badgeObj.name || badgeObj.id;
    var emoji = badgeObj.emoji || '🏅';
    var statusText = badgeObj.earned ? ('Unlocked on ' + (badgeObj.date || badgeObj.earnedAt || '—')) : ('Not yet unlocked');
    var statusClass = badgeObj.earned ? 'sp-detail-status-earned' : 'sp-detail-status-locked';

    var detailHtml = '<div class="sp-detail-wrap">'
      + '<div class="sp-detail-hero">'
      +   '<div class="sp-detail-ico">' + emoji + '</div>'
      +   '<div>'
      +     '<div class="sp-detail-name">' + _esc(title) + '</div>'
      +     '<div class="sp-detail-status ' + statusClass + '">' + statusText + '</div>'
      +   '</div>'
      + '</div>'
      + '<div class="sp-detail-body">'
      +   '<p><strong>Criteria:</strong> ' + _esc(badgeObj.desc || 'Complete trail achievements to unlock.') + '</p>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('badge-detail', {
        title: title,
        icon: emoji,
        props: { html: detailHtml, badge: badgeObj }
      });
    } else {
      console.warn('[StatsPanel] Inspector subpanel unavailable — showing badge in console:', title, statusText, badgeObj.desc);
    }
  }

  function _buildHtml(props) {
    _injectStyles();
    var stats = _readStats();
    var badges = _readAchievements();

    var earnedCount = 0;
    for (var i = 0; i < badges.length; i++) {
      if (badges[i].earned) earnedCount++;
    }
    var totalCount = badges.length || 12;
    var percent = Math.round(totalCount > 0 ? (earnedCount / totalCount) * 100 : 0);
    var level = stats.level || 'Trailblazer';

    // Compute nearest unlock for condensed view
    var nearestUnlock = _findNearestUnlock(badges, stats);
    if (nearestUnlock) {
      nearestUnlock._statsTrips = stats.tripsCount;
      nearestUnlock._statsDist = stats.totalDistance;
    }

    // ── Condensed view ──
    var html = '<div class="sheet-condensed sp-container">';

    // Hero header
    html += '<div class="sp-hero">'
      + '<span class="sp-hero-icon" aria-hidden="true">🏆</span>'
      + '<div class="sp-hero-title">' + _t('stats.panel.title') + '</div>'
      + '<div class="sp-hero-sub">' + _esc(level) + ' ' + _t('stats.panel.level') + ' · ' + earnedCount + ' ' + _t('stats.panel.of') + ' ' + totalCount + ' ' + _t('stats.panel.achievements.unlocked') + '</div>'
      + '</div>';

    // Mini Stats (3-across glass tiles)
    html += '<div class="sp-metrics">'
      + '<div class="sp-card sp-metric sp-metric-spacer"><div class="sp-metric-val" style="color:var(--text-primary,#f8fafc);">' + stats.tripsCount + '</div><div class="sp-metric-lbl">' + _t('stats.panel.trips') + '</div></div>'
      + '<div class="sp-card sp-metric sp-metric-cyan"><div class="sp-metric-val" style="color:var(--accent,#06b6d4);">' + stats.totalDistance + '</div><div class="sp-metric-lbl">' + _t('stats.panel.distance.km') + '</div></div>'
      + '<div class="sp-card sp-metric sp-metric-amber"><div class="sp-metric-val" style="color:var(--warning,#f59e0b);">' + stats.avgBaseWeight.toFixed(1) + '</div><div class="sp-metric-lbl">' + _t('stats.panel.avg.base.kg') + '</div></div>'
      + '</div>';

    // Nearest unlock progress (only if not all badges earned)
    if (nearestUnlock && earnedCount < totalCount) {
      html += _nearestUnlockHtml(nearestUnlock);
    } else if (earnedCount === 0 && !stats.hasData) {
      html += '<div class="sp-empty">'
        + '<div class="sp-empty-icon">🗺️</div>'
        + '<div class="sp-empty-title">' + _t('stats.panel.no.trips') + '</div>'
        + '<div class="sp-empty-desc">Log your first trip to unlock achievements and see lifetime stats.</div>'
        + '</div>';
    }

    // Achievement Conic Donut Row
    html += '<div class="sp-donut-row">'
      + '<div class="sp-donut" style="background:conic-gradient(var(--accent,#06b6d4) 0% ' + percent + '%, rgba(255,255,255,0.06) ' + percent + '% 100%);">'
      +   '<div class="sp-donut-inner">'
      +     '<div class="sp-donut-pct">' + percent + '%</div>'
      +   '</div>'
      + '</div>'
      + '<div class="sp-donut-info">'
      +   '<div class="sp-donut-tier">' + _esc(level) + ' Tier</div>'
      +   '<div class="sp-donut-sub">' + earnedCount + ' of ' + totalCount + ' achievements unlocked</div>'
      + '</div>'
      + '</div>';

    // Recent Badges Strip
    html += '<div class="sp-badge-section">'
      + '<div class="sp-badge-label">' + _t('stats.panel.recent.badges') + '</div>'
      + '<div class="sp-badge-strip">';
    for (var j = 0; j < Math.min(badges.length, 6); j++) {
      var b = badges[j];
      var badgeCls = b.earned ? 'sp-badge-slot sp-badge-earned' : 'sp-badge-slot sp-badge-locked';
      html += '<div class="stats-badge-clickable ' + badgeCls + '" data-badge-idx="' + j + '" role="button" tabindex="0" aria-label="' + _esc(b.name || b.id) + '">'
        + (b.earned ? b.emoji : '🔒')
        + '</div>';
    }
    html += '</div></div>';

    // CTA
    html += '<div class="sp-cta-row">'
      + '<button type="button" class="panel-open-full-btn" id="stats-panel-open-full">'
      + '<span style="font-size:15px">⛶</span>' + _t('stats.panel.open.full') + ''
      + '</button>'
      + '</div>'
      + '</div>'; // end condensed

    // ── Full-only view ──
    html += '<div class="sheet-full-only sp-full">';

    // ── Hero banner ──────────────────────────────────────────────
    html += '<div style="display:flex;flex-direction:column;gap:10px;margin-bottom:18px;padding:16px 18px;background:radial-gradient(ellipse 120% 70% at 0% 50%,rgba(6,182,212,0.06) 0%,transparent 70%),var(--glass,rgba(15,23,42,0.5));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-left:3px solid var(--accent,#06b6d4);border-radius:var(--radius,12px);">'
    + '<div style="display:flex;align-items:center;gap:10px;">'
    +   '<div style="width:36px;height:36px;border-radius:var(--radius-sm,8px);display:flex;align-items:center;justify-content:center;font-size:18px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);flex-shrink:0;">🏆</div>'
    +   '<div>'
    +     '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:15px;color:var(--text-primary,#f8fafc);letter-spacing:0.2px;">' + _esc(level) + ' Level &bull; Lifetime Stats</div>'
    +     '<div style="font-size:11.5px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Your hiking milestones and achievements at a glance</div>'
    +   '</div>'
    + '</div>'
    + '<div style="display:flex;gap:6px;flex-wrap:wrap;padding-top:10px;border-top:1px solid rgba(255,255,255,0.06);">'
    +   '<span style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:6px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.05);font-size:10px;font-weight:600;color:var(--text-secondary,#94a3b8);"><span style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:12px;color:var(--accent,#06b6d4);font-variant-numeric:tabular-nums;">' + stats.tripsCount + '</span> trips</span>'
    +   '<span style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:6px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.05);font-size:10px;font-weight:600;color:var(--text-secondary,#94a3b8);"><span style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:12px;color:var(--accent,#06b6d4);font-variant-numeric:tabular-nums;">' + stats.totalDistance + '</span> km</span>'
    +   '<span style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:6px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.05);font-size:10px;font-weight:600;color:var(--text-secondary,#94a3b8);"><span style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:12px;color:var(--warning,#f59e0b);font-variant-numeric:tabular-nums;">' + (stats.totalElevation / 1000).toFixed(1) + 'k</span> elev</span>'
    +   '<span style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:6px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.05);font-size:10px;font-weight:600;color:var(--text-secondary,#94a3b8);"><span style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:12px;color:var(--success,#10b981);font-variant-numeric:tabular-nums;">' + stats.avgBaseWeight.toFixed(1) + '</span> kg base</span>'
    +   '<span style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:6px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.05);font-size:10px;font-weight:600;color:var(--text-secondary,#94a3b8);"><span style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:12px;color:rgba(167,139,250,1);font-variant-numeric:tabular-nums;">' + earnedCount + '/' + totalCount + '</span> ach.</span>'
    + '</div>'
    + '</div>';

    // SVG Distance Line Chart Card
    html += '<div class="sp-card sp-chart-card">'
      + '<div class="sp-chart-head">'
      +   '<div class="sp-chart-title">' + _t('stats.panel.chart.distance') + '</div>'
      +   '<div class="sp-chart-total sp-chart-total-cyan">' + stats.totalDistance + ' km Total</div>'
      + '</div>'
      + _renderDistanceSvgChart(stats.monthlyDistance)
      + '</div>';

    // SVG Elevation Histogram Card
    html += '<div class="sp-card sp-chart-card">'
      + '<div class="sp-chart-head">'
      +   '<div class="sp-chart-title">' + _t('stats.panel.chart.elevation') + '</div>'
      +   '<div class="sp-chart-total sp-chart-total-amber">' + stats.totalElevation + ' m Climbed</div>'
      + '</div>'
      + _renderElevationSvgBars(stats.monthlyElevation)
      + '</div>';

    // Achievements Gallery Card
    html += '<div class="sp-card sp-chart-card">'
      + '<div class="sp-chart-head">'
      +   '<div class="sp-chart-title">' + _t('stats.panel.gallery.title') + '</div>'
      +   '<span class="sp-chart-total" style="color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:700;">' + earnedCount + ' / ' + totalCount + ' unlocked</span>'
      + '</div>'
      + '<div class="sp-gallery">';
    for (var k = 0; k < badges.length; k++) {
      var badge = badges[k];
      var gCls = badge.earned ? 'sp-gallery-item sp-gallery-earned stats-badge-clickable' : 'sp-gallery-item sp-gallery-locked stats-badge-clickable';
      var gStatusCls = badge.earned ? 'sp-gallery-status sp-gallery-status-earned' : 'sp-gallery-status sp-gallery-status-locked';
      html += '<div class="' + gCls + '" data-badge-idx="' + k + '" role="button" tabindex="0" aria-label="' + _esc(badge.name || badge.id) + '">'
        + '<div class="sp-gallery-emoji">' + (badge.earned ? badge.emoji : '🔒') + '</div>'
        + '<div class="sp-gallery-name">' + _esc(badge.name || badge.id) + '</div>'
        + '<div class="' + gStatusCls + '">' + (badge.earned ? 'Unlocked' : 'Locked') + '</div>'
        + '</div>';
    }
    html += '</div></div>';
    html += '</div>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    _injectStyles();
    var badges = _readAchievements();
    slotEl.innerHTML = _buildHtml(props);

    var cta = slotEl.querySelector('#stats-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // Chart tooltip logic
    var tooltip = null;
    var createTooltip = function () {
      if (tooltip) return;
      tooltip = document.createElement('div');
      tooltip.className = 'sp-chart-tooltip';
      tooltip.setAttribute('role', 'tooltip');
      document.body.appendChild(tooltip);
    };
    var showTooltip = function (ev, label, value, unit) {
      createTooltip();
      tooltip.innerHTML = '<div class="tt-label">' + label + '</div><div class="tt-value">' + value + (unit ? ' ' + unit : '') + '</div>';
      tooltip.classList.add('visible');
      var x = (ev.clientX || ev.pageX || 0) + 12;
      var y = (ev.clientY || ev.pageY || 0) - 40;
      tooltip.style.left = x + 'px';
      tooltip.style.top = y + 'px';
    };
    var hideTooltip = function () {
      if (tooltip) tooltip.classList.remove('visible');
    };

    slotEl.addEventListener('mouseover', function (ev) {
      var dp = ev.target.closest('.sp-chart-dp');
      if (dp) {
        showTooltip(ev, dp.getAttribute('data-month'), dp.getAttribute('data-value'), 'km');
        return;
      }
      var bar = ev.target.closest('.sp-chart-bar');
      if (bar) {
        showTooltip(ev, bar.getAttribute('data-month'), bar.getAttribute('data-value'), 'm');
      }
    });
    slotEl.addEventListener('mouseout', function (ev) {
      if (ev.target.closest('.sp-chart-dp') || ev.target.closest('.sp-chart-bar')) hideTooltip();
    });
    slotEl.addEventListener('mousemove', function (ev) {
      if (tooltip && tooltip.classList.contains('visible')) {
        tooltip.style.left = (ev.clientX + 12) + 'px';
        tooltip.style.top = (ev.clientY - 40) + 'px';
      }
    });

    // Wire badge item click → open detail subpanel
    var clickables = slotEl.querySelectorAll('.stats-badge-clickable');
    for (var m = 0; m < clickables.length; m++) {
      (function (el) {
        el.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var idx = parseInt(el.getAttribute('data-badge-idx'), 10);
          if (!isNaN(idx) && badges[idx]) {
            _openBadgeDetailSubpanel(badges[idx]);
          }
        });
        // Keyboard support
        el.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            var idx = parseInt(el.getAttribute('data-badge-idx'), 10);
            if (!isNaN(idx) && badges[idx]) {
              _openBadgeDetailSubpanel(badges[idx]);
            }
          }
        });
      })(clickables[m]);
    }
  }

  function unmount() {}
  function refresh(slotEl, props) {
    mount(slotEl, props);
  }

  var StatsPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (props) {
      return _buildHtml(props);
    }
  };

  if (typeof window !== 'undefined') {
    window.StatsPanel = StatsPanel;
  }
})();
