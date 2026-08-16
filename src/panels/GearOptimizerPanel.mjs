(function () {
  'use strict';

  // ═══ Module-level state ═══════════════════════════════════════════════
  // The optimizer is a full matrix derived LIVE from the Gear Closet — the
  // single source of truth. There are no persisted "rules": every (temperature
  // × activity) combination always renders, and cells show the closet items
  // whose bestForTemp / bestForActivity match (wildcard 'any' spreads across
  // the matching axis). Assigning gear to a cell EDITS the closet item's
  // best-for fields (editGearItemServer); the matrix re-derives instantly.
  var _activeTab = 'clothing';        // 'clothing' | 'sleep'
  var _viewMode = 'table';            // 'table' | 'grid'
  var _weatherCtx = null;             // { dayTemp, nightTemp, wind, precip, tempLow, … }

  // ═══ Persistence keys ═══════════════════════════════════════════════════
  var STORAGE_PREFIX = 'td_gop_';

  function _loadState() {
    try {
      if (!window.localStorage) return;
      var v = localStorage.getItem(STORAGE_PREFIX + 'view');
      if (v === 'table' || v === 'grid') _viewMode = v;
      var t = localStorage.getItem(STORAGE_PREFIX + 'tab');
      if (t === 'clothing' || t === 'sleep') _activeTab = t;
    } catch (_) { }
  }

  function _saveViewState() {
    try {
      if (!window.localStorage) return;
      localStorage.setItem(STORAGE_PREFIX + 'view', _viewMode);
      localStorage.setItem(STORAGE_PREFIX + 'tab', _activeTab);
    } catch (_) { }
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

  // ═══ Gear Closet — the single source of truth ═══════════════════════════

  // Canonical axes. Temperature rows are coldest-first (most critical at the
  // top). Item bestForTemp tokens ('range_gt18' …) map onto these keys.
  var TEMP_AXIS = [
    { key: 'lt0', label: '<0°C', icon: '🏔️' },
    { key: 'range0_2', label: '0–2°C', icon: '🧊' },
    { key: 'range2_5', label: '2–5°C', icon: '❄️' },
    { key: 'range5_8', label: '5–8°C', icon: '🥶' },
    { key: 'range8_12', label: '8–12°C', icon: '🌤️' },
    { key: 'range12_15', label: '12–15°C', icon: '🍃' },
    { key: 'range15_18', label: '15–18°C', icon: '☀️' },
    { key: 'gt18', label: '>18°C', icon: '🔥' }
  ];
  var TEMP_BOUNDS = {
    'lt0': { min: -Infinity, max: 0 },
    'range0_2': { min: 0, max: 2 },
    'range2_5': { min: 2, max: 5 },
    'range5_8': { min: 5, max: 8 },
    'range8_12': { min: 8, max: 12 },
    'range12_15': { min: 12, max: 15 },
    'range15_18': { min: 15, max: 18 },
    'gt18': { min: 18, max: Infinity }
  };

  var TEMP_KEY_NORM = {
    'any': 'any', 'range_gt18': 'gt18', 'range15_18': 'range15_18', 'range12_15': 'range12_15',
    'range8_12': 'range8_12', 'range5_8': 'range5_8', 'range2_5': 'range2_5', 'range0_2': 'range0_2', 'range_lt0': 'lt0'
  };
  var TEMP_TOKEN_BY_KEY = {
    'any': 'any', 'gt18': 'range_gt18', 'range15_18': 'range15_18', 'range12_15': 'range12_15',
    'range8_12': 'range8_12', 'range5_8': 'range5_8', 'range2_5': 'range2_5', 'range0_2': 'range0_2', 'lt0': 'range_lt0'
  };
  var TEMP_LEGACY = { 'cold': 'range_lt0', 'cool': 'range0_2', 'moderate': 'range5_8', 'mild': 'range8_12', 'warm': 'range15_18', 'hot': 'range_gt18' };

  var ACT_ID_NORM = {
    'any': 'any', 'hiking': 'hiking', 'hike': 'hiking', 'backpacking': 'hiking',
    'walk': 'walk', 'walking': 'walk', 'running': 'running', 'run': 'running',
    'cycling': 'cycling', 'cycle': 'cycling', 'biking': 'cycling',
    'camping': 'camping', 'camp': 'camping', 'climbing': 'climbing', 'climb': 'climbing'
  };
  var ACT_ID_LABELS = { 'any': 'All', 'hiking': 'Hiking', 'walk': 'Walk', 'running': 'Running', 'cycling': 'Cycling', 'camping': 'Camping', 'climbing': 'Climbing' };
  var ACT_ID_ICONS = { 'any': '🌐', 'hiking': '🏔️', 'walk': '🚶', 'running': '🏃', 'cycling': '🚴', 'camping': '⛺', 'climbing': '🧗' };
  var ACT_TOKEN_BY_KEY = { 'any': 'any', 'hiking': 'hiking', 'walk': 'walk', 'running': 'running', 'cycling': 'cycling', 'camping': 'camping', 'climbing': 'climbing' };

  // The activity columns: the canonical set the Gear Closet can express
  // (Hiking / Walk / Running / Cycling) plus any custom activity configured
  // in the Activities plugin and any activity tokens actually present on the
  // user's items (legacy camping/climbing/custom) — so nothing silently drops.
  var ACT_AXIS_BASE = [
    { key: 'hiking', label: 'Hiking', icon: '🏔️' },
    { key: 'walk', label: 'Walk', icon: '🚶' },
    { key: 'running', label: 'Running', icon: '🏃' },
    { key: 'cycling', label: 'Cycling', icon: '🚴' }
  ];

  var CLOTHING_COLS = ['active', 'static', 'shell', 'bottom', 'socks', 'shoes', 'gloves', 'accessories'];
  var SLEEP_COLS = ['pad', 'tent', 'bag', 'base', 'accessories'];
  var CLOTHING_LABELS = { active: 'Active', static: 'Static/Carry', shell: 'Shell', bottom: 'Bottom', socks: 'Socks', shoes: 'Shoes', gloves: 'Gloves', accessories: 'Acc' };
  var SLEEP_LABELS = { pad: 'Pad', tent: 'Tent', bag: 'Bag', base: 'Base Layer', accessories: 'Acc' };

  // Same source the GearClosetPanel reads: window.cachedGearItems →
  // localStorage cache → GearRepository.
  function _readClosetItems() {
    try {
      if (Array.isArray(window.cachedGearItems)) return window.cachedGearItems;
    } catch (_) { }
    try {
      var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
      if (raw) {
        var p = JSON.parse(raw);
        if (Array.isArray(p)) return p;
      }
    } catch (_) { }
    try {
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all)) return all;
      }
    } catch (_) { }
    return [];
  }

  function _splitMulti(v) {
    if (v == null) return ['any'];
    var s = String(v).trim();
    if (!s) return ['any'];
    return s.split(/[;|]/).map(function (x) { return x.trim(); }).filter(Boolean);
  }

  function _normTempKey(key) {
    var k = String(key == null ? '' : key).toLowerCase().trim();
    if (TEMP_KEY_NORM[k]) return TEMP_KEY_NORM[k];
    if (TEMP_LEGACY[k]) return TEMP_KEY_NORM[TEMP_LEGACY[k]];
    if (typeof GearLogicCore !== 'undefined' && GearLogicCore &&
        typeof GearLogicCore.getTempValueFromLabel === 'function') {
      var v = GearLogicCore.getTempValueFromLabel(k);
      if (v) return v;
    }
    return 'any';
  }

  function _normActivityId(label) {
    var k = String(label == null ? '' : label).toLowerCase().trim().replace(/[^a-z0-9]/g, '');
    return ACT_ID_NORM[k] || k;
  }

  function _actDisplay(id) {
    var k = String(id == null ? '' : id).toLowerCase().trim();
    if (ACT_ID_LABELS[k]) return ACT_ID_LABELS[k];
    if (!k) return 'All';
    return k.replace(/(^|\s|-)([a-z])/g, function (m, p1, p2) { return p1 + p2.toUpperCase(); });
  }

  function _actIcon(id) {
    return ACT_ID_ICONS[String(id == null ? '' : id).toLowerCase().trim()] || '📍';
  }

  function _customActivityName() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage.getItem) return '';
      var flat = String(localStorage.getItem('customActivityName') || '').trim();
      if (flat) return flat;
      var raw = localStorage.getItem('td_custom_activity');
      if (raw && raw !== 'null') {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed.name === 'string' && parsed.name.trim()) return parsed.name.trim();
      }
    } catch (_) { }
    return '';
  }

  function _activityAxis() {
    var seen = {};
    var out = [];
    function push(key, label, icon) {
      var nk = _normActivityId(key);
      if (nk === 'any' || seen[nk]) return;
      seen[nk] = true;
      out.push({ key: nk, label: label || _actDisplay(nk), icon: icon || _actIcon(nk) });
    }
    for (var b = 0; b < ACT_AXIS_BASE.length; b++) push(ACT_AXIS_BASE[b].key, ACT_AXIS_BASE[b].label, ACT_AXIS_BASE[b].icon);
    var custom = _customActivityName();
    if (custom) push(custom);
    var items = _readClosetItems();
    for (var i = 0; i < items.length; i++) {
      var acts = _splitMulti(items[i].bestForActivity);
      for (var a = 0; a < acts.length; a++) push(acts[a]);
    }
    return out;
  }

  // Subcategory (or category) → rule column. Parent prefixes like
  // 'Clothing 🧥>Active Layer' are tolerated; plain 'Active Layer' works too.
  function _subToLayer(item, isSleep) {
    if (!item) return '';
    var cat = String(item.category || '').toLowerCase();
    var sub = String(item.subcategory || '').toLowerCase();
    var token = sub;
    var gt = token.indexOf('>');
    if (gt >= 0) token = token.slice(gt + 1);
    token = token.replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
    if (!token) token = cat.replace(/[^a-z0-9 ]/g, '').trim();
    if (isSleep) {
      if (cat.indexOf('shelter') >= 0 || sub.indexOf('shelter') >= 0) {
        if (token.indexOf('tent') >= 0 || token.indexOf('tarp') >= 0 || token.indexOf('bivy') >= 0 ||
            token.indexOf('ground') >= 0 || token.indexOf('footprint') >= 0 || token.indexOf('stake') >= 0) {
          return 'tent';
        }
        return '';
      }
      if (cat.indexOf('sleep') < 0 && sub.indexOf('sleep') < 0) return '';
      if (token.indexOf('pad') >= 0) return 'pad';
      if (token.indexOf('bag') >= 0) return 'bag';
      if (token.indexOf('top') >= 0) return 'base';
      if (token.indexOf('bottom') >= 0) return 'base';
      if (token.indexOf('accessor') >= 0) return 'accessories';
      return '';
    }
    if (cat.indexOf('clothing') < 0 && sub.indexOf('clothing') < 0) return '';
    if (token.indexOf('active') >= 0) return 'active';
    if (token.indexOf('camp') >= 0 || token.indexOf('insulation') >= 0 || token.indexOf('puffy') >= 0) return 'static';
    if (token.indexOf('shell') >= 0) return 'shell';
    if (token.indexOf('bottom') >= 0) return 'bottom';
    if (token.indexOf('sock') >= 0) return 'socks';
    if (token.indexOf('shoe') >= 0) return 'shoes';
    if (token.indexOf('glove') >= 0) return 'gloves';
    if (token.indexOf('base') >= 0) return 'active';
    if (token.indexOf('accessor') >= 0) return 'accessories';
    return '';
  }

  function _sectionItems(isSleep) {
    var items = _readClosetItems();
    var out = [];
    for (var i = 0; i < items.length; i++) {
      if (_subToLayer(items[i], isSleep)) out.push(items[i]);
    }
    return out;
  }

  // Items matching a (tempKey × actKey) cell. A token of 'any' on either axis
  // is a wildcard — the item lands in every cell of that axis and is flagged
  // so the UI can show WHY it's there.
  function _cellItems(items, isSleep, tempKey, actKey) {
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var layer = _subToLayer(item, isSleep);
      if (!layer) continue;
      var name = String(item.name || item.displayName || item.item || '').trim();
      if (!name) continue;
      var temps = _splitMulti(item.bestForTemp);
      var acts = _splitMulti(item.bestForActivity);
      var found = false;
      for (var ti = 0; ti < temps.length && !found; ti++) {
        var tKey = _normTempKey(temps[ti]);
        if (tKey !== tempKey && tKey !== 'any') continue;
        for (var ai = 0; ai < acts.length; ai++) {
          var aKey = _normActivityId(acts[ai]);
          if (aKey !== actKey && aKey !== 'any') continue;
          out.push({ item: item, layer: layer, name: name, anyTemp: tKey === 'any', anyAct: aKey === 'any' });
          found = true;
          break;
        }
      }
    }
    return out;
  }

  // The fixed matrix: every temperature × activity combination, with each
  // layer column filled from the closet.
  function _matrixRows(isSleep) {
    var items = _readClosetItems();
    var acts = _activityAxis();
    var cols = isSleep ? SLEEP_COLS : CLOTHING_COLS;
    var rows = [];
    for (var t = 0; t < TEMP_AXIS.length; t++) {
      var tr = TEMP_AXIS[t];
      for (var a = 0; a < acts.length; a++) {
        var ar = acts[a];
        var cells = {};
        for (var c = 0; c < cols.length; c++) cells[cols[c]] = [];
        var hits = _cellItems(items, isSleep, tr.key, ar.key);
        for (var m = 0; m < hits.length; m++) {
          if (cells[hits[m].layer]) cells[hits[m].layer].push(hits[m]);
        }
        rows.push({
          tempKey: tr.key, tempLabel: tr.label, tempIcon: tr.icon,
          actKey: ar.key, actLabel: ar.label, actIcon: ar.icon,
          cells: cells, filled: hits.length, match: _tempMatchesWeather(tr.key)
        });
      }
    }
    return rows;
  }

  // ═══ Weather context ════════════════════════════════════════════════════

  function _readWeatherContext() {
    var ctx = {
      dayTemp: '--', nightTemp: '--', wind: '--', precip: '--', sky: '--',
      tempHigh: null, tempLow: null, rain: null, hasLive: false
    };
    try {
      if (window.__tdWeatherService && typeof window.__tdWeatherService.getWeatherData === 'function') {
        var draft = null;
        try {
          var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
          if (raw) draft = JSON.parse(raw);
        } catch (_) { }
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
    } catch (_) { }
    return ctx;
  }

  // Does the forecast low fall inside this temperature range?
  function _tempMatchesWeather(tempKey) {
    if (!_weatherCtx || !_weatherCtx.hasLive || _weatherCtx.tempLow == null) return false;
    var b = TEMP_BOUNDS[tempKey];
    if (!b) return false;
    var low = _weatherCtx.tempLow;
    return low >= b.min && low < b.max;
  }

  // ═══ Visual mappings ════════════════════════════════════════════════════

  var TEMP_BADGE_CLS = {
    'gt18': 'gt18', 'range15_18': 'gt18', 'range12_15': 'r8', 'range8_12': 'r8',
    'range5_8': 'r8', 'range2_5': 'r2', 'range0_2': 'r2', 'lt0': 'lt0'
  };

  function _tempBadgeHtml(tempKey, isMatch) {
    var cls = TEMP_BADGE_CLS[tempKey] || 'r8';
    var label = '';
    for (var i = 0; i < TEMP_AXIS.length; i++) {
      if (TEMP_AXIS[i].key === tempKey) { label = TEMP_AXIS[i].label; break; }
    }
    return '<span class="gop-temp-badge gop-tb-' + cls + (isMatch ? ' gop-tb-match' : '') + '">' + _esc(label || tempKey) + '</span>';
  }

  function _actBadgeHtml(actKey) {
    return '<span class="gop-act-badge gop-ab-' + (String(actKey || '').indexOf('run') >= 0 ? 'run' : 'hike') + '">' +
      _esc(_actDisplay(actKey)) + '</span>';
  }

  var GEAR_ICONS = {
    'active': '👕', 'static': '🧥', 'shell': '🛡️', 'bottom': '👖',
    'socks': '🧦', 'shoes': '🥾', 'gloves': '🧤', 'accessories': '🧣',
    'pad': '🛌', 'tent': '⛺', 'bag': '😴', 'base': '👕'
  };

  // ═══ Build helpers ══════════════════════════════════════════════════════

  function _chipHtml(hit) {
    var any = hit.anyTemp || hit.anyAct;
    var ico = GEAR_ICONS[hit.layer] || '📦';
    var why = hit.anyTemp && hit.anyAct ? 'fits any temperature & any activity'
      : hit.anyTemp ? 'fits any temperature' : 'fits any activity';
    return '<span class="gop-chip-item' + (any ? ' gop-chip-item--any' : '') + '" data-gop-item="' + _escAttr(hit.name) + '" title="' + _escAttr(hit.name) + (any ? ' (' + why + ')' : '') + ' · click to edit in your Gear Closet">' +
      '<span class="gop-chip-ico">' + ico + '</span>' +
      (any ? '<span class="gop-chip-any" title="' + _escAttr(why) + '">any</span>' : '') +
      '<span class="gop-chip-name">' + _esc(hit.name) + '</span>' +
      (!any ? '<button type="button" class="gop-chip-x" data-gop-remove="' + _escAttr(hit.layer) + '" data-gop-item="' + _escAttr(hit.name) + '" title="Remove from this cell — clears this temperature + activity on the item in your Gear Closet" aria-label="Remove ' + _escAttr(hit.name) + ' from this cell">✕</button>' : '') +
      '</span>';
  }

  // A layer cell: chips + the assign trigger. Empty cells keep the ＋ visible.
  function _cellHtml(hits, layer, rowKey) {
    var html = '<div class="gop-cell">';
    if (hits && hits.length) {
      html += '<div class="gop-cell-chips">';
      for (var i = 0; i < hits.length; i++) html += _chipHtml(hits[i]);
      html += '</div>';
    } else {
      html += '<span class="gop-cell-empty">—</span>';
    }
    html += '<button type="button" class="gop-cell-add" data-gop-assign="' + _escAttr(rowKey) + '" title="Assign gear from your Gear Closet to this condition" aria-label="Assign gear to ' + _escAttr(rowKey) + '">＋</button>';
    html += '</div>';
    return html;
  }

  function _buildMatrixTableHtml(rows, isSleep) {
    var cols = isSleep ? SLEEP_COLS : CLOTHING_COLS;
    var labels = isSleep ? SLEEP_LABELS : CLOTHING_LABELS;
    var html = '<div class="gop-table-wrap"><table class="gop-table gop-matrix">' +
      '<thead><tr>' +
      '<th class="gop-th-combo">Conditions</th>' +
      cols.map(function (c) { return '<th class="gop-th-gear">' + _esc(labels[c] || c) + '</th>'; }).join('') +
      '<th class="gop-th-assign" aria-label="Assign gear"></th>' +
      '</tr></thead><tbody>';

    var curTemp = null;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.tempKey !== curTemp) {
        curTemp = r.tempKey;
        var filled = 0;
        for (var j = i; j < rows.length && rows[j].tempKey === curTemp; j++) {
          for (var c = 0; c < cols.length; c++) if (rows[j].cells[cols[c]].length) filled++;
        }
        html += '<tr class="gop-matrix-group"><td colspan="' + (cols.length + 2) + '">' +
          '<span class="gop-mg-ico">' + r.tempIcon + '</span>' +
          '<span class="gop-mg-label">' + _esc(r.tempLabel) + '</span>' +
          '<span class="gop-mg-sub">' + _esc(r.tempLabel) + ' — recommended layers</span>' +
          '<span class="gop-gh-cnt">' + filled + ' cells</span>' +
          '</td></tr>';
      }
      html += '<tr class="gop-matrix-row' + (r.match ? ' gop-row-match' : '') + '" data-gop-temp="' + _escAttr(r.tempKey) + '" data-gop-act="' + _escAttr(r.actKey) + '">' +
        '<td class="gop-td-combo"><span class="gop-combo-temp">' + r.tempIcon + ' ' + _esc(r.tempLabel) + '</span>' +
        '<span class="gop-combo-act">' + _actBadgeHtml(r.actKey) + '</span></td>';
      for (var ci = 0; ci < cols.length; ci++) {
        var col = cols[ci];
        html += '<td class="gop-td-gear" data-gop-col="' + col + '">' + _cellHtml(r.cells[col], col, r.tempKey + '|' + r.actKey) + '</td>';
      }
      html += '<td class="gop-td-assign"><button type="button" class="gop-assign-btn" data-gop-assign="' + _escAttr(r.tempKey + '|' + r.actKey) + '" title="Assign gear from your Gear Closet to this condition" aria-label="Assign gear to ' + _escAttr(r.tempLabel + ' × ' + r.actLabel) + '">＋ Assign</button></td>';
      html += '</tr>';
    }
    html += '</tbody></table></div>';
    return html;
  }

  function _buildComboCardHtml(rows, isSleep) {
    var cols = isSleep ? SLEEP_COLS : CLOTHING_COLS;
    var labels = isSleep ? SLEEP_LABELS : CLOTHING_LABELS;
    var html = '<div class="gop-grid-view">';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      html += '<div class="gop-grid-card' + (r.match ? ' gop-grid-match' : '') + '" data-gop-temp="' + _escAttr(r.tempKey) + '" data-gop-act="' + _escAttr(r.actKey) + '">' +
        '<div class="gop-gc-head">' +
        '<div class="gop-gc-head-left">' + _tempBadgeHtml(r.tempKey, r.match) + '</div>' +
        '<div class="gop-gc-badges">' + _actBadgeHtml(r.actKey) + '</div>' +
        '</div>' +
        '<div class="gop-gc-layers">';
      for (var c = 0; c < cols.length; c++) {
        var col = cols[c];
        var hits = r.cells[col];
        var isEmpty = !hits || !hits.length;
        html += '<div class="gop-gc-layer' + (isEmpty ? ' gop-gcl-empty' : '') + '" data-gop-col="' + col + '">' +
          '<span class="gop-gcl-label">' + _esc(labels[col] || col) + '</span>' +
          (isEmpty
            ? '<span class="gop-gcl-name">—</span>'
            : '<span class="gop-gcl-name">' + hits.map(function (h) { return _esc(h.name); }).join(', ') + '</span>') +
          '</div>';
      }
      html += '</div>' +
        '<div class="gop-gc-foot">' +
        '<span class="gop-gc-count">' + r.filled + ' item' + (r.filled === 1 ? '' : 's') + '</span>' +
        '<button type="button" class="gop-gc-assign" data-gop-assign="' + _escAttr(r.tempKey + '|' + r.actKey) + '">＋ Assign</button>' +
        '</div></div>';
    }
    html += '</div>';
    return html;
  }

  // Assign popover — a single instance per mount, populated on open.
  function _buildAssignPopoverHtml() {
    return '<div class="gop-assign-pop" id="gop-assign-pop" hidden>' +
      '<div class="gop-ap-head" id="gop-ap-head"></div>' +
      '<div class="gop-ap-list" id="gop-ap-list"></div>' +
      '<button type="button" class="gop-ap-new" id="gop-ap-new">＋ New item in your closet…</button>' +
      '</div>';
  }

  function _buildForecastPillsHtml() {
    if (!_weatherCtx || !_weatherCtx.hasLive) return '';
    var nightClass = '';
    if (_weatherCtx.tempLow != null && _weatherCtx.tempLow < 0) nightClass = ' gop-wp-cold';
    var precipClass = '';
    if (_weatherCtx.rain != null && _weatherCtx.rain > 30) precipClass = ' gop-wp-wet';
    return '<div class="gop-wx-bar">' +
      '<span class="gop-wx-ico">🌡️</span>' +
      '<span class="gop-wx-txt"><strong>Weather-driven matrix</strong> — rows matching tonight\u2019s low are highlighted.</span>' +
      '<div class="gop-wx-pills">' +
      '<div class="gop-wx-pill"><span class="gop-wp-l">🌡 Day</span><span class="gop-wp-v">' + _esc(_weatherCtx.dayTemp || '--') + '</span></div>' +
      '<div class="gop-wx-pill"><span class="gop-wp-l">🌙 Night</span><span class="gop-wp-v' + nightClass + '">' + _esc(_weatherCtx.nightTemp || '--') + '</span></div>' +
      '<div class="gop-wx-pill"><span class="gop-wp-l">💨 Wind</span><span class="gop-wp-v">' + _esc(_weatherCtx.wind || '--') + '</span></div>' +
      '<div class="gop-wx-pill"><span class="gop-wp-l">🌧 Precip</span><span class="gop-wp-v' + precipClass + '">' + _esc(_weatherCtx.precip || '--') + '</span></div>' +
      '</div></div>';
  }

  // ═══ Main build ═════════════════════════════════════════════════════════

  function _buildHtml(props) {
    _weatherCtx = _readWeatherContext();
    var isSleep = _activeTab === 'sleep';
    var items = _readClosetItems();
    var cTotal = _sectionItems(false).length;
    var sTotal = _sectionItems(true).length;

    // ═══ CONDENSED VIEW ═══════════════════════════════════════════════════
    var html = '<div class="gop-root"><div class="sheet-condensed">';

    html += '<div style="padding:16px 16px 10px;">' +
      '<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">' +
      '<div style="width:40px;height:40px;border-radius:12px;background:linear-gradient(135deg,rgba(6,182,212,0.2),rgba(59,130,246,0.12));border:1px solid rgba(6,182,212,0.30);display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0;">⚙️</div>' +
      '<div>' +
      '<div style="font-family:\'Outfit\',sans-serif;font-weight:850;font-size:16px;color:var(--text-primary,#f8fafc);">Gear Matrix</div>' +
      '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Every temperature × activity, filled from your Gear Closet</div>' +
      '</div>' +
      '</div>' +
      '</div>';

    html += '<div style="padding:0 16px 12px;"><div style="display:flex;gap:8px;">' +
      '<div style="flex:1;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">' +
      '<div style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + cTotal + '</div>' +
      '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">🧥 Clothing items</div></div>' +
      '<div style="flex:1;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">' +
      '<div style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + sTotal + '</div>' +
      '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">🛌 Sleep items</div></div>' +
      '</div></div>';

    if (_weatherCtx && _weatherCtx.hasLive) {
      html += '<div style="padding:0 16px 10px;"><div style="display:flex;gap:6px;padding:8px 10px;background:rgba(6,182,212,0.05);border:1px solid rgba(6,182,212,0.10);border-radius:10px;font-size:10px;color:var(--text-secondary,#94a3b8);align-items:center;">' +
        '<span>🌡️</span>' +
        '<span style="font-weight:700;color:var(--text-primary,#f8fafc);">' + _esc(_weatherCtx.nightTemp) + ' night</span>' +
        '<span style="margin-left:auto;font-weight:600;color:var(--accent,#06b6d4);">' + _matrixMatchCount() + ' rows match</span>' +
        '</div></div>';
    }

    html += '<div style="padding:0 16px 16px;display:flex;flex-direction:column;gap:8px;">' +
      '<button type="button" id="gop-open-full" style="width:100%;padding:10px;border:1px solid rgba(6,182,212,0.4);border-radius:10px;background:linear-gradient(135deg,rgba(6,182,212,0.15),rgba(59,130,246,0.1));color:var(--accent,#06b6d4);font-size:12px;font-weight:800;cursor:pointer;font-family:\'Outfit\',sans-serif;transition:all 0.15s;">Open Full Matrix ⛶</button>' +
      '</div>';

    html += '</div>'; // .sheet-condensed

    // ═══ FULL VIEW ═══════════════════════════════════════════════════════
    html += '<div class="sheet-full-only">';

    var S = (typeof window !== 'undefined' && window._sharedPanel) || null;
    var matchCount = _matrixMatchCount();
    var gopHeroStats = [
      { icon: '🧥', value: cTotal, label: 'clothing items', accent: true, filter: 'clothing' },
      { icon: '🛌', value: sTotal, label: 'sleep items', filter: 'sleep' }
    ];
    if (_weatherCtx && _weatherCtx.hasLive) {
      gopHeroStats.push({ icon: '🎯', value: matchCount, label: 'rows match tonight', warning: true });
    }

    html += '<div class="gop-hero-zone">';
    if (S && typeof S.buildHeroBanner === 'function') {
      html += S.buildHeroBanner({
        classPrefix: 'gop',
        icon: '⚙️',
        title: 'Gear Matrix',
        stats: gopHeroStats,
        sidePill: (_weatherCtx && _weatherCtx.hasLive)
          ? { label: '🌙 Night', value: (_weatherCtx.nightTemp || '--') }
          : null
      });
    } else {
      html += '<div class="gop-hero">' +
        '<div class="gop-hero-ico" aria-hidden="true">⚙️</div>' +
        '<div class="gop-hero-body">' +
        '<div class="gop-hero-title">Gear Matrix</div>' +
        '<div class="gop-hero-stats">' +
        '<span>🧥 <strong class="gop-hero-accent">' + cTotal + '</strong> clothing items</span>' +
        '<span>🛌 <strong>' + sTotal + '</strong> sleep items</span>' +
        (_weatherCtx && _weatherCtx.hasLive ? '<span>🎯 <strong class="gop-hero-warning">' + matchCount + '</strong> rows match tonight</span>' : '') +
        '</div>' +
        '</div>' +
        (_weatherCtx && _weatherCtx.hasLive
          ? '<div class="gop-hero-pills"><div class="gop-hero-pill"><div class="gop-hero-pill-label">🌙 Night</div><b class="gop-hero-pill-val">' + _esc(_weatherCtx.nightTemp || '--') + '</b></div></div>'
          : '') +
        '</div>';
    }
    html += '<div class="gop-fh-actions">' +
      (S && typeof S.buildViewToggle === 'function'
        ? S.buildViewToggle('🃏 Grid', '📋 Table', _viewMode)
        : '<div class="panel-view-toggle" role="group" aria-label="View mode">' +
        '<button class="panel-view-chip' + (_viewMode === 'grid' ? ' active' : '') + '" data-view="grid" type="button">🃏 Grid</button>' +
        '<button class="panel-view-chip' + (_viewMode === 'table' ? ' active' : '') + '" data-view="table" type="button">📋 Table</button>' +
        '</div>') +
      '</div>';
    html += '</div>'; // .gop-hero-zone

    // Tabs
    html += '<div class="gop-tab-bar">' +
      '<button class="gop-tab' + (!isSleep ? ' gop-tab-active' : '') + '" data-gop-tab="clothing">' +
      '<span class="gop-tb-ico">🧥</span>Clothing &amp; Layers<span class="gop-tb-cnt">' + cTotal + '</span></button>' +
      '<button class="gop-tab' + (isSleep ? ' gop-tab-active' : '') + '" data-gop-tab="sleep">' +
      '<span class="gop-tb-ico">🛌</span>Sleep<span class="gop-tb-cnt">' + sTotal + '</span></button>' +
      '</div>';

    // Weather bar
    html += _buildForecastPillsHtml();

    // Matrix
    var rows = _matrixRows(isSleep);
    html += '<div class="gop-content" id="gop-content-area">' +
      (_viewMode === 'table' ? _buildMatrixTableHtml(rows, isSleep) : _buildComboCardHtml(rows, isSleep)) +
      '</div>';

    html += _buildAssignPopoverHtml();

    html += '</div>'; // .sheet-full-only
    html += '</div>'; // .gop-root
    return html;
  }

  function _matrixMatchCount() {
    if (!_weatherCtx || !_weatherCtx.hasLive) return 0;
    var n = 0;
    var rows = _matrixRows(false);
    for (var i = 0; i < rows.length; i++) if (rows[i].match) n++;
    rows = _matrixRows(true);
    for (var j = 0; j < rows.length; j++) if (rows[j].match) n++;
    return n;
  }

  // ═══ Closet persistence (assign / remove = edit the item's best-for) ════

  function _clearGearLibraryCache() {
    try {
      if (typeof window.AppCache !== 'undefined' && window.AppCache && typeof window.AppCache.clear === 'function') {
        window.AppCache.clear('getGearLibraryFull');
      }
    } catch (_) { }
  }

  function _persistItem(item, bestForTemp, bestForActivity) {
    var origName = String(item.name || item.item || item.displayName || '').trim();
    var payload = {
      name: origName,
      brand: item.brand || '',
      category: item.category || '',
      subcategory: Array.isArray(item.subcategory) ? item.subcategory.join(';') : (item.subcategory || ''),
      description: item.description || item.desc || '',
      imageUrl: item.imageUrl || item.imgUrl || '',
      weight: item.weight != null ? item.weight : 0,
      price: item.price || '',
      url: item.url || '',
      markedAsWeightType: item.markedAsWeightType != null ? item.markedAsWeightType : (item.isWorn ? 1 : (item.isConsumable ? 2 : 0)),
      quantity: item.quantity != null ? item.quantity : 1,
      unit: item.unit || 'g',
      tags: Array.isArray(item.tags) ? item.tags : [],
      bestForTemp: bestForTemp,
      bestForActivity: bestForActivity
    };
    var applyLocal = function () {
      if (Array.isArray(window.cachedGearItems)) {
        for (var i = 0; i < window.cachedGearItems.length; i++) {
          var it = window.cachedGearItems[i];
          if ((it.name || it.item || it.displayName) === origName) {
            it.bestForTemp = bestForTemp;
            it.bestForActivity = bestForActivity;
          }
        }
      }
    };
    if (!window.API || typeof window.API.rpc !== 'function') {
      applyLocal();
      _softRefreshAll();
      return;
    }
    window.API.rpc('editGearItemServer', origName, payload).then(function () {
      _clearGearLibraryCache();
      applyLocal();
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('✅ "' + origName + '" updated in your Gear Closet.');
      }
      _softRefreshAll();
    }).catch(function (err) {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('Could not update item: ' + ((err && err.message) || err), 'error');
      }
    });
  }

  // Assign a closet item to a (temp × activity) cell → merge the tokens into
  // the item's bestForTemp / bestForActivity (deduped), then persist.
  function _assignItem(item, tempKey, actKey) {
    var temps = _splitMulti(item.bestForTemp).map(_normTempKey);
    var acts = _splitMulti(item.bestForActivity).map(_normActivityId);
    if (temps.indexOf(tempKey) === -1) temps.push(tempKey);
    if (acts.indexOf(actKey) === -1) acts.push(actKey);
    var tempTokens = temps.map(function (k) { return TEMP_TOKEN_BY_KEY[k] || k; });
    var actTokens = acts.map(function (k) { return ACT_TOKEN_BY_KEY[k] || k; });
    _persistItem(item, tempTokens.join(';'), actTokens.join(';'));
  }

  // Remove the (temp × activity) pair from an item (used by the chip ✕).
  function _removeItemTokens(item, tempKey, actKey) {
    var temps = _splitMulti(item.bestForTemp).map(_normTempKey).filter(function (k) { return k !== tempKey; });
    var acts = _splitMulti(item.bestForActivity).map(_normActivityId).filter(function (k) { return k !== actKey; });
    var tempTokens = temps.length ? temps.map(function (k) { return TEMP_TOKEN_BY_KEY[k] || k; }) : [];
    var actTokens = acts.length ? acts.map(function (k) { return ACT_TOKEN_BY_KEY[k] || k; }) : [];
    _persistItem(item, tempTokens.join(';'), actTokens.join(';'));
  }

  function _findItemByName(name) {
    var items = _readClosetItems();
    for (var i = 0; i < items.length; i++) {
      if ((items[i].name || items[i].item || items[i].displayName) === name) return items[i];
    }
    return null;
  }

  function _openItemEditor(item) {
    if (item && typeof window.globalShowEditGearModal === 'function') {
      window.globalShowEditGearModal(item, function () {
        _clearGearLibraryCache();
        _refetchClosetAndRefresh();
      });
    }
  }

  function _openNewItemFlow(tempKey, actKey, isSleep) {
    if (typeof window.globalShowAddGearModalWithPrefilledItem !== 'function') {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('Gear editor unavailable right now.', 'warning');
      }
      return;
    }
    window.globalShowAddGearModalWithPrefilledItem({
      category: isSleep ? 'Sleep' : 'Clothing',
      bestForTemp: TEMP_TOKEN_BY_KEY[tempKey] || tempKey,
      bestForActivity: ACT_TOKEN_BY_KEY[actKey] || actKey
    }, function () {
      _clearGearLibraryCache();
      _refetchClosetAndRefresh();
    });
  }

  function _refetchClosetAndRefresh() {
    if (!window.API || typeof window.API.rpc !== 'function') { _softRefreshAll(); return; }
    window.API.rpc('getGearLibraryFull').then(function (data) {
      if (Array.isArray(data)) {
        try { window.cachedGearItems = data; } catch (_) { }
      }
      _softRefreshAll();
    }).catch(function () { _softRefreshAll(); });
  }

  // ═══ Event binding ══════════════════════════════════════════════════════

  function _closeAssignPopover(container) {
    var pop = container.querySelector('#gop-assign-pop');
    if (pop) pop.setAttribute('hidden', '');
  }

  function _openAssignPopover(container, trigger, rowKey, isSleep) {
    var pop = container.querySelector('#gop-assign-pop');
    if (!pop) return;
    var parts = String(rowKey || '').split('|');
    var tempKey = parts[0] || '';
    var actKey = parts[1] || '';
    var tempLabel = '';
    for (var i = 0; i < TEMP_AXIS.length; i++) {
      if (TEMP_AXIS[i].key === tempKey) { tempLabel = TEMP_AXIS[i].label; break; }
    }
    var head = pop.querySelector('#gop-ap-head');
    if (head) head.textContent = 'Assign gear — ' + tempLabel + ' × ' + _actDisplay(actKey);

    // Items already in the cell (exact match) get a ✓ so the user sees the
    // current state; the rest are one click away.
    var items = _sectionItems(isSleep);
    var existing = {};
    var hits = _cellItems(items, isSleep, tempKey, actKey);
    for (var h = 0; h < hits.length; h++) existing[hits[h].name] = true;

    var list = pop.querySelector('#gop-ap-list');
    var listHtml = '';
    for (var i2 = 0; i2 < items.length; i2++) {
      var it = items[i2];
      var itName = String(it.name || it.item || it.displayName || '').trim();
      if (!itName) continue;
      var layer = _subToLayer(it, isSleep);
      listHtml += '<button type="button" class="gop-ap-item' + (existing[itName] ? ' gop-ap-item--in' : '') + '" data-gop-assign-item="' + _escAttr(itName) + '">' +
        '<span class="gop-ap-ico">' + (GEAR_ICONS[layer] || '📦') + '</span>' +
        '<span class="gop-ap-name">' + _esc(itName) + '</span>' +
        '<span class="gop-ap-meta">' + _esc((isSleep ? SLEEP_LABELS : CLOTHING_LABELS)[layer] || layer) + (existing[itName] ? ' · in cell' : '') + '</span>' +
        '</button>';
    }
    if (list) list.innerHTML = listHtml || '<div class="gop-ap-empty">No ' + (isSleep ? 'sleep' : 'clothing') + ' items yet — create one below.</div>';

    pop.setAttribute('data-gop-row', rowKey);
    pop.removeAttribute('hidden');
    // Anchor under the trigger (fixed so it never clips inside the table).
    if (trigger && typeof trigger.getBoundingClientRect === 'function') {
      var r = trigger.getBoundingClientRect();
      pop.style.position = 'fixed';
      pop.style.left = Math.max(8, Math.min(r.right - 220, (window.innerWidth || 1200) - 228)) + 'px';
      pop.style.top = (r.bottom + 6) + 'px';
    } else {
      pop.style.position = 'absolute';
      pop.style.right = '8px';
      pop.style.top = '8px';
    }
  }

  function _bindEvents(container, props) {
    var S = (typeof window !== 'undefined' && window._sharedPanel) || null;

    // ── Open Full button (condensed) ────────────────────────────────
    var openFullBtn = container.querySelector('#gop-open-full');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', function () {
        var wrapper = container.closest ? container.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Tabs ─────────────────────────────────────────────────────────
    var tabs = container.querySelectorAll('[data-gop-tab]');
    for (var t = 0; t < tabs.length; t++) {
      (function (tab) {
        tab.addEventListener('click', function () {
          _activeTab = tab.getAttribute('data-gop-tab');
          _saveViewState();
          _softRefreshAll();
        });
      })(tabs[t]);
    }

    // ── Hero stat buttons → jump to tab ──────────────────────────────
    var heroStats = container.querySelectorAll('.gop-hero-stat');
    for (var hs = 0; hs < heroStats.length; hs++) {
      (function (statBtn) {
        statBtn.addEventListener('click', function () {
          var target = statBtn.getAttribute('data-filter');
          if (target === 'clothing' || target === 'sleep') {
            _activeTab = target;
            _saveViewState();
            _softRefreshAll();
          }
        });
      })(heroStats[hs]);
    }

    // The shared builder renders side pills as role=button; the 🌙 Night
    // pill here is purely informational.
    var gopPills = container.querySelectorAll('.gop-hero-pill');
    for (var gp = 0; gp < gopPills.length; gp++) {
      gopPills[gp].removeAttribute('role');
      gopPills[gp].removeAttribute('tabindex');
    }

    // ── View toggle ──────────────────────────────────────────────────
    if (S && typeof S.wireViewToggle === 'function') {
      S.wireViewToggle(container, function (view) {
        _viewMode = view === 'table' ? 'table' : 'grid';
        _saveViewState();
        _softRefreshAll();
      });
    } else {
      var viewBtns = container.querySelectorAll('[data-view]');
      for (var v = 0; v < viewBtns.length; v++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            _viewMode = btn.getAttribute('data-view');
            _saveViewState();
            _softRefreshAll();
          });
        })(viewBtns[v]);
      }
    }

    var isSleep = _activeTab === 'sleep';

    // ── Chip click → edit the item in the Gear Closet ────────────────
    var chips = container.querySelectorAll('[data-gop-item]');
    for (var ci = 0; ci < chips.length; ci++) {
      (function (chip) {
        chip.addEventListener('click', function (e) {
          if (e && e.target && e.target.closest && e.target.closest('.gop-chip-x')) return; // ✕ handles removal
          _closeAssignPopover(container);
          _openItemEditor(_findItemByName(chip.getAttribute('data-gop-item')));
        });
      })(chips[ci]);
    }

    // ── Chip ✕ → remove the (temp × activity) pair from the item ────
    var removeBtns = container.querySelectorAll('[data-gop-remove]');
    for (var rb = 0; rb < removeBtns.length; rb++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          e.preventDefault();
          var item = _findItemByName(btn.getAttribute('data-gop-item'));
          var row = btn.closest ? btn.closest('[data-gop-temp]') : null;
          if (!item || !row) return;
          _removeItemTokens(item, row.getAttribute('data-gop-temp'), row.getAttribute('data-gop-act'));
        });
      })(removeBtns[rb]);
    }

    // ── Assign triggers (＋ in cells + row button + grid card) ──────
    var assignBtns = container.querySelectorAll('[data-gop-assign]');
    for (var ab = 0; ab < assignBtns.length; ab++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          e.preventDefault();
          var rowKey = btn.getAttribute('data-gop-assign');
          _openAssignPopover(container, btn, rowKey, _activeTab === 'sleep');
        });
      })(assignBtns[ab]);
    }

    // ── Assign popover: pick an existing item ───────────────────────
    // The row key (temp|act) is stored on the popover when it opens, so the
    // item/new handlers don't have to re-parse the header text.
    var assignItems = container.querySelectorAll('[data-gop-assign-item]');
    for (var ai = 0; ai < assignItems.length; ai++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          e.preventDefault();
          var pop = container.querySelector('#gop-assign-pop');
          var item = _findItemByName(btn.getAttribute('data-gop-assign-item'));
          if (!item || !pop) return;
          var rowKey = pop.getAttribute('data-gop-row') || '';
          var parts = rowKey.split('|');
          var tempKey = parts[0];
          var actKey = parts[1];
          if (!tempKey || !actKey) return;
          _assignItem(item, tempKey, actKey);
          _closeAssignPopover(container);
        });
      })(assignItems[ai]);
    }

    // ── Assign popover: create a new item ───────────────────────────
    var newBtn = container.querySelector('#gop-ap-new');
    if (newBtn) {
      newBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        e.preventDefault();
        var pop = container.querySelector('#gop-assign-pop');
        if (pop) {
          var rowKey = pop.getAttribute('data-gop-row') || '';
          var parts = rowKey.split('|');
          var tempKey = parts[0] || 'gt18';
          var actKey = parts[1] || 'hiking';
          _closeAssignPopover(container);
          _openNewItemFlow(tempKey, actKey, _activeTab === 'sleep');
        }
      });
    }

    // Close popover on outside click / Escape.
    var pop = container.querySelector('#gop-assign-pop');
    if (pop) {
      var closeHandler = function (ev) {
        if (pop.hasAttribute('hidden')) return;
        if (ev && ev.target && (ev.target.closest ? ev.target.closest('#gop-assign-pop, [data-gop-assign]') : false)) return;
        pop.setAttribute('hidden', '');
      };
      container.addEventListener('click', closeHandler);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          var p = container.querySelector('#gop-assign-pop');
          if (p) p.setAttribute('hidden', '');
        }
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
      '.gop-root { font-family: \'Inter\', -apple-system, BlinkMacSystemFont, sans-serif; }',

      /* Hero */
      '.gop-hero-zone { display: flex; align-items: center; gap: 14px; padding: 18px 22px 12px; position: relative; flex-wrap: wrap; }',
      '.gop-hero-zone > .gop-hero { flex: 1; min-width: 260px; margin-bottom: 0; }',
      '.gop-hero { position: relative; overflow: hidden; display: flex; align-items: center; gap: 16px; flex-wrap: wrap; background: linear-gradient(135deg, rgba(6,182,212,0.10), rgba(59,130,246,0.06)); border: 1px solid rgba(6,182,212,0.18); border-radius: var(--radius-lg, 16px); padding: 14px 18px; box-shadow: 0 0 24px rgba(6,182,212,0.06); }',
      '.gop-hero::before { content: \'\'; position: absolute; inset: 0 0 auto 0; height: 3px; background: linear-gradient(90deg, var(--gop-grad1, #22d3ee) 0%, var(--gop-grad2, #60a5fa) 35%, var(--gop-grad3, #c084fc) 65%, var(--gop-r15, #fbbf24) 100%); opacity: 0.85; }',
      '.gop-hero-ico { width: 52px; height: 52px; border-radius: 14px; background: linear-gradient(135deg, rgba(6,182,212,0.20), rgba(96,165,250,0.12)); display: grid; place-items: center; font-size: 26px; flex-shrink: 0; }',
      '.gop-hero-body { flex: 1; min-width: 0; }',
      '.gop-hero-title { font-family: \'Outfit\', sans-serif; font-weight: 800; font-size: 18px; color: var(--text-primary, #f8fafc); margin-bottom: 6px; }',
      '.gop-hero-stats { display: flex; flex-direction: row; flex-wrap: nowrap; align-items: center; gap: 16px; font-size: 12px; color: var(--text-secondary, #94a3b8); }',
      '.gop-hero-stats strong { font-weight: 800; font-family: \'Outfit\', sans-serif; color: var(--text-primary, #f8fafc); }',
      '.gop-hero-accent { color: var(--accent, #06b6d4) !important; }',
      '.gop-hero-warning { color: var(--warning, #f59e0b) !important; }',
      '.gop-hero-stat { background: transparent; border: 0; padding: 4px 8px; margin: -4px -4px; border-radius: 6px; cursor: pointer; font: inherit; color: inherit; display: inline-flex; align-items: center; gap: 0; white-space: nowrap; transition: background 0.15s ease, transform 0.15s ease; min-height: 32px; }',
      '.gop-hero-stat:hover { background: rgba(6,182,212,0.10); }',
      '.gop-hero-stat:focus-visible { outline: 2px solid var(--accent, #06b6d4); outline-offset: 2px; }',
      '.gop-hero-pills { display: flex; gap: 8px; flex-shrink: 0; }',
      '.gop-hero-pill { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 12px; border-radius: 8px; background: rgba(15,20,35,0.6); border: 1px solid rgba(255,255,255,0.07); }',
      '.gop-hero-pill-label { font-size: 7px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: var(--text-tertiary, #64748b); }',
      '.gop-hero-pill-val { font-family: \'Outfit\', sans-serif; font-weight: 850; font-size: 13px; color: var(--gop-r8, #67e8f9); }',
      '.gop-fh-actions { display: flex; gap: 8px; align-items: center; flex-shrink: 0; }',

      /* Tabs */
      '.gop-tab-bar { display: flex; gap: 0; padding: 0 22px; margin-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,0.05); }',
      '.gop-tab { padding: 11px 20px; font-size: 12.5px; font-weight: 700; letter-spacing: 0.3px; color: var(--text-tertiary, #64748b); cursor: pointer; border-bottom: 2px solid transparent; transition: all 0.18s; display: flex; align-items: center; gap: 8px; font-family: \'Outfit\', sans-serif; background: none; }',
      '.gop-tab:hover { color: var(--text-secondary, #94a3b8); }',
      '.gop-tab.gop-tab-active { color: var(--accent, #06b6d4); border-bottom-color: var(--accent, #06b6d4); }',
      '.gop-tb-ico { font-size: 16px; }',
      '.gop-tb-cnt { font-size: 9px; font-weight: 800; letter-spacing: 0.3px; padding: 2px 8px; border-radius: 99px; background: rgba(255,255,255,0.03); color: var(--text-tertiary, #64748b); margin-left: 4px; border: 1px solid rgba(255,255,255,0.04); }',
      '.gop-tab.gop-tab-active .gop-tb-cnt { background: rgba(6,182,212,0.10); color: var(--accent, #06b6d4); border-color: rgba(6,182,212,0.15); }',

      /* Weather bar */
      '.gop-wx-bar { display: flex; align-items: center; gap: 16px; padding: 10px 22px; margin: 0 22px 14px; background: linear-gradient(135deg, rgba(6,182,212,0.06) 0%, rgba(59,130,246,0.03) 50%, transparent 100%); border: 1px solid rgba(6,182,212,0.10); border-radius: var(--radius, 12px); }',
      '.gop-wx-ico { font-size: 22px; flex-shrink: 0; }',
      '.gop-wx-txt { font-size: 11.5px; color: var(--text-secondary, #94a3b8); line-height: 1.5; flex: 1; }',
      '.gop-wx-txt strong { color: var(--text-primary, #e2e8f0); }',
      '.gop-wx-pills { display: flex; gap: 6px; margin-left: auto; flex-shrink: 0; }',
      '.gop-wx-pill { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 10px; border-radius: 7px; background: rgba(15,20,35,0.6); border: 1px solid rgba(255,255,255,0.05); }',
      '.gop-wp-l { font-size: 6.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: var(--text-tertiary, #64748b); }',
      '.gop-wp-v { font-family: \'Outfit\', sans-serif; font-weight: 850; font-size: 12px; color: var(--text-primary, #e2e8f0); }',
      '.gop-wp-v.gop-wp-cold { color: var(--gop-r8, #67e8f9); }',
      '.gop-wp-v.gop-wp-wet { color: var(--gop-l1, #93c5fd); }',

      /* Content + matrix table */
      '.gop-content { padding: 0 22px 22px; position: relative; }',
      '.gop-table-wrap { overflow-x: auto; border-radius: var(--radius, 12px); border: 1px solid rgba(255,255,255,0.04); margin-bottom: 10px; }',
      '.gop-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 11px; }',
      '.gop-table thead th { text-align: left; padding: 10px 8px; font-size: 8px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.7px; color: var(--text-tertiary, #64748b); border-bottom: 1px solid rgba(255,255,255,0.05); background: rgba(255,255,255,0.015); white-space: nowrap; }',
      '.gop-table tbody td { padding: 8px; border-bottom: 1px solid rgba(255,255,255,0.025); vertical-align: middle; }',
      '.gop-table tbody tr:hover td { background: rgba(6,182,212,0.03); }',
      '.gop-table tbody tr.gop-row-match td { background: rgba(6,182,212,0.04); }',
      '.gop-table tbody tr.gop-row-match td:first-of-type { border-left: 3px solid var(--accent, #06b6d4); }',
      '.gop-th-combo { min-width: 150px; }',
      '.gop-th-gear { min-width: 96px; }',
      '.gop-th-assign { width: 72px; }',

      /* Matrix group headers */
      '.gop-matrix-group td { background: rgba(255,255,255,0.02) !important; }',
      '.gop-matrix-group { border-bottom: 1px solid rgba(255,255,255,0.06); }',
      '.gop-mg-ico { font-size: 15px; margin-right: 6px; }',
      '.gop-mg-label { font-family: \'Outfit\', sans-serif; font-weight: 800; font-size: 11px; letter-spacing: 0.5px; color: var(--text-primary, #e2e8f0); }',
      '.gop-mg-sub { font-size: 9.5px; color: var(--text-tertiary, #64748b); margin-left: 8px; }',
      '.gop-gh-cnt { float: right; font-size: 9.5px; font-weight: 700; color: var(--text-tertiary, #64748b); background: rgba(255,255,255,0.03); padding: 2px 8px; border-radius: 99px; }',

      /* Combo cell (row head) */
      '.gop-td-combo { white-space: nowrap; }',
      '.gop-combo-temp { display: inline-flex; align-items: center; gap: 4px; font-family: \'Outfit\', sans-serif; font-weight: 800; font-size: 11.5px; color: var(--text-primary, #f8fafc); margin-right: 8px; }',
      '.gop-combo-act { display: inline-flex; }',

      /* Badges */
      '.gop-temp-badge { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 6px; font-size: 9.5px; font-weight: 800; letter-spacing: 0.2px; white-space: nowrap; }',
      '.gop-tb-gt18 { background: rgba(251,191,36,0.10); color: var(--gop-gt18, #fcd34d); border: 1px solid rgba(251,191,36,0.18); }',
      '.gop-tb-r8 { background: rgba(34,211,238,0.10); color: var(--gop-r8, #67e8f9); border: 1px solid rgba(34,211,238,0.18); }',
      '.gop-tb-r2 { background: rgba(192,132,252,0.10); color: var(--gop-r2, #c4b5fd); border: 1px solid rgba(192,132,252,0.18); }',
      '.gop-tb-lt0 { background: rgba(248,113,113,0.10); color: var(--gop-lt0, #fca5a5); border: 1px solid rgba(248,113,113,0.18); }',
      '.gop-tb-match { box-shadow: 0 0 12px rgba(6,182,212,0.3); border-color: var(--accent, #06b6d4) !important; }',
      '.gop-act-badge { display: inline-flex; align-items: center; gap: 3px; padding: 2px 9px; border-radius: 5px; font-size: 9px; font-weight: 700; white-space: nowrap; }',
      '.gop-ab-hike { background: rgba(52,211,153,0.10); color: var(--gop-r12, #34d399); border: 1px solid rgba(52,211,153,0.18); }',
      '.gop-ab-run { background: rgba(248,113,113,0.10); color: var(--gop-lt0, #fca5a5); border: 1px solid rgba(248,113,113,0.18); }',

      /* Cells + chips */
      '.gop-cell { display: flex; align-items: center; gap: 4px; min-height: 28px; }',
      '.gop-cell-chips { display: flex; flex-wrap: wrap; gap: 4px; flex: 1; min-width: 0; }',
      '.gop-cell-empty { color: var(--text-tertiary, #64748b); font-size: 10px; opacity: 0.5; }',
      '.gop-chip-item { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 5px; border: 1px solid rgba(255,255,255,0.06); background: rgba(255,255,255,0.03); cursor: pointer; transition: all 0.12s; font-size: 10px; max-width: 150px; }',
      '.gop-chip-item:hover { border-color: rgba(6,182,212,0.35); background: rgba(6,182,212,0.08); }',
      '.gop-chip-item--any { border-style: dashed; border-color: rgba(168,85,247,0.35); background: rgba(168,85,247,0.06); }',
      '.gop-chip-ico { font-size: 11px; flex-shrink: 0; }',
      '.gop-chip-any { font-size: 7.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; color: var(--gop-grad3, #c084fc); background: rgba(168,85,247,0.14); border-radius: 3px; padding: 1px 4px; }',
      '.gop-chip-name { font-weight: 600; color: var(--text-primary, #e2e8f0); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.gop-chip-x { width: 16px; height: 16px; border: none; background: transparent; color: var(--text-tertiary, #64748b); font-size: 9px; cursor: pointer; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; padding: 0; }',
      '.gop-chip-x:hover { background: rgba(248,113,113,0.18); color: var(--gop-lt0, #fca5a5); }',
      '.gop-cell-add { width: 20px; height: 20px; border-radius: 5px; border: 1px dashed rgba(255,255,255,0.14); background: transparent; color: var(--text-tertiary, #64748b); font-size: 11px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; transition: all 0.12s; }',
      '.gop-cell-add:hover { border-color: rgba(6,182,212,0.4); color: var(--accent, #06b6d4); background: rgba(6,182,212,0.06); }',
      '.gop-td-assign { text-align: center; }',
      '.gop-assign-btn { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.02); color: var(--text-secondary, #94a3b8); font-size: 9px; font-weight: 700; cursor: pointer; white-space: nowrap; font-family: inherit; transition: all 0.12s; }',
      '.gop-assign-btn:hover { border-color: rgba(6,182,212,0.3); color: var(--accent, #06b6d4); background: rgba(6,182,212,0.05); }',

      /* Assign popover */
      '.gop-assign-pop { position: fixed; z-index: 120; width: 220px; max-height: 320px; display: flex; flex-direction: column; background: rgba(10,15,28,0.97); border: 1px solid rgba(255,255,255,0.12); border-radius: 10px; padding: 6px; box-shadow: 0 20px 50px rgba(0,0,0,0.6); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); }',
      '.gop-assign-pop[hidden] { display: none; }',
      '.gop-ap-head { font-size: 11px; font-weight: 800; color: var(--text-primary, #f8fafc); padding: 6px 8px 8px; border-bottom: 1px solid rgba(255,255,255,0.06); margin-bottom: 4px; }',
      '.gop-ap-list { overflow-y: auto; display: flex; flex-direction: column; gap: 1px; }',
      '.gop-ap-item { display: flex; align-items: center; gap: 7px; padding: 6px 8px; border-radius: 6px; font-size: 11px; color: var(--text-secondary, #94a3b8); cursor: pointer; transition: all 0.10s; border: none; background: none; font-family: inherit; width: 100%; text-align: left; }',
      '.gop-ap-item:hover { background: rgba(6,182,212,0.08); color: var(--text-primary, #f8fafc); }',
      '.gop-ap-item--in { opacity: 0.7; }',
      '.gop-ap-ico { font-size: 13px; flex-shrink: 0; }',
      '.gop-ap-name { font-weight: 600; color: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }',
      '.gop-ap-meta { font-size: 9px; color: var(--text-tertiary, #64748b); flex-shrink: 0; }',
      '.gop-ap-empty { font-size: 10.5px; color: var(--text-tertiary, #64748b); padding: 10px 8px; text-align: center; }',
      '.gop-ap-new { display: flex; align-items: center; gap: 6px; margin-top: 4px; padding: 7px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; color: var(--accent, #06b6d4); cursor: pointer; border: 1px dashed rgba(6,182,212,0.3); background: rgba(6,182,212,0.05); font-family: inherit; width: 100%; text-align: left; }',
      '.gop-ap-new:hover { background: rgba(6,182,212,0.10); border-color: rgba(6,182,212,0.5); }',

      /* Grid view */
      '.gop-grid-view { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }',
      '.gop-grid-card { background: linear-gradient(180deg, rgba(20,28,48,0.7) 0%, rgba(12,18,30,0.6) 100%); border: 1px solid rgba(255,255,255,0.05); border-radius: var(--radius, 12px); padding: 14px; transition: all 0.2s cubic-bezier(0.25, 0.8, 0.25, 1.2); }',
      '.gop-grid-card:hover { border-color: rgba(6,182,212,0.2); background: linear-gradient(180deg, rgba(24,34,56,0.8) 0%, rgba(14,22,36,0.7) 100%); transform: translateY(-2px); box-shadow: 0 12px 35px rgba(0,0,0,0.4); }',
      '.gop-grid-card.gop-grid-match { border-left: 3px solid var(--accent, #06b6d4); box-shadow: 0 0 15px rgba(6,182,212,0.08); }',
      '.gop-gc-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }',
      '.gop-gc-head-left { display: flex; align-items: center; gap: 8px; }',
      '.gop-gc-badges { display: flex; gap: 4px; align-items: center; }',
      '.gop-gc-layers { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; margin-bottom: 10px; }',
      '.gop-gc-layer { background: rgba(0,0,0,0.2); border-radius: 7px; padding: 6px 8px; display: flex; align-items: center; gap: 5px; font-size: 10.5px; border: 1px solid rgba(255,255,255,0.03); }',
      '.gop-gc-layer.gop-gcl-empty { color: var(--text-tertiary, #64748b); font-style: italic; opacity: 0.4; }',
      '.gop-gcl-label { font-size: 8px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.3px; color: var(--text-tertiary, #64748b); min-width: 24px; flex-shrink: 0; }',
      '.gop-gcl-name { font-weight: 600; color: var(--text-primary, #e2e8f0); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.gop-gc-foot { display: flex; align-items: center; justify-content: space-between; }',
      '.gop-gc-count { font-size: 9.5px; color: var(--text-tertiary, #64748b); font-weight: 700; }',
      '.gop-gc-assign { display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border-radius: 6px; border: 1px solid rgba(6,182,212,0.3); background: rgba(6,182,212,0.06); color: var(--accent, #06b6d4); font-size: 9.5px; font-weight: 800; cursor: pointer; font-family: inherit; transition: all 0.12s; }',
      '.gop-gc-assign:hover { background: rgba(6,182,212,0.12); border-color: rgba(6,182,212,0.5); }',

      /* Loading */
      '@keyframes gop-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',
    ].join('\n');
    document.head.appendChild(style);
  }

  // ═══ Mount / Unmount / Refresh / GetContent ════════════════════════════

  var _closetFetchDone = false;
  function _ensureClosetLoaded(slotEl, props) {
    if (_closetFetchDone) return;
    var items = _readClosetItems();
    if (items && items.length) { _closetFetchDone = true; return; }
    _closetFetchDone = true;
    if (!window.API || typeof window.API.rpc !== 'function') return;
    window.API.rpc('getGearLibraryFull').then(function (data) {
      if (Array.isArray(data) && data.length) {
        try { window.cachedGearItems = data; } catch (_) { }
        if (slotEl && slotEl.isConnected) _softRefreshAll();
      }
    }).catch(function () { });
  }

  function _updateGearBadge() {
    var count = 0;
    if (window.appDataStore && typeof window.appDataStore.getGearList === 'function') {
      try { var list = window.appDataStore.getGearList(); count = Array.isArray(list) ? list.length : 0; } catch (_) { }
    }
    if (typeof window !== 'undefined' && window.globalAppEventBus &&
      typeof window.globalAppEventBus.emit === 'function') {
      try {
        window.globalAppEventBus.emit('gear:updated', { tabId: 'gear-optimizer', count: count });
      } catch (_) { }
    }
    if (typeof window !== 'undefined' && window.appDataStore &&
      typeof window.appDataStore.notify === 'function') {
      try { window.appDataStore.notify('gear'); } catch (_) { }
    }
  }

  function _softRefreshAll() {
    var slot = window.__gopSlotEl;
    var p = window.__gopProps;
    if (slot && slot.isConnected) {
      slot.innerHTML = _buildHtml(p);
      _bindEvents(slot, p);
      _updateGearBadge();
    }
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    window.__gopSlotEl = slotEl;
    window.__gopProps = props;
    _injectCss();
    _ensureClosetLoaded(slotEl, props);
    slotEl.innerHTML = _buildHtml(props);
    _bindEvents(slotEl, props);
    _updateGearBadge();
  }

  function unmount() {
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
    // Global soft-refresh trigger — external callers (e.g. the gear dialog's
    // post-save callback) re-render the mounted panel.
    window._triggerGopRefresh = function () {
      _softRefreshAll();
    };
  }
})();
