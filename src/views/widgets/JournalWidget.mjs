/**
 * JournalWidget.mjs — Main canvas & dashboard Trip Journal widget.
 *
 * Provides all 8 detailed journal sections:
 *   - Day navigator (D0, D1, D2, D3, +)
 *   - Entry Title & Rating section (sec-cyan)
 *   - Mood & Energy section (sec-orange)
 *   - Trail Conditions & Terrain section (sec-green)
 *   - Hydration & Resupply section (sec-blue)
 *   - Gear & Equipment Performance section (sec-yellow)
 *   - Weather Impact & Sky section (sec-violet)
 *   - Key Trail Moments & Photos (sec-purple)
 *   - Highlights, Notes & Narrative (sec-red)
 *
 * Public API:
 *   mountJournalWidget(slotEl, props) -> fills slot.innerHTML + wires handlers
 *   unmountJournalWidget(slotEl) -> clears slot
 */

'use strict';

// ── CSS Injection ────────────────────────────────────────────────────────

function _injectCSS() {
  if (typeof document === 'undefined') return;
  if (document.querySelector && document.querySelector('style[data-jw-css]')) return;

  var css =
    '/* ── Journal Main Canvas Widget ──────────────────────────────────── */' +
    '.journal-widget { width:100%; box-sizing:border-box; }' +
    '.jw-panel { width:100%; box-sizing:border-box; padding:4px 0; }' +
    '.jw-panel * { box-sizing:border-box; }' +
    '[data-widget-state="mini"] .jw-panel { display:none !important; }' +
    '.journal-panel-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:16px; padding-bottom:12px; border-bottom:1px solid rgba(255,255,255,0.09); }' +
    '.journal-panel-header .h { display:flex; align-items:center; gap:8px; }' +
    '.journal-panel-header .emoji { font-size:18px; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.4)); }' +
    '.journal-panel-header .title { font-family:"Sora",sans-serif; font-weight:800; font-size:15px; background:linear-gradient(135deg,#f8fafc,#cbd5e1); -webkit-background-clip:text; -webkit-text-fill-color:transparent; }' +
    '.journal-day-nav { display:flex; gap:5px; background:rgba(0,0,0,0.35); padding:4px; border-radius:10px; border:1px solid rgba(255,255,255,0.09); backdrop-filter:blur(6px); }' +
    '.journal-day-btn { padding:5px 12px; border-radius:7px; font-size:11px; font-weight:800; color:var(--text-secondary,#94a3b8); background:transparent; border:none; cursor:pointer; font-family:inherit; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); }' +
    '.journal-day-btn:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.08); transform:translateY(-1px); }' +
    '.journal-day-btn.active { background:linear-gradient(135deg,rgba(6,182,212,0.25),rgba(56,189,248,0.2)); color:#38bdf8; box-shadow:0 0 12px rgba(6,182,212,0.25), 0 0 0 1px rgba(6,182,212,0.45); }' +
    '.journal-section { background:linear-gradient(135deg,rgba(15,23,42,0.7),rgba(30,41,59,0.5)); border:1px solid rgba(255,255,255,0.08); border-radius:14px; margin-bottom:12px; overflow:hidden; transition:all 0.25s cubic-bezier(0.16,1,0.3,1); backdrop-filter:blur(10px); }' +
    '.journal-section:hover { border-color:rgba(255,255,255,0.18); box-shadow:0 6px 24px rgba(0,0,0,0.35); transform:translateY(-1px); }' +
    '.journal-section.collapsed .journal-section-body { max-height:0; overflow:hidden; padding-top:0; padding-bottom:0; opacity:0; }' +
    '.journal-section-body { padding:14px 16px 16px; opacity:1; transition:max-height 0.35s cubic-bezier(0.4, 0, 0.2, 1), padding 0.35s ease, opacity 0.25s ease; }' +
    '.journal-section.sec-blue { border-left:3px solid #38bdf8; background:linear-gradient(90deg,rgba(56,189,248,0.06),transparent 70%); }' +
    '.journal-section.sec-blue .journal-section-title { color:#38bdf8; }' +
    '.journal-section.sec-orange { border-left:3px solid #f97316; background:linear-gradient(90deg,rgba(249,115,22,0.06),transparent 70%); }' +
    '.journal-section.sec-orange .journal-section-title { color:#f97316; }' +
    '.journal-section.sec-green { border-left:3px solid #10b981; background:linear-gradient(90deg,rgba(16,185,129,0.06),transparent 70%); }' +
    '.journal-section.sec-green .journal-section-title { color:#10b981; }' +
    '.journal-section.sec-purple { border-left:3px solid #a855f7; background:linear-gradient(90deg,rgba(168,85,247,0.06),transparent 70%); }' +
    '.journal-section.sec-purple .journal-section-title { color:#a855f7; }' +
    '.journal-section.sec-violet { border-left:3px solid #8b5cf6; background:linear-gradient(90deg,rgba(139,92,246,0.06),transparent 70%); }' +
    '.journal-section.sec-violet .journal-section-title { color:#8b5cf6; }' +
    '.journal-section.sec-red { border-left:3px solid #ef4444; background:linear-gradient(90deg,rgba(239,68,68,0.06),transparent 70%); }' +
    '.journal-section.sec-red .journal-section-title { color:#ef4444; }' +
    '.journal-section.sec-yellow { border-left:3px solid #f59e0b; background:linear-gradient(90deg,rgba(245,158,11,0.06),transparent 70%); }' +
    '.journal-section.sec-yellow .journal-section-title { color:#f59e0b; }' +
    '.journal-section.sec-cyan { border-left:3px solid #06b6d4; background:linear-gradient(90deg,rgba(6,182,212,0.06),transparent 70%); }' +
    '.journal-section.sec-cyan .journal-section-title { color:#06b6d4; }' +
    '.journal-section-title { display:flex; align-items:center; justify-content:space-between; padding:12px 16px; cursor:pointer; font-size:11px; font-weight:900; text-transform:uppercase; letter-spacing:1.5px; transition:background 0.18s ease; user-select:none; }' +
    '.journal-section-title:hover { background:rgba(255,255,255,0.04); }' +
    '.journal-section-title-left { display:flex; align-items:center; gap:9px; }' +
    '.journal-section-title .section-icon { font-size:15px; width:22px; text-align:center; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.3)); }' +
    '.journal-section-title .section-badge { font-size:9px; font-weight:800; padding:2px 8px; border-radius:6px; background:rgba(255,255,255,0.08); color:var(--text-tertiary,#64748b); text-transform:uppercase; letter-spacing:0.5px; }' +
    '.journal-section-title .section-badge.done { background:rgba(16,185,129,0.18); color:#34d399; border:1px solid rgba(16,185,129,0.3); }' +
    '.journal-section-toggle { width:22px; height:22px; display:flex; align-items:center; justify-content:center; font-size:12px; color:var(--text-tertiary,#64748b); transition:transform 0.25s ease; }' +
    '.journal-section.collapsed .journal-section-toggle { transform:rotate(-90deg); }' +
    '.journal-moment-card { background:rgba(255,255,255,0.035); border:1px solid rgba(255,255,255,0.07); border-radius:12px; padding:11px 14px; margin-bottom:9px; display:flex; gap:12px; align-items:flex-start; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); }' +
    '.journal-moment-card:hover { background:rgba(255,255,255,0.06); border-color:rgba(255,255,255,0.15); transform:translateX(3px); }' +
    '.journal-moment-time { font-size:10px; font-weight:800; color:#38bdf8; text-transform:uppercase; letter-spacing:0.6px; white-space:nowrap; min-width:52px; background:rgba(56,189,248,0.1); padding:2px 6px; border-radius:4px; text-align:center; }' +
    '.journal-moment-body { flex:1; font-size:12px; color:var(--text-secondary,#94a3b8); line-height:1.5; font-weight:500; }' +
    '.journal-moment-emoji { font-size:18px; flex-shrink:0; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.3)); }' +
    '.journal-stat-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px; }' +
    '.journal-stat-card { background:rgba(0,0,0,0.28); border:1px solid rgba(255,255,255,0.07); border-radius:12px; padding:12px; text-align:center; backdrop-filter:blur(6px); }' +
    '.journal-stat-card .stat-label { font-size:9px; font-weight:800; text-transform:uppercase; letter-spacing:0.9px; color:var(--text-tertiary,#64748b); margin-bottom:4px; }' +
    '.journal-stat-card .stat-value { font-family:"Sora",sans-serif; font-weight:850; font-size:19px; color:var(--text-primary,#f8fafc); }' +
    '.journal-stat-card .stat-value.accent { color:#38bdf8; }' +
    '.journal-stat-card .stat-value.success { color:#34d399; }' +
    '.journal-mood-row { display:flex; gap:8px; margin-bottom:12px; }' +
    '.journal-mood-btn { flex:1; padding:10px 6px; border-radius:10px; border:1px solid rgba(255,255,255,0.09); background:rgba(255,255,255,0.035); color:var(--text-secondary,#94a3b8); font-size:11px; font-weight:700; cursor:pointer; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); display:flex; flex-direction:column; align-items:center; gap:4px; font-family:inherit; }' +
    '.journal-mood-btn:hover { background:rgba(255,255,255,0.08); border-color:rgba(255,255,255,0.2); transform:translateY(-1px); }' +
    '.journal-mood-btn.active { background:linear-gradient(135deg,rgba(6,182,212,0.2),rgba(56,189,248,0.15)); border-color:rgba(6,182,212,0.5); color:#38bdf8; box-shadow:0 0 14px rgba(6,182,212,0.25); }' +
    '.journal-mood-btn .mood-emoji { font-size:20px; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.3)); }' +
    '.journal-tag-input-wrap { display:flex; gap:8px; margin-top:10px; }' +
    '.journal-tag-input { flex:1; height:34px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); border-radius:9px; padding:0 12px; color:var(--text-primary,#f8fafc); font-size:12px; font-family:inherit; outline:none; transition:all 0.15s ease; }' +
    '.journal-tag-input:focus { border-color:#38bdf8; box-shadow:0 0 0 3px rgba(56,189,248,0.15); }' +
    '.journal-tag-add { height:34px; padding:0 14px; border-radius:9px; border:1px solid rgba(6,182,212,0.4); background:linear-gradient(135deg,rgba(6,182,212,0.15),rgba(56,189,248,0.1)); color:#38bdf8; font-size:11px; font-weight:800; cursor:pointer; transition:all 0.18s ease; font-family:inherit; }' +
    '.journal-tag-add:hover { background:rgba(6,182,212,0.3); border-color:rgba(6,182,212,0.6); transform:translateY(-1px); }' +
    '.journal-weather-timeline { display:flex; gap:8px; margin-top:10px; padding:12px; background:rgba(0,0,0,0.25); border-radius:12px; border:1px solid rgba(255,255,255,0.06); }' +
    '.journal-weather-slot { flex:1; text-align:center; padding:8px 6px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.05); }' +
    '.journal-weather-slot .ws-time { font-size:9px; color:var(--text-tertiary,#64748b); font-weight:800; text-transform:uppercase; letter-spacing:0.5px; }' +
    '.journal-weather-slot .ws-icon { font-size:22px; margin:4px 0; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.3)); }' +
    '.journal-weather-slot .ws-temp { font-family:"Sora",sans-serif; font-weight:800; font-size:13px; color:var(--text-primary,#f8fafc); }' +
    '.journal-photo-strip { display:flex; gap:10px; margin-top:12px; overflow-x:auto; padding-bottom:6px; }' +
    '.journal-photo-thumb { width:84px; height:84px; border-radius:12px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.09); display:flex; align-items:center; justify-content:center; font-size:26px; cursor:pointer; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); flex-shrink:0; }' +
    '.journal-photo-thumb:hover { border-color:rgba(6,182,212,0.4); background:rgba(6,182,212,0.1); transform:scale(1.04); }' +
    '.journal-add-photo { border-style:dashed; color:var(--text-tertiary,#64748b); font-size:13px; font-weight:700; }' +
    '.journal-add-photo:hover { color:#38bdf8; border-color:rgba(56,189,248,0.4); }' +
    '.jinput { width:100%; background:rgba(0,0,0,0.32); border:1px solid rgba(255,255,255,0.1); border-radius:9px; color:var(--text-primary,#f8fafc); padding:10px 12px; font-size:12px; font-family:inherit; outline:none; transition:all 0.15s ease; }' +
    '.jinput:focus { border-color:rgba(56,189,248,0.55); box-shadow:0 0 0 3px rgba(56,189,248,0.15); }' +
    '.jinput::placeholder { color:var(--text-tertiary,#64748b); }' +
    'textarea.jinput { resize:vertical; min-height:65px; }' +
    '.jtag { display:inline-flex; align-items:center; gap:5px; padding:4px 10px; font-size:11px; font-weight:800; background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.25); color:#38bdf8; border-radius:7px; white-space:nowrap; transition:all 0.15s ease; }' +
    '.jtag:hover { background:rgba(6,182,212,0.22); border-color:rgba(6,182,212,0.45); transform:scale(1.02); }' +
    '.jtag .jtag-x { font-size:10px; opacity:0.6; cursor:pointer; margin-left:3px; }' +
    '.jtag .jtag-x:hover { opacity:1; color:#ef4444; }';

  var styleEl = document.createElement('style');
  styleEl.setAttribute('data-jw-css', '1');
  styleEl.textContent = css;
  document.head.appendChild(styleEl);
}

