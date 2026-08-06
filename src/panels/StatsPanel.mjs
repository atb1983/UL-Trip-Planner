/**
 * StatsPanel — inspector-slot adapter for Lifetime Stats.
 * =========================================================================
 * Rewritten (2026-07-30): Matching stats_panel_mockup.html design with
 * canon AGENTS.md patterns — no inline styles, uses design tokens,
 * i18n via S.t(), shared panel builders.
 *
 * 2026-08 split: the Lifetime Metrics plugin was split into `lifetime`
 * (this panel — stats only) and `achievements` (AchievementsPanel.mjs —
 * badges, progress ring, next unlock).
 *
 * NO import statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  var S = (typeof window !== 'undefined' && window._sharedPanel) || {
    t: function (_, f) { return f || ''; },
    // Fallback for partial-shell renders where _shared-panel.mjs hasn't
    // loaded yet (mirrors the canonical builder so getContent never throws).
    buildOpenFullBtn: function (btnId, label, icon) {
      return '<button type="button" class="panel-open-full-btn" id="' + btnId + '"><span aria-hidden="true">' + (icon || '\u26F6') + '</span> ' + label + '</button>';
    }
  };
  function _t(key, fallback) {
    if (typeof S.t === 'function') return S.t(key, fallback || key);
    return fallback || key;
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Month labels used by the SVG charts AND the derived-stats summary
  // strip — one source so bucket indexes always line up with labels.
  var MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  function _readStats() {
    var tripsCount = 0, totalDistance = 0, totalElevation = 0, longestTrip = 0, avgBaseWeight = 4.2;
    var activeSince = null, level = 'Trailblazer';
    // 12 month buckets (0-11). BUGFIX (2026-08): the old `getMonth() % 7`
    // clamped Aug-Dec (7-11) into the Jan-May buckets, so the trend charts
    // silently merged half the year and the "best month" was garbage.
    var monthlyDist = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var monthlyElev = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var hasData = false;
    var trips = [];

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

    if (typeof window !== 'undefined' && window.TripLogsRepository) {
      try {
        var logs = window.TripLogsRepository.getAll();
        if (Array.isArray(logs) && logs.length > 0) {
          hasData = true;
          trips = logs;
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
              var mIdx = new Date(d).getMonth();  // 0-11 (was `% 7` — see BUGFIX above)
              monthlyDist[mIdx] += Math.round(km);
              monthlyElev[mIdx] += Math.round(elev);
            }
          }
          if (!totalDistance) totalDistance = Math.round(calcKm);
          if (!totalElevation) totalElevation = Math.round(calcElev);
        }
      } catch (_) {}
    }

    // Derived "highlights" — the useful-per-trip numbers the summary
    // strip renders. Computed from the FINAL totals (the repository may
    // supply them without trips, or the trips may compute them).
    var finalKm = Math.round(totalDistance);
    var finalElev = Math.round(totalElevation);
    var avgKmPerTrip = tripsCount > 0 ? Math.round(finalKm / tripsCount) : 0;
    var avgElevPerTrip = tripsCount > 0 ? Math.round(finalElev / tripsCount) : 0;
    var bestMonthIdx = 0;
    for (var bm = 1; bm < 12; bm++) {
      if (monthlyDist[bm] > monthlyDist[bestMonthIdx]) bestMonthIdx = bm;
    }

    return {
      tripsCount: tripsCount,
      totalDistance: finalKm,
      totalElevation: finalElev,
      longestTrip: Math.round(longestTrip),
      avgBaseWeight: avgBaseWeight,
      activeSince: activeSince || '2024-01-01',
      level: level,
      monthlyDistance: monthlyDist,
      monthlyElevation: monthlyElev,
      hasData: hasData,
      trips: trips,
      // ── Derived highlights (summary strip) ──
      avgKmPerTrip: avgKmPerTrip,
      avgElevPerTrip: avgElevPerTrip,
      bestMonth: MONTH_NAMES[bestMonthIdx] || 'Jan',
      bestMonthKm: monthlyDist[bestMonthIdx]
    };
  }

  function _renderDistanceSvgChart(monthlyData) {
    var data = (monthlyData && monthlyData.length) ? monthlyData : [18, 34, 42, 68, 85, 92, 45, 60, 75, 52, 30, 40];
    var maxVal = Math.max.apply(null, data) || 100;
    var width = 340, height = 80, padLeft = 28, padBottom = 16;
    var chartW = width - padLeft - 8, chartH = height - padBottom - 6;
    var months = MONTH_NAMES;
    var points = [];
    for (var i = 0; i < data.length; i++) {
      var x = padLeft + (i / (data.length - 1)) * chartW;
      var y = (height - padBottom) - (data[i] / maxVal) * chartH;
      points.push({ x: x, y: y, val: data[i], label: months[i] || ('M' + (i + 1)) });
    }
    var pathD = 'M ' + points[0].x + ' ' + points[0].y;
    for (var j = 1; j < points.length; j++) {
      var cx = (points[j - 1].x + points[j].x) / 2;
      pathD += ' C ' + cx + ' ' + points[j - 1].y + ', ' + cx + ' ' + points[j].y + ', ' + points[j].x + ' ' + points[j].y;
    }
    var areaD = pathD + ' L ' + points[points.length - 1].x + ' ' + (height - padBottom) + ' L ' + points[0].x + ' ' + (height - padBottom) + ' Z';
    var uid = '_d' + Math.random().toString(36).slice(2, 6);
    var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;height:auto;overflow:visible;">'
      + '<defs><linearGradient id="g' + uid + '" x1="0" y1="0" x2="0" y2="1">'
      +   '<stop offset="0%" stop-color="var(--accent,#06b6d4)" stop-opacity="0.28"/>'
      +   '<stop offset="100%" stop-color="var(--accent,#06b6d4)" stop-opacity="0.0"/>'
      + '</linearGradient></defs>'
      + '<line x1="' + padLeft + '" y1="' + (height - padBottom) + '" x2="' + width + '" y2="' + (height - padBottom) + '" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>'
      + '<path d="' + areaD + '" fill="url(#g' + uid + ')"/>'
      + '<path d="' + pathD + '" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
    for (var k = 0; k < points.length; k++) {
      var pt = points[k];
      svg += '<circle class="sp-chart-dp pp-pointer" data-month="' + pt.label + '" data-value="' + pt.val + '" cx="' + pt.x + '" cy="' + pt.y + '" r="3" fill="var(--accent,#06b6d4)" stroke="var(--card,#111a2e)" stroke-width="1.5" />'
        + '<text x="' + pt.x + '" y="' + (height - 2) + '" font-size="8" fill="var(--text-tertiary,#64748b)" text-anchor="middle" font-family="Inter,sans-serif" font-weight="500">' + pt.label + '</text>';
    }
    svg += '</svg>';
    return svg;
  }

  function _renderElevationSvgBars(monthlyElev) {
    var data = (monthlyElev && monthlyElev.length) ? monthlyElev : [240, 480, 620, 950, 1100, 1260, 500, 760, 900, 640, 420, 540];
    var maxVal = Math.max.apply(null, data) || 1500;
    var width = 340, height = 80, padLeft = 16, padBottom = 16;
    var months = MONTH_NAMES;
    var chartW = width - padLeft - 8, chartH = height - padBottom - 6;
    var barW = Math.max(10, (chartW / data.length) - 5);
    var uid = '_e' + Math.random().toString(36).slice(2, 6);
    var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;height:auto;overflow:visible;">'
      + '<defs><linearGradient id="g' + uid + '" x1="0" y1="0" x2="0" y2="1">'
      +   '<stop offset="0%" stop-color="var(--warning,#f59e0b)" stop-opacity="0.85"/>'
      +   '<stop offset="100%" stop-color="var(--warning,#d97706)" stop-opacity="0.25"/>'
      + '</linearGradient></defs>'
      + '<line x1="' + padLeft + '" y1="' + (height - padBottom) + '" x2="' + width + '" y2="' + (height - padBottom) + '" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>';
    for (var i = 0; i < data.length; i++) {
      var x = padLeft + i * (barW + 5);
      var barH = (data[i] / maxVal) * chartH;
      var y = (height - padBottom) - barH;
      svg += '<rect class="sp-chart-bar pp-pointer" data-month="' + months[i] + '" data-value="' + data[i] + '" x="' + x + '" y="' + y + '" width="' + barW + '" height="' + Math.max(2, barH) + '" rx="3" fill="url(#g' + uid + ')" />'
        + '<text x="' + (x + barW / 2) + '" y="' + (height - 2) + '" font-size="8" fill="var(--text-tertiary,#64748b)" font-weight="500" text-anchor="middle" font-family="Inter,sans-serif">' + months[i] + '</text>';
    }
    svg += '</svg>';
    return svg;
  }

  function _buildHtml(props) {
    var stats = _readStats();
    var level = stats.level || 'Trailblazer';

    // ── Condensed view ──
    var html = '<div class="sheet-condensed stats-container">';

    html += '<div class="stats-condensed-hero">'
      + '<span class="stats-condensed-icon" aria-hidden="true">\u{1F30D}</span>'
      + '<div class="stats-condensed-title">' + _t('panel.stats.title', 'Lifetime Stats') + '</div>'
      + '<div class="stats-condensed-sub">' + _esc(level) + ' ' + _t('panel.stats.level', 'Level') + '</div>'
      + '</div>';

    // Mini metrics (3-across)
    html += '<div class="stats-condensed-metrics">'
      + '<div class="stats-condensed-metric stats-cm-cyan"><div class="stats-cm-val stats-cm-val-cyan">' + stats.tripsCount + '</div><div class="stats-cm-lbl">' + _t('panel.stats.trips', 'Trips') + '</div></div>'
      + '<div class="stats-condensed-metric stats-cm-green"><div class="stats-cm-val stats-cm-val-green">' + stats.totalDistance + '</div><div class="stats-cm-lbl">' + _t('panel.stats.km', 'Km') + '</div></div>'
      + '<div class="stats-condensed-metric stats-cm-amber"><div class="stats-cm-val stats-cm-val-amber">' + stats.avgBaseWeight.toFixed(1) + '</div><div class="stats-cm-lbl">' + _t('panel.stats.baseWt', 'Base kg') + '</div></div>'
      + '</div>';

    // Empty state
    if (!stats.hasData) {
      html += '<div class="stats-empty">'
        + '<div class="stats-empty-icon">\u{1F30D}</div>'
        + '<div class="stats-empty-title">' + _t('panel.stats.noTrips', 'No trips yet') + '</div>'
        + '<div class="stats-empty-desc">' + _t('panel.stats.noTripsDesc', 'Log your first trip to see lifetime stats.') + '</div>'
        + '</div>';
    }

    // CTA — canonical open-full button (shared builder, ⛶ icon)
    html += S.buildOpenFullBtn('stats-panel-open-full', _t('panel.stats.openFull', 'Open Full Stats'))
      + '</div>'; // end condensed

    // ── Full-only view ──
    html += '<div class="sheet-full-only"><div class="stats-manager">';

    // ── MAIN ──
    html += '<div class="stats-main stats-main-content">';

    // Header with title + canon hero banner
    // Uses S.buildHeroBanner() for canon pattern
    var heroHtml = (typeof S.buildHeroBanner === 'function') ? S.buildHeroBanner({
      classPrefix: 'stats',
      icon: '\u{1F30D}',
      title: _esc(level) + ' ' + _t('panel.stats.level', 'Level'),
      stats: [
        { icon: '\u{1F30D}', value: stats.tripsCount, label: _t('panel.stats.trips', 'trips') },
        { icon: '\u{1F4CF}', value: stats.totalDistance, label: 'km', accent: true },
        { icon: '\u26F0', value: (stats.totalElevation > 1000 ? (stats.totalElevation / 1000).toFixed(1) + 'k' : stats.totalElevation), label: 'm', warning: true }
      ]
    }) : '';
    html += '<div class="stats-header">'
      + '<div>'
      +   '<div class="stats-title">' + _t('panel.stats.title', 'Lifetime Stats') + '</div>'
      +   '<div class="stats-sub">' + _esc(level) + ' ' + _t('panel.stats.level', 'Level') + '</div>'
      + '</div>'
      + '<div class="header-aside">'
      +   heroHtml
      + '</div>'
      + '</div>';

    // Toolbar
    html += '<div class="stats-toolbar">'
      + '<button class="stats-btn stats-btn-ghost" id="stats-refresh-btn" type="button" title="' + _t('panel.stats.refresh', 'Refresh stats') + '" aria-label="' + _t('panel.stats.refresh', 'Refresh stats') + '">\u{1F504}</button>'
      + '</div>';

    // Mini tiles (4-across)
    html += '<div class="stats-mini-tiles">'
      + '<div class="stats-mini-tile stats-mt-cyan"><span class="stats-mt-icon">\u{1F30D}</span><div class="stats-mt-value">' + stats.tripsCount + '</div><div class="stats-mt-label">' + _t('panel.stats.totalTrips', 'Total Trips') + '</div></div>'
      + '<div class="stats-mini-tile stats-mt-green"><span class="stats-mt-icon">\u{1F4CF}</span><div class="stats-mt-value">' + stats.totalDistance + '</div><div class="stats-mt-label">' + _t('panel.stats.kilometers', 'Kilometers') + '</div></div>'
      + '<div class="stats-mini-tile stats-mt-amber"><span class="stats-mt-icon">\u26F0</span><div class="stats-mt-value">' + (stats.totalElevation / 1000).toFixed(1) + 'k</div><div class="stats-mt-label">' + _t('panel.stats.elevation', 'Elevation (m)') + '</div></div>'
      + '<div class="stats-mini-tile stats-mt-purple"><span class="stats-mt-icon">\u{1F392}</span><div class="stats-mt-value">' + stats.avgBaseWeight.toFixed(1) + '</div><div class="stats-mt-label">' + _t('panel.stats.avgBase', 'Avg Base (kg)') + '</div></div>'
      + '</div>';

    // ── Highlights strip — useful derived stats (when there is data) ──
    if (stats.hasData && stats.tripsCount > 0) {
      html += '<div class="stats-summary-strip" aria-label="' + _t('panel.stats.highlights', 'Highlights') + '">'
        + '<div class="stats-summary-item stats-ss-cyan"><span class="stats-ss-ico" aria-hidden="true">\u{1F4CF}</span><div class="stats-ss-body"><b>' + stats.avgKmPerTrip + ' km</b><span class="stats-ss-lbl">' + _t('panel.stats.avgPerTrip', 'Avg / trip') + '</span></div></div>'
        + '<div class="stats-summary-item stats-ss-green"><span class="stats-ss-ico" aria-hidden="true">\u26F0</span><div class="stats-ss-body"><b>' + stats.avgElevPerTrip + ' m</b><span class="stats-ss-lbl">' + _t('panel.stats.avgElevPerTrip', 'Avg climb / trip') + '</span></div></div>'
        + '<div class="stats-summary-item stats-ss-amber"><span class="stats-ss-ico" aria-hidden="true">\u{1F3C5}</span><div class="stats-ss-body"><b>' + (stats.bestMonthKm > 0 ? _esc(stats.bestMonth) : '\u2014') + '</b><span class="stats-ss-lbl">' + _t('panel.stats.bestMonth', 'Best month') + (stats.bestMonthKm > 0 ? ' \u00b7 ' + stats.bestMonthKm + ' km' : '') + '</span></div></div>'
        + '<div class="stats-summary-item stats-ss-purple"><span class="stats-ss-ico" aria-hidden="true">\u{1F97E}</span><div class="stats-ss-body"><b>' + (stats.longestTrip ? stats.longestTrip + ' km' : '\u2014') + '</b><span class="stats-ss-lbl">' + _t('panel.stats.longestTrip', 'Longest trip') + '</span></div></div>'
        + '</div>';
    }

    // ── TRIP LOG TABLE VIEW ──
    html += '<div id="stats-trips-view">';
    var trips = stats.trips || [];
    if (trips.length > 0) {
      html += '<table class="stats-table">'
        + '<thead><tr>'
        + '<th class="stats-th-num">#</th>'
        + '<th>' + _t('panel.stats.trip', 'Trip') + '</th>'
        + '<th>' + _t('panel.stats.date', 'Date') + '</th>'
        + '<th>' + _t('panel.stats.distance', 'Distance') + '</th>'
        + '<th>' + _t('panel.stats.elevation', 'Elevation') + '</th>'
        + '<th>' + _t('panel.stats.baseWt', 'Base Wt') + '</th>'
        + '<th class="stats-th-badges">' + _t('panel.stats.badgeCount', 'Badges') + '</th>'
        + '</tr></thead><tbody>';
      for (var tr = 0; tr < trips.length; tr++) {
        var t = trips[tr];
        var tIcon = t.icon || '\u{1F97E}';
        var tName = t.name || t.title || _t('panel.stats.untitled', 'Untitled');
        var tLoc = t.location || t.region || t.area || '';
        var tDate = t.date || t.timestamp || t.startTs || '';
        var tDateShort = tDate ? String(tDate).slice(0, 10) : '';
        var tKm = (typeof t.km === 'number') ? t.km : (typeof t.distanceKm === 'number' ? t.distanceKm : 0);
        var tElev = (typeof t.elevationGain === 'number') ? t.elevationGain : (typeof t.elev === 'number' ? t.elev : (typeof t.elevation === 'number' ? t.elevation : 0));
        var tWt = t.baseWeight || t.baseWt || '';
        html += '<tr>'
          + '<td><div class="stats-row-drag" aria-label="Drag to reorder">\u22EE\u22EE</div></td>'
          + '<td><div class="stats-row-flex"><div class="stats-trip-icon">' + tIcon + '</div><div><div class="stats-trip-name">' + _esc(tName) + '</div>' + (tLoc ? '<div class="stats-trip-date">' + _esc(tLoc) + '</div>' : '') + '</div></div></td>'
          + '<td>' + (tDateShort ? '<div class="stats-trip-stat-label">' + _t('panel.stats.start', 'Start') + '</div><div class="stats-trip-stat-value">' + _esc(tDateShort) + '</div>' : '\u2014') + '</td>'
          + '<td><div class="stats-trip-stat-value">' + (tKm ? tKm + ' km' : '\u2014') + '</div></td>'
          + '<td><div class="stats-trip-stat-value">' + (tElev ? tElev + ' m' : '\u2014') + '</div></td>'
          + '<td><div class="stats-trip-stat-value">' + (tWt ? tWt + ' kg' : '\u2014') + '</div></td>'
          + '<td><div class="stats-badge-cell">' + (t.badgeCount || t.earnedBadges || '\u2014') + '</div></td>'
          + '</tr>';
      }
      html += '</tbody></table>';
    } else {
      html += '<div class="stats-empty">'
        + '<div class="stats-empty-icon">\u{1F30D}</div>'
        + '<div class="stats-empty-title">' + _t('panel.stats.noTrips', 'No trips yet') + '</div>'
        + '<div class="stats-empty-desc">' + _t('panel.stats.noTripsDesc', 'Log your first trip to unlock achievements and see lifetime stats.') + '</div>'
        + '</div>';
    }
    html += '</div>'; // end trips view

    // SVG Charts
    html += '<div class="stats-chart-section">'
      + '<div class="sp-chart-card">'
      +   '<div class="sp-chart-head"><div class="sp-chart-title">' + _t('panel.stats.chartDistance', 'Distance Trend') + '</div><div class="sp-chart-total sp-chart-total-cyan">' + stats.totalDistance + ' km ' + _t('panel.stats.total', 'Total') + '</div></div>'
      +   _renderDistanceSvgChart(stats.monthlyDistance)
      + '</div>'
      + '<div class="sp-chart-card">'
      +   '<div class="sp-chart-head"><div class="sp-chart-title">' + _t('panel.stats.chartElevation', 'Elevation Trend') + '</div><div class="sp-chart-total sp-chart-total-amber">' + stats.totalElevation + ' m ' + _t('panel.stats.climbed', 'Climbed') + '</div></div>'
      +   _renderElevationSvgBars(stats.monthlyElevation)
      + '</div>'
      + '</div>';

    html += '</div>'; // end stats-main

    html += '</div></div>'; // end stats-manager / sheet-full-only
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);

    // Open full btn
    var cta = slotEl.querySelector('#stats-panel-open-full');
    if (cta && typeof S.wireOpenFullBtn === 'function') {
      S.wireOpenFullBtn(slotEl, 'stats-panel-open-full');
    } else if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // Refresh button
    var refreshBtn = slotEl.querySelector('#stats-refresh-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () {
        mount(slotEl, props);
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('\u{1F504} ' + _t('panel.stats.refreshed', 'Stats refreshed'), 'info');
        }
      });
    }

    // Chart tooltip logic
    var tooltip = null;
    function createTooltip() {
      if (tooltip) return;
      tooltip = document.createElement('div');
      tooltip.className = 'sp-chart-tooltip';
      tooltip.setAttribute('role', 'tooltip');
      document.body.appendChild(tooltip);
    }
    function showTooltip(ev, label, value, unit) {
      createTooltip();
      tooltip.innerHTML = '<div class="tt-label">' + label + '</div><div class="tt-value">' + value + (unit ? ' ' + unit : '') + '</div>';
      tooltip.classList.add('visible');
      tooltip.style.left = (ev.clientX + 12) + 'px';
      tooltip.style.top = (ev.clientY - 40) + 'px';
    }
    function hideTooltip() { if (tooltip) tooltip.classList.remove('visible'); }

    slotEl.addEventListener('mouseover', function (ev) {
      var dp = ev.target.closest('.sp-chart-dp');
      if (dp) { showTooltip(ev, dp.getAttribute('data-month'), dp.getAttribute('data-value'), 'km'); return; }
      var bar = ev.target.closest('.sp-chart-bar');
      if (bar) { showTooltip(ev, bar.getAttribute('data-month'), bar.getAttribute('data-value'), 'm'); }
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
  }

  function unmount() {}
  function refresh(slotEl, props) { mount(slotEl, props); }

  var StatsPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.StatsPanel = StatsPanel;
  }
})();
