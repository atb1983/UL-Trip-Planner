/**
 * ' + _t('stats.panel.achievements.title') + 'FullWidget.mjs — Extended ' + _t('stats.panel.achievements.title') + ' inspector panel.
 * Visual reskin with clean layout.
 */
(function () {
  'use strict';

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

  function _t(key) {
    var dict = (typeof window !== 'undefined' && window.i18nDict) || {};
    var entry = dict[key];
    if (entry && typeof entry === 'object') {
      var loc = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
      return entry[loc] || entry.en || key;
    }
    return key;
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

  function buildHtml(badges) {
    var count = badges ? badges.length : 0;
    var earned = 0;
    var badgeGridHtml = '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:0 4px;">';

    for (var i = 0; i < count; i++) {
      var b = badges[i];
      if (!b.emoji || !b.name) {
        var meta = BADGE_META[b.id] || {};
        b.name = b.name || meta.name || b.id;
        b.emoji = b.emoji || meta.emoji || '🔒';
        b.desc = b.desc || meta.desc || '';
      }
      if (b.earned) earned++;

      var emoji = b.earned ? (b.emoji || '🏆') : '🔒';
      var bgColor = b.earned ? 'rgba(245,158,11,0.12)' : 'rgba(255,255,255,0.02)';
      var borderColor = b.earned ? 'rgba(245,158,11,0.3)' : 'rgba(255,255,255,0.05)';
      var labelColor = b.earned ? 'var(--text-primary,#f8fafc)' : 'var(--text-tertiary,#64748b)';

      badgeGridHtml +=
        '<div class="af-badge-slot" role="button" tabindex="0" style="display:flex;flex-direction:column;align-items:center;gap:3px;padding:8px 4px;border-radius:8px;background:' + bgColor + ';border:1px solid ' + borderColor + ';" title="' + _esc(b.desc || b.name) + '">' +
          '<span style="font-size:20px;line-height:1;">' + emoji + '</span>' +
          '<span style="font-size:7.5px;font-weight:700;color:' + labelColor + ';text-align:center;text-transform:uppercase;letter-spacing:0.3px;line-height:1.2;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + _esc((b.name || b.id).substring(0, 14)) + '</span>' +
        '</div>';
    }
    badgeGridHtml += '</div>';

    var totalCount = count || 1;
    var percent = totalCount > 0 ? Math.round((earned / totalCount) * 100) : 0;

    if (count === 0) {
      return '<div style="padding:40px 20px;text-align:center;">' +
        '<div style="font-size:40px;margin-bottom:10px;opacity:0.5;">🏆</div>' +
        '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:16px;color:var(--text-primary,#f8fafc);margin-bottom:4px;">' + _t('stats.panel.no.achievements') + '</div>' +
        '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.5;">' + _t('stats.panel.complete.trips') + '</div>' +
        '</div>';
    }

    return '<div style="position:relative;overflow:hidden;">' +
      '<div style="position:absolute;top:0;left:0;right:0;height:3px;background:linear-gradient(90deg,#f59e0b,#fbbf24,#f59e0b);opacity:0.9;"></div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;padding:14px 16px 0;margin-bottom:10px;">' +
        '<div style="display:flex;align-items:center;gap:8px;">' +
          '<span style="font-size:16px;">🏆</span>' +
          '<span style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);">' + _t('stats.panel.achievements.title') + '</span>' +
        '</div>' +
        '<span style="display:inline-flex;align-items:center;gap:4px;background:linear-gradient(135deg,rgba(245,158,11,0.15),rgba(251,191,36,0.10));border:1px solid rgba(245,158,11,0.25);color:var(--warning,#fbbf24);padding:2px 10px;border-radius:999px;font-size:10px;font-weight:800;">' +
          '<span data-bind="at-insp-achievements-earned">' + earned + '</span><span style="opacity:0.5;">/</span><span data-bind="at-insp-achievements-total">' + totalCount + '</span>' +
        '</span>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:14px;padding:0 16px 10px;">' +
        '<div style="width:48px;height:48px;flex-shrink:0;border-radius:50%;' +
          'background:conic-gradient(#f59e0b 0% ' + percent + '%, rgba(255,255,255,0.06) ' + percent + '% 100%);' +
          'display:flex;align-items:center;justify-content:center;">' +
          '<div style="width:36px;height:36px;border-radius:50%;background:var(--glass-strong,rgba(7,10,19,0.75));display:flex;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,0.04);">' +
            '<span style="font-size:10px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;">' + percent + '%</span>' +
          '</div>' +
        '</div>' +
        '<div style="flex:1;min-width:0;">' +
          '<div style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _t('stats.panel.overall.progress') + '</div>' +
          '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;"><span data-bind="at-insp-achievements-pct">' + percent + '%</span> ' + _t('stats.panel.complete') + ' — ' + earned + ' of ' + totalCount + ' badges earned</div>' +
        '</div>' +
      '</div>' +
      '<div style="padding:0 12px 16px;">' + badgeGridHtml + '</div>' +
    '</div>';
  }

  function mount' + _t('stats.panel.achievements.title') + 'Full(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var badges = null;
    try {
      if (typeof window !== 'undefined' && window.' + _t('stats.panel.achievements.title') + 'Service && typeof window.' + _t('stats.panel.achievements.title') + 'Service.list === 'function') {
        badges = window.' + _t('stats.panel.achievements.title') + 'Service.list();
      } else if (typeof window !== 'undefined' && window.AchievementRepository && typeof window.AchievementRepository.getAll === 'function') {
        badges = window.AchievementRepository.getAll();
      }
    } catch (_) {}

    if (!badges || !badges.length) {
      badges = [];
    }

    for (var i = 0; i < badges.length; i++) {
      var b = badges[i];
      var meta = BADGE_META[b.id] || {};
      b.name = b.name || meta.name || b.id;
      b.emoji = b.emoji || meta.emoji || '🔒';
      b.desc = b.desc || meta.desc || '';
    }

    slotEl.innerHTML = buildHtml(badges);
  }

  function unmount' + _t('stats.panel.achievements.title') + 'Full(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mount' + _t('stats.panel.achievements.title') + 'Full = mount' + _t('stats.panel.achievements.title') + 'Full;
    window.unmount' + _t('stats.panel.achievements.title') + 'Full = unmount' + _t('stats.panel.achievements.title') + 'Full;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('' + _t('stats.panel.achievements.title') + 'Full', { mount: mount' + _t('stats.panel.achievements.title') + 'Full, unmount: unmount' + _t('stats.panel.achievements.title') + 'Full });
    }
  }
})();
