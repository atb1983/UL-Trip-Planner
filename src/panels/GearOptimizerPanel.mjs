/**
 * GearOptimizerPanel — P5.4 / T.15 PR-N — Gear Logic & Rules Engine panel.
 * =========================================================================
 * Full UI/UX rewrite following the v4 mockup design + DiscoveryPanel dual-pane pattern.
 *
 * Condensed view (420px right panel):
 *   - Header with icon, title, rule counts
 *   - Weather context bar (compact)
 *   - "Open Full Rules Engine ⛶" CTA
 *
 * Full view (fullscreen):
 *   - Panel header with 4-color gradient border, weather context, view toggle, ⋯ menu
 *   - Two tabs: 🧥 Clothing & Activities, 🛌 Sleep System (each with rule count badges)
 *   - Weather context bar with forecast pills
 *   - Filter/Group/Sort toolbar
 *   - Table View: rules table with individual clickable gear items, checkboxes, row actions
 *   - Grid View: card grid with layer dots
 *   - Empty state when no rules
 *   - Bulk actions bar for multi-select delete
 *
 * Individual gear items within each cell are clickable — tapping one opens the
 * globalEditLogicRule dialog for that specific layer, enabling per-item swap.
 *
 * Data: window.cachedLogicRules / window.cachedSleepRules + async API.rpc fallback.
 * CRUD: delegates to window.gearLogicActions.mjs functions.
 * Core: uses window.GearLogicCore for sort/temp-normalization.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Window-attached; registered as 'gear-optimizer' in index-shell.html.
 */

var GEAR_OPTIMIZER_PANEL_ID = 'gear-optimizer';

