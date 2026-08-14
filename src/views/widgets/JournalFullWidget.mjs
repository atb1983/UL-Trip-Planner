/**
 * JournalFullWidget.mjs — Side-panel inspector widget for the Trip Journal.
 * =========================================================================
 *
 * Provides:
 *   - Rating & Vibe score hero
 *   - Quick Stats grid (Active Day, Logged Moments Count, Sleep Quality, Vibe)
 *   - Activity & Pack snapshot (Distance, Elevation, Pack Delta)
 *   - Latest Entry Notes preview snippet
 *   - Recent Logged Moments list with time chips
 *   - Links & Photos status
 *   - Focus Full Journal on Canvas CTA button
 *
 * Public API:
 *   mountJournalFull(slotEl, props) -> fills slot.innerHTML + wires handlers
 *   unmountJournalFull(slotEl) -> clears slot
 */

'use strict';

// ── CSS Injection ────────────────────────────────────────────────────────

function _injectCSS() {
  if (typeof document === 'undefined') return;
  if (document.querySelector && document.querySelector('style[data-jf-css]')) return;

  var css =
    '/* ── Journal Full Side-Panel Widget ────────────────────────────────── */' +
    '.jf-card { width:100%; box-sizing:border-box; background:linear-gradient(135deg, rgba(15,23,42,0.85), rgba(30,41,59,0.75)); border:1px solid rgba(255,255,255,0.09); border-radius:16px; padding:18px; backdrop-filter:blur(14px); font-family:"Inter",system-ui,sans-serif; color:var(--text-primary, #f8fafc); box-shadow:0 8px 32px rgba(0,0,0,0.3); }' +
    '.jf-card * { box-sizing:border-box; }' +
    '.jf-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:14px; padding-bottom:12px; border-bottom:1px solid rgba(255,255,255,0.09); }' +
    '.jf-header .h { display:flex; align-items:center; gap:9px; }' +
    '.jf-header .emoji { font-size:18px; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.4)); }' +
    '.jf-header .title { font-family:"Sora",sans-serif; font-weight:800; font-size:14.5px; background:linear-gradient(135deg,#f8fafc,#cbd5e1); -webkit-background-clip:text; -webkit-text-fill-color:transparent; }' +
    '.jf-badge { font-size:10px; font-weight:800; padding:3px 10px; border-radius:99px; background:linear-gradient(135deg,rgba(6,182,212,0.2),rgba(56,189,248,0.15)); color:#38bdf8; border:1px solid rgba(6,182,212,0.4); text-transform:uppercase; letter-spacing:0.6px; box-shadow:0 0 10px rgba(6,182,212,0.2); }' +
    '.jf-hero { background:linear-gradient(135deg, rgba(6,182,212,0.15), rgba(168,85,247,0.15)); border:1px solid rgba(6,182,212,0.3); border-radius:14px; padding:16px; text-align:center; margin-bottom:14px; box-shadow:inset 0 1px 1px rgba(255,255,255,0.1); }' +
    '.jf-score { font-family:"Outfit",sans-serif; font-size:36px; font-weight:900; background:linear-gradient(135deg, #38bdf8, #818cf8); -webkit-background-clip:text; -webkit-text-fill-color:transparent; line-height:1; margin-bottom:4px; filter:drop-shadow(0 2px 8px rgba(56,189,248,0.3)); }' +
    '.jf-stars { font-size:16px; margin:4px 0; color:#f59e0b; letter-spacing:2px; filter:drop-shadow(0 2px 4px rgba(245,158,11,0.3)); }' +
    '.jf-vibe-lbl { font-size:11.5px; color:var(--text-secondary, #94a3b8); font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }' +
    '.jf-grid { display:grid; grid-template-columns:1fr 1fr; gap:9px; margin-bottom:12px; }' +
    '.jf-stat-card { background:rgba(0,0,0,0.28); border:1px solid rgba(255,255,255,0.07); border-radius:12px; padding:9px 12px; backdrop-filter:blur(6px); transition:all 0.18s ease; }' +
    '.jf-stat-card:hover { border-color:rgba(255,255,255,0.15); background:rgba(0,0,0,0.35); }' +
    '.jf-stat-lbl { font-size:8.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.9px; color:var(--text-tertiary, #64748b); margin-bottom:3px; }' +
    '.jf-stat-val { font-family:"Sora",sans-serif; font-weight:800; font-size:13.5px; color:var(--text-primary, #f8fafc); }' +
    '.jf-stat-val.accent { color:#38bdf8; }' +
    '.jf-stat-val.green { color:#34d399; }' +
    '.jf-sec-lbl { font-size:9.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.7px; color:var(--text-tertiary,#64748b); margin-bottom:6px; }' +
    '.jf-notes-wrap { background:rgba(0,0,0,0.28); border:1px dashed rgba(255,255,255,0.12); border-radius:12px; padding:11px 13px; margin-bottom:14px; font-size:11.5px; color:var(--text-secondary, #94a3b8); font-style:italic; line-height:1.45; }' +
    '.jf-moments-list { display:grid; gap:7px; margin-bottom:14px; }' +
    '.jf-moment-row { display:flex; align-items:center; justify-content:space-between; padding:8px 11px; background:rgba(255,255,255,0.035); border:1px solid rgba(255,255,255,0.06); border-radius:10px; font-size:11.5px; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); }' +
    '.jf-moment-row:hover { background:rgba(255,255,255,0.06); border-color:rgba(255,255,255,0.12); transform:translateX(3px); }' +
    '.jf-moment-time { font-size:9.5px; font-weight:800; color:#38bdf8; background:rgba(56,189,248,0.1); padding:2px 6px; border-radius:5px; }' +
    '.jf-actions { display:grid; gap:8px; }' +
    '.jf-btn { width:100%; padding:11px 14px; border-radius:12px; font-size:12px; font-weight:800; cursor:pointer; font-family:inherit; transition:all 0.18s cubic-bezier(0.16,1,0.3,1); display:flex; align-items:center; justify-content:center; gap:8px; border:none; }' +
    '.jf-btn-primary { background:linear-gradient(135deg, rgba(6,182,212,0.25), rgba(56,189,248,0.2)); border:1px solid rgba(6,182,212,0.45); color:#e0f2fe; box-shadow:0 4px 14px rgba(6,182,212,0.2); }' +
    '.jf-btn-primary:hover { background:linear-gradient(135deg, rgba(6,182,212,0.35), rgba(56,189,248,0.3)); border-color:rgba(6,182,212,0.6); transform:translateY(-2px); box-shadow:0 6px 20px rgba(6,182,212,0.3); }';

  var styleEl = document.createElement('style');
  styleEl.setAttribute('data-jf-css', '1');
  styleEl.textContent = css;
  document.head.appendChild(styleEl);
}

