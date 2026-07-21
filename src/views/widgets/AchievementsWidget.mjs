/**
 * AchievementsWidget.mjs — dashboard widget for achievement progress.
 * =====================================================================
 *
 * Single Responsibility: render a compact achievement progress panel on
 * the dashboard showing:
 *   - Conic progress donut (earned / total)
 *   - Nearest unlockable badge with progress bar
 *   - Top 4 badges (earned with emoji, locked with 🔒)
 *   - Click → opens StatsPanel in inspector
 *
 * Mount contract (SRP, mirrors DashboardView + sibling widgets):
 *   window.mountAchievementsWidget(slotEl, props) → fills slot.innerHTML
 *     props.data: override the badges + stats (for tests + manual injection)
 *       shape: { badges: [...], stats: { tripsCount, totalDistance, ... } }
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountAchievementsWidget(slotEl)        → clears slot
 *   window.refreshAchievementsWidget(slotEl, data)  → re-mounts with new data
 *
 * Service wiring (defensive):
 *   - window.AchievementRepository.getAll() → badges array
 *   - window.UserStatsRepository.get()      → stats object
 *
 * Conventions (mirrors DashboardView.mjs + sibling widgets + AGENTS.md):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - Auto-attaches to window at module init.
 *
 * Tests: src/views/widgets/AchievementsWidget.tests.js
 */

