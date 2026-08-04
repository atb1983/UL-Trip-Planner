/**
 * LifetimeStatsFullWidget.mjs — Extended Lifetime Metrics inspector panel.
 * Visual reskin with stat cards, level badge, and yearly breakdown.
 */

  'use strict';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountLifetimeStatsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var html =
      '<div style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:20px;">📊</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">Lifetime Metrics</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;" data-bind="at-insp-lifetime-level">Scout</div>' +
          '</div>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;margin-bottom:14px;">' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:10px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Total Distance</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-lifetime-dist">-- km</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:10px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Elevation Gain</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-lifetime-elev">-- m</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:10px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Longest Trek</div>' +
            '<div style="font-size:16px;font-weight:800;color:#f59e0b;font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-lifetime-long">-- km</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:10px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Avg Base Weight</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--success,#10b981);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-lifetime-bw">-- kg</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:10px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Total Trips</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-lifetime-trips">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:10px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Nights Out</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-lifetime-nights">--</div>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<div style="font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;">Yearly Breakdown</div>' +
          '<div id="at-insp-lifetime-years" style="display:flex;flex-direction:column;gap:4px;"></div>' +
        '</div>' +
      '</div>';

    slotEl.innerHTML = html;

    var stats = null;
    try {
      if (typeof window !== 'undefined' && window.UserStatsRepository && typeof window.UserStatsRepository.get === 'function') {
        stats = window.UserStatsRepository.get();
      }
    } catch (_) {}
    if (!stats) stats = {};

    setBind(slotEl, 'at-insp-lifetime-level', stats.level || 'Scout');
    setBind(slotEl, 'at-insp-lifetime-dist', (stats.totalDistance != null ? Math.round(stats.totalDistance).toLocaleString() : '--') + ' km');
    setBind(slotEl, 'at-insp-lifetime-elev', (stats.totalElevation != null ? Math.round(stats.totalElevation).toLocaleString() : '--') + ' m');
    setBind(slotEl, 'at-insp-lifetime-long', (stats.longestTrip != null ? Math.round(stats.longestTrip).toLocaleString() : '--') + ' km');
    setBind(slotEl, 'at-insp-lifetime-bw', (stats.avgBaseWeight != null ? stats.avgBaseWeight.toFixed(1) : '--') + ' kg');
    setBind(slotEl, 'at-insp-lifetime-trips', String(stats.totalTrips || stats.tripCount || '--'));
    setBind(slotEl, 'at-insp-lifetime-nights', String(stats.totalNights || stats.nightsOut || '--'));

    var yearsEl = slotEl.querySelector('#at-insp-lifetime-years');
    if (yearsEl && stats.yearlyBreakdown && Array.isArray(stats.yearlyBreakdown)) {
      var yh = '';
      for (var yi = 0; yi < stats.yearlyBreakdown.length; yi++) {
        var y = stats.yearlyBreakdown[yi];
        var distVal = y.distance ? Math.round(y.distance) : 0;
        var maxDist = 0;
        for (var k = 0; k < stats.yearlyBreakdown.length; k++) {
          var d = stats.yearlyBreakdown[k].distance || 0;
          if (d > maxDist) maxDist = d;
        }
        var barPct = maxDist > 0 ? Math.round((distVal / maxDist) * 100) : 0;
        yh += '<div style="display:flex;align-items:center;gap:8px;padding:6px 8px;background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:6px;">' +
          '<span style="font-size:10px;font-weight:800;color:var(--text-secondary,#94a3b8);width:36px;">' + (y.year || '--') + '</span>' +
          '<div style="flex:1;height:6px;border-radius:99px;background:rgba(255,255,255,0.06);overflow:hidden;">' +
            '<div style="height:100%;width:' + barPct + '%;border-radius:99px;background:linear-gradient(90deg,var(--accent,#06b6d4),var(--accent-blue,#3b82f6));transition:width 0.4s ease;"></div>' +
          '</div>' +
          '<span style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;width:60px;text-align:right;">' + (distVal > 0 ? Math.round(distVal) + ' km' : '--') + '</span>' +
        '</div>';
      }
      yearsEl.innerHTML = yh;
    }
  }

  function unmountLifetimeStatsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.LifetimeStatsFullTemplate = null;
    window.mountLifetimeStatsFull = mountLifetimeStatsFull;
    window.unmountLifetimeStatsFull = unmountLifetimeStatsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('LifetimeStatsFull', { mount: mountLifetimeStatsFull, unmount: unmountLifetimeStatsFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountLifetimeStatsFull, unmountLifetimeStatsFull };