function _esc(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _readJournalState() {
  var state = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_active_trip_journal');
      if (raw) state = JSON.parse(raw);
    }
  } catch (_) {}

  if (!state || !state.days) {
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
          distance: '12.4 km',
          elevation: '+850 m',
          gearDelta: '-0.2 kg',
          notes: initialNotes,
          tags: [],
          moments: initialMoments,
          links: []
        }
      }
    };
  }
  return state;
}

function mountJournalFull(slotEl, props) {
  props = props || {};
  if (!slotEl) return;
  _injectCSS();

  var state = _readJournalState();
  var activeDayKey = state.activeDay || 'D0';
  var dayData = (state.days && state.days[activeDayKey]) || {};
  var title = dayData.title || (activeDayKey + ' — Active Log');
  var rating = Number(dayData.rating) || 0;
  var ratingStr = rating > 0 ? rating.toFixed(1) : '--';
  var sleep = dayData.sleep || '--';
  var energy = dayData.energy || '--';
  var mood = dayData.mood || 'Good';
  var distance = dayData.distance || '--';
  var elevation = dayData.elevation || '--';
  var gearDelta = dayData.gearDelta || '--';
  var notes = dayData.notes || 'No reflections or notes recorded yet.';
  var moments = Array.isArray(dayData.moments) ? dayData.moments : [];
  var links = Array.isArray(dayData.links) ? dayData.links : [];

  var html = '<div class="jf-card">' +
    '<div class="jf-header">' +
      '<div class="h">' +
        '<span class="emoji">📓</span>' +
        '<span class="title">Trip Journal Companion</span>' +
      '</div>' +
      '<span class="jf-badge">' + _esc(activeDayKey) + '</span>' +
    '</div>' +

    '<!-- Rating Hero -->' +
    '<div class="jf-hero">' +
      '<div class="jf-score">' + _esc(ratingStr) + '</div>' +
      '<div class="jf-stars">' + (rating > 0 ? '⭐️⭐️⭐️⭐️⭐️' : '☆☆☆☆☆') + '</div>' +
      '<div class="jf-vibe-lbl">' + _esc(title) + '</div>' +
    '</div>' +

    '<!-- Quick Stats Grid -->' +
    '<div class="jf-grid">' +
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Active Day</div><div class="jf-stat-val accent">' + _esc(activeDayKey) + '</div></div>' +
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Moments</div><div class="jf-stat-val">' + moments.length + ' Logged</div></div>' +
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Sleep</div><div class="jf-stat-val">' + _esc(sleep) + '</div></div>' +
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Vibe</div><div class="jf-stat-val accent">' + _esc(mood) + '</div></div>' +
    '</div>' +

    '<!-- Activity Snapshot -->' +
    '<div class="jf-grid">' +
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Distance</div><div class="jf-stat-val green">' + _esc(distance) + '</div></div>' +
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Elevation</div><div class="jf-stat-val green">' + _esc(elevation) + '</div></div>' +
    '</div>' +

    '<!-- Latest Note Preview -->' +
    '<div class="jf-sec-lbl">Latest Field Note</div>' +
    '<div class="jf-notes-wrap">"' + _esc(notes.length > 90 ? notes.substring(0, 90) + '…' : notes) + '"</div>' +

    '<!-- Moments List -->' +
    '<div class="jf-sec-lbl">Recent Trail Moments (' + moments.length + ')</div>' +
    '<div class="jf-moments-list">';

  if (!moments.length) {
    html += '<div class="jf-moment-row"><span>📝 No moments logged yet</span></div>';
  } else {
    for (var i = 0; i < Math.min(moments.length, 3); i++) {
      var m = moments[i];
      html += '<div class="jf-moment-row">' +
        '<span>' + _esc(m.icon || '📍') + ' ' + _esc(m.text || '') + '</span>' +
        '<span class="jf-moment-time">' + _esc(m.time || '') + '</span>' +
        '</div>';
    }
  }

  html += '</div>';

  if (links.length > 0) {
    html += '<div class="jf-sec-lbl">External Links (' + links.length + ')</div>' +
      '<div style="display:flex; flex-wrap:wrap; gap:5px; margin-bottom:14px;">';
    for (var li = 0; li < links.length; li++) {
      html += '<span style="font-size:10px; font-weight:800; color:#38bdf8; background:rgba(6,182,212,0.12); padding:3px 7px; border-radius:5px; border:1px solid rgba(6,182,212,0.25);">' + _esc(links[li].provider || '🔗') + '</span>';
    }
    html += '</div>';
  }

  html += '<!-- Actions -->' +
    '<div class="jf-actions">' +
      '<button type="button" class="jf-btn jf-btn-primary" data-jf-action="focus-full-journal">🔍 Focus Full Journal on Canvas</button>' +
    '</div>' +
    '</div>';

  slotEl.innerHTML = html;

  // Wire action button
  var focusBtn = slotEl.querySelector('[data-jf-action="focus-full-journal"]');
  if (focusBtn) {
    focusBtn.addEventListener('click', function () {
      if (typeof window !== 'undefined') {
        if (typeof window.globalFocusJournal === 'function') {
          window.globalFocusJournal();
        } else if (typeof window.globalFocusFullJournal === 'function') {
          window.globalFocusFullJournal();
        } else {
          var canvasEl = document.querySelector('#slot-journal-at, [data-widget="Journal"], .jw-panel');
          if (canvasEl) {
            canvasEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            canvasEl.style.boxShadow = '0 0 35px rgba(6, 182, 212, 0.6)';
            setTimeout(function () { canvasEl.style.boxShadow = ''; }, 1200);
          }
        }
      }
    });
  }
}

function unmountJournalFull(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

var TEMPLATE = '<div id="at-insp-journal"></div>';

if (typeof window !== 'undefined') {
  window.JournalFullTemplate = TEMPLATE;
  window.mountJournalFull = mountJournalFull;
  window.unmountJournalFull = unmountJournalFull;
  window.mountJournalFullWidget = mountJournalFull;
  window.unmountJournalFullWidget = unmountJournalFull;

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('JournalFull', {
      name: 'Journal Inspector',
      category: 'planning',
      icon: '📓',
      mount: mountJournalFull,
      unmount: unmountJournalFull
    });
  }
}

export { mountJournalFull, unmountJournalFull, TEMPLATE };