function _esc(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _loadState() {
  var state = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_active_trip_journal');
      if (raw) state = JSON.parse(raw);
    }
  } catch (_) {}

  if (!state || !state.days) {
    var locationName = '';
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var draftRaw = window.localStorage.getItem('td_shell_designer_draft');
        if (draftRaw) {
          var draft = JSON.parse(draftRaw);
          if (draft) locationName = draft.locationName || draft.destination || draft.name || '';
        }
      }
    } catch (_) {}

    var initialNotes = '';
    var initialMoments = [];
    try {
      if (typeof window !== 'undefined' && typeof window.atReadJournalNotes === 'function') {
        var notesList = window.atReadJournalNotes();
        if (Array.isArray(notesList) && notesList.length > 0) {
          initialNotes = notesList.map(function (n) { return n.text; }).join('\n');
          initialMoments = notesList.map(function (n) {
            var timeStr = '—';
            try {
              var d = new Date(n.createdAt);
              if (!isNaN(d.getTime())) {
                timeStr = d.getUTCHours().toString().padStart(2, '0') + ':' + d.getUTCMinutes().toString().padStart(2, '0');
              }
            } catch (_) {}
            return { time: timeStr, icon: '📝', text: n.text };
          });
        }
      }
    } catch (_) {}

    var d0Title = locationName ? (locationName + ' — Day 0') : 'Day 0 Log';
    state = {
      activeDay: 'D0',
      days: {
        D0: {
          title: d0Title,
          mood: '',
          rating: 0,
          sleep: '',
          energy: '',
          notes: initialNotes,
          tags: [],
          moments: initialMoments
        }
      }
    };
  }
  return state;
}

