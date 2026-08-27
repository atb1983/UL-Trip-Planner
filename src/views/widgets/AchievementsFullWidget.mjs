/**
 * AchievementsFullWidget.mjs — Extended Achievements inspector panel.
 * Shows searchable, filterable badge grid with progress ring, next-unlock
 * tracker, and detail subpanel on badge click.
 */

  'use strict';

  // AchievementRepository.getAll()/getDefinitions() returns the complete
  // enriched badge row. Keep this view free of a second metadata catalogue.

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

  function _readStats() {
    if (typeof window === 'undefined' || !window.UserStatsRepository) return { tripsCount: 0, totalDistance: 0, level: 'Trailblazer' };
    try {
      var data = window.UserStatsRepository.get();
      if (data && typeof data === 'object') return data;
    } catch (_) {}
    return { tripsCount: 0, totalDistance: 0, level: 'Trailblazer' };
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
        best = { badge: b, threshold: t, progress: progress };
      }
    }
    return best;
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

  function buildHtml(badges, stats, nearest) {
    var count = badges ? badges.length : 0;
    var earned = 0;
    for (var i = 0; i < count; i++) {
      if (badges[i] && badges[i].earned) earned++;
    }
    var totalCount = count || 1;
    var percent = totalCount > 0 ? Math.round((earned / totalCount) * 100) : 0;
    percent = Math.max(0, Math.min(100, percent));
    var level = (stats && stats.level) ? stats.level : 'Trailblazer';
    var catMeta = _buildCatMeta(badges);

    var nearestHtml = '';
    if (nearest && earned < totalCount) {
      var nb = nearest.badge;
      var nt = nearest.threshold;
      var nRemaining = nt.type === 'trips' ? Math.max(0, nt.target - (stats.tripsCount || 0)) : Math.max(0, nt.target - (stats.totalDistance || 0));
      var nPct = Math.min(99, Math.round(nearest.progress * 100));
      nearestHtml = '<div class="af-next-unlock" style="display:flex;align-items:center;gap:10px;padding:10px 12px;margin:0 12px 10px;border:1px solid rgba(245,158,11,0.2);border-radius:10px;background:linear-gradient(135deg,rgba(245,158,11,0.1),rgba(255,255,255,0.02));">'
        + '<span style="font-size:22px;flex-shrink:0;">' + (nb.emoji || '🏆') + '</span>'
        + '<div style="flex:1;min-width:0;">'
        + '<div style="font-size:9px;font-weight:800;color:var(--warning,#fbbf24);letter-spacing:0.6px;text-transform:uppercase;">' + _t('panel.stats.nextAchievement', 'Next') + '</div>'
        + '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(nb.name || nb.id) + '</div>'
        + '<div style="display:flex;align-items:center;gap:8px;margin-top:4px;">'
        + '<div style="flex:1;height:5px;border-radius:99px;background:rgba(255,255,255,0.08);overflow:hidden;">'
        + '<div style="height:100%;width:' + nPct + '%;border-radius:99px;background:linear-gradient(90deg,var(--warning,#f59e0b),#fbbf24);"></div>'
        + '</div>'
        + '<span style="font-size:10px;font-weight:800;color:var(--warning,#fbbf24);font-variant-numeric:tabular-nums;">' + nPct + '%</span>'
        + '</div>'
        + '</div>'
        + '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;">' + nRemaining + ' ' + (nt.type === 'trips' ? _t('panel.stats.moreTrips', 'more trip(s)') : _t('panel.stats.moreKm', 'more km')) + '</div>'
        + '</div>';
    } else if (earned >= totalCount && totalCount > 0) {
      nearestHtml = '<div class="af-next-unlock" style="padding:10px 12px;margin:0 12px 10px;border:1px solid rgba(16,185,129,0.2);border-radius:10px;background:linear-gradient(135deg,rgba(16,185,129,0.1),rgba(255,255,255,0.02));text-align:center;">'
        + '<span style="font-size:18px;">✨</span>'
        + '<div style="font-size:12px;font-weight:800;color:var(--success,#10b981);margin-top:2px;">' + _t('panel.stats.maxLevel', 'All achievements unlocked!') + '</div>'
        + '</div>';
    }

    var toolbar = '<div class="af-toolbar" style="display:flex;align-items:center;gap:8px;padding:0 12px 8px;flex-wrap:wrap;">'
      + '<span style="position:relative;flex:1 1 140px;min-width:120px;">'
      + '<span style="position:absolute;left:10px;top:50%;transform:translateY(-50%);font-size:12px;opacity:0.6;">🔍</span>'
      + '<input type="text" id="af-search" placeholder="' + _t('panel.stats.searchAch', 'Search achievements\u2026') + '" aria-label="' + _t('panel.stats.searchAch', 'Search achievements') + '" style="width:100%;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:6px 10px 6px 28px;font-size:12px;color:var(--text-primary,#f8fafc);outline:none;">'
      + '</span>'
      + '<div class="af-view-toggle" style="display:flex;gap:4px;">'
      + '<button class="af-view-chip active" data-view="grid" type="button" style="cursor:pointer;border:1px solid rgba(255,255,255,0.08);border-radius:6px;padding:4px 10px;font-size:11px;font-weight:700;background:rgba(255,255,255,0.05);color:var(--text-primary,#f8fafc);">▦ Grid</button>'
      + '<button class="af-view-chip" data-view="list" type="button" style="cursor:pointer;border:1px solid rgba(255,255,255,0.08);border-radius:6px;padding:4px 10px;font-size:11px;font-weight:700;background:transparent;color:var(--text-secondary,#94a3b8);">☰ List</button>'
      + '</div>'
      + '</div>';

    var filterHtml = '<div class="af-cat-chips" style="display:flex;gap:6px;padding:0 12px 8px;overflow-x:auto;">'
      + '<button class="af-cat-chip active" data-cat="all" type="button" style="cursor:pointer;border:1px solid rgba(255,255,255,0.08);border-radius:999px;padding:3px 10px;font-size:10px;font-weight:700;background:rgba(255,255,255,0.05);color:var(--text-primary,#f8fafc);white-space:nowrap;">\u{1F31F} ' + _t('panel.stats.all', 'All') + ' <span style="opacity:0.6;">(' + catMeta.total + ')</span></button>';
    for (var ci = 0; ci < catMeta.list.length; ci++) {
      var cat = catMeta.list[ci];
      filterHtml += '<button class="af-cat-chip" data-cat="' + cat.id + '" type="button" style="cursor:pointer;border:1px solid rgba(255,255,255,0.08);border-radius:999px;padding:3px 10px;font-size:10px;font-weight:700;background:transparent;color:var(--text-secondary,#94a3b8);white-space:nowrap;">' + cat.emoji + ' ' + cat.label + ' <span style="opacity:0.6;">(' + cat.count + ')</span></button>';
    }
    filterHtml += '</div>';

    var gridHtml = '<div class="af-grid" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:0 12px 16px;">';
    for (var gi = 0; gi < count; gi++) {
      var gb = badges[gi];
      var gEarned = !!gb.earned;
      gridHtml += '<div class="af-badge-slot" data-badge-idx="' + gi + '" data-cat="' + (gb.cat || 'milestone') + '" data-badge-name="' + _esc(gb.name || gb.id) + '" data-badge-desc="' + _esc(gb.desc || '') + '" role="button" tabindex="0" style="display:flex;flex-direction:column;align-items:center;gap:3px;padding:10px 4px;border-radius:8px;background:' + (gEarned ? 'rgba(245,158,11,0.12)' : 'rgba(255,255,255,0.02)') + ';border:1px solid ' + (gEarned ? 'rgba(245,158,11,0.3)' : 'rgba(255,255,255,0.05)') + ';">'
        + '<span style="font-size:20px;line-height:1;">' + (gEarned ? (gb.emoji || '🏆') : '🔒') + '</span>'
        + '<span style="font-size:7.5px;font-weight:700;color:' + (gEarned ? 'var(--text-primary,#f8fafc)' : 'var(--text-tertiary,#64748b)') + ';text-align:center;text-transform:uppercase;letter-spacing:0.3px;line-height:1.2;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + _esc((gb.name || gb.id).substring(0, 14)) + '</span>'
        + '</div>';
    }
    gridHtml += '</div>';

    var listHtml = '<div class="af-list" style="display:none;padding:0 12px 16px;">';
    listHtml += '<table style="width:100%;border-collapse:collapse;">'
      + '<thead><tr>'
      + '<th style="text-align:left;font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);padding:6px 4px;border-bottom:1px solid rgba(255,255,255,0.06);">' + _t('panel.stats.badge', 'Badge') + '</th>'
      + '<th style="text-align:left;font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);padding:6px 4px;border-bottom:1px solid rgba(255,255,255,0.06);">' + _t('panel.stats.category', 'Category') + '</th>'
      + '<th style="text-align:left;font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);padding:6px 4px;border-bottom:1px solid rgba(255,255,255,0.06);">' + _t('panel.stats.criteria', 'Criteria') + '</th>'
      + '<th style="text-align:left;font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);padding:6px 4px;border-bottom:1px solid rgba(255,255,255,0.06);">' + _t('panel.stats.status', 'Status') + '</th>'
      + '</tr></thead><tbody>';
    for (var li = 0; li < count; li++) {
      var lb = badges[li];
      var lEarned = !!lb.earned;
      listHtml += '<tr class="af-list-row" data-badge-idx="' + li + '" data-cat="' + (lb.cat || 'milestone') + '" data-badge-name="' + _esc(lb.name || lb.id) + '" data-badge-desc="' + _esc(lb.desc || '') + '" role="button" tabindex="0" style="cursor:pointer;border-bottom:1px solid rgba(255,255,255,0.04);">'
        + '<td style="padding:8px 4px;font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);">' + (lEarned ? (lb.emoji || '🏆') : '🔒') + ' ' + _esc(lb.name || lb.id) + '</td>'
        + '<td style="padding:8px 4px;font-size:11px;color:var(--text-secondary,#94a3b8);">' + _esc((lb.cat || 'milestone').toUpperCase()) + '</td>'
        + '<td style="padding:8px 4px;font-size:11px;color:var(--text-secondary,#94a3b8);max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + _esc(lb.desc || '') + '</td>'
        + '<td style="padding:8px 4px;font-size:11px;font-weight:700;color:' + (lEarned ? 'var(--success,#10b981)' : 'var(--critical,#ef4444)') + ';">' + (lEarned ? '\u2713 ' + _t('panel.stats.unlocked', 'Unlocked') : '\u{1F512} ' + _t('panel.stats.locked', 'Locked')) + '</td>'
        + '</tr>';
    }
    listHtml += '</tbody></table></div>';

    var emptyHtml = '';
    if (count === 0) {
      emptyHtml = '<div style="padding:40px 20px;text-align:center;">'
        + '<div style="font-size:40px;margin-bottom:10px;opacity:0.5;">🏆</div>'
        + '<div style="font-family:\'Sora\',sans-serif;font-weight:800;font-size:16px;color:var(--text-primary,#f8fafc);margin-bottom:4px;">' + _t('stats.panel.no.achievements') + '</div>'
        + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.5;">' + _t('stats.panel.complete.trips') + '</div>'
        + '</div>';
    }

    return '<div style="position:relative;overflow:hidden;">'
      + '<div style="position:absolute;top:0;left:0;right:0;height:3px;background:linear-gradient(90deg,var(--warning,#f59e0b),#fbbf24,var(--warning,#f59e0b));opacity:0.9;"></div>'
      + '<div style="display:flex;align-items:center;justify-content:space-between;padding:14px 16px 0;margin-bottom:6px;">'
      + '<div style="display:flex;align-items:center;gap:8px;">'
      + '<span style="font-size:16px;">🏆</span>'
      + '<span style="font-family:\'Sora\',sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);">' + _t('stats.panel.achievements.title') + '</span>'
      + '</div>'
      + '<span style="display:inline-flex;align-items:center;gap:4px;background:linear-gradient(135deg,rgba(245,158,11,0.15),rgba(251,191,36,0.10));border:1px solid rgba(245,158,11,0.25);color:var(--warning,#fbbf24);padding:2px 10px;border-radius:999px;font-size:10px;font-weight:800;">'
      + '<span data-bind="at-insp-achievements-earned">' + earned + '</span><span style="opacity:0.5;">/</span><span data-bind="at-insp-achievements-total">' + totalCount + '</span>'
      + '</span>'
      + '</div>'
      + nearestHtml
      + toolbar
      + filterHtml
      + (count === 0 ? emptyHtml : (gridHtml + listHtml))
      + '</div>';
  }

  function mountAchievementsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var badges = null;
    try {
      if (typeof window !== 'undefined' && window.AchievementRepository && typeof window.AchievementRepository.getAll === 'function') {
        badges = window.AchievementRepository.getAll();
      }
    } catch (_) {}

    if (!badges || !badges.length) {
      badges = (window.AchievementRepository && typeof window.AchievementRepository.getDefinitions === 'function')
        ? window.AchievementRepository.getDefinitions() : [];
    }

    var stats = _readStats();
    var nearest = _findNearestUnlock(badges, stats);
    slotEl.innerHTML = buildHtml(badges, stats, nearest);

    var _listeners = [];

    function _on(els, type, fn) {
      (Array.isArray(els) ? els : [els]).forEach(function (el) {
        if (!el) return;
        el.addEventListener(type, fn);
        _listeners.push({ el: el, type: type, fn: fn });
      });
    }

    function _openDetail(idx) {
      if (!isNaN(idx) && badges[idx]) {
        if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
          window.globalRightInspector.openSubPanel('badge-detail', { title: badges[idx].name || badges[idx].id, icon: badges[idx].emoji || '🏆', props: { badge: badges[idx] } });
        }
      }
    }

    // Badge grid clicks
    var gridSlots = slotEl.querySelectorAll('.af-badge-slot');
    gridSlots.forEach(function (slot, si) {
      _on(slot, 'click', function () {
        var idx = parseInt(slot.getAttribute('data-badge-idx'), 10);
        _openDetail(idx);
      });
      _on(slot, 'keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          var idx = parseInt(slot.getAttribute('data-badge-idx'), 10);
          _openDetail(idx);
        }
      });
    });

    // Badge list row clicks
    var listRows = slotEl.querySelectorAll('.af-list-row');
    listRows.forEach(function (row, ri) {
      _on(row, 'click', function () {
        var idx = parseInt(row.getAttribute('data-badge-idx'), 10);
        _openDetail(idx);
      });
      _on(row, 'keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          var idx = parseInt(row.getAttribute('data-badge-idx'), 10);
          _openDetail(idx);
        }
      });
    });

    // Search
    var searchInput = slotEl.querySelector('#af-search');
    var currentQuery = '';
    var currentCat = 'all';
    var currentView = 'grid';
    var gridWrap = slotEl.querySelector('.af-grid');
    var listWrap = slotEl.querySelector('.af-list');

    function applyView(v) {
      currentView = v;
      if (gridWrap) gridWrap.style.display = v === 'grid' ? '' : 'none';
      if (listWrap) listWrap.style.display = v === 'list' ? '' : 'none';
      slotEl.querySelectorAll('.af-view-chip').forEach(function (btn) {
        btn.classList.toggle('active', btn.getAttribute('data-view') === v);
      });
    }

    function applyFilter() {
      var items = slotEl.querySelectorAll('.af-badge-slot, .af-list-row');
      items.forEach(function (el) {
        var name = (el.getAttribute('data-badge-name') || '').toLowerCase();
        var desc = (el.getAttribute('data-badge-desc') || '').toLowerCase();
        var cat = el.getAttribute('data-cat') || 'milestone';
        var catMatch = currentCat === 'all' || cat === currentCat;
        var qMatch = !currentQuery || name.indexOf(currentQuery) !== -1 || desc.indexOf(currentQuery) !== -1;
        el.style.display = (catMatch && qMatch) ? '' : 'none';
      });
    }

    if (searchInput) {
      _on(searchInput, 'input', function () {
        currentQuery = searchInput.value.toLowerCase().trim();
        applyFilter();
      });
    }

    slotEl.querySelectorAll('.af-cat-chip').forEach(function (chip) {
      _on(chip, 'click', function () {
        slotEl.querySelectorAll('.af-cat-chip').forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        currentCat = chip.getAttribute('data-cat') || 'all';
        applyFilter();
      });
    });

    slotEl.querySelectorAll('.af-view-chip').forEach(function (btn) {
      _on(btn, 'click', function () {
        var view = btn.getAttribute('data-view');
        if (view === 'grid' || view === 'list') applyView(view);
      });
    });

    slotEl._afListeners = _listeners;
  }

  function unmountAchievementsFull(slotEl) {
    if (!slotEl) return;
    if (slotEl._afListeners && Array.isArray(slotEl._afListeners)) {
      slotEl._afListeners.forEach(function (entry) {
        if (entry && entry.el && typeof entry.el.removeEventListener === 'function') {
          entry.el.removeEventListener(entry.type, entry.fn);
        }
      });
      slotEl._afListeners = [];
    }
    slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountAchievementsFull = mountAchievementsFull;
    window.unmountAchievementsFull = unmountAchievementsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('AchievementsFull', { mount: mountAchievementsFull, unmount: unmountAchievementsFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountAchievementsFull, unmountAchievementsFull };
