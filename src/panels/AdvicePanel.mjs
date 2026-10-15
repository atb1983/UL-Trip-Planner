/**
 * AdvicePanel.mjs — Trip Advice inspector panel (💡 sidebar tab).
 * ============================================================================
 * Panel contract: { id, mount(slotEl, props), unmount(slotEl), refresh(slotEl, props), getContent(props) }
 *
 * Two entry paths:
 *   1. Sidebar tab → globalShowPanel('advice') → getContent() → shared-modal (fullscreen).
 *      getContent() returns fully-rendered HTML; the modal injects it as bodyHtml.
 *      Inline onclick handlers are app-static (category names, SOS) — no user
 *      data is interpolated (AGENTS.md §3.6).
 *   2. Inspector rail → mount(slotEl) mounts into the rail side panel.
 *
 * Data source: window.TripAdviceCatalog (set by src/services/TripAdviceCatalog.mjs
 * loaded as an ESM <script type="module"> in index-shell.html). If the catalog
 * hasn't loaded yet, the panel degrades to a static message.
 *
 * NO import/export — GAS include-pipeline classic <script>. (AGENTS.md §1.3.)
 */

(function () {
  'use strict';

  // ── i18n: reuse _sharedPanel.t() bridge, fall back to locale detection ──
  var _S = (typeof window !== 'undefined' && window._sharedPanel) || null;

  function _t(key, fallback) {
    if (_S && typeof _S.t === 'function') {
      try { return _S.t(key, fallback); } catch (_) {}
    }
    return fallback || key;
  }

  function _esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Current UI locale ('en' | 'es') — mirrors tdGetLocale() in index-shell.html
  // and js/i18n-bridge.mjs: the canonical persisted key is `td_locale`.
  //
  // The previous implementation probed window.globalT('advice.panel.title') and
  // treated "the key resolved" as Spanish. That probe answers *did the key
  // resolve*, not *which locale is active*: for an ENGLISH user the key
  // resolves to 'Trip Advice', which is not the key itself, so the panel
  // concluded 'es'. Every catalogue field (title / summary / steps / note) is
  // an { en, es } pair, so that one bad probe flipped the entire panel's
  // advice text to Spanish for English readers.
  //
  // Cached per render cycle (_renderFull clears _localeCache) so the per-card
  // text resolution does not hit localStorage once per string (audit 4.6).
  var _localeCache = null;
  function _detectLocale() {
    if (_localeCache) return _localeCache;
    try {
      var saved = window.localStorage.getItem('td_locale');
      if (saved === 'es' || saved === 'en') { _localeCache = saved; return saved; }
    } catch (_) { /* localStorage may be unavailable */ }
    return (_localeCache = 'en');
  }

  function _str(obj) {
    if (obj === null || obj === undefined) return '';
    if (typeof obj === 'string') return obj;
    var loc = _detectLocale();
    if (typeof obj === 'object' && obj[loc]) return obj[loc];
    if (typeof obj === 'object' && obj.en) return obj.en;
    return String(obj);
  }

  // ── Render helpers ──────────────────────────────────────────────────────

  function _renderHeader(ctx) {
    var title = _t('advice.panel.title', 'Trip Advice');
    var subtitle = _t('advice.panel.subtitle', 'Advice shaped by your trip conditions');
    var ctxSummary = _renderContextSummary(ctx);

    return '<div class="advice-full-head">' +
      '<span class="af-ic" aria-hidden="true">💡</span>' +
      '<div style="flex:1;min-width:0;">' +
        '<div class="af-title">' + _esc(title) + '</div>' +
        '<div class="af-sub">' + _esc(subtitle) + '</div>' +
      '</div>' +
      '<div class="af-ctx-summary" style="font-size:9px;color:var(--text-tertiary,#64748b);margin-top:1px;text-align:right;">' + ctxSummary + '</div>' +
    '</div>';
  }

  function _renderContextSummary(ctx) {
    if (!ctx || !ctx.hasTrip) return _t('advice.panel.noTrip', 'No active trip — general advice only');
    var parts = [];
    if (ctx.phase) parts.push(_esc(ctx.phase));
    if (typeof ctx.tempC === 'number') parts.push(_esc(ctx.tempC) + '°C');
    if (ctx.season) parts.push(_esc(ctx.season));
    var hasWeather = typeof ctx.tempC === 'number' || ctx.season;
    var weatherNote = hasWeather
      ? ''
      : _t('advice.panel.noWeather', '(no live forecast)');
    return _esc(parts.join(' • ')) + (weatherNote ? '<br><em>' + weatherNote + '</em>' : '');
  }

  function _renderCategoryChips(categories) {
    var html = '';
    for (var i = 0; i < categories.length; i++) {
      var cat = categories[i];
      var label = _t('advice.category.' + cat, cat.charAt(0).toUpperCase() + cat.slice(1));
      html += '<div class="advice-full-category" data-category="' + _esc(cat) + '"' +
        ' onclick="window._adviceOnCategorySelect && window._adviceOnCategorySelect(\'' + _esc(cat) + '\')">' +
        _esc(label) + '</div>';
    }
    return html;
  }

  function _renderAdviceCard(rec) {
    var emoji = rec.emoji || '📄';
    var title = _str(rec.title);
    var summary = _str(rec.summary);
    var priority = rec.priority !== undefined && rec.priority !== null ? rec.priority : 999;
    var isUrgent = priority <= 1;
    var priorityBadge = '<span class="af-priority' + (isUrgent ? ' urgent' : '') + '">' + priority + '</span>';

    var stepsHtml = '';
    if (rec.steps && rec.steps.length) {
      stepsHtml = '<ol class="af-steps">';
      for (var i = 0; i < rec.steps.length; i++) {
        stepsHtml += '<li>' + _esc(_str(rec.steps[i])) + '</li>';
      }
      stepsHtml += '</ol>';
    }

    var summaryHtml = summary ? '<div class="af-summary">' + _esc(summary) + '</div>' : '';
    var escalateHtml = '';
    if (rec.escalate && rec.escalate.sos) {
      var note = _str(rec.escalate.note);
      escalateHtml = '<div class="af-escalate" style="margin-top:6px;font-size:9px;color:var(--critical,#e74c3c);"><strong>🚨 ' +
        _t('advice.panel.escalate_sos', 'Escalation: SOS available') + '</strong>' +
        (note ? '<div>' + _esc(note) + '</div>' : '') +
        '</div>';
    }

    return '<div class="advice-full-card" data-advice-id="' + _esc(rec.id || '') + '">' +
      '<span class="af-emoji" aria-hidden="true">' + emoji + '</span>' +
      '<div class="af-body">' +
        '<div class="af-title">' + _esc(title) + '</div>' +
        summaryHtml +
        stepsHtml +
        escalateHtml +
      '</div>' +
      priorityBadge +
    '</div>';
  }

  function _renderSosBar() {
    var btnLabel = '🚨 ' + _t('advice.panel.sos_button', 'Emergency SOS');
    return '<div class="advice-full-sos" style="border-top:1px solid var(--critical,#e74c3c);padding-top:10px;margin-top:14px">' +
      '<button type="button" class="af-sos-btn" style="width:100%;padding:10px;font-size:12px;font-weight:800;color:var(--critical,#e74c3c);border:1px solid var(--critical,#e74c3c);border-radius:8px;background:rgba(231,76,60,0.1);cursor:pointer"' +
      ' onclick="if(typeof window.runEmergencySosAction===\'function\')window.runEmergencySosAction();else if(typeof window.atOpenEmergencySetup===\'function\')window.atOpenEmergencySetup();else{if(typeof window.toast===\'function\')window.toast(\'SOS unavailable in this view\',\'error\');}}">' +
      btnLabel + '</button>' +
    '</div>';
  }

  // ── Main render ─────────────────────────────────────────────────────────

  var _activeCategory = null;
  var _visibleIds = null;
  var _allItems = [];

  function _getContextAndItems() {
    var cat = (typeof window !== 'undefined' && window.TripAdviceCatalog) ? window.TripAdviceCatalog : null;
    if (!cat) return { ctx: {}, tips: [], emergency: [] };

    var ctx = cat.resolveAdviceContext ? cat.resolveAdviceContext() : {};
    var result = cat.pickAdviceForTrip ? cat.pickAdviceForTrip({}, ctx) : { tips: [], emergency: [] };
    return {
      ctx: ctx,
      tips: result.tips || [],
      emergency: result.emergency || []
    };
  }

  function _renderFull(data, activeCat) {
    // Re-read the locale once per render so a locale flip between mounts is
    // honoured, without paying a localStorage read per resolved string.
    _localeCache = null;
    var ctx = data.ctx;
    var tips = data.tips;
    var emergency = data.emergency;

    // Build the list: all emergency (SOS) items first, then tips
    // If a category filter is active, show only matching tips
    var visibleTips = tips;
    if (activeCat && activeCat !== 'all') {
      visibleTips = tips.filter(function (r) { return r.category === activeCat; });
    }

    // Get all categories that have items
    var allCats = [];
    for (var i = 0; i < tips.length; i++) {
      if (tips[i].category && allCats.indexOf(tips[i].category) < 0) allCats.push(tips[i].category);
    }

    var html = '<style>' + _getCss() + '</style>';
    html += '<div class="advice-full-wrap">';

    html += _renderHeader(ctx);

    // Category chips
    html += '<div class="advice-full-chips" style="display:flex;gap:6px;flex-wrap:wrap;margin:12px 0;">';
    html += '<div class="advice-full-category" data-category="all" onclick="window._adviceOnCategorySelect && window._adviceOnCategorySelect(\'all\')">' +
      _t('advice.category.all', 'All') + '</div>';
    html += _renderCategoryChips(allCats);
    html += '</div>';

    // Emergency items (SOS-triggered)
    if (emergency.length > 0) {
      html += '<div class="af-section-title" style="font-size:10px;font-weight:700;color:var(--critical,#e74c3c);margin:12px 0 6px;">🚨 ' +
        _t('advice.panel.emergency', 'Emergency') + '</div>';
      for (var e = 0; e < emergency.length; e++) {
        html += _renderAdviceCard(emergency[e]);
      }
    }

    // Tips
    if (visibleTips.length === 0) {
      html += '<div class="af-empty" style="padding:20px;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;">' +
        _t('advice.panel.noMatchingAdvice', 'No advice matches this filter for your trip.') + '</div>';
    } else {
      for (var t = 0; t < visibleTips.length; t++) {
        html += _renderAdviceCard(visibleTips[t]);
      }
    }

    // SOS bar (always visible)
    html += _renderSosBar();

    html += '</div>';
    return html;
  }

  function _getCss() {
    return '.advice-full-wrap{padding:16px;font-family:Inter,sans-serif;color:var(--text-primary,#f8fafc)}' +
      '.advice-full-head{display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08))}' +
      '.advice-full-head .af-ic{font-size:20px}' +
      '.advice-full-head .af-title{font-family:Sora,sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc)}' +
      '.advice-full-head .af-sub{font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px}' +
      '.advice-full-category{display:inline-block;padding:6px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;font-size:10px;color:var(--text-secondary,#94a3b8);cursor:pointer;user-select:none}' +
      '.advice-full-category.active{background:rgba(124,156,255,0.15);border-color:var(--accent,#7c9cff);color:var(--accent,#7c9cff)}' +
      '.advice-full-list{display:flex;flex-direction:column;gap:6px}' +
      '.advice-full-card{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px}' +
      '.advice-full-card .af-emoji{font-size:18px;line-height:1;flex-shrink:0;margin-top:1px}' +
      '.advice-full-card .af-body{flex:1;min-width:0}' +
      '.advice-full-card .af-title{font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:Sora,sans-serif;margin-bottom:2px}' +
      '.advice-full-card .af-summary{font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin-bottom:6px}' +
      '.advice-full-card .af-steps{font-size:10px;color:var(--text-muted,#64748b);line-height:1.5}' +
      '.advice-full-card .af-priority{border-radius:3px;padding:2px 6px;font-size:9px;font-weight:700;background:rgba(124,156,255,0.15);color:var(--accent,#7c9cff)}' +
      '.advice-full-card .af-priority.urgent{background:rgba(231,76,60,0.15);color:var(--critical,#e74c3c)}';
  }

  // ── Public panel API ────────────────────────────────────────────────────

  var AdvicePanel = {
    id: 'advice',

    // Open in the rail SHEET (the full modal panel the Gear Closet uses), never
    // as a small shared-modal card. `globalShowPanel` mounts a panel in the
    // sheet when it carries `_isBridge`; without it, a panel that implements
    // `getContent()` falls through to the shared-modal path. BriefingPanel is
    // the precedent for a plain (non-FullWidget) panel opting into the sheet.
    //
    // This is why the panel implements BOTH surfaces: `mount()` renders the
    // sheet body (see the docblock above) and `getContent()` stays as the
    // panel's HTML contract for callers that render it themselves.
    _isBridge: true,

    mount: function (slotEl, props) {
      if (!slotEl) return false;
      props = props || {};
      var data = _getContextAndItems();
      slotEl.innerHTML = _renderFull(data, _activeCategory);
      // Store items for runtime handlers
      _allItems = data.tips.concat(data.emergency);
      return true;
    },

    unmount: function (slotEl) {
      if (slotEl) {
        slotEl.innerHTML = '';
      }
      _activeCategory = null;
      _visibleIds = null;
      _allItems = [];
    },

    refresh: function (slotEl, props) {
      return this.mount(slotEl, props);
    },

    getContent: function (props) {
      props = props || {};
      var data = _getContextAndItems();
      _allItems = data.tips.concat(data.emergency);
      return _renderFull(data, null);
    }
  };

  // ── Global handlers (for inline onclick in getContent HTML) ─────────────

  if (typeof window !== 'undefined') {
    window._adviceOnCategorySelect = function (cat) {
      _activeCategory = cat;
      // Re-render if mounted in a slot
      if (typeof window.globalRightInspector !== 'undefined' &&
          window.globalRightInspector &&
          typeof window.globalRightInspector.getPanel === 'function') {
        try {
          var panel = window.globalRightInspector.getPanel('advice');
          if (panel && typeof panel.refresh === 'function') {
            var slot = document.querySelector('.advice-full-wrap');
            if (slot) panel.refresh(slot.parentNode, {});
          }
        } catch (_) {}
      }
    };

    window.AdvicePanel = AdvicePanel;
  }
})();
