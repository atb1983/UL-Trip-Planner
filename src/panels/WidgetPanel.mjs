/**
 * WidgetPanel — P5.4 / P.1+ PR-N — inspector-slot adapter for Widget Gallery.
 * ===========================================================================
 * Visual pass following Widget Panel & UIKit design tokens:
 *   - Outfit headings (font-weight: 800) & Inter body text
 *   - Glassmorphic widget cards with category gradient avatars
 *   - Mini stats: Active Widgets, Available Catalogue, Custom Placement Rules
 *   - Category filter chips (All, Weather 🌡️, Activity 🗺️, Gear & Crew 🎒, Trip 🧭, System ⚙️)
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

  var WIDGET_CATALOGUE = [];
  var _WIDGETS_MAP = {};
  var _CAT_LABELS = {
    'cond': 'Weather',
    'activity': 'Activity',
    'gear': 'Gear & Crew',
    'trip': 'Trip',
    'system': 'System'
  };

  function _initCatalogue() {
    var shared = (typeof window !== 'undefined' && window.__WIDGETS_CATALOGUE) ? window.__WIDGETS_CATALOGUE : [];
    if (shared.length === 0) return;
    WIDGET_CATALOGUE.length = 0;
    _WIDGETS_MAP = {};
    shared.forEach(function (w) {
      _WIDGETS_MAP[w.id] = w;
      var active = _computeActive(w.id, w.hideDefault);
      WIDGET_CATALOGUE.push({
        id: w.id,
        emoji: w.icon,
        name: w.label,
        category: _CAT_LABELS[w.category] || w.category,
        type: w.type,
        desc: w.desc,
        active: active,
        bg: w.accent,
        pluginId: w.pluginId || null
      });
    });
  }

  function _computeActive(widgetId, hideDefault) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return !hideDefault;
      var raw = window.localStorage.getItem('td_widget_visibility');
      var vis = raw ? JSON.parse(raw) : {};
      if (vis.hasOwnProperty(widgetId)) return !!vis[widgetId];
      var wPrefixed = 'w-' + widgetId;
      if (vis.hasOwnProperty(wPrefixed)) return !!vis[wPrefixed];
      return !hideDefault;
    } catch (_) { return true; }
  }

  // ── Load / Save visibility state ───────────────────────────────
  function _visKeys(widgetId) {
    var keys = [widgetId];
    var wPrefixed = 'w-' + widgetId;
    if (keys.indexOf(wPrefixed) === -1) keys.push(wPrefixed);
    return keys;
  }

  function _initVisibilityFromStorage() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_widget_visibility');
        if (raw) {
          var vis = JSON.parse(raw) || {};
          WIDGET_CATALOGUE.forEach(function (w) {
            var keys = _visKeys(w.id);
            for (var i = 0; i < keys.length; i++) {
              if (vis.hasOwnProperty(keys[i])) {
                w.active = !!vis[keys[i]];
                break;
              }
            }
          });
        }
      }
    } catch (_) {}
  }

  function _saveVisibility() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var vis = {};
        WIDGET_CATALOGUE.forEach(function (w) {
          var keys = _visKeys(w.id);
          for (var i = 0; i < keys.length; i++) {
            vis[keys[i]] = !!w.active;
          }
        });
        window.localStorage.setItem('td_widget_visibility', JSON.stringify(vis));
      }
    } catch (_) {}
  }

  function _applyVisibilityToDashboard() {
    if (typeof window !== 'undefined' && typeof window.globalArrangeDashboardWidgets === 'function') {
      window.globalArrangeDashboardWidgets();
    }
  }

  // ── Return only catalogue items whose owning plugin is enabled ────
  function _getEnabledCatalogue() {
    return WIDGET_CATALOGUE.filter(function (w) {
      if (!w.pluginId) return true;
      try {
        return localStorage.getItem('plugin_' + w.pluginId) !== 'false';
      } catch (_) { return true; }
    });
  }

  function _openWidgetDetailSubpanel(wObj) {
    if (!wObj) return;
    var title = wObj.name;
    var ico = wObj.emoji || '🧩';

    var detailHtml = '<div style="padding:22px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);background:var(--glass,rgba(15,23,42,0.85));border-radius:14px;border:1px solid var(--border-mockup,rgba(255,255,255,0.12));box-shadow:0 12px 32px rgba(0,0,0,0.4);">'
      + '<div style="display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
      +   '<div style="display:flex;flex-direction:row;align-items:center;gap:12px;">'
      +     '<div style="width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:24px;background:' + _esc(wObj.bg) + ';border:1px solid rgba(255,255,255,0.12);flex-shrink:0;">' + ico + '</div>'
      +     '<div>'
      +       '<div style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _esc(wObj.name) + '</div>'
      +       '<div style="font-size:12px;color:var(--accent,#06b6d4);font-weight:700;margin-top:2px;">🧩 ' + _esc(wObj.category) + ' Widget (' + _esc(wObj.type || 'grid') + ')</div>'
      +     '</div>'
      +   '</div>'
      + '</div>'
      + '<div style="line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);margin-bottom:20px;">'
      +   '<p style="margin:0;">' + _esc(wObj.desc) + '</p>'
      + '</div>'
      + '<div style="display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:10px;margin-top:16px;padding-top:14px;border-top:1px solid var(--border-mockup,rgba(255,255,255,0.06));flex-wrap:wrap;">'
      +   '<div style="display:flex;flex-direction:row;gap:8px;align-items:center;">'
      +     '<span style="padding:6px 12px;border-radius:8px;font-size:11px;font-weight:700;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);color:' + (wObj.active ? '#10b981' : '#64748b') + ';">' + (wObj.active ? '🟢 Active' : '⚪ Hidden') + '</span>'
      +     '<span style="padding:6px 12px;border-radius:8px;font-size:11px;font-weight:700;background:rgba(6,182,212,0.1);border:1px solid rgba(6,182,212,0.25);color:var(--accent,#06b6d4);">' + _esc(wObj.type || 'grid') + '</span>'
      +   '</div>'
      + '</div>'
      + '</div>';

    var res = null;
    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      res = window.globalRightInspector.openSubPanel('widget-detail', {
        title: title,
        icon: ico,
        props: { html: detailHtml }
      });
    }

    if (!res && typeof document !== 'undefined') {
      var existingModal = document.getElementById('wg-inspect-modal');
      if (existingModal && existingModal.parentNode) existingModal.parentNode.removeChild(existingModal);

      var modal = document.createElement('div');
      modal.id = 'wg-inspect-modal';
      modal.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:9999;background:rgba(0,0,0,0.65);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:20px;';
      modal.innerHTML = '<div style="max-width:440px;width:100%;position:relative;">'
        + detailHtml
        + '<button type="button" id="wg-modal-close-btn" style="position:absolute;top:16px;right:16px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);color:#fff;border-radius:50%;width:28px;height:28px;cursor:pointer;font-size:14px;display:flex;align-items:center;justify-content:center;">✕</button>'
        + '</div>';
      document.body.appendChild(modal);

      var closeBtn = modal.querySelector('#wg-modal-close-btn');
      if (closeBtn) closeBtn.onclick = function() { modal.remove(); };
      modal.onclick = function(e) { if (e.target === modal) modal.remove(); };
    }
  }

  function _buildCondensedHtml(props) {
    _initCatalogue();
    var enabledCat = _getEnabledCatalogue();
    var activeCount = enabledCat.filter(function(w){ return w.active; }).length;
    var totalCount = enabledCat.length;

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
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:#10b981;font-family:\'Outfit\',sans-serif;">6</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Categories</div></div>'
      + '</div></div>';

    // Widget list
    html += '<div style="padding:0 20px 10px;"><div style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;">Active Widgets</div>'
      + '<div style="display:flex;flex-direction:column;gap:8px;">';
    for (var i = 0; i < Math.min(enabledCat.length, 5); i++) {
      var w = enabledCat[i];
      var realIdx = WIDGET_CATALOGUE.findIndex(function(item){ return item.id === w.id; });
      html += '<div class="wg-item-clickable" data-wg-idx="' + realIdx + '" style="display:flex;align-items:center;gap:12px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;cursor:pointer;transition:all 0.15s;">'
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

    var enabledCat = _getEnabledCatalogue();
    var activeCount = enabledCat.filter(function(w){ return w.active; }).length;
    var totalCount = enabledCat.length;

    var html = '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:var(--font-inter,\'Inter\',sans-serif);"><style>.wg-card-item:hover{border-color:rgba(6,182,212,0.4)!important;box-shadow:var(--shadow-card,rgba(0,0,0,0.3))}.wg-card-item :focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}</style>'
      // ── Header & Title ──
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;gap:12px;">'
      +   '<div>'
      +     '<h3 style="margin:0;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);font-size:18px;font-weight:800;display:flex;align-items:center;gap:8px;">🧩 Widget Gallery Catalogue <span style="font-size:11px;padding:2px 8px;border-radius:var(--radius-full,12px);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);font-weight:700;">' + activeCount + '/' + totalCount + ' Active</span></h3>'
      +     '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Audit, search, inspect & arrange grid & floating widgets</div>'
      +   '</div>'
      + '</div>';

    // ── Single-Row Controls Toolbar (Search + Grouping + Action Buttons on 1 row) ──
    html += '<div style="display:flex;gap:8px;margin-bottom:14px;align-items:center;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;">'
      // Search Bar
      + '<div style="position:relative;flex:1 1 0;min-width:200px;max-width:400px;">'
      +   '<span style="position:absolute;left:10px;top:50%;transform:translateY(-50%);font-size:13px;color:var(--text-tertiary,#64748b);">🔍</span>'
      +   '<input type="text" id="wg-full-search-input" placeholder="Search widgets by name, category, desc..." class="search-input-canonical" />'
      +   '<button type="button" id="wg-full-search-clear" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:none;color:var(--text-tertiary,#64748b);font-size:12px;cursor:pointer;display:none;">✕</button>'
      + '</div>'
      // Group By Select
      + '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">'
      +   '<span style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap;">Group by:</span>'
      +   '<select id="wg-full-group-select" style="height:32px;padding:6px 10px;border-radius:var(--radius-sm,8px);border:1px solid var(--border-mockup,rgba(255,255,255,0.1));background:var(--glass,rgba(15,23,42,0.85));color:var(--text-primary,#f8fafc);font-size:11px;font-weight:600;outline:none;cursor:pointer;font-family:inherit;box-sizing:border-box;">'
      +     '<option value="category">Category 🏷️</option>'
      +     '<option value="type">Placement Type 📱</option>'
      +     '<option value="status">Active Status 🟢</option>'
      +     '<option value="none">None (Alphabetical) 📋</option>'
      +   '</select>'
      + '</div>'
      // Action Buttons (Show All / Hide All in same row)
      + '<div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">'
      +   '<button type="button" id="wg-full-btn-showall" style="height:32px;padding:6px 10px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:700;border:1px solid rgba(16,185,129,0.3);background:rgba(16,185,129,0.12);color:var(--success,#10b981);cursor:pointer;white-space:nowrap;font-family:inherit;box-sizing:border-box;">👁 Show All</button>'
      +   '<button type="button" id="wg-full-btn-hideall" style="height:32px;padding:6px 10px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:700;border:1px solid rgba(239,68,68,0.3);background:rgba(239,68,68,0.12);color:var(--danger,#ef4444);cursor:pointer;white-space:nowrap;font-family:inherit;box-sizing:border-box;">🙈 Hide All</button>'
      + '</div>'
      + '</div>';

    // ── Category Filter Chips (Placed Horizontally without wrapping) ──
    html += '<div id="wg-full-cat-chips" style="display:flex;gap:6px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;margin-bottom:16px;padding-bottom:4px;align-items:center;">'
      + '<button type="button" class="wg-cat-chip active" data-cat="All" style="padding:5px 12px;border-radius:var(--radius-full,20px);font-size:11px;font-weight:700;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.15);color:var(--accent,#67e8f9);cursor:pointer;white-space:nowrap;flex:0 0 auto;width:auto;max-width:max-content;font-family:inherit;">All (' + totalCount + ')</button>'
      + '<button type="button" class="wg-cat-chip" data-cat="Weather" style="padding:5px 12px;border-radius:var(--radius-full,20px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup);background:var(--surface,var(--card,rgba(255,255,255,0.03)));color:var(--text-secondary,#94a3b8);cursor:pointer;white-space:nowrap;flex:0 0 auto;width:auto;max-width:max-content;font-family:inherit;">🌡️ Weather</button>'
      + '<button type="button" class="wg-cat-chip" data-cat="Activity" style="padding:5px 12px;border-radius:var(--radius-full,20px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup);background:var(--surface,var(--card,rgba(255,255,255,0.03)));color:var(--text-secondary,#94a3b8);cursor:pointer;white-space:nowrap;flex:0 0 auto;width:auto;max-width:max-content;font-family:inherit;">🗺️ Activity</button>'
      + '<button type="button" class="wg-cat-chip" data-cat="Gear & Crew" style="padding:5px 12px;border-radius:var(--radius-full,20px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup);background:var(--surface,var(--card,rgba(255,255,255,0.03)));color:var(--text-secondary,#94a3b8);cursor:pointer;white-space:nowrap;flex:0 0 auto;width:auto;max-width:max-content;font-family:inherit;">🎒 Gear & Crew</button>'
      + '<button type="button" class="wg-cat-chip" data-cat="Trip" style="padding:5px 12px;border-radius:var(--radius-full,20px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup);background:var(--surface,var(--card,rgba(255,255,255,0.03)));color:var(--text-secondary,#94a3b8);cursor:pointer;white-space:nowrap;flex:0 0 auto;width:auto;max-width:max-content;font-family:inherit;">🧭 Trip</button>'
      + '<button type="button" class="wg-cat-chip" data-cat="System" style="padding:5px 12px;border-radius:var(--radius-full,20px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup);background:var(--surface,var(--card,rgba(255,255,255,0.03)));color:var(--text-secondary,#94a3b8);cursor:pointer;white-space:nowrap;flex:0 0 auto;width:auto;max-width:max-content;font-family:inherit;">⚙️ System</button>'
      + '</div>';

    // ── Content Container for Cards / Group Sections ──
    html += '<div id="wg-full-catalogue-container"></div>';

    html += '</div>';
    return html;
  }

  function _renderFullCatalogue(slotEl, filterText, activeCat, groupBy) {
    var container = slotEl.querySelector('#wg-full-catalogue-container');
    if (!container) return;

    var enabledCat = _getEnabledCatalogue();
    var list = enabledCat.filter(function (w) {
      var matchCat = (activeCat === 'All' || w.category === activeCat);
      var matchSearch = !filterText || (
        w.name.toLowerCase().indexOf(filterText) >= 0 ||
        w.desc.toLowerCase().indexOf(filterText) >= 0 ||
        w.category.toLowerCase().indexOf(filterText) >= 0 ||
        (w.type && w.type.toLowerCase().indexOf(filterText) >= 0)
      );
      return matchCat && matchSearch;
    });

    if (list.length === 0) {
      container.innerHTML = '<div style="padding:40px 20px;text-align:center;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.02);border:1px dashed rgba(255,255,255,0.08);border-radius:12px;">'
        + '<div style="font-size:32px;margin-bottom:8px;">🔍</div>'
        + '<div style="font-weight:700;font-size:14px;color:var(--text-primary,#f8fafc);">No matching widgets found</div>'
        + '<div style="font-size:11px;margin-top:4px;">Try adjusting your search query or category filter.</div>'
        + '</div>';
      return;
    }

    // Build Group Map
    var groups = {};
    if (groupBy === 'category') {
      list.forEach(function (w) {
        var k = w.category || 'Other';
        if (!groups[k]) groups[k] = [];
        groups[k].push(w);
      });
    } else if (groupBy === 'type') {
      list.forEach(function (w) {
        var k = w.type === 'grid' ? 'Dashboard Grid Slots 📊' : 'Floating Widgets 💬';
        if (!groups[k]) groups[k] = [];
        groups[k].push(w);
      });
    } else if (groupBy === 'status') {
      list.forEach(function (w) {
        var k = w.active ? 'Active Widgets 🟢' : 'Hidden Widgets ⚪';
        if (!groups[k]) groups[k] = [];
        groups[k].push(w);
      });
    } else {
      groups['All Widgets (' + list.length + ')'] = list;
    }

    var html = '';
    var keys = Object.keys(groups);
    for (var k = 0; k < keys.length; k++) {
      var grpName = keys[k];
      var grpItems = groups[grpName];

      if (groupBy !== 'none' || keys.length > 1) {
        html += '<div style="margin-bottom:20px;">'
          + '<div style="font-family:var(--font-outfit,\'Outfit\',sans-serif);font-size:12px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:10px;padding-bottom:6px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.06));display:flex;align-items:center;justify-content:space-between;">'
          +   '<span>' + _esc(grpName) + '</span>'
          +   '<span style="font-size:10px;padding:2px 6px;border-radius:var(--radius-full,10px);background:rgba(255,255,255,0.05);">' + grpItems.length + '</span>'
          + '</div>';
      } else {
        html += '<div style="margin-bottom:20px;">';
      }

      html += '<div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(260px, 1fr));gap:12px;">';
      for (var i = 0; i < grpItems.length; i++) {
        var w = grpItems[i];
        var realIdx = WIDGET_CATALOGUE.findIndex(function(item){ return item.id === w.id; });

        html += '<div class="wg-card-item" data-wg-id="' + _esc(w.id) + '" style="background:var(--surface,var(--card,rgba(255,255,255,0.03)));border:1px solid var(--border-mockup);border-radius:var(--radius,12px);padding:14px;display:flex;flex-direction:column;justify-content:space-between;transition:all 0.2s;">'
          + '<div>'
          +   '<div style="display:flex;align-items:center;gap:12px;margin-bottom:10px;">'
          +     '<div style="width:40px;height:40px;border-radius:var(--radius-sm,10px);display:flex;align-items:center;justify-content:center;font-size:20px;background:' + _esc(w.bg) + ';border:1px solid rgba(255,255,255,0.1);flex-shrink:0;">' + w.emoji + '</div>'
          +     '<div style="flex:1;min-width:0;">'
          +       '<div style="font-family:var(--font-outfit,\'Outfit\',sans-serif);font-weight:800;font-size:13.5px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(w.name) + '</div>'
          +       '<div style="display:flex;gap:6px;align-items:center;margin-top:2px;">'
          +         '<span style="font-size:10px;color:var(--accent,#06b6d4);font-weight:700;">' + _esc(w.category) + '</span>'
          +         '<span style="font-size:9px;padding:1px 5px;border-radius:var(--radius-sm,4px);background:rgba(255,255,255,0.05);color:var(--text-tertiary,#64748b);font-weight:600;">' + _esc(w.type || 'grid') + '</span>'
          +       '</div>'
          +     '</div>'
          +   '</div>'
          +   '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin-bottom:10px;font-family:var(--font-inter,sans-serif);">' + _esc(w.desc) + '</div>'
          + '</div>'
          + '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:12px;padding-top:10px;border-top:1px solid var(--border-mockup,rgba(255,255,255,0.05));font-size:11px;">'
          +   '<button type="button" class="wg-toggle-status-btn" data-wg-id="' + _esc(w.id) + '" style="background:none;border:none;cursor:pointer;font-size:11px;font-weight:700;font-family:inherit;color:' + (w.active ? 'var(--success,#10b981)' : 'var(--text-tertiary,#64748b)') + ';">' + (w.active ? '🟢 Active' : '⚪ Hidden') + '</button>'
          +   '<button type="button" class="wg-inspect-btn" data-wg-idx="' + realIdx + '" data-wg-id="' + _esc(w.id) + '" style="padding:5px 10px;border-radius:var(--radius-sm,6px);font-size:11px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);cursor:pointer;display:inline-flex;align-items:center;gap:4px;font-family:inherit;">🔍 Inspect</button>'
          + '</div>'
          + '</div>';
      }
      html += '</div></div>';
    }

    container.innerHTML = html;

    // Attach inspect buttons
    var inspectBtns = container.querySelectorAll('.wg-inspect-btn');
    for (var b = 0; b < inspectBtns.length; b++) {
      (function(btn){
        btn.addEventListener('click', function(e) {
          e.stopPropagation();
          var id = btn.getAttribute('data-wg-id');
          var wObj = WIDGET_CATALOGUE.find(function(item){ return item.id === id; });
          if (wObj) {
            _openWidgetDetailSubpanel(wObj);
          }
        });
      })(inspectBtns[b]);
    }

    // Attach status toggle buttons
    var statusBtns = container.querySelectorAll('.wg-toggle-status-btn');
    for (var s = 0; s < statusBtns.length; s++) {
      (function(btn){
        btn.addEventListener('click', function(e) {
          e.stopPropagation();
          var id = btn.getAttribute('data-wg-id');
          var wObj = WIDGET_CATALOGUE.find(function(item){ return item.id === id; });
          if (wObj) {
            wObj.active = !wObj.active;
            btn.innerHTML = wObj.active ? '🟢 Active' : '⚪ Hidden';
            btn.style.color = wObj.active ? '#10b981' : '#64748b';
            _saveVisibility();
            _applyVisibilityToDashboard();
          }
        });
      })(statusBtns[s]);
    }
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
    } else {
      // Wire up standalone Full Catalogue features
      var state = {
        filterText: '',
        activeCat: 'All',
        groupBy: 'category'
      };

      var searchInput = slotEl.querySelector('#wg-full-search-input');
      var searchClear = slotEl.querySelector('#wg-full-search-clear');
      var groupSelect = slotEl.querySelector('#wg-full-group-select');
      var catChipsContainer = slotEl.querySelector('#wg-full-cat-chips');
      var btnShowAll = slotEl.querySelector('#wg-full-btn-showall');
      var btnHideAll = slotEl.querySelector('#wg-full-btn-hideall');

      function updateFullView() {
        _renderFullCatalogue(slotEl, state.filterText.toLowerCase(), state.activeCat, state.groupBy);
      }

      if (searchInput) {
        searchInput.addEventListener('input', function () {
          state.filterText = searchInput.value;
          if (searchClear) searchClear.style.display = state.filterText ? 'block' : 'none';
          updateFullView();
        });
      }

      if (searchClear) {
        searchClear.addEventListener('click', function () {
          state.filterText = '';
          if (searchInput) searchInput.value = '';
          searchClear.style.display = 'none';
          updateFullView();
        });
      }

      if (groupSelect) {
        groupSelect.addEventListener('change', function () {
          state.groupBy = groupSelect.value;
          updateFullView();
        });
      }

      if (catChipsContainer) {
        var chips = catChipsContainer.querySelectorAll('.wg-cat-chip');
        for (var i = 0; i < chips.length; i++) {
          (function(chip){
            chip.addEventListener('click', function() {
              for (var j = 0; j < chips.length; j++) {
                chips[j].style.borderColor = 'rgba(255,255,255,0.08)';
                chips[j].style.background = 'rgba(255,255,255,0.03)';
                chips[j].style.color = 'var(--text-secondary,#94a3b8)';
              }
              chip.style.borderColor = 'rgba(6,182,212,0.4)';
              chip.style.background = 'rgba(6,182,212,0.15)';
              chip.style.color = '#67e8f9';
              state.activeCat = chip.getAttribute('data-cat') || 'All';
              updateFullView();
            });
          })(chips[i]);
        }
      }

      if (btnShowAll) {
        btnShowAll.addEventListener('click', function () {
          WIDGET_CATALOGUE.forEach(function(w){ w.active = true; });
          _saveVisibility();
          _applyVisibilityToDashboard();
          updateFullView();
        });
      }

      if (btnHideAll) {
        btnHideAll.addEventListener('click', function () {
          WIDGET_CATALOGUE.forEach(function(w){ w.active = false; });
          _saveVisibility();
          _applyVisibilityToDashboard();
          updateFullView();
        });
      }

      updateFullView();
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
