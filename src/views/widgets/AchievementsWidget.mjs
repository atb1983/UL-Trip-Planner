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
    + '.aw-ring-percent{font-family:Sora,sans-serif;font-size:19px;font-weight:900;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;}'
    + '.aw-ring-fraction{margin-top:5px;font-size:8px;font-weight:800;color:var(--text-tertiary,#64748b);letter-spacing:.4px;}'
    + '.aw-hero-copy{min-width:0;}'
    + '.aw-kicker{font-size:8px;font-weight:850;color:var(--warning,#fbbf24);letter-spacing:1px;text-transform:uppercase;}'
    + '.aw-tier{margin-top:4px;font-family:Sora,sans-serif;font-size:17px;font-weight:850;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    + '.aw-sub{margin-top:3px;font-size:10px;line-height:1.35;color:var(--text-secondary,#94a3b8);}'
    + '.aw-next{display:grid;grid-template-columns:30px minmax(0,1fr) auto;align-items:center;gap:8px;padding:8px 9px;border:1px solid rgba(245,158,11,.2);border-radius:10px;background:linear-gradient(135deg,rgba(245,158,11,.1),rgba(255,255,255,.025));}'
    + '.aw-next-icon{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;background:rgba(245,158,11,.14);font-size:17px;}'
    + '.aw-next-copy{min-width:0;}'
    + '.aw-next-label{font-size:8px;font-weight:850;color:var(--warning,#fbbf24);letter-spacing:.8px;text-transform:uppercase;}'
    + '.aw-next-name{margin-top:2px;font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    + '.aw-next-track{height:5px;margin-top:5px;border-radius:99px;background:rgba(255,255,255,.09);overflow:hidden;}'
    + '.aw-next-fill{height:100%;width:var(--aw-next-progress,0%);border-radius:inherit;background:linear-gradient(90deg,var(--warning,#f59e0b),#fbbf24);transform-origin:left;animation:awFillIn .9s cubic-bezier(.22,1,.36,1) .2s both;}'
    + '.aw-next-pct{font-family:Sora,sans-serif;font-size:11px;font-weight:900;color:var(--warning,#fbbf24);font-variant-numeric:tabular-nums;}'
    + '.aw-next--empty{grid-template-columns:30px minmax(0,1fr);border-color:rgba(6,182,212,.18);background:rgba(6,182,212,.05);}'
    + '.aw-next--empty .aw-next-label{color:var(--accent,#06b6d4);}'
    + '@keyframes awRingIn{from{opacity:0;transform:scale(.72) rotate(-35deg)}to{opacity:1;transform:scale(1) rotate(0)}}'
    + '@keyframes awFillIn{from{transform:scaleX(0)}to{transform:scaleX(1)}}'
    + '@media (max-width:360px){.aw-hero{grid-template-columns:72px minmax(0,1fr);gap:9px}.aw-ring{width:70px;height:70px}.aw-ring-percent{font-size:17px}.aw-next{grid-template-columns:28px minmax(0,1fr) auto}.aw-next-icon{width:28px;height:28px;font-size:15px}}'
    + '@media (prefers-reduced-motion:reduce){.aw-ring,.aw-next-fill{animation:none!important;transition:none!important}.aw-ring{transform:none!important}.aw-next-fill{transform:none;}}';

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
    var tierLabel = _t('panel.stats.level.' + String(tier).toLowerCase(), tier);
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
      nextHtml = '<div class="aw-next aw-next--empty" role="status"><span class="aw-next-icon" aria-hidden="true">🌍</span><div class="aw-next-copy"><div class="aw-next-label">' + _esc(_t('stats.panel.next.achievement', 'Next unlock')) + '</div><div class="aw-next-name">' + _esc(_t('stats.panel.log.first', 'Log your first trip to begin')) + '</div></div></div>';
    }

    var headerHtml = window.BaseWidget.header('🏆', 'Achievements', null, {
      titleId: 'achievements-widget-title',
      metaHtml: '<span class="w-meta aw-count">' + earnedCount + '<span aria-hidden="true">/</span>' + totalCount + '</span>',
      i18nKey: 'widget.title.achievements'
    });
    var miniHtml = '<div class="widget-mini-preview aw-mini"><span aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"></path><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"></path><path d="M6 4h12v7a6 6 0 0 1-12 0V4Z"></path><path d="M12 17v3"></path><path d="M8 20h8"></path></svg></span><span>' + earnedCount + ' / ' + totalCount + '</span><strong>' + percent + '%</strong></div>';
    var bodyHtml = '<div class="aw-compact">' +
      '<div class="aw-hero"><div class="aw-ring" style="--aw-progress:' + percent + '%" role="progressbar" aria-valuenow="' + percent + '" aria-valuemin="0" aria-valuemax="100" aria-label="' + _esc(_t('stats.panel.progress.earnedAria', '{percent}% achievements earned').replace('{percent}', percent)) + '"><div class="aw-ring-content"><span class="aw-ring-percent">' + percent + '%</span><span class="aw-ring-fraction">' + earnedCount + ' / ' + totalCount + '</span></div></div><div class="aw-hero-copy"><div class="aw-kicker">' + _esc(_t('stats.panel.overall.progress', 'Trail progress')) + '</div><div class="aw-tier">' + _esc(tierLabel) + '</div><div class="aw-sub">' + earnedCount + ' ' + _esc(_t('stats.panel.badges.earned', 'achievements earned')) + '</div></div></div>' +
      nextHtml +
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