(function () {
  'use strict';

  // ═══ Module-level state (survives soft refreshes) ═══════════════════════
  var _activeTab = 'clothing';        // 'clothing' | 'sleep'
  var _viewMode = 'table';            // 'table' | 'grid'
  var _sortField = 'temp';            // 'temp' | 'activity' | 'mode'
  var _sortDir = 'asc';               // 'asc' | 'desc'
  var _groupField = '';               // '' | 'temp' | 'activity' | 'mode'
  var _activeActivity = 'all';        // 'all' | 'Hiking' | 'Running'
  var _activeMode = 'all';            // 'all' | 'comfort' | 'ultralight'
  var _selectedKeys = {};             // { key: true }
  var _clothingRules = [];
  var _sleepRules = [];
  var _weatherCtx = null;             // { dayTemp, nightTemp, wind, precip, sky, tempLow, tempHigh, rain }

  // ═══ Persistence keys ═══════════════════════════════════════════════════
  var STORAGE_PREFIX = 'td_gop_';

  function _loadState() {
    try {
      if (!window.localStorage) return;
      var v = localStorage.getItem(STORAGE_PREFIX + 'view');
      if (v === 'table' || v === 'grid') _viewMode = v;
      var sf = localStorage.getItem(STORAGE_PREFIX + 'sort');
      if (sf) { var p = JSON.parse(sf); _sortField = p.field || 'temp'; _sortDir = p.dir || 'asc'; }
      var g = localStorage.getItem(STORAGE_PREFIX + 'group');
      if (g) _groupField = g;
      var t = localStorage.getItem(STORAGE_PREFIX + 'tab');
      if (t === 'clothing' || t === 'sleep') _activeTab = t;
    } catch (_) {}
  }

  function _saveViewState() {
    try {
      if (!window.localStorage) return;
      localStorage.setItem(STORAGE_PREFIX + 'view', _viewMode);
      localStorage.setItem(STORAGE_PREFIX + 'sort', JSON.stringify({ field: _sortField, dir: _sortDir }));
      localStorage.setItem(STORAGE_PREFIX + 'group', _groupField);
      localStorage.setItem(STORAGE_PREFIX + 'tab', _activeTab);
    } catch (_) {}
  }

  _loadState();

  // ═══ Helpers ════════════════════════════════════════════════════════════

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _escAttr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ═══ Data layer ═════════════════════════════════════════════════════════

  function _getCachedRules(isSleep) {
    // Distinguish "not loaded" (undefined) from "loaded but empty" ([]).
    // Using !== undefined + Array.isArray so that once _fetchRulesFromServer
    // sets the cache (even to []), we skip the fetch on subsequent mounts.
    if (isSleep) {
      if (window.cachedSleepRules !== undefined && Array.isArray(window.cachedSleepRules)) return window.cachedSleepRules;
      if (window.parent && window.parent.cachedSleepRules !== undefined && Array.isArray(window.parent.cachedSleepRules)) return window.parent.cachedSleepRules;
    } else {
      if (window.cachedLogicRules !== undefined && Array.isArray(window.cachedLogicRules)) return window.cachedLogicRules;
      if (window.parent && window.parent.cachedLogicRules !== undefined && Array.isArray(window.parent.cachedLogicRules)) return window.parent.cachedLogicRules;
    }
    return null;  // null = not loaded yet; [] = loaded but empty
  }

  function _readWeatherContext() {
    var ctx = { dayTemp: '--', nightTemp: '--', wind: '--', precip: '--', sky: '--',
                tempHigh: null, tempLow: null, rain: null, hasLive: false };
    try {
      if (window.__tdWeatherService && typeof window.__tdWeatherService.getWeatherData === 'function') {
        var draft = null;
        try {
          var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
          if (raw) draft = JSON.parse(raw);
        } catch (_) {}
        var origin = (draft && draft.origin) || '';
        var source = (draft && draft.forecastSource) || 'live';
        var wData = window.__tdWeatherService.getWeatherData(origin, false, source);
        if (wData && wData.current) {
          ctx.hasLive = true;
          var c = wData.current;
          if (typeof c.temp === 'number') { ctx.tempHigh = c.temp; ctx.dayTemp = Math.round(c.temp) + '°C'; }
          if (typeof c.lo === 'number') { ctx.tempLow = c.lo; ctx.nightTemp = Math.round(c.lo) + '°C'; }
          if (typeof c.wind === 'number') ctx.wind = c.wind + ' km/h';
          if (typeof c.rain === 'number') { ctx.rain = c.rain; ctx.precip = c.rain + '%'; }
          if (wData.icon) ctx.sky = wData.icon;
          if (wData.condition) ctx.sky = wData.condition;
          if (wData.daily && wData.daily.length > 0) {
            var d0 = wData.daily[0];
            if (d0.low != null) { ctx.tempLow = d0.low; ctx.nightTemp = Math.round(d0.low) + '°C'; }
            if (d0.high != null) { ctx.tempHigh = d0.high; ctx.dayTemp = Math.round(d0.high) + '°C'; }
            if (d0.rain != null) { ctx.rain = d0.rain; ctx.precip = d0.rain + '%'; }
            if (d0.wind != null) ctx.wind = d0.wind + ' km/h';
          }
        }
      }
    } catch (_) {}
    return ctx;
  }

  function _matchesWeather(rule) {
    if (!_weatherCtx || !_weatherCtx.hasLive) return false;
    var tempLow = _weatherCtx.tempLow;
    if (tempLow == null) return false;
    // Parse the rule's temp range: e.g. "5–8°C" → { min: 5, max: 8 }
    var label = rule.temp || '';
    var norm = (window.GearLogicCore && window.GearLogicCore.normalizeTempLabel)
      ? window.GearLogicCore.normalizeTempLabel(label) : label.toLowerCase();
    var parts = norm.split('_');
    if (label.indexOf('>18') >= 0) return tempLow > 18;
    if (label.indexOf('<0') >= 0) return tempLow < 0;
    var min = parts[0] ? parseFloat(parts[0]) : NaN;
    var max = parts[1] ? parseFloat(parts[1]) : NaN;
    if (!isNaN(min) && !isNaN(max)) return tempLow >= min && tempLow <= max;
    if (!isNaN(min)) return tempLow >= min;
    return false;
  }

  // ═══ Visual mappings ════════════════════════════════════════════════════

  var TEMP_COLORS = {
    'gt18':  { bg: 'rgba(251,191,36,0.10)', border: 'rgba(251,191,36,0.18)', color: 'var(--gop-gt18, #fcd34d)', cls: 'gt18' },
    'r15':   { bg: 'rgba(251,191,36,0.08)', border: 'rgba(251,191,36,0.15)', color: 'var(--gop-r15, #fbbf24)', cls: 'gt18' },
    'r12':   { bg: 'rgba(52,211,153,0.10)', border: 'rgba(52,211,153,0.18)', color: 'var(--gop-r12, #34d399)', cls: 'r8' },
    'r8':    { bg: 'rgba(34,211,238,0.10)', border: 'rgba(34,211,238,0.18)', color: 'var(--gop-r8, #67e8f9)', cls: 'r8' },
    'r5':    { bg: 'rgba(34,211,238,0.10)', border: 'rgba(34,211,238,0.18)', color: 'var(--gop-r8, #67e8f9)', cls: 'r8' },
    'r2':    { bg: 'rgba(192,132,252,0.10)', border: 'rgba(192,132,252,0.18)', color: 'var(--gop-r2, #c4b5fd)', cls: 'r2' },
    'r0':    { bg: 'rgba(192,132,252,0.10)', border: 'rgba(192,132,252,0.18)', color: 'var(--gop-r2, #c4b5fd)', cls: 'r2' },
    'lt0':   { bg: 'rgba(248,113,113,0.10)', border: 'rgba(248,113,113,0.18)', color: 'var(--gop-lt0, #fca5a5)', cls: 'lt0' }
  };

  function _tempBadgeCls(tempLabel) {
    var label = String(tempLabel || '');
    if (label.indexOf('>18') >= 0 || label.indexOf('gt18') >= 0) return 'gt18';
    if (label.indexOf('15') >= 0) return 'gt18';
    if (label.indexOf('12') >= 0) return 'r8';
    if (label.indexOf('5') >= 0 || label.indexOf('8') >= 0) return 'r8';
    if (label.indexOf('2') >= 0) return 'r2';
    if (label.indexOf('0') >= 0) return 'r2';
    if (label.indexOf('<0') >= 0 || label.indexOf('lt0') >= 0) return 'lt0';
    return 'r8';
  }

  function _tempBadgeHtml(tempLabel, isMatch) {
    var cls = _tempBadgeCls(tempLabel);
    return '<span class="gop-temp-badge gop-tb-' + cls + (isMatch ? ' gop-tb-match' : '') + '">' + _esc(tempLabel) + '</span>';
  }

  function _actBadgeHtml(activity) {
    if (!activity || activity === '-') return '<span style="color:var(--text-tertiary,#64748b);font-size:10px;">—</span>';
    var cls = activity.toLowerCase().indexOf('run') >= 0 ? 'run' : 'hike';
    return '<span class="gop-act-badge gop-ab-' + cls + '">' + _esc(activity) + '</span>';
  }

  function _modeBadgeHtml(loadout) {
    if (!loadout) return '';
    var cls = loadout.toLowerCase().indexOf('ultra') >= 0 ? 'ultralight' : 'comfort';
    return '<span class="gop-mode-badge gop-mb-' + cls + '">' + _esc(loadout) + '</span>';
  }

  var GEAR_ICONS = {
    'active': '👕', 'static': '🧥', 'shell': '🛡️', 'bottom': '👖',
    'socks': '🧦', 'shoes': '🥾', 'gloves': '🧤', 'accessories': '🧣',
    'pad': '🛌', 'tent': '⛺', 'bag': '😴', 'base': '👕'
  };

  // ═══ Filter / Sort / Group logic ════════════════════════════════════════

  function _normalizeTempForSort(label) {
    var norm = (window.GearLogicCore && window.GearLogicCore.normalizeTempLabel)
      ? window.GearLogicCore.normalizeTempLabel(label) : String(label || '').toLowerCase();
    if (norm.indexOf('>18') >= 0) return 25;
    if (norm.indexOf('<0') >= 0) return -5;
    if (norm.indexOf('15') >= 0) return 16.5;
    if (norm.indexOf('12') >= 0) return 13.5;
    if (norm.indexOf('8') >= 0) return 10;
    if (norm.indexOf('5') >= 0) return 6.5;
    if (norm.indexOf('2') >= 0) return 3.5;
    if (norm.indexOf('0') >= 0) return 1;
    return 15;
  }

  function _filterAndSort(isSleep) {
    var rules = (isSleep ? _sleepRules : _clothingRules);
    if (!rules || !rules.length) return [];
    // Filter by activity
    if (_activeActivity !== 'all') {
      rules = rules.filter(function (r) {
        return (r.activity || '').toLowerCase().indexOf(_activeActivity.toLowerCase()) >= 0;
      });
    }
    // Filter by mode/loadout
    if (_activeMode !== 'all') {
      rules = rules.filter(function (r) {
        return (r.loadout || '').toLowerCase().indexOf(_activeMode.toLowerCase()) >= 0;
      });
    }
    // Sort
    rules.sort(function (a, b) {
      var va, vb;
      if (_sortField === 'activity') {
        va = (a.activity || '').toLowerCase();
        vb = (b.activity || '').toLowerCase();
        return _sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      } else if (_sortField === 'mode') {
        va = (a.loadout || '').toLowerCase();
        vb = (b.loadout || '').toLowerCase();
        return _sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      } else {
        va = _normalizeTempForSort(a.temp);
        vb = _normalizeTempForSort(b.temp);
        return _sortDir === 'asc' ? va - vb : vb - va;
      }
    });
    return rules;
  }

  function _groupRules(rules) {
    if (!_groupField) return { '': rules };
    var groups = {};
    for (var i = 0; i < rules.length; i++) {
      var key;
      if (_groupField === 'activity') {
        key = rules[i].activity || 'Unknown';
      } else if (_groupField === 'mode') {
        key = rules[i].loadout || 'Comfort';
      } else {
        key = rules[i].temp || 'Any';
      }
      if (!groups[key]) groups[key] = [];
      groups[key].push(rules[i]);
    }
    return groups;
  }

  // ═══ Build helpers ══════════════════════════════════════════════════════

  var CLOTHING_COLS = ['active', 'static', 'shell', 'bottom', 'socks', 'shoes', 'gloves', 'accessories'];
  var SLEEP_COLS = ['pad', 'tent', 'bag', 'base', 'accessories'];
  var CLOTHING_LABELS = { active: 'Active', static: 'Static/Carry', shell: 'Shell', bottom: 'Bottom', socks: 'Socks', shoes: 'Shoes', gloves: 'Gloves', accessories: 'Acc' };
  var SLEEP_LABELS = { pad: 'Pad', tent: 'Tent', bag: 'Bag', base: 'Base Layer', accessories: 'Acc' };

  function _buildGearCellHtml(rule, colKey, isSleep) {
    var val = (rule[colKey] || '-').toString();
    if (val === '-' || val === '—' || val === '') {
      return '<span class="gop-gear-cell gop-gear-empty">—</span>';
    }
    var items = val.split(/\s*\+\s*|\s*,\s*|\s+or\s+/);
    var parts = [];
    for (var i = 0; i < items.length; i++) {
      var itemName = items[i].trim();
      if (!itemName || itemName === '-') { parts.push('—'); continue; }
      var ico = GEAR_ICONS[colKey] || '📦';
      parts.push(
        '<span class="gop-gear-item" data-gop-key="' + _escAttr(rule.key) + '" data-gop-layer="' + _escAttr(colKey) + '" title="Tap to swap ' + _escAttr(itemName) + '">' +
        '<span class="gop-gi-ico">' + ico + '</span>' +
        '<span class="gop-gi-name">' + _esc(itemName) + '</span>' +
        '</span>'
      );
    }
    return '<div class="gop-gear-cell">' + parts.join('') + '</div>';
  }

  function _buildTableRowHtml(rule, isSleep, idx) {
    var isChecked = !!_selectedKeys[rule.key];
    var isMatch = _matchesWeather(rule);
    var cols = isSleep ? SLEEP_COLS : CLOTHING_COLS;
    var labels = isSleep ? SLEEP_LABELS : CLOTHING_LABELS;

    var html = '<tr class="gop-row' + (isChecked ? ' gop-row-selected' : '') +
      (isMatch ? ' gop-row-match' : '') + '" data-gop-key="' + _escAttr(rule.key) + '" data-gop-idx="' + idx + '">';

    // Checkbox cell
    html += '<td class="gop-td-cb"><div class="gop-row-cb' + (isChecked ? ' gop-row-cb-checked' : '') +
      '" data-gop-check="' + _escAttr(rule.key) + '" role="checkbox" aria-checked="' + (isChecked ? 'true' : 'false') + '" tabindex="0"></div></td>';

    // Temp badge
    html += '<td class="gop-td-temp">' + _tempBadgeHtml(rule.temp, isMatch) + '</td>';

    if (!isSleep) {
      html += '<td class="gop-td-act">' + _actBadgeHtml(rule.activity) + '</td>';
    }

    // Mode badge
    html += '<td class="gop-td-mode">' + _modeBadgeHtml(rule.loadout) + '</td>';

    // Gear columns
    for (var c = 0; c < cols.length; c++) {
      html += '<td class="gop-td-gear" data-gop-col="' + cols[c] + '">' +
        _buildGearCellHtml(rule, cols[c], isSleep) + '</td>';
    }

    // Actions
    html += '<td class="gop-td-actions">' +
      '<div class="gop-row-actions">' +
      '<button class="gop-act-btn" title="Edit rule" data-gop-edit="' + _escAttr(rule.key) + '">✎</button>' +
      '<button class="gop-act-btn" title="Copy rule" data-gop-copy="' + _escAttr(rule.key) + '">⇄</button>' +
      '<button class="gop-act-btn gop-act-preview" title="Preview" data-gop-preview="' + _escAttr(rule.key) + '">👁</button>' +
      '</div></td>';

    html += '</tr>';
    return html;
  }

  function _buildGridViewHtml(rules, isSleep) {
    var cols = isSleep ? SLEEP_COLS : CLOTHING_COLS;
    var labels = isSleep ? SLEEP_LABELS : CLOTHING_LABELS;
    var html = '<div class="gop-grid-view">';

    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      var isChecked = !!_selectedKeys[rule.key];
      var isMatch = _matchesWeather(rule);

      html += '<div class="gop-grid-card' + (isChecked ? ' gop-grid-selected' : '') +
        (isMatch ? ' gop-grid-match' : '') + '" data-gop-key="' + _escAttr(rule.key) + '">';

      // Header
      html += '<div class="gop-gc-head">' +
        '<div class="gop-gc-head-left">' +
        '<div class="gop-row-cb' + (isChecked ? ' gop-row-cb-checked' : '') + '" data-gop-check="' + _escAttr(rule.key) + '" role="checkbox" aria-checked="' + (isChecked ? 'true' : 'false') + '" tabindex="0"></div>' +
        _tempBadgeHtml(rule.temp, isMatch) +
        '</div>' +
        '<div class="gop-gc-badges">' +
        (!isSleep ? _actBadgeHtml(rule.activity) : '') +
        _modeBadgeHtml(rule.loadout) +
        '</div></div>';

      // Layers
      html += '<div class="gop-gc-layers">';
      var layerColors = ['var(--gop-l0, #fdba74)', 'var(--gop-lt0, #fca5a5)', 'var(--gop-l1, #93c5fd)', 'var(--gop-l2, #6ee7b7)', 'var(--gop-r2, #c4b5fd)', 'var(--gop-gt18, #fcd34d)', 'var(--gop-l3, #fda4af)', 'var(--gop-l4, #7dd3fc)'];
      for (var c = 0; c < cols.length; c++) {
        var val = (rule[cols[c]] || '-').toString();
        var isEmpty = val === '-' || val === '—' || val === '';
        var itemName = isEmpty ? '—' : val.split(/\s*\+\s*|\s*,\s*|\s+or\s+/)[0].trim();
        html += '<div class="gop-gc-layer' + (isEmpty ? ' gop-gcl-empty' : '') + '" data-gop-key="' + _escAttr(rule.key) +
          '" data-gop-layer="' + _escAttr(cols[c]) + '" title="' + _escAttr(labels[cols[c]] || cols[c]) + ': ' + _escAttr(val) + '">' +
          '<span class="gop-gcl-dot" style="background:' + (layerColors[c] || 'var(--text-secondary, #94a3b8)') + ';"></span>' +
          '<span class="gop-gcl-label">' + _esc(labels[cols[c]] || cols[c]) + '</span>' +
          '<span class="gop-gcl-name">' + _esc(itemName) + '</span>' +
          '</div>';
      }
      html += '</div>';

      // Footer
      html += '<div class="gop-gc-foot">' +
        '<span></span>' +
        '<div class="gop-gc-cta">' +
        '<button class="gop-act-btn" title="Edit" data-gop-edit="' + _escAttr(rule.key) + '">✎</button>' +
        '<button class="gop-act-btn" title="Copy" data-gop-copy="' + _escAttr(rule.key) + '">⇄</button>' +
        '<button class="gop-act-btn" title="Delete" data-gop-delete="' + _escAttr(rule.key) + '">🗑</button>' +
        '</div></div>';

      html += '</div>';
    }
    html += '</div>';
    return html;
  }

  function _buildForecastPillsHtml() {
    if (!_weatherCtx || !_weatherCtx.hasLive) return '';
    var nightClass = '';
    if (_weatherCtx.tempLow != null && _weatherCtx.tempLow < 0) nightClass = ' gop-wp-cold';
    var precipClass = '';
    if (_weatherCtx.rain != null && _weatherCtx.rain > 30) precipClass = ' gop-wp-wet';

    return '<div class="gop-wx-bar">' +
      '<span class="gop-wx-ico">🌡️</span>' +
      '<span class="gop-wx-txt">' +
        '<strong>Weather-driven rules</strong> — Live forecast matches rules below.' +
      '</span>' +
      '<div class="gop-wx-pills">' +
        '<div class="gop-wx-pill"><span class="gop-wp-l">🌡 Day</span><span class="gop-wp-v">' + _esc(_weatherCtx.dayTemp || '--') + '</span></div>' +
        '<div class="gop-wx-pill"><span class="gop-wp-l">🌙 Night</span><span class="gop-wp-v' + nightClass + '">' + _esc(_weatherCtx.nightTemp || '--') + '</span></div>' +
        '<div class="gop-wx-pill"><span class="gop-wp-l">💨 Wind</span><span class="gop-wp-v">' + _esc(_weatherCtx.wind || '--') + '</span></div>' +
        '<div class="gop-wx-pill"><span class="gop-wp-l">🌧 Precip</span><span class="gop-wp-v' + precipClass + '">' + _esc(_weatherCtx.precip || '--') + '</span></div>' +
      '</div>' +
      '</div>';
  }

  function _buildEmptyState(isSleep) {
    return '<div class="gop-empty-state">' +
      '<div class="gop-es-ico">' + (isSleep ? '🛌' : '🧥') + '</div>' +
      '<div class="gop-es-title">' + (isSleep ? 'No sleep system rules yet' : 'No clothing rules yet') + '</div>' +
      '<div class="gop-es-desc">' +
        (isSleep
          ? 'Sleep system rules map temperature ranges to recommended sleeping pads, tents, bags, and accessories.'
          : 'Clothing rules recommend specific layers based on temperature, activity, and loadout mode.') +
      '</div>' +
      '<div class="gop-es-actions">' +
        '<button class="gop-es-btn gop-es-btn-primary" data-gop-add-rule="' + (isSleep ? 'sleep' : 'clothing') + '">➕ Create First Rule</button>' +
        '<button class="gop-es-btn" data-gop-import-defaults="' + (isSleep ? 'sleep' : 'clothing') + '">📥 Import Defaults</button>' +
      '</div></div>';
  }

  function _buildBulkBar() {
    var count = Object.keys(_selectedKeys).length;
    return '<div class="gop-bulk-bar' + (count > 0 ? ' gop-bulk-visible' : '') + '" id="gop-bulk-bar">' +
      '<span class="gop-bulk-count" id="gop-bulk-count">' + count + ' selected</span>' +
      '<div class="gop-bulk-actions">' +
        '<button class="gop-bulk-btn gop-bulk-delete" id="gop-bulk-delete">🗑 Delete</button>' +
        '<button class="gop-bulk-btn gop-bulk-cancel" id="gop-bulk-cancel">Cancel</button>' +
      '</div></div>';
  }

  // ═══ Main build ═════════════════════════════════════════════════════════

  function _buildHtml(props) {
    _clothingRules = _getCachedRules(false) || [];
    _sleepRules = _getCachedRules(true) || [];
    _weatherCtx = _readWeatherContext();

    var cTotal = _clothingRules.length;
    var sTotal = _sleepRules.length;

    // ═══ CONDENSED VIEW ═══════════════════════════════════════════════════
    var html = '<div class="gop-root"><div class="sheet-condensed">';

    // Header
    html += '<div style="padding:16px 16px 10px;">' +
      '<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">' +
        '<div style="width:40px;height:40px;border-radius:12px;background:linear-gradient(135deg,rgba(6,182,212,0.2),rgba(59,130,246,0.12));border:1px solid rgba(6,182,212,0.30);display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0;">⚙️</div>' +
        '<div>' +
          '<div style="font-family:\'Outfit\',sans-serif;font-weight:850;font-size:16px;color:var(--text-primary,#f8fafc);">Gear Logic &amp; Rules</div>' +
          '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Temperature-based recommendations</div>' +
        '</div>' +
      '</div>' +
      '</div>';

    // Mini stats
    html += '<div style="padding:0 16px 12px;"><div style="display:flex;gap:8px;">' +
      '<div style="flex:1;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">' +
        '<div style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + cTotal + '</div>' +
        '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">🧥 Clothing</div></div>' +
      '<div style="flex:1;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">' +
        '<div style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + sTotal + '</div>' +
        '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">🛌 Sleep</div></div>' +
      '</div></div>';

    // Weather mini-bar
    if (_weatherCtx && _weatherCtx.hasLive) {
      html += '<div style="padding:0 16px 10px;"><div style="display:flex;gap:6px;padding:8px 10px;background:rgba(6,182,212,0.05);border:1px solid rgba(6,182,212,0.10);border-radius:10px;font-size:10px;color:var(--text-secondary,#94a3b8);align-items:center;">' +
        '<span>🌡️</span>' +
        '<span style="font-weight:700;color:var(--text-primary,#f8fafc);">' + _esc(_weatherCtx.nightTemp) + ' night</span>' +
        '<span style="margin-left:auto;font-weight:600;color:var(--accent,#06b6d4);">' +
          (function () {
            var m = 0;
            for (var ci = 0; ci < _clothingRules.length; ci++) { if (_matchesWeather(_clothingRules[ci])) m++; }
            for (var si = 0; si < _sleepRules.length; si++) { if (_matchesWeather(_sleepRules[si])) m++; }
            return m + ' rules match';
          })() +
        '</span>' +
        '</div></div>';
    }

    html += '<div style="padding:0 16px 16px;display:flex;flex-direction:column;gap:8px;">' +
      '<button type="button" id="gop-open-full" style="width:100%;padding:10px;border:1px solid rgba(6,182,212,0.4);border-radius:10px;background:linear-gradient(135deg,rgba(6,182,212,0.15),rgba(59,130,246,0.1));color:var(--accent,#06b6d4);font-size:12px;font-weight:800;cursor:pointer;font-family:\'Outfit\',sans-serif;transition:all 0.15s;">Open Full Rules Engine ⛶</button>' +
      '<button type="button" id="gop-add-rule-condensed" style="width:100%;padding:8px;border:1px solid rgba(255,255,255,0.08);border-radius:10px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:700;cursor:pointer;font-family:\'Outfit\',sans-serif;transition:all 0.15s;">➕ Add Rule</button>' +
      '</div>';

    html += '</div>'; // close .sheet-condensed

    // ═══ FULL VIEW ═════════════════════════════════════════════════════════
    html += '<div class="sheet-full-only">';

    // Hero banner — canonical shared builder (same pattern as the Celestial /
    // Discovery / Achievements full views). Rule-count stats are clickable
    // and jump to the matching tab; a live-weather side pill shows the
    // forecast low. The view toggle + ⋯ menu sit beside the hero (siblings,
    // not children) so the more-menu popover is never clipped.
    var S = (typeof window !== 'undefined' && window._sharedPanel) || null;
    var gopMatchCount = 0;
    if (_weatherCtx && _weatherCtx.hasLive) {
      for (var wci = 0; wci < _clothingRules.length; wci++) { if (_matchesWeather(_clothingRules[wci])) gopMatchCount++; }
      for (var wsi = 0; wsi < _sleepRules.length; wsi++) { if (_matchesWeather(_sleepRules[wsi])) gopMatchCount++; }
    }
    var gopHeroStats = [
      { icon: '🧥', value: cTotal, label: 'Clothing rules', accent: true, filter: 'clothing' },
      { icon: '🛌', value: sTotal, label: 'Sleep rules', filter: 'sleep' }
    ];
    if (_weatherCtx && _weatherCtx.hasLive) {
      gopHeroStats.push({ icon: '🎯', value: gopMatchCount, label: 'match forecast', warning: true });
    }
    html += '<div class="gop-hero-zone">';
    if (S && typeof S.buildHeroBanner === 'function') {
      html += S.buildHeroBanner({
        classPrefix: 'gop',
        icon: '⚙️',
        title: 'Gear Logic &amp; Rules Engine',
        stats: gopHeroStats,
        sidePill: (_weatherCtx && _weatherCtx.hasLive)
          ? { label: '🌙 Night', value: (_weatherCtx.nightTemp || '--') }
          : null
      });
    } else {
      // Fallback when _sharedPanel isn't loaded (partial shells / tests)
      html += '<div class="gop-hero">' +
        '<div class="gop-hero-ico" aria-hidden="true">⚙️</div>' +
        '<div class="gop-hero-body">' +
          '<div class="gop-hero-title">Gear Logic &amp; Rules Engine</div>' +
          '<div class="gop-hero-stats">' +
            '<span>🧥 <strong class="gop-hero-accent">' + cTotal + '</strong> Clothing rules</span>' +
            '<span>🛌 <strong>' + sTotal + '</strong> Sleep rules</span>' +
            (_weatherCtx && _weatherCtx.hasLive ? '<span>🎯 <strong class="gop-hero-warning">' + gopMatchCount + '</strong> match forecast</span>' : '') +
          '</div>' +
        '</div>' +
        (_weatherCtx && _weatherCtx.hasLive
          ? '<div class="gop-hero-pills"><div class="gop-hero-pill"><div class="gop-hero-pill-label">🌙 Night</div><b class="gop-hero-pill-val">' + _esc(_weatherCtx.nightTemp || '--') + '</b></div></div>'
          : '') +
      '</div>';
    }
    // Actions (view toggle + ⋯ menu) — siblings of the hero so the popover
    // never gets clipped. The Table/Grid toggle is the canonical shared
    // builder (same as HistoryPanel / DiscoveryPanel / Preferences full
    // panel), with a hand-rolled fallback when _sharedPanel isn't loaded.
    html += '<div class="gop-fh-actions">' +
      (S && typeof S.buildViewToggle === 'function'
        ? S.buildViewToggle('🃏 Grid', '📋 Table', _viewMode)
        : '<div class="panel-view-toggle" role="group" aria-label="View mode">' +
            '<button class="panel-view-chip' + (_viewMode === 'grid' ? ' active' : '') + '" data-view="grid" type="button">🃏 Grid</button>' +
            '<button class="panel-view-chip' + (_viewMode === 'table' ? ' active' : '') + '" data-view="table" type="button">📋 Table</button>' +
          '</div>') +
      '<div class="gop-more-wrap">' +
        '<button class="gop-more-btn" id="gop-more-btn" aria-label="More actions">⋯</button>' +
        '<div class="gop-more-menu" id="gop-more-menu">' +
          '<button class="gop-more-item" data-gop-import-csv="' + _activeTab + '"><span class="gop-mi-ic">📥</span>Import CSV</button>' +
          '<button class="gop-more-item" data-gop-export-csv="' + _activeTab + '"><span class="gop-mi-ic">📤</span>Export CSV</button>' +
          '<div class="gop-more-sep"></div>' +
          '<label style="display:flex;align-items:center;gap:8px;padding:4px 8px;cursor:pointer;font-size:11px;color:var(--text-secondary,#94a3b8);">' +
          '<input type="checkbox" class="gop-ov-clear" style="accent-color:var(--accent,#06b6d4);">' +
          'Remove existing data first' +
          '</label>' +
          '<div class="gop-more-sep"></div>' +
          '<button class="gop-more-item" id="gop-more-add-rule"><span class="gop-mi-ic">➕</span>Add New Rule</button>' +
          '<button class="gop-more-item" data-gop-import-defaults="' + _activeTab + '"><span class="gop-mi-ic">🔄</span>Import Defaults</button>' +
        '</div>' +
      '</div>' +
      '</div>';
    html += '</div>'; // .gop-hero-zone

    // Tabs
    html += '<div class="gop-tab-bar">' +
      '<button class="gop-tab' + (_activeTab === 'clothing' ? ' gop-tab-active' : '') + '" data-gop-tab="clothing">' +
        '<span class="gop-tb-ico">🧥</span>Clothing &amp; Activities<span class="gop-tb-cnt">' + cTotal + '</span></button>' +
      '<button class="gop-tab' + (_activeTab === 'sleep' ? ' gop-tab-active' : '') + '" data-gop-tab="sleep">' +
        '<span class="gop-tb-ico">🛌</span>Sleep System<span class="gop-tb-cnt">' + sTotal + '</span></button>' +
      '</div>';

    // Weather bar
    html += _buildForecastPillsHtml();

    // Toolbar
    var isSleep = _activeTab === 'sleep';
    var filtered = _filterAndSort(isSleep);
    html += '<div class="gop-toolbar">' +
      '<div class="gop-tb-left">' +
        (!isSleep ? '<button class="gop-fl-drop' + (_activeActivity !== 'all' ? ' gop-fl-active' : '') + '" id="gop-fl-activity">Activity<span class="gop-fl-arrow">▾</span></button>' : '') +
        '<button class="gop-fl-drop' + (_activeMode !== 'all' ? ' gop-fl-active' : '') + '" id="gop-fl-mode">Mode<span class="gop-fl-arrow">▾</span></button>' +
        '<button class="gop-sg-pill' + (_groupField === 'temp' ? ' gop-sg-active' : '') + '" data-gop-group="temp">Group: Temp</button>' +
        (!isSleep ? '<button class="gop-sg-pill' + (_groupField === 'activity' ? ' gop-sg-active' : '') + '" data-gop-group="activity">Group: Activity</button>' : '') +
        '<button class="gop-sg-pill' + (_groupField === 'mode' ? ' gop-sg-active' : '') + '" data-gop-group="mode">Group: Mode</button>' +
        (_groupField ? '<button class="gop-sg-pill" data-gop-group="">✕ Clear</button>' : '') +
      '</div>' +
      '<div class="gop-tb-right">' +
        '<button class="gop-select-all-btn" id="gop-select-all">' +
          (Object.keys(_selectedKeys).filter(function (k) { return _filterAndSort(isSleep).some(function (r) { return r.key === k; }); }).length > 0
            ? 'Deselect All' : 'Select All') +
        '</button>' +
        '<span class="gop-sg-pill' + (_sortField === 'temp' ? ' gop-sg-active' : '') + '" data-gop-sort="temp">Sort: Temp<span class="gop-sg-arr">' + (_sortField === 'temp' ? (_sortDir === 'asc' ? '↑' : '↓') : '') + '</span></span>' +
      '</div>' +
      '</div>';

    // Bulk bar
    html += _buildBulkBar();

    // Content area
    html += '<div class="gop-content" id="gop-content-area">';

    if (filtered.length === 0) {
      html += _buildEmptyState(isSleep);
    } else if (_viewMode === 'table') {
      // Build grouped table
      var groups = _groupRules(filtered);
      var groupKeys = Object.keys(groups);
      if (_groupField === 'temp') {
        // Sort temp groups coldest first
        groupKeys.sort(function (a, b) {
          return _normalizeTempForSort(b) - _normalizeTempForSort(a);
        });
      }

      for (var gi = 0; gi < groupKeys.length; gi++) {
        var gk = groupKeys[gi];
        var gr = groups[gk];

        if (gk) {
          var gkIcon = (window.GearLogicCore && window.GearLogicCore.getTempIconFromLabel)
            ? window.GearLogicCore.getTempIconFromLabel(gk) : '🌡️';
          html += '<div class="gop-group-hdr">' +
            '<span class="gop-gh-label">' + gkIcon + ' ' + _esc(gk) + '</span>' +
            '<span class="gop-gh-cnt">' + gr.length + ' rule' + (gr.length !== 1 ? 's' : '') + '</span>' +
            '</div>';
        }

        html += '<div class="gop-table-wrap"><table class="gop-table">' +
          '<thead><tr>' +
          '<th class="gop-th-cb"><div class="gop-row-cb gop-hdr-cb" data-gop-select-group="' + _escAttr(gk) + '" role="checkbox" tabindex="0"></div></th>' +
          '<th class="gop-th-temp">Temp' + (_sortField === 'temp' ? ' <span class="gop-sort-arr">' + (_sortDir === 'asc' ? '↑' : '↓') + '</span>' : '') + '</th>' +
          (!isSleep ? '<th class="gop-th-act">Activity' + (_sortField === 'activity' ? ' <span class="gop-sort-arr">' + (_sortDir === 'asc' ? '↑' : '↓') + '</span>' : '') + '</th>' : '') +
          '<th class="gop-th-mode">Mode' + (_sortField === 'mode' ? ' <span class="gop-sort-arr">' + (_sortDir === 'asc' ? '↑' : '↓') + '</span>' : '') + '</th>';

        var colDefs = isSleep ? SLEEP_COLS : CLOTHING_COLS;
        var colLabels = isSleep ? SLEEP_LABELS : CLOTHING_LABELS;
        for (var cd = 0; cd < colDefs.length; cd++) {
          html += '<th class="gop-th-gear">' + _esc(colLabels[colDefs[cd]] || colDefs[cd]) + '</th>';
        }

        html += '<th class="gop-th-act"></th></tr></thead><tbody>';

        for (var ri = 0; ri < gr.length; ri++) {
          html += _buildTableRowHtml(gr[ri], isSleep, ri);
        }

        html += '</tbody></table></div>';
      }
    } else {
      html += _buildGridViewHtml(filtered, isSleep);
    }

    html += '</div>'; // .gop-content

    html += '</div>'; // .sheet-full-only
    html += '</div>'; // .gop-root

    return html;
  }

  // ═══ Event binding ══════════════════════════════════════════════════════

  function _updateGearBadge() {
    // Phase 1 (reactive badge system): announce on the app event bus —
    // the rail subscribes to gear:updated and re-syncs its badge.
    var count = 0;
    if (window.appDataStore && typeof window.appDataStore.getGearList === 'function') {
      try { var list = window.appDataStore.getGearList(); count = Array.isArray(list) ? list.length : 0; } catch (_) {}
    }
    if (typeof window !== 'undefined' && window.globalAppEventBus &&
        typeof window.globalAppEventBus.emit === 'function') {
      try {
        window.globalAppEventBus.emit('gear:updated', { tabId: 'gear-optimizer', count: count });
      } catch (_) { /* best-effort */ }
    }
    // Phase 3 (reactive badge system): also announce the keyed store
    // notification so store subscribers (dashboard GearCloset/Gear widgets,
    // inspector GearFull) refresh without knowing about the bus.
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.notify === 'function') {
      try { window.appDataStore.notify('gear'); } catch (_) { /* best-effort */ }
    }
  }

  function _softRefresh(container, props) {
    if (!container) return;
    var gopRoot = container.querySelector('.gop-root') || container;
    gopRoot.innerHTML = _buildHtml(props);
    _bindEvents(gopRoot, props);
    _updateGearBadge();
  }

  function _toggleCheckbox(key) {
    if (_selectedKeys[key]) {
      delete _selectedKeys[key];
    } else {
      _selectedKeys[key] = true;
    }
  }

  function _updateBulkBar(container) {
    var bar = container.querySelector('#gop-bulk-bar');
    if (!bar) return;
    var countEl = container.querySelector('#gop-bulk-count');
    var count = Object.keys(_selectedKeys).length;
    if (count > 0) {
      bar.classList.add('gop-bulk-visible');
      if (countEl) countEl.textContent = count + ' selected';
    } else {
      bar.classList.remove('gop-bulk-visible');
    }
  }

  function _executeBulkDelete(container) {
    var isSleep = _activeTab === 'sleep';
    var section = isSleep ? 'sleep' : 'clothing';
    var keys = Object.keys(_selectedKeys);
    if (keys.length === 0) return;

    if (typeof window.globalShowDeleteConfirmModal === 'function') {
      window.globalShowDeleteConfirmModal({
        title: 'Delete ' + keys.length + ' Rule' + (keys.length > 1 ? 's' : ''),
        message: 'Are you sure you want to delete ' + keys.length + ' rule' + (keys.length > 1 ? 's' : '') + '? This cannot be undone.',
        confirmLabel: 'Delete',
        onConfirm: function () {
          _doDeleteBulk(section, keys, container);
        }
      });
    }
  }

  function _doDeleteBulk(section, keys, container) {
    // Filter cached arrays in place so remaining rules survive the soft refresh
    if (window.cachedLogicRules && Array.isArray(window.cachedLogicRules)) {
      window.cachedLogicRules = window.cachedLogicRules.filter(function (r) {
        return keys.indexOf(r.key) === -1;
      });
    }
    if (window.cachedSleepRules && Array.isArray(window.cachedSleepRules)) {
      window.cachedSleepRules = window.cachedSleepRules.filter(function (r) {
        return keys.indexOf(r.key) === -1;
      });
    }
    window.cachedLogicHtml = null;

    // Delete each key via RPC
    var remaining = keys.length;
    function onDone() {
      remaining--;
      if (remaining <= 0) {
        _selectedKeys = {};
        if (typeof window.globalUpdateGlmStatsAndFilters === 'function') {
          window.globalUpdateGlmStatsAndFilters();
        }
        _softRefresh(container, null);
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(keys.length + ' rules deleted.');
        }
      }
    }
    for (var i = 0; i < keys.length; i++) {
      if (window.API && typeof window.API.rpc === 'function') {
        window.API.rpc('deleteLogicRule', section, keys[i]).then(onDone).catch(function () { onDone(); });
      } else {
        // Use the existing global function
        try { window.globalDeleteLogicRuleRow(section, keys[i]); } catch (_) {}
        onDone();
      }
    }
  }

  function _bindEvents(container, props) {
    // Shared panel helpers (canonical builders/wiring) with fallback.
    var S = (typeof window !== 'undefined' && window._sharedPanel) || null;

    // ── Open Full button ──────────────────────────────────────────
    var openFullBtn = container.querySelector('#gop-open-full');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', function () {
        var wrapper = container.closest ? container.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Refresh helper for after-add-rule callbacks ────────────
    var _onRuleAdded = function () {
      // Invalidate caches so _fetchRulesFromServer re-fetches fresh data
      // from MongoDB (same pattern as importDefaults + importCsv handlers).
      window.cachedLogicRules = undefined;
      window.cachedSleepRules = undefined;
      _fetchRulesFromServer(container, props);
    };

    // ── Add Rule (condensed) ─────────────────────────────────────
    var addRuleBtn = container.querySelector('#gop-add-rule-condensed');
    if (addRuleBtn) {
      addRuleBtn.addEventListener('click', function () {
        if (typeof window.globalAddNewLogicRulePrompt === 'function') {
          window.globalAddNewLogicRulePrompt(_activeTab === 'sleep' ? 'sleep' : 'clothing', null, _onRuleAdded);
        }
      });
    }

    // ── Tabs ─────────────────────────────────────────────────────
    var tabs = container.querySelectorAll('[data-gop-tab]');
    for (var t = 0; t < tabs.length; t++) {
      (function (tab) {
        tab.addEventListener('click', function () {
          _activeTab = tab.getAttribute('data-gop-tab');
          _selectedKeys = {};
          _saveViewState();
          _softRefresh(container, props);
        });
      })(tabs[t]);
    }

    // ── Hero stat buttons → jump to tab (canonical buildHeroBanner filter) ──
    var heroStats = container.querySelectorAll('.gop-hero-stat');
    for (var hs = 0; hs < heroStats.length; hs++) {
      (function (statBtn) {
        statBtn.addEventListener('click', function () {
          var target = statBtn.getAttribute('data-filter');
          if (target === 'clothing' || target === 'sleep') {
            _activeTab = target;
            _selectedKeys = {};
            _saveViewState();
            _softRefresh(container, props);
          }
        });
      })(heroStats[hs]);
    }

    // The shared builder renders side pills as role=button; the 🌙 Night
    // pill here is purely informational, so drop the fake-button semantics
    // (keeps it out of the tab order and off screen-reader button lists).
    var gopPills = container.querySelectorAll('.gop-hero-pill');
    for (var gp = 0; gp < gopPills.length; gp++) {
      gopPills[gp].removeAttribute('role');
      gopPills[gp].removeAttribute('tabindex');
    }

    // ── View toggle ──────────────────────────────────────────────
    // Canonical shared wiring (S.wireViewToggle reads data-view chips and
    // toggles .active + aria-pressed); falls back to manual wiring when
    // _sharedPanel isn't loaded (partial shells / tests).
    if (S && typeof S.wireViewToggle === 'function') {
      S.wireViewToggle(container, function (view) {
        _viewMode = view === 'table' ? 'table' : 'grid';
        _saveViewState();
        _softRefresh(container, props);
      });
    } else {
      var viewBtns = container.querySelectorAll('[data-view]');
      for (var v = 0; v < viewBtns.length; v++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            _viewMode = btn.getAttribute('data-view');
            _saveViewState();
            _softRefresh(container, props);
          });
        })(viewBtns[v]);
      }
    }

    // ── More menu ────────────────────────────────────────────────
    var moreBtn = container.querySelector('#gop-more-btn');
    var moreMenu = container.querySelector('#gop-more-menu');
    if (moreBtn && moreMenu) {
      moreBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        // Update data attributes before showing
        var items = moreMenu.querySelectorAll('[data-gop-import-csv],[data-gop-export-csv],[data-gop-import-defaults]');
        for (var mi = 0; mi < items.length; mi++) {
          var attr = items[mi].getAttribute('data-gop-import-csv') !== null ? 'data-gop-import-csv'
            : items[mi].getAttribute('data-gop-export-csv') !== null ? 'data-gop-export-csv' : 'data-gop-import-defaults';
          items[mi].setAttribute(attr, _activeTab);
        }
        moreMenu.classList.toggle('gop-menu-show');
      });
      // Close menu on outside click — use named handler + { once: true } to avoid listener leak.
      // Re-register on each toggle via the mousedown capture phase.
      moreBtn.addEventListener('click', function _closeOnOutside() {
        function handler(ev) {
          if (!moreMenu.classList.contains('gop-menu-show')) return;
          if (moreBtn.contains(ev.target) || moreMenu.contains(ev.target)) return;
          moreMenu.classList.remove('gop-menu-show');
          document.removeEventListener('click', handler, true);
        }
        if (moreMenu.classList.contains('gop-menu-show')) {
          document.addEventListener('click', handler, true);
        } else {
          document.removeEventListener('click', handler, true);
        }
      });
    }

    // ── More menu items ──────────────────────────────────────────
    var importCsvBtns = container.querySelectorAll('[data-gop-import-csv]');
    for (var ic = 0; ic < importCsvBtns.length; ic++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var section = btn.getAttribute('data-gop-import-csv') || _activeTab;
          // Open the onboarding import dialog with our own onComplete so we can
          // soft-refresh after the import updates cachedLogicRules/cachedSleepRules.
          // globalTriggerCSVRuleImport hardcodes its own onComplete (which calls
          // loadGearLogicManager), so we call globalOpenOnboardingImportDialog
          // directly to inject both the default refresh AND our panel refresh.
          if (typeof window.globalOpenOnboardingImportDialog === 'function') {
            window.globalOpenOnboardingImportDialog({
              expectedType: section,
              onComplete: function () {
                // Invalidate caches so _fetchRulesFromServer re-fetches fresh
                // data from MongoDB (same pattern as the importDefaults handler).
                window.cachedLogicRules = undefined;
                window.cachedSleepRules = undefined;
                _fetchRulesFromServer(container, props);
              }
            });
          } else if (typeof window.globalTriggerCSVRuleImport === 'function') {
            // Fallback to the convenience wrapper (won't auto-refresh our panel).
            window.globalTriggerCSVRuleImport(section);
          } else {
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast('CSV import unavailable. Try refreshing the page.');
            }
          }
        });
      })(importCsvBtns[ic]);
    }

    var exportCsvBtns = container.querySelectorAll('[data-gop-export-csv]');
    for (var ec = 0; ec < exportCsvBtns.length; ec++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var section = btn.getAttribute('data-gop-export-csv') || _activeTab;
          // Delegate to the existing CSV export infrastructure in logicTuner.html.
          // globalExportCSV shows a confirmation modal, fetches rules via API.rpc('exportLogicRules'),
          // builds CSV content, and triggers a browser download.
          if (typeof window.globalExportCSV === 'function') {
            window.globalExportCSV(section);
          } else if (window.API && typeof window.API.rpc === 'function') {
            // Fallback: fetch rules directly and trigger download
            window.API.rpc('exportLogicRules', section).then(function (values) {
              if (!values || values.length === 0) {
                if (typeof window.globalShowToast === 'function') {
                  window.globalShowToast('No rules found to export.');
                }
                return;
              }
              var csvContent = values.map(function (row) {
                return row.map(function (val) {
                  var str = (val === null || val === undefined) ? '' : String(val);
                  if (str.indexOf(',') >= 0 || str.indexOf('"') >= 0 || str.indexOf('\n') >= 0) {
                    return '"' + str.replace(/"/g, '""') + '"';
                  }
                  return str;
                }).join(',');
              }).join('\n');
              var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
              var url = URL.createObjectURL(blob);
              var link = document.createElement('a');
              link.setAttribute('href', url);
              link.setAttribute('download', 'item_recommendation_' + section + '_rules.csv');
              link.style.visibility = 'hidden';
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
              if (typeof window.globalShowToast === 'function') {
                window.globalShowToast('CSV exported successfully!');
              }
            }).catch(function (err) {
              if (typeof window.globalShowToast === 'function') {
                window.globalShowToast('Export failed: ' + ((err && err.message) || err));
              }
            });
          } else {
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast('CSV export unavailable. Try refreshing the page.');
            }
          }
        });
      })(exportCsvBtns[ec]);
    }

    // Add Rule from more menu
    var moreAddRule = container.querySelector('#gop-more-add-rule');
    if (moreAddRule) {
      moreAddRule.addEventListener('click', function () {
        if (typeof window.globalAddNewLogicRulePrompt === 'function') {
          window.globalAddNewLogicRulePrompt(_activeTab === 'sleep' ? 'sleep' : 'clothing', null, _onRuleAdded);
        }
      });
    }

    // Import Defaults
    var importDefaultBtns = container.querySelectorAll('[data-gop-import-defaults]');
    for (var idf = 0; idf < importDefaultBtns.length; idf++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var section = btn.getAttribute('data-gop-import-defaults');
          if (typeof window.globalImportDefaultRules === 'function') {
            var clearFirst = container.querySelector('.gop-ov-clear');
            if (clearFirst && clearFirst.checked) {
              window.cachedLogicRules = undefined;
              window.cachedSleepRules = undefined;
            }
            window.cachedLogicRules = undefined;
            window.cachedSleepRules = undefined;
            window.globalImportDefaultRules(section, function () {
              _fetchRulesFromServer(container, props);
            });
          }
        });
      })(importDefaultBtns[idf]);
    }

    // Empty state buttons
    var addRuleEmptyBtns = container.querySelectorAll('[data-gop-add-rule]');
    for (var are = 0; are < addRuleEmptyBtns.length; are++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var section = btn.getAttribute('data-gop-add-rule');
          if (typeof window.globalAddNewLogicRulePrompt === 'function') {
            window.globalAddNewLogicRulePrompt(section, null, _onRuleAdded);
          }
        });
      })(addRuleEmptyBtns[are]);
    }

    // ── Group / Sort pills ──────────────────────────────────────
    var groupPills = container.querySelectorAll('[data-gop-group]');
    for (var gp = 0; gp < groupPills.length; gp++) {
      (function (pill) {
        pill.addEventListener('click', function () {
          _groupField = pill.getAttribute('data-gop-group') || '';
          if (_groupField === '') _groupField = '';
          _saveViewState();
          _softRefresh(container, props);
        });
      })(groupPills[gp]);
    }

    var sortPills = container.querySelectorAll('[data-gop-sort]');
    for (var sp = 0; sp < sortPills.length; sp++) {
      (function (pill) {
        pill.addEventListener('click', function () {
          var field = pill.getAttribute('data-gop-sort');
          if (_sortField === field) {
            _sortDir = _sortDir === 'asc' ? 'desc' : 'asc';
          } else {
            _sortField = field;
            _sortDir = 'asc';
          }
          _saveViewState();
          _softRefresh(container, props);
        });
      })(sortPills[sp]);
    }

    // Table header sort clicks
    var thSorts = container.querySelectorAll('[data-gop-sort]');
    // Already handled above via sortPills

    // ── Row checkboxes ──────────────────────────────────────────
    var rowCbs = container.querySelectorAll('[data-gop-check]');
    for (var rc = 0; rc < rowCbs.length; rc++) {
      (function (cb) {
        cb.addEventListener('click', function (e) {
          e.stopPropagation();
          var key = cb.getAttribute('data-gop-check');
          _toggleCheckbox(key);
          _updateBulkBar(container);
          // Toggle visual state
          if (_selectedKeys[key]) {
            cb.classList.add('gop-row-cb-checked');
            cb.setAttribute('aria-checked', 'true');
          } else {
            cb.classList.remove('gop-row-cb-checked');
            cb.setAttribute('aria-checked', 'false');
          }
        });
      })(rowCbs[rc]);
    }

    // ── Select All ───────────────────────────────────────────────
    var selectAllBtn = container.querySelector('#gop-select-all');
    if (selectAllBtn) {
      selectAllBtn.addEventListener('click', function () {
        var isSleep = _activeTab === 'sleep';
        var filtered = _filterAndSort(isSleep);
        var allSelected = filtered.every(function (r) { return !!_selectedKeys[r.key]; });
        if (allSelected) {
          _selectedKeys = {};
        } else {
          for (var i = 0; i < filtered.length; i++) {
            _selectedKeys[filtered[i].key] = true;
          }
        }
        _softRefresh(container, props);
      });
    }

    // ── Bulk bar buttons ─────────────────────────────────────────
    var bulkDelete = container.querySelector('#gop-bulk-delete');
    if (bulkDelete) {
      bulkDelete.addEventListener('click', function () { _executeBulkDelete(container); });
    }
    var bulkCancel = container.querySelector('#gop-bulk-cancel');
    if (bulkCancel) {
      bulkCancel.addEventListener('click', function () {
        _selectedKeys = {};
        _softRefresh(container, props);
      });
    }

    // ── Individual gear item clicks (swap) ──────────────────────
    //    Opens the gear preview dialog directly with in-memory rule data,
    //    bypassing globalShowRowPreview which relies on old DOM row format.
    var gearItems = container.querySelectorAll('.gop-gear-item, .gop-gc-layer');
    for (var gi2 = 0; gi2 < gearItems.length; gi2++) {
      (function (el) {
        el.addEventListener('click', function (e) {
          e.stopPropagation();
          var key = el.getAttribute('data-gop-key');
          var layer = el.getAttribute('data-gop-layer');
          var isSleep = _activeTab === 'sleep';
          if (key && layer) _openRulePreview(key, isSleep, container, props);
        });
      })(gearItems[gi2]);
    }

    // ── Row action buttons ───────────────────────────────────────
    var editBtns = container.querySelectorAll('[data-gop-edit]');
    for (var eb = 0; eb < editBtns.length; eb++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var key = btn.getAttribute('data-gop-edit');
          var isSleep = _activeTab === 'sleep';
          if (key) _openRulePreview(key, isSleep, container, props);
        });
      })(editBtns[eb]);
    }

    var copyBtns = container.querySelectorAll('[data-gop-copy]');
    for (var cp = 0; cp < copyBtns.length; cp++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var key = btn.getAttribute('data-gop-copy');
          if (key && typeof window.globalCopyLogicRule === 'function') {
            window.globalCopyLogicRule(key);
          }
        });
      })(copyBtns[cp]);
    }

    var deleteBtns = container.querySelectorAll('[data-gop-delete]');
    for (var db = 0; db < deleteBtns.length; db++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var key = btn.getAttribute('data-gop-delete');
          var isSleep = _activeTab === 'sleep';
          if (key && typeof window.globalDeleteLogicRuleRow === 'function') {
            // ── Immediately filter the cached arrays so the soft refresh
            //     doesn't resurrect the deleted rule. globalDeleteLogicRuleRow
            //     handles the RPC + localStorage tombstone asynchronously.
            if (window.cachedLogicRules && Array.isArray(window.cachedLogicRules)) {
              window.cachedLogicRules = window.cachedLogicRules.filter(function (r) { return r.key !== key; });
            }
            if (window.cachedSleepRules && Array.isArray(window.cachedSleepRules)) {
              window.cachedSleepRules = window.cachedSleepRules.filter(function (r) { return r.key !== key; });
            }
            window.cachedLogicHtml = null;
            // Remove from _selectedKeys so the bulk bar doesn't count a deleted row.
            delete _selectedKeys[key];
            window.globalDeleteLogicRuleRow(isSleep ? 'sleep' : 'clothing', key, function () {
              _clothingRules = _getCachedRules(false);
              _sleepRules = _getCachedRules(true);
              _softRefresh(container, props);
            });
          }
        });
      })(deleteBtns[db]);
    }

    var previewBtns = container.querySelectorAll('[data-gop-preview]');
    for (var pb = 0; pb < previewBtns.length; pb++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var key = btn.getAttribute('data-gop-preview');
          var isSleep = _activeTab === 'sleep';
          if (key) _openRulePreview(key, isSleep, container, props);
        });
      })(previewBtns[pb]);
    }

    // Phase 137: reset-override handler retired — edits apply directly to rule rows.
  // (Formerly resetBtns handler for globalResetCellFromRule)

    // ── Helper: open a rule preview from in-memory cache ─────────
    //    globalShowRowPreview relies on old DOM rows (logic-row-{key})
    //    which don't exist in this panel. Instead we look up the rule
    //    from _clothingRules/_sleepRules and call globalShowGearPreview
    //    directly with the rule's in-memory data.
    function _openRulePreview(key, isSleep, container, props) {
      var rules = isSleep ? _sleepRules : _clothingRules;
      var rule = null;
      for (var ri = 0; ri < rules.length; ri++) {
        if (rules[ri].key === key) { rule = rules[ri]; break; }
      }
      if (!rule) {
        // Fall back to the old path if rule not found in memory (e.g. stale key).
        if (typeof window.globalShowRowPreview === 'function') {
          window.globalShowRowPreview(key, isSleep, null, true);
        }
        return;
      }

      // Resolve globalShowGearPreview across realms.
      var previewFn = (typeof window.globalShowGearPreview === 'function' && window.globalShowGearPreview)
                    || (window.parent && typeof window.parent.globalShowGearPreview === 'function' && window.parent.globalShowGearPreview)
                    || null;
      if (!previewFn) {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('Gear preview not available. Try refreshing the page.');
        }
        return;
      }

      // Build gear object from rule properties.
      var cols = isSleep ? SLEEP_COLS : CLOTHING_COLS;
      var gear = {};
      for (var ci = 0; ci < cols.length; ci++) {
        gear[cols[ci]] = (rule[cols[ci]] || '-').toString();
      }

      previewFn({
        key: key,
        isSleep: isSleep,
        activityText: isSleep ? (rule.loadout || 'comfort') : (rule.activity || 'All'),
        tempText: rule.temp || 'any',
        activityStyles: '',
        tempStyles: '',
        gear: gear,
        isEditable: true,
        loadout: rule.loadout || 'comfort',
        onSave: function (updatedGear, newAct, newTemp, newLoadout) {
          // Phase 137: edits apply directly to the rule row (no override layer).

          // Persist to server.
          if (window.API && typeof window.API.rpc === 'function') {
            window.API.rpc('updateGearOverride', isSleep ? 'sleep' : 'clothing', key, updatedGear)
              .then(function () {
                if (typeof window.globalShowToast === 'function') {
                  window.globalShowToast('✅ Rule updated!');
                }
                window.cachedLogicRules = undefined;
                window.cachedSleepRules = undefined;
                _fetchRulesFromServer(container, props);
              })
              .catch(function (err) {
                if (typeof window.globalShowToast === 'function') {
                  window.globalShowToast('Save failed: ' + ((err && err.message) || err), 'error');
                }
              });
          } else {
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast('✅ Rule updated locally.');
            }
            window.cachedLogicRules = undefined;
            window.cachedSleepRules = undefined;
            _fetchRulesFromServer(container, props);
          }
        }
      });
    }

    // ── Filter dropdown toggles ──────────────────────────────────
    var flActivity = container.querySelector('#gop-fl-activity');
    if (flActivity) {
      flActivity.addEventListener('click', function () {
        var activities = ['all', 'Hiking', 'Running', 'Camping', 'Climbing'];
        var curIdx = activities.indexOf(_activeActivity);
        curIdx = (curIdx + 1) % activities.length;
        _activeActivity = activities[curIdx];
        _softRefresh(container, props);
      });
    }
    var flMode = container.querySelector('#gop-fl-mode');
    if (flMode) {
      flMode.addEventListener('click', function () {
        var modes = ['all', 'comfort', 'ultralight'];
        var curIdx = modes.indexOf(_activeMode);
        curIdx = (curIdx + 1) % modes.length;
        _activeMode = modes[curIdx];
        _softRefresh(container, props);
      });
    }
  }

  // ═══ CSS Injection ═════════════════════════════════════════════════════

  var _cssInjected = false;
  function _injectCss() {
    if (_cssInjected) return;
    if (typeof document === 'undefined') return;
    _cssInjected = true;
    var style = document.createElement('style');
    style.id = 'gop-panel-styles';
    style.textContent = [
      /* ── Root ──────────────────────────────── */
      '.gop-root { font-family: \'Inter\', -apple-system, BlinkMacSystemFont, sans-serif; }',

      /* ── Hero zone + banner (canonical buildHeroBanner, classPrefix 'gop') ── */
      '.gop-hero-zone { display: flex; align-items: center; gap: 14px; padding: 18px 22px 12px; position: relative; flex-wrap: wrap; }',
      '.gop-hero-zone > .gop-hero { flex: 1; min-width: 260px; margin-bottom: 0; }',
      '.gop-hero { position: relative; overflow: hidden; display: flex; align-items: center; gap: 16px; flex-wrap: wrap; background: linear-gradient(135deg, rgba(6,182,212,0.10), rgba(59,130,246,0.06)); border: 1px solid rgba(6,182,212,0.18); border-radius: var(--radius-lg, 16px); padding: 14px 18px; box-shadow: 0 0 24px rgba(6,182,212,0.06); }',
      '.gop-hero::before { content: \'\'; position: absolute; inset: 0 0 auto 0; height: 3px; background: linear-gradient(90deg, var(--gop-grad1, #22d3ee) 0%, var(--gop-grad2, #60a5fa) 35%, var(--gop-grad3, #c084fc) 65%, var(--gop-r15, #fbbf24) 100%); opacity: 0.85; box-shadow: 0 0 14px rgba(6,182,212,0.25); }',
      '.gop-hero-ico { width: 52px; height: 52px; border-radius: 14px; background: linear-gradient(135deg, rgba(6,182,212,0.20), rgba(96,165,250,0.12)); display: grid; place-items: center; font-size: 26px; flex-shrink: 0; box-shadow: 0 0 24px rgba(6,182,212,0.12); }',
      '.gop-hero-body { flex: 1; min-width: 0; }',
      '.gop-hero-title { font-family: \'Outfit\', sans-serif; font-weight: 800; font-size: 18px; color: var(--text-primary, #f8fafc); margin-bottom: 6px; }',
      '.gop-hero-stats { display: flex; flex-direction: row; flex-wrap: nowrap; align-items: center; gap: 16px; font-size: 12px; color: var(--text-secondary, #94a3b8); }',
      '.gop-hero-stats strong { font-weight: 800; font-family: \'Outfit\', sans-serif; color: var(--text-primary, #f8fafc); }',
      '.gop-hero-accent { color: var(--accent, #06b6d4) !important; }',
      '.gop-hero-warning { color: var(--warning, #f59e0b) !important; }',
      '.gop-hero-stat { background: transparent; border: 0; padding: 4px 8px; margin: -4px -4px; border-radius: 6px; cursor: pointer; font: inherit; color: inherit; display: inline-flex; align-items: center; gap: 0; white-space: nowrap; transition: background 0.15s ease, transform 0.15s ease; min-height: 32px; }',
      '.gop-hero-stat:hover { background: rgba(6,182,212,0.10); }',
      '.gop-hero-stat:active { transform: translateY(1px); }',
      '.gop-hero-stat:focus-visible { outline: 2px solid var(--accent, #06b6d4); outline-offset: 2px; }',
      '.gop-hero-pills { display: flex; gap: 8px; flex-shrink: 0; }',
      '.gop-hero-pill { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 12px; border-radius: 8px; background: rgba(15,20,35,0.6); border: 1px solid rgba(255,255,255,0.07); }',
      '.gop-hero-pill-label { font-size: 7px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: var(--text-tertiary, #64748b); }',
      '.gop-hero-pill-val { font-family: \'Outfit\', sans-serif; font-weight: 850; font-size: 13px; color: var(--gop-r8, #67e8f9); }',
      '.gop-fh-actions { display: flex; gap: 8px; align-items: center; flex-shrink: 0; }',

      /* ── View toggle ──────────────────────── */
      // View toggle CSS now uses shared .panel-view-toggle from _panel-primitives.css
      // View toggle button CSS now uses shared .panel-view-chip from _panel-primitives.css

      /* ── More menu ─────────────────────────── */
      '.gop-more-wrap { position: relative; }',
      '.gop-more-btn { width: 36px; height: 36px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.10); background: rgba(255,255,255,0.03); color: var(--text-secondary, #94a3b8); font-size: 17px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.15s; font-family: inherit; }',
      '.gop-more-btn:hover { background: rgba(6,182,212,0.10); color: var(--accent, #06b6d4); border-color: rgba(6,182,212,0.25); }',
      '.gop-more-menu { display: none; position: absolute; right: 0; top: 44px; z-index: 50; min-width: 200px; background: rgba(10,15,28,0.96); border: 1px solid rgba(255,255,255,0.10); border-radius: var(--radius, 12px); padding: 6px; box-shadow: 0 20px 50px rgba(0,0,0,0.6); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); flex-direction: column; gap: 2px; }',
      '.gop-more-menu.gop-menu-show { display: flex; }',
      '.gop-more-item { display: flex; align-items: center; gap: 9px; padding: 9px 11px; border-radius: 7px; font-size: 11.5px; font-weight: 600; color: var(--text-secondary, #94a3b8); cursor: pointer; transition: all 0.10s; border: none; background: none; font-family: inherit; width: 100%; text-align: left; }',
      '.gop-more-item:hover { background: rgba(6,182,212,0.08); color: var(--gop-hover, #e2e8f0); }',
      '.gop-mi-ic { font-size: 15px; width: 20px; text-align: center; flex-shrink: 0; }',
      '.gop-more-sep { border-top: 1px solid rgba(255,255,255,0.06); margin: 4px 0; }',

      /* ── Tabs ───────────────────────────────── */
      '.gop-tab-bar { display: flex; gap: 0; padding: 0 22px; margin-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,0.05); }',
      '.gop-tab { padding: 11px 20px; font-size: 12.5px; font-weight: 700; letter-spacing: 0.3px; color: var(--text-tertiary, #64748b); cursor: pointer; border-bottom: 2px solid transparent; transition: all 0.18s; display: flex; align-items: center; gap: 8px; font-family: \'Outfit\', sans-serif; background: none; }',
      '.gop-tab:hover { color: var(--text-secondary, #94a3b8); }',
      '.gop-tab.gop-tab-active { color: var(--accent, #06b6d4); border-bottom-color: var(--accent, #06b6d4); }',
      '.gop-tb-ico { font-size: 16px; }',
      '.gop-tb-cnt { font-size: 9px; font-weight: 800; letter-spacing: 0.3px; padding: 2px 8px; border-radius: 99px; background: rgba(255,255,255,0.03); color: var(--text-tertiary, #64748b); margin-left: 4px; border: 1px solid rgba(255,255,255,0.04); }',
      '.gop-tab.gop-tab-active .gop-tb-cnt { background: rgba(6,182,212,0.10); color: var(--accent, #06b6d4); border-color: rgba(6,182,212,0.15); }',

      /* ── Weather bar ────────────────────────── */
      '.gop-wx-bar { display: flex; align-items: center; gap: 16px; padding: 10px 22px; margin: 0 22px 14px; background: linear-gradient(135deg, rgba(6,182,212,0.06) 0%, rgba(59,130,246,0.03) 50%, transparent 100%); border: 1px solid rgba(6,182,212,0.10); border-radius: var(--radius, 12px); }',
      '.gop-wx-ico { font-size: 22px; flex-shrink: 0; }',
      '.gop-wx-txt { font-size: 11.5px; color: var(--text-secondary, #94a3b8); line-height: 1.5; flex: 1; }',
      '.gop-wx-txt strong { color: var(--text-primary, #e2e8f0); }',
      '.gop-wx-pills { display: flex; gap: 6px; margin-left: auto; flex-shrink: 0; }',
      '.gop-wx-pill { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 10px; border-radius: 7px; background: rgba(15,20,35,0.6); border: 1px solid rgba(255,255,255,0.05); transition: all 0.15s; }',
      '.gop-wx-pill:hover { border-color: rgba(6,182,212,0.2); background: rgba(6,182,212,0.04); }',
      '.gop-wp-l { font-size: 6.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: var(--text-tertiary, #64748b); }',
      '.gop-wp-v { font-family: \'Outfit\', sans-serif; font-weight: 850; font-size: 12px; color: var(--text-primary, #e2e8f0); }',
      '.gop-wp-v.gop-wp-cold { color: var(--gop-r8, #67e8f9); }',
      '.gop-wp-v.gop-wp-wet { color: var(--gop-l1, #93c5fd); }',

      /* ── Toolbar ────────────────────────────── */
      '.gop-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 0 22px 10px; }',
      '.gop-tb-left { display: flex; align-items: center; gap: 8px; overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch; flex-shrink: 1; min-width: 0; }',
      '.gop-tb-left::-webkit-scrollbar { display: none; }',
      '.gop-tb-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }',
      '.gop-fl-drop { display: flex; align-items: center; gap: 5px; padding: 6px 11px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.02); color: var(--text-secondary, #94a3b8); font-size: 10.5px; font-weight: 700; cursor: pointer; font-family: inherit; white-space: nowrap; transition: all 0.15s; }',
      '.gop-fl-drop:hover { border-color: rgba(6,182,212,0.2); color: var(--text-primary, #f8fafc); background: rgba(6,182,212,0.04); }',
      '.gop-fl-arrow { font-size: 7px; opacity: 0.4; margin-left: 2px; }',
      '.gop-fl-drop.gop-fl-active { background: rgba(6,182,212,0.08); border-color: rgba(6,182,212,0.25); color: var(--accent, #06b6d4); }',
      '.gop-sg-pill { padding: 6px 10px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.06); background: rgba(255,255,255,0.02); color: var(--text-tertiary, #64748b); font-size: 10.5px; font-weight: 700; cursor: pointer; font-family: inherit; white-space: nowrap; display: flex; align-items: center; gap: 5px; transition: all 0.15s; }',
      '.gop-sg-pill:hover { color: var(--text-primary, #f8fafc); border-color: rgba(255,255,255,0.12); background: rgba(255,255,255,0.04); }',
      '.gop-sg-pill.gop-sg-active { background: rgba(6,182,212,0.06); color: var(--accent, #06b6d4); border-color: rgba(6,182,212,0.18); }',
      '.gop-sg-arr { font-size: 8px; opacity: 0.5; }',
      '.gop-select-all-btn { font-size: 9.5px; font-weight: 700; letter-spacing: 0.3px; padding: 5px 11px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.02); color: var(--text-tertiary, #64748b); cursor: pointer; white-space: nowrap; font-family: inherit; transition: all 0.15s; }',
      '.gop-select-all-btn:hover { color: var(--text-primary, #f8fafc); border-color: rgba(6,182,212,0.2); background: rgba(6,182,212,0.04); }',

      /* ── Bulk bar ───────────────────────────── */
      '.gop-bulk-bar { display: none; align-items: center; gap: 12px; padding: 10px 16px; margin: 0 22px 10px; background: rgba(248,113,113,0.08); border: 1px solid rgba(248,113,113,0.18); border-radius: var(--radius, 12px); }',
      '.gop-bulk-bar.gop-bulk-visible { display: flex; }',
      '.gop-bulk-count { font-size: 11.5px; font-weight: 700; color: var(--gop-lt0, #fca5a5); }',
      '.gop-bulk-actions { display: flex; gap: 7px; margin-left: auto; }',
      '.gop-bulk-btn { padding: 6px 14px; border-radius: 7px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.3px; cursor: pointer; border: 1px solid; font-family: inherit; transition: all 0.15s; }',
      '.gop-bulk-btn.gop-bulk-delete { background: rgba(248,113,113,0.14); border-color: rgba(248,113,113,0.3); color: var(--gop-lt0, #fca5a5); }',
      '.gop-bulk-btn.gop-bulk-delete:hover { background: rgba(248,113,113,0.22); }',
      '.gop-bulk-btn.gop-bulk-cancel { background: rgba(255,255,255,0.03); border-color: rgba(255,255,255,0.08); color: var(--text-secondary, #94a3b8); }',
      '.gop-bulk-btn.gop-bulk-cancel:hover { background: rgba(255,255,255,0.06); color: var(--text-primary, #f8fafc); }',

      /* ── Content area ───────────────────────── */
      '.gop-content { padding: 0 22px 22px; }',

      /* ── Group header ───────────────────────── */
      '.gop-group-hdr { display: flex; align-items: center; gap: 10px; padding: 9px 16px; margin-top: 10px; margin-bottom: 6px; border-radius: var(--radius-sm, 8px); background: linear-gradient(90deg, rgba(6,182,212,0.04) 0%, rgba(15,20,35,0.4) 100%); border: 1px solid rgba(6,182,212,0.06); }',
      '.gop-gh-label { font-family: \'Outfit\', sans-serif; font-weight: 800; font-size: 10.5px; letter-spacing: 0.8px; text-transform: uppercase; color: var(--text-secondary, #94a3b8); flex: 1; display: flex; align-items: center; gap: 7px; }',
      '.gop-gh-cnt { font-size: 9.5px; font-weight: 700; color: var(--text-tertiary, #64748b); background: rgba(255,255,255,0.03); padding: 2px 8px; border-radius: 99px; }',

      /* ── Table ──────────────────────────────── */
      '.gop-table-wrap { overflow-x: auto; border-radius: var(--radius, 12px); border: 1px solid rgba(255,255,255,0.04); margin-bottom: 10px; }',
      '.gop-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 11px; }',
      '.gop-table thead th { text-align: left; padding: 10px 6px; font-size: 8px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.7px; color: var(--text-tertiary, #64748b); border-bottom: 1px solid rgba(255,255,255,0.05); background: rgba(255,255,255,0.015); white-space: nowrap; }',
      '.gop-table tbody td { padding: 10px 6px; border-bottom: 1px solid rgba(255,255,255,0.025); vertical-align: middle; transition: background 0.15s; }',
      '.gop-table tbody tr:hover td { background: rgba(6,182,212,0.03); }',
      '.gop-table tbody tr.gop-row-selected td { background: rgba(6,182,212,0.05); }',
      '.gop-table tbody tr.gop-row-match td { background: rgba(6,182,212,0.04); }',
      '.gop-table tbody tr.gop-row-match td:first-of-type { border-left: 3px solid var(--accent, #06b6d4); }',
      '.gop-td-cb { width: 30px; padding-left: 10px !important; }',
      '.gop-th-cb { width: 30px; padding-left: 10px !important; }',

      /* ── Checkbox ───────────────────────────── */
      '.gop-row-cb { width: 18px; height: 18px; border-radius: 5px; border: 1.5px solid rgba(255,255,255,0.12); background: transparent; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.18s; flex-shrink: 0; }',
      '.gop-row-cb:hover { border-color: rgba(6,182,212,0.4); background: rgba(6,182,212,0.06); }',
      '.gop-row-cb.gop-row-cb-checked { background: linear-gradient(135deg, var(--gop-grad1, #22d3ee), var(--accent, #06b6d4)); border-color: var(--gop-grad1, #22d3ee); box-shadow: 0 0 8px rgba(6,182,212,0.3); }',
      '.gop-row-cb.gop-row-cb-checked::after { content: \'✓\'; color: var(--gop-chk, #060b16); font-size: 12px; font-weight: 900; }',
      '.gop-hdr-cb { margin: 0 auto; }',

      /* ── Badges ─────────────────────────────── */
      '.gop-temp-badge { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 6px; font-size: 9.5px; font-weight: 800; letter-spacing: 0.2px; white-space: nowrap; }',
      '.gop-tb-gt18 { background: rgba(251,191,36,0.10); color: var(--gop-gt18, #fcd34d); border: 1px solid rgba(251,191,36,0.18); }',
      '.gop-tb-r8 { background: rgba(34,211,238,0.10); color: var(--gop-r8, #67e8f9); border: 1px solid rgba(34,211,238,0.18); }',
      '.gop-tb-r2 { background: rgba(192,132,252,0.10); color: var(--gop-r2, #c4b5fd); border: 1px solid rgba(192,132,252,0.18); }',
      '.gop-tb-lt0 { background: rgba(248,113,113,0.10); color: var(--gop-lt0, #fca5a5); border: 1px solid rgba(248,113,113,0.18); }',
      '.gop-tb-match { box-shadow: 0 0 12px rgba(6,182,212,0.3); border-color: var(--accent, #06b6d4) !important; }',
      '.gop-act-badge { display: inline-flex; align-items: center; gap: 3px; padding: 2px 9px; border-radius: 5px; font-size: 9px; font-weight: 700; white-space: nowrap; }',
      '.gop-ab-hike { background: rgba(52,211,153,0.10); color: var(--gop-r12, #34d399); border: 1px solid rgba(52,211,153,0.18); }',
      '.gop-ab-run { background: rgba(248,113,113,0.10); color: var(--gop-lt0, #fca5a5); border: 1px solid rgba(248,113,113,0.18); }',
      '.gop-mode-badge { display: inline-flex; align-items: center; gap: 3px; padding: 2px 8px; border-radius: 4px; font-size: 8.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.3px; }',
      '.gop-mb-comfort { background: rgba(34,211,238,0.08); color: var(--gop-r8, #67e8f9); border: 1px solid rgba(34,211,238,0.15); }',
      '.gop-mb-ultralight { background: rgba(251,191,36,0.08); color: var(--gop-gt18, #fcd34d); border: 1px solid rgba(251,191,36,0.15); }',

      /* ── Gear cell ──────────────────────────── */
      '.gop-gear-cell { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }',
      '.gop-gear-cell.gop-gear-empty { color: var(--text-tertiary, #64748b); font-style: italic; font-size: 10px; opacity: 0.5; }',
      '.gop-gear-item { display: inline-flex; align-items: center; gap: 3px; padding: 2px 6px; border-radius: 5px; border: 1px solid rgba(255,255,255,0.05); background: rgba(255,255,255,0.02); cursor: pointer; transition: all 0.15s; font-size: 10.5px; white-space: nowrap; }',
      '.gop-gear-item:hover { border-color: rgba(6,182,212,0.3); background: rgba(6,182,212,0.08); color: var(--accent, #06b6d4); }',
      '.gop-gi-ico { font-size: 12px; opacity: 0.6; flex-shrink: 0; }',
      '.gop-gi-name { font-weight: 600; color: var(--text-primary, #e2e8f0); max-width: 100px; overflow: hidden; text-overflow: ellipsis; }',

      /* ── Row actions ────────────────────────── */
      '.gop-row-actions { display: flex; gap: 4px; opacity: 0; transition: opacity 0.15s; white-space: nowrap; }',
      '.gop-table tbody tr:hover .gop-row-actions { opacity: 1; }',
      '.gop-act-btn { width: 24px; height: 24px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.06); background: rgba(255,255,255,0.03); color: var(--text-tertiary, #64748b); font-size: 10px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.15s; flex-shrink: 0; }',
      '.gop-act-btn:hover { background: rgba(6,182,212,0.12); color: var(--accent, #06b6d4); border-color: rgba(6,182,212,0.25); }',
      '.gop-act-btn.gop-act-preview { color: var(--gop-grad3, #c084fc); }',
      '.gop-act-btn.gop-act-preview:hover { background: rgba(192,132,252,0.12); color: var(--gop-grad3, #c084fc); border-color: rgba(192,132,252,0.25); }',

      /* ── Grid view ──────────────────────────── */
      '.gop-grid-view { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }',
      '.gop-grid-card { background: linear-gradient(180deg, rgba(20,28,48,0.7) 0%, rgba(12,18,30,0.6) 100%); border: 1px solid rgba(255,255,255,0.05); border-radius: var(--radius, 12px); padding: 14px; transition: all 0.2s cubic-bezier(0.25, 0.8, 0.25, 1.2); cursor: pointer; }',
      '.gop-grid-card:hover { border-color: rgba(6,182,212,0.2); background: linear-gradient(180deg, rgba(24,34,56,0.8) 0%, rgba(14,22,36,0.7) 100%); transform: translateY(-3px); box-shadow: 0 12px 35px rgba(0,0,0,0.4); }',
      '.gop-grid-card.gop-grid-selected { border-color: var(--accent, #06b6d4); background: rgba(6,182,212,0.04); }',
      '.gop-grid-card.gop-grid-match { border-left: 3px solid var(--accent, #06b6d4); box-shadow: 0 0 15px rgba(6,182,212,0.08); }',
      '.gop-gc-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }',
      '.gop-gc-head-left { display: flex; align-items: center; gap: 8px; }',
      '.gop-gc-badges { display: flex; gap: 4px; align-items: center; }',
      '.gop-gc-layers { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; margin-bottom: 10px; }',
      '.gop-gc-layer { background: rgba(0,0,0,0.2); border-radius: 7px; padding: 6px 8px; display: flex; align-items: center; gap: 5px; font-size: 10.5px; border: 1px solid rgba(255,255,255,0.03); transition: all 0.12s; cursor: pointer; }',
      '.gop-gc-layer:hover { border-color: rgba(6,182,212,0.2); background: rgba(6,182,212,0.05); }',
      '.gop-gc-layer.gop-gcl-empty { color: var(--text-tertiary, #64748b); font-style: italic; opacity: 0.4; }',
      '.gop-gcl-dot { width: 4px; height: 20px; border-radius: 99px; flex-shrink: 0; }',
      '.gop-gcl-label { font-size: 8px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.3px; color: var(--text-tertiary, #64748b); min-width: 24px; flex-shrink: 0; }',
      '.gop-gcl-name { font-weight: 600; color: var(--text-primary, #e2e8f0); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.gop-gc-foot { display: flex; align-items: center; justify-content: space-between; }',
      '.gop-gc-override { font-size: 8.5px; color: var(--gop-r15, #fbbf24); font-weight: 700; display: flex; align-items: center; gap: 4px; }',
      '.gop-gc-cta { display: flex; gap: 4px; opacity: 0; transition: opacity 0.15s; }',
      '.gop-grid-card:hover .gop-gc-cta { opacity: 1; }',

      /* ── Empty state ────────────────────────── */
      '.gop-empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 48px 24px; text-align: center; }',
      '.gop-es-ico { font-size: 56px; margin-bottom: 14px; opacity: 0.5; filter: drop-shadow(0 8px 20px rgba(6,182,212,0.15)); }',
      '.gop-es-title { font-family: \'Outfit\', sans-serif; font-weight: 850; font-size: 17px; color: var(--text-primary, #e2e8f0); margin-bottom: 8px; background: linear-gradient(135deg, var(--gop-grad1, #22d3ee), var(--gop-grad3, #c084fc)); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text; }',
      '.gop-es-desc { font-size: 12.5px; color: var(--text-secondary, #94a3b8); line-height: 1.7; max-width: 400px; margin-bottom: 22px; }',
      '.gop-es-actions { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }',
      '.gop-es-btn { display: inline-flex; align-items: center; gap: 7px; padding: 9px 18px; border-radius: 9px; font-size: 12px; font-weight: 700; cursor: pointer; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.03); color: var(--text-secondary, #94a3b8); font-family: inherit; transition: all 0.15s; }',
      '.gop-es-btn:hover { background: rgba(6,182,212,0.08); color: var(--text-primary, #f8fafc); border-color: rgba(6,182,212,0.2); }',
      '.gop-es-btn.gop-es-btn-primary { background: var(--accent, #06b6d4); color: var(--bg, #0b0f19); border-color: var(--accent, #06b6d4); font-weight: 800; }',
      '.gop-es-btn.gop-es-btn-primary:hover { background: var(--gop-grad1, #22d3ee); }',

      /* ── Sort arrows in table headers ───────── */
      '.gop-sort-arr { font-size: 9px; opacity: 0.7; }',

      /* ── Loading spinner ────────────────────── */
      '@keyframes gop-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',
    ].join('\n');

    document.head.appendChild(style);
  }

  // ═══ Mount / Unmount / Refresh / GetContent ════════════════════════════

  var _fetchInProgress = false;
  var _lastFetchedProps = null;

  /**
   * Fetch clothing + sleep rules from the server and cache them on window.
   * Only runs once per mount — subsequent calls are no-ops.
   */
  function _fetchRulesFromServer(slotEl, props) {
    if (_fetchInProgress) return;  // Already fetching.
    var cLoaded = _getCachedRules(false);
    var sLoaded = _getCachedRules(true);
    if (cLoaded !== null && sLoaded !== null) return;  // Both caches already populated.

    _fetchInProgress = true;
    _lastFetchedProps = props;

    // Guard: if the RPC transport isn't available (e.g. pre-auth bootstrap),
    // bail out gracefully and show a fallback rather than crashing.
    if (!window.API || typeof window.API.rpc !== 'function') {
      _fetchInProgress = false;
      window.cachedLogicRules = window.cachedLogicRules || [];
      window.cachedSleepRules = window.cachedSleepRules || [];
      if (slotEl && slotEl.isConnected) _softRefresh(slotEl, _lastFetchedProps || props);
      return;
    }

    // Show a compact loading spinner immediately — don't go through _buildHtml.
    if (slotEl) {
      _injectCss();
      slotEl.innerHTML =
        '<div class="gop-root"><div class="sheet-condensed">' +
          '<div style="display:flex;align-items:center;justify-content:center;padding:40px 20px;flex-direction:column;color:var(--text-tertiary,#64748b);">' +
            '<div style="font-size:32px;margin-bottom:10px;animation:gop-spin 1s linear infinite;">⚙️</div>' +
            '<div style="font-size:11px;font-weight:700;">Loading rules from server...</div>' +
          '</div>' +
        '</div></div>';
    }

    // Fetch user's logic rules from MongoDB — the single source of truth.
    // (importDefaultRules seeds Google Sheets data into MongoDB; this panel
    // now reads exclusively from the database, no Google Sheets merge needed.)
    window.API.rpc('getUserLogicRules')
      .then(function (data) {
        _fetchInProgress = false;
        window.cachedLogicRules = (data && data.clothing) || [];
        window.cachedSleepRules = (data && data.sleep) || [];
        if (slotEl && slotEl.isConnected) {
          _softRefresh(slotEl, _lastFetchedProps || props);
        }
      })
      .catch(function () {
        _fetchInProgress = false;
        window.cachedLogicRules = [];
        window.cachedSleepRules = [];
        if (slotEl && slotEl.isConnected) {
          _softRefresh(slotEl, _lastFetchedProps || props);
        }
      });
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    // Store latest container + props so external callers (e.g. gear dialog
    // onSave) can trigger a soft-refresh after updating cached rules.
    window.__gopSlotEl = slotEl;
    window.__gopProps = props;
    _injectCss();

    // Only render _buildHtml if cached rules are already loaded. Otherwise
    // _fetchRulesFromServer will show a spinner and render when data arrives.
    var cLoaded = _getCachedRules(false);
    var sLoaded = _getCachedRules(true);
    if (cLoaded !== null && sLoaded !== null) {
      slotEl.innerHTML = _buildHtml(props);
      _bindEvents(slotEl, props);
    }
    // ── Update sidebar badge with gear count (also handled in _softRefresh) ──
    _updateGearBadge();
    // If cached rules haven't been loaded from the server yet, kick off an async fetch.
    // _fetchRulesFromServer renders a spinner immediately, then soft-refreshes
    // with live data once the RPCs complete.
    _fetchRulesFromServer(slotEl, props);
  }

  function unmount() {
    // Clean up global references so stale slots don't persist across remounts.
    window.__gopSlotEl = null;
    window.__gopProps = null;
  }

  function refresh(slotEl, props) { mount(slotEl, props); }

  var GearOptimizerPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (props) { _injectCss(); return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.GearOptimizerPanel = GearOptimizerPanel;
    // Global soft-refresh trigger — called by gear dialogs after onSave
    // updates the in-memory cached rules, so the panel re-renders without
    // a full page reload.
    window._triggerGopRefresh = function () {
      var slot = window.__gopSlotEl;
      var p = window.__gopProps;
      if (slot && slot.isConnected) {
        _clothingRules = _getCachedRules(false);
        _sleepRules = _getCachedRules(true);
        _softRefresh(slot, p);
      }
    };
  }
})();
