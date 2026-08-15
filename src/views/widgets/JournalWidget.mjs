/**
 * JournalWidget.mjs — Main canvas & dashboard Trip Journal widget.
 * ================================================================
 *
 * Progressive Disclosure Architecture with Sticky Mini-TOC & One-Tap Logging:
 *   - Sticky Mini-TOC quick-jump bar for fast navigation & section toggling.
 *   - Always-visible Core Cards: Rating & Mood, Moments Timeline, Activity Metrics, Gear Delta.
 *   - Collapsible Detail Cards: Adventure Crew, Hydration, Weather Feedback, Links, Reflections.
 *   - One-Tap quick logging for common trail moments, vibe, weather, terrain, and morale.
 *   - Targeted DOM updates (zero full re-mounts on inputs/actions).
 *
 * Public API:
 *   mountJournalWidget(slotEl, props) -> fills slot.innerHTML + wires handlers
 *   unmountJournalWidget(slotEl) -> clears slot
 */

'use strict';

// ── Shared Helpers & Storage Interface ───────────────────────────────────

var STORAGE_KEY = 'td_active_trip_journal';
var CURRENT_SCHEMA_VERSION = 1;

function _generateId(prefix) {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.generateId === 'function') {
    return window.JournalService.generateId(prefix);
  }
  prefix = prefix || 'id';
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 7);
}

function _createEmptyDay(dayKey, title) {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.createEmptyDay === 'function') {
    return window.JournalService.createEmptyDay(dayKey, title);
  }
  return {
    title: title || '',
    rating: 0,
    mood: '',
    sleep: '',
    energy: '',
    crewMorale: '',
    crewNotes: '',
    distance: '',
    elevation: '',
    movingTime: '',
    avgPace: '',
    terrain: '',
    waterConsumed: '',
    electrolytes: '',
    springsFound: '',
    hydrationNotes: '',
    plannedWeight: '',
    actualWeight: '',
    gearDelta: '',
    gearNotes: '',
    predictedCondition: '',
    predictedMinTemp: '',
    predictedMaxTemp: '',
    actualCondition: '',
    actualMinTemp: '',
    actualMaxTemp: '',
    weatherNotes: '',
    links: [],
    notes: '',
    tags: [],
    moments: []
  };
}

function _readState() {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.readJournalState === 'function') {
    return window.JournalService.readJournalState();
  }
  var state = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) state = JSON.parse(raw);
    }
  } catch (_) {}

  if (!state || !state.days) {
    state = {
      version: CURRENT_SCHEMA_VERSION,
      tripName: '',
      activeDay: 'D0',
      days: { D0: _createEmptyDay('D0') }
    };
  }
  if (!state.activeDay) state.activeDay = 'D0';
  if (!state.days[state.activeDay]) state.days[state.activeDay] = _createEmptyDay(state.activeDay);
  return state;
}

function _saveState(state) {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.saveJournalState === 'function') {
    window.JournalService.saveJournalState(state);
    return;
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      state.version = CURRENT_SCHEMA_VERSION;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch (_) {}
}

function _calculateDelta(planned, actual) {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.calculateGearDelta === 'function') {
    return window.JournalService.calculateGearDelta(planned, actual);
  }
  var p = parseFloat(String(planned || '').replace(/[^0-9.-]/g, ''));
  var a = parseFloat(String(actual || '').replace(/[^0-9.-]/g, ''));
  if (isNaN(p) || isNaN(a)) return '';
  var diff = a - p;
  var sign = diff > 0 ? '+' : '';
  return sign + diff.toFixed(1) + ' kg';
}

// ── CSS Injection ────────────────────────────────────────────────────────

