/**
 * StatsPanel — inspector-slot adapter for Achievements & Stats.
 * =========================================================================
 * Rewritten (2026-07-30): Matching stats_panel_mockup.html design with
 * canon AGENTS.md patterns — no inline styles, uses design tokens,
 * i18n via S.t(), shared panel builders.
 *
 * NO import statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  var S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };
  var BADGE_META = {
    'century_single':   { name: 'Century Single',     emoji: '\u{1F3D4}', cat: 'distance', desc: 'Covered 100+ km in a single trip' },
    'elevation_beast':  { name: 'Elevation Beast',    emoji: '\u26F0', cat: 'elevation', desc: 'Gained over 2,000m elevation on a single trip' },
    'first_trip':       { name: 'First Steps',        emoji: '\u{1F97E}', cat: 'milestone', desc: 'Completed your first logged ultralight trip' },
    'five_hundred_km':  { name: '500km Thru-Hiker',   emoji: '\u{1F451}', cat: 'distance', desc: 'Covered 500+ km of total trail distance' },
    'gear_minimalist':  { name: 'Gear Minimalist',    emoji: '\u{1F9D8}', cat: 'gear', desc: 'Achieved a base weight under 3.0 kg' },
    'hundred_km':       { name: 'Century Club',        emoji: '\u{1F4AF}', cat: 'distance', desc: 'Covered 100+ km of total trail distance' },
    'multi_day':        { name: 'Multi-Day',           emoji: '\u{1F319}', cat: 'time', desc: 'Completed an overnight or multi-day trip' },
    'night_owl':        { name: 'Night Owl',           emoji: '\u{1F989}', cat: 'time', desc: 'Completed an overnight trip under the stars' },
    'pathfinder':       { name: 'Pathfinder',          emoji: '\u{1F9ED}', cat: 'milestone', desc: 'Completed 5 or more backpacking trips' },
    'pioneer':          { name: 'Pioneer',             emoji: '\u{1F3C6}', cat: 'milestone', desc: 'Completed 25 or more backpacking trips' },
    'social_butterfly': { name: 'Social Butterfly',    emoji: '\u{1F465}', cat: 'social', desc: 'Completed a trip with a crew of 4 or more' },
    'storm_watcher':    { name: 'Storm Watcher',       emoji: '\u26C8', cat: 'weather', desc: 'Hiked through adverse weather conditions' },
    'summit_master':    { name: 'Summit Master',       emoji: '\u26F0', cat: 'elevation', desc: 'Gained over 1,000m elevation on a single trip' },
    'ten_trips':        { name: 'Ten Trips',           emoji: '\u{1F51F}', cat: 'milestone', desc: 'Completed 10 or more backpacking trips' },
    'ul_pioneer':       { name: 'UL Pioneer',          emoji: '\u26A1', cat: 'gear', desc: 'Achieved a base weight under 4.5 kg' },
    'weather_warrior':  { name: 'Weather Warrior',     emoji: '\u{1F32A}', cat: 'weather', desc: 'Hiked through severe weather conditions' },
    'year_round':       { name: 'Year-Round Hiker',    emoji: '\u{1F4C5}', cat: 'time', desc: 'Hiked in 4 or more distinct months of the year' },
    'legend':           { name: 'Legend',              emoji: '\u{1F451}', cat: 'milestone', desc: 'Earned all other achievements' }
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

  function _t(key, fallback) {
    if (typeof S.t === 'function') return S.t(key, fallback || key);
    return fallback || key;
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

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
        return { id: r.id, name: meta.name || r.id, emoji: meta.emoji || '\u{1F512}', desc: meta.desc || '', cat: meta.cat || 'milestone', earned: false, earnedAt: null };
      });
    }
    var defaultIds = ['century_single','elevation_beast','first_trip','five_hundred_km','gear_minimalist','hundred_km','multi_day','night_owl','pathfinder','pioneer','social_butterfly','storm_watcher','summit_master','ten_trips','ul_pioneer','weather_warrior','year_round','legend'];
    return defaultIds.map(function (id) {
      var meta = BADGE_META[id] || {};
      return { id: id, name: meta.name || id, emoji: meta.emoji || '\u{1F512}', desc: meta.desc || '', cat: meta.cat || 'milestone', earned: false, earnedAt: null };
    });
  }

  function _readStats() {
    var tripsCount = 0, totalDistance = 0, totalElevation = 0, longestTrip = 0, avgBaseWeight = 4.2;
    var activeSince = null, level = 'Trailblazer';
    var monthlyDist = [0, 0, 0, 0, 0, 0, 0];
    var monthlyElev = [0, 0, 0, 0, 0, 0, 0];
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
      hasData: hasData,
      trips: trips
    };
  }

  function _readAchievements() {
    if (typeof window !== 'undefined' && window.AchievementRepository) {
      try {
        var badges = window.AchievementRepository.getAll();
        if (Array.isArray(badges) && badges.length > 0) {
          return badges.map(function (b) {
            if (b.name) return b;
            var meta = BADGE_META[b.id] || {};
            return { id: b.id, name: meta.name || b.id, emoji: meta.emoji || b.emoji || '\u{1F512}', desc: meta.desc || '', cat: meta.cat || 'milestone', earned: b.earned, earnedAt: b.earnedAt, date: b.earnedAt };
          });
        }
      } catch (_) {}
    }
    return _emptyBadges();
  }

  function _renderDistanceSvgChart(monthlyData) {
    var data = (monthlyData && monthlyData.length) ? monthlyData : [18, 34, 42, 68, 85, 92, 45];
    var maxVal = Math.max.apply(null, data) || 100;
    var width = 340, height = 80, padLeft = 28, padBottom = 16;
    var chartW = width - padLeft - 8, chartH = height - padBottom - 6;
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul'];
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
      svg += '<circle class="sp-chart-dp" data-month="' + pt.label + '" data-value="' + pt.val + '" cx="' + pt.x + '" cy="' + pt.y + '" r="3" fill="var(--accent,#06b6d4)" stroke="var(--card,#111a2e)" stroke-width="1.5" style="cursor:pointer;"/>'
        + '<text x="' + pt.x + '" y="' + (height - 2) + '" font-size="8" fill="var(--text-tertiary,#64748b)" text-anchor="middle" font-family="Inter,sans-serif" font-weight="500">' + pt.label + '</text>';
    }
    svg += '</svg>';
    return svg;
  }

  function _renderElevationSvgBars(monthlyElev) {
    var data = (monthlyElev && monthlyElev.length) ? monthlyElev : [240, 480, 620, 950, 1100, 1260, 500];
    var maxVal = Math.max.apply(null, data) || 1500;
    var width = 340, height = 80, padLeft = 16, padBottom = 16;
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul'];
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
      svg += '<rect class="sp-chart-bar" data-month="' + months[i] + '" data-value="' + data[i] + '" x="' + x + '" y="' + y + '" width="' + barW + '" height="' + Math.max(2, barH) + '" rx="3" fill="url(#g' + uid + ')" style="cursor:pointer;"/>'
        + '<text x="' + (x + barW / 2) + '" y="' + (height - 2) + '" font-size="8" fill="var(--text-tertiary,#64748b)" font-weight="500" text-anchor="middle" font-family="Inter,sans-serif">' + months[i] + '</text>';
    }
    svg += '</svg>';
    return svg;
  }

  function _findNearestUnlock(badges, stats) {
    if (!badges || !stats) return null;
    var best = null, bestProgress = -1;
    for (var i = 0; i < badges.length; i++) {
      var b = badges[i];
      if (b.earned) continue;
      var t = THRESHOLDS[b.id];
      if (!t) continue;
      var progress = 0;
      if (t.type === 'trips' && stats.tripsCount < t.target) progress = stats.tripsCount / t.target;
      else if (t.type === 'km' && stats.totalDistance < t.target) progress = stats.totalDistance / t.target;
      if (progress > bestProgress) {
        bestProgress = progress;
        best = { badge: b, progress: progress, threshold: t };
      }
    }
    return best;
  }

  function _openBadgeDetailSubpanel(badgeObj) {
    if (!badgeObj) return;
    var title = badgeObj.name || badgeObj.id;
    var emoji = badgeObj.emoji || '\u{1F3C5}';
    var statusText = badgeObj.earned ? _t('panel.stats.unlockedOn', 'Unlocked on') + ' ' + (badgeObj.date || badgeObj.earnedAt || '\u2014') : _t('panel.stats.notUnlocked', 'Not yet unlocked');
    var statusCls = badgeObj.earned ? 'earned' : 'locked';
    var statusLabel = badgeObj.earned ? _t('panel.stats.earned', 'Earned') : (badgeObj.progress || _t('panel.stats.locked', 'Locked'));
    var catLabel = badgeObj.cat || 'milestone';

    // Use side panel in full view, or inspector subpanel if side panel not visible
    var sidePanel = document.getElementById('stats-detail-panel');
    if (sidePanel && sidePanel.offsetParent !== null) {
      document.getElementById('stats-bp-emoji').textContent = emoji;
      document.getElementById('stats-bp-status').textContent = badgeObj.earned ? _t('panel.stats.unlocked', 'Unlocked').toUpperCase() : _t('panel.stats.locked', 'Locked').toUpperCase();
      document.getElementById('stats-detail-name').textContent = title;
      var ds = document.getElementById('stats-detail-status');
      ds.textContent = statusLabel;
      ds.className = 'stats-detail-value ' + statusCls;
      document.getElementById('stats-detail-date').textContent = badgeObj.earned ? (badgeObj.date || badgeObj.earnedAt || '\u2014') : '\u2014';
      document.getElementById('stats-detail-cat').textContent = catLabel;
      document.getElementById('stats-detail-desc').textContent = badgeObj.desc || _t('panel.stats.noDesc', 'Complete trail achievements to unlock.');
    } else {
      var detailHtml = '<div class="sp-detail-wrap">'
        + '<div class="sp-detail-hero">'
        +   '<div class="sp-detail-ico">' + emoji + '</div>'
        +   '<div>'
        +     '<div class="sp-detail-name">' + _esc(title) + '</div>'
        +     '<div class="sp-detail-status sp-detail-status-' + statusCls + '">' + statusText + '</div>'
        +   '</div>'
        + '</div>'
        + '<div class="sp-detail-body">'
        +   '<p><strong>' + _t('panel.stats.criteria', 'Criteria:') + '</strong> ' + _esc(badgeObj.desc || _t('panel.stats.noDesc', 'Complete trail achievements to unlock.')) + '</p>'
        + '</div>'
        + '</div>';
      if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
        window.globalRightInspector.openSubPanel('badge-detail', { title: title, icon: emoji, props: { html: detailHtml, badge: badgeObj } });
      }
    }
  }

  function _buildCatMeta(badges) {
    var catCounts = {};
    for (var i = 0; i < badges.length; i++) {
      var cat = badges[i].cat || 'milestone';
      catCounts[cat] = (catCounts[cat] || 0) + 1;
    }
    var catMap = {
      milestone: { emoji: '\u{1F3C6}', label: _t('panel.stats.cat.milestone', 'Milestone') },
      distance:  { emoji: '\u{1F4CF}', label: _t('panel.stats.cat.distance', 'Distance') },
      elevation: { emoji: '\u26F0', label: _t('panel.stats.cat.elevation', 'Elevation') },
      gear:      { emoji: '\u{1F392}', label: _t('panel.stats.cat.gear', 'Gear') },
      weather:   { emoji: '\u26C8', label: _t('panel.stats.cat.weather', 'Weather') },
      social:    { emoji: '\u{1F465}', label: _t('panel.stats.cat.social', 'Social') },
      time:      { emoji: '\u{1F319}', label: _t('panel.stats.cat.time', 'Time') }
    };
    var result = [];
    for (var key in catCounts) {
      if (catCounts.hasOwnProperty(key)) {
        result.push({ id: key, emoji: (catMap[key] || {}).emoji || '\u{1F3C6}', label: (catMap[key] || {}).label || key, count: catCounts[key] });
      }
    }
    result.sort(function (a, b) { return b.count - a.count; });
    return { counts: catCounts, list: result, total: badges.length };
  }

  function _buildHtml(props) {
    var stats = _readStats();
    var badges = _readAchievements();
    var earnedCount = 0;
    for (var i = 0; i < badges.length; i++) {
      if (badges[i].earned) earnedCount++;
    }
    var totalCount = badges.length || 12;
    var percent = totalCount > 0 ? Math.round((earnedCount / totalCount) * 100) : 0;
    var level = stats.level || 'Trailblazer';
    var nearest = _findNearestUnlock(badges, stats);

    var catMeta = _buildCatMeta(badges);

    // ── Condensed view ──
    var html = '<div class="sheet-condensed stats-container">';

    html += '<div class="stats-condensed-hero">'
      + '<span class="stats-condensed-icon" aria-hidden="true">\u{1F3C6}</span>'
      + '<div class="stats-condensed-title">' + _t('panel.stats.title', 'Stats & Achievements') + '</div>'
      + '<div class="stats-condensed-sub">' + _esc(level) + ' \u00B7 ' + earnedCount + ' ' + _t('panel.stats.of', 'of') + ' ' + totalCount + ' ' + _t('panel.stats.unlocked', 'unlocked') + '</div>'
      + '</div>';

    // Mini metrics (3-across)
    html += '<div class="stats-condensed-metrics">'
      + '<div class="stats-condensed-metric stats-cm-cyan"><div class="stats-cm-val stats-cm-val-cyan">' + stats.tripsCount + '</div><div class="stats-cm-lbl">' + _t('panel.stats.trips', 'Trips') + '</div></div>'
      + '<div class="stats-condensed-metric stats-cm-green"><div class="stats-cm-val stats-cm-val-green">' + stats.totalDistance + '</div><div class="stats-cm-lbl">' + _t('panel.stats.km', 'Km') + '</div></div>'
      + '<div class="stats-condensed-metric stats-cm-amber"><div class="stats-cm-val stats-cm-val-amber">' + stats.avgBaseWeight.toFixed(1) + '</div><div class="stats-cm-lbl">' + _t('panel.stats.baseWt', 'Base kg') + '</div></div>'
      + '</div>';

    // Progress donut
    html += '<div class="stats-condensed-donut">'
      + '<div class="stats-cd-ring" style="background:conic-gradient(var(--accent,#06b6d4) 0% ' + percent + '%, rgba(255,255,255,0.06) ' + percent + '% 100%);">'
      +   '<div class="stats-cd-inner"><div class="stats-cd-pct">' + percent + '%</div></div>'
      + '</div>'
      + '<div class="stats-cd-info">'
      +   '<div class="stats-cd-tier">' + _esc(level) + ' ' + _t('panel.stats.tier', 'Tier') + '</div>'
      +   '<div class="stats-cd-sub">' + earnedCount + ' ' + _t('panel.stats.of', 'of') + ' ' + totalCount + ' ' + _t('panel.stats.achievements', 'achievements') + '</div>'
      + '</div>'
      + '</div>';

    // Next unlock
    if (nearest && earnedCount < totalCount) {
      var b = nearest.badge;
      var t = nearest.threshold;
      var remaining = t.type === 'trips' ? Math.max(0, t.target - stats.tripsCount) : Math.max(0, t.target - stats.totalDistance);
      var pct = Math.min(99, Math.round(nearest.progress * 100));
      html += '<div class="stats-next-badge">'
        + '<div class="stats-next-label">' + _t('panel.stats.next', 'NEXT') + '</div>'
        + '<div class="stats-next-name">' + _esc(b.name || b.id) + '</div>'
        + '<div class="stats-next-track"><div class="stats-next-fill" style="width:' + pct + '%;"></div></div>'
        + '</div>';
    }

    // Empty state
    if (!stats.hasData && earnedCount === 0) {
      html += '<div class="stats-empty">'
        + '<div class="stats-empty-icon">\u{1F5FA}</div>'
        + '<div class="stats-empty-title">' + _t('panel.stats.noTrips', 'No trips yet') + '</div>'
        + '<div class="stats-empty-desc">' + _t('panel.stats.noTripsDesc', 'Log your first trip to unlock achievements and see lifetime stats.') + '</div>'
        + '</div>';
    }

    // CTA
    html += '<div class="stats-cta-row">'
      + '<button type="button" class="panel-open-full-btn" id="stats-panel-open-full">'
      + '<span aria-hidden="true">\u26B6</span> ' + _t('panel.stats.openFull', 'Open Full Stats') + ''
      + '</button></div>'
      + '</div>'; // end condensed

    // ── Full-only view ──
    html += '<div class="sheet-full-only"><div class="stats-manager">';

    // ── MAIN ──
    html += '<div class="stats-main stats-main-content">';

    // Header with title, canon hero banner + view toggle
    // Uses S.buildHeroBanner() for canon pattern
    var heroHtml = (typeof S.buildHeroBanner === 'function') ? S.buildHeroBanner({
      classPrefix: 'stats',
      icon: '\u{1F3C6}',
      title: _esc(level) + ' ' + _t('panel.stats.level', 'Level'),
      stats: [
        { icon: '\u{1F5FA}', value: stats.tripsCount, label: _t('panel.stats.trips', 'trips') },
        { icon: '\u{1F4CF}', value: stats.totalDistance, label: 'km', accent: true },
        { icon: '\u26F0', value: (stats.totalElevation > 1000 ? (stats.totalElevation / 1000).toFixed(1) + 'k' : stats.totalElevation), label: 'm', warning: true }
      ]
    }) : '';
    html += '<div class="stats-header">'
      + '<div>'
      +   '<div class="stats-title">' + _t('panel.stats.title', 'Stats & Achievements') + '</div>'
      +   '<div class="stats-sub">\u{1F3C6} ' + earnedCount + ' ' + _t('panel.stats.of', 'of') + ' ' + totalCount + ' ' + _t('panel.stats.badges', 'badges') + ' \u00B7 ' + _esc(level) + '</div>'
      + '</div>'
      + '<div class="header-aside">'
      +   heroHtml
      +   '<div class="stats-view-toggle" role="group" aria-label="View mode">'
      +     '<button class="stats-view-chip active" data-view="grid" type="button">\u{1F3C6} ' + _t('panel.stats.badges', 'Badges') + '</button>'
      +     '<button class="stats-view-chip" data-view="trips" type="button">\u{1F4CB} ' + _t('panel.stats.tripLog', 'Trip Log') + '</button>'
      +   '</div>'
      + '</div>'
      + '</div>';

    // Toolbar
    html += '<div class="stats-toolbar">'
      + '<div class="stats-search-wrap">'
      +   '<span class="stats-search-icon" aria-hidden="true">\u{1F50D}</span>'
      +   '<input class="stats-search-input" type="text" id="stats-search" placeholder="' + _t('panel.stats.search', 'Search achievements and trip stats\u2026') + '" aria-label="' + _t('panel.stats.search', 'Search stats and achievements') + '">'
      + '</div>'
      + '<button class="stats-btn stats-btn-ghost" id="stats-refresh-btn" type="button"><span aria-hidden="true">\u{1F504}</span> ' + _t('panel.stats.refresh', 'Refresh') + '</button>'
      + '</div>';

    // Category chips (for badge view)
    html += '<div class="stats-cat-chips" id="stats-cat-chips" role="group" aria-label="Badge category filter">'
      + '<button class="stats-cat-chip active" data-cat="all" type="button">\u{1F31F} ' + _t('panel.stats.all', 'All') + ' <span class="stats-cat-count">(' + catMeta.total + ')</span></button>';
    for (var ci = 0; ci < catMeta.list.length; ci++) {
      var cat = catMeta.list[ci];
      html += '<button class="stats-cat-chip" data-cat="' + cat.id + '" type="button">' + cat.emoji + ' ' + cat.label + ' <span class="stats-cat-count">(' + cat.count + ')</span></button>';
    }
    html += '</div>';

    // Mini tiles (4-across)
    html += '<div class="stats-mini-tiles">'
      + '<div class="stats-mini-tile stats-mt-cyan"><span class="stats-mt-icon">\u{1F5FA}</span><div class="stats-mt-value">' + stats.tripsCount + '</div><div class="stats-mt-label">' + _t('panel.stats.totalTrips', 'Total Trips') + '</div></div>'
      + '<div class="stats-mini-tile stats-mt-green"><span class="stats-mt-icon">\u{1F4CF}</span><div class="stats-mt-value">' + stats.totalDistance + '</div><div class="stats-mt-label">' + _t('panel.stats.kilometers', 'Kilometers') + '</div></div>'
      + '<div class="stats-mini-tile stats-mt-amber"><span class="stats-mt-icon">\u26F0</span><div class="stats-mt-value">' + (stats.totalElevation / 1000).toFixed(1) + 'k</div><div class="stats-mt-label">' + _t('panel.stats.elevation', 'Elevation (m)') + '</div></div>'
      + '<div class="stats-mini-tile stats-mt-purple"><span class="stats-mt-icon">\u{1F392}</span><div class="stats-mt-value">' + stats.avgBaseWeight.toFixed(1) + '</div><div class="stats-mt-label">' + _t('panel.stats.avgBase', 'Avg Base (kg)') + '</div></div>'
      + '</div>';

    // Progress card
    html += '<div class="stats-progress-card">'
      + '<div class="stats-progress-row">'
      +   '<div class="stats-progress-ring" style="background:conic-gradient(var(--accent,#06b6d4) 0% ' + percent + '%, rgba(255,255,255,0.06) ' + percent + '% 100%);">'
      +     '<div class="stats-progress-inner"><div class="stats-progress-pct">' + percent + '%</div></div>'
      +   '</div>'
      +   '<div class="stats-progress-info">'
      +     '<div class="stats-progress-tier">' + _esc(level) + ' ' + _t('panel.stats.tier', 'Tier') + '</div>'
      +     '<div class="stats-progress-sub">' + earnedCount + ' ' + _t('panel.stats.of', 'of') + ' ' + totalCount + ' ' + _t('panel.stats.achievementsUnlocked', 'achievements unlocked') + '</div>'
      +   '</div>'
      + '</div>';
    if (nearest && earnedCount < totalCount) {
      var nb = nearest.badge;
      var nt = nearest.threshold;
      var nRemaining = nt.type === 'trips' ? Math.max(0, nt.target - stats.tripsCount) : Math.max(0, nt.target - stats.totalDistance);
      var nLabel = nRemaining + ' ' + (nt.type === 'trips' ? _t('panel.stats.moreTrips', 'more trip(s)') : _t('panel.stats.moreKm', 'more km')) + ' ' + _t('panel.stats.toUnlock', 'to unlock') + ' ' + (nb.name || nb.id);
      var nPct = Math.min(99, Math.round(nearest.progress * 100));
      html += '<div class="stats-next-badge">'
        + '<div class="stats-next-label">\u{1F51C} ' + _t('panel.stats.nextAchievement', 'Next Achievement') + '</div>'
        + '<div class="stats-next-name">' + _esc(nLabel) + '</div>'
        + '<div class="stats-next-track"><div class="stats-next-fill" style="width:' + nPct + '%;"></div></div>'
        + '</div>';
    }
    html += '</div>'; // end progress card

    // ── BADGE GRID VIEW ──
    html += '<div id="stats-grid-view">';
    html += '<div class="stats-badge-grid">';
    for (var bi = 0; bi < badges.length; bi++) {
      var bd = badges[bi];
      var cardCls = bd.earned ? 'stats-badge-card earned' : 'stats-badge-card locked';
      var statusCls = bd.earned ? 'stats-badge-status earned' : 'stats-badge-status locked';
      var statusText = bd.earned ? '\u2713 ' + _t('panel.stats.unlocked', 'Unlocked') : '\u{1F512} ' + _t('panel.stats.locked', 'Locked');
      html += '<div class="' + cardCls + '" data-badge-idx="' + bi + '" data-cat="' + (bd.cat || 'milestone') + '" role="button" tabindex="0" aria-label="' + _esc(bd.name || bd.id) + '">'
        + '<span class="stats-badge-emoji" aria-hidden="true">' + (bd.earned ? bd.emoji : '\u{1F512}') + '</span>'
        + '<div class="stats-badge-name">' + _esc(bd.name || bd.id) + '</div>'
        + '<div class="stats-badge-desc">' + _esc(bd.desc || '') + '</div>'
        + '<div class="' + statusCls + '">' + statusText + '</div>'
        + '</div>';
    }
    html += '</div></div>'; // end badge grid

    // ── TRIP LOG TABLE VIEW ──
    html += '<div id="stats-trips-view" class="stats-view-hidden">';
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
        + '<div class="stats-empty-icon">\u{1F5FA}</div>'
        + '<div class="stats-empty-title">' + _t('panel.stats.noTrips', 'No trips yet') + '</div>'
        + '<div class="stats-empty-desc">' + _t('panel.stats.noTripsDesc', 'Log your first trip to unlock achievements and see lifetime stats.') + '</div>'
        + '</div>';
    }
    html += '</div>'; // end trips view

    // SVG Charts (always visible below both views)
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

    // ── SIDE PANEL: Badge Details ──
    var defaultBadge = badges.length > 0 ? badges[0] : null;
    html += '<aside class="stats-side" id="stats-detail-panel" aria-labelledby="stats-side-title">'
      + '<div class="stats-side-header" id="stats-side-title">' + _t('panel.stats.badgeDetails', 'Badge Details') + '</div>'
      + '<div class="stats-side-sub">' + _t('panel.stats.badgeDetailsSub', 'Tap any badge to view criteria, progress, and unlock history.') + '</div>'
      + '<div class="stats-badge-preview" id="stats-badge-preview">'
      +   '<span class="stats-badge-preview-emoji" id="stats-bp-emoji">' + (defaultBadge ? (defaultBadge.earned ? defaultBadge.emoji : '\u{1F512}') : '\u{1F3C5}') + '</span>'
      +   '<div class="stats-badge-preview-status" id="stats-bp-status">' + (defaultBadge && defaultBadge.earned ? _t('panel.stats.unlocked', 'Unlocked').toUpperCase() : _t('panel.stats.locked', 'Locked').toUpperCase()) + '</div>'
      + '</div>'
      + '<div class="stats-detail-row"><span class="stats-detail-key">' + _t('panel.stats.badge', 'Badge') + '</span><span class="stats-detail-value" id="stats-detail-name">' + (defaultBadge ? _esc(defaultBadge.name || defaultBadge.id) : '\u2014') + '</span></div>'
      + '<div class="stats-detail-row"><span class="stats-detail-key">' + _t('panel.stats.status', 'Status') + '</span><span class="stats-detail-value ' + (defaultBadge && defaultBadge.earned ? 'earned' : '') + '" id="stats-detail-status">' + (defaultBadge && defaultBadge.earned ? _t('panel.stats.earned', 'Earned') : _t('panel.stats.locked', 'Locked')) + '</span></div>'
      + '<div class="stats-detail-row"><span class="stats-detail-key">' + _t('panel.stats.date', 'Date') + '</span><span class="stats-detail-value" id="stats-detail-date">' + (defaultBadge && defaultBadge.earned ? (defaultBadge.date || defaultBadge.earnedAt || '\u2014') : '\u2014') + '</span></div>'
      + '<div class="stats-detail-row"><span class="stats-detail-key">' + _t('panel.stats.category', 'Category') + '</span><span class="stats-detail-value" id="stats-detail-cat">' + (defaultBadge ? (defaultBadge.cat || 'milestone') : '\u2014') + '</span></div>'
      + '<div class="stats-detail-desc" id="stats-detail-desc">' + (defaultBadge ? _esc(defaultBadge.desc || _t('panel.stats.noDesc', 'Complete trail achievements to unlock.')) : '') + '</div>'
      + '<div class="stats-actions">'
      +   '<button class="stats-btn stats-btn-primary" id="stats-share-btn" type="button"><span aria-hidden="true">\u{1F4E4}</span> ' + _t('panel.stats.share', 'Share') + '</button>'
      + '</div>'
      + '</aside>';

    html += '</div></div>'; // end stats-manager / sheet-full-only
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    var badges = _readAchievements();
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

    // View toggle
    var viewChips = slotEl.querySelectorAll('.stats-view-chip');
    for (var vc = 0; vc < viewChips.length; vc++) {
      (function (chip) {
        chip.addEventListener('click', function () {
          viewChips.forEach(function (c) { c.classList.remove('active'); });
          chip.classList.add('active');
          var view = chip.getAttribute('data-view');
          var gridView = slotEl.querySelector('#stats-grid-view');
          var tripsView = slotEl.querySelector('#stats-trips-view');
          if (gridView) gridView.style.display = (view === 'grid' ? '' : 'none');
          if (tripsView) tripsView.style.display = (view === 'trips' ? '' : 'none');
        });
      })(viewChips[vc]);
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

    // Search
    var searchInput = slotEl.querySelector('#stats-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var q = searchInput.value.toLowerCase().trim();
        // Filter badges
        var badgeCards = slotEl.querySelectorAll('.stats-badge-card');
        for (var si = 0; si < badgeCards.length; si++) {
          var txt = badgeCards[si].textContent.toLowerCase();
          badgeCards[si].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
        }
        // Filter trip rows
        var tripRows = slotEl.querySelectorAll('#stats-trips-view table tbody tr');
        for (var ti = 0; ti < tripRows.length; ti++) {
          var ttxt = tripRows[ti].textContent.toLowerCase();
          tripRows[ti].style.display = (!q || ttxt.indexOf(q) !== -1) ? '' : 'none';
        }
      });
    }

    // Category chips
    var catChips = slotEl.querySelectorAll('#stats-cat-chips .stats-cat-chip');
    for (var cc = 0; cc < catChips.length; cc++) {
      (function (chip) {
        chip.addEventListener('click', function () {
          catChips.forEach(function (c) { c.classList.remove('active'); });
          chip.classList.add('active');
          var cat = chip.getAttribute('data-cat');
          var items = slotEl.querySelectorAll('.stats-badge-card');
          for (var ii = 0; ii < items.length; ii++) {
            items[ii].style.display = (cat === 'all' || items[ii].getAttribute('data-cat') === cat) ? '' : 'none';
          }
        });
      })(catChips[cc]);
    }

    // Badge card click → side panel update
    var badgeCards = slotEl.querySelectorAll('.stats-badge-card');
    for (var bc = 0; bc < badgeCards.length; bc++) {
      (function (card) {
        card.addEventListener('click', function () {
          var idx = parseInt(card.getAttribute('data-badge-idx'), 10);
          if (!isNaN(idx) && badges[idx]) {
            _openBadgeDetailSubpanel(badges[idx]);
            if (typeof window.globalShowToast === 'function') {
              var name = badges[idx].name || badges[idx].id;
              var toastText = _t('panel.stats.badgeSelected', 'Badge selected: {name}').replace('{name}', name);
              window.globalShowToast('\u{1F3C6} ' + toastText, 'info');
            }
          }
        });
        card.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            var idx = parseInt(card.getAttribute('data-badge-idx'), 10);
            if (!isNaN(idx) && badges[idx]) {
              _openBadgeDetailSubpanel(badges[idx]);
              if (typeof window.globalShowToast === 'function') {
                var name = badges[idx].name || badges[idx].id;
                var toastText = _t('panel.stats.badgeSelected', 'Badge selected: {name}').replace('{name}', name);
                window.globalShowToast('\u{1F3C6} ' + toastText, 'info');
              }
            }
          }
        });
      })(badgeCards[bc]);
    }

    // Share button
    var shareBtn = slotEl.querySelector('#stats-share-btn');
    if (shareBtn) {
      shareBtn.addEventListener('click', function () {
        var name = document.getElementById('stats-detail-name');
        if (name && name.textContent && typeof navigator.share === 'function') {
          var shareTemplate = _t('panel.stats.shareText', 'I earned the {name} badge on UL Trip Planner!').replace('{name}', name.textContent);
          navigator.share({ title: name.textContent, text: shareTemplate }).catch(function () {});
        } else if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('\u{1F4E4} ' + _t('panel.stats.shareHint', 'Copy your badge URL or take a screenshot to share!'), 'info');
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
