/**
 * AdvicePanel.mjs — Trip Advice inspector panel (💡 sidebar tab).
 * ============================================================================
 * Panel contract: { id, mount(slotEl, props), unmount(slotEl), refresh(slotEl, props), getContent(props) }
 *
 * Two entry paths:
 *   1. Sidebar tab → globalShowPanel('advice') → mounts the rail SHEET (`_isBridge`).
 *      getContent() stays as the panel's HTML contract for a caller that renders
 *      it itself (the shared-modal path).
 *   2. Inspector rail → mount(slotEl) mounts into the rail side panel.
 *
 * NO inline handlers (AGENTS.md §5.3). The category pills and the SOS button
 * carry `data-*` hooks; ONE document-level delegated listener drives both
 * (`_wireOnce`), so the wiring survives the `innerHTML` re-render that mount()
 * and refresh() each perform, and it covers either host.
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

  // The context line showed INTERNAL tokens: `ctx.phase` is the trip state
  // machine's own vocabulary ('pre-deploy' | 'active' | 'complete') and
  // `ctx.season` is a lowercase English word, neither of them translated. Map
  // both, and prettify anything unrecognised rather than printing a raw id
  // (AGENTS.md §5.5: no internal token reaches the user).
  function _prettyToken(token) {
    var s = String(token || '').replace(/[-_]+/g, ' ').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }

  var _PHASE_KEYS = { 'pre-deploy': 'preDeploy', 'active': 'active', 'complete': 'complete' };
  function _phaseLabel(phase) {
    var k = _PHASE_KEYS[phase];
    if (k) return _t('advice.ctx.phase.' + k, _prettyToken(phase));
    return _prettyToken(phase);
  }

  var _SEASON_KEYS = { spring: 'spring', summer: 'summer', fall: 'fall', winter: 'winter' };
  function _seasonLabel(season) {
    var k = _SEASON_KEYS[String(season || '').toLowerCase()];
    if (k) return _t('advice.ctx.season.' + k, _prettyToken(season));
    return _prettyToken(season);
  }

  function _renderContextSummary(ctx) {
    if (!ctx || !ctx.hasTrip) return _esc(_t('advice.panel.noTrip', 'No active trip — general advice only'));
    var parts = [];
    if (ctx.phase) parts.push(_esc(_phaseLabel(ctx.phase)));
    if (typeof ctx.tempC === 'number') parts.push(_esc(ctx.tempC) + '°C');
    if (ctx.season) parts.push(_esc(_seasonLabel(ctx.season)));
    var hasWeather = typeof ctx.tempC === 'number' || ctx.season;
    var weatherNote = hasWeather
      ? ''
      : _t('advice.panel.noWeather', '(no live forecast)');
    return _esc(parts.join(' • ')) + (weatherNote ? '<br><em>' + _esc(weatherNote) + '</em>' : '');
  }

  // ── Category pills ──────────────────────────────────────────────────────
  // A pill is a real <button aria-pressed>, the shape the shell's other filter
  // chips use (.cel-filter-chip in CelestialOutlookPanel). It used to be a <div>
  // with an inline onclick: not focusable, not keyboard-operable, and — because
  // nothing ever painted the selection — the row LOOKED dead even on the clicks
  // where the filter did run. The click itself is handled by the delegated
  // listener at the bottom of this file.
  function _chipHtml(cat, label, activeCat) {
    var isActive = (activeCat || 'all') === cat;
    return '<button type="button" class="advice-full-category' + (isActive ? ' active' : '') + '"' +
      ' data-category="' + _esc(cat) + '"' +
      ' aria-pressed="' + (isActive ? 'true' : 'false') + '">' +
      _esc(label) + '</button>';
  }

  function _renderCategoryChips(categories, activeCat) {
    var html = _chipHtml('all', _t('advice.category.all', 'All'), activeCat);
    for (var i = 0; i < categories.length; i++) {
      var cat = categories[i];
      var label = _t('advice.category.' + cat, cat.charAt(0).toUpperCase() + cat.slice(1));
      html += _chipHtml(cat, label, activeCat);
    }
    return html;
  }

  // Which cards the active category hides. The emergency section is safety
  // content and stays in view whatever the pills say (unchanged behaviour, now
  // expressed as a class the filter can toggle).
  function _cardHidden(cat, cardCat, group) {
    if (group === 'emergency') return false;
    return (cat || 'all') !== 'all' && cardCat !== cat;
  }

  // A glyph the catalogue lost would render as U+FFFD ("\uFFFD") or carry stray
  // padding — that is exactly what four animal items shipped with. Normalise at
  // the output boundary so a bad glyph degrades to the generic card icon instead
  // of a replacement character.
  function _emojiGlyph(raw) {
    var g = String(raw == null ? '' : raw).trim();
    if (!g || g.indexOf('\uFFFD') >= 0) return '📄';
    return g;
  }

  function _renderAdviceCard(rec, group, activeCat) {
    var emoji = _emojiGlyph(rec.emoji);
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

    var cardCat = rec.category || group || 'tips';
    return '<div class="advice-full-card' + (_cardHidden(activeCat, cardCat, group) ? ' advice-hidden' : '') + '"' +
      ' data-advice-id="' + _esc(rec.id || '') + '"' +
      ' data-advice-group="' + _esc(group || 'tips') + '"' +
      ' data-category="' + _esc(cardCat) + '">' +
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
    return '<div class="advice-full-sos">' +
      '<button type="button" class="af-sos-btn" data-advice-sos>' + _esc(btnLabel) + '</button>' +
    '</div>';
  }

  // The SOS chain the inline handler used to carry, verbatim — including the
  // honest "unavailable" toast, which was hardcoded English inside the handler
  // and is a dictionary entry now.
  function _runSos() {
    try {
      if (typeof window.runEmergencySosAction === 'function') { window.runEmergencySosAction(); return; }
      if (typeof window.atOpenEmergencySetup === 'function') { window.atOpenEmergencySetup(); return; }
      if (typeof window.toast === 'function') {
        window.toast(_t('advice.panel.sosUnavailable', 'SOS unavailable in this view'), 'error');
      }
    } catch (_) { /* the SOS path is best-effort — never throw at the click site */ }
  }

  // ── Main render ─────────────────────────────────────────────────────────

  var _activeCategory = 'all';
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
    var cat = activeCat || 'all';

    // EVERY tip card renders, tagged with its own category. The pills then only
    // toggle `.advice-hidden`, so selecting a category back can reveal cards a
    // filtered re-render would never have put in the DOM — and the row answers
    // instantly, with no scroll jump and no focus loss.
    var allCats = [];
    for (var i = 0; i < tips.length; i++) {
      if (tips[i].category && allCats.indexOf(tips[i].category) < 0) allCats.push(tips[i].category);
    }
    // A selection whose pill is not in THIS render falls back to All. Otherwise
    // every tip would sit hidden behind a category the user can no longer clear
    // from the row — the same rule CelestialOutlookPanel applies to its chips.
    if (cat !== 'all' && allCats.indexOf(cat) < 0) {
      cat = 'all';
      _activeCategory = 'all';
    }

    var visibleTips = 0;
    for (var v = 0; v < tips.length; v++) {
      if (!_cardHidden(cat, tips[v].category || 'general', 'tips')) visibleTips++;
    }

    var html = '<style>' + _getCss() + '</style>';
    html += '<div class="advice-full-wrap">';

    html += _renderHeader(ctx);

    // Category pills — `<button aria-pressed>`, driven by the delegated
    // listener; `_chipHtml` paints the current selection at render time so a
    // re-mount (mount/refresh/nav) keeps the filter the user chose.
    html += '<div class="advice-full-chips" role="group" aria-label="' +
      _esc(_t('advice.panel.categories', 'Advice categories')) + '">';
    html += _renderCategoryChips(allCats, cat);
    html += '</div>';

    // Emergency items (SOS-triggered) — always shown, never filtered
    if (emergency.length > 0) {
      html += '<div class="af-section-title">🚨 ' +
        _t('advice.panel.emergency', 'Emergency') + '</div>';
      for (var e = 0; e < emergency.length; e++) {
        html += _renderAdviceCard(emergency[e], 'emergency', cat);
      }
    }

    // The "nothing matches" note stays in the DOM with its `hidden` state set
    // from the render, so the filter flips an attribute instead of re-rendering.
    html += '<div class="af-empty"' + (visibleTips > 0 ? ' hidden' : '') + '>' +
      _esc(_t('advice.panel.noMatchingAdvice', 'No advice matches this filter for your trip.')) + '</div>';

    for (var t = 0; t < tips.length; t++) {
      html += _renderAdviceCard(tips[t], 'tips', cat);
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
      '.advice-full-chips{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}' +
      // The pills are <button>s, so they carry the same neutralisers as the
      // shell's other chip rows: the legacy unscoped `_forms.css` button leaks
      // (`width: 100%`, `margin-top: 25px`) would stretch the row and push every
      // pill below its peers (AGENTS.md §5.2). `font-family: inherit` because a
      // button does not inherit the panel's Inter by default.
      '.advice-full-category{width:auto;min-width:0;margin:0;display:inline-flex;align-items:center;min-height:32px;padding:0 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:999px;font-family:inherit;font-size:10px;font-weight:600;color:var(--text-secondary,#94a3b8);cursor:pointer;user-select:none}' +
      '.advice-full-category:hover{border-color:var(--accent,#7c9cff);color:var(--text-primary,#f8fafc)}' +
      '.advice-full-category:focus-visible{outline:2px solid var(--accent,#7c9cff);outline-offset:2px}' +
      '.advice-full-category.active,.advice-full-category[aria-pressed="true"]{background:rgba(124,156,255,0.15);border-color:var(--accent,#7c9cff);color:var(--accent,#7c9cff)}' +
      // 32px is the shared chip height; a coarse pointer gets the 44px target.
      '@media (pointer: coarse){.advice-full-category{min-height:44px}}' +
      '.advice-full-card.advice-hidden{display:none}' +
      '.af-section-title{font-size:10px;font-weight:700;color:var(--critical,#e74c3c);margin:12px 0 6px}' +
      '.af-empty{padding:20px;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px}' +
      '.af-empty[hidden]{display:none}' +
      '.advice-full-sos{border-top:1px solid var(--critical,#e74c3c);padding-top:10px;margin-top:14px}' +
      '.af-sos-btn{width:100%;min-height:44px;margin:0;padding:10px;font-family:inherit;font-size:12px;font-weight:800;color:var(--critical,#e74c3c);border:1px solid var(--critical,#e74c3c);border-radius:8px;background:rgba(231,76,60,0.1);cursor:pointer}' +
      '.af-sos-btn:hover{background:rgba(231,76,60,0.18)}' +
      '.af-sos-btn:focus-visible{outline:2px solid var(--critical,#e74c3c);outline-offset:2px}' +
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
      _wireOnce();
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
      _activeCategory = 'all';
      _visibleIds = null;
      _allItems = [];
    },

    refresh: function (slotEl, props) {
      return this.mount(slotEl, props);
    },

    getContent: function (props) {
      props = props || {};
      _wireOnce();
      var data = _getContextAndItems();
      _allItems = data.tips.concat(data.emergency);
      return _renderFull(data, _activeCategory);
    }
  };

  // ── Pill + SOS wiring ───────────────────────────────────────────────────
  //
  // ONE document-level delegated listener, installed once. mount()/refresh()
  // replace the panel body wholesale, so a per-chip listener would be dropped by
  // every re-render; a delegated one is not, and it also reaches the
  // shared-modal host that renders getContent() without ever mounting.
  //
  // The previous version of this block re-rendered the panel through
  // `document.querySelector('.advice-full-wrap').parentNode` + panel.refresh().
  // That query is document-wide, so any second copy of the markup (the modal
  // host, a detached fragment) could answer first and the repaint landed on a
  // node nobody was looking at — plus no chip was ever marked selected, which is
  // why the row read as dead even when the filter ran.

  var _HIDDEN_CLASS = 'advice-hidden';
  var _docWired = false;

  /** getAttribute that tolerates a host element without one (mock DOMs). */
  function _attr(el, name) {
    try { return (el && typeof el.getAttribute === 'function') ? el.getAttribute(name) : null; }
    catch (_) { return null; }
  }

  /** The rendered panel body the clicked node belongs to, or null. */
  function _findRoot(el) {
    var node = el;
    var guard = 0;
    while (node && guard++ < 50) {
      if (String(node.className == null ? '' : node.className).indexOf('advice-full-wrap') >= 0) return node;
      if (typeof document !== 'undefined' && node === document) break;
      node = node.parentNode;
    }
    return null;
  }

  /**
   * Apply a category to a rendered panel body: the pills carry the state
   * (`aria-pressed` + `.active`), the cards carry the visibility
   * (`.advice-hidden`), the note carries `hidden`.
   *
   * Toggling in place rather than re-rendering is deliberate: it keeps the row
   * instant, holds the scroll position, and leaves the keyboard focused on the
   * pill the user just pressed — none of which survives an innerHTML rewrite.
   * It is the same shape the shell's other filter chips use (CelestialOutlookPanel).
   */
  function _applyCategoryFilter(root, cat) {
    if (!root || typeof root.querySelectorAll !== 'function') return false;
    cat = cat || 'all';
    _activeCategory = cat;

    var chips = root.querySelectorAll('.advice-full-category');
    for (var c = 0; c < chips.length; c++) {
      var isActive = _attr(chips[c], 'data-category') === cat;
      if (chips[c].classList && typeof chips[c].classList.toggle === 'function') {
        chips[c].classList.toggle('active', isActive);
      }
      if (typeof chips[c].setAttribute === 'function') {
        chips[c].setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    }

    var cards = root.querySelectorAll('.advice-full-card');
    var visibleTips = 0;
    for (var i = 0; i < cards.length; i++) {
      var group = _attr(cards[i], 'data-advice-group');
      var hidden = _cardHidden(cat, _attr(cards[i], 'data-category'), group);
      if (cards[i].classList && typeof cards[i].classList.toggle === 'function') {
        cards[i].classList.toggle(_HIDDEN_CLASS, hidden);
      } else if (cards[i].style) {
        cards[i].style.display = hidden ? 'none' : '';
      }
      if (!hidden && group !== 'emergency') visibleTips++;
    }

    var empty = (typeof root.querySelector === 'function') ? root.querySelector('.af-empty') : null;
    if (empty) empty.hidden = (visibleTips > 0);
    return true;
  }

  function _onDocumentClick(ev) {
    var el = (ev && ev.target) || null;
    var guard = 0;
    while (el && guard++ < 50) {
      if (_attr(el, 'data-advice-sos') !== null) { _runSos(); return; }
      var cat = _attr(el, 'data-category');
      if (cat !== null && String(el.className == null ? '' : el.className).indexOf('advice-full-category') >= 0) {
        var root = _findRoot(el);
        // No root means the node is not in a rendered panel — remember the
        // choice rather than pretending to repaint something.
        if (root) _applyCategoryFilter(root, cat);
        else _activeCategory = cat;
        return;
      }
      if (typeof document !== 'undefined' && el === document) break;
      el = el.parentNode;
    }
  }

  function _wireOnce() {
    if (_docWired) return;
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    _docWired = true;
    try { document.addEventListener('click', _onDocumentClick); } catch (_) { /* mock document */ }
  }

  // ── Public seam ─────────────────────────────────────────────────────────
  // For a caller that selects a category programmatically (no inline handler
  // uses it any more): applies the filter to the panel body on screen.
  if (typeof window !== 'undefined') {
    window._adviceOnCategorySelect = function (cat) {
      var root = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
        ? document.querySelector('.advice-full-wrap')
        : null;
      if (!root) { _activeCategory = cat || 'all'; return false; }
      return _applyCategoryFilter(root, cat);
    };

    window.AdvicePanel = AdvicePanel;
    _wireOnce();
  }
})();