function _injectCSS() {
  if (typeof document === 'undefined') return;
  if (document.querySelector && document.querySelector('style[data-journal-css]')) return;

  var css =
    '/* ── Journal Widget Styles ───────────────────────────────────────── */' +
    '.journal-widget, .journal-full-widget { width:100%; box-sizing:border-box; }' +
    '.journal-widget *, .journal-full-widget * { box-sizing:border-box; }' +
    '.journal-widget button, .journal-full-widget button, .jw-panel button, .jf-card button { margin:0 !important; width:auto; border:none; outline:none; font-family:inherit; }' +
    '.journal-widget input, .journal-widget select, .journal-widget textarea, .journal-full-widget input, .journal-full-widget select, .journal-full-widget textarea, .jw-panel input, .jw-panel select, .jw-panel textarea { margin:0 !important; font-family:inherit; }' +
    '.jw-panel { width:100%; box-sizing:border-box; padding:4px 0; }' +
    '[data-widget-state="mini"] .jw-panel { display:none !important; }' +
    '.journal-panel-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid rgba(255,255,255,0.08); flex-wrap:wrap; gap:8px; }' +
    '.journal-panel-header .h { display:flex; align-items:center; gap:8px; margin:0; }' +
    '.journal-panel-header .emoji { font-size:18px; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.4)); }' +
    '.journal-panel-header .title { font-family:"Sora",sans-serif; font-weight:800; font-size:14px; background:linear-gradient(135deg,#f8fafc,#cbd5e1); -webkit-background-clip:text; -webkit-text-fill-color:transparent; margin:0; }' +
    '.journal-day-nav { display:inline-flex; align-items:center; gap:4px; background:rgba(0,0,0,0.35); padding:3px; border-radius:10px; border:1px solid rgba(255,255,255,0.08); backdrop-filter:blur(6px); margin:0 !important; overflow-x:auto; max-width:100%; flex-wrap:nowrap; -webkit-overflow-scrolling:touch; }' +
    '.journal-day-btn { padding:4px 10px !important; border-radius:7px; font-size:11px; font-weight:800; color:var(--text-secondary,#94a3b8); background:transparent; border:none; cursor:pointer; font-family:inherit; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); margin:0 !important; display:inline-flex; align-items:center; justify-content:center; line-height:1.2; white-space:nowrap; }' +
    '.journal-day-btn:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.08); transform:translateY(-1px); }' +
    '.journal-day-btn.active { background:linear-gradient(135deg,rgba(6,182,212,0.25),rgba(56,189,248,0.2)) !important; color:#38bdf8 !important; box-shadow:0 0 12px rgba(6,182,212,0.25), 0 0 0 1px rgba(6,182,212,0.45); }' +
    '/* Mini-TOC Quick Jump Bar */' +
    '.jw-mini-toc { display:flex; align-items:center; gap:6px; overflow-x:auto; padding:4px 0 12px; margin-bottom:12px; border-bottom:1px solid rgba(255,255,255,0.06); -webkit-overflow-scrolling:touch; }' +
    '.jw-toc-btn { display:inline-flex; align-items:center; gap:5px; padding:5px 10px !important; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.07); color:var(--text-secondary,#94a3b8); font-size:10.5px; font-weight:750; cursor:pointer; white-space:nowrap; transition:all 0.18s ease; }' +
    '.jw-toc-btn:hover { background:rgba(255,255,255,0.08); border-color:rgba(255,255,255,0.18); color:var(--text-primary,#f8fafc); transform:translateY(-1px); }' +
    '.jw-toc-btn.active-toc { background:rgba(6,182,212,0.14); border-color:rgba(6,182,212,0.35); color:#38bdf8; }' +
    '.journal-section { background:linear-gradient(135deg,rgba(15,23,42,0.7),rgba(30,41,59,0.5)); border:1px solid rgba(255,255,255,0.08); border-radius:14px; margin-bottom:12px; overflow:hidden; transition:all 0.22s cubic-bezier(0.16,1,0.3,1); backdrop-filter:blur(10px); }' +
    '.journal-section:hover { border-color:rgba(255,255,255,0.18); box-shadow:0 6px 24px rgba(0,0,0,0.35); transform:translateY(-1px); }' +
    '.journal-section.collapsed .journal-section-body { display:none; }' +
    '.journal-section-body { padding:14px 16px 16px; }' +
    '.journal-section.sec-cyan { border-left:3.5px solid #06b6d4; background:linear-gradient(90deg,rgba(6,182,212,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-orange { border-left:3.5px solid #f97316; background:linear-gradient(90deg,rgba(249,115,22,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-purple { border-left:3.5px solid #a855f7; background:linear-gradient(90deg,rgba(168,85,247,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-green { border-left:3.5px solid #10b981; background:linear-gradient(90deg,rgba(16,185,129,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-blue { border-left:3.5px solid #38bdf8; background:linear-gradient(90deg,rgba(56,189,248,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-yellow { border-left:3.5px solid #f59e0b; background:linear-gradient(90deg,rgba(245,158,11,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-violet { border-left:3.5px solid #8b5cf6; background:linear-gradient(90deg,rgba(139,92,246,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-red { border-left:3.5px solid #ef4444; background:linear-gradient(90deg,rgba(239,68,68,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section-title { display:flex; align-items:center; justify-content:space-between; padding:12px 16px; cursor:pointer; font-size:11.5px; font-weight:850; text-transform:uppercase; letter-spacing:0.8px; transition:background 0.18s ease; user-select:none; border-bottom:1px solid rgba(255,255,255,0.06); }' +
    '.journal-section-title:hover { background:rgba(255,255,255,0.04); }' +
    '.journal-section-title-left { display:flex; align-items:center; gap:8px; }' +
    '.journal-section-title .section-icon { font-size:15px; width:22px; text-align:center; }' +
    '.journal-section-title .section-badge { font-size:9px; font-weight:800; padding:2px 8px; border-radius:6px; background:rgba(255,255,255,0.08); color:var(--text-tertiary,#64748b); text-transform:uppercase; letter-spacing:0.5px; }' +
    '.journal-section-title .section-badge.done { background:rgba(16,185,129,0.18); color:#34d399; border:1px solid rgba(16,185,129,0.3); }' +
    '.jfield-lbl { font-size:11px; font-weight:750; color:var(--text-secondary,#94a3b8); margin-bottom:5px; display:flex; justify-content:space-between; align-items:center; }' +
    '.jfield-lbl .hint { font-size:9.5px; color:var(--text-tertiary,#64748b); font-weight:500; }' +
    '.jinput { width:100%; background:rgba(0,0,0,0.32); border:1px solid rgba(255,255,255,0.1); border-radius:9px; color:var(--text-primary,#f8fafc); padding:8px 11px; font-size:12px; outline:none; transition:all 0.15s ease; }' +
    '.jinput:focus { border-color:#06b6d4; box-shadow:0 0 0 3px rgba(6,182,212,0.18); }' +
    '.jinput::placeholder { color:var(--text-tertiary,#64748b); }' +
    'textarea.jinput { resize:vertical; min-height:60px; line-height:1.45; }' +
    '.jrating-box { display:flex; align-items:center; justify-content:space-between; background:rgba(0,0,0,0.25); border:1px solid rgba(255,255,255,0.06); border-radius:9px; padding:8px 12px; margin-top:8px; }' +
    '.jstars-row { display:flex; gap:5px; font-size:18px; cursor:pointer; }' +
    '.jstar { color:rgba(255,255,255,0.2); transition:all 0.15s ease; }' +
    '.jstar.active { color:#f59e0b; filter:drop-shadow(0 0 6px rgba(245,158,11,0.45)); transform:scale(1.08); }' +
    '.jpill-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:7px; margin-bottom:10px; }' +
    '.jpill-btn { padding:8px 6px !important; border-radius:10px; border:1px solid rgba(255,255,255,0.08); background:rgba(255,255,255,0.035); color:var(--text-secondary,#94a3b8); font-size:11px; font-weight:750; cursor:pointer; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); display:flex; flex-direction:column; align-items:center; gap:4px; font-family:inherit; margin:0 !important; width:100% !important; }' +
    '.jpill-btn:hover { background:rgba(255,255,255,0.08); border-color:rgba(255,255,255,0.2); transform:translateY(-1px); }' +
    '.jpill-btn.active { background:linear-gradient(135deg,rgba(6,182,212,0.22),rgba(56,189,248,0.18)) !important; border-color:rgba(6,182,212,0.5) !important; color:#38bdf8 !important; box-shadow:0 0 12px rgba(6,182,212,0.25); }' +
    '.jpill-btn .emo { font-size:17px; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.3)); }' +
    '/* One-Tap Quick Chips */' +
    '.jw-quick-moments-row { display:flex; flex-wrap:wrap; gap:5px; margin-bottom:10px; }' +
    '.jw-quick-chip { display:inline-flex; align-items:center; gap:4px; padding:4px 9px !important; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08); font-size:10.5px; font-weight:750; color:var(--text-secondary,#94a3b8); cursor:pointer; transition:all 0.16s ease; }' +
    '.jw-quick-chip:hover { background:rgba(6,182,212,0.15); border-color:rgba(6,182,212,0.35); color:#38bdf8; transform:translateY(-1px); }' +
    '.jstat-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(85px,1fr)); gap:8px; margin-bottom:10px; }' +
    '.jstat-tile { background:rgba(0,0,0,0.28); border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:8px 10px; text-align:center; backdrop-filter:blur(6px); display:flex; flex-direction:column; gap:4px; position:relative; }' +
    '.jstat-tile .lbl { font-size:8.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.8px; color:var(--text-tertiary,#64748b); }' +
    '.jstat-tile input.val-input { background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.08); border-radius:6px; color:var(--text-primary,#f8fafc); font-family:"Sora",sans-serif; font-weight:850; font-size:12px; text-align:center; padding:4px 6px; width:100%; outline:none; transition:border-color 0.15s ease; }' +
    '.jstat-tile input.val-input:focus { border-color:#06b6d4; }' +
    '.jstat-tile .val-badge { font-family:"Sora",sans-serif; font-weight:850; font-size:12px; padding:4px; border-radius:6px; background:rgba(16,185,129,0.12); color:#34d399; }' +
    '.jcompare-box { background:rgba(0,0,0,0.25); border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:10px 12px; margin-bottom:10px; }' +
    '.jcompare-row { display:flex; align-items:center; justify-content:space-between; font-size:11px; margin-bottom:6px; gap:8px; }' +
    '.jcompare-k { color:var(--text-tertiary,#64748b); font-weight:750; font-size:10px; text-transform:uppercase; letter-spacing:0.6px; }' +
    '.jcompare-v { color:#38bdf8; font-weight:800; font-family:"Sora",sans-serif; font-size:11.5px; }' +
    '.jmoment-row { background:rgba(255,255,255,0.035); border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:8px 12px; margin-bottom:7px; display:flex; gap:10px; align-items:center; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); }' +
    '.jmoment-row:hover { background:rgba(255,255,255,0.06); border-color:rgba(255,255,255,0.15); transform:translateX(3px); }' +
    '.jmoment-ico { font-size:17px; flex-shrink:0; }' +
    '.jmoment-txt { flex:1; font-size:12px; color:var(--text-primary,#f8fafc); min-width:0; }' +
    '.jmoment-time { font-size:9.5px; font-weight:800; color:#38bdf8; background:rgba(56,189,248,0.12); padding:2px 6px; border-radius:5px; border:1px solid rgba(56,189,248,0.22); }' +
    '.jmoment-del { background:transparent; border:none; color:var(--text-tertiary,#64748b); cursor:pointer; font-size:12px; padding:2px 4px; border-radius:4px; margin:0 !important; width:auto !important; }' +
    '.jmoment-del:hover { color:#ef4444; background:rgba(239,68,68,0.15); }' +
    '.jadd-bar { display:flex; gap:7px; align-items:center; background:rgba(0,0,0,0.3); padding:5px; border-radius:10px; border:1px solid rgba(255,255,255,0.08); margin-top:8px; }' +
    '.jico-btn { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); border-radius:7px; padding:6px 9px !important; font-size:16px; cursor:pointer; margin:0 !important; width:auto !important; }' +
    '.jbtn-add { padding:7px 14px !important; border-radius:7px; border:1px solid rgba(6,182,212,0.45); background:linear-gradient(135deg,rgba(6,182,212,0.25),rgba(56,189,248,0.2)); color:#38bdf8; font-size:11px; font-weight:800; cursor:pointer; font-family:inherit; transition:all 0.18s ease; white-space:nowrap; margin:0 !important; width:auto !important; }' +
    '.jbtn-add:hover { background:rgba(6,182,212,0.35); border-color:rgba(6,182,212,0.6); transform:translateY(-1px); }' +
    '.jlink-row { display:flex; align-items:center; gap:8px; background:rgba(0,0,0,0.28); border:1px solid rgba(255,255,255,0.07); border-radius:9px; padding:7px 10px; margin-bottom:6px; font-size:11.5px; }' +
    '.jlink-badge { font-size:10px; font-weight:800; color:#38bdf8; background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.25); padding:2px 7px; border-radius:5px; white-space:nowrap; }' +
    '.jlink-url { flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--text-secondary,#94a3b8); }' +
    '.jtags-wrap { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }' +
    '.jtag { display:inline-flex; align-items:center; gap:5px; padding:3px 9px; font-size:10.5px; font-weight:800; background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.25); color:#38bdf8; border-radius:6px; }' +
    '.jtag .jx { font-size:10px; cursor:pointer; opacity:0.7; }' +
    '.jtag .jx:hover { opacity:1; color:#ef4444; }';

  var styleEl = document.createElement('style');
  styleEl.setAttribute('data-journal-css', '1');
  styleEl.textContent = css;
  document.head.appendChild(styleEl);
}