(function () {
  'use strict';

  // ─── Badge metadata (human-readable names/descs) ──────────────────────
  var BADGE_META = {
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

  // ─── Thresholds for nearest-unlock computation ──────────────────────
  var THRESHOLDS = {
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
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ─── Service accessors ────────────────────────────────────────────────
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
    // Fallback: empty badges from BADGE_RULES or static list
    var rules = (typeof window !== 'undefined' && window.AchievementRepository && window.AchievementRepository.BADGE_RULES) ? window.AchievementRepository.BADGE_RULES : null;
    var defaultIds = ['century_single','elevation_beast','first_trip','five_hundred_km','gear_minimalist','hundred_km','multi_day','night_owl','pathfinder','pioneer','social_butterfly','storm_watcher','summit_master','ten_trips','ul_pioneer','weather_warrior','year_round','legend'];
    var ids = rules ? rules.map(function (r) { return r.id; }) : defaultIds;
    return ids.map(function (id) {
      var meta = BADGE_META[id] || {};
      return { id: id, name: meta.name || id, emoji: meta.emoji || '🔒', desc: meta.desc || '', earned: false, earnedAt: null };
    });
  }

  // ─── Nearest unlock logic ──────────────────────────────────────────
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

  // ─── Build HTML ─────────────────────────────────────────────────────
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

    // Build the nearest-unlock HTML
    var nearestHtml = '';
    if (nearest && earnedCount < totalCount) {
      var remaining = 0;
      if (nearest.threshold.type === 'trips') {
        remaining = Math.max(0, nearest.threshold.target - nearest.statsTrips);
      } else {
        remaining = Math.max(0, nearest.threshold.target - nearest.statsDist);
      }
      var label = remaining + ' ' + (nearest.threshold.type === 'trips' ? 'more trip' + (remaining !== 1 ? 's' : '') : 'more km') + ' to unlock ' + (nearest.badge.name || nearest.badge.id);
      var pct = Math.min(99, Math.round(nearest.progress * 100));
      nearestHtml = '<div class="aw-nearest" style="background:rgba(6,182,212,0.08);border:1px solid rgba(6,182,212,0.2);border-radius:10px;padding:10px 14px;margin:0 0 10px;">'
        + '<div style="font-size:10px;font-weight:700;color:#67e8f9;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:3px;">🔜 Next Achievement</div>'
        + '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _esc(label) + '</div>'
        + '<div style="margin-top:5px;height:4px;border-radius:2px;background:rgba(255,255,255,0.08);overflow:hidden;">'
        +   '<div style="height:100%;width:' + pct + '%;border-radius:2px;background:linear-gradient(90deg,#06b6d4,#67e8f9);transition:width 0.4s;"></div>'
        + '</div>'
        + '</div>';
    } else if (stats.tripsCount === 0 && earnedCount === 0) {
      nearestHtml = '<div class="aw-empty" style="text-align:center;color:var(--text-secondary,#94a3b8);font-size:11px;padding:6px 0 10px;">'
        + '<div style="font-size:22px;margin-bottom:4px;">🗺️</div>'
        + '<div style="font-weight:700;color:var(--text-primary,#f8fafc);">Log your first trip to unlock achievements</div>'
        + '</div>';
    }

    // Badge mini-grid (top 4)
    var badgesHtml = '';
    for (var j = 0; j < Math.min(badges.length, 4); j++) {
      var b = badges[j];
      badgesHtml += '<div style="width:32px;height:32px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:15px;'
        + 'background:' + (b.earned ? 'rgba(245,158,11,0.15)' : 'rgba(255,255,255,0.03)') + ';'
        + 'border:1px solid ' + (b.earned ? 'rgba(245,158,11,0.3)' : 'rgba(255,255,255,0.06)') + ';'
        + '" title="' + _esc(b.name || b.id) + '">'
        + (b.earned ? (BADGE_META[b.id] ? BADGE_META[b.id].emoji : b.emoji) : '🔒')
        + '</div>';
    }

    return '<div class="widget achievements-widget" role="region" aria-labelledby="achievements-widget-title" '
      + 'style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));'
      + 'border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);'
      + 'cursor:pointer;transition:all 0.2s;" '
      + 'onclick="window.globalShowPanel && window.globalShowPanel(\'stats\')">'

      // Header
      + '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">'
      +   '<div style="display:flex;align-items:center;gap:8px;">'
      +     '<span aria-hidden="true" style="font-size:16px;">🏆</span>'
      +     '<span id="achievements-widget-title" style="color:var(--text-primary,#f8fafc);font-size:12px;font-weight:800;">Achievements</span>'
      +   '</div>'
      +   '<span style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);padding:2px 7px;border-radius:999px;">'
      +     earnedCount + '/' + totalCount + '</span>'
      + '</div>'

      // Nearest unlock or empty state
      + nearestHtml

      // Conic donut row
      + '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">'
      +   '<div style="width:44px;height:44px;flex-shrink:0;border-radius:50%;'
      +     'background:conic-gradient(var(--accent,#06b6d4) 0% ' + percent + '%, rgba(255,255,255,0.08) ' + percent + '% 100%);'
      +     'display:flex;align-items:center;justify-content:center;">'
      +     '<div style="width:34px;height:34px;border-radius:50%;background:#090a0f;display:flex;align-items:center;justify-content:center;">'
      +       '<span style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + percent + '%</span>'
      +     '</div>'
      +   '</div>'
      +   '<div style="flex:1;min-width:0;">'
      +     '<div style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">'
      +       (stats.level || 'Trailblazer') + ' Tier</div>'
      +     '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">'
      +       earnedCount + ' of ' + totalCount + ' unlocked</div>'
      +   '</div>'
      + '</div>'

      // Badge strip (wrapped in parens for correct ternary precedence)
      + (badgesHtml ? '<div style="display:flex;gap:6px;flex-wrap:wrap;">' + badgesHtml + '</div>' : '')

      // Footer hint
      + '<div style="margin-top:8px;font-size:9px;color:var(--text-tertiary,#64748b);text-align:center;">Click to view all achievements</div>'

      + '</div>';
  }

  // ─── i18n walker (flat-only, mirrors sibling widgets) ────────────────
  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    var out = rootHtml;
    out = out.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_match, tag, attrsBefore, key, attrsAfter, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
      }
    );
    return out;
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountAchievementsWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var locale = props.locale || detectLocale();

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

  // ─── Window-attachment ────────────────────────────────────────────────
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
})();
