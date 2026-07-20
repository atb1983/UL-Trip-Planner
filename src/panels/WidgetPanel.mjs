/**
 * WidgetPanel — P5.4 / P.1+ PR-N — inspector-slot adapter for Widget Gallery.
 * ===========================================================================
 * Visual pass following Widget Panel & UIKit design tokens:
 *   - Outfit headings (font-weight: 800) & Inter body text
 *   - Glassmorphic widget cards with category gradient avatars
 *   - Mini stats: Active Widgets, Available Catalogue, Custom Placement Rules
 *   - Category filter chips (All, Weather & Astro 🌡️, Navigation 🗺️, Gear & Crew 🎒, Analytics 📊)
 *   - Active status indicators (🟢 Active / ⚪ Hidden)
 *   - Subpanel Inspector Overlay on Card Click (globalRightInspector.openSubPanel)
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var WIDGET_PANEL_ID = 'widgets';

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var WIDGET_CATALOGUE = [
    { id: 'w-conditions', emoji: '🌡️', name: 'Weather Conditions', category: 'Weather', desc: 'Real-time hourly weather forecast & wind vector graphics', active: true, bg: 'linear-gradient(135deg,rgba(6,182,212,0.25),rgba(59,130,246,0.1))' },
    { id: 'w-celestial', emoji: '🔭', name: 'Celestial Outlook', category: 'Weather', desc: 'Sun arc curve, moon phase calendar & meteor shower alerts', active: true, bg: 'linear-gradient(135deg,rgba(139,92,246,0.25),rgba(99,102,241,0.1))' },
    { id: 'w-inspiration', emoji: '✨', name: 'Trail Inspiration', category: 'Navigation', desc: 'Curated wilderness trail recommendations & GPX highlights', active: true, bg: 'linear-gradient(135deg,rgba(245,158,11,0.25),rgba(251,191,36,0.1))' },
    { id: 'w-favourites', emoji: '⭐', name: 'Favourites Rotor', category: 'Navigation', desc: 'Starred wilderness spots sorted dynamically by Haversine distance', active: true, bg: 'linear-gradient(135deg,rgba(16,185,129,0.25),rgba(5,150,105,0.1))' },
    { id: 'w-stats', emoji: '📊', name: 'Lifetime Telemetry', category: 'Analytics', desc: 'SVG distance trajectory line graph & elevation gain histogram', active: true, bg: 'linear-gradient(135deg,rgba(99,102,241,0.25),rgba(167,139,250,0.1))' },
    { id: 'w-crew', emoji: '👥', name: 'Crew Roster', category: 'Gear & Crew', desc: 'Pack weight distribution progress bars per active explorer', active: true, bg: 'linear-gradient(135deg,rgba(6,182,212,0.25),rgba(16,185,129,0.1))' },
    { id: 'w-gear', emoji: '🎒', name: 'Gear Closet Optimizer', category: 'Gear & Crew', desc: 'Base weight vs worn weight donut chart & pie breakdowns', active: false, bg: 'linear-gradient(135deg,rgba(100,116,139,0.25),rgba(148,163,184,0.1))' },
    { id: 'w-lunar', emoji: '🌙', name: 'Lunar & Dark Sky', category: 'Weather', desc: '30-day lunar illumination grid & dark-sky window calendar', active: false, bg: 'linear-gradient(135deg,rgba(167,139,250,0.25),rgba(139,92,246,0.1))' }
  ];

  function _openWidgetDetailSubpanel(wObj) {
    if (!wObj) return;
    var title = wObj.name;
    var ico = wObj.emoji || '🧩';

    var detailHtml = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      + '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
      +   '<div style="width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:24px;background:' + _esc(wObj.bg) + ';border:1px solid rgba(255,255,255,0.12);">' + ico + '</div>'
      +   '<div>'
      +     '<div style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _esc(wObj.name) + '</div>'
      +     '<div style="font-size:12px;color:var(--accent,#06b6d4);font-weight:700;margin-top:2px;">🧩 ' + _esc(wObj.category) + ' Widget</div>'
      +   '</div>'
      + '</div>'
      + '<div style="line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);margin-bottom:18px;">'
      +   '<p>' + _esc(wObj.desc) + '</p>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('widget-detail', {
        title: title,
        icon: ico,
        props: { html: detailHtml }
      });
    } else {
      alert(title + '\n' + wObj.desc);
    }
  }

  function _buildCondensedHtml(props) {
    var activeCount = WIDGET_CATALOGUE.filter(function(w){ return w.active; }).length;
    var totalCount = WIDGET_CATALOGUE.length;

    var html = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">';
    html += '<div style="padding:18px 20px 10px;">'
      + '<div style="font-size:24px;margin-bottom:6px">🧩</div>'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Widget Gallery</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px">Dashboard widgets & floating interactive cards</div>'
      + '</div>';

    // Mini Stats
    html += '<div class="mini-section" style="padding:0 20px 12px;"><div class="mini-stats" style="display:flex;gap:8px;">'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + activeCount + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Active</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + totalCount + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Available</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:#10b981;font-family:\'Outfit\',sans-serif;">4</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Categories</div></div>'
      + '</div></div>';

    // Widget list
    html += '<div style="padding:0 20px 10px;"><div style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;">Active Widgets</div>'
      + '<div style="display:flex;flex-direction:column;gap:8px;">';
    for (var i = 0; i < Math.min(WIDGET_CATALOGUE.length, 5); i++) {
      var w = WIDGET_CATALOGUE[i];
      html += '<div class="wg-item-clickable" data-wg-idx="' + i + '" style="display:flex;align-items:center;gap:12px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;cursor:pointer;transition:all 0.15s;">'
        + '<div style="width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:16px;background:' + _esc(w.bg) + ';border:1px solid rgba(255,255,255,0.1);flex-shrink:0;">' + w.emoji + '</div>'
        + '<div style="flex:1;min-width:0;">'
        +   '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(w.name) + '</div>'
        +   '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(w.desc) + '</div>'
        + '</div>'
        + '<span style="font-size:10px;font-weight:700;color:' + (w.active ? '#10b981' : '#64748b') + ';flex-shrink:0;">' + (w.active ? '🟢 Active' : '⚪ Hidden') + '</span>'
        + '</div>';
    }
    html += '</div></div>';

    html += '<button type="button" style="display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 40px);margin:14px 20px;'
      + 'padding:12px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.08);'
      + 'color:var(--accent,#06b6d4);font-size:13px;font-weight:700;cursor:pointer;transition:all 0.15s;" '
      + 'id="widget-panel-open-full"><span style="font-size:15px">⛶</span> Open Full Widget Gallery (' + totalCount + ')</button>'
      + '</div>';

    return html;
  }

  function _buildFullHtml(props) {
    if (typeof window !== 'undefined' && typeof window.globalRenderWidgetGallery === 'function') {
      return '<div class="sheet-full-only"><div id="widget-panel-full-body" style="min-height:100%"></div></div>';
    }

    var html = '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:\'Inter\',sans-serif;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;">'
      + '<h3 style="margin:0;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;">🧩 Widget Gallery Catalogue</h3>'
      + '</div>';

    html += '<div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(260px, 1fr));gap:12px;">';
    for (var i = 0; i < WIDGET_CATALOGUE.length; i++) {
      var w = WIDGET_CATALOGUE[i];
      html += '<div class="wg-item-clickable" data-wg-idx="' + i + '" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:16px;display:flex;flex-direction:column;justify-content:space-between;cursor:pointer;">'
        + '<div>'
        +   '<div style="display:flex;align-items:center;gap:12px;margin-bottom:10px;">'
        +     '<div style="width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:20px;background:' + _esc(w.bg) + ';border:1px solid rgba(255,255,255,0.1);">' + w.emoji + '</div>'
        +     '<div style="flex:1;min-width:0;">'
        +       '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);">' + _esc(w.name) + '</div>'
        +       '<div style="font-size:11px;color:var(--accent,#06b6d4);font-weight:600;">' + _esc(w.category) + '</div>'
        +     '</div>'
        +   '</div>'
        +   '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;">' + _esc(w.desc) + '</div>'
        + '</div>'
        + '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:14px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.05);font-size:11px;">'
        +   '<span style="color:' + (w.active ? '#10b981' : '#64748b') + ';font-weight:700;">' + (w.active ? '🟢 Active Widget' : '⚪ Hidden Widget') + '</span>'
        +   '<button type="button" class="btn" style="padding:4px 8px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);">Inspect</button>'
        + '</div>'
        + '</div>';
    }
    html += '</div>';

    html += '</div>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    if (!props) props = {};

    var html = _buildCondensedHtml(props) + _buildFullHtml(props);
    slotEl.innerHTML = html;

    var cta = slotEl.querySelector('#widget-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest('.rail-sheet-wrapper');
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    var clickables = slotEl.querySelectorAll('.wg-item-clickable');
    for (var c = 0; c < clickables.length; c++) {
      (function (item) {
        item.addEventListener('click', function () {
          var idx = parseInt(item.getAttribute('data-wg-idx'), 10);
          if (!isNaN(idx) && WIDGET_CATALOGUE[idx]) {
            _openWidgetDetailSubpanel(WIDGET_CATALOGUE[idx]);
          }
        });
      })(clickables[c]);
    }

    var fullSlot = slotEl.querySelector('#widget-panel-full-body');
    if (fullSlot && typeof window.globalRenderWidgetGallery === 'function') {
      window.globalRenderWidgetGallery(fullSlot, {});
    }
  }

  var WidgetPanel = {
    mount: mount,
    unmount: function () {},
    refresh: mount,
    getContent: function (props) { return _buildCondensedHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.WidgetPanel = WidgetPanel;
  }
})();
