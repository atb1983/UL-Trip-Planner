/**
 * JournalWidget.mjs — Main canvas & dashboard Trip Journal widget.
 * ================================================================
 *
 * Provides all 10 comprehensive journal sections matching the design system:
 *   1. Entry Title & Overall Day Rating (1-5 Star Picker) [sec-cyan]
 *   2. Mood, Energy & Sleep Quality [sec-orange]
 *   3. Key Trail Moments & Timeline (Icon picker + inline add/del) [sec-purple]
 *   4. Adventure Crew & Companions (Morale + pet/companion notes) [sec-cyan]
 *   5. Activity & Terrain Difficulty (Distance, Elev, Time, Pace) [sec-green]
 *   6. Hydration & Nutrition Tracker (Water, Electrolytes, Springs) [sec-blue]
 *   7. Gear & Pack Performance: Plan vs Actual (Planned, Actual, Delta) [sec-yellow]
 *   8. Weather & Sky Impact (Conditions, Temp swings, Celestial) [sec-violet]
 *   9. Photos, GPS & External Activity Links (Generic multi-provider) [sec-purple]
 *  10. Reflections, Narrative & Hashtags (Story narrative + Tag cloud) [sec-red]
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
    '.jw-trip-banner { background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(139,92,246,0.12)); border:1px solid rgba(255,255,255,0.08); border-radius:14px; padding:12px 16px; margin-bottom:14px; display:flex; gap:12px; align-items:center; }' +
    '.jw-trip-avatar { width:38px; height:38px; border-radius:10px; background:rgba(0,0,0,0.35); border:1px solid rgba(6,182,212,0.3); display:flex; align-items:center; justify-content:center; font-size:20px; flex-shrink:0; }' +
    '.jw-trip-name-wrap { flex:1; min-width:0; }' +
    '.jw-trip-input { background:transparent; border:none; border-bottom:1px dashed rgba(255,255,255,0.2); color:#fff; font-family:"Sora",sans-serif; font-size:14px; font-weight:800; width:100%; outline:none; padding:2px 0; transition:border-color 0.2s ease; }' +
    '.jw-trip-input:focus { border-bottom-color:#06b6d4; }' +
    '.jw-trip-meta { font-size:10.5px; color:var(--text-secondary,#94a3b8); margin-top:2px; display:flex; gap:8px; flex-wrap:wrap; }' +
    '.journal-panel-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:14px; padding-bottom:10px; border-bottom:1px solid rgba(255,255,255,0.08); }' +
    '.journal-panel-header .h { display:flex; align-items:center; gap:8px; }' +
    '.journal-panel-header .emoji { font-size:18px; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.4)); }' +
    '.journal-panel-header .title { font-family:"Sora",sans-serif; font-weight:800; font-size:14px; background:linear-gradient(135deg,#f8fafc,#cbd5e1); -webkit-background-clip:text; -webkit-text-fill-color:transparent; }' +
    '.journal-day-nav { display:flex; gap:4px; background:rgba(0,0,0,0.35); padding:3px; border-radius:10px; border:1px solid rgba(255,255,255,0.08); backdrop-filter:blur(6px); }' +
    '.journal-day-btn { padding:4px 10px; border-radius:7px; font-size:11px; font-weight:800; color:var(--text-secondary,#94a3b8); background:transparent; border:none; cursor:pointer; font-family:inherit; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); }' +
    '.journal-day-btn:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.08); transform:translateY(-1px); }' +
    '.journal-day-btn.active { background:linear-gradient(135deg,rgba(6,182,212,0.25),rgba(56,189,248,0.2)); color:#38bdf8; box-shadow:0 0 12px rgba(6,182,212,0.25), 0 0 0 1px rgba(6,182,212,0.45); }' +
    '.journal-section { background:linear-gradient(135deg,rgba(15,23,42,0.7),rgba(30,41,59,0.5)); border:1px solid rgba(255,255,255,0.08); border-radius:14px; margin-bottom:12px; overflow:hidden; transition:all 0.22s cubic-bezier(0.16,1,0.3,1); backdrop-filter:blur(10px); }' +
    '.journal-section:hover { border-color:rgba(255,255,255,0.18); box-shadow:0 6px 24px rgba(0,0,0,0.35); transform:translateY(-1px); }' +
    '.journal-section.collapsed .journal-section-body { display:none; }' +
    '.journal-section-body { padding:14px 16px 16px; border-top:1px solid rgba(255,255,255,0.06); }' +
    '.journal-section.sec-cyan { border-left:3.5px solid #06b6d4; background:linear-gradient(90deg,rgba(6,182,212,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-orange { border-left:3.5px solid #f97316; background:linear-gradient(90deg,rgba(249,115,22,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-purple { border-left:3.5px solid #a855f7; background:linear-gradient(90deg,rgba(168,85,247,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-green { border-left:3.5px solid #10b981; background:linear-gradient(90deg,rgba(16,185,129,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-blue { border-left:3.5px solid #38bdf8; background:linear-gradient(90deg,rgba(56,189,248,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-yellow { border-left:3.5px solid #f59e0b; background:linear-gradient(90deg,rgba(245,158,11,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-violet { border-left:3.5px solid #8b5cf6; background:linear-gradient(90deg,rgba(139,92,246,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section.sec-red { border-left:3.5px solid #ef4444; background:linear-gradient(90deg,rgba(239,68,68,0.06) 0%,rgba(15,23,42,0.7) 40%); }' +
    '.journal-section-title { display:flex; align-items:center; justify-content:space-between; padding:12px 16px; cursor:pointer; font-size:11.5px; font-weight:850; text-transform:uppercase; letter-spacing:0.8px; transition:background 0.18s ease; user-select:none; }' +
    '.journal-section-title:hover { background:rgba(255,255,255,0.04); }' +
    '.journal-section-title-left { display:flex; align-items:center; gap:8px; }' +
    '.journal-section-title .section-icon { font-size:15px; width:22px; text-align:center; }' +
    '.journal-section-title .section-badge { font-size:9px; font-weight:800; padding:2px 8px; border-radius:6px; background:rgba(255,255,255,0.08); color:var(--text-tertiary,#64748b); text-transform:uppercase; letter-spacing:0.5px; }' +
    '.journal-section-title .section-badge.done { background:rgba(16,185,129,0.18); color:#34d399; border:1px solid rgba(16,185,129,0.3); }' +
    '.journal-section-toggle { width:20px; height:20px; display:flex; align-items:center; justify-content:center; font-size:12px; color:var(--text-tertiary,#64748b); transition:transform 0.25s ease; }' +
    '.journal-section.collapsed .journal-section-toggle { transform:rotate(-90deg); }' +
    '.jfield-lbl { font-size:11px; font-weight:750; color:var(--text-secondary,#94a3b8); margin-bottom:5px; display:flex; justify-content:space-between; align-items:center; }' +
    '.jfield-lbl .hint { font-size:9.5px; color:var(--text-tertiary,#64748b); font-weight:500; }' +
    '.jinput { width:100%; background:rgba(0,0,0,0.32); border:1px solid rgba(255,255,255,0.1); border-radius:9px; color:var(--text-primary,#f8fafc); padding:9px 12px; font-size:12px; font-family:inherit; outline:none; transition:all 0.15s ease; }' +
    '.jinput:focus { border-color:#06b6d4; box-shadow:0 0 0 3px rgba(6,182,212,0.18); }' +
    '.jinput::placeholder { color:var(--text-tertiary,#64748b); }' +
    'textarea.jinput { resize:vertical; min-height:65px; line-height:1.45; }' +
    '.jrating-box { display:flex; align-items:center; justify-content:space-between; background:rgba(0,0,0,0.25); border:1px solid rgba(255,255,255,0.06); border-radius:9px; padding:8px 12px; margin-top:8px; }' +
    '.jstars-row { display:flex; gap:5px; font-size:18px; cursor:pointer; }' +
    '.jstar { color:rgba(255,255,255,0.2); transition:all 0.15s ease; }' +
    '.jstar.active { color:#f59e0b; filter:drop-shadow(0 0 6px rgba(245,158,11,0.45)); transform:scale(1.08); }' +
    '.jpill-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:7px; margin-bottom:10px; }' +
    '.jpill-btn { padding:9px 6px; border-radius:10px; border:1px solid rgba(255,255,255,0.08); background:rgba(255,255,255,0.035); color:var(--text-secondary,#94a3b8); font-size:11px; font-weight:750; cursor:pointer; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); display:flex; flex-direction:column; align-items:center; gap:4px; font-family:inherit; }' +
    '.jpill-btn:hover { background:rgba(255,255,255,0.08); border-color:rgba(255,255,255,0.2); transform:translateY(-1px); }' +
    '.jpill-btn.active { background:linear-gradient(135deg,rgba(6,182,212,0.22),rgba(56,189,248,0.18)); border-color:rgba(6,182,212,0.5); color:#38bdf8; box-shadow:0 0 12px rgba(6,182,212,0.25); }' +
    '.jpill-btn .emo { font-size:18px; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.3)); }' +
    '.jstat-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(75px,1fr)); gap:7px; margin-bottom:10px; }' +
    '.jstat-tile { background:rgba(0,0,0,0.28); border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:8px 10px; text-align:center; backdrop-filter:blur(6px); }' +
    '.jstat-tile .lbl { font-size:8.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.8px; color:var(--text-tertiary,#64748b); margin-bottom:2px; }' +
    '.jstat-tile .val { font-family:"Sora",sans-serif; font-weight:850; font-size:13.5px; color:var(--text-primary,#f8fafc); }' +
    '.jstat-tile .val.cyan { color:#38bdf8; }' +
    '.jstat-tile .val.green { color:#34d399; }' +
    '.jstat-tile .val.orange { color:#fb923c; }' +
    '.jmoment-row { background:rgba(255,255,255,0.035); border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:8px 12px; margin-bottom:7px; display:flex; gap:10px; align-items:center; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); }' +
    '.jmoment-row:hover { background:rgba(255,255,255,0.06); border-color:rgba(255,255,255,0.15); transform:translateX(3px); }' +
    '.jmoment-ico { font-size:17px; flex-shrink:0; }' +
    '.jmoment-txt { flex:1; font-size:12px; color:var(--text-primary,#f8fafc); min-width:0; }' +
    '.jmoment-time { font-size:9.5px; font-weight:800; color:#38bdf8; background:rgba(56,189,248,0.12); padding:2px 6px; border-radius:5px; border:1px solid rgba(56,189,248,0.22); }' +
    '.jmoment-del { background:transparent; border:none; color:var(--text-tertiary,#64748b); cursor:pointer; font-size:12px; padding:2px 4px; border-radius:4px; }' +
    '.jmoment-del:hover { color:#ef4444; background:rgba(239,68,68,0.15); }' +
    '.jadd-bar { display:flex; gap:7px; align-items:center; background:rgba(0,0,0,0.3); padding:5px; border-radius:10px; border:1px solid rgba(255,255,255,0.08); margin-top:8px; }' +
    '.jico-btn { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); border-radius:7px; padding:6px 9px; font-size:16px; cursor:pointer; }' +
    '.jbtn-add { padding:7px 14px; border-radius:7px; border:1px solid rgba(6,182,212,0.45); background:linear-gradient(135deg,rgba(6,182,212,0.25),rgba(56,189,248,0.2)); color:#38bdf8; font-size:11px; font-weight:800; cursor:pointer; font-family:inherit; transition:all 0.18s ease; white-space:nowrap; }' +
    '.jbtn-add:hover { background:rgba(6,182,212,0.35); border-color:rgba(6,182,212,0.6); transform:translateY(-1px); }' +
    '.jlink-row { display:flex; align-items:center; gap:8px; background:rgba(0,0,0,0.28); border:1px solid rgba(255,255,255,0.07); border-radius:9px; padding:7px 10px; margin-bottom:6px; font-size:11.5px; }' +
    '.jlink-badge { font-size:10px; font-weight:800; color:#38bdf8; background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.25); padding:2px 7px; border-radius:5px; white-space:nowrap; }' +
    '.jlink-url { flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--text-secondary,#94a3b8); }' +
    '.jtags-wrap { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }' +
    '.jtag { display:inline-flex; align-items:center; gap:5px; padding:3px 9px; font-size:10.5px; font-weight:800; background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.25); color:#38bdf8; border-radius:6px; }' +
    '.jtag .jx { font-size:10px; cursor:pointer; opacity:0.7; }' +
    '.jtag .jx:hover { opacity:1; color:#ef4444; }';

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

  var locationName = '';
  var tripTitle = 'Active Adventure';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var draftRaw = window.localStorage.getItem('td_shell_designer_draft');
      if (draftRaw) {
        var draft = JSON.parse(draftRaw);
        if (draft) {
          locationName = draft.locationName || draft.destination || '';
          tripTitle = draft.name || (locationName ? locationName + ' Trip' : 'Active Adventure');
        }
      }
    }
  } catch (_) {}

  if (!state || !state.days) {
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
      tripName: tripTitle,
      activeDay: 'D0',
      days: {
        D0: {
          title: d0Title,
          rating: 4.8,
          mood: 'Good',
          sleep: '7.5h',
          energy: '85%',
          crewMorale: 'Solid Pace',
          crewNotes: '',
          distance: '12.4 km',
          elevation: '+850 m',
          movingTime: '4h 15m',
          avgPace: '20:30 /km',
          terrain: 'Moderate',
          waterConsumed: '3.2 L',
          electrolytes: '3 Tabs',
          springsFound: '2 Found',
          hydrationNotes: '',
          plannedWeight: '5.2 kg',
          actualWeight: '5.0 kg',
          gearDelta: '-0.2 kg',
          gearNotes: '',
          weatherCondition: 'Clear',
          weatherNotes: '',
          links: [],
          notes: initialNotes,
          tags: [],
          moments: initialMoments
        }
      }
    };
  }
  if (!state.tripName) state.tripName = tripTitle;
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
  if (!state.days[activeDayKey]) {
    state.days[activeDayKey] = {
      title: activeDayKey + ' Log',
      rating: 0,
      mood: 'Good',
      sleep: '--',
      energy: '--',
      crewMorale: 'Solid Pace',
      crewNotes: '',
      distance: '--',
      elevation: '--',
      movingTime: '--',
      avgPace: '--',
      terrain: 'Moderate',
      waterConsumed: '--',
      electrolytes: '--',
      springsFound: '--',
      hydrationNotes: '',
      plannedWeight: '--',
      actualWeight: '--',
      gearDelta: '--',
      gearNotes: '',
      weatherCondition: 'Clear',
      weatherNotes: '',
      links: [],
      notes: '',
      tags: [],
      moments: []
    };
  }
  var dayData = state.days[activeDayKey];
  var title = dayData.title || (activeDayKey + ' — Active Log');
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
    '<!-- Trip Banner -->' +
    '<div class="jw-trip-banner">' +
      '<div class="jw-trip-avatar">🏔️</div>' +
      '<div class="jw-trip-name-wrap">' +
        '<input type="text" class="jw-trip-input" id="jw-trip-title-input" value="' + _esc(state.tripName || 'Active Adventure') + '" placeholder="Trip Name..." />' +
        '<div class="jw-trip-meta">' +
          '<span>📅 Active Plan</span><span>•</span><span>📓 Day-by-Day Field Log</span>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- Header with Day Nav -->' +
    '<div class="journal-panel-header">' +
      '<div class="h">' +
        '<span class="emoji">📓</span>' +
        '<span class="title">Daily Field Journal</span>' +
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

    '<!-- 1. Entry Title & Rating (sec-cyan) -->' +
    '<div class="journal-section sec-cyan" id="jw-sec-1">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">📝</span><span>1. Entry Title & Rating</span><span class="section-badge done">✓ Saved</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jfield-lbl"><span>Daily Milestone / Location Title</span></div>' +
        '<input type="text" class="jinput" id="jw-entry-title" placeholder="Name this daily milestone..." value="' + _esc(dayData.title || '') + '" style="font-weight:700;" />' +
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
      '</div>' +
    '</div>' +

    '<!-- 2. Mood & Energy (sec-orange) -->' +
    '<div class="journal-section sec-orange" id="jw-sec-2">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">⚡</span><span>2. Mood, Energy & Sleep</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jfield-lbl"><span>How did the trail feel today?</span></div>' +
        '<div class="jpill-grid">' +
          '<button type="button" class="jpill-btn ' + (dayData.mood === 'Great' ? 'active' : '') + '" data-mood="Great"><span class="emo">🤩</span>Great</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.mood === 'Good' || !dayData.mood ? 'active' : '') + '" data-mood="Good"><span class="emo">😊</span>Good</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.mood === 'Okay' ? 'active' : '') + '" data-mood="Okay"><span class="emo">😐</span>Okay</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.mood === 'Tired' ? 'active' : '') + '" data-mood="Tired"><span class="emo">😓</span>Tired</button>' +
        '</div>' +
        '<div class="jstat-grid">' +
          '<div class="jstat-tile"><div class="lbl">Sleep Quality</div><div class="val cyan">' + _esc(dayData.sleep || '7.5h') + '</div></div>' +
          '<div class="jstat-tile"><div class="lbl">Energy Level</div><div class="val green">' + _esc(dayData.energy || '85%') + '</div></div>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- 3. Key Trail Moments Timeline (sec-purple) -->' +
    '<div class="journal-section sec-purple" id="jw-sec-3">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">📸</span><span>3. Key Trail Moments</span><span class="section-badge" id="jw-moments-badge">' + ((dayData.moments && dayData.moments.length) || 0) + ' Logged</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div id="jw-moments-list">';

  var moments = Array.isArray(dayData.moments) ? dayData.moments : [];
  if (moments.length === 0) {
    bodyHtml += '<div style="padding:8px; font-size:11.5px; color:var(--text-tertiary,#64748b); font-style:italic; text-align:center;">No trail moments logged yet. Add one below.</div>';
  } else {
    for (var mi = 0; mi < moments.length; mi++) {
      var m = moments[mi];
      bodyHtml += '<div class="jmoment-row">' +
        '<span class="jmoment-ico">' + _esc(m.icon || '📍') + '</span>' +
        '<span class="jmoment-txt">' + _esc(m.text || '') + '</span>' +
        '<span class="jmoment-time">' + _esc(m.time || '') + '</span>' +
        '<button type="button" class="jmoment-del" data-moment-idx="' + mi + '">✕</button>' +
        '</div>';
    }
  }

  bodyHtml += '</div>' +
        '<div class="jadd-bar">' +
          '<button type="button" class="jico-btn" id="jw-active-moment-ico">📍</button>' +
          '<input type="text" class="jinput" id="jw-moment-input" placeholder="Log moment (wildlife, pass summit, river crossing)..." />' +
          '<button type="button" class="jbtn-add" id="jw-moment-add">+ Add</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- 4. Adventure Crew & Companions (sec-cyan) -->' +
    '<div class="journal-section sec-cyan" id="jw-sec-crew">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">👥</span><span>4. Adventure Crew & Companions</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jfield-lbl"><span>Crew & Companion Morale</span></div>' +
        '<div class="jpill-grid">' +
          '<button type="button" class="jpill-btn ' + (dayData.crewMorale === 'Fired Up' ? 'active' : '') + '" data-crew-morale="Fired Up"><span class="emo">🔥</span>Fired Up</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.crewMorale === 'Solid Pace' || !dayData.crewMorale ? 'active' : '') + '" data-crew-morale="Solid Pace"><span class="emo">🤝</span>Solid Pace</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.crewMorale === 'Relaxed' ? 'active' : '') + '" data-crew-morale="Relaxed"><span class="emo">😌</span>Relaxed</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.crewMorale === 'Fatigued' ? 'active' : '') + '" data-crew-morale="Fatigued"><span class="emo">😴</span>Fatigued</button>' +
        '</div>' +
        '<div class="jfield-lbl"><span>Companion & Pet Notes (Water, Paws, Pacing)</span></div>' +
        '<textarea class="jinput" id="jw-crew-notes" placeholder="Notes on crew pace, pet hydration, shared load...">' + _esc(dayData.crewNotes || '') + '</textarea>' +
      '</div>' +
    '</div>' +

    '<!-- 5. Activity & Terrain Difficulty (sec-green) -->' +
    '<div class="journal-section sec-green" id="jw-sec-5">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">🏃</span><span>5. Activity & Metrics</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jstat-grid">' +
          '<div class="jstat-tile"><div class="lbl">Distance</div><div class="val cyan">' + _esc(dayData.distance || '12.4 km') + '</div></div>' +
          '<div class="jstat-tile"><div class="lbl">Elevation</div><div class="val green">' + _esc(dayData.elevation || '+850 m') + '</div></div>' +
          '<div class="jstat-tile"><div class="lbl">Moving Time</div><div class="val">' + _esc(dayData.movingTime || '4h 15m') + '</div></div>' +
          '<div class="jstat-tile"><div class="lbl">Avg Pace</div><div class="val orange">' + _esc(dayData.avgPace || '20:30 /km') + '</div></div>' +
        '</div>' +
        '<div class="jfield-lbl"><span>Terrain Difficulty</span></div>' +
        '<div class="jpill-grid">' +
          '<button type="button" class="jpill-btn ' + (dayData.terrain === 'Easy' ? 'active' : '') + '" data-terrain="Easy"><span class="emo">🧘</span>Easy</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.terrain === 'Moderate' || !dayData.terrain ? 'active' : '') + '" data-terrain="Moderate"><span class="emo">🥾</span>Moderate</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.terrain === 'Hard' ? 'active' : '') + '" data-terrain="Hard"><span class="emo">🔥</span>Hard</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.terrain === 'Limit' ? 'active' : '') + '" data-terrain="Limit"><span class="emo">💀</span>Limit</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- 6. Hydration & Nutrition Tracker (sec-blue) -->' +
    '<div class="journal-section sec-blue" id="jw-sec-6">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">💧</span><span>6. Hydration & Nutrition</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jstat-grid">' +
          '<div class="jstat-tile"><div class="lbl">Water Consumed</div><div class="val cyan">' + _esc(dayData.waterConsumed || '3.2 L') + '</div></div>' +
          '<div class="jstat-tile"><div class="lbl">Electrolytes</div><div class="val green">' + _esc(dayData.electrolytes || '3 Tabs') + '</div></div>' +
          '<div class="jstat-tile"><div class="lbl">Trail Springs</div><div class="val orange">' + _esc(dayData.springsFound || '2 Found') + '</div></div>' +
        '</div>' +
        '<div class="jfield-lbl"><span>Water Source & Nutrition Notes</span></div>' +
        '<textarea class="jinput" id="jw-hydration-notes" placeholder="Water flow reliability, filter performance, camp food notes...">' + _esc(dayData.hydrationNotes || '') + '</textarea>' +
      '</div>' +
    '</div>' +

    '<!-- 7. Gear & Pack: Plan vs Actual (sec-yellow) -->' +
    '<div class="journal-section sec-yellow" id="jw-sec-7">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">🎒</span><span>7. Gear & Pack: Plan vs Actual</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jstat-grid">' +
          '<div class="jstat-tile"><div class="lbl">Planned Base</div><div class="val">' + _esc(dayData.plannedWeight || '5.2 kg') + '</div></div>' +
          '<div class="jstat-tile"><div class="lbl">Actual Pack</div><div class="val cyan">' + _esc(dayData.actualWeight || '5.0 kg') + '</div></div>' +
          '<div class="jstat-tile"><div class="lbl">Delta</div><div class="val green">' + _esc(dayData.gearDelta || '-0.2 kg') + '</div></div>' +
        '</div>' +
        '<div class="jfield-lbl"><span>Gear MVPs & Lessons Learned</span></div>' +
        '<textarea class="jinput" id="jw-gear-notes" placeholder="Which gear worked great? What was unused dead weight?">' + _esc(dayData.gearNotes || '') + '</textarea>' +
      '</div>' +
    '</div>' +

    '<!-- 8. Weather & Sky Impact (sec-violet) -->' +
    '<div class="journal-section sec-violet" id="jw-sec-8">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">⛅</span><span>8. Weather & Sky Impact</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jfield-lbl"><span>Weather Conditions</span></div>' +
        '<div class="jpill-grid">' +
          '<button type="button" class="jpill-btn ' + (dayData.weatherCondition === 'Clear' || !dayData.weatherCondition ? 'active' : '') + '" data-weather="Clear"><span class="emo">☀️</span>Clear</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.weatherCondition === 'Mixed' ? 'active' : '') + '" data-weather="Mixed"><span class="emo">⛅</span>Mixed</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.weatherCondition === 'Rain' ? 'active' : '') + '" data-weather="Rain"><span class="emo">🌧️</span>Rain</button>' +
          '<button type="button" class="jpill-btn ' + (dayData.weatherCondition === 'Gusts' ? 'active' : '') + '" data-weather="Gusts"><span class="emo">💨</span>Gusts</button>' +
        '</div>' +
        '<textarea class="jinput" id="jw-weather-notes" placeholder="Wind speeds, temperature swings, celestial sky visibility...">' + _esc(dayData.weatherNotes || '') + '</textarea>' +
      '</div>' +
    '</div>' +

    '<!-- 9. Photos, GPS & External Activity Links (sec-purple) -->' +
    '<div class="journal-section sec-purple" id="jw-sec-links">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">🔗</span><span>9. Photos, GPS & External Links</span><span class="section-badge" id="jw-links-badge">' + ((dayData.links && dayData.links.length) || 0) + ' Links</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div id="jw-links-list">';

  var links = Array.isArray(dayData.links) ? dayData.links : [];
  if (links.length === 0) {
    bodyHtml += '<div style="padding:6px; font-size:11.5px; color:var(--text-tertiary,#64748b); font-style:italic; text-align:center;">No activity or photo links added yet.</div>';
  } else {
    for (var li = 0; li < links.length; li++) {
      var lk = links[li];
      bodyHtml += '<div class="jlink-row">' +
        '<span class="jlink-badge">' + _esc(lk.provider || '🔗 Link') + '</span>' +
        '<span class="jlink-url">' + _esc(lk.url || '') + '</span>' +
        '<button type="button" class="jmoment-del" data-link-idx="' + li + '">✕</button>' +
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

    '<!-- 10. Highlights, Reflections & Tags (sec-red) -->' +
    '<div class="journal-section sec-red" id="jw-sec-10">' +
      '<div class="journal-section-title" onclick="globalToggleJournalSection(this)">' +
        '<div class="journal-section-title-left"><span class="section-icon">✏️</span><span>10. Reflections, Narrative & Tags</span></div>' +
        '<div class="journal-section-toggle">▾</div>' +
      '</div>' +
      '<div class="journal-section-body">' +
        '<div class="jfield-lbl"><span>Field Reflections & Narrative</span></div>' +
        '<textarea class="jinput" id="jw-notes-input" placeholder="Reflections, observations, route difficulty notes...">' + _esc(dayData.notes || '') + '</textarea>' +
        '<div style="display:flex; gap:6px; margin-top:10px;">' +
          '<input type="text" class="jinput" id="jw-tag-input" placeholder="Add hashtag (#whitney, #alpine)..." />' +
          '<button type="button" class="jbtn-add" id="jw-tag-add">+ Tag</button>' +
        '</div>' +
        '<div class="jtags-wrap" id="jw-tags-wrap">';

  var tags = Array.isArray(dayData.tags) ? dayData.tags : [];
  for (var j = 0; j < tags.length; j++) {
    bodyHtml += '<span class="jtag">#' + _esc(tags[j]) + '<span class="jx" data-tag="' + _esc(tags[j]) + '">×</span></span>';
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

  // ── WIRING ──────────────────────────────────────────────────────────

  // Trip Name Change
  var tripInput = slotEl.querySelector('#jw-trip-title-input');
  if (tripInput) {
    tripInput.addEventListener('input', function () {
      state.tripName = this.value;
      _saveState(state);
    });
  }

  // Day buttons
  var dayBtns = slotEl.querySelectorAll('.journal-day-btn');
  for (var k = 0; k < dayBtns.length; k++) {
    dayBtns[k].addEventListener('click', function () {
      var d = this.getAttribute('data-day');
      if (d === 'add') {
        var count = Object.keys(state.days || {}).length;
        d = 'D' + count;
      }
      state.activeDay = d;
      if (!state.days) state.days = {};
      if (!state.days[d]) {
        state.days[d] = {
          title: d + ' Log',
          rating: 0,
          mood: 'Good',
          sleep: '--',
          energy: '--',
          crewMorale: 'Solid Pace',
          crewNotes: '',
          distance: '--',
          elevation: '--',
          movingTime: '--',
          avgPace: '--',
          terrain: 'Moderate',
          waterConsumed: '--',
          electrolytes: '--',
          springsFound: '--',
          hydrationNotes: '',
          plannedWeight: '--',
          actualWeight: '--',
          gearDelta: '--',
          gearNotes: '',
          weatherCondition: 'Clear',
          weatherNotes: '',
          links: [],
          notes: '',
          tags: [],
          moments: []
        };
      }
      _saveState(state);
      mountJournalWidget(slotEl, props);
    });
  }

  // Entry Title
  var titleInput = slotEl.querySelector('#jw-entry-title');
  if (titleInput) {
    titleInput.addEventListener('input', function () {
      dayData.title = this.value;
      _saveState(state);
    });
  }

  // Star Picker
  var stars = slotEl.querySelectorAll('.jstar');
  for (var s = 0; s < stars.length; s++) {
    stars[s].addEventListener('click', function () {
      var rating = Number(this.getAttribute('data-star')) || 0;
      dayData.rating = rating;
      _saveState(state);
      mountJournalWidget(slotEl, props);
    });
  }

  // Mood Buttons
  var moodBtns = slotEl.querySelectorAll('[data-mood]');
  for (var mb = 0; mb < moodBtns.length; mb++) {
    moodBtns[mb].addEventListener('click', function () {
      dayData.mood = this.getAttribute('data-mood');
      _saveState(state);
      mountJournalWidget(slotEl, props);
    });
  }

  // Crew Morale Buttons
  var crewBtns = slotEl.querySelectorAll('[data-crew-morale]');
  for (var cb = 0; cb < crewBtns.length; cb++) {
    crewBtns[cb].addEventListener('click', function () {
      dayData.crewMorale = this.getAttribute('data-crew-morale');
      _saveState(state);
      mountJournalWidget(slotEl, props);
    });
  }

  // Crew Notes
  var crewNotes = slotEl.querySelector('#jw-crew-notes');
  if (crewNotes) {
    crewNotes.addEventListener('input', function () {
      dayData.crewNotes = this.value;
      _saveState(state);
    });
  }

  // Terrain Buttons
  var terrainBtns = slotEl.querySelectorAll('[data-terrain]');
  for (var tb = 0; tb < terrainBtns.length; tb++) {
    terrainBtns[tb].addEventListener('click', function () {
      dayData.terrain = this.getAttribute('data-terrain');
      _saveState(state);
      mountJournalWidget(slotEl, props);
    });
  }

  // Hydration Notes
  var hydNotes = slotEl.querySelector('#jw-hydration-notes');
  if (hydNotes) {
    hydNotes.addEventListener('input', function () {
      dayData.hydrationNotes = this.value;
      _saveState(state);
    });
  }

  // Gear Notes
  var gearNotes = slotEl.querySelector('#jw-gear-notes');
  if (gearNotes) {
    gearNotes.addEventListener('input', function () {
      dayData.gearNotes = this.value;
      _saveState(state);
    });
  }

  // Weather Condition Buttons
  var weatherBtns = slotEl.querySelectorAll('[data-weather]');
  for (var wb = 0; wb < weatherBtns.length; wb++) {
    weatherBtns[wb].addEventListener('click', function () {
      dayData.weatherCondition = this.getAttribute('data-weather');
      _saveState(state);
      mountJournalWidget(slotEl, props);
    });
  }

  // Weather Notes
  var weatherNotes = slotEl.querySelector('#jw-weather-notes');
  if (weatherNotes) {
    weatherNotes.addEventListener('input', function () {
      dayData.weatherNotes = this.value;
      _saveState(state);
    });
  }

  // Moment Icon Cycle
  var iconBtn = slotEl.querySelector('#jw-active-moment-ico');
  var currentIcons = ['📍', '🏔️', '⛺', '☕', '🐐', '💧', '⛈️', '📸', '🌲', '🩹', '🥾'];
  var currentIconIdx = 0;
  if (iconBtn) {
    iconBtn.addEventListener('click', function () {
      currentIconIdx = (currentIconIdx + 1) % currentIcons.length;
      iconBtn.textContent = currentIcons[currentIconIdx];
    });
  }

  // Add Moment
  var momentAddBtn = slotEl.querySelector('#jw-moment-add');
  var momentInput = slotEl.querySelector('#jw-moment-input');
  if (momentAddBtn && momentInput) {
    var doAddMoment = function () {
      var val = momentInput.value.trim();
      if (!val) return;
      if (!Array.isArray(dayData.moments)) dayData.moments = [];
      var now = new Date();
      var timeStr = now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0');
      var ico = iconBtn ? iconBtn.textContent : '📍';
      dayData.moments.push({ time: timeStr, icon: ico, text: val });
      _saveState(state);
      mountJournalWidget(slotEl, props);
    };
    momentAddBtn.addEventListener('click', doAddMoment);
    momentInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doAddMoment();
    });
  }

  // Delete Moment
  var momentDelBtns = slotEl.querySelectorAll('[data-moment-idx]');
  for (var md = 0; md < momentDelBtns.length; md++) {
    momentDelBtns[md].addEventListener('click', function () {
      var idx = Number(this.getAttribute('data-moment-idx'));
      if (Array.isArray(dayData.moments) && !isNaN(idx)) {
        dayData.moments.splice(idx, 1);
        _saveState(state);
        mountJournalWidget(slotEl, props);
      }
    });
  }

  // Add Link
  var linkAddBtn = slotEl.querySelector('#jw-link-add');
  var linkUrlInput = slotEl.querySelector('#jw-link-url');
  var linkProvSelect = slotEl.querySelector('#jw-link-provider');
  if (linkAddBtn && linkUrlInput && linkProvSelect) {
    var doAddLink = function () {
      var url = linkUrlInput.value.trim();
      if (!url) return;
      var prov = linkProvSelect.value || '🔗 Link';
      if (!Array.isArray(dayData.links)) dayData.links = [];
      dayData.links.push({ provider: prov, url: url });
      _saveState(state);
      mountJournalWidget(slotEl, props);
    };
    linkAddBtn.addEventListener('click', doAddLink);
    linkUrlInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doAddLink();
    });
  }

  // Delete Link
  var linkDelBtns = slotEl.querySelectorAll('[data-link-idx]');
  for (var ld = 0; ld < linkDelBtns.length; ld++) {
    linkDelBtns[ld].addEventListener('click', function () {
      var idx = Number(this.getAttribute('data-link-idx'));
      if (Array.isArray(dayData.links) && !isNaN(idx)) {
        dayData.links.splice(idx, 1);
        _saveState(state);
        mountJournalWidget(slotEl, props);
      }
    });
  }

  // Notes input
  var notesInput = slotEl.querySelector('#jw-notes-input');
  if (notesInput) {
    notesInput.addEventListener('input', function () {
      dayData.notes = this.value;
      _saveState(state);
    });
  }

  // Add Tag
  var tagAddBtn = slotEl.querySelector('#jw-tag-add');
  var tagInput = slotEl.querySelector('#jw-tag-input');
  if (tagAddBtn && tagInput) {
    var doAddTag = function () {
      var val = tagInput.value.trim().replace(/^#/, '');
      if (!val) return;
      if (!Array.isArray(dayData.tags)) dayData.tags = [];
      if (dayData.tags.indexOf(val) === -1) dayData.tags.push(val);
      _saveState(state);
      mountJournalWidget(slotEl, props);
    };
    tagAddBtn.addEventListener('click', doAddTag);
    tagInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doAddTag();
    });
  }

  // Delete Tag
  var tagDelBtns = slotEl.querySelectorAll('.jx');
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
