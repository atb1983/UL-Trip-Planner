/**
 * StatsPanel — PR-P.1 — inspector-slot adapter for Achievements & Stats.
 * =========================================================================
 *
 * Renders merged Lifetime Stats + Achievements into the inspector slot.
 * Handles both condensed sidebar view and fullscreen detailed layout.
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

  function _readStats() {
    if (typeof window !== 'undefined' && window.UserStatsRepository) {
      try {
        var data = window.UserStatsRepository.get();
        if (data && typeof data === 'object') return data;
      } catch (_) {}
    }
    return {
      tripsCount: 0,
      totalDistance: 0,
      totalElevation: 0,
      longestTrip: 0,
      avgBaseWeight: 0,
      activeSince: null,
      level: 'Scout',
      trendDistance: 0,
      trendElevation: 0,
      trendWeight: 0,
    };
  }

  function _readAchievements() {
    if (typeof window !== 'undefined' && window.AchievementRepository) {
      try {
        var badges = window.AchievementRepository.getAll();
        if (Array.isArray(badges)) return badges;
      } catch (_) {}
    }
    return [];
  }

  function _buildHtml(props) {
    var stats = _readStats();
    var badges = _readAchievements();
    
    var earnedCount = 0;
    for (var i = 0; i < badges.length; i++) {
      if (badges[i].earned) earnedCount++;
    }
    var totalCount = badges.length || 12;
    var percent = Math.round((earnedCount / totalCount) * 100);

    // Header metadata resolved dynamically
    var level = stats.level || 'Scout';

    var html = '<div class="sheet-condensed">'
      + '  <div class="mini-stats">'
      + '    <div class="mini-stat"><div class="v">' + stats.tripsCount + '</div><div class="l">Trips</div></div>'
      + '    <div class="mini-stat"><div class="v">' + stats.totalDistance + '<span style="font-size:10px;color:var(--text-tertiary);">km</span></div><div class="l">Distance</div></div>'
      + '    <div class="mini-stat"><div class="v">' + stats.avgBaseWeight.toFixed(1) + '<span style="font-size:10px;color:var(--text-tertiary);">kg</span></div><div class="l">Avg base</div></div>'
      + '  </div>'
      + '  <div class="ach-progress-row">'
      + '    <div class="mini-donut" style="width:64px; height:64px; background: conic-gradient(var(--warning, #fbbf24) 0% ' + percent + '%, rgba(255,255,255,0.08) ' + percent + '% 100%);">'
      + '      <div class="dv"><div class="n" style="font-size:16px;">' + earnedCount + '</div><div class="u">of ' + totalCount + '</div></div>'
      + '    </div>'
      + '    <div style="flex:1; min-width:0;">'
      + '      <div class="lead">' + level + ' level</div>'
      + '      <div class="sub">' + earnedCount + ' badges unlocked · +12% distance YoY</div>'
      + '    </div>'
      + '  </div>'
      + '  <div style="margin-bottom:16px;">'
      + '    <div style="font-size:10px;font-weight:800;color:var(--text-secondary);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">Recent Badges</div>'
      + '    <div class="ach-badge-strip">';

    // Render first 6 badges
    for (var j = 0; j < Math.min(badges.length, 6); j++) {
      var b = badges[j];
      if (b.earned) {
        html += '<div class="ach earned" title="' + _esc(b.id) + '">' + b.emoji + '</div>';
      } else {
        html += '<div class="ach locked" title="Locked">🔒</div>';
      }
    }
    html += '    </div>'
      + '  </div>'
      + '  <div>'
      + '    <div style="font-size:10px;font-weight:800;color:var(--text-secondary);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">Next milestone</div>';

    // Milestone 1: Pathfinder (5 trips) or Pioneer (15 trips) or Legend (50 trips)
    var nextTripsTier = 'Pathfinder';
    var nextTripsTarget = 5;
    if (stats.tripsCount >= 25) { nextTripsTier = 'Legend'; nextTripsTarget = 50; }
    else if (stats.tripsCount >= 14) { nextTripsTier = 'Trailblazer'; nextTripsTarget = 25; }
    else if (stats.tripsCount >= 4) { nextTripsTier = 'Pioneer'; nextTripsTarget = 15; }
    var tripsPct = Math.min(100, Math.round((stats.tripsCount / nextTripsTarget) * 100));

    html += '    <div class="bar-row"><span class="bl">' + nextTripsTier + '</span><div class="bar-track"><div class="bar-fill w" style="width:' + tripsPct + '%;"></div></div><span class="bv">' + stats.tripsCount + '/' + nextTripsTarget + '</span></div>';

    // Milestone 2: distance (500 km or 100 km)
    var distTarget = stats.totalDistance >= 100 ? 500 : 100;
    var distPct = Math.min(100, Math.round((stats.totalDistance / distTarget) * 100));
    html += '    <div class="bar-row"><span class="bl">' + distTarget + 'km</span><div class="bar-track"><div class="bar-fill" style="width:' + distPct + '%;"></div></div><span class="bv">' + stats.totalDistance + '/' + distTarget + '</span></div>'
      + '  </div>'
      + '</div>'
      + '<div class="sheet-full-only">'
      + '  <div class="db-ring-row">'
      + '    <div class="db-ring"><span class="rv"><b>' + stats.tripsCount + '</b><span class="rl">trips</span></span></div>'
      + '    <div>'
      + '      <div class="db-lead">' + level + ' level</div>'
      + '      <div class="db-sub">' + earnedCount + ' of ' + totalCount + ' achievements earned.</div>'
      + '    </div>'
      + '  </div>'
      + '  <div class="up-grid">'
      + '    <div class="up-section">'
      + '      <div class="up-section-h"><div class="up-section-title">📊 Lifetime Stats</div><span class="up-section-action">' + level + '</span></div>'
      + '      <div class="stat-row"><span class="lbl">Trips completed</span><span class="val">' + stats.tripsCount + '</span></div>'
      + '      <div class="stat-row"><span class="lbl">Total distance</span><span class="val">' + stats.totalDistance + '<span class="u">km</span></span></div>'
      + '      <div class="stat-row"><span class="lbl">Total elevation</span><span class="val">' + stats.totalElevation + '<span class="u">m</span></span></div>'
      + '      <div class="stat-row"><span class="lbl">Longest trip</span><span class="val">' + stats.longestTrip + '<span class="u">km</span></span></div>'
      + '      <div class="stat-row"><span class="lbl">Avg base weight</span><span class="val">' + stats.avgBaseWeight.toFixed(1) + '<span class="u">kg</span></span></div>'
      + '      <div class="stat-row"><span class="lbl">Active since</span><span class="val">' + (stats.activeSince ? new Date(stats.activeSince).getFullYear() : '—') + '</span></div>'
      + '    </div>'
      + '    <div class="up-section">'
      + '      <div class="up-section-h"><div class="up-section-title">🎯 Milestones</div></div>'
      + '      <div class="bar-row" style="margin-top:2px;"><span class="bl">' + nextTripsTier + '</span><div class="bar-track"><div class="bar-fill w" style="width:' + tripsPct + '%;"></div></div><span class="bv">' + stats.tripsCount + '/' + nextTripsTarget + '</span></div>'
      + '      <div class="bar-row"><span class="bl">' + distTarget + 'km</span><div class="bar-track"><div class="bar-fill" style="width:' + distPct + '%;"></div></div><span class="bv">' + stats.totalDistance + '/' + distTarget + '</span></div>'
      + '    </div>'
      + '  </div>'
      + '  <div class="up-section" style="margin-top:16px;">'
      + '    <div class="up-section-h"><div class="up-section-title">🏅 Achievements</div><span class="up-section-action">' + earnedCount + ' of ' + totalCount + ' earned</span></div>'
      + '    <div class="ach-grid" role="list">';

    // Render all 12 badges
    for (var k = 0; k < badges.length; k++) {
      var badge = badges[k];
      if (badge.earned) {
        html += '<div class="ach earned" role="listitem" aria-label="' + _esc(badge.id) + ' earned" title="' + _esc(badge.id) + '">' + badge.emoji + '</div>';
      } else {
        html += '<div class="ach locked" role="listitem" aria-label="' + _esc(badge.id) + ' locked" title="Locked">🔒</div>';
      }
    }

    html += '    </div>'
      + '  </div>'
      + '</div>';

    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);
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