function _saveState(state) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('td_active_trip_journal', JSON.stringify(state));
    }
  } catch (_) {}
}

function mountJournalWidget(slotEl, props) {
  props = props || {};
  if (!slotEl) return;
  _injectCSS();

  var state = _loadState();
  var activeDayKey = state.activeDay || 'D0';
  var dayData = (state.days && state.days[activeDayKey]) || {};
  var title = dayData.title || (activeDayKey + ' — Active Log');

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
        '<span class="title">Trip Journal</span>' +
      '</div>' +
      '<div class="journal-day-nav">' +
        '<button type="button" class="journal-day-btn ' + (activeDayKey === 'D0' ? 'active' : '') + '" data-day="D0">D0</button>' +
        '<button type="button" class="journal-day-btn ' + (activeDayKey === 'D1' ? 'active' : '') + '" data-day="D1">D1</button>' +
        '<button type="button" class="journal-day-btn ' + (activeDayKey === 'D2' ? 'active' : '') + '" data-day="D2">D2</button>' +
        '<button type="button" class="journal-day-btn ' + (activeDayKey === 'D3' ? 'active' : '') + '" data-day="D3">D3</button>' +
        '<button type="button" class="journal-day-btn" data-day="add">+</button>' +
      '</div>' +
    '</div>' +

    '<!-- 1. Entry Title & Rating -->' +
    '<div class="journal-section sec-cyan">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">📝</span><span>Entry Title & Rating</span><span class="section-badge ' + (dayData.title ? 'done' : '') + '">' + (dayData.title ? '✓ Saved' : 'Draft') + '</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<input type="text" class="jinput" id="jw-entry-title" placeholder="Name this moment..." value="' + _esc(dayData.title || '') + '" style="font-weight:700;" />' +
      '</div>' +
    '</div>' +

    '<!-- 2. Mood & Energy -->' +
    '<div class="journal-section sec-orange">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">⚡</span><span>Mood & Energy</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="journal-mood-row">' +
          '<button type="button" class="journal-mood-btn ' + (dayData.mood === 'Great' ? 'active' : '') + '" data-mood="Great"><span class="mood-emoji">🤩</span>Great</button>' +
          '<button type="button" class="journal-mood-btn ' + (dayData.mood === 'Good' ? 'active' : '') + '" data-mood="Good"><span class="mood-emoji">😊</span>Good</button>' +
          '<button type="button" class="journal-mood-btn ' + (dayData.mood === 'Okay' ? 'active' : '') + '" data-mood="Okay"><span class="mood-emoji">😐</span>Okay</button>' +
          '<button type="button" class="journal-mood-btn ' + (dayData.mood === 'Tired' ? 'active' : '') + '" data-mood="Tired"><span class="mood-emoji">😓</span>Tired</button>' +
        '</div>' +
        '<div class="journal-stat-grid">' +
          '<div class="journal-stat-card"><div class="stat-label">Sleep</div><div class="stat-value">' + _esc(dayData.sleep || '--') + '</div></div>' +
          '<div class="journal-stat-card"><div class="stat-label">Energy</div><div class="stat-value accent">' + _esc(dayData.energy || '--') + '</div></div>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- 3. Trail Moments Timeline -->' +
    '<div class="journal-section sec-purple">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">📸</span><span>Key Trail Moments</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="journal-moments-list" id="jw-moments-list">';

  var moments = Array.isArray(dayData.moments) ? dayData.moments : [];
  if (moments.length === 0) {
    bodyHtml += '<div style="padding:10px 12px; font-size:12px; color:var(--text-tertiary,#64748b); font-style:italic; text-align:center;">No trail moments logged yet. Add one below.</div>';
  } else {
    for (var i = 0; i < moments.length; i++) {
      var m = moments[i];
      bodyHtml += '<div class="journal-moment-card">' +
        '<span class="journal-moment-emoji">' + _esc(m.icon || '📍') + '</span>' +
        '<div class="journal-moment-body">' + _esc(m.text || '') + '</div>' +
        '<span class="journal-moment-time">' + _esc(m.time || '') + '</span>' +
        '</div>';
    }
  }

  bodyHtml += '</div>' +
        '<div style="display:flex; gap:6px; margin-top:8px;">' +
          '<input type="text" class="jinput" id="jw-moment-input" placeholder="Add key moment..." />' +
          '<button type="button" class="journal-tag-add" id="jw-moment-add">Add</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- 4. Highlights & Notes -->' +
    '<div class="journal-section sec-red">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">✏️</span><span>Highlights & Daily Notes</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<textarea class="jinput" id="jw-notes-input" placeholder="Reflections, observations, camp notes...">' + _esc(dayData.notes || '') + '</textarea>' +
        '<div class="journal-tag-input-wrap">' +
          '<input type="text" class="journal-tag-input" id="jw-tag-input" placeholder="Add hashtag (#gear)..." />' +
          '<button type="button" class="journal-tag-add" id="jw-tag-add">+ Tag</button>' +
        '</div>' +
        '<div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;" id="jw-tags-wrap">';

  var tags = Array.isArray(dayData.tags) ? dayData.tags : [];
  for (var j = 0; j < tags.length; j++) {
    bodyHtml += '<span class="jtag">#' + _esc(tags[j]) + '<span class="jtag-x" data-tag="' + _esc(tags[j]) + '">×</span></span>';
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

  // Wire day buttons
  var dayBtns = slotEl.querySelectorAll('.journal-day-btn');
  for (var k = 0; k < dayBtns.length; k++) {
    dayBtns[k].addEventListener('click', function () {
      var d = this.getAttribute('data-day');
      if (d === 'add') d = 'D' + (Object.keys(state.days || {}).length);
      state.activeDay = d;
      if (!state.days) state.days = {};
      if (!state.days[d]) state.days[d] = { title: d + ' Log', mood: '', rating: 0, sleep: '', energy: '', notes: '', moments: [], tags: [] };
      _saveState(state);
      mountJournalWidget(slotEl, props);
    });
  }

  // Wire title change
  var titleInput = slotEl.querySelector('#jw-entry-title');
  if (titleInput) {
    titleInput.addEventListener('input', function () {
      dayData.title = this.value;
      _saveState(state);
    });
  }

  // Wire notes change
  var notesInput = slotEl.querySelector('#jw-notes-input');
  if (notesInput) {
    notesInput.addEventListener('input', function () {
      dayData.notes = this.value;
      _saveState(state);
    });
  }

  // Wire mood buttons
  var moodBtns = slotEl.querySelectorAll('.journal-mood-btn');
  for (var mb = 0; mb < moodBtns.length; mb++) {
    moodBtns[mb].addEventListener('click', function () {
      var mood = this.getAttribute('data-mood');
      dayData.mood = mood;
      _saveState(state);
      mountJournalWidget(slotEl, props);
    });
  }

  // Wire moment add
  var momentAddBtn = slotEl.querySelector('#jw-moment-add');
  var momentInput = slotEl.querySelector('#jw-moment-input');
  if (momentAddBtn && momentInput) {
    momentAddBtn.addEventListener('click', function () {
      var val = momentInput.value.trim();
      if (!val) return;
      if (!Array.isArray(dayData.moments)) dayData.moments = [];
      var now = new Date();
      var timeStr = now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0');
      dayData.moments.push({ time: timeStr, icon: '📍', text: val });
      _saveState(state);
      mountJournalWidget(slotEl, props);
    });
  }

  // Wire tag add
  var tagAddBtn = slotEl.querySelector('#jw-tag-add');
  var tagInput = slotEl.querySelector('#jw-tag-input');
  if (tagAddBtn && tagInput) {
    tagAddBtn.addEventListener('click', function () {
      var val = tagInput.value.trim().replace(/^#/, '');
      if (!val) return;
      if (!Array.isArray(dayData.tags)) dayData.tags = [];
      if (dayData.tags.indexOf(val) === -1) dayData.tags.push(val);
      _saveState(state);
      mountJournalWidget(slotEl, props);
    });
  }

  // Wire tag delete
  var tagDelBtns = slotEl.querySelectorAll('.jtag-x');
  for (var td = 0; td < tagDelBtns.length; td++) {
    tagDelBtns[td].addEventListener('click', function (e) {
      e.stopPropagation();
      var tagVal = this.getAttribute('data-tag');
      if (Array.isArray(dayData.tags)) {
        dayData.tags = dayData.tags.filter(function (t) { return t !== tagVal; });
        _saveState(state);
        mountJournalWidget(slotEl, props);
      }
    });
  }

  // Toggle helper on window
  if (typeof window !== 'undefined' && typeof window.globalToggleJournalSection !== 'function') {
    window.globalToggleJournalSection = function (titleEl) {
      if (!titleEl) return;
      var sec = titleEl.closest ? titleEl.closest('.journal-section') : titleEl.parentElement;
      if (sec) sec.classList.toggle('collapsed');
    };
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
