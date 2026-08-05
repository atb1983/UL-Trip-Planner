/**
 * AchievementsWidget.mjs — dashboard Achievements widget.
 * ======================================================
 * Compact visual achievement progress with:
 *   - Animated conic progress ring
 *   - Tier and earned-count summary
 *   - Minimal next-unlock progress surface
 *   - Link to the full achievements inspector for badge details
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

  // AchievementRepository.getAll() returns the complete enriched row contract.
  // Presentation code must not maintain a second badge catalogue or thresholds.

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
          return badges.filter(function (b) {
            return b && typeof b === 'object';
          }).map(function (b) {
            if (b.name) return b;
            return b;
          });
        }
      } catch (_) {}
    }
    if (typeof window !== 'undefined' && window.AchievementRepository && typeof window.AchievementRepository.getDefinitions === 'function') {
      return window.AchievementRepository.getDefinitions();
    }
    return [];
  }

  function findNearestUnlock(badges, stats) {
    if (!badges || !stats) return null;
    var tripsCount = Number(stats.tripsCount);
    var totalDistance = Number(stats.totalDistance);
    if (!Number.isFinite(tripsCount) || tripsCount < 0) tripsCount = 0;
    if (!Number.isFinite(totalDistance) || totalDistance < 0) totalDistance = 0;
    if (tripsCount === 0 && totalDistance === 0) return null;
    var best = null, bestProgress = -1;
    for (var i = 0; i < badges.length; i++) {
      var b = badges[i];
      if (!b || typeof b !== 'object' || b.earned) continue;
      var t = b.threshold;
      if (!t) continue;
      var progress = 0;
      if (t.type === 'trips' && tripsCount < t.target) {
        progress = tripsCount / t.target;
      } else if (t.type === 'km' && totalDistance < t.target) {
        progress = totalDistance / t.target;
      }
      if (progress > bestProgress) {
        bestProgress = progress;
        best = { badge: b, threshold: t, progress: progress, statsTrips: tripsCount, statsDist: totalDistance };
      }
    }
    return best;
  }

  function buildHtmlLegacy(data) {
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
        var t = badge.threshold;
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
      var earned = b.earned;
      var emoji = earned ? (b.emoji || '🏆') : '🔒';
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

  function _t(key, fallback) {
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') return entry[detectLocale()] || entry.en || fallback || key;
    } catch (_) {}
    return fallback || key;
  }

  var ACHIEVEMENTS_CSS = ''
    + '.aw-compact{display:flex;flex-direction:column;gap:10px;padding:2px 0 0;}'
    + '.aw-hero{display:grid;grid-template-columns:86px minmax(0,1fr);align-items:center;gap:12px;padding:4px 2px 2px;}'
    + '.aw-ring{--aw-progress:0%;position:relative;width:82px;height:82px;display:flex;align-items:center;justify-content:center;border-radius:50%;background:conic-gradient(var(--warning,#f59e0b) 0 var(--aw-progress),rgba(255,255,255,.08) var(--aw-progress) 100%);filter:drop-shadow(0 0 12px rgba(245,158,11,.18));animation:awRingIn .8s cubic-bezier(.22,1,.36,1) both;}'
    + '.aw-ring::before{content:"";position:absolute;inset:7px;border-radius:50%;background:var(--glass-strong,rgba(7,10,19,.88));border:1px solid rgba(255,255,255,.06);}'
    + '.aw-ring::after{content:"";position:absolute;inset:3px;border-radius:50%;border:1px solid rgba(251,191,36,.18);}'
    + '.aw-ring-content{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;line-height:1;}'
    + '.aw-ring-percent{font-family:Outfit,sans-serif;font-size:19px;font-weight:900;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;}'
    + '.aw-ring-fraction{margin-top:5px;font-size:8px;font-weight:800;color:var(--text-tertiary,#64748b);letter-spacing:.4px;}'
    + '.aw-hero-copy{min-width:0;}'
    + '.aw-kicker{font-size:8px;font-weight:850;color:var(--warning,#fbbf24);letter-spacing:1px;text-transform:uppercase;}'
    + '.aw-tier{margin-top:4px;font-family:Outfit,sans-serif;font-size:17px;font-weight:850;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    + '.aw-sub{margin-top:3px;font-size:10px;line-height:1.35;color:var(--text-secondary,#94a3b8);}'
    + '.aw-next{display:grid;grid-template-columns:30px minmax(0,1fr) auto;align-items:center;gap:8px;padding:8px 9px;border:1px solid rgba(245,158,11,.2);border-radius:10px;background:linear-gradient(135deg,rgba(245,158,11,.1),rgba(255,255,255,.025));}'
    + '.aw-next-icon{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;background:rgba(245,158,11,.14);font-size:17px;}'
    + '.aw-next-copy{min-width:0;}'
    + '.aw-next-label{font-size:8px;font-weight:850;color:var(--warning,#fbbf24);letter-spacing:.8px;text-transform:uppercase;}'
    + '.aw-next-name{margin-top:2px;font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    + '.aw-next-track{height:5px;margin-top:5px;border-radius:99px;background:rgba(255,255,255,.09);overflow:hidden;}'
    + '.aw-next-fill{height:100%;width:var(--aw-next-progress,0%);border-radius:inherit;background:linear-gradient(90deg,var(--warning,#f59e0b),#fbbf24);transform-origin:left;animation:awFillIn .9s cubic-bezier(.22,1,.36,1) .2s both;}'
    + '.aw-next-pct{font-family:Outfit,sans-serif;font-size:11px;font-weight:900;color:var(--warning,#fbbf24);font-variant-numeric:tabular-nums;}'
    + '.aw-next--empty{grid-template-columns:30px minmax(0,1fr);border-color:rgba(6,182,212,.18);background:rgba(6,182,212,.05);}'
    + '.aw-next--empty .aw-next-label{color:var(--accent,#06b6d4);}'
    + '.aw-open{display:inline-flex;align-items:center;justify-content:center;align-self:center;min-height:40px;width:auto;margin:0;padding:7px 12px;border:1px solid rgba(255,255,255,.1);border-radius:8px;background:rgba(255,255,255,.035);color:var(--text-secondary,#94a3b8);font:800 9px/1 Inter,system-ui,sans-serif;cursor:pointer;transition:background .15s ease,color .15s ease,border-color .15s ease,transform .15s ease;}'
    + '.aw-open:hover{color:var(--text-primary,#f8fafc);background:rgba(245,158,11,.1);border-color:rgba(245,158,11,.3);transform:translateY(-1px);}'
    + '.aw-open:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '@keyframes awRingIn{from{opacity:0;transform:scale(.72) rotate(-35deg)}to{opacity:1;transform:scale(1) rotate(0)}}'
    + '@keyframes awFillIn{from{transform:scaleX(0)}to{transform:scaleX(1)}}'
    + '@media (max-width:360px){.aw-hero{grid-template-columns:72px minmax(0,1fr);gap:9px}.aw-ring{width:70px;height:70px}.aw-ring-percent{font-size:17px}.aw-next{grid-template-columns:28px minmax(0,1fr) auto}.aw-next-icon{width:28px;height:28px;font-size:15px}.aw-open{width:100%;}}'
    + '@media (prefers-reduced-motion:reduce){.aw-ring,.aw-next-fill,.aw-open{animation:none!important;transition:none!important}.aw-ring{transform:none!important}.aw-next-fill{transform:none;}}';

  function buildHtml(data) {
    data = data || {};
    var stats = data.stats && typeof data.stats === 'object' ? data.stats : getStats();
    var badges = Array.isArray(data.badges) ? data.badges.filter(function (b) {
      return b && typeof b === 'object';
    }) : getBadges();
    var earnedCount = 0;
    for (var i = 0; i < badges.length; i++) if (badges[i] && badges[i].earned) earnedCount++;
    var totalCount = badges.length || 12;
    var percent = totalCount > 0 ? Math.round((earnedCount / totalCount) * 100) : 0;
    percent = Math.max(0, Math.min(100, percent));
    var nearest = findNearestUnlock(badges, stats);
    var tier = stats.level || 'Trailblazer';
    var nextHtml = '';

    if (nearest && earnedCount < totalCount) {
      var nextPct = Math.max(0, Math.min(99, Math.round(Number(nearest.progress) * 100)));
      var nextName = nearest.badge.name || nearest.badge.id;
      nextHtml = '<div class="aw-next" style="--aw-next-progress:' + nextPct + '%" role="group" aria-label="' + _esc(_t('stats.panel.next.achievement', 'Next achievement') + ': ' + nextName + ' — ' + nextPct + '%') + '">' +
        '<span class="aw-next-icon" aria-hidden="true">' + (nearest.badge.emoji || '🏆') + '</span>' +
        '<div class="aw-next-copy"><div class="aw-next-label">' + _esc(_t('stats.panel.next.achievement', 'Next unlock')) + '</div>' +
        '<div class="aw-next-name">' + _esc(nextName) + '</div><div class="aw-next-track" role="progressbar" aria-valuenow="' + nextPct + '" aria-valuemin="0" aria-valuemax="100" aria-label="' + _esc(_t('stats.panel.progress.nextAria', '{percent}% progress').replace('{percent}', nextPct)) + '"><div class="aw-next-fill"></div></div></div>' +
        '<span class="aw-next-pct">' + nextPct + '%</span></div>';
    } else if (earnedCount >= totalCount && totalCount > 0) {
      nextHtml = '<div class="aw-next aw-next--empty" role="status"><span class="aw-next-icon" aria-hidden="true">✨</span><div class="aw-next-copy"><div class="aw-next-label">' + _esc(_t('stats.panel.complete', 'Complete')) + '</div><div class="aw-next-name">' + _esc(_t('stats.panel.all.achievements', 'All achievements earned')) + '</div></div></div>';
    } else {
      nextHtml = '<div class="aw-next aw-next--empty" role="status"><span class="aw-next-icon" aria-hidden="true">🗺️</span><div class="aw-next-copy"><div class="aw-next-label">' + _esc(_t('stats.panel.next.achievement', 'Next unlock')) + '</div><div class="aw-next-name">' + _esc(_t('stats.panel.log.first', 'Log your first trip to begin')) + '</div></div></div>';
    }

    var headerHtml = window.BaseWidget.header('🏆', 'Achievements', null, {
      titleId: 'achievements-widget-title',
      metaHtml: '<span class="w-meta aw-count">' + earnedCount + '<span aria-hidden="true">/</span>' + totalCount + '</span>',
      i18nKey: 'widget.title.achievements'
    });
    var miniHtml = '<div class="widget-mini-preview aw-mini"><span aria-hidden="true">🏆</span><span>' + earnedCount + ' / ' + totalCount + '</span><strong>' + percent + '%</strong></div>';
    var bodyHtml = '<div class="aw-compact">' +
      '<div class="aw-hero"><div class="aw-ring" style="--aw-progress:' + percent + '%" role="progressbar" aria-valuenow="' + percent + '" aria-valuemin="0" aria-valuemax="100" aria-label="' + _esc(_t('stats.panel.progress.earnedAria', '{percent}% achievements earned').replace('{percent}', percent)) + '"><div class="aw-ring-content"><span class="aw-ring-percent">' + percent + '%</span><span class="aw-ring-fraction">' + earnedCount + ' / ' + totalCount + '</span></div></div><div class="aw-hero-copy"><div class="aw-kicker">' + _esc(_t('stats.panel.overall.progress', 'Trail progress')) + '</div><div class="aw-tier">' + _esc(tier) + '</div><div class="aw-sub">' + earnedCount + ' ' + _esc(_t('stats.panel.badges.earned', 'achievements earned')) + '</div></div></div>' +
      nextHtml +
      '<button type="button" class="aw-open sp-view-all-btn">' + _esc(_t('stats.panel.view.all', 'View all achievements')) + ' <span aria-hidden="true">↗</span></button>' +
      '</div>';
    return '<style>' + ACHIEVEMENTS_CSS + '</style>' + window.BaseWidget.container(headerHtml + miniHtml + bodyHtml, 'achievements-widget', { labelledBy: 'achievements-widget-title' });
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
          // Lifetime Metrics split (2026-08): achievements own a dedicated
          // inspector panel (AchievementsPanel), not the stats panel.
          window.globalRightInspector.mountPanel('achievements');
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
