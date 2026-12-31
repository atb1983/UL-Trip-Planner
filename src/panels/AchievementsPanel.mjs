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

(
function () {
  'use strict';

// Trip distance in km — ONE resolver for the alias family (js/trip-distance.mjs).
// This panel resolved only `km → distanceKm`, so a log carrying plain
// `distance` read as 0 km here — and the value feeds a badge threshold.
// Reached through its frozen bridge because these files are INLINED includes /
// shell-loaded modules that cannot all import it (PR-SEP-91). The guard is a
// LOOKUP, not a second copy of the precedence rule.
function _apTripKm(rec, fallback) {
  // Both, because the two repositories this replaces are dual-published (they
  // attach to `globalThis` AND `window` precisely so they run under Node in tests),
  // and a window-only lookup answers "no bridge" in every Node-hosted suite — which
  // reads as "every trip is 0 km" rather than as a missing module.
  var api = (typeof window !== 'undefined' && window.TripDistance) ? window.TripDistance
    : ((typeof globalThis !== 'undefined' && globalThis.TripDistance) ? globalThis.TripDistance : null);
  if (!api || typeof api.km !== 'function') return fallback;
  return api.km(rec, { fallback: fallback });
}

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

  /**
   * ONE category catalogue for the whole panel: the filter chips, the badge
   * cards, the list cells and the detail subpanel read their label + emblem
   * from here. The card and the list cell used to print the raw `cat` id
   * uppercased ("MILESTONE"), so a Spanish user got the chip translated and
   * the badge it filters in English.
   */

  // Inline stroke SVG UI-chrome icons (decorative). Badge emblems (bd.emoji)
  // are content from the repository and must remain unchanged.
  function _achSvg(name, fallback) {
    var paths = {
      trophy: '<path d="M8 4h8v3a4 4 0 0 1-8 0V4z"></path><path d="M6 5H4a2 2 0 0 0 0 4h2"></path><path d="M18 5h2a2 2 0 0 1 0 4h-2"></path><path d="M10 14h4"></path><path d="M12 11v3"></path><path d="M9 20h6"></path><path d="M10 17h4v3h-4z"></path>',
      chart: '<path d="M4 20h16"></path><rect x="6" y="11" width="3" height="6" rx="1"></rect><rect x="11" y="8" width="3" height="9" rx="1"></rect><rect x="16" y="5" width="3" height="12" rx="1"></rect>',
      fullscreen: '<path d="M8 3H5a2 2 0 0 0-2 2v3"></path><path d="M21 8V5a2 2 0 0 0-2-2h-3"></path><path d="M3 16v3a2 2 0 0 0 2 2h3"></path><path d="M16 21h3a2 2 0 0 0 2-2v-3"></path>',
      list: '<path d="M8 6h13"></path><path d="M8 12h13"></path><path d="M8 18h13"></path><circle cx="4" cy="6" r="1"></circle><circle cx="4" cy="12" r="1"></circle><circle cx="4" cy="18" r="1"></circle>',
      medal: '<circle cx="12" cy="13" r="5"></circle><path d="M8.5 3.5 10 8"></path><path d="M15.5 3.5 14 8"></path><path d="M12 10.5v3"></path><path d="m10.8 13 1.2 1.2 2.2-2.4"></path>',
      grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"></rect><rect x="13" y="4" width="7" height="7" rx="1.5"></rect><rect x="4" y="13" width="7" height="7" rx="1.5"></rect><rect x="13" y="13" width="7" height="7" rx="1.5"></rect>',
      search: '<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.6-3.6"></path>',
      close: '<path d="M6 6l12 12"></path><path d="M18 6 6 18"></path>',
      star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.9z"></path>',
      category: '<rect x="4" y="5" width="16" height="14" rx="2"></rect><path d="M8 9h8"></path><path d="M8 13h5"></path>',
      next: '<path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path>',
      check: '<path d="M5 12.5 9.5 17 19 7.5"></path>',
      globe: '<circle cx="12" cy="12" r="9"></circle><path d="M3 12h18"></path><path d="M12 3a14 14 0 0 1 0 18"></path><path d="M12 3a14 14 0 0 0 0 18"></path>',
      distance: '<path d="M4 19h16"></path><path d="M7 16V8"></path><path d="M12 16V5"></path><path d="M17 16v-6"></path>',
      elevation: '<path d="M3 18 9 9l4 4 3-4 5 9H3z"></path>',
      gear: '<path d="M4 7.5 12 4l8 3.5-8 3.5-8-3.5z"></path><path d="M4 12l8 3.5 8-3.5"></path><path d="M4 16.5 12 20l8-3.5"></path>',
      weather: '<path d="M13 2 6 13h5l-1 9 8-12h-5z"></path>',
      social: '<circle cx="8" cy="8" r="3"></circle><circle cx="16" cy="8" r="3"></circle><path d="M3.5 18a4.5 4.5 0 0 1 9 0"></path><path d="M11.5 18a4.5 4.5 0 0 1 9 0"></path>',
      time: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path>'
    };
    var p = paths[name] || paths.trophy;
    var fb = fallback ? String(fallback) : '';
    return '<span class="ach-svg-wrap" aria-hidden="true"><svg class="ach-svg ach-svg--' + name + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">' + p + '</svg>' + (fb ? '<span class="sr-only">' + fb + '</span>' : '') + '</span>';
  }

  function _catCatalog() {
    return {
      milestone: { svg: _achSvg('trophy', '🏆'), label: _t('panel.stats.cat.milestone', 'Milestone') },
      distance:  { svg: _achSvg('distance', '📏'), label: _t('panel.stats.cat.distance', 'Distance') },
      elevation: { svg: _achSvg('elevation', '⛰️'), label: _t('panel.stats.cat.elevation', 'Elevation') },
      gear:      { svg: _achSvg('gear', '🎒'), label: _t('panel.stats.cat.gear', 'Gear') },
      weather:   { svg: _achSvg('weather', '⛈️'), label: _t('panel.stats.cat.weather', 'Weather') },
      social:    { svg: _achSvg('social', '👥'), label: _t('panel.stats.cat.social', 'Social') },
      time:      { svg: _achSvg('time', '🌙'), label: _t('panel.stats.cat.time', 'Time') }
    };
  }

  function _catInfo(id) {
    var key = id || 'milestone';
    return _catCatalog()[key] || { svg: _achSvg('trophy','🏆'), label: key };
  }

  /**
   * Progress toward a badge's own threshold, or null when the badge carries no
   * numeric target. The repository only publishes trips/km targets — the rest
   * are event badges ("any trip with …") whose distance to unlock is not
   * knowable from the row, so no progress is invented for them.
   */
  function _badgeProgress(badge, stats) {
    var t = badge && badge.threshold;
    if (!t || !(t.target > 0)) return null;
    if (t.type !== 'trips' && t.type !== 'km') return null;
    var cur = t.type === 'trips' ? (stats.tripsCount || 0) : (stats.totalDistance || 0);
    return {
      cur: Math.min(cur, t.target),
      target: t.target,
      pct: Math.max(0, Math.min(100, Math.round((cur / t.target) * 100))),
      unit: t.type === 'trips' ? _t('panel.stats.unitTrips', 'trips') : _t('panel.stats.unitKm', 'km')
    };
  }

  function _badgeProgressHtml(prog) {
    if (!prog) return '';
    return '<div class="stats-badge-progress">'
      + '<span class="stats-badge-progress-lbl">' + prog.cur + ' / ' + prog.target + ' ' + prog.unit + '</span>'
      + '<span class="stats-badge-progress-track" role="progressbar" aria-valuenow="' + prog.pct + '" aria-valuemin="0" aria-valuemax="100" aria-valuetext="' + prog.cur + ' / ' + prog.target + ' ' + prog.unit + '"><span class="stats-badge-progress-fill" style="width:' + prog.pct + '%;"></span></span>'
      + '</div>';
  }

  /** Current UI locale ('en' | 'es') — mirrors tdGetLocale() in index-shell.html. */
  function _achLocale() {
    try {
      var saved = window.localStorage.getItem('td_locale');
      if (saved === 'es' || saved === 'en') return saved;
    } catch (_) {}
    return 'en';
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
            var k = _apTripKm(logs[li], 0);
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
          dateStr = d.toLocaleDateString(_achLocale(), { month: 'short', day: 'numeric', year: 'numeric' });
        } else {
          dateStr = String(cleanIso);
        }
      } catch (_) {
        dateStr = String(rawDate);
      }
    }
    var statusText = badgeObj.earned ? _t('panel.stats.unlockedOn', 'Unlocked on') + ' ' + dateStr : _t('panel.stats.notUnlocked', 'Not yet unlocked');
    var statusCls = badgeObj.earned ? 'earned' : 'locked';
    // A locked badge with a published threshold says how far along the user
    // is; the rest say only that it is locked. (The old code read
    // `badgeObj.progress`, a field no surface ever writes, so every locked
    // badge read "Locked" — and the category printed the raw id.)
    var lockedProg = badgeObj.earned ? null : _badgeProgress(badgeObj, _readStats());
    var statusLabel = badgeObj.earned
      ? _t('panel.stats.earned', 'Earned')
      : (lockedProg ? lockedProg.cur + ' / ' + lockedProg.target + ' ' + lockedProg.unit : _t('panel.stats.locked', 'Locked'));
    var catLabel = _catInfo(badgeObj.cat).label;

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
      return true;
    }
    // Caller decides how to acknowledge the tap when there is no inspector.
    return false;
  }

  function _buildCatMeta(badges) {
    var catCounts = {};
    var catEarned = {};
    for (var i = 0; i < badges.length; i++) {
      var cat = badges[i].cat || 'milestone';
      catCounts[cat] = (catCounts[cat] || 0) + 1;
      if (badges[i].earned) catEarned[cat] = (catEarned[cat] || 0) + 1;
    }
    var result = [];
    for (var key in catCounts) {
      if (catCounts.hasOwnProperty(key)) {
        var info = _catInfo(key);
        result.push({ id: key, svg: info.svg || info.emoji || '', label: info.label, count: catCounts[key], earned: catEarned[key] || 0 });
      }
    }    result.sort(function (a, b) { return b.count - a.count; });
    return { total: badges.length, list: result };
  }

  /** Earned-by-category rows for the hero-ring hover tooltip. */
  function _buildRingTipRows(catMeta) {
    var out = '';
    for (var i = 0; i < catMeta.list.length; i++) {
      var c = catMeta.list[i];
      var filled = c.earned;
      out += '<div class="stats-ring-tip-row">'
        + '<span class="stats-ring-tip-ico" aria-hidden="true">' + (c.svg || c.emoji || '') + '</span>'
        + '<span class="stats-ring-tip-label">' + _esc(c.label) + '</span>'
        + '<span class="stats-ring-tip-count">' + filled + '/' + c.count + '</span>'
        + '</div>';
    }
    return out;
  }

  function _buildHtml(props, achievementSnapshot) {
    var badges = Array.isArray(achievementSnapshot) ? achievementSnapshot : _readAchievements();
    var stats = _readStats();
    var earnedCount = 0;
    for (var i = 0; i < badges.length; i++) {
      if (badges[i].earned) earnedCount++;
    }
    // No fabricated catalogue size: an empty repository reads as zero badges.
    // (`badges.length || 12` claimed twelve badges the app never defined and
    // made the empty state below unreachable — `totalCount` was never zero
    // or less.)
    var totalCount = badges.length;
    var percent = totalCount > 0 ? Math.round((earnedCount / totalCount) * 100) : 0;
    // The level pill is the user's real ladder rung; when the stats repository
    // has none, the pill is omitted instead of inventing "Trailblazer".
    var level = stats.level || '';
    var nearest = _findNearestUnlock(badges, stats);
    var catMeta = _buildCatMeta(badges);

    // Persisted view mode (cards / grid / list) — surfaced in the ⋯ overflow
    // menu's View section.
    var viewMode = 'grid';
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var _savedView = window.localStorage.getItem('td_achievements_view');
        // The 3D Flow (cards) view was removed (user request); default to
        // Grid, and migrate any previously-saved 'cards' value to Grid.
        if (_savedView === 'list' || _savedView === 'grid') viewMode = _savedView;
      }
    } catch (_) {}

    // Unlocked-only filter: ON by default for new users (user request
    // 2026-11), persisted under td_achievements_unlocked_only ('true'/'false').
    var _unlockedDefault = true;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var _savedUnlocked = window.localStorage.getItem('td_achievements_unlocked_only');
        if (_savedUnlocked === 'false') _unlockedDefault = false;
        else if (_savedUnlocked === 'true') _unlockedDefault = true;
      }
    } catch (_) {}

    // Nearest-unlock remaining amount (shared by the condensed metric tile
    // and the full-view NEXT row).
    var nearestRemaining = 0;
    if (nearest && earnedCount < totalCount) {
      nearestRemaining = nearest.threshold.type === 'trips'
        ? Math.max(0, nearest.threshold.target - stats.tripsCount)
        : Math.max(0, nearest.threshold.target - stats.totalDistance);
    }

    // ── Condensed view — the hero IS the digest. One tinted card: trophy,
    // name, level pill, the unlocked ratio, the next thing that moves it, and
    // the progress track. The old row of three metric tiles repeated the
    // hero's own numbers (Earned, the same 6%, categories) in 60px of height,
    // so it is gone; the full view keeps those readings where they can be
    // read together. ──
    var html = '<div class="sheet-condensed stats-container">';

    html += '<div class="stats-condensed-hero panel-hero-tinted panel-hero-tint--yellow">'
      + '<div class="stats-condensed-top">'
      +   '<span class="stats-condensed-icon" aria-hidden="true">' + _achSvg('trophy','🏆') + '</span>'
      +   '<div class="stats-condensed-title">' + _t('stats.panel.achievements.title', 'Achievements') + '</div>'
      +   (level ? '<span class="stats-condensed-level stats-cl-trophy">' + _esc(level) + '</span>' : '')
      + '</div>'
      + '<div class="stats-condensed-sub">'
      +   earnedCount + ' ' + _t('panel.stats.of', 'of') + ' ' + totalCount + ' ' + _t('panel.stats.unlocked', 'unlocked')
      // ONE second clause: what unlocks the next badge. The categories count
      // only fills in when there is no next step to state.
      +   (nearest && nearestRemaining > 0
        ? ' \u00B7 ' + nearestRemaining + ' ' + (nearest.threshold.type === 'trips'
            ? (nearestRemaining === 1 ? _t('panel.stats.moreTrip', 'more trip') : _t('panel.stats.moreTrips', 'more trips'))
            : _t('panel.stats.moreKm', 'more km'))
          + ' ' + _t('panel.stats.toUnlock', 'to unlock') + ' ' + _esc(nearest.badge.name || nearest.badge.id)
        : (catMeta.total > 0 ? ' \u00B7 ' + catMeta.list.length + ' ' + _t('panel.stats.categories', 'categories') : ''))
      + '</div>'
      + '<div class="stats-cd-track" role="progressbar" aria-valuenow="' + percent + '" aria-valuemin="0" aria-valuemax="100" aria-valuetext="' + _t('panel.stats.achProgressOf', '{e} of {t} unlocked').replace(/\{e\}/g, String(earnedCount)).replace(/\{t\}/g, String(totalCount)) + '" aria-label="' + _t('panel.stats.achProgress', 'Achievements progress') + '"><span class="stats-cd-fill" style="width:' + percent + '%;"></span></div>'
      + '</div>';

    // Empty state
    if (earnedCount === 0 && totalCount <= 0) {
      html += '<div class="stats-empty">'
        + '<div class="stats-empty-icon" aria-hidden="true">' + _achSvg('globe','🌍') + '</div>'
        + '<div class="stats-empty-title">' + _t('stats.panel.no.achievements', 'No achievements yet') + '</div>'
        + '<div class="stats-empty-desc">' + _t('panel.stats.noTripsDesc', 'Log your first trip to unlock achievements and see lifetime stats.') + '</div>'
        + '</div>';
    }

    // CTA
    html += S.buildOpenFullBtn('achievements-panel-open-full', _t('panel.stats.openFullAch', 'Open Achievements'), _achSvg('fullscreen','⛶'))
      + '</div>'; // end condensed

    // ── Full-only view ──
    html += '<div class="sheet-full-only"><div class="stats-manager">';

    var nPct = 0;
    var nLabel = '';
    if (nearest && earnedCount < totalCount) {
      var nb = nearest.badge;
      var nt = nearest.threshold;
      var nRemaining = nt.type === 'trips' ? Math.max(0, nt.target - stats.tripsCount) : Math.max(0, nt.target - stats.totalDistance);
      var moreUnit = nt.type === 'trips'
        ? (nRemaining === 1 ? _t('panel.stats.moreTrip', 'more trip') : _t('panel.stats.moreTrips', 'more trips'))
        : _t('panel.stats.moreKm', 'more km');
      nLabel = nRemaining + ' ' + moreUnit + ' ' + _t('panel.stats.toUnlock', 'to unlock') + ' ' + (nb.name || nb.id);
      nPct = Math.min(99, Math.round(nearest.progress * 100));
    }

    // ── Canonical hero: level ring + title + stat pills, with the ⋯ overflow
    // menu in a hero zone (mirrors the Stats panel). The pills surface the
    // earned / unlocked / categories / level numbers instead of the old
    // corner ⟳ icon + flat sub copy. ──
    html += '<div class="stats-hero-zone panel-hero-tint--yellow">'
      + '<div class="stats-hero stats-hero-v2 ach-hero-v2 panel-hero-tinted panel-hero-tint--yellow">'
      +   '<div class="stats-hero-ring-wrap">'
      +     '<div class="stats-progress-ring" data-count-pct="' + percent + '" style="background:conic-gradient(var(--accent,#06b6d4) 0% ' + percent + '%, rgba(255,255,255,0.06) ' + percent + '% 100%);" tabindex="0" role="img" aria-label="' + _t('panel.stats.achProgress', 'Achievements progress') + ' ' + percent + '%">'
      +       '<div class="stats-progress-inner"><div class="stats-progress-pct">' + percent + '%</div></div>'
      +     '</div>'
      +     '<div class="stats-ring-tip" role="tooltip" hidden>'
      +       '<div class="stats-ring-tip-head">' + _achSvg('chart','📊') + ' ' + _t('panel.stats.catBreakdown', 'By category') + '</div>'
      +       _buildRingTipRows(catMeta)
      +     '</div>'
      +   '</div>'
      +   '<div class="stats-hero-body">'
      +     '<h1 class="stats-title">' + _t('stats.panel.achievements.title', 'Achievements') + '</h1>'
      +     '<div class="stats-sub">' + earnedCount + ' ' + _t('panel.stats.of', 'of') + ' ' + totalCount + ' ' + _t('panel.stats.badges', 'badges') + '</div>'
      +     '<hr class="stats-hero-divider" aria-hidden="true">'
      +     '<div class="stats-hero-pills">'
      +       '<button type="button" class="stats-hero-stat stats-hs-green" data-ach-quick="earned" aria-pressed="' + _unlockedDefault + '" title="' + _t('panel.stats.filterEarned', 'Show unlocked badges only') + '">' + _achSvg('trophy','🏆') + ' <strong data-count-up="' + earnedCount + '">' + earnedCount + '</strong> ' + _t('panel.stats.pillEarned', 'Earned') + '</button>'
      // No Unlocked pill: the ring beside it already states the percentage,
      // and the hero printed 6% twice, 40px apart. The remaining pills either
      // filter (Earned) or jump (Categories); Level only reports.
      +       '<button type="button" class="stats-hero-stat stats-hs-purple" data-ach-quick="cats" title="' + _t('panel.stats.jumpCats', 'Jump to the category filter') + '">' + _achSvg('category','📋') + ' <strong>' + catMeta.list.length + '</strong> ' + _t('panel.stats.pillCats', 'Categories') + '</button>'
      +       (level ? '<span class="stats-hero-stat stats-hs-amber">' + _achSvg('medal','🏅') + ' <strong>' + _esc(level) + '</strong> ' + _t('panel.stats.pillLevel', 'Level') + '</span>' : '')
      +     '</div>'
      +     (nearest && earnedCount < totalCount
      ?       '<div class="stats-hero-next"><b>' + _achSvg('next','🔜') + ' ' + _t('panel.stats.nextAchievement', 'Next') + ':</b> ' + _esc(nLabel)
      +         '<span class="stats-hero-track"><span class="stats-hero-fill" style="width:' + nPct + '%;"></span></span></div>'
      :       '<div class="stats-hero-next stats-hero-next-max">' + _achSvg('trophy','🏆') + ' ' + _t('panel.stats.maxLevel', 'All achievements unlocked!') + '</div>')
      +   '</div>'
      // The ⋯ sits INSIDE the hero card, as its last flex child. As a sibling of
      // `.stats-hero` it matched no rule (the shared `.panel-hero-tinted >
      // .panel-overflow-wrap` contract only applies to a CHILD), so it fell back
      // to a plain relative block and landed outside the card, unaligned within
      // the zone. Inside, the primitive gives it `margin-left:auto` (far end of
      // the row) + `align-self:center` (vertically centred) — user request
      // 2026-12-06: "move this ⋯ (vertically center) and placed the very right".
      +   '<div class="panel-overflow-wrap" id="achievements-overflow-wrap">'
      +   '<button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="achievements-overflow-btn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="' + _t('panel.stats.moreOptions', 'More options') + '">⋯</button>'
      +   '<div class="panel-overflow-popover" id="achievements-overflow-popover" hidden>'
      +     '<div class="panel-overflow-section">'
      +       '<div class="panel-overflow-section-label">' + _t('panel.stats.badgeViewToggle', 'Badge view') + '</div>'
      +       '<div class="panel-overflow-row">'
      +         '<button type="button" class="panel-overflow-chk' + (viewMode === 'grid' ? ' active' : '') + '" data-view="grid" data-ach-view role="menuitemradio" aria-checked="' + (viewMode === 'grid' ? 'true' : 'false') + '">' + _achSvg('grid','▦') + ' ' + _t('panel.stats.gridView', 'Grid') + '</button>'
      +         '<button type="button" class="panel-overflow-chk' + (viewMode === 'list' ? ' active' : '') + '" data-view="list" data-ach-view role="menuitemradio" aria-checked="' + (viewMode === 'list' ? 'true' : 'false') + '">' + _achSvg('list','☰') + ' ' + _t('panel.stats.listView', 'List') + '</button>'
      +       '</div>'
      +     '</div>'
      +   '</div>'
      +   '</div>'
      + '</div>'
      + '</div>'
      + '</div>';

    // ── Search & View Toggle Toolbar ──
    html += '<div class="stats-toolbar panel-toolbar-canonical">'
      + '<div class="stats-search-wrap panel-search-canonical">'
      +   '<span class="stats-search-icon" aria-hidden="true">' + _achSvg('search','🔍') + '</span>'
      +   '<input class="stats-search-input" type="text" id="achievements-search" placeholder="' + _t('panel.stats.searchAch', 'Search achievements\u2026') + '" aria-label="' + _t('panel.stats.searchAch', 'Search achievements') + '">'
      +   '<button type="button" class="stats-search-clear" id="achievements-search-clear" hidden aria-label="' + _t('panel.stats.clearSearch', 'Clear search') + '">' + _achSvg('close','✕') + '</button>'
      + '</div>'
      + '</div>';

    // ── Category Filter Chips ──
    html += '<div class="stats-cat-chips" id="achievements-cat-chips" role="group" aria-label="' + _t('panel.stats.catFilter', 'Badge category filter') + '">'
      + '<button class="stats-cat-chip active" data-cat="all" type="button" aria-pressed="true">' + _achSvg('star','🌟') + ' ' + _t('panel.stats.all', 'All') + ' <span class="stats-cat-count">(' + catMeta.total + ')</span></button>';
    for (var ci = 0; ci < catMeta.list.length; ci++) {
      var cat = catMeta.list[ci];
      html += '<button class="stats-cat-chip" data-cat="' + cat.id + '" type="button" aria-pressed="false">' + (cat.svg || cat.emoji || '') + ' ' + cat.label + ' <span class="stats-cat-count">(' + cat.count + ')</span></button>';
    }
    html += '</div>';

    // Screen-reader announcement for filter results (aria-live, audit L5)
    html += '<div class="sr-only" role="status" aria-live="polite" id="achievements-live"></div>';

    // ── BADGE GRID VIEW ──
    html += '<div id="achievements-grid-view" style="' + (viewMode === 'grid' ? '' : 'display:none;') + '">';
    html += '<div class="stats-badge-grid">';
    for (var bi = 0; bi < badges.length; bi++) {
      var bd = badges[bi];
      var bName = _t('achievement.' + bd.id + '.name', bd.name || bd.id);
      var bDesc = _t('achievement.' + bd.id + '.desc', bd.desc || '');
      var cardCls = bd.earned ? 'stats-badge-card earned' : 'stats-badge-card locked';
      var statusCls = bd.earned ? 'stats-badge-status earned' : 'stats-badge-status locked';
      var statusText = bd.earned ? (_achSvg('check','✓') + ' ' + _t('panel.stats.unlocked', 'Unlocked')) : _t('panel.stats.locked', 'Locked');
      var catInfo = _catInfo(bd.cat);
      // The card's visible progress bar is invisible to a screen reader unless
      // the name says it: it heard "Century Club — Locked" over a card reading
      // 25 / 100 km (audit).
      var cardProg = bd.earned ? null : _badgeProgress(bd, stats);
      var cardAria = bName + ' \u2014 ' + (bd.earned ? _t('panel.stats.unlocked', 'Unlocked') : _t('panel.stats.locked', 'Locked'))
        + (cardProg ? ', ' + cardProg.cur + ' / ' + cardProg.target + ' ' + cardProg.unit : '');
      // A locked badge keeps its own emblem; the footer status already says
      // "Locked". Printing the same \u{1F512} on every locked card told the
      // user nothing about which badge they were looking at.
      html += '<div class="' + cardCls + '" style="animation-delay:' + ((bi * 25) % 300) + 'ms" data-badge-idx="' + bi + '" data-cat="' + (bd.cat || 'milestone') + '" data-earned="' + (bd.earned ? 'true' : 'false') + '" data-badge-name="' + _esc(bName) + '" data-badge-desc="' + _esc(bDesc) + '" role="button" tabindex="0" aria-label="' + _esc(cardAria) + '">'
        + '<div class="stats-badge-stage">'
        +   '<span class="stats-badge-cat-tag">' + _esc(catInfo.label) + '</span>'
        +   '<span class="stats-badge-emoji" aria-hidden="true">' + (bd.emoji || '\u{1F512}') + '</span>'
        + '</div>'
        + '<div class="stats-badge-body">'
        +   '<div class="stats-badge-name">' + _esc(bName) + '</div>'
        +   '<div class="stats-badge-desc">' + _esc(bDesc) + '</div>'
        +   (cardProg ? _badgeProgressHtml(cardProg) : '')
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
      // Sortable column headers (user request): every column sorts on click
      // (asc → desc → original order). The indicator span + aria-sort are
      // kept in sync by the mount-time sort wiring.
      + '<th class="stats-th-sortable" data-sort-key="badge" tabindex="0" aria-sort="none">' + _t('panel.stats.badge', 'Badge') + '<span class="stats-th-sort-ind" aria-hidden="true"></span></th>'
      + '<th class="stats-th-sortable" data-sort-key="category" tabindex="0" aria-sort="none">' + _t('panel.stats.category', 'Category') + '<span class="stats-th-sort-ind" aria-hidden="true"></span></th>'
      + '<th class="stats-th-sortable" data-sort-key="criteria" tabindex="0" aria-sort="none">' + _t('panel.stats.criteria', 'Criteria') + '<span class="stats-th-sort-ind" aria-hidden="true"></span></th>'
      + '<th class="stats-th-sortable" data-sort-key="status" tabindex="0" aria-sort="none">' + _t('panel.stats.status', 'Status') + '<span class="stats-th-sort-ind" aria-hidden="true"></span></th>'
      + '</tr></thead><tbody>';
    for (var li = 0; li < badges.length; li++) {
      var lbd = badges[li];
      var lstatusCls = lbd.earned ? 'stats-badge-status earned' : 'stats-badge-status locked';
      var lstatusText = lbd.earned ? (_achSvg('check','✓') + ' ' + _t('panel.stats.unlocked', 'Unlocked')) : _t('panel.stats.locked', 'Locked');
      // Grid parity for the LIST: a locked row keeps its own emblem (the status
      // cell already says Locked) and states its progress in the name, because
      // the list shows no progress bar at all.
      var lProg = lbd.earned ? null : _badgeProgress(lbd, stats);
      var lAria = (lbd.name || lbd.id) + ' \u2014 ' + (lbd.earned ? _t('panel.stats.unlocked', 'Unlocked') : _t('panel.stats.locked', 'Locked'))
        + (lProg ? ', ' + lProg.cur + ' / ' + lProg.target + ' ' + lProg.unit : '');
      html += '<tr class="stats-badge-list-row trip-item-clickable" data-badge-idx="' + li + '" data-cat="' + (lbd.cat || 'milestone') + '" data-badge-name="' + _esc(lbd.name || lbd.id) + '" data-badge-desc="' + _esc(lbd.desc || '') + '" role="button" tabindex="0" aria-label="' + _esc(lAria) + '">'
        + '<td><div class="stats-row-flex"><div class="stats-trip-icon">' + (lbd.emoji || '\u{1F512}') + '</div><div class="stats-trip-name">' + _esc(lbd.name || lbd.id) + '</div></div></td>'
        + '<td><span class="stats-badge-cat-tag">' + _esc(_catInfo(lbd.cat).label) + '</span></td>'
        + '<td><div class="stats-badge-desc">' + _esc(lbd.desc || '') + '</div></td>'
        + '<td><div class="' + lstatusCls + '">' + lstatusText + '</div></td>'
        + '</tr>';
    }
    html += '</tbody></table></div>'; // end list

    // Shared no-match state: filtering to zero used to leave a blank sheet
    // (only the sr-only status said anything). Toggled by filterBadges().
    html += '<div class="stats-empty stats-ach-no-match" id="achievements-no-match" hidden>'
      + '<div class="stats-empty-icon" aria-hidden="true">' + _achSvg('search','🔍') + '</div>'
      + '<div class="stats-empty-title">' + _t('panel.stats.noMatchTitle', 'No badges match') + '</div>'
      + '<div class="stats-empty-desc">' + _t('panel.stats.noMatchDesc', 'Clear the search or pick another category.') + '</div>'
      + '</div>';

    html += '</div></div>'; // end stats-manager / sheet-full-only
    return html;
  }

  /** Animate progress on mount (delight pass): the full-hero conic ring and
   *  the condensed mini-track both fill from 0 → target %. */
  function _runAchProgress(slotEl, percent) {
    var rings = slotEl.querySelectorAll('[data-count-pct]');
    // The condensed track no longer sits under a metrics row; query the
    // track itself so the fill animation still runs.
    var trackEl = slotEl.querySelector('.stats-cd-track .stats-cd-fill');
    if (!rings.length && !trackEl) return;
    var targets = [];
    for (var ri = 0; ri < rings.length; ri++) {
      targets.push({ ring: rings[ri], pct: rings[ri].querySelector('.stats-progress-pct') });
    }
    var reduced = false;
    try { reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}
    // Safe rAF — falls back to setTimeout in test sandboxes without rAF.
    var raf = (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function')
      ? window.requestAnimationFrame.bind(window)
      : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : function (fn) { return setTimeout(fn, 16); });
    var finalPct = Math.max(0, Math.min(100, percent || 0));
    function paint(val) {
      var v = Math.round(val);
      var grad = 'conic-gradient(var(--accent,#06b6d4) 0% ' + v + '%, rgba(255,255,255,0.06) ' + v + '% 100%)';
      for (var j = 0; j < targets.length; j++) {
        if (targets[j].ring) targets[j].ring.style.background = grad;
        if (targets[j].pct) targets[j].pct.textContent = v + '%';
      }
      if (trackEl) trackEl.style.width = v + '%';
    }
    if (reduced) { paint(finalPct); return; }
    var start = null;
    function frame(ts) {
      if (start === null) start = ts;
      var p = Math.min(1, (ts - start) / 700);
      var eased = 1 - Math.pow(1 - p, 3);
      paint(finalPct * eased);
      if (p < 1) raf(frame);
      else paint(finalPct);
    }
    raf(frame);
  }

  /** Celebration burst when an earned badge is opened — small colored
   *  particles launched from the badge card. Respects prefers-reduced-motion
   *  and degrades safely in test sandboxes (no rAF / rich DOM needed). */
  function _celebrateEarned(slotEl, cardEl, badgeObj) {
    if (!badgeObj || !badgeObj.earned) return;
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    } catch (_) {}
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    if (!slotEl || typeof slotEl.appendChild !== 'function') return;
    var host = document.createElement('div');
    host.className = 'ach-confetti';
    host.setAttribute('aria-hidden', 'true');
    var colors = ['#22d3ee', '#10b981', '#f59e0b', '#a78bfa', '#f472b6', '#38bdf8', '#facc15'];
    var n = 18;
    for (var i = 0; i < n; i++) {
      var p = document.createElement('span');
      p.className = 'ach-confetti-piece';
      p.style.setProperty('--c', colors[i % colors.length]);
      p.style.setProperty('--dx', (Math.random() * 200 - 100) + 'px');
      p.style.setProperty('--dy', (Math.random() * 130 + 50) + 'px');
      p.style.setProperty('--rot', (Math.random() * 720 - 360) + 'deg');
      p.style.setProperty('--delay', (Math.random() * 0.16).toFixed(2) + 's');
      host.appendChild(p);
    }
    var rect = null;
    try { rect = cardEl && typeof cardEl.getBoundingClientRect === 'function' ? cardEl.getBoundingClientRect() : null; } catch (_) {}
    if (rect) {
      var slotRect = typeof slotEl.getBoundingClientRect === 'function' ? slotEl.getBoundingClientRect() : null;
      // Launch from the badge's center relative to the slot
      var slotW = slotRect && slotRect.width ? slotRect.width : 0;
      var slotH = slotRect && slotRect.height ? slotRect.height : 0;
      host.style.left = (slotW ? ((rect.left + rect.width / 2) - (slotRect.left || 0)) : '') + 'px';
      host.style.top = (slotH ? ((rect.top + rect.height / 2) - (slotRect.top || 0)) : '') + 'px';
    }
    slotEl.appendChild(host);
    // Auto-clean after the fly animation finishes.
    setTimeout(function () {
      if (host && host.parentNode) host.parentNode.removeChild(host);
    }, 950);
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    // Tear down any overflow popover document listeners from a previous mount.
    if (typeof slotEl.__achOverflowCleanup === 'function') {
      slotEl.__achOverflowCleanup();
      slotEl.__achOverflowCleanup = null;
    }
    var badges = _readAchievements();
    slotEl.innerHTML = _buildHtml(props, badges);

    var earnedCount = 0;
    for (var eci = 0; eci < badges.length; eci++) { if (badges[eci].earned) earnedCount++; }
    var achPercent = badges.length > 0 ? Math.round((earnedCount / badges.length) * 100) : 0;
    _runAchProgress(slotEl, achPercent);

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

    // ── ⋯ overflow menu (canonical hero zone) — outside-click + Esc close,
    // torn down on remount/unmount via __achOverflowCleanup. ──
    var overflowWrap = slotEl.querySelector('#achievements-overflow-wrap');
    if (overflowWrap) {
      var ovBtn = slotEl.querySelector('#achievements-overflow-btn');
      var ovPopover = slotEl.querySelector('#achievements-overflow-popover');
      if (ovBtn && ovPopover) {
        function toggleAchPopover(forceOpen) {
          var open = (typeof forceOpen === 'boolean') ? forceOpen : ovPopover.hidden;
          ovPopover.hidden = !open;
          ovBtn.setAttribute('aria-expanded', String(!ovPopover.hidden));
        }
        _on(ovBtn, 'click', function (e) {
          e.stopPropagation();
          toggleAchPopover();
        });
        var closeAchPopover = function (e) {
          if (ovPopover.hidden) return;
          if (!overflowWrap.contains(e.target)) toggleAchPopover(false);
        };
        var achEscClose = function (e) {
          if (e.key === 'Escape' && !ovPopover.hidden) toggleAchPopover(false);
        };
        document.addEventListener('click', closeAchPopover);
        document.addEventListener('keydown', achEscClose);
        slotEl.__achOverflowCleanup = function () {
          document.removeEventListener('click', closeAchPopover);
          document.removeEventListener('keydown', achEscClose);
        };
      }
    }

    // Hero-ring hover/focus tooltip (earned-by-category breakdown)
    var achRing = slotEl.querySelector('.stats-progress-ring');
    var achRingTip = slotEl.querySelector('.stats-ring-tip');
    if (achRing && achRingTip) {
      function showAchRingTip() { achRingTip.hidden = false; }
      function hideAchRingTip() { achRingTip.hidden = true; }
      _on(achRing, 'mouseenter', showAchRingTip);
      _on(achRing, 'focus', showAchRingTip);
      _on(achRing, 'mouseleave', hideAchRingTip);
      _on(achRing, 'blur', hideAchRingTip);
    }

    // View picker (Grid / List) — the 3D Flow (cards) view was removed
    // (user request), so the ⋯ overflow menu now offers Grid and List as
    // .panel-overflow-chk[data-ach-view] items (canonical pattern, mirrors
    // CelestialOutlookPanel / SkytimePanel / HistoryPanel).
    var gridWrap = slotEl.querySelector('#achievements-grid-view');
    var listWrap = slotEl.querySelector('#achievements-list-view');

    // The only .panel-overflow-chk items in this panel are the two view
    // chips (Grid / List) in the ⋯ menu.
    var achViewChips = slotEl.querySelectorAll('.panel-overflow-chk');

    function applyAchView(v) {
      if (gridWrap) gridWrap.style.display = v === 'grid' ? '' : 'none';
      if (listWrap) listWrap.style.display = v === 'list' ? '' : 'none';
      for (var cki = 0; cki < achViewChips.length; cki++) {
        var isActive = achViewChips[cki].getAttribute('data-view') === v;
        achViewChips[cki].classList.toggle('active', isActive);
        achViewChips[cki].setAttribute('aria-checked', isActive ? 'true' : 'false');
      }
      try { window.localStorage.setItem('td_achievements_view', v); } catch (_) {}
    }

    _on(Array.prototype.slice.call(achViewChips), 'click', function (ev) {
      var view = ev.currentTarget && ev.currentTarget.getAttribute('data-view');
      if (view !== 'grid' && view !== 'list') return;
      applyAchView(view);
      // Close the popover after picking a view
      var popover = slotEl.querySelector('#achievements-overflow-popover');
      if (popover) popover.hidden = true;
      var ovBtnEl = slotEl.querySelector('#achievements-overflow-btn');
      if (ovBtnEl) ovBtnEl.setAttribute('aria-expanded', 'false');
    });

    var viewMode = 'grid';
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var saved = window.localStorage.getItem('td_achievements_view');
        // cards view removed → treat as grid
        if (saved === 'list' || saved === 'grid') viewMode = saved;
      }
    } catch (_) {}

    applyAchView(viewMode);

    // Search & Unlocked filter function
    var currentCat = 'all';
    var currentQuery = '';
    // Unlocked-only starts ON for new users (missing key) and restores the
    // persisted choice otherwise (user request 2026-11).
    var unlockedOnly = true;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var _savedUnlocked2 = window.localStorage.getItem('td_achievements_unlocked_only');
        if (_savedUnlocked2 === 'false') unlockedOnly = false;
        else if (_savedUnlocked2 === 'true') unlockedOnly = true;
      }
    } catch (_) {}

    function filterBadges() {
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
      cards.forEach(applyFilter);
      rows.forEach(applyFilter);

      // Announce the visible count for the ACTIVE view (aria-live, audit L5)
      var activeWrap = null;
      if (gridWrap && gridWrap.style.display !== 'none') activeWrap = gridWrap;
      else if (listWrap && listWrap.style.display !== 'none') activeWrap = listWrap;
      if (activeWrap) {
        var visEls = activeWrap.querySelectorAll('.stats-badge-card, .stats-badge-list-row');
        var shown = 0;
        for (var vi = 0; vi < visEls.length; vi++) { if (visEls[vi].style.display !== 'none') shown++; }
        var live = slotEl.querySelector('#achievements-live');
        if (live) {
          live.textContent = _t('panel.stats.badgesShown', '{n} of {m} badges shown')
            .replace(/\{n\}/g, String(shown)).replace(/\{m\}/g, String(visEls.length));
        }
        var noMatch = slotEl.querySelector('#achievements-no-match');
        if (noMatch) noMatch.hidden = shown > 0;
      }
    }

    // ONE door, one writer: the hero's Earned pill IS the unlocked-only
    // filter. The toolbar carried a second chip for the same state, so the
    // two could only ever repeat each other.
    var earnedQuick = slotEl.querySelector('[data-ach-quick="earned"]');
    function setUnlockedOnly(next) {
      unlockedOnly = next === true;
      if (earnedQuick) earnedQuick.setAttribute('aria-pressed', String(unlockedOnly));
      try { window.localStorage.setItem('td_achievements_unlocked_only', unlockedOnly ? 'true' : 'false'); } catch (_) {}
      filterBadges();
    }
    // Apply the restored default to the freshly-rendered chrome, then filter.
    setUnlockedOnly(unlockedOnly);
    if (earnedQuick) {
      _on(earnedQuick, 'click', function () { setUnlockedOnly(!unlockedOnly); });
    }
    // …and the Categories pill is a jump: it scrolls the chip row into view and
    // puts focus on it, which is what "Categories" promises.
    var catsQuick = slotEl.querySelector('[data-ach-quick="cats"]');
    if (catsQuick) {
      _on(catsQuick, 'click', function () {
        var chipRow = slotEl.querySelector('#achievements-cat-chips');
        if (!chipRow) return;
        if (typeof chipRow.scrollIntoView === 'function') {
          try { chipRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {}
        }
        var firstChip = typeof chipRow.querySelector === 'function' ? chipRow.querySelector('.stats-cat-chip') : null;
        if (firstChip && typeof firstChip.focus === 'function') { try { firstChip.focus(); } catch (_) {} }
      });
    }

    // Search input
    var searchInput = slotEl.querySelector('#achievements-search');
    var searchClear = slotEl.querySelector('#achievements-search-clear');
    function syncSearchClear() {
      if (!searchClear) return;
      if (searchInput && searchInput.value) searchClear.removeAttribute('hidden');
      else searchClear.setAttribute('hidden', '');
    }
    if (searchInput) {
      _on(searchInput, 'input', function () {
        currentQuery = searchInput.value.toLowerCase().trim();
        syncSearchClear();
        filterBadges();
      });
    }
    if (searchClear) {
      // A search box you cannot empty with one press is a box people retype
      // over: the ✕ appears only while there is a query, clears it and puts the
      // caret back where it was.
      _on(searchClear, 'click', function () {
        if (searchInput) searchInput.value = '';
        currentQuery = '';
        syncSearchClear();
        filterBadges();
        if (searchInput && typeof searchInput.focus === 'function') { try { searchInput.focus(); } catch (_) {} }
      });
    }

    // Category chips
    // A class selector, not a descendant one: the chips only exist inside this
    // panel's own row, and `#id .class` is the kind of compound query a mock or
    // a light DOM helper can answer with an empty list — which used to leave
    // the chips rendered but unwired.
    var catChips = slotEl.querySelectorAll('.stats-cat-chip');
    for (var cc = 0; cc < catChips.length; cc++) {
      (function (chip) {
        _on(chip, 'click', function () {
          catChips.forEach(function (c) {
            c.classList.remove('active');
            c.setAttribute('aria-pressed', 'false');
          });
          chip.classList.add('active');
          chip.setAttribute('aria-pressed', 'true');
          currentCat = chip.getAttribute('data-cat') || 'all';
          filterBadges();
        });
      })(catChips[cc]);
    }

    // Badge item clicks (grid cards & list rows)
    function onBadgeClick(idx, cardEl) {
      if (!isNaN(idx) && badges[idx]) {
        var opened = _openBadgeDetailSubpanel(badges[idx]);
        if (badges[idx].earned) _celebrateEarned(slotEl, cardEl, badges[idx]);
        // The detail subpanel IS the acknowledgement, so the "Badge selected:
        // …" toast only ran alongside it — saying the same thing twice. Keep
        // it as the fallback for hosts with no inspector bridge, where the tap
        // would otherwise do nothing visible.
        if (!opened && typeof window.globalShowToast === 'function') {
          var name = badges[idx].name || badges[idx].id;
          var toastText = _t('panel.stats.badgeSelected', 'Badge selected: {name}').replace(/\{name\}/g, name);
          window.globalShowToast('\u{1F3C6} ' + toastText, 'info');
        }
      }
    }

    var badgeCards = slotEl.querySelectorAll('.stats-badge-card');
    badgeCards.forEach(function (card, bc) {
      _on(card, 'click', function () {
        var idx = parseInt(card.getAttribute('data-badge-idx'), 10);
        onBadgeClick(idx, card);
      });
      _on(card, 'keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          var idx = parseInt(card.getAttribute('data-badge-idx'), 10);
          onBadgeClick(idx, card);
        }
      });
    });

    var badgeRows = slotEl.querySelectorAll('.stats-badge-list-row');
    badgeRows.forEach(function (row, br) {
      _on(row, 'click', function () {
        var idx = parseInt(row.getAttribute('data-badge-idx'), 10);
        onBadgeClick(idx, row);
      });
      _on(row, 'keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          var idx = parseInt(row.getAttribute('data-badge-idx'), 10);
          onBadgeClick(idx, row);
        }
      });
    });

    // ── List-table column sort (user request 2026-09) ────────────────
    // Any column header sorts the badge rows: first click asc, second desc,
    // third restores the original catalogue order. The Status column sorts
    // earned badges first (Unlocked before Locked) regardless of locale
    // text; other columns compare cell text case-insensitively.
    var listWrapForSort = slotEl.querySelector ? slotEl.querySelector('#achievements-list-view') : null;
    var sortThs = listWrapForSort ? listWrapForSort.querySelectorAll('[data-sort-key]') : [];
    if (sortThs.length) {
      var sortTbody = listWrapForSort.querySelector('tbody');
      var defaultRows = sortTbody ? Array.prototype.slice.call(sortTbody.querySelectorAll('tr')) : [];
      var sortState = null; // { key: string, dir: 1 | -1 }

      function achCellSortValue(row, colIdx) {
        // Prefer the canonical data attributes on the row (reliable text in
        // every DOM; the badge/category/criteria cells render nested divs).
        if (colIdx === 0) return String(row.getAttribute('data-badge-name') || '').trim().toLowerCase();
        if (colIdx === 1) return String(row.getAttribute('data-cat') || '').trim().toLowerCase();
        if (colIdx === 2) return String(row.getAttribute('data-badge-desc') || '').trim().toLowerCase();
        if (colIdx === 3) {
          // Status column: earned (Unlocked) sorts before locked.
          var cells = row.querySelectorAll ? row.querySelectorAll('td') : [];
          var st = cells[3] && cells[3].querySelector ? cells[3].querySelector('.stats-badge-status') : null;
          return (st && st.classList && st.classList.contains('earned')) ? '0' : '1';
        }
        return '';
      }

      function achSyncSortIndicators(activeTh) {
        for (var si = 0; si < sortThs.length; si++) {
          var thEl = sortThs[si];
          var ind = thEl.querySelector('.stats-th-sort-ind');
          var isActive = thEl === activeTh && sortState;
          if (ind) ind.textContent = isActive ? (sortState.dir === -1 ? ' ▲' : ' ▼') : '';
          thEl.setAttribute('aria-sort', isActive
            ? (sortState.dir === -1 ? 'descending' : 'ascending')
            : 'none');
        }
      }

      function achSortByTh(th) {
        if (!sortTbody) return;
        var key = th.getAttribute('data-sort-key') || '';
        var headRow = th.parentNode || th.parentElement;
        var colIdx = headRow ? Array.prototype.indexOf.call(headRow.children, th) : -1;
        if (colIdx < 0) return;
        if (sortState && sortState.key === key && sortState.dir === 1) {
          sortState.dir = -1;
        } else if (sortState && sortState.key === key && sortState.dir === -1) {
          // Third click: restore the original catalogue order.
          sortState = null;
          defaultRows.forEach(function (r) { r.remove(); sortTbody.appendChild(r); });
          achSyncSortIndicators(null);
          return;
        } else {
          sortState = { key: key, dir: 1 };
        }
        var sorted = Array.prototype.slice.call(sortTbody.querySelectorAll('tr')).sort(function (a, b) {
          var va = achCellSortValue(a, colIdx);
          var vb = achCellSortValue(b, colIdx);
          if (va < vb) return -1 * sortState.dir;
          if (va > vb) return 1 * sortState.dir;
          return 0;
        });
        // remove() + appendChild re-orders in BOTH the real DOM (appendChild
        // moves a detached node) and test mocks that lack move-on-append.
        sorted.forEach(function (r) { r.remove(); sortTbody.appendChild(r); });
        achSyncSortIndicators(th);
      }

      for (var sti = 0; sti < sortThs.length; sti++) {
        (function (th) {
          _on(th, 'click', function () { achSortByTh(th); });
          _on(th, 'keydown', function (ev) {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              achSortByTh(th);
            }
          });
        })(sortThs[sti]);
      }
    }

    slotEl._achievementsListeners = _listeners;
  }

  function unmount(slotEl) {
    if (!slotEl) return;
    if (typeof slotEl.__achOverflowCleanup === 'function') {
      slotEl.__achOverflowCleanup();
      slotEl.__achOverflowCleanup = null;
    }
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
