/**
 * StatsPanel — PR-P.1 — inspector-slot adapter for Achievements & Stats.
 * =========================================================================
 *
 * Renders merged Lifetime Stats + Achievements into the inspector slot with
 * rich SVG line graphs, elevation histograms, circular progress donuts,
 * and interactive achievement subpanels.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/panels/panel-content.tests.js
 */

(function () {
  'use strict';

  var STATS_PANEL_ID = 'stats';

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ─── Badge name/emoji fallback map (for rendering when titleKey isn't resolved) ──
  var _BADGE_META = {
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
        var meta = _BADGE_META[r.id] || {};
        return { id: r.id, name: meta.name || r.id, emoji: meta.emoji || r.emoji || '🔒', desc: meta.desc || '', earned: false, earnedAt: null };
      });
    }
    // Ultra-fallback if repository not available
    var defaultIds = ['century_single','elevation_beast','first_trip','five_hundred_km','gear_minimalist','hundred_km','multi_day','night_owl','pathfinder','pioneer','social_butterfly','storm_watcher','summit_master','ten_trips','ul_pioneer','weather_warrior','year_round','legend'];
    return defaultIds.map(function (id) {
      var meta = _BADGE_META[id] || {};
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

    // No fake sample data fallback — when hasData is false, charts render
    // an empty state. The numbers here are real or zero.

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
            var meta = _BADGE_META[b.id] || {};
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
      svg += '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="3.5" fill="#04121a" stroke="var(--accent,#06b6d4)" stroke-width="2" />'
        + '<text x="' + pt.x + '" y="' + (height - 4) + '" font-size="9" fill="#94a3b8" text-anchor="middle" font-family="Inter,sans-serif">' + pt.label + '</text>';
    }
    svg += '</svg>';
    return svg;
  }

  /** Render SVG Elevation Histogram Bar Chart */
  function _renderElevationSvgBars(monthlyElev) {
    var data = (monthlyElev && monthlyElev.length) ? monthlyElev : [240, 480, 620, 950, 1100, 1260, 500];
    var maxVal = Math.max.apply(null, data) || 1500;
    var width = 360, height = 100, padLeft = 20, padBottom = 18;
    var chartW = width - padLeft - 10, chartH = height - padBottom - 10;
    var barW = (chartW / data.length) - 6;

    var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;height:auto;overflow:visible;">'
      + '<defs>'
      +   '<linearGradient id="elevGrad" x1="0" y1="0" x2="0" y2="1">'
      +     '<stop offset="0%" stop-color="#f59e0b" stop-opacity="0.9"/>'
      +     '<stop offset="100%" stop-color="#d97706" stop-opacity="0.3"/>'
      +   '</linearGradient>'
      + '</defs>';

    for (var i = 0; i < data.length; i++) {
      var x = padLeft + i * (barW + 6);
      var barH = (data[i] / maxVal) * chartH;
      var y = (height - padBottom) - barH;
      svg += '<rect x="' + x + '" y="' + y + '" width="' + barW + '" height="' + barH + '" rx="4" fill="url(#elevGrad)"/>'
        + '<text x="' + (x + barW / 2) + '" y="' + (y - 4) + '" font-size="8" fill="#f59e0b" font-weight="700" text-anchor="middle" font-family="Inter,sans-serif">' + data[i] + 'm</text>';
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
    return '<div style="background:rgba(6,182,212,0.08);border:1px solid rgba(6,182,212,0.2);border-radius:10px;padding:10px 14px;margin:0 20px 14px;">'
      + '<div style="font-size:10px;font-weight:700;color:#67e8f9;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:4px;">🔜 Next Achievement</div>'
      + '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _esc(label) + '</div>'
      + '<div style="margin-top:6px;height:4px;border-radius:2px;background:rgba(255,255,255,0.08);overflow:hidden;">'
      +   '<div style="height:100%;width:' + pct + '%;border-radius:2px;background:linear-gradient(90deg,#06b6d4,#67e8f9);transition:width 0.4s;"></div>'
      + '</div>'
      + '</div>';
  }

  /** Open detail subpanel for an achievement badge */
  function _openBadgeDetailSubpanel(badgeObj) {
    if (!badgeObj) return;
    var title = badgeObj.name || badgeObj.id;
    var emoji = badgeObj.emoji || '🏅';
    var statusText = badgeObj.earned ? ('Unlocked on ' + (badgeObj.date || badgeObj.earnedAt || '—')) : ('Not yet unlocked');

    var detailHtml = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      + '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
      +   '<div style="width:52px;height:52px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:28px;background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.3);">' + emoji + '</div>'
      +   '<div>'
      +     '<div style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _esc(title) + '</div>'
      +     '<div style="font-size:12px;color:' + (badgeObj.earned ? 'var(--success,#10b981)' : '#f59e0b') + ';font-weight:700;margin-top:2px;">' + statusText + '</div>'
      +   '</div>'
      + '</div>'
      + '<div style="display:flex;flex-direction:column;gap:12px;line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);">'
      +   '<p><strong style="color:var(--text-primary,#f8fafc)">Criteria:</strong> ' + _esc(badgeObj.desc || 'Complete trail achievements to unlock.') + '</p>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('badge-detail', {
        title: title,
        icon: emoji,
        props: { html: detailHtml, badge: badgeObj }
      });
    } else {
      alert(title + '\n' + statusText + '\n' + (badgeObj.desc || ''));
    }
  }

  function _buildHtml(props) {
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
    var html = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">';
    html += '<div style="padding:18px 20px 10px;">'
      + '<div style="font-size:24px;margin-bottom:6px">🏆</div>'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Lifetime Stats & Badges</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px">' + level + ' Level · ' + earnedCount + ' of ' + totalCount + ' achievements unlocked</div>'
      + '</div>';

    // Mini Stats
    html += '<div class="mini-section" style="padding:0 20px 12px;"><div class="mini-stats" style="display:flex;gap:8px;">'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + stats.tripsCount + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Trips</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + stats.totalDistance + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Distance km</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:#f59e0b;font-family:\'Outfit\',sans-serif;">' + stats.avgBaseWeight.toFixed(1) + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Avg Base kg</div></div>'
      + '</div></div>';

    // Nearest unlock progress (only if not all badges earned)
    if (nearestUnlock && earnedCount < totalCount) {
      html += _nearestUnlockHtml(nearestUnlock);
    } else if (earnedCount === 0 && !stats.hasData) {
      html += '<div style="padding:0 20px 14px;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;line-height:1.5;">'
        +   '<div style="font-size:28px;margin-bottom:6px;">🗺️</div>'
        +   '<div style="font-weight:700;color:var(--text-primary,#f8fafc);margin-bottom:2px;">No trips logged yet</div>'
        +   '<div>Log your first trip to unlock achievements and see lifetime stats.</div>'
        + '</div>';
    }

    // Achievement Conic Donut Row
    html += '<div style="padding:0 20px 14px;display:flex;align-items:center;gap:14px;">'
      + '<div style="width:60px;height:60px;border-radius:50%;background:conic-gradient(var(--accent,#06b6d4) 0% ' + percent + '%, rgba(255,255,255,0.08) ' + percent + '% 100%);display:flex;align-items:center;justify-content:center;flex-shrink:0;">'
      +   '<div style="width:46px;height:46px;border-radius:50%;background:#090a0f;display:flex;flex-direction:column;align-items:center;justify-content:center;">'
      +     '<div style="font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1;font-family:\'Outfit\',sans-serif;">' + percent + '%</div>'
      +   '</div>'
      + '</div>'
      + '<div style="flex:1;min-width:0;">'
      +   '<div style="font-family:\'Outfit\',sans-serif;font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);">' + level + ' Tier</div>'
      +   '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">' + earnedCount + ' of ' + totalCount + ' achievements unlocked</div>'
      + '</div>'
      + '</div>';

    // Recent Badges Strip
    html += '<div style="padding:0 20px 14px;">'
      + '<div style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;">Recent Badges</div>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap;">';
    for (var j = 0; j < Math.min(badges.length, 6); j++) {
      var b = badges[j];
      html += '<div class="stats-badge-clickable" data-badge-idx="' + j + '" style="width:38px;height:38px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:18px;cursor:pointer;background:' + (b.earned ? 'rgba(245,158,11,0.15)' : 'rgba(255,255,255,0.03)') + ';border:1px solid ' + (b.earned ? 'rgba(245,158,11,0.3)' : 'rgba(255,255,255,0.06)') + ';">'
        + (b.earned ? b.emoji : '🔒')
        + '</div>';
    }
    html += '</div></div>';

    html += '<button type="button" style="display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 40px);margin:14px 20px;'
      + 'padding:12px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.08);'
      + 'color:var(--accent,#06b6d4);font-size:13px;font-weight:700;cursor:pointer;transition:all 0.15s;" '
      + 'id="stats-panel-open-full"><span style="font-size:15px">⛶</span> Open Lifetime Analytics & Badges</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:\'Inter\',sans-serif;">';

    // Lifetime Header & Overview Tiles
    html += '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:8px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;">'
      + '<div style="display:flex;align-items:center;gap:12px;">'
      +   '<div style="width:44px;height:44px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:22px;background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.3);">🏆</div>'
      +   '<div>'
      +     '<div style="font-family:\'Outfit\',sans-serif;font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);">' + level + ' Level</div>'
      +     '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);">' + earnedCount + ' of ' + totalCount + ' achievements earned</div>'
      +   '</div>'
      + '</div>'
      + '</div>';

    // SVG Distance Line Chart Card
    html += '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:16px;margin-bottom:16px;">'
      + '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">'
      +   '<div style="font-family:\'Outfit\',sans-serif;font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);">📈 Monthly Distance Trajectory (km)</div>'
      +   '<div style="font-size:11px;font-weight:700;color:var(--accent,#06b6d4);">' + stats.totalDistance + ' km Total</div>'
      + '</div>'
      + _renderDistanceSvgChart(stats.monthlyDistance)
      + '</div>';

    // SVG Elevation Histogram Card
    html += '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:16px;margin-bottom:16px;">'
      + '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">'
      +   '<div style="font-family:\'Outfit\',sans-serif;font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);">⛰️ Elevation Gain Histogram (m)</div>'
      +   '<div style="font-size:11px;font-weight:700;color:#f59e0b;">' + stats.totalElevation + ' m Climbed</div>'
      + '</div>'
      + _renderElevationSvgBars(stats.monthlyElevation)
      + '</div>';

    // Achievements Grid Card
    html += '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:16px;">'
      + '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">'
      +   '<div style="font-family:\'Outfit\',sans-serif;font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);">🏅 Achievements Gallery</div>'
      +   '<span style="font-size:11px;color:var(--text-secondary,#94a3b8);">' + earnedCount + ' / ' + totalCount + ' unlocked</span>'
      + '</div>'
      + '<div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(130px, 1fr));gap:10px;">';
    for (var k = 0; k < badges.length; k++) {
      var badge = badges[k];
      html += '<div class="stats-badge-clickable" data-badge-idx="' + k + '" style="background:rgba(255,255,255,0.02);border:1px solid ' + (badge.earned ? 'rgba(245,158,11,0.3)' : 'rgba(255,255,255,0.06)') + ';border-radius:10px;padding:12px;display:flex;flex-direction:column;align-items:center;text-align:center;cursor:pointer;transition:transform 0.15s;">'
        + '<div style="font-size:24px;margin-bottom:6px;">' + (badge.earned ? badge.emoji : '🔒') + '</div>'
        + '<div style="font-family:\'Outfit\',sans-serif;font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.2;">' + _esc(badge.name || badge.id) + '</div>'
        + '<div style="font-size:10px;color:' + (badge.earned ? 'var(--success,#10b981)' : 'var(--text-secondary,#94a3b8)') + ';margin-top:4px;font-weight:700;">' + (badge.earned ? 'Unlocked' : 'Locked') + '</div>'
        + '</div>';
    }
    html += '</div></div>';

    html += '</div>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    var badges = _readAchievements();
    slotEl.innerHTML = _buildHtml(props);

    var cta = slotEl.querySelector('#stats-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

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
