/**
 * ActiveTripFullWidget.mjs — Active Trip Status panel for the inspector slot.
 * ==============================================================================
 *
 * Combines Route Status (waypoints, progress), Hydration, and Trip Timer into
 * one cohesive panel for the Active Trip sidebar tab.
 *
 * Data sources:
 *   - Trip draft:   window.atReadTripDraft()  (trip metadata)
 *   - Trip state:   window.atDeriveTripState() ('pre-deploy'|'active'|'complete')
 *   - Journal:      window.atReadJournalNotes() (for day entries)
 *
 * Mount contract:
 *   window.mountActiveTripFull(slotEl, props) → fills slot.innerHTML + wires handlers
 *   window.unmountActiveTripFull(slotEl) → clears slot
 */

  'use strict';

  // ── Helpers ──────────────────────────────────────────────────────────────

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _formatWeight(g) {
    if (g == null || isNaN(g)) return '--';
    if (g >= 1000) return (g / 1000).toFixed(2) + ' kg';
    return Math.round(g) + ' g';
  }

  function _getDraft() {
    try {
      if (typeof window !== 'undefined' && window.atReadTripDraft) {
        return window.atReadTripDraft();
      }
    } catch (_) {}
    return null;
  }

  function _getTripState() {
    try {
      if (typeof window !== 'undefined' && window.atDeriveTripState) {
        return window.atDeriveTripState();
      }
    } catch (_) {}
    return 'pre-deploy';
  }

  // ── Inject CSS ───────────────────────────────────────────────────────────

  var _cssInjected = false;

  function _injectCSS() {
    if (_cssInjected) return;
    _cssInjected = true;
    var css =
      '.atp-panel { font-family:\'Inter\',-apple-system,BlinkMacSystemFont,sans-serif;color:var(--text-primary,#f8fafc);display:flex;flex-direction:column;gap:10px;padding:12px; }' +
      '.atp-card { background:var(--glass-strong,rgba(7,10,19,0.75));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-lg,16px);padding:14px 16px;box-shadow:var(--shadow-card,0 8px 32px rgba(0,0,0,0.3));backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px); }' +
      '.atp-head { display:flex;align-items:center;justify-content:space-between;margin-bottom:10px; }' +
      '.atp-head-l { display:flex;align-items:center;gap:8px; }' +
      '.atp-head-icon { font-size:16px; }' +
      '.atp-head-title { font-family:\'Outfit\',sans-serif;font-weight:800;font-size:11px;letter-spacing:1px;text-transform:uppercase; }' +
      '.atp-badge { font-size:8px;font-weight:800;padding:1px 5px;border-radius:3px;letter-spacing:0.4px; }' +
      '.atp-badge-green { background:rgba(16,185,129,0.12);color:var(--success,#10b981); }' +
      '.atp-badge-cyan { background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4); }' +
      '.atp-ic { background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.06);padding:3px 9px;border-radius:99px;font-size:9.5px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);cursor:pointer;transition:all 0.15s ease;font-family:inherit; }' +
      '.atp-ic:hover { color:var(--text-primary,#f8fafc);border-color:rgba(255,255,255,0.15);background:rgba(255,255,255,0.08); }' +
      '.atp-ic-corr { color:var(--accent,#06b6d4);border-color:rgba(6,182,212,0.3); }' +
      '.atp-ic-corr:hover { background:rgba(6,182,212,0.1); }' +
      // Stat grid
      '.atp-sgrid { display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:10px; }' +
      '.atp-sbox { background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.04);border-radius:var(--radius-sm,8px);padding:8px 6px;text-align:center; }' +
      '.atp-sbox .lbl { font-size:7px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px; }' +
      '.atp-sbox .val { font-family:\'Outfit\',sans-serif;font-weight:850;font-size:14px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums; }' +
      '.atp-sbox .val.accent { color:var(--accent,#06b6d4); }' +
      '.atp-sbox .val.green { color:var(--success,#10b981); }' +
      '.atp-sbox .sub { font-size:7px;color:var(--text-tertiary,#64748b);margin-top:1px; }' +
      // Progress
      '.atp-progress-head { display:flex;align-items:center;justify-content:space-between;margin-bottom:2px;font-size:9px; }' +
      '.atp-progress-head .lbl { color:var(--text-secondary,#94a3b8);font-weight:700;text-transform:uppercase;letter-spacing:0.4px; }' +
      '.atp-progress-head .pct { font-family:\'Outfit\',sans-serif;font-weight:850;color:var(--accent,#06b6d4); }' +
      '.atp-progress { height:5px;background:rgba(255,255,255,0.04);border-radius:99px;position:relative;overflow:hidden;margin:4px 0 8px; }' +
      '.atp-progress-fill { position:absolute;inset:0;border-radius:99px;transition:width 0.5s ease; }' +
      // Waypoints
      '.atp-wp { position:relative;padding-left:20px;margin:2px 0; }' +
      '.atp-wp::before { content:\'\';position:absolute;left:7px;top:14px;bottom:-6px;width:1px;background:rgba(255,255,255,0.06); }' +
      '.atp-wp-last::before { display:none; }' +
      '.atp-wp-dot { position:absolute;left:3px;top:4px;width:9px;height:9px;border-radius:50%;background:transparent;border:2px solid rgba(255,255,255,0.1); }' +
      '.atp-wp-start { border-color:var(--success,#10b981);background:rgba(16,185,129,0.2); }' +
      '.atp-wp-current { border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.3);box-shadow:0 0 6px rgba(6,182,212,0.4); }' +
      '.atp-wp-end { border-color:var(--accent-purple,#a78bfa);background:rgba(167,139,250,0.2); }' +
      '.atp-wp-done { border-color:var(--success,#10b981);background:rgba(16,185,129,0.15); }' +
      '.atp-wp-lbl { font-size:10px;color:var(--text-primary,#f8fafc);font-weight:600; }' +
      '.atp-wp-sub { font-size:8px;color:var(--text-tertiary,#64748b); }' +
      // Hydration
      '.atp-hydro-target { display:flex;align-items:baseline;gap:4px;margin-bottom:2px; }' +
      '.atp-hydro-target .num { font-family:\'Outfit\',sans-serif;font-weight:900;font-size:28px;color:var(--accent,#06b6d4); }' +
      '.atp-hydro-target .unit { font-size:14px;font-weight:800;color:var(--text-tertiary,#64748b); }' +
      '.atp-hydro-target .per { font-size:10px;color:var(--text-secondary,#94a3b8);margin-left:auto; }' +
      '.atp-hydro-row { display:flex;align-items:center;justify-content:space-between;padding:3px 0;font-size:11px; }' +
      '.atp-hydro-row .k { color:var(--text-secondary,#94a3b8); }' +
      '.atp-hydro-row .v { font-family:\'Outfit\',sans-serif;font-weight:850;color:var(--text-primary,#f8fafc);font-size:12px; }' +
      '.atp-hydro-foot { display:flex;justify-content:space-between;font-size:8px;color:var(--text-tertiary,#64748b);margin-bottom:6px; }' +
      '.atp-hydro-foot strong { font-weight:800; }' +
      // Timer
      '.atp-timer { font-family:\'JetBrains Mono\',ui-monospace,monospace;font-size:28px;font-weight:800;color:var(--accent,#06b6d4);text-align:center;letter-spacing:3px;padding:4px 0;font-variant-numeric:tabular-nums; }' +
      '.atp-timer-sub { font-size:10px;color:var(--text-tertiary,#64748b);text-align:center;margin-bottom:6px; }' +
      '.atp-dots { display:flex;gap:6px;margin:6px 0 0; }' +
      '.atp-dot { flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 4px;border-radius:6px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.04);font-size:9px;color:var(--text-tertiary,#64748b); }' +
      '.atp-dot .circle { width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:8px;font-weight:900;font-family:\'Outfit\',sans-serif;border:1.5px solid rgba(255,255,255,0.1);color:var(--text-tertiary,#64748b); }' +
      '.atp-dot.done .circle { background:var(--success,#10b981);border-color:var(--success,#10b981);color:#fff; }' +
      '.atp-dot.current .circle { background:var(--accent,#06b6d4);border-color:var(--accent,#06b6d4);color:#fff;box-shadow:0 0 6px rgba(6,182,212,0.4); }' +
      '.atp-dot .label { font-size:7px;font-weight:700;text-transform:uppercase;letter-spacing:0.3px; }';

    var styleEl = document.createElement('style');
    styleEl.textContent = css;
    styleEl.setAttribute('data-atp-css', '');
    document.head.appendChild(styleEl);
  }

  // ── Build HTML ───────────────────────────────────────────────────────────

  function _buildWaypointsHtml(draft, state) {
    var waypoints = [];
    if (draft && draft.waypoints && Array.isArray(draft.waypoints)) {
      waypoints = draft.waypoints;
    }

    if (waypoints.length === 0) {
      // Default waypoints from trip data
      var origin = (draft && (draft.origin || draft.location || '')) || 'Trailhead';
      var dest = (draft && (draft.destination || '')) || 'Destination';
      waypoints = [
        { name: origin, sub: 'Start', dotClass: 'atp-wp-start' },
        { name: dest, sub: 'Destination', dotClass: 'atp-wp-end' }
      ];
    }

    var html = '';
    for (var i = 0; i < waypoints.length; i++) {
      var wp = waypoints[i];
      var isLast = i === waypoints.length - 1;
      var dotClass = wp.dotClass || 'atp-wp-start';
      if (i > 0 && i < waypoints.length - 1 && dotClass === 'atp-wp-start') {
        var dist = wp.distance || '';
        var elev = wp.elevation || '';
        var infoParts = [];
        if (dist) infoParts.push(dist + ' km');
        if (elev) infoParts.push(elev + ' m');
        var status = wp.status || '';
        if (status === 'done' || wp.completed) { dotClass = 'atp-wp-done'; }
        else if (wp.current) { dotClass = 'atp-wp-current'; }

        html += '<div class="atp-wp' + (isLast ? ' atp-wp-last' : '') + '">' +
          '<div class="atp-wp-dot ' + dotClass + '"></div>' +
          '<div class="atp-wp-lbl">' + _esc(wp.name || 'Waypoint') + '</div>' +
          '<div class="atp-wp-sub">' + (status === 'done' ? '✓ Done' : infoParts.join(' · ')) + '</div>' +
          '</div>';
      } else {
        html += '<div class="atp-wp' + (isLast ? ' atp-wp-last' : '') + '">' +
          '<div class="atp-wp-dot ' + dotClass + '"></div>' +
          '<div class="atp-wp-lbl">' + _esc(wp.name || (i === 0 ? 'Start' : 'End')) + '</div>' +
          '<div class="atp-wp-sub">' + _esc(wp.sub || '') + '</div>' +
          '</div>';
      }
    }
    return html;
  }

  function _buildDayDotsHtml(state, totalDays) {
    var html = '';
    var labels = ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5'];
    totalDays = totalDays || 3;
    var currentDay = 1;
    if (state === 'active') currentDay = 2;
    else if (state === 'complete') currentDay = totalDays + 1;

    for (var d = 1; d <= totalDays; d++) {
      var cls = '';
      var inner = String(d);
      if (d < currentDay) { cls = 'done'; inner = '✓'; }
      else if (d === currentDay) { cls = 'current'; }
      html += '<div class="atp-dot ' + cls + '">' +
        '<div class="circle">' + inner + '</div>' +
        '<span class="label">' + (labels[d - 1] || 'Day ' + d) + '</span>' +
        '</div>';
    }
    return html;
  }

  // ── Main mount ───────────────────────────────────────────────────────────

  function mountActiveTripFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    _injectCSS();

    var draft = props.draft || _getDraft();
    var state = props.state || _getTripState();

    var dist = draft ? (draft.distance || draft.tripDistance || '--') : '--';
    var ascent = draft ? (draft.ascent || draft.tripAscent || '--') : '--';
    var duration = draft ? (draft.duration || draft.tripDays || '--') : '--';
    var totalDays = typeof duration === 'number' ? duration : 3;
    var hTarget = draft ? Number(draft.hydrationTarget || 4.4) : 4.4;
    var hRate = (hTarget / 24).toFixed(2);
    var hLytes = draft ? (draft.hydrationElectrolytes || '7 tabs') : '7 tabs';

    var pct = typeof dist === 'number' && totalDays > 0 ? Math.round((1 / totalDays) * 100) : 35;
    var pctDisplay = Math.min(pct, 100);

    var template =
      // ── Route Status ────────────────────────────────
      '<div class="atp-card">' +
        '<div class="atp-head">' +
          '<div class="atp-head-l">' +
            '<span class="atp-head-icon">📍</span>' +
            '<span class="atp-head-title">Route Status</span>' +
            '<span class="atp-badge atp-badge-green" data-bind="atp-state-badge">' +
              (state === 'active' ? 'On trail · Day 2' : state === 'complete' ? 'Completed' : 'Ready') +
            '</span>' +
          '</div>' +
          '<button type="button" class="atp-ic atp-ic-corr" id="atp-full-map-btn">🌍 Full map</button>' +
        '</div>' +

        // Stats grid
        '<div class="atp-sgrid">' +
          '<div class="atp-sbox">' +
            '<div class="lbl">Distance</div>' +
            '<div class="val accent" data-bind="atp-dist">' + (typeof dist === 'number' ? dist : '--') + ' <span style="font-size:10px;font-weight:700;">km</span></div>' +
            '<div class="sub" data-bind="atp-dist-of">of ' + (typeof dist === 'number' ? dist : '--') + ' km</div>' +
          '</div>' +
          '<div class="atp-sbox">' +
            '<div class="lbl">Ascent</div>' +
            '<div class="val" data-bind="atp-ascent">+' + (typeof ascent === 'number' ? ascent : '--') + ' <span style="font-size:10px;font-weight:700;">m</span></div>' +
            '<div class="sub" data-bind="atp-ascent-of">of +' + (typeof ascent === 'number' ? ascent : '--') + ' m</div>' +
          '</div>' +
          '<div class="atp-sbox">' +
            '<div class="lbl">Elapsed</div>' +
            '<div class="val green" data-bind="atp-elapsed">' + (state === 'active' ? '2d · 4h' : state === 'complete' ? totalDays + 'd' : '--') + '</div>' +
            '<div class="sub" data-bind="atp-elapsed-of">of ' + totalDays + ' days</div>' +
          '</div>' +
        '</div>' +

        // Progress bar
        '<div class="atp-progress-head">' +
          '<span class="lbl">Trip Progress</span>' +
          '<span class="pct" data-bind="atp-progress-pct">' + pctDisplay + '%</span>' +
        '</div>' +
        '<div class="atp-progress">' +
          '<div class="atp-progress-fill" style="width:' + pctDisplay + '%;background:linear-gradient(90deg,var(--success,#10b981),var(--accent,#06b6d4));box-shadow:0 0 6px rgba(6,182,212,0.3);"></div>' +
        '</div>' +

        // Waypoints
        '<div id="atp-waypoints">' +
          _buildWaypointsHtml(draft, state) +
        '</div>' +
      '</div>' +

      // ── Hydration ──────────────────────────────────
      '<div class="atp-card">' +
        '<div class="atp-head">' +
          '<div class="atp-head-l">' +
            '<span class="atp-head-icon">💧</span>' +
            '<span class="atp-head-title">Hydration</span>' +
            '<span class="atp-badge atp-badge-cyan">Per day</span>' +
          '</div>' +
        '</div>' +

        '<div class="atp-hydro-target">' +
          '<span class="num">' + hTarget.toFixed(1) + '</span>' +
          '<span class="unit">L</span>' +
          '<span class="per">target per day</span>' +
        '</div>' +

        '<div class="atp-progress">' +
          '<div class="atp-progress-fill" style="width:27%;background:linear-gradient(90deg,var(--accent-blue,#3b82f6),var(--accent,#06b6d4));box-shadow:0 0 6px rgba(59,130,246,0.3);"></div>' +
        '</div>' +

        '<div class="atp-hydro-foot">' +
          '<span>Consumed: <strong style="color:var(--success,#10b981);" data-bind="atp-hydro-consumed">1.2 L</strong></span>' +
          '<span>Remaining: <strong style="color:var(--accent,#06b6d4);" data-bind="atp-hydro-remaining">3.2 L</strong></span>' +
        '</div>' +

        '<div class="atp-hydro-row"><span class="k">Active rate</span><span class="v" data-bind="atp-hydro-rate">' + hRate + ' L/hr</span></div>' +
        '<div class="atp-hydro-row"><span class="k">Electrolytes</span><span class="v" data-bind="atp-hydro-lytes">' + _esc(hLytes) + '</span></div>' +
        '<div class="atp-hydro-row"><span class="k">Water weight</span><span class="v" data-bind="atp-hydro-weight">' + hTarget.toFixed(1) + ' kg</span></div>' +
      '</div>' +

      // ── Trip Timer ─────────────────────────────────
      '<div class="atp-card">' +
        '<div class="atp-head">' +
          '<div class="atp-head-l">' +
            '<span class="atp-head-icon">⏱️</span>' +
            '<span class="atp-head-title">Trip Timer</span>' +
            '<span class="atp-badge atp-badge-cyan" data-bind="atp-timer-badge">2 / ' + totalDays + ' days</span>' +
          '</div>' +
        '</div>' +

        '<div class="atp-timer" data-bind="atp-timer-clock">' + (state === 'active' ? '02:04:18' : state === 'complete' ? '96:00:00' : '00:00:00') + '</div>' +
        '<div class="atp-timer-sub" data-bind="atp-timer-sub">' +
          (state === 'active' ? 'Day 2 of ' + totalDays + ' — elapsed on trail' : state === 'complete' ? 'Trip complete' : 'Not started yet') +
        '</div>' +

        '<div class="atp-dots" id="atp-day-dots">' +
          _buildDayDotsHtml(state, totalDays) +
        '</div>' +
      '</div>';

    slotEl.innerHTML = '<div class="atp-panel" id="atp-panel">' + template + '</div>';

    // ── Wire events ──────────────────────────────────
    var panel = slotEl.querySelector('#atp-panel');
    if (!panel) return;

    // Full map button
    var mapBtn = panel.querySelector('#atp-full-map-btn');
    if (mapBtn) {
      mapBtn.addEventListener('click', function () {
        if (typeof window.globalShowPanel === 'function') {
          try { window.globalShowPanel('map'); } catch (_) {}
        }
      });
    }
  }

  function unmountActiveTripFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Register ─────────────────────────────────────────────────────────────

  if (typeof window !== 'undefined') {
    window.ActiveTripFullTemplate = null;
    window.mountActiveTripFull = mountActiveTripFull;
    window.unmountActiveTripFull = unmountActiveTripFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('ActiveTripFull', {
        mount: mountActiveTripFull,
        unmount: unmountActiveTripFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountActiveTripFull, unmountActiveTripFull };