function _esc(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function mountJournalWidget(slotEl, props) {
  props = props || {};
  if (!slotEl) return;
  _injectCSS();

  var state = _readState();
  var activeDayKey = state.activeDay || 'D0';
  if (!state.days[activeDayKey]) {
    state.days[activeDayKey] = _createEmptyDay(activeDayKey);
  }
  var dayData = state.days[activeDayKey];
  var title = dayData.title || (activeDayKey + ' — Daily Log');
  var ratingVal = Number(dayData.rating) || 0;

  var miniPreview = '<div class="widget-mini-preview" style="gap:8px; display:flex; align-items:center; padding:4px 2px;">' +
    '<span style="font-size:16px;" aria-hidden="true">📓</span>' +
    '<span style="font-size:12px; font-weight:700; color:var(--text-primary,#f8fafc); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + _esc(title) + '</span>' +
    '<span style="font-size:10px; font-weight:800; color:var(--accent,#06b6d4); margin-left:auto; background:rgba(6,182,212,0.12); padding:2px 6px; border-radius:4px;">' + _esc(activeDayKey) + '</span>' +
  '</div>';

  var headerHtml = (typeof window !== 'undefined' && window.BaseWidget && typeof window.BaseWidget.header === 'function')
    ? window.BaseWidget.header('📓', 'Trip Journal', null, { titleId: 'jw-title', i18nKey: 'widget.title.journal' })
    : '';

  var bodyHtml = '<div class="jw-panel">' +
    '<!-- Header with Day Nav -->' +
    '<div class="journal-panel-header">' +
      '<div class="h">' +
        '<span class="emoji">📓</span>' +
        '<span class="title">Trip Journal — Field Log</span>' +
      '</div>' +
      '<div class="journal-day-nav" id="jw-day-nav-container">';

  var dayKeys = Object.keys(state.days || {});
  if (dayKeys.indexOf('D0') === -1) dayKeys.unshift('D0');
  for (var dk = 0; dk < dayKeys.length; dk++) {
    var k = dayKeys[dk];
    bodyHtml += '<button type="button" class="journal-day-btn ' + (activeDayKey === k ? 'active' : '') + '" data-day="' + _esc(k) + '">' + _esc(k) + '</button>';
  }
  bodyHtml += '<button type="button" class="journal-day-btn" data-day="add">+ Day</button>' +
      '</div>' +
    '</div>' +

    '<!-- Progressive Disclosure Sticky Mini-TOC Quick Jump Bar -->' +
    '<div class="jw-mini-toc" id="jw-mini-toc-bar">' +
      '<button type="button" class="jw-toc-btn" data-toc-target="jw-sec-core">⚡ Vibe & Title</button>' +
      '<button type="button" class="jw-toc-btn" data-toc-target="jw-sec-moments">📸 Moments</button>' +
      '<button type="button" class="jw-toc-btn" data-toc-target="jw-sec-activity">🏃 Activity</button>' +
      '<button type="button" class="jw-toc-btn" data-toc-target="jw-sec-gear">🎒 Gear Delta</button>' +
      '<button type="button" class="jw-toc-btn" data-toc-target="jw-sec-crew">👥 Crew</button>' +
      '<button type="button" class="jw-toc-btn" data-toc-target="jw-sec-hydration">💧 Hydration</button>' +
      '<button type="button" class="jw-toc-btn" data-toc-target="jw-sec-weather">⛅ Weather</button>' +
      '<button type="button" class="jw-toc-btn" data-toc-target="jw-sec-links">🔗 Links</button>' +
      '<button type="button" class="jw-toc-btn" data-toc-target="jw-sec-reflections">✏️ Story</button>' +
    '</div>' +

    '<!-- ── CORE CARDS (ALWAYS EXPANDED BY DEFAULT) ────────────────── -->' +

    '<!-- 1. Rating, Vibe & Mood (sec-cyan) -->' +
    '<div class="journal-section sec-cyan" id="jw-sec-core">' +
      '<div class="journal-section-body">' +
        '<div class="jfield-lbl"><span>Daily Milestone / Location Title</span></div>' +
        '<input type="text" class="jinput" id="jw-entry-title" placeholder="e.g. Day 0 — Trailhead Ascent..." value="' + _esc(dayData.title || '') + '" style="font-weight:700; margin-bottom:8px;" />' +
        '<div class="jrating-box">' +
          '<span style="font-size:11.5px; font-weight:750; color:var(--text-secondary,#94a3b8);">Overall Day Rating:</span>' +
          '<div class="jstars-row" id="jw-star-picker">' +
            '<span class="jstar ' + (ratingVal >= 1 ? 'active' : '') + '" data-star="1">★</span>' +
            '<span class="jstar ' + (ratingVal >= 2 ? 'active' : '') + '" data-star="2">★</span>' +
            '<span class="jstar ' + (ratingVal >= 3 ? 'active' : '') + '" data-star="3">★</span>' +
            '<span class="jstar ' + (ratingVal >= 4 ? 'active' : '') + '" data-star="4">★</span>' +
            '<span class="jstar ' + (ratingVal >= 5 ? 'active' : '') + '" data-star="5">★</span>' +
          '</div>' +
          '<span style="font-family:\'Outfit\',sans-serif; font-size:14px; font-weight:900; color:#f59e0b;" id="jw-rating-badge">' + (ratingVal > 0 ? ratingVal.toFixed(1) : '--') + ' / 5.0</span>' +
        '</div>' +
        '<div class="jfield-lbl" style="margin-top:10px;"><span>Trail Vibe & Energy</span></div>' +
        '<div class="jpill-grid" id="jw-mood-grid">' +
          '<button type="button" class="jpill-btn ' + (dayData.mood === 'Great' ? 'active' : '') + '" data-mood="Great"><span class="emo">🤩</span>Great</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.mood === 'Good' ? 'active' : '') + '" data-mood="Good"><span class="emo">😊</span>Good</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.mood === 'Okay' ? 'active' : '') + '" data-mood="Okay"><span class="emo">😐</span>Okay</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.mood === 'Tired' ? 'active' : '') + '" data-mood="Tired"><span class="emo">😓</span>Tired</button>' +
        '</div>' +
        '<div class="jstat-grid">' +
          '<div class="jstat-tile"><div class="lbl">Sleep Quality</div><input type="text" class="val-input" id="jw-sleep-input" value="' + _esc(dayData.sleep || '') + '" placeholder="e.g. 7.5h" /></div>' +
          '<div class="jstat-tile"><div class="lbl">Energy Level</div><input type="text" class="val-input" id="jw-energy-input" value="' + _esc(dayData.energy || '') + '" placeholder="e.g. 85%" /></div>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- 2. Key Trail Moments & One-Tap Logging (sec-purple) -->' +
    '<div class="journal-section sec-purple" id="jw-sec-moments">' +
      '<div class="journal-section-title" data-j-toggle="true">' +
        '<div class="journal-section-title-left"><span class="section-icon">📸</span><span>Key Trail Moments</span><span class="section-badge" id="jw-moments-badge">' + ((dayData.moments && dayData.moments.length) || 0) + ' Logged</span></div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<!-- One-Tap Quick Moment Chips -->' +
        '<div class="jw-quick-moments-row" id="jw-quick-moment-chips">' +
          '<button type="button" class="jw-quick-chip" data-quick-moment="🏔️ Pass Summit">🏔️ Pass Summit</button>' +
          '<button type="button" class="jw-quick-chip" data-quick-moment="⛺ Camp Pitched">⛺ Camp Pitched</button>' +
          '<button type="button" class="jw-quick-chip" data-quick-moment="☕ Trail Coffee">☕ Trail Coffee</button>' +
          '<button type="button" class="jw-quick-chip" data-quick-moment="🐐 Wildlife Sighting">🐐 Wildlife</button>' +
          '<button type="button" class="jw-quick-chip" data-quick-moment="💧 Cold Spring Refill">💧 Water Refill</button>' +
          '<button type="button" class="jw-quick-chip" data-quick-moment="🌧️ Rain Started">🌧️ Rain Started</button>' +
        '</div>' +
        '<div id="jw-moments-list">';

  var moments = Array.isArray(dayData.moments) ? dayData.moments : [];
  if (moments.length === 0) {
    bodyHtml += '<div id="jw-moments-empty" style="padding:8px; font-size:11.5px; color:var(--text-tertiary,#64748b); font-style:italic; text-align:center;">No trail moments logged yet. Tap a quick chip above or add below.</div>';
  } else {
    for (var mi = 0; mi < moments.length; mi++) {
      var m = moments[mi];
      bodyHtml += '<div class="jmoment-row" data-moment-row="' + _esc(m.id) + '">' +
        '<span class="jmoment-ico">' + _esc(m.icon || '📍') + '</span>' +
        '<span class="jmoment-txt">' + _esc(m.text || '') + '</span>' +
        '<span class="jmoment-time">' + _esc(m.time || '') + '</span>' +
        '<button type="button" class="jmoment-del" data-moment-del-id="' + _esc(m.id) + '">✕</button>' +
        '</div>';
    }
  }

  bodyHtml += '</div>' +
        '<div class="jadd-bar">' +
          '<button type="button" class="jico-btn" id="jw-active-moment-ico">📍</button>' +
          '<input type="text" class="jinput" id="jw-moment-input" placeholder="Custom moment (e.g. stream crossing, gear fix)..." />' +
          '<button type="button" class="jbtn-add" id="jw-moment-add">+ Add</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- 3. Activity & Movement Metrics (sec-green) -->' +
    '<div class="journal-section sec-green" id="jw-sec-activity">' +
      '<div class="journal-section-title" data-j-toggle="true">' +
        '<div class="journal-section-title-left"><span class="section-icon">🏃</span><span>Activity & Metrics</span></div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jstat-grid">' +
          '<div class="jstat-tile"><div class="lbl">Distance</div><input type="text" class="val-input" id="jw-distance-input" value="' + _esc(dayData.distance || '') + '" placeholder="e.g. 12.4 km" /></div>' +
          '<div class="jstat-tile"><div class="lbl">Elevation</div><input type="text" class="val-input" id="jw-elevation-input" value="' + _esc(dayData.elevation || '') + '" placeholder="e.g. +850 m" /></div>' +
          '<div class="jstat-tile"><div class="lbl">Moving Time</div><input type="text" class="val-input" id="jw-movingtime-input" value="' + _esc(dayData.movingTime || '') + '" placeholder="e.g. 4h 15m" /></div>' +
          '<div class="jstat-tile"><div class="lbl">Avg Pace</div><input type="text" class="val-input" id="jw-pace-input" value="' + _esc(dayData.avgPace || '') + '" placeholder="e.g. 20:30 /km" /></div>' +
        '</div>' +
        '<div class="jfield-lbl"><span>Terrain Difficulty</span></div>' +
        '<div class="jpill-grid" id="jw-terrain-grid">' +
          '<button type="button" class="jpill-btn ' + (dayData.terrain === 'Easy' ? 'active' : '') + '" data-terrain="Easy"><span class="emo">🧘</span>Easy</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.terrain === 'Moderate' ? 'active' : '') + '" data-terrain="Moderate"><span class="emo">🥾</span>Moderate</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.terrain === 'Hard' ? 'active' : '') + '" data-terrain="Hard"><span class="emo">🔥</span>Hard</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.terrain === 'Limit' ? 'active' : '') + '" data-terrain="Limit"><span class="emo">💀</span>Limit</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- 4. Gear & Pack: Plan vs Actual (sec-yellow) -->' +
    '<div class="journal-section sec-yellow" id="jw-sec-gear">' +
      '<div class="journal-section-title" data-j-toggle="true">' +
        '<div class="journal-section-title-left"><span class="section-icon">🎒</span><span>Gear & Pack Performance</span></div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jstat-grid">' +
          '<div class="jstat-tile"><div class="lbl">Planned Base</div><input type="text" class="val-input" id="jw-planned-weight-input" value="' + _esc(dayData.plannedWeight || '') + '" placeholder="e.g. 5.2 kg" /></div>' +
          '<div class="jstat-tile"><div class="lbl">Actual Pack</div><input type="text" class="val-input" id="jw-actual-weight-input" value="' + _esc(dayData.actualWeight || '') + '" placeholder="e.g. 5.0 kg" /></div>' +
          '<div class="jstat-tile"><div class="lbl">Delta</div><div class="val-badge" id="jw-gear-delta-badge">' + _esc(dayData.gearDelta || '--') + '</div></div>' +
        '</div>' +
        '<div class="jfield-lbl"><span>Gear MVPs & Lessons Learned</span></div>' +
        '<textarea class="jinput" id="jw-gear-notes" placeholder="Which gear worked great? What was unused dead weight?">' + _esc(dayData.gearNotes || '') + '</textarea>' +
      '</div>' +
    '</div>' +

    '<!-- ── EXPANDABLE DETAIL SECTIONS (COLLAPSED BY DEFAULT) ──────── -->' +

    '<!-- 5. Adventure Crew & Companions (sec-cyan) -->' +
    '<div class="journal-section sec-cyan collapsed" id="jw-sec-crew">' +
      '<div class="journal-section-title" data-j-toggle="true">' +
        '<div class="journal-section-title-left"><span class="section-icon">👥</span><span>Adventure Crew & Companions</span></div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jfield-lbl"><span>Crew & Companion Morale</span></div>' +
        '<div class="jpill-grid" id="jw-crew-grid">' +
          '<button type="button" class="jpill-btn ' + (dayData.crewMorale === 'Fired Up' ? 'active' : '') + '" data-crew-morale="Fired Up"><span class="emo">🔥</span>Fired Up</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.crewMorale === 'Solid Pace' ? 'active' : '') + '" data-crew-morale="Solid Pace"><span class="emo">🤝</span>Solid Pace</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.crewMorale === 'Relaxed' ? 'active' : '') + '" data-crew-morale="Relaxed"><span class="emo">😌</span>Relaxed</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.crewMorale === 'Fatigued' ? 'active' : '') + '" data-crew-morale="Fatigued"><span class="emo">😴</span>Fatigued</button>' +
        '</div>' +
        '<div class="jfield-lbl"><span>Companion & Pet Notes (Water, Paws, Pacing)</span></div>' +
        '<textarea class="jinput" id="jw-crew-notes" placeholder="Notes on crew pace, pet hydration, shared load...">' + _esc(dayData.crewNotes || '') + '</textarea>' +
      '</div>' +
    '</div>' +

    '<!-- 6. Hydration & Nutrition Tracker (sec-blue) -->' +
    '<div class="journal-section sec-blue collapsed" id="jw-sec-hydration">' +
      '<div class="journal-section-title" data-j-toggle="true">' +
        '<div class="journal-section-title-left"><span class="section-icon">💧</span><span>Hydration & Nutrition</span></div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jstat-grid">' +
          '<div class="jstat-tile"><div class="lbl">Water Consumed</div><input type="text" class="val-input" id="jw-water-input" value="' + _esc(dayData.waterConsumed || '') + '" placeholder="e.g. 3.2 L" /></div>' +
          '<div class="jstat-tile"><div class="lbl">Electrolytes</div><input type="text" class="val-input" id="jw-electrolytes-input" value="' + _esc(dayData.electrolytes || '') + '" placeholder="e.g. 3 Tabs" /></div>' +
          '<div class="jstat-tile"><div class="lbl">Trail Springs</div><input type="text" class="val-input" id="jw-springs-input" value="' + _esc(dayData.springsFound || '') + '" placeholder="e.g. 2 Springs" /></div>' +
        '</div>' +
        '<div class="jfield-lbl"><span>Water Source & Nutrition Notes</span></div>' +
        '<textarea class="jinput" id="jw-hydration-notes" placeholder="Water flow reliability, filter performance, camp food notes...">' + _esc(dayData.hydrationNotes || '') + '</textarea>' +
      '</div>' +
    '</div>' +

    '<!-- 7. Weather & Sky Impact: Prediction vs Actual Feedback (sec-violet) -->' +
    '<div class="journal-section sec-violet collapsed" id="jw-sec-weather">' +
      '<div class="journal-section-title" data-j-toggle="true">' +
        '<div class="journal-section-title-left"><span class="section-icon">⛅</span><span>Weather & Sky: Forecast vs Actual</span></div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jcompare-box">' +
          '<div class="jcompare-row"><span class="jcompare-k">📡 Forecast Prediction</span><span class="jcompare-v" id="jw-forecast-summary">' + _esc(dayData.predictedCondition || 'Clear ☀️') + ' · ' + _esc(dayData.predictedMinTemp || '12°C') + ' to ' + _esc(dayData.predictedMaxTemp || '24°C') + '</span></div>' +
        '</div>' +
        '<div class="jfield-lbl"><span>Actual Weather Experienced (Feedback / Override)</span></div>' +
        '<div class="jpill-grid" id="jw-weather-grid">' +
          '<button type="button" class="jpill-btn ' + (dayData.actualCondition === 'Clear' ? 'active' : '') + '" data-actual-weather="Clear"><span class="emo">☀️</span>Clear</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.actualCondition === 'Mixed' ? 'active' : '') + '" data-actual-weather="Mixed"><span class="emo">⛅</span>Mixed</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.actualCondition === 'Rain' ? 'active' : '') + '" data-actual-weather="Rain"><span class="emo">🌧️</span>Rain</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.actualCondition === 'Gusts' ? 'active' : '') + '" data-actual-weather="Gusts"><span class="emo">💨</span>Gusts</button>' +
        '</div>' +
        '<div class="jstat-grid">' +
          '<div class="jstat-tile"><div class="lbl">Actual Min Temp</div><input type="text" class="val-input" id="jw-min-temp-input" value="' + _esc(dayData.actualMinTemp || '') + '" placeholder="e.g. 10°C" /></div>' +
          '<div class="jstat-tile"><div class="lbl">Actual Max Temp</div><input type="text" class="val-input" id="jw-max-temp-input" value="' + _esc(dayData.actualMaxTemp || '') + '" placeholder="e.g. 22°C" /></div>' +
        '</div>' +
        '<div class="jfield-lbl"><span>Weather & Sky Observations</span></div>' +
        '<textarea class="jinput" id="jw-weather-notes" placeholder="Wind speeds, temperature swings, celestial sky visibility...">' + _esc(dayData.weatherNotes || '') + '</textarea>' +
      '</div>' +
    '</div>' +

    '<!-- 8. Photos, GPS & External Activity Links (sec-purple) -->' +
    '<div class="journal-section sec-purple collapsed" id="jw-sec-links">' +
      '<div class="journal-section-title" data-j-toggle="true">' +
        '<div class="journal-section-title-left"><span class="section-icon">🔗</span><span>Photos, GPS & External Links</span><span class="section-badge" id="jw-links-badge">' + ((dayData.links && dayData.links.length) || 0) + ' Links</span></div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div id="jw-links-list">';

  var links = Array.isArray(dayData.links) ? dayData.links : [];
  if (links.length === 0) {
    bodyHtml += '<div id="jw-links-empty" style="padding:6px; font-size:11.5px; color:var(--text-tertiary,#64748b); font-style:italic; text-align:center;">No activity or photo links added yet.</div>';
  } else {
    for (var li = 0; li < links.length; li++) {
      var lk = links[li];
      bodyHtml += '<div class="jlink-row" data-link-row="' + _esc(lk.id) + '">' +
        '<span class="jlink-badge">' + _esc(lk.provider || '🔗 Link') + '</span>' +
        '<span class="jlink-url">' + _esc(lk.url || '') + '</span>' +
        '<button type="button" class="jmoment-del" data-link-del-id="' + _esc(lk.id) + '">✕</button>' +
        '</div>';
    }
  }

  bodyHtml += '</div>' +
        '<div style="display:flex; gap:6px; margin-top:8px; flex-wrap:wrap;">' +
          '<select class="jinput" id="jw-link-provider" style="width:130px; padding:6px 8px;">' +
            '<option value="🏃 Strava">🏃 Strava</option>' +
            '<option value="⌚ Garmin">⌚ Garmin</option>' +
            '<option value="🗺️ AllTrails">🗺️ AllTrails</option>' +
            '<option value="🧭 Komoot">🧭 Komoot</option>' +
            '<option value="📍 Gaia GPS">📍 Gaia GPS</option>' +
            '<option value="📷 Photos">📷 Photos</option>' +
            '<option value="🍎 iCloud">🍎 iCloud</option>' +
            '<option value="🌐 Link">🌐 Link</option>' +
          '</select>' +
          '<input type="text" class="jinput" id="jw-link-url" placeholder="Paste link URL (https://...)" style="flex:1; min-width:140px;" />' +
          '<button type="button" class="jbtn-add" id="jw-link-add">+ Add Link</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- 9. Highlights, Reflections & Tags (sec-red) -->' +
    '<div class="journal-section sec-red collapsed" id="jw-sec-reflections">' +
      '<div class="journal-section-title" data-j-toggle="true">' +
        '<div class="journal-section-title-left"><span class="section-icon">✏️</span><span>Field Story & Reflections</span></div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jfield-lbl"><span>Story Narrative</span></div>' +
        '<textarea class="jinput" id="jw-notes-input" placeholder="Reflections, observations, route difficulty notes...">' + _esc(dayData.notes || '') + '</textarea>' +
        '<div style="display:flex; gap:6px; margin-top:10px;">' +
          '<input type="text" class="jinput" id="jw-tag-input" placeholder="Add hashtag (#whitney, #alpine)..." />' +
          '<button type="button" class="jbtn-add" id="jw-tag-add">+ Tag</button>' +
        '</div>' +
        '<div class="jtags-wrap" id="jw-tags-wrap">';

  var tags = Array.isArray(dayData.tags) ? dayData.tags : [];
  for (var j = 0; j < tags.length; j++) {
    bodyHtml += '<span class="jtag" data-tag-val="' + _esc(tags[j]) + '">#' + _esc(tags[j]) + '<span class="jx" data-tag-del="' + _esc(tags[j]) + '">×</span></span>';
  }

  bodyHtml += '</div>' +
      '</div>' +
    '</div>' +
  '</div>';

  if (typeof window !== 'undefined' && window.BaseWidget && typeof window.BaseWidget.container === 'function') {
    slotEl.innerHTML = window.BaseWidget.container(headerHtml + miniPreview + bodyHtml, 'journal-widget', { labelledBy: 'jw-title' });
  } else {
    slotEl.innerHTML = '<div class="widget journal-widget">' + headerHtml + miniPreview + bodyHtml + '</div>';
  }

  // ── WIRING & TARGETED DOM UPDATES ──────────────────────────────────

  var _cachedInspectorSlot = null;
  function _notifyCompanionUpdate() {
    if (typeof window !== 'undefined') {
      if (!_cachedInspectorSlot || !_cachedInspectorSlot.isConnected) {
        _cachedInspectorSlot = document.querySelector('#at-canvas-inspector-journal, #slot-journal-side, #slot-journal-inspector');
      }
      if (_cachedInspectorSlot && typeof window.mountJournalFull === 'function') {
        window.mountJournalFull(_cachedInspectorSlot);
      }
    }
  }

  function _bindInput(selector, propName, onUpdate) {
    var el = slotEl.querySelector(selector);
    if (el) {
      el.addEventListener('input', function () {
        dayData[propName] = this.value;
        if (typeof onUpdate === 'function') onUpdate(this.value);
        _saveState(state);
        _notifyCompanionUpdate();
      });
    }
  }

  // 1. Delegated collapse toggle on section headers
  slotEl.addEventListener('click', function (e) {
    var toggleHead = e.target.closest('[data-j-toggle="true"]');
    if (toggleHead) {
      var sec = toggleHead.closest('.journal-section');
      if (sec) sec.classList.toggle('collapsed');
    }
  });

  // 2. Mini-TOC Quick Jump & Auto-Expand
  var tocBar = slotEl.querySelector('#jw-mini-toc-bar');
  if (tocBar) {
    tocBar.addEventListener('click', function (e) {
      var tocBtn = e.target.closest('[data-toc-target]');
      if (!tocBtn) return;
      var targetId = tocBtn.getAttribute('data-toc-target');
      if (!targetId) return;
      var targetSec = slotEl.querySelector('#' + targetId);
      if (targetSec) {
        targetSec.classList.remove('collapsed');
        targetSec.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

        var allTocBtns = tocBar.querySelectorAll('.jw-toc-btn');
        for (var b = 0; b < allTocBtns.length; b++) allTocBtns[b].classList.remove('active-toc');
        tocBtn.classList.add('active-toc');
      }
    });
  }

  // 3. Day Navigation (re-mounts widget for new active day)
  var dayNav = slotEl.querySelector('#jw-day-nav-container');
  if (dayNav) {
    dayNav.addEventListener('click', function (e) {
      var btn = e.target.closest('.journal-day-btn');
      if (!btn) return;
      var d = btn.getAttribute('data-day');
      if (!d) return;
      if (d === 'add') {
        var count = Object.keys(state.days || {}).length;
        d = 'D' + count;
      }
      state.activeDay = d;
      if (!state.days) state.days = {};
      if (!state.days[d]) {
        state.days[d] = _createEmptyDay(d);
      }
      _saveState(state);
      mountJournalWidget(slotEl, props);
      _notifyCompanionUpdate();
    });
  }

  // 4. Section 1: Entry Title & Star Rating (Targeted updates)
  _bindInput('#jw-entry-title', 'title');

  var starPicker = slotEl.querySelector('#jw-star-picker');
  if (starPicker) {
    starPicker.addEventListener('click', function (e) {
      var starEl = e.target.closest('[data-star]');
      if (!starEl) return;
      var rating = Number(starEl.getAttribute('data-star')) || 0;
      dayData.rating = rating;
      _saveState(state);

      // Targeted DOM update
      var allStars = starPicker.querySelectorAll('.jstar');
      for (var s = 0; s < allStars.length; s++) {
        var sVal = Number(allStars[s].getAttribute('data-star')) || 0;
        if (sVal <= rating) allStars[s].classList.add('active');
        else allStars[s].classList.remove('active');
      }
      var badge = slotEl.querySelector('#jw-rating-badge');
      if (badge) badge.textContent = rating > 0 ? rating.toFixed(1) + ' / 5.0' : '--';

      _notifyCompanionUpdate();
    });
  }

  // 5. Section 2: Mood, Sleep, Energy (Targeted updates)
  var moodGrid = slotEl.querySelector('#jw-mood-grid');
  if (moodGrid) {
    moodGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-mood]');
      if (!btn) return;
      var mood = btn.getAttribute('data-mood');
      dayData.mood = mood;
      _saveState(state);

      var allBtns = moodGrid.querySelectorAll('[data-mood]');
      for (var i = 0; i < allBtns.length; i++) {
        if (allBtns[i].getAttribute('data-mood') === mood) allBtns[i].classList.add('active');
        else allBtns[i].classList.remove('active');
      }
      _notifyCompanionUpdate();
    });
  }
  _bindInput('#jw-sleep-input', 'sleep');
  _bindInput('#jw-energy-input', 'energy');

  // 6. Section 3: Trail Moments (One-Tap Chips + Custom Add with stable ID)
  var iconBtn = slotEl.querySelector('#jw-active-moment-ico');
  var currentIcons = ['📍', '🏔️', '⛺', '☕', '🐐', '💧', '⛈️', '📸', '🌲', '🩹', '🥾'];
  var currentIconIdx = 0;
  if (iconBtn) {
    iconBtn.addEventListener('click', function () {
      currentIconIdx = (currentIconIdx + 1) % currentIcons.length;
      iconBtn.textContent = currentIcons[currentIconIdx];
    });
  }

  var momentsList = slotEl.querySelector('#jw-moments-list');
  var quickChipsWrap = slotEl.querySelector('#jw-quick-moment-chips');

  function _addMomentEntry(icon, text) {
    if (!text) return;
    if (!Array.isArray(dayData.moments)) dayData.moments = [];
    var now = new Date();
    var timeStr = now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0');
    var newMoment = { id: _generateId('mom'), time: timeStr, icon: icon || '📍', text: text };
    dayData.moments.push(newMoment);
    _saveState(state);

    var emptyMsg = slotEl.querySelector('#jw-moments-empty');
    if (emptyMsg) emptyMsg.remove();

    var row = document.createElement('div');
    row.className = 'jmoment-row';
    row.setAttribute('data-moment-row', newMoment.id);
    row.innerHTML = '<span class="jmoment-ico">' + _esc(newMoment.icon) + '</span>' +
      '<span class="jmoment-txt">' + _esc(newMoment.text) + '</span>' +
      '<span class="jmoment-time">' + _esc(newMoment.time) + '</span>' +
      '<button type="button" class="jmoment-del" data-moment-del-id="' + _esc(newMoment.id) + '">✕</button>';
    momentsList.appendChild(row);

    var badge = slotEl.querySelector('#jw-moments-badge');
    if (badge) badge.textContent = dayData.moments.length + ' Logged';

    _notifyCompanionUpdate();
  }

  // One-Tap Quick Chip Click
  if (quickChipsWrap) {
    quickChipsWrap.addEventListener('click', function (e) {
      var chip = e.target.closest('[data-quick-moment]');
      if (!chip) return;
      var raw = chip.getAttribute('data-quick-moment') || '';
      var parts = raw.split(' ');
      var ico = parts[0] || '📍';
      var txt = parts.slice(1).join(' ') || raw;
      _addMomentEntry(ico, txt);
    });
  }

  var momentAddBtn = slotEl.querySelector('#jw-moment-add');
  var momentInput = slotEl.querySelector('#jw-moment-input');

  if (momentAddBtn && momentInput && momentsList) {
    var doAddMoment = function () {
      var val = momentInput.value.trim();
      if (!val) return;
      var ico = iconBtn ? iconBtn.textContent : '📍';
      _addMomentEntry(ico, val);
      momentInput.value = '';
    };
    momentAddBtn.addEventListener('click', doAddMoment);
    momentInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doAddMoment();
    });
  }

  if (momentsList) {
    momentsList.addEventListener('click', function (e) {
      var delBtn = e.target.closest('[data-moment-del-id]');
      if (!delBtn) return;
      var momId = delBtn.getAttribute('data-moment-del-id');
      if (Array.isArray(dayData.moments)) {
        dayData.moments = dayData.moments.filter(function (m) { return m.id !== momId; });
        _saveState(state);

        var row = momentsList.querySelector('[data-moment-row="' + momId + '"]');
        if (row) row.remove();

        var badge = slotEl.querySelector('#jw-moments-badge');
        if (badge) badge.textContent = dayData.moments.length + ' Logged';

        if (dayData.moments.length === 0) {
          momentsList.innerHTML = '<div id="jw-moments-empty" style="padding:8px; font-size:11.5px; color:var(--text-tertiary,#64748b); font-style:italic; text-align:center;">No trail moments logged yet. Tap a quick chip above or add below.</div>';
        }
        _notifyCompanionUpdate();
      }
    });
  }

  // 7. Section 4: Adventure Crew (Targeted updates)
  var crewGrid = slotEl.querySelector('#jw-crew-grid');
  if (crewGrid) {
    crewGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-crew-morale]');
      if (!btn) return;
      var morale = btn.getAttribute('data-crew-morale');
      dayData.crewMorale = morale;
      _saveState(state);

      var allBtns = crewGrid.querySelectorAll('[data-crew-morale]');
      for (var i = 0; i < allBtns.length; i++) {
        if (allBtns[i].getAttribute('data-crew-morale') === morale) allBtns[i].classList.add('active');
        else allBtns[i].classList.remove('active');
      }
      _notifyCompanionUpdate();
    });
  }
  _bindInput('#jw-crew-notes', 'crewNotes');

  // 8. Section 5: Activity & Movement Metrics (Targeted inputs)
  _bindInput('#jw-distance-input', 'distance');
  _bindInput('#jw-elevation-input', 'elevation');
  _bindInput('#jw-movingtime-input', 'movingTime');
  _bindInput('#jw-pace-input', 'avgPace');

  var terrainGrid = slotEl.querySelector('#jw-terrain-grid');
  if (terrainGrid) {
    terrainGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-terrain]');
      if (!btn) return;
      var terrain = btn.getAttribute('data-terrain');
      dayData.terrain = terrain;
      _saveState(state);

      var allBtns = terrainGrid.querySelectorAll('[data-terrain]');
      for (var i = 0; i < allBtns.length; i++) {
        if (allBtns[i].getAttribute('data-terrain') === terrain) allBtns[i].classList.add('active');
        else allBtns[i].classList.remove('active');
      }
      _notifyCompanionUpdate();
    });
  }

  // 9. Section 6: Hydration & Nutrition Tracker (Targeted inputs)
  _bindInput('#jw-water-input', 'waterConsumed');
  _bindInput('#jw-electrolytes-input', 'electrolytes');
  _bindInput('#jw-springs-input', 'springsFound');
  _bindInput('#jw-hydration-notes', 'hydrationNotes');

  // 10. Section 7: Gear & Pack Performance (Targeted inputs & Auto-Delta)
  function _calcGearDelta() {
    dayData.gearDelta = _calculateDelta(dayData.plannedWeight, dayData.actualWeight);
    var deltaBadge = slotEl.querySelector('#jw-gear-delta-badge');
    if (deltaBadge) deltaBadge.textContent = dayData.gearDelta || '--';
  }
  _bindInput('#jw-planned-weight-input', 'plannedWeight', _calcGearDelta);
  _bindInput('#jw-actual-weight-input', 'actualWeight', _calcGearDelta);
  _bindInput('#jw-gear-notes', 'gearNotes');

  // 11. Section 8: Weather & Sky (Targeted weather pills & inputs)
  var weatherGrid = slotEl.querySelector('#jw-weather-grid');
  if (weatherGrid) {
    weatherGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-actual-weather]');
      if (!btn) return;
      var w = btn.getAttribute('data-actual-weather');
      dayData.actualCondition = w;
      _saveState(state);

      var allBtns = weatherGrid.querySelectorAll('[data-actual-weather]');
      for (var i = 0; i < allBtns.length; i++) {
        if (allBtns[i].getAttribute('data-actual-weather') === w) allBtns[i].classList.add('active');
        else allBtns[i].classList.remove('active');
      }
      _notifyCompanionUpdate();
    });
  }
  _bindInput('#jw-min-temp-input', 'actualMinTemp');
  _bindInput('#jw-max-temp-input', 'actualMaxTemp');
  _bindInput('#jw-weather-notes', 'weatherNotes');

  // 12. Section 9: Photos & Activity Links (Targeted add/delete with stable ID)
  var linksList = slotEl.querySelector('#jw-links-list');
  var linkAddBtn = slotEl.querySelector('#jw-link-add');
  var linkUrlInput = slotEl.querySelector('#jw-link-url');
  var linkProvSelect = slotEl.querySelector('#jw-link-provider');

  if (linkAddBtn && linkUrlInput && linkProvSelect && linksList) {
    var doAddLink = function () {
      var url = linkUrlInput.value.trim();
      if (!url) return;
      var prov = linkProvSelect.value || '🔗 Link';
      if (!Array.isArray(dayData.links)) dayData.links = [];
      var newLink = { id: _generateId('lnk'), provider: prov, url: url };
      dayData.links.push(newLink);
      _saveState(state);

      var emptyMsg = slotEl.querySelector('#jw-links-empty');
      if (emptyMsg) emptyMsg.remove();

      var row = document.createElement('div');
      row.className = 'jlink-row';
      row.setAttribute('data-link-row', newLink.id);
      row.innerHTML = '<span class="jlink-badge">' + _esc(newLink.provider) + '</span>' +
        '<span class="jlink-url">' + _esc(newLink.url) + '</span>' +
        '<button type="button" class="jmoment-del" data-link-del-id="' + _esc(newLink.id) + '">✕</button>';
      linksList.appendChild(row);

      var badge = slotEl.querySelector('#jw-links-badge');
      if (badge) badge.textContent = dayData.links.length + ' Links';

      linkUrlInput.value = '';
      _notifyCompanionUpdate();
    };
    linkAddBtn.addEventListener('click', doAddLink);
    linkUrlInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doAddLink();
    });
  }

  if (linksList) {
    linksList.addEventListener('click', function (e) {
      var delBtn = e.target.closest('[data-link-del-id]');
      if (!delBtn) return;
      var linkId = delBtn.getAttribute('data-link-del-id');
      if (Array.isArray(dayData.links)) {
        dayData.links = dayData.links.filter(function (l) { return l.id !== linkId; });
        _saveState(state);

        var row = linksList.querySelector('[data-link-row="' + linkId + '"]');
        if (row) row.remove();

        var badge = slotEl.querySelector('#jw-links-badge');
        if (badge) badge.textContent = dayData.links.length + ' Links';

        if (dayData.links.length === 0) {
          linksList.innerHTML = '<div id="jw-links-empty" style="padding:6px; font-size:11.5px; color:var(--text-tertiary,#64748b); font-style:italic; text-align:center;">No activity or photo links added yet.</div>';
        }
        _notifyCompanionUpdate();
      }
    });
  }

  // 13. Section 10: Narrative & Tags (Targeted add/delete)
  _bindInput('#jw-notes-input', 'notes');

  var tagAddBtn = slotEl.querySelector('#jw-tag-add');
  var tagInput = slotEl.querySelector('#jw-tag-input');
  var tagsWrap = slotEl.querySelector('#jw-tags-wrap');

  if (tagAddBtn && tagInput && tagsWrap) {
    var doAddTag = function () {
      var val = tagInput.value.trim().replace(/^#/, '');
      if (!val) return;
      if (!Array.isArray(dayData.tags)) dayData.tags = [];
      if (dayData.tags.indexOf(val) === -1) {
        dayData.tags.push(val);
        _saveState(state);

        var span = document.createElement('span');
        span.className = 'jtag';
        span.setAttribute('data-tag-val', val);
        span.innerHTML = '#' + _esc(val) + '<span class="jx" data-tag-del="' + _esc(val) + '">×</span>';
        tagsWrap.appendChild(span);
        _notifyCompanionUpdate();
      }
      tagInput.value = '';
    };
    tagAddBtn.addEventListener('click', doAddTag);
    tagInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doAddTag();
    });
  }

  if (tagsWrap) {
    tagsWrap.addEventListener('click', function (e) {
      var delBtn = e.target.closest('[data-tag-del]');
      if (!delBtn) return;
      var tagVal = delBtn.getAttribute('data-tag-del');
      if (Array.isArray(dayData.tags)) {
        dayData.tags = dayData.tags.filter(function (t) { return t !== tagVal; });
        _saveState(state);

        var tagEl = tagsWrap.querySelector('[data-tag-val="' + tagVal + '"]');
        if (tagEl) tagEl.remove();

        _notifyCompanionUpdate();
      }
    });
  }
}

function unmountJournalWidget(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

// ── Global & Registry Registration ────────────────────────────────────────

if (typeof window !== 'undefined') {
  window.mountJournalWidget = mountJournalWidget;
  window.unmountJournalWidget = unmountJournalWidget;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('Journal', {
      name: 'Trip Journal',
      category: 'trips',
      icon: '📓',
      mount: mountJournalWidget,
      unmount: unmountJournalWidget
    });
  }
}

export { mountJournalWidget, unmountJournalWidget };
