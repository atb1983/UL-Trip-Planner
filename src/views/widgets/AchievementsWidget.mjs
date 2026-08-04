/**
 * AchievementsWidget.mjs — dashboard Achievements widget.
 * ======================================================
 * Visual achievement progress with:
 *   - Conic donut progress
 *   - Tier badge
 *   - Badge grid (earned + locked)
 *   - Next unlock card with progress bar
 *
 * Mount contract:
 *   window.mountAchievementsWidget(slotEl, props)
 *   window.unmountAchievementsWidget(slotEl)
 *   window.refreshAchievementsWidget(slotEl, data)
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 * Tests: src/views/widgets/AchievementsWidget.tests.js
 */

  'use strict';

  var BADGE_META = (typeof window !== 'undefined' && window.__achBadgeMeta) || {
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

  var THRESHOLDS = (typeof window !== 'undefined' && window.__achThresholds) || {
    'first_trip':      { type: 'trips', target: 1  },
    'pathfinder':      { type: 'trips', target: 5  },
    'ten_trips':       { type: 'trips', target: 10 },
    'pioneer':         { type: 'trips', target: 25 },
    'hundred_km':      { type: 'km',   target: 100 },
    'five_hundred_km': { type: 'km',   target: 500 }
  };

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'en' || stored === 'es') return stored;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var lang = String(navigator.language).slice(0, 2).toLowerCase();
      if (lang === 'en' || lang === 'es') return lang;
    }
    return 'en';
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

  var ZERO_STATS = { tripsCount: 0, totalDistance: 0, totalElevation: 0 };

  function getStats() {
    if (typeof window === 'undefined') return ZERO_STATS;
    try {
      var repo = window.UserStatsRepository;
      if (repo && typeof repo.get === 'function') {
        var data = repo.get();
        if (data && typeof data === 'object') return data;
      }
    } catch (_) {}
    return ZERO_STATS;
  }

  function getBadges() {
    if (typeof window !== 'undefined' && window.AchievementRepository) {
      try {
        var badges = window.AchievementRepository.getAll();
        if (Array.isArray(badges) && badges.length > 0) {
          return badges.map(function (b) {
            if (b.name) return b;
            var meta = BADGE_META[b.id] || {};
            return { id: b.id, name: meta.name || b.id, emoji: meta.emoji || b.emoji || '🔒', desc: meta.desc || '', earned: b.earned, earnedAt: b.earnedAt };
          });
        }
      } catch (_) {}
    }
    var defaultIds = ['century_single','elevation_beast','first_trip','five_hundred_km','gear_minimalist','hundred_km','multi_day','night_owl','pathfinder','pioneer','social_butterfly','storm_watcher','summit_master','ten_trips','ul_pioneer','weather_warrior','year_round','legend'];
    return defaultIds.map(function (id) {
      var meta = BADGE_META[id] || {};
      return { id: id, name: meta.name || id, emoji: meta.emoji || '🔒', desc: meta.desc || '', earned: false, earnedAt: null };
    });
  }

  function findNearestUnlock(badges, stats) {
    if (!badges || !stats || stats.tripsCount === 0) return null;
    var best = null, bestProgress = -1;
    for (var i = 0; i < badges.length; i++) {
      var b = badges[i];
      if (b.earned) continue;
      var t = THRESHOLDS[b.id];
      if (!t) continue;
      var progress = 0;
      if (t.type === 'trips' && stats.tripsCount < t.target) {
        progress = stats.tripsCount / t.target;
      } else if (t.type === 'km' && stats.totalDistance < t.target) {
        progress = stats.totalDistance / t.target;
      }
      if (progress > bestProgress) {
        bestProgress = progress;
        best = { badge: b, threshold: t, progress: progress, statsTrips: stats.tripsCount, statsDist: stats.totalDistance };
      }
    }
    return best;
  }

  function buildHtml(data) {
    var locale = data.locale || 'en';
    var stats = data.stats || getStats();
    var badges = data.badges || getBadges();

    var earnedCount = 0;
    for (var i = 0; i < badges.length; i++) {
      if (badges[i].earned) earnedCount++;
    }
    var totalCount = badges.length || 12;
    var percent = totalCount > 0 ? Math.round((earnedCount / totalCount) * 100) : 0;

    var nearest = findNearestUnlock(badges, stats);

    var sortedBadges = badges.slice().sort(function (a, b) {
      function score(badge) {
        if (badge.earned) return -1;
        var t = THRESHOLDS[badge.id];
        if (!t) return 0;
        var progress = 0;
        if (t.type === 'trips') {
          progress = Math.min(stats.tripsCount / t.target, 0.999);
        } else if (t.type === 'km') {
          progress = Math.min(stats.totalDistance / t.target, 0.999);
        }
        return progress;
      }
      return score(b) - score(a);
    });

    var nearestHtml = '';
    if (nearest && earnedCount < totalCount) {
      var remaining = 0;
      if (nearest.threshold.type === 'trips') {
        remaining = Math.max(0, nearest.threshold.target - nearest.statsTrips);
      } else {
        remaining = Math.max(0, nearest.threshold.target - nearest.statsDist);
      }
      var label = remaining + ' ' + (nearest.threshold.type === 'trips'
        ? 'more trip' + (remaining !== 1 ? 's' : '')
        : 'more km') + ' to unlock';
      var pct = Math.min(99, Math.round(nearest.progress * 100));
      nearestHtml =
        '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;padding:10px 12px;margin:0 0 10px;">' +
          '<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">' +
            '<span style="font-size:12px;">🔜</span>' +
            '<span style="font-size:9px;font-weight:700;color:var(--warning,#fbbf24);text-transform:uppercase;letter-spacing:0.6px;">' + _t('stats.panel.next.achievement') + '</span>' +
          '</div>' +
          '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _esc(nearest.badge.name || nearest.badge.id) + '</div>' +
          '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin:1px 0 6px;">' + _esc(label) + '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<div style="flex:1;height:5px;border-radius:99px;background:rgba(255,255,255,0.08);overflow:hidden;">' +
              '<div style="height:100%;width:' + pct + '%;border-radius:99px;background:linear-gradient(90deg,var(--warning,#f59e0b),#fbbf24);transition:width 0.4s ease;"></div>' +
            '</div>' +
            '<span style="font-size:10px;font-weight:800;color:var(--warning,#fbbf24);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;">' + pct + '%</span>' +
          '</div>' +
        '</div>';
    } else if (stats.tripsCount === 0 && earnedCount === 0) {
      nearestHtml =
        '<div style="text-align:center;padding:8px 0 10px;">' +
          '<div style="font-size:28px;margin-bottom:6px;opacity:0.6;">🗺️</div>' +
          '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);margin-bottom:2px;">' + _t('stats.panel.no.achievements') + '</div>' +
          '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4;">' + _t('stats.panel.log.first') + '</div>' +
        '</div>';
    }

    var tier = stats.level || 'Trailblazer';
    var donutHtml =
      '<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">' +
        '<div style="width:48px;height:48px;flex-shrink:0;border-radius:50%;position:relative;' +
          'background:conic-gradient(var(--warning,#f59e0b) 0% ' + percent + '%, rgba(255,255,255,0.06) ' + percent + '% 100%);' +
          'display:flex;align-items:center;justify-content:center;">' +
          '<div style="width:36px;height:36px;border-radius:50%;background:var(--glass-strong,rgba(7,10,19,0.75));display:flex;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,0.04);">' +
            '<span style="font-size:10px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;">' + percent + '%</span>' +
          '</div>' +
        '</div>' +
        '<div style="flex:1;min-width:0;">' +
          '<div style="display:flex;align-items:center;gap:6px;">' +
            '<span style="font-size:12px;">🏆</span>' +
            '<span style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _esc(tier) + ' Tier</span>' +
          '</div>' +
          '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;">' + earnedCount + ' of ' + totalCount + ' ' + _t('stats.panel.badges.earned') + '</div>' +
        '</div>' +
      '</div>';

    var badgeGridHtml = '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;">';
    var displayCount = Math.min(sortedBadges.length, 6);
    for (var j = 0; j < displayCount; j++) {
      var b = sortedBadges[j];
      var meta2 = BADGE_META[b.id] || {};
      var earned = b.earned;
      var emoji = earned ? (meta2.emoji || b.emoji || '🏆') : '🔒';
      var bgColor = earned ? 'rgba(245,158,11,0.12)' : 'rgba(255,255,255,0.02)';
      var borderColor = earned ? 'rgba(245,158,11,0.3)' : 'rgba(255,255,255,0.05)';
      var labelColor = earned ? 'var(--text-primary,#f8fafc)' : 'var(--text-tertiary,#64748b)';
      badgeGridHtml +=
        '<div class="aw-badge-slot" role="button" tabindex="0" style="display:flex;flex-direction:column;align-items:center;gap:3px;padding:7px 4px;border-radius:8px;background:' + bgColor + ';border:1px solid ' + borderColor + ';" title="' + _esc(b.name || b.id) + '">' +
          '<span style="font-size:18px;line-height:1;">' + emoji + '</span>' +
          '<span style="font-size:7.5px;font-weight:700;color:' + labelColor + ';text-align:center;text-transform:uppercase;letter-spacing:0.3px;line-height:1.2;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + _esc((b.name || b.id).substring(0, 12)) + '</span>' +
        '</div>';
    }
    badgeGridHtml += '</div>';

    var headerHtml = window.BaseWidget.header('🏆', 'Achievements', null, {
      titleId: 'achievements-widget-title',
      metaHtml: '<span class="w-meta" style="display:inline-flex;align-items:center;gap:4px;background:linear-gradient(135deg,rgba(245,158,11,0.15),rgba(251,191,36,0.10));border:1px solid rgba(245,158,11,0.25);color:var(--warning,#fbbf24);padding:2px 8px;border-radius:999px;font-size:10px;font-weight:800;">' + earnedCount + '<span style="opacity:0.5;">/</span>' + totalCount + '</span>',
      i18nKey: 'widget.title.achievements'
    });

    // Mini-preview (collapsed state) — earned/total count + percent
    var miniHtml =
      '<div class="widget-mini-preview">' +
        '<span style="font-size:14px;" aria-hidden="true">🏆</span>' +
        '<span style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);">' + earnedCount + ' / ' + totalCount + ' badges</span>' +
        '<span style="margin-left:auto;font-size:12px;font-weight:800;color:var(--warning,#fbbf24);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;">' + percent + '%</span>' +
      '</div>';

    var bodyHtml =
      nearestHtml +
      '<div style="display:flex;gap:10px;">' +
        '<div style="flex:0 0 auto;">' + donutHtml + '</div>' +
        '<div style="flex:1;min-width:0;">' + badgeGridHtml + '</div>' +
      '</div>' +
      '<div style="margin-top:8px;padding:6px 0 2px;text-align:center;font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);letter-spacing:0.3px;border-top:1px solid rgba(255,255,255,0.04);">' +
        '' + _t('stats.panel.view.all') + ' <span style="font-size:7px;">↳</span>' +
      '</div>';

    return window.BaseWidget.container(headerHtml + miniHtml + bodyHtml, 'achievements-widget', { labelledBy: 'achievements-widget-title' });
  }

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    var out = rootHtml;
    out = out.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_match, tag, attrsBefore, key, attrsAfter, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
      }
    );
    return out;
  }

  function mountAchievementsWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var locale = props.locale || detectLocale();

    // Inject focus-visible + tooltip CSS once
    if (!slotEl.querySelector('#aw-styles')) {
      var awStyle = document.createElement('style');
      awStyle.id = 'aw-styles';
      awStyle.textContent =
        '.aw-badge-slot:focus-visible, .aw-gallery-item:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; border-radius:6px; }' +
        '.aw-chart-tooltip { position:fixed; pointer-events:none; padding:5px 9px; border-radius:6px; background:var(--glass-strong,rgba(7,10,19,0.92)); border:1px solid var(--border-mockup,rgba(255,255,255,0.10)); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); font-size:11px; font-weight:700; color:var(--text-primary,#f8fafc); white-space:nowrap; z-index:9999; opacity:0; transition:opacity 0.15s ease; }' +
        '.aw-chart-tooltip.visible { opacity:1; }';
      document.head.appendChild(awStyle);
    }

    var data = {};
    if (props.data) {
      data = props.data;
    } else {
      data.stats = props.stats || getStats();
      data.badges = props.badges || getBadges();
    }
    data.locale = locale;

    var html = buildHtml(data);
    slotEl.innerHTML = html;

    // Wire "View all achievements" button
    var viewAllBtn = slotEl.querySelector('.sp-view-all-btn');
    if (viewAllBtn) {
      viewAllBtn.addEventListener('click', function () {
        if (typeof window !== 'undefined' && window.globalRightInspector &&
            typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('stats');
        }
      });
    }
  }

  function unmountAchievementsWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshAchievementsWidget(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data) props.data = data;
    mountAchievementsWidget(slotEl, props);
  }

  if (typeof window !== 'undefined') {
    window.mountAchievementsWidget = mountAchievementsWidget;
    window.unmountAchievementsWidget = unmountAchievementsWidget;
    window.refreshAchievementsWidget = refreshAchievementsWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Achievements', {
        mount: mountAchievementsWidget,
        unmount: unmountAchievementsWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountAchievementsWidget, refreshAchievementsWidget, unmountAchievementsWidget };
