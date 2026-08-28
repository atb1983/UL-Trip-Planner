/**
 * AchievementsPanel — inspector-slot adapter for Achievements.
 * =========================================================================
 * Extracted from StatsPanel (2026-08) when the Lifetime Metrics plugin was
 * split into two plugins: `lifetime` (Stats) and `achievements` (badges).
 *
 * AchievementRepository is the sole source for badge metadata, thresholds,
 * definitions, and earned state. AchievementsPanel consumes enriched
 * repository rows — no local badge catalogues or threshold tables.
 *
 * Reuses the shared stats-* CSS classes from StatsPanel.css (already
 * included globally in index-shell.html) so the two sibling panels render
 * with the same visual language.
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

  function _emptyBadges() {
    if (typeof window !== 'undefined' && window.AchievementRepository &&
        typeof window.AchievementRepository.getDefinitions === 'function') {
      return window.AchievementRepository.getDefinitions();
    }
    return [];
  }

  function _readAchievements() {
    if (typeof window === 'undefined' || !window.AchievementRepository) return [];
    try {
      if (typeof window.AchievementRepository.getAll === 'function') {
        var badges = window.AchievementRepository.getAll();
        if (Array.isArray(badges) && badges.length > 0) {
          return badges.filter(function (b) {
            return b && typeof b === 'object';
          });
        }
      }
    } catch (_) {}
    return _emptyBadges();
  }

  function _readStats() {
    var tripsCount = 0, totalDistance = 0, level = null;
    if (typeof window !== 'undefined' && window.UserStatsRepository) {
      try {
        var data = window.UserStatsRepository.get();
        if (data && typeof data === 'object') {
          tripsCount = data.tripsCount || 0;
          totalDistance = data.totalDistance || data.totalKm || 0;
          if (data.level) level = data.level;
        }
      } catch (_) {}
    }
    if (typeof window !== 'undefined') {
      try {
        var logs = null;
        if (window.TripLogsRepository && typeof window.TripLogsRepository.getAll === 'function') {
          logs = window.TripLogsRepository.getAll();
        }
        if (!logs || !logs.length) {
          var keys = ['trip_dialed_pastLogs_cache', 'mission_history_logs', 'td_trips', 'td_trip_logs', 'td_past_trips'];
          for (var ki = 0; ki < keys.length; ki++) {
            var raw = window.localStorage && window.localStorage.getItem(keys[ki]);
            if (raw) {
              var parsed = JSON.parse(raw);
              if (Array.isArray(parsed) && parsed.length > 0) { logs = parsed; break; }
            }
          }
        }
        if (Array.isArray(logs) && logs.length > 0) {
          if (!tripsCount || tripsCount < logs.length) tripsCount = logs.length;
          var calcKm = 0;
          for (var li = 0; li < logs.length; li++) {
            var k = (typeof logs[li].km === 'number') ? logs[li].km : (typeof logs[li].distanceKm === 'number' ? logs[li].distanceKm : 0);
            calcKm += k;
          }
          if (!totalDistance) totalDistance = Math.round(calcKm);
        }
      } catch (_) {}
    }
    return { tripsCount: tripsCount, totalDistance: totalDistance, level: level };
  }

  function _findNearestUnlock(badges, stats) {
    if (!badges || !stats) return null;
    var best = null, bestProgress = -1;
    for (var i = 0; i < badges.length; i++) {
      var b = badges[i];
      if (b.earned) continue;
      var t = b.threshold;
      if (!t) continue;
      var progress = 0;
      if (t.type === 'trips') {
        progress = t.target > 0 ? (stats.tripsCount / t.target) : 0;
      } else if (t.type === 'km') {
        progress = t.target > 0 ? (stats.totalDistance / t.target) : 0;
      }
      if (progress > bestProgress) {
        bestProgress = progress;
        best = { badge: b, progress: Math.min(0.99, progress), threshold: t };
      }
    }
    return best;
  }

  function _openBadgeDetailSubpanel(badgeObj) {
    if (!badgeObj) return;
    var title = badgeObj.name || badgeObj.id;
    var emoji = badgeObj.emoji || '\u{1F3C5}';
    var rawDate = badgeObj.earned ? (badgeObj.date || badgeObj.earnedAt || '') : '';
    var dateStr = '\u2014';
    if (rawDate) {
      try {
        var cleanIso = String(rawDate).replace(/^Date/, '');
        var d = new Date(cleanIso);
        if (!isNaN(d.getTime())) {
          dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        } else {
          dateStr = String(cleanIso);
        }
      } catch (_) {
        dateStr = String(rawDate);
      }
    }
    var statusText = badgeObj.earned ? _t('panel.stats.unlockedOn', 'Unlocked on') + ' ' + dateStr : _t('panel.stats.notUnlocked', 'Not yet unlocked');
    var statusCls = badgeObj.earned ? 'earned' : 'locked';
    var statusLabel = badgeObj.earned ? _t('panel.stats.earned', 'Earned') : (badgeObj.progress || _t('panel.stats.locked', 'Locked'));
    var catLabel = badgeObj.cat || 'milestone';

    var detailHtml = '<div class="sp-detail-wrap">'
      + '<div class="sp-detail-hero">'
      +   '<div class="sp-detail-ico">' + emoji + '</div>'
      +   '<div>'
      +     '<div class="sp-detail-name">' + _esc(title) + '</div>'
      +     '<div class="sp-detail-status sp-detail-status-' + statusCls + '">' + statusText + '</div>'
      +   '</div>'
      + '</div>'
      + '<div class="sp-detail-rows">'
      +   '<div class="sp-detail-row"><span class="sp-detail-key">' + _t('panel.stats.status', 'Status') + '</span><span class="sp-detail-val sp-detail-val-' + statusCls + '">' + statusLabel + '</span></div>'
      +   '<div class="sp-detail-row"><span class="sp-detail-key">' + _t('panel.stats.category', 'Category') + '</span><span class="sp-detail-val">' + _esc(catLabel) + '</span></div>'
      +   '<div class="sp-detail-row"><span class="sp-detail-key">' + _t('panel.stats.date', 'Date') + '</span><span class="sp-detail-val">' + dateStr + '</span></div>'
      + '</div>'
      + '<div class="sp-detail-desc">'
      +   '<div class="sp-detail-desc-label">' + _t('panel.stats.criteria', 'Criteria') + '</div>'
      +   '<div class="sp-detail-desc-text">' + _esc(badgeObj.desc || _t('panel.stats.noDesc', 'Complete trail achievements to unlock.')) + '</div>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('badge-detail', { title: title, icon: emoji, props: { html: detailHtml, badge: badgeObj } });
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
    return { total: badges.length, list: result };
  }

  function _buildHtml(props, achievementSnapshot) {
    var badges = Array.isArray(achievementSnapshot) ? achievementSnapshot : _readAchievements();
    var stats = _readStats();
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

    html += '<div class="stats-condensed-hero panel-hero-tinted panel-hero-tint--yellow">'
      + '<span class="stats-condensed-icon" aria-hidden="true">\u{1F3C6}</span>'
      + '<div class="stats-condensed-title">' + _t('stats.panel.achievements.title', 'Achievements') + '</div>'
      + '<div class="stats-condensed-sub">' + _esc(level) + ' \u00B7 ' + earnedCount + ' ' + _t('panel.stats.of', 'of') + ' ' + totalCount + ' ' + _t('panel.stats.unlocked', 'unlocked') + '</div>'
      + '</div>';

    // Next unlock (pre-compute for condensed donut + full view)
    var nearestRemaining = 0;
    var nearestPct = 0;
    if (nearest && earnedCount < totalCount) {
      var nb = nearest.badge;
      var nt = nearest.threshold;
      nearestRemaining = nt.type === 'trips' ? Math.max(0, nt.target - stats.tripsCount) : Math.max(0, nt.target - stats.totalDistance);
      nearestPct = Math.min(99, Math.round(nearest.progress * 100));
    }

    // Progress donut
    html += '<div class="stats-condensed-donut">'
      + '<div class="stats-cd-ring" style="background:conic-gradient(var(--accent,#06b6d4) 0% ' + percent + '%, rgba(255,255,255,0.06) ' + percent + '% 100%);">'
      +   '<div class="stats-cd-inner"><div class="stats-cd-pct">' + percent + '%</div></div>'
      + '</div>'
      + '<div class="stats-cd-info">'
      +   '<div class="stats-cd-tier">' + _esc(level) + ' ' + _t('panel.stats.tier', 'Tier') + '</div>'
      +   (nearest && earnedCount < totalCount
        ? '<div class="stats-cd-sub">' + _esc(nearest.badge.name || nearest.badge.id) + ' · ' + nearestRemaining + ' ' + (nearest.threshold.type === 'trips' ? _t('panel.stats.moreTrips', 'more trip(s)') : _t('panel.stats.moreKm', 'more km')) + '</div>'
        : '<div class="stats-cd-sub">' + earnedCount + ' ' + _t('panel.stats.of', 'of') + ' ' + totalCount + ' ' + _t('panel.stats.achievements', 'achievements') + '</div>')
      + '</div>'
      + '</div>';

    // Next unlock
    if (nearest && earnedCount < totalCount) {
      var b = nearest.badge;
      var t = nearest.threshold;
      var pct = nearestPct;
      html += '<div class="stats-next-badge">'
        + '<div class="stats-next-label">' + _t('panel.stats.next', 'NEXT') + '</div>'
        + '<div class="stats-next-name">' + _esc(b.name || b.id) + '</div>'
        + '<div class="stats-next-track"><div class="stats-next-fill" style="width:' + pct + '%;"></div></div>'
        + '</div>';
    }

    // Empty state
    if (earnedCount === 0 && totalCount <= 0) {
      html += '<div class="stats-empty">'
        + '<div class="stats-empty-icon">\u{1F30D}</div>'
        + '<div class="stats-empty-title">' + _t('stats.panel.no.achievements', 'No achievements yet') + '</div>'
        + '<div class="stats-empty-desc">' + _t('panel.stats.noTripsDesc', 'Log your first trip to unlock achievements and see lifetime stats.') + '</div>'
        + '</div>';
    }

    // CTA
    html += S.buildOpenFullBtn('achievements-panel-open-full', _t('panel.stats.openFullAch', 'Open Achievements'), '\u{1F3C6}')
      + '</div>'; // end condensed

    // ── Full-only view ──
    html += '<div class="sheet-full-only"><div class="stats-manager">';
    html += '<div class="stats-main stats-main-content">';

    var nPct = 0;
    var nLabel = '';
    if (nearest && earnedCount < totalCount) {
      var nb = nearest.badge;
      var nt = nearest.threshold;
      var nRemaining = nt.type === 'trips' ? Math.max(0, nt.target - stats.tripsCount) : Math.max(0, nt.target - stats.totalDistance);
      nLabel = nRemaining + ' ' + (nt.type === 'trips' ? _t('panel.stats.moreTrips', 'more trip(s)') : _t('panel.stats.moreKm', 'more km')) + ' ' + _t('panel.stats.toUnlock', 'to unlock') + ' ' + (nb.name || nb.id);
      nPct = Math.min(99, Math.round(nearest.progress * 100));
    }

    // ── Unified Level-ring header & hero ──
    html += '<div class="stats-hero stats-hero-v2 ach-hero-v2 panel-hero-tinted panel-hero-tint--yellow">'
      + '<div class="stats-hero-ring-wrap">'
      +   '<div class="stats-progress-ring" style="background:conic-gradient(var(--accent,#06b6d4) 0% ' + percent + '%, rgba(255,255,255,0.06) ' + percent + '% 100%);">'
      +     '<div class="stats-progress-inner"><div class="stats-progress-pct">' + percent + '%</div></div>'
      +   '</div>'
      + '</div>'
      + '<div class="stats-hero-body">'
      +   '<div class="stats-hero-top-row">'
      +     '<div>'
      +       '<div class="stats-title">' + _t('stats.panel.achievements.title', 'Achievements') + '</div>'
      +       '<div class="stats-sub">\u{1F3C6} ' + earnedCount + ' ' + _t('panel.stats.of', 'of') + ' ' + totalCount + ' ' + _t('panel.stats.badges', 'badges') + ' \u00B7 ' + _esc(level) + ' ' + _t('panel.stats.level', 'Level') + '</div>'
      +     '</div>'
      +     '<div class="header-aside">'
      +       '<button class="stats-btn stats-btn-ghost" id="achievements-refresh-btn" type="button" title="' + _t('panel.stats.refresh', 'Refresh achievements') + '" aria-label="' + _t('panel.stats.refresh', 'Refresh achievements') + '">\u{1F504}</button>'
      +     '</div>'
      +   '</div>'
      +   (nearest && earnedCount < totalCount
      ?     '<div class="stats-hero-next"><b>\u{1F51C} ' + _t('panel.stats.nextAchievement', 'Next') + ':</b> ' + _esc(nLabel)
      +       '<span class="stats-hero-track"><span class="stats-hero-fill" style="width:' + nPct + '%;"></span></span></div>'
      :     '<div class="stats-hero-next stats-hero-next-max">\u{1F3C6} ' + _t('panel.stats.maxLevel', 'All achievements unlocked!') + '</div>')
      + '</div>'
      + '</div>';

    // ── Search & View Toggle Toolbar ──
    var viewMode = 'cards';
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var saved = window.localStorage.getItem('td_achievements_view');
        if (saved === 'list' || saved === 'grid' || saved === 'cards') viewMode = saved;
      }
    } catch (_) {}

    html += '<div class="stats-toolbar panel-toolbar-canonical">'
      + '<div class="stats-search-wrap panel-search-canonical">'
      +   '<span class="stats-search-icon" aria-hidden="true">\u{1F50D}</span>'
      +   '<input class="stats-search-input" type="text" id="achievements-search" placeholder="' + _t('panel.stats.searchAch', 'Search achievements\u2026') + '" aria-label="' + _t('panel.stats.searchAch', 'Search achievements') + '">'
      + '</div>'
      + '<button type="button" class="stats-view-chip" id="achievements-filter-unlocked-btn" title="' + _t('panel.stats.unlockedOnlyTitle', 'Show unlocked badges only') + '" aria-pressed="false">🏆 ' + _t('panel.stats.unlockedOnly', 'Unlocked Only') + '</button>'
      + '<div class="stats-view-toggle" role="group" aria-label="' + _t('panel.stats.badgeViewToggle', 'Badge view') + '">'
      +   '<button type="button" class="stats-view-chip' + (viewMode === 'cards' ? ' active' : '') + '" id="achievements-view-cards-btn" data-view="cards" title="' + _t('panel.stats.cardsViewTitle', '3D Flow view') + '" aria-pressed="' + (viewMode === 'cards' ? 'true' : 'false') + '">' + _t('panel.stats.cardsView', '🎴 3D Flow') + '</button>'
      +   '<button type="button" class="stats-view-chip' + (viewMode === 'grid' ? ' active' : '') + '" id="achievements-view-grid-btn" data-view="grid" title="' + _t('panel.stats.gridViewTitle', 'Grid view') + '" aria-pressed="' + (viewMode === 'grid' ? 'true' : 'false') + '">' + _t('panel.stats.gridView', '▦ Grid') + '</button>'
      +   '<button type="button" class="stats-view-chip' + (viewMode === 'list' ? ' active' : '') + '" id="achievements-view-list-btn" data-view="list" title="' + _t('panel.stats.listViewTitle', 'List view') + '" aria-pressed="' + (viewMode === 'list' ? 'true' : 'false') + '">' + _t('panel.stats.listView', '☰ List') + '</button>'
      + '</div>'
      + '</div>';

    // ── Category Filter Chips ──
    html += '<div class="stats-cat-chips" id="achievements-cat-chips" role="group" aria-label="Badge category filter">'
      + '<button class="stats-cat-chip active" data-cat="all" type="button">\u{1F31F} ' + _t('panel.stats.all', 'All') + ' <span class="stats-cat-count">(' + catMeta.total + ')</span></button>';
    for (var ci = 0; ci < catMeta.list.length; ci++) {
      var cat = catMeta.list[ci];
      html += '<button class="stats-cat-chip" data-cat="' + cat.id + '" type="button">' + cat.emoji + ' ' + cat.label + ' <span class="stats-cat-count">(' + cat.count + ')</span></button>';
    }
    html += '</div>';

    // ── 3D FLOW CARDS VIEW ──
    html += '<div id="achievements-cards-view" style="' + (viewMode === 'cards' ? '' : 'display:none;') + '">';
    html += '<div class="ach-flow-track">';
    for (var fci = 0; fci < badges.length; fci++) {
      var fbd = badges[fci];
      var fcardCls = fbd.earned ? 'ach-flow-card earned' : 'ach-flow-card locked';
      html += '<div class="' + fcardCls + '" data-badge-idx="' + fci + '" data-cat="' + (fbd.cat || 'milestone') + '" data-badge-name="' + _esc(fbd.name || fbd.id) + '" data-badge-desc="' + _esc(fbd.desc || '') + '" role="button" tabindex="0" aria-label="' + _esc((fbd.earned ? '✔ ' : '🔒 ') + (fbd.name || fbd.id)) + '">'
        + '<div class="ach-flow-emoji" aria-hidden="true">' + (fbd.earned ? fbd.emoji : '🔒') + '</div>'
        + '<div class="ach-flow-name">' + _esc(fbd.name || fbd.id) + '</div>'
        + '<div class="ach-flow-desc">' + _esc(fbd.desc || '') + '</div>'
        + '</div>';
    }
    html += '</div></div>';

    // ── BADGE GRID VIEW ──
    html += '<div id="achievements-grid-view" style="' + (viewMode === 'grid' ? '' : 'display:none;') + '">';
    html += '<div class="stats-badge-grid">';
    for (var bi = 0; bi < badges.length; bi++) {
      var bd = badges[bi];
      var cardCls = bd.earned ? 'stats-badge-card earned' : 'stats-badge-card locked';
      var statusCls = bd.earned ? 'stats-badge-status earned' : 'stats-badge-status locked';
      var statusText = bd.earned ? '\u2713 ' + _t('panel.stats.unlocked', 'Unlocked') : '\u{1F512} ' + _t('panel.stats.locked', 'Locked');
      var catName = (bd.cat || 'milestone').toUpperCase();
      html += '<div class="' + cardCls + '" data-badge-idx="' + bi + '" data-cat="' + (bd.cat || 'milestone') + '" data-earned="' + (bd.earned ? 'true' : 'false') + '" data-badge-name="' + _esc(bd.name || bd.id) + '" data-badge-desc="' + _esc(bd.desc || '') + '" role="button" tabindex="0" aria-label="' + _esc(bd.name || bd.id) + '">'
        + '<div class="stats-badge-stage">'
        +   '<span class="stats-badge-cat-tag">' + _esc(catName) + '</span>'
        +   '<span class="stats-badge-emoji" aria-hidden="true">' + (bd.earned ? bd.emoji : '\u{1F512}') + '</span>'
        + '</div>'
        + '<div class="stats-badge-body">'
        +   '<div class="stats-badge-name">' + _esc(bd.name || bd.id) + '</div>'
        +   '<div class="stats-badge-desc">' + _esc(bd.desc || '') + '</div>'
        + '</div>'
        + '<div class="stats-badge-footer">'
        +   '<div class="' + statusCls + '">' + statusText + '</div>'
        + '</div>'
        + '</div>';
    }
    html += '</div></div>'; // end badge grid

    // ── BADGE LIST VIEW ──
    html += '<div id="achievements-list-view" style="' + (viewMode === 'list' ? '' : 'display:none;') + '">';
    html += '<table class="stats-table">'
      + '<thead><tr>'
      + '<th>' + _t('panel.stats.badge', 'Badge') + '</th>'
      + '<th>' + _t('panel.stats.category', 'Category') + '</th>'
      + '<th>' + _t('panel.stats.criteria', 'Criteria') + '</th>'
      + '<th>' + _t('panel.stats.status', 'Status') + '</th>'
      + '</tr></thead><tbody>';
    for (var li = 0; li < badges.length; li++) {
      var lbd = badges[li];
      var lstatusCls = lbd.earned ? 'stats-badge-status earned' : 'stats-badge-status locked';
      var lstatusText = lbd.earned ? '\u2713 ' + _t('panel.stats.unlocked', 'Unlocked') : '\u{1F512} ' + _t('panel.stats.locked', 'Locked');
      html += '<tr class="stats-badge-list-row trip-item-clickable" data-badge-idx="' + li + '" data-cat="' + (lbd.cat || 'milestone') + '" data-badge-name="' + _esc(lbd.name || lbd.id) + '" data-badge-desc="' + _esc(lbd.desc || '') + '" role="button" tabindex="0" aria-label="' + _esc(lbd.name || lbd.id) + '">'
        + '<td><div class="stats-row-flex"><div class="stats-trip-icon">' + (lbd.earned ? lbd.emoji : '\u{1F512}') + '</div><div class="stats-trip-name">' + _esc(lbd.name || lbd.id) + '</div></div></td>'
        + '<td><span class="stats-badge-cat-tag" style="position:static;">' + _esc((lbd.cat || 'milestone').toUpperCase()) + '</span></td>'
        + '<td><div class="stats-badge-desc" style="-webkit-line-clamp:1;">' + _esc(lbd.desc || '') + '</div></td>'
        + '<td><div class="' + lstatusCls + '">' + lstatusText + '</div></td>'
        + '</tr>';
    }
    html += '</tbody></table></div>'; // end list

    html += '</div>'; // end stats-main
    html += '</div></div>'; // end stats-manager / sheet-full-only
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    var badges = _readAchievements();
    slotEl.innerHTML = _buildHtml(props, badges);

    var _listeners = [];

    function _on(els, type, fn) {
      (Array.isArray(els) ? els : [els]).forEach(function (el) {
        if (!el) return;
        el.addEventListener(type, fn);
        _listeners.push({ el: el, type: type, fn: fn });
      });
    }

    // Open full btn
    var cta = slotEl.querySelector('#achievements-panel-open-full');
    if (cta && typeof S.wireOpenFullBtn === 'function') {
      S.wireOpenFullBtn(slotEl, 'achievements-panel-open-full');
    } else if (cta) {
      _on(cta, 'click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // Refresh button
    var refreshBtn = slotEl.querySelector('#achievements-refresh-btn');
    if (refreshBtn) {
      _on(refreshBtn, 'click', function () {
        mount(slotEl, props);
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('\u{1F504} ' + _t('panel.stats.refreshed', 'Achievements refreshed'), 'info');
        }
      });
    }

    // View toggle (Cards / Grid / List)
    var cardsBtn = slotEl.querySelector('#achievements-view-cards-btn');
    var gridBtn = slotEl.querySelector('#achievements-view-grid-btn');
    var listBtn = slotEl.querySelector('#achievements-view-list-btn');
    var cardsWrap = slotEl.querySelector('#achievements-cards-view');
    var gridWrap = slotEl.querySelector('#achievements-grid-view');
    var listWrap = slotEl.querySelector('#achievements-list-view');

    function applyAchView(v) {
      if (cardsWrap) cardsWrap.style.display = v === 'cards' ? '' : 'none';
      if (gridWrap) gridWrap.style.display = v === 'grid' ? '' : 'none';
      if (listWrap) listWrap.style.display = v === 'list' ? '' : 'none';
      if (cardsBtn) { cardsBtn.classList.toggle('active', v === 'cards'); cardsBtn.setAttribute('aria-pressed', String(v === 'cards')); }
      if (gridBtn) { gridBtn.classList.toggle('active', v === 'grid'); gridBtn.setAttribute('aria-pressed', String(v === 'grid')); }
      if (listBtn) { listBtn.classList.toggle('active', v === 'list'); listBtn.setAttribute('aria-pressed', String(v === 'list')); }
      try { window.localStorage.setItem('td_achievements_view', v); } catch (_) {}
    }

    _on([cardsBtn, gridBtn, listBtn], 'click', function (ev) {
      var view = ev.currentTarget && ev.currentTarget.getAttribute('data-view');
      if (view === 'cards' || view === 'grid' || view === 'list') applyAchView(view);
    });

    var viewMode = 'cards';
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var saved = window.localStorage.getItem('td_achievements_view');
        if (saved === 'list' || saved === 'grid' || saved === 'cards') viewMode = saved;
      }
    } catch (_) {}

    applyAchView(viewMode);

    // Search & Unlocked filter function
    var currentCat = 'all';
    var currentQuery = '';
    var unlockedOnly = false;

    function filterBadges() {
      var flowCards = slotEl.querySelectorAll('.ach-flow-card');
      var cards = slotEl.querySelectorAll('.stats-badge-card');
      var rows = slotEl.querySelectorAll('.stats-badge-list-row');
      function applyFilter(el) {
        var cat = el.getAttribute('data-cat') || 'milestone';
        var isEarned = el.classList.contains('earned');
        var name = (el.getAttribute('data-badge-name') || '').toLowerCase();
        var desc = (el.getAttribute('data-badge-desc') || '').toLowerCase();
        var catMatch = currentCat === 'all' || cat === currentCat;
        var qMatch = !currentQuery || name.indexOf(currentQuery) !== -1 || desc.indexOf(currentQuery) !== -1;
        var unlockMatch = !unlockedOnly || isEarned;
        el.style.display = (catMatch && qMatch && unlockMatch) ? '' : 'none';
      }
      flowCards.forEach(applyFilter);
      cards.forEach(applyFilter);
      rows.forEach(applyFilter);
    }

    var unlockFilterBtn = slotEl.querySelector('#achievements-filter-unlocked-btn');
    if (unlockFilterBtn) {
      _on(unlockFilterBtn, 'click', function () {
        unlockedOnly = !unlockedOnly;
        if (unlockedOnly) unlockFilterBtn.classList.add('active');
        else unlockFilterBtn.classList.remove('active');
        unlockFilterBtn.setAttribute('aria-pressed', String(unlockedOnly));
        filterBadges();
      });
    }

    // Search input
    var searchInput = slotEl.querySelector('#achievements-search');
    if (searchInput) {
      _on(searchInput, 'input', function () {
        currentQuery = searchInput.value.toLowerCase().trim();
        filterBadges();
      });
    }

    // Category chips
    var catChips = slotEl.querySelectorAll('#achievements-cat-chips .stats-cat-chip');
    for (var cc = 0; cc < catChips.length; cc++) {
      (function (chip) {
        _on(chip, 'click', function () {
          catChips.forEach(function (c) { c.classList.remove('active'); });
          chip.classList.add('active');
          currentCat = chip.getAttribute('data-cat') || 'all';
          filterBadges();
        });
      })(catChips[cc]);
    }

    // Badge item clicks (flow cards, cards & list rows)
    function onBadgeClick(idx) {
      if (!isNaN(idx) && badges[idx]) {
        _openBadgeDetailSubpanel(badges[idx]);
        if (typeof window.globalShowToast === 'function') {
          var name = badges[idx].name || badges[idx].id;
          var toastText = _t('panel.stats.badgeSelected', 'Badge selected: {name}').replace('{name}', name);
          window.globalShowToast('\u{1F3C6} ' + toastText, 'info');
        }
      }
    }

    var flowCardEls = slotEl.querySelectorAll('.ach-flow-card');
    flowCardEls.forEach(function (card, fci) {
      _on(card, 'click', function () {
        var idx = parseInt(card.getAttribute('data-badge-idx'), 10);
        onBadgeClick(idx);
      });
      _on(card, 'keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          var idx = parseInt(card.getAttribute('data-badge-idx'), 10);
          onBadgeClick(idx);
        }
      });
    });

    var badgeCards = slotEl.querySelectorAll('.stats-badge-card');
    badgeCards.forEach(function (card, bc) {
      _on(card, 'click', function () {
        var idx = parseInt(card.getAttribute('data-badge-idx'), 10);
        onBadgeClick(idx);
      });
      _on(card, 'keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          var idx = parseInt(card.getAttribute('data-badge-idx'), 10);
          onBadgeClick(idx);
        }
      });
    });

    var badgeRows = slotEl.querySelectorAll('.stats-badge-list-row');
    badgeRows.forEach(function (row, br) {
      _on(row, 'click', function () {
        var idx = parseInt(row.getAttribute('data-badge-idx'), 10);
        onBadgeClick(idx);
      });
      _on(row, 'keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          var idx = parseInt(row.getAttribute('data-badge-idx'), 10);
          onBadgeClick(idx);
        }
      });
    });

    slotEl._achievementsListeners = _listeners;
  }

  function unmount(slotEl) {
    if (!slotEl) return;
    if (slotEl._achievementsListeners && Array.isArray(slotEl._achievementsListeners)) {
      slotEl._achievementsListeners.forEach(function (entry) {
        if (entry && entry.el && typeof entry.el.removeEventListener === 'function') {
          entry.el.removeEventListener(entry.type, entry.fn);
        }
      });
      slotEl._achievementsListeners = [];
    }
    slotEl.innerHTML = '';
  }
  function refresh(slotEl, props) { mount(slotEl, props); }

  var AchievementsPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.AchievementsPanel = AchievementsPanel;
  }
})();
