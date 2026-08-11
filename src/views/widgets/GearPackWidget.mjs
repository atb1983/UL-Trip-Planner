/**
 * GearPackWidget.mjs — V3 Gear Pack main card (weather-driven recommendations).
 * =============================================================================
 *
 * Mounts into a Focus grid slot (slot-gearpack-at) on the Active Trip view. Shows ONLY
 * weather-relevant gear (Clothing + Sleep + Shelter), NOT the whole closet.
 *
 * Data cascade:
 *   1. window.lastApiResult.totalList — trip-specific gear with packed state
 *   2. window.__tdWeatherService — live weather for forecast pills
 *   3. Trip draft (td_shell_designer_draft) — temp/conditions for MUST/AUTO
 *   4. window.GearRepository.getAll() — fallback gear list
 *
 * MUST badge: item critical for safety at current temps (e.g. puffy at -4°C)
 * AUTO badge: item recommended as precaution (e.g. rain shell at 10% precip)
 *
 * Mount: window.mountGearPackWidget(slotEl, props)
 *   props.locale: 'en' | 'es'
 *
 * Window-attached; registered as 'GearPack' in WidgetRegistry.
 */

  'use strict';

  // ── Helpers ──────────────────────────────────────────────────────────

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _fmtWt(g) {
    if (g == null || isNaN(g)) return '--';
    if (g >= 1000) return (g / 1000).toFixed(2) + ' kg';
    return Math.round(g) + ' g';
  }

  // ── Data access ──────────────────────────────────────────────────────

  function _readDraft() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (raw) { var p = JSON.parse(raw); if (p && p.origin) return p; }
    } catch (_) {}
    return null;
  }

  // UX audit Rec 4: read the active-trip confirmation state
  // (td_active_trip_confirm_state — same key ActiveTripView uses) so the
  // confirm bar only shows in pre-deploy and hides once confirmed.
  function _readConfirmState() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_active_trip_confirm_state');
      if (raw) { var p = JSON.parse(raw); if (p && typeof p === 'object') return p; }
    } catch (_) {}
    return { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  }

  // Best-effort persistence fallback when globalFinishPacking isn't wired
  // yet (isolated context / early boot) — mirrors ActiveTripView's
  // atSaveConfirmState. Manual merge (ES5-style module, no Object.assign).
  function _persistConfirm(update) {
    try {
      var cur = _readConfirmState();
      var next = {};
      for (var k in cur) { if (cur.hasOwnProperty(k)) next[k] = cur[k]; }
      for (var uk in (update || {})) { if (update.hasOwnProperty(uk)) next[uk] = update[uk]; }
      window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(next));
    } catch (_) {}
  }

  function _getGearItems() {
    if (typeof window === 'undefined') return [];
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
        return window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    try {
      if (window.GearRepository && typeof window.GearRepository.getAll === 'function') {
        var all = window.GearRepository.getAll();
        if (Array.isArray(all) && all.length > 0) return all;
      }
    } catch (_) {}
    return [];
  }

  function _getPackedState() {
    try {
      if (window.lastApiResult && typeof window.lastApiResult.getPackedItems === 'function') {
        return window.lastApiResult.getPackedItems();
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && window.lastApiResult.packedItems) {
        return window.lastApiResult.packedItems;
      }
    } catch (_) {}
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  // ── Weather context ──────────────────────────────────────────────────

  function _getWeather(draft) {
    var ctx = { dayTemp: '--', nightTemp: '--', wind: '--', precip: '--', sky: '⛅',
                tempHigh: null, tempLow: null, rain: null, hasLive: false };

    try {
      if (window.__tdWeatherService && typeof window.__tdWeatherService.getWeatherData === 'function') {
        var origin = (draft && draft.origin) || '';
        var src = (draft && draft.forecastSource) || 'live';
        var w = window.__tdWeatherService.getWeatherData(origin, false, src);
        if (w && w.current) {
          ctx.hasLive = true;
          var c = w.current;
          if (typeof c.temp === 'number') { ctx.tempHigh = c.temp; ctx.dayTemp = Math.round(c.temp) + '°C'; }
          if (typeof c.lo === 'number') { ctx.tempLow = c.lo; ctx.nightTemp = Math.round(c.lo) + '°C'; }
          if (typeof c.wind === 'number') ctx.wind = c.wind + ' km/h';
          if (typeof c.rain === 'number') { ctx.rain = c.rain; ctx.precip = c.rain + '%'; }
          if (w.icon) ctx.sky = w.icon;
          if (w.condition) ctx.sky = w.condition;
          if (w.daily && w.daily.length > 0) {
            var d0 = w.daily[0];
            if (d0.low != null) { ctx.tempLow = d0.low; ctx.nightTemp = Math.round(d0.low) + '°C'; }
            if (d0.high != null) { ctx.tempHigh = d0.high; ctx.dayTemp = Math.round(d0.high) + '°C'; }
          }
          return ctx;
        }
      }
    } catch (_) {}

    if (draft) {
      var intensity = draft.intensity || 'mod';
      ctx.tempHigh = draft.tempHigh ? parseFloat(draft.tempHigh) : (intensity === 'low' ? 21 : intensity === 'high' ? 10 : 15);
      ctx.tempLow = draft.tempLow ? parseFloat(draft.tempLow) : (intensity === 'low' ? 10 : intensity === 'high' ? 0 : 5);
      ctx.dayTemp = ctx.tempHigh + '°C';
      ctx.nightTemp = ctx.tempLow + '°C';
      ctx.wind = draft.windMax ? draft.windMax + ' km/h' : '--';
      ctx.rain = draft.precipChance ? parseFloat(draft.precipChance) : 0;
      ctx.precip = ctx.rain + '%';
      ctx.sky = draft.weatherCondition || '⛅';
    }
    return ctx;
  }

  // ── MUST / AUTO tagging heuristics ──────────────────────────────────

  function _tagItem(item, wxCtx) {
    var name = ((item && (item.name || item.item)) || '').toLowerCase();
    var cat = ((item && item.category) || '').toLowerCase();
    var tags = (item && item.tags) || [];
    if (!Array.isArray(tags) && typeof tags === 'string') tags = tags.split(',').map(function (s) { return s.trim().toLowerCase(); });

    // Respect pre-existing tags from gear data
    if (tags.indexOf('must-pack') >= 0 || tags.indexOf('must') >= 0) return 'must';
    if (tags.indexOf('auto-recommend') >= 0 || tags.indexOf('auto') >= 0) return 'auto';

    var tempLow = wxCtx.tempLow;
    var tempHigh = wxCtx.tempHigh;
    var rain = wxCtx.rain;

    // MUST: critical insulation for sub-freezing
    if (tempLow != null && tempLow <= 0) {
      if (name.indexOf('puffy') >= 0 || name.indexOf('down') >= 0 ||
          name.indexOf('insulated') >= 0 || name.indexOf('quilt') >= 0 ||
          name.indexOf('sleeping bag') >= 0 || name.indexOf('20') >= 0 ||
          name.indexOf('glove') >= 0 || name.indexOf('mitten') >= 0) return 'must';
      if (cat.indexOf('sleep') >= 0 && (name.indexOf('bag') >= 0 || name.indexOf('quilt') >= 0)) return 'must';
    }

    // MUST: extreme cold (below -5°C) — base layers critical
    if (tempLow != null && tempLow <= -5) {
      if (name.indexOf('base layer') >= 0 || name.indexOf('merino') >= 0 ||
          name.indexOf('thermal') >= 0 || name.indexOf('fleece') >= 0) return 'must';
    }

    // AUTO: precautionary shell if rain > 20%
    if (rain != null && rain > 20) {
      if (name.indexOf('shell') >= 0 || name.indexOf('rain') >= 0 ||
          name.indexOf('hardshell') >= 0 || name.indexOf('waterproof') >= 0) return 'auto';
    }

    // AUTO: microspikes if sub-freezing nights
    if (tempLow != null && tempLow <= 2) {
      if (name.indexOf('microspik') >= 0 || name.indexOf('crampon') >= 0) return 'auto';
    }

    // AUTO: sun hoody if hot
    if (tempHigh != null && tempHigh >= 28) {
      if (name.indexOf('sun hoody') >= 0 || name.indexOf('sun hat') >= 0) return 'auto';
    }

    return null;
  }

  // ── Item thumbnail mapping ──────────────────────────────────────────

  var THUMBS = {
    'sun hoody': '👕', 'shirt': '👕', 'base layer': '👕', 'merino': '👕',
    'puffy': '🧥', 'jacket': '🧥', 'insulated': '🧥', 'down': '🧥', 'fleece': '🧥',
    'shell': '🧥', 'rain': '🧥', 'hardshell': '🧥',
    'pants': '👖', 'hiking pants': '👖', 'bottom': '👖', 'leggings': '👖', 'shorts': '🩳',
    'microspikes': '🧊', 'crampons': '🧊',
    'socks': '🧦', 'merino socks': '🧦',
    'shoes': '🥾', 'boots': '🥾', 'trail': '🥾',
    'gloves': '🧤', 'mittens': '🧤',
    'hat': '🧢', 'beanie': '🧢', 'buff': '🧢',
    'sleeping pad': '🛌', 'neoair': '🛌', 'xlite': '🛌', 'xtherm': '🛌',
    'quilt': '🛌', 'sleeping bag': '🛌', 'aegismax': '🛌',
    'tent': '⛺', 'shelter': '⛺', 'tarptent': '⛺', 'tarp': '⛺', 'bivy': '⛺',
    'stake': '📍', 'groundhog': '📍', 'groundsheet': '📐', 'polycro': '📐',
    'stove': '🔥', 'pot': '🍳', 'cook': '🍳',
    'water filter': '💧', 'sawyer': '💧', 'hydration': '💧',
    'pack': '🎒', 'backpack': '🎒',
    'headlamp': '🔦', 'first aid': '🩹', 'knife': '🔪', 'trekking pole': '🥢',
    'pillow': '🛏️', 'sunglasses': '🕶️', 'battery': '🔋', 'food': '🍫',
  };

  function _thumb(item) {
    var name = ((item && (item.name || item.item)) || '').toLowerCase();
    for (var k in THUMBS) { if (name.indexOf(k) >= 0) return THUMBS[k]; }
    var cat = ((item && item.category) || '').toLowerCase();
    if (cat.indexOf('clothing') >= 0) return '👕';
    if (cat.indexOf('sleep') >= 0) return '🛌';
    if (cat.indexOf('shelter') >= 0) return '⛺';
    if (cat.indexOf('cook') >= 0) return '🍳';
    return '📦';
  }

  // ── Layer strip color ───────────────────────────────────────────────

  var LAYERS = {
    active:       { cls: 'active',      label: 'Active layer · Baselayer',        color: '#fdba74' },
    insulation:   { cls: 'insulation',  label: 'Insulation layer · Static',       color: '#fca5a5' },
    shell:        { cls: 'shell',       label: 'Shell layer · Weather protection', color: '#93c5fd' },
    bottom:       { cls: 'bottom',      label: 'Bottom layer · Legs',             color: '#6ee7b7' },
    socks:        { cls: 'socks',       label: 'Socks · Feet',                    color: '#c4b5fd' },
    shoes:        { cls: 'shoes',       label: 'Footwear · Traction',             color: '#fcd34d' },
    gloves:       { cls: 'gloves',      label: 'Gloves · Hands',                  color: '#fda4af' },
    pad:          { cls: 'pad',         label: 'Sleep pad · Insulation',          color: '#67e8f9' },
    bag:          { cls: 'bag',         label: 'Sleeping bag · Warmth',           color: '#fdba74' },
    tent:         { cls: 'tent',        label: 'Shelter · Tent',                  color: '#d8b4fe' },
    accessory:    { cls: 'accessory',   label: 'Accessory · Detail',              color: '#7dd3fc' },
    carry:        { cls: 'carry',       label: 'Pack · Carry system',             color: '#86efac' },
  };

  function _layer(item) {
    var name = ((item && (item.name || item.item)) || '').toLowerCase();
    if (name.indexOf('pad') >= 0 || name.indexOf('xlite') >= 0 || name.indexOf('neoair') >= 0) return LAYERS.pad;
    if (name.indexOf('quilt') >= 0 || name.indexOf('sleeping bag') >= 0 || name.indexOf('aegismax') >= 0) return LAYERS.bag;
    if (name.indexOf('tent') >= 0 || name.indexOf('shelter') >= 0 || name.indexOf('tarp') >= 0 || name.indexOf('bivy') >= 0) return LAYERS.tent;
    if (name.indexOf('sun hoody') >= 0 || name.indexOf('base') >= 0 || name.indexOf('merino') >= 0) return LAYERS.active;
    if (name.indexOf('puffy') >= 0 || name.indexOf('down') >= 0 || name.indexOf('insulated') >= 0 || name.indexOf('fleece') >= 0) return LAYERS.insulation;
    if (name.indexOf('shell') >= 0 || name.indexOf('rain') >= 0 || name.indexOf('hardshell') >= 0) return LAYERS.shell;
    if (name.indexOf('pants') >= 0 || name.indexOf('bottom') >= 0 || name.indexOf('short') >= 0) return LAYERS.bottom;
    if (name.indexOf('sock') >= 0) return LAYERS.socks;
    if (name.indexOf('shoe') >= 0 || name.indexOf('boot') >= 0 || name.indexOf('microspik') >= 0) return LAYERS.shoes;
    if (name.indexOf('glove') >= 0 || name.indexOf('mitten') >= 0) return LAYERS.gloves;
    if (name.indexOf('stake') >= 0 || name.indexOf('groundsheet') >= 0 || name.indexOf('polycro') >= 0) return LAYERS.accessory;
    if (name.indexOf('pack') >= 0 || name.indexOf('backpack') >= 0) return LAYERS.carry;
    return LAYERS.accessory;
  }

  // ── Category icons ──────────────────────────────────────────────────

  var CAT_ICONS = {
    Clothing: '🧥', 'Sleep System': '🛌', Shelter: '⛺',
    Cook: '🍳', Hydration: '💧', Essentials: '📦', Nutrition: '🍫',
  };

  function _catIcon(cat) { return CAT_ICONS[cat] || '📦'; }

  // ── Build HTML ──────────────────────────────────────────────────────

  function _forecastPills(ctx) {
    var nc = '', pv = ctx.nightTemp, pn = parseFloat(pv);
    if (!isNaN(pn) && pn < 0) nc = ' gp-fc-cold';
    var pc = '', pp = ctx.precip, ppn = parseFloat(pp);
    if (!isNaN(ppn) && ppn > 30) pc = ' gp-fc-wet';

    return '<div class="gp-fc-strip">' +
      '<div class="gp-fc-pill"><span class="gp-fc-l">&#127777; Day</span><span class="gp-fc-v">' + _esc(ctx.dayTemp) + '</span></div>' +
      '<div class="gp-fc-pill"><span class="gp-fc-l">&#127769; Night</span><span class="gp-fc-v' + nc + '">' + _esc(ctx.nightTemp) + '</span></div>' +
      '<div class="gp-fc-pill"><span class="gp-fc-l">&#128168; Wind</span><span class="gp-fc-v">' + _esc(ctx.wind) + '</span></div>' +
      '<div class="gp-fc-pill"><span class="gp-fc-l">&#127783; Precip</span><span class="gp-fc-v' + pc + '">' + _esc(ctx.precip) + '</span></div>' +
      '<div class="gp-fc-pill"><span class="gp-fc-l">&#9925; Sky</span><span class="gp-fc-v">' + _esc(ctx.sky) + '</span></div>' +
      '</div>';
  }

  function _weatherContext(ctx, mustCount, autoCount) {
    if (!ctx || !ctx.hasLive) {
      // Show draft-based context
      var tempLow = ctx.tempLow;
      if (tempLow == null || isNaN(tempLow)) return '';
      var desc = '';
      if (tempLow < 0) desc = 'Night drops to <strong class="gp-hl-cold">' + ctx.nightTemp + '</strong> → ';
      else if (ctx.tempHigh != null && ctx.tempHigh > 25) desc = 'Daytime <strong class="gp-hl-warm">' + ctx.dayTemp + '</strong> → ';
      else if (ctx.rain != null && ctx.rain > 30) desc = 'Rain chance <strong class="gp-hl-rain">' + ctx.precip + '</strong> → ';

      var mustTxt = mustCount > 0 ? '<span class="gp-txt-must">' + mustCount + ' items flagged Must-pack</span>' : '';
      var autoTxt = autoCount > 0 ? '<span class="gp-txt-auto">' + autoCount + ' auto-recommended</span>' : '';
      var andTxt = (mustTxt && autoTxt) ? ' · ' : '';

      return '<div class="gp-wx-ctx">' +
        '<span class="gp-wx-ico">&#127782;</span>' +
        '<div class="gp-wx-txt"><strong>Weather-driven recommendations</strong> · ' + desc + mustTxt + andTxt + autoTxt + '</div>' +
        '</div>';
    }
    return '';
  }

  function _buildItems(categorized, packed, wxCtx) {
    var html = '';
    var catNames = Object.keys(categorized).sort(function (a, b) {
      // Clothing first, then Sleep, then Shelter, then rest alphabetically
      var order = { 'Clothing': 0, 'Sleep System': 1, Shelter: 2 };
      return (order[a] != null ? order[a] : 99) - (order[b] != null ? order[b] : 99);
    });

    for (var ci = 0; ci < catNames.length; ci++) {
      var cn = catNames[ci];
      var items = categorized[cn];
      if (!items || !items.length) continue;

      var catPacked = 0;
      for (var cii = 0; cii < items.length; cii++) {
        if (packed[items[cii]._name] === true) catPacked++;
      }
      var allDone = catPacked > 0 && catPacked === items.length;

      html += '<div class="gp-group">' +
        '<div class="gp-group-h" data-gp-toggle="' + _esc(cn) + '">' +
          '<span class="gp-glabel"><span class="gp-gi">' + _catIcon(cn) + '</span>' + _esc(cn) +
            '<span class="gp-gcount">' + items.length + ' item' + (items.length > 1 ? 's' : '') + '</span></span>' +
          '<div class="gp-gright">' +
            '<span class="gp-pack-btn" data-gp-pack-cat="' + _esc(cn) + '">' + (allDone ? '&#128230; Unpack all' : '&#128230; Pack all') + '</span>' +
            '<span class="gp-chevron gp-chev-open">&#9654;</span>' +
          '</div>' +
        '</div>' +
        '<div class="gp-group-body">';

      for (var i3 = 0; i3 < items.length; i3++) {
        var g = items[i3];
        if (!g || !g._name) continue;
        var isPacked = packed[g._name] === true;
        var wtStr = (g.weight != null) ? _fmtWt(Number(g.weight)) : '--';
        var badgeHtml = '';
        if (g._badge === 'must') badgeHtml = '<span class="gp-badge gp-badge-must">&#9888; MUST</span>';
        else if (g._badge === 'auto') badgeHtml = '<span class="gp-badge gp-badge-auto">&#9889; AUTO</span>';
        var thumb = _thumb(g);
        var lyr = _layer(g);

        html += '<div class="gp-item' + (isPacked ? ' gp-checked' : '') + '" data-gp-item="' + _esc(g._name) + '">' +
          '<span class="gp-layer-strip gp-ls-' + lyr.cls + '" style="background:' + lyr.color + ';"></span>' +
          '<span class="gp-thumb">' + thumb + '</span>' +
          '<div class="gp-cb" role="checkbox" aria-checked="' + (isPacked ? 'true' : 'false') + '" tabindex="0" data-gp-cb="">' +
            (isPacked ? '<span class="gp-cb-check">&#10003;</span>' : '') +
          '</div>' +
          '<div class="gp-info">' +
            '<span class="gp-name">' + _esc(g._name) + badgeHtml + '</span>' +
            '<span class="gp-sub">' + lyr.label + '</span>' +
          '</div>' +
          '<span class="gp-weight">' + wtStr + '</span>' +
          '<span class="gp-tap">&#9432;</span>' +
        '</div>';
      }

      html += '</div></div>';
    }
    return html || '<div class="gp-empty">No weather-relevant gear found. Add gear in the Gear Closet.</div>';
  }

  // ── Mount ────────────────────────────────────────────────────────────

  function mountGearPackWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    // UX audit Rec 4: the confirm-packing bar is OPT-IN via props.showConfirm
    // (ActiveTripView canvas + GearPackFullWidget pass it; the dashboard's
    // GearPack slot does not — there a "Confirm Gear Packed" CTA would be
    // context-less). Falls back to a defensive DOM check for legacy mounts.
    var showConfirm = props.showConfirm === true
      || (slotEl && typeof slotEl.id === 'string' && slotEl.id === 'slot-gearpack-at')
      || (slotEl && typeof slotEl.closest === 'function' && !!slotEl.closest('#at-canvas-grid, #at-inspector-panels'));

    var draft = _readDraft();
    var wxCtx = _getWeather(draft);
    var allItems = _getGearItems();
    var packed = _getPackedState();

    // Normalize names and filter to weather-relevant categories
    var relevantCats = { 'Clothing': true, 'Sleep System': true, 'Shelter': true };
    var filtered = [];
    for (var i = 0; i < allItems.length; i++) {
      var item = allItems[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      item._name = name;
      item._badge = _tagItem(item, wxCtx);

      var cat = item.category || '';
      // Always include items from core categories, plus any with badges
      if (relevantCats[cat] || item._badge) {
        filtered.push(item);
      }
    }

    // Categorize
    var categorized = {};
    for (var fi = 0; fi < filtered.length; fi++) {
      var f = filtered[fi];
      var cat = f.category || 'Other';
      if (!categorized[cat]) categorized[cat] = [];
      categorized[cat].push(f);
    }

    // Count badges
    var mustCount = 0, autoCount = 0;
    for (var bi = 0; bi < filtered.length; bi++) {
      if (filtered[bi]._badge === 'must') mustCount++;
      else if (filtered[bi]._badge === 'auto') autoCount++;
    }

    // Progress
    var totalItems = filtered.length;
    var packedCount = 0;
    for (var pi = 0; pi < filtered.length; pi++) {
      if (packed[filtered[pi]._name] === true) packedCount++;
    }
    var pct = totalItems > 0 ? Math.round((packedCount / totalItems) * 100) : 0;

    // Build HTML
    var body = '';
    body += _weatherContext(wxCtx, mustCount, autoCount);
    body += _forecastPills(wxCtx);

    // Progress bar
    body += '<div class="gp-progress-wrap">' +
      '<div class="gp-progress-track"><div class="gp-progress-fill" style="width:' + pct + '%;"></div></div>' +
      '<span class="gp-progress-count">' + packedCount + '<span class="gp-progress-sep">/</span><span class="gp-progress-total">' + totalItems + '</span></span>' +
      '</div>';

    // Gear items
    body += _buildItems(categorized, packed, wxCtx);

    // Pin row
    body += '<div class="gp-pin-row">' +
      '<span class="gp-pin-ico">&#128274;</span>' +
      '<span><strong>' + mustCount + ' auto-flagged</strong> from forecast conditions. ' +
      '<span class="gp-pin-link" data-gp-action="open-gear-closet">Open Gear Closet</span> &#8594;</span>' +
      '</div>';

    // UX audit Rec 4: explicit finish-packing action. When mounted in the
    // Active Trip workspace (opt-in), the trip is in pre-deploy, and the
    // gear checklist isn't confirmed yet, show a sticky confirm bar
    // (packed/total count + one-tap confirm) so the user can return to the
    // workspace with the stepper advanced. Hidden when there is no gear to
    // confirm (0/0) or the checklist is already confirmed. Wire-up in the
    // card click handler below (data-gp-confirm).
    var confirmState = _readConfirmState();
    var preDeploy = confirmState.tripState !== 'active' && confirmState.tripState !== 'complete';
    if (showConfirm && preDeploy && !confirmState.packedComplete && totalItems > 0) {
      body += '<div class="gp-confirm-wrap">' +
        '<button type="button" class="gp-confirm-btn" data-gp-confirm="1">' +
          '&#10003; Confirm Gear Packed (' + packedCount + '/' + totalItems + ')' +
        '</button>' +
        '<div class="gp-confirm-hint">Locks in your checklist and unlocks &#128640; Start Trip.</div>' +
      '</div>';
    } else if (showConfirm && confirmState.packedComplete) {
      body += '<div class="gp-confirm-done">&#10003; Gear checklist confirmed</div>';
    }

    // Card wrapper using focus grid .at-card style (span-2 handled by slot).
    // The `widget` class opts into the shared mini-state contract: the
    // registry preserves .w-h + .widget-mini-preview when collapsed.
    var html = '<div class="at-card widget">' +
      '<div class="gp-main-header w-h">' +
        '<div class="gp-main-left">' +
          '<h3 class="gp-main-title">&#127754; Gear Pack</h3>' +
          '<span class="gp-packed-badge">' + packedCount + ' / ' + totalItems + ' packed</span>' +
        '</div>' +
      '</div>' +
      // Mini version (data-widget-state="mini") — compact stat row shown
      // when the widget is collapsed via the ⋯ menu. Hidden by default.
      '<div class="widget-mini-preview gearpack-mini" data-gp-mini="1">' +
        '<span class="mp-ico" aria-hidden="true">' + (wxCtx && wxCtx.icon ? wxCtx.icon : '&#127754;') + '</span>' +
        '<span class="mp-k">Packed</span>' +
        '<span class="mp-v mp-timer">' + packedCount + '<span class="mp-sep">/</span>' + totalItems + '</span>' +
        (mustCount > 0 ? '<span class="mp-badge must">' + mustCount + ' must</span>' : '') +
        (autoCount > 0 ? '<span class="mp-badge auto">' + autoCount + ' auto</span>' : '') +
      '</div>' +
      body +
    '</div>';

    slotEl.innerHTML = html;

    // ── Wire event handlers ────────────────────────────────────────────
    var card = slotEl.querySelector('.at-card');
    if (!card) return;

    card.addEventListener('click', function (e) {
      // Checkbox toggle
      var cb = e.target.closest('[data-gp-cb]');
      if (cb) {
        var itemEl = cb.closest('[data-gp-item]');
        if (!itemEl) return;
        var itemName = itemEl.getAttribute('data-gp-item');
        if (!itemName) return;
        var state = _getPackedState();
        state[itemName] = !(state[itemName] === true);
        try {
          window.localStorage.setItem('td_gear_checklist', JSON.stringify(state));
        } catch (_) {}
        // Also update lastApiResult if available
        try {
          if (window.lastApiResult && window.lastApiResult.totalList) {
            for (var ui = 0; ui < window.lastApiResult.totalList.length; ui++) {
              var uiName = (window.lastApiResult.totalList[ui].name || window.lastApiResult.totalList[ui].item || '');
              if (uiName === itemName) {
                window.lastApiResult.totalList[ui].packed = state[itemName];
              }
            }
          }
        } catch (_) {}
        // Re-render
        mountGearPackWidget(slotEl, props);
        // Refresh side widgets
        try {
          var wSlot = document.getElementById('at-side-weight-content');
          if (wSlot && window.mountGearWeightWidget) window.mountGearWeightWidget(wSlot);
        } catch (_) {}
        try {
          var cSlot = document.getElementById('at-side-category-content');
          if (cSlot && window.mountGearCategoryWidget) window.mountGearCategoryWidget(cSlot);
        } catch (_) {}
        return;
      }

      // Pack-all button
      var packBtn = e.target.closest('[data-gp-pack-cat]');
      if (packBtn) {
        var catName = packBtn.getAttribute('data-gp-pack-cat');
        if (!catName) return;
        var catItems = slotEl.querySelectorAll('[data-gp-item]');
        var state2 = _getPackedState();
        var anyUnpacked = false, inames = [];
        for (var pbi = 0; pbi < catItems.length; pbi++) {
          var ci = catItems[pbi];
          var itemCat = ci.closest('[data-gp-toggle]');
          if (itemCat && itemCat.getAttribute('data-gp-toggle') === catName) {
            var iname = ci.getAttribute('data-gp-item');
            if (iname) { inames.push(iname); if (state2[iname] !== true) anyUnpacked = true; }
          }
        }
        var newVal = anyUnpacked;
        for (var pbi2 = 0; pbi2 < inames.length; pbi2++) {
          if (newVal) state2[inames[pbi2]] = true;
          else delete state2[inames[pbi2]];
        }
        try { window.localStorage.setItem('td_gear_checklist', JSON.stringify(state2)); } catch (_) {}
        mountGearPackWidget(slotEl, props);
        try {
          var wSlot2 = document.getElementById('at-side-weight-content');
          if (wSlot2 && window.mountGearWeightWidget) window.mountGearWeightWidget(wSlot2);
        } catch (_) {}
        try {
          var cSlot2 = document.getElementById('at-side-category-content');
          if (cSlot2 && window.mountGearCategoryWidget) window.mountGearCategoryWidget(cSlot2);
        } catch (_) {}
        return;
      }

      // Open gear closet link in pin row
      var pinLink = e.target.closest('[data-gp-action="open-gear-closet"]');
      if (pinLink) {
        try {
          if (window.globalShowPanel && typeof window.globalShowPanel === 'function') {
            window.globalShowPanel('gear');
          }
        } catch (_) {}
        return;
      }

      // UX audit Rec 4: Confirm Gear Packed — routes through the canonical
      // globalFinishPacking seam (sets packedComplete, persists, updates the
      // workspace stepper + CTA via globalUpdateTripUI) with a local
      // fallback for isolated contexts.
      if (e.target.closest('[data-gp-confirm]')) {
        if (window.globalFinishPacking && typeof window.globalFinishPacking === 'function') {
          try { window.globalFinishPacking(); } catch (_) {}
        } else {
          _persistConfirm({ packedComplete: true });
          try {
            if (window.globalShowToast) {
              window.globalShowToast('\u2713 Gear packed', 'All recommended gear is packed. You\u2019re ready to start!');
            }
          } catch (_) {}
        }
        // Re-render so the bar flips to the confirmed state.
        mountGearPackWidget(slotEl, props);
        return;
      }

      // Tap info
      if (e.target.closest('.gp-tap')) {
        var tItem = e.target.closest('[data-gp-item]');
        if (tItem) {
          var tName = tItem.getAttribute('data-gp-item');
          if (tName && window.globalShowToast) {
            var foundItem = null;
            for (var si = 0; si < filtered.length; si++) {
              if (filtered[si]._name === tName) { foundItem = filtered[si]; break; }
            }
            if (foundItem) {
              window.globalShowToast(foundItem._name + ' · ' + _fmtWt(foundItem.weight) + ' · ' + (foundItem.category || ''), 3000);
            }
          }
        }
      }
    });

    // Keyboard
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        var cb = e.target.closest('[data-gp-cb]');
        if (cb) { e.preventDefault(); cb.click(); }
      }
    });
  }

  function unmountGearPackWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Inject styles ────────────────────────────────────────────────────
  var STYLE_ID = 'gp-widget-styles';
  if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) {
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent =
      '.gp-main-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:14px; } ' +
      '.gp-main-left { display:flex; align-items:center; gap:10px; } ' +
      '.gp-main-title { font-family:Sora,sans-serif; font-weight:800; font-size:11px; letter-spacing:1.2px; text-transform:uppercase; color:var(--text-primary,#f8fafc); margin:0; display:flex; align-items:center; gap:8px; } ' +
      '.gp-packed-badge { font-size:9px; font-weight:800; letter-spacing:0.4px; padding:3px 8px; border-radius:99px; background:rgba(16,185,129,0.10); border:1px solid rgba(16,185,129,0.15); color:#34d399; } ' +
      '.gp-wx-ctx { display:flex; gap:12px; align-items:flex-start; padding:12px 14px; margin-bottom:14px; background:linear-gradient(135deg,rgba(6,182,212,0.06),transparent 100%); border:1px solid rgba(6,182,212,0.10); border-radius:var(--radius,12px); } ' +
      '.gp-wx-ico { font-size:18px; flex-shrink:0; margin-top:2px; } ' +
      '.gp-wx-txt { font-size:11px; line-height:1.5; color:var(--text-secondary,#94a3b8); } ' +
      '.gp-wx-txt strong { color:var(--text-primary,#f8fafc); } ' +
      '.gp-txt-must { color:#ff7675; font-weight:700; } ' +
      '.gp-txt-auto { color:#67e8f9; font-weight:700; } ' +
      '.gp-hl-cold { color:#67e8f9; font-weight:700; } ' +
      '.gp-hl-warm { color:#fdba74; font-weight:700; } ' +
      '.gp-hl-rain { color:#93c5fd; font-weight:700; } ' +
      '.gp-fc-strip { display:flex; gap:8px; margin-bottom:14px; } ' +
      '.gp-fc-pill { flex:1; display:flex; flex-direction:column; align-items:center; gap:3px; padding:8px 4px; background:rgba(0,0,0,0.15); border:1px solid rgba(255,255,255,0.04); border-radius:var(--radius-sm,8px); } ' +
      '.gp-fc-l { font-size:7.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.7px; color:var(--text-tertiary,#64748b); } ' +
      '.gp-fc-v { font-family:Outfit,sans-serif; font-weight:850; font-size:14px; color:var(--text-primary); } ' +
      '.gp-fc-cold { color:#67e8f9; } ' +
      '.gp-fc-wet { color:#93c5fd; } ' +
      '.gp-progress-wrap { display:flex; align-items:center; gap:12px; margin-bottom:14px; } ' +
      '.gp-progress-track { flex:1; height:8px; background:rgba(255,255,255,0.04); border-radius:99px; overflow:hidden; } ' +
      '.gp-progress-fill { height:100%; border-radius:99px; background:linear-gradient(90deg,var(--success,#10b981),#34d399); box-shadow:0 0 8px rgba(16,185,129,0.25); transition:width 0.5s ease; } ' +
      '.gp-progress-count { font-family:Outfit,sans-serif; font-weight:850; font-size:15px; white-space:nowrap; } ' +
      '.gp-progress-sep { color:var(--text-tertiary,#64748b); } ' +
      '.gp-progress-total { color:var(--text-tertiary,#64748b); } ' +
      '.gp-group { margin-bottom:6px; border-radius:var(--radius,12px); overflow:hidden; border:1px solid rgba(255,255,255,0.04); } ' +
      '.gp-group-h { display:flex; align-items:center; justify-content:space-between; padding:10px 12px; background:rgba(255,255,255,0.02); border-bottom:1px solid rgba(255,255,255,0.04); cursor:pointer; } ' +
      '.gp-glabel { font-family:Outfit,sans-serif; font-weight:800; font-size:11px; letter-spacing:1.2px; text-transform:uppercase; display:flex; align-items:center; gap:8px; } ' +
      '.gp-gi { font-size:15px; } ' +
      '.gp-gcount { font-size:8px; font-weight:700; letter-spacing:0.5px; padding:1px 6px; border-radius:99px; background:rgba(255,255,255,0.04); color:var(--text-tertiary,#64748b); } ' +
      '.gp-gright { display:flex; align-items:center; gap:8px; } ' +
      '.gp-pack-btn { font-size:9px; font-weight:700; letter-spacing:0.3px; padding:3px 8px; border-radius:5px; background:rgba(255,255,255,0.03); color:var(--text-tertiary,#64748b); cursor:pointer; border:1px solid rgba(255,255,255,0.04); } ' +
      '.gp-pack-btn:hover { background:rgba(16,185,129,0.10); color:var(--success,#10b981); border-color:rgba(16,185,129,0.15); } ' +
      '.gp-chevron { font-size:8px; color:var(--text-tertiary,#64748b); transform:rotate(90deg); } ' +
      '.gp-group-body { padding:4px 0; } ' +
      '.gp-item { display:flex; align-items:center; gap:10px; padding:7px 12px; margin:1px 4px; border-radius:var(--radius-sm,8px); cursor:pointer; transition:all 0.12s; } ' +
      '.gp-item:hover { background:rgba(6,182,212,0.04); } ' +
      '.gp-item.gp-checked { opacity:0.65; } ' +
      '.gp-layer-strip { width:3px; height:24px; border-radius:99px; flex-shrink:0; opacity:0.6; } ' +
      '.gp-thumb { width:28px; height:28px; border-radius:7px; display:flex; align-items:center; justify-content:center; font-size:13px; flex-shrink:0; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.04); } ' +
      '.gp-cb { width:20px; height:20px; border-radius:6px; border:2px solid rgba(255,255,255,0.12); display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.2s cubic-bezier(0.34,1.56,0.64,1); background:transparent; cursor:pointer; } ' +
      '.gp-cb:hover { border-color:rgba(255,255,255,0.25); } ' +
      '.gp-item.gp-checked .gp-cb { background:linear-gradient(135deg,#10b981,#059669); border-color:#10b981; box-shadow:0 0 10px rgba(16,185,129,0.3); } ' +
      '.gp-cb-check { color:#fff; font-size:12px; font-weight:900; } ' +
      '.gp-info { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; } ' +
      '.gp-name { font-size:12px; font-weight:600; color:var(--text-primary); display:flex; align-items:center; gap:6px; } ' +
      '.gp-item.gp-checked .gp-name { color:var(--text-secondary); text-decoration:line-through; } ' +
      '.gp-sub { font-size:8.5px; font-weight:600; letter-spacing:0.4px; text-transform:uppercase; color:var(--text-tertiary); } ' +
      '.gp-weight { font-family:ui-monospace,monospace; font-size:10px; color:var(--text-tertiary); flex-shrink:0; } ' +
      '.gp-tap { font-size:9px; color:var(--text-tertiary); opacity:0; transition:opacity 0.12s; flex-shrink:0; } ' +
      '.gp-item:hover .gp-tap { opacity:0.5; } ' +
      '.gp-badge { font-size:7.5px; font-weight:800; letter-spacing:0.3px; padding:2px 6px; border-radius:4px; flex-shrink:0; } ' +
      '.gp-badge-must { background:rgba(239,68,68,0.12); color:#fca5a5; border:1px solid rgba(239,68,68,0.15); } ' +
      '.gp-badge-auto { background:rgba(6,182,212,0.10); color:#67e8f9; border:1px solid rgba(6,182,212,0.12); } ' +
      '.gp-empty { text-align:center; padding:20px; font-size:12px; color:var(--text-tertiary); } ' +
      '.gp-pin-row { display:flex; align-items:center; gap:8px; padding:10px 14px; margin-top:14px; background:linear-gradient(135deg,rgba(6,182,212,0.04),transparent 100%); border:1px solid rgba(6,182,212,0.08); border-radius:var(--radius-sm,8px); font-size:10.5px; color:var(--text-secondary); } ' +
      '.gp-pin-ico { font-size:14px; } ' +
      '.gp-pin-link { color:var(--accent); font-weight:600; cursor:pointer; } ' +
      '.gp-pin-link:hover { text-decoration:underline; } ' +
      // UX audit Rec 4: sticky confirm bar (pre-deploy).
      '.gp-confirm-wrap { display:flex; flex-direction:column; gap:6px; margin-top:14px; padding:12px 14px; background:linear-gradient(135deg,rgba(16,185,129,0.10),rgba(16,185,129,0.04)); border:1px solid rgba(16,185,129,0.25); border-radius:var(--radius,12px); } ' +
      '.gp-confirm-btn { width:100%; height:40px; display:inline-flex; align-items:center; justify-content:center; gap:8px; margin:0; padding:0 16px; border-radius:10px; border:1px solid rgba(16,185,129,0.5); background:linear-gradient(135deg,#10b981,#059669); color:#fff; font-family:Sora,sans-serif; font-size:11px; font-weight:850; letter-spacing:0.5px; cursor:pointer; box-shadow:0 0 16px rgba(16,185,129,0.25); transition:all .18s ease; } ' +
      '.gp-confirm-btn:hover { transform:translateY(-1px); box-shadow:0 0 22px rgba(16,185,129,0.4); } ' +
      '.gp-confirm-btn:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.gp-confirm-hint { font-size:9.5px; color:var(--text-tertiary,#64748b); text-align:center; } ' +
      '.gp-confirm-done { margin-top:14px; padding:10px 14px; text-align:center; font-size:11px; font-weight:700; color:var(--success,#34d399); background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.15); border-radius:var(--radius-sm,8px); } ';

    document.head.appendChild(style);
  }

  if (typeof window !== 'undefined') {
    window.mountGearPackWidget = mountGearPackWidget;
    window.unmountGearPackWidget = unmountGearPackWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearPack', {
        mount: mountGearPackWidget,
        unmount: unmountGearPackWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearPackWidget, unmountGearPackWidget };
