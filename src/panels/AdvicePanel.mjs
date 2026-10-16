/**
 * AdvicePanel.mjs — Travel Helper inspector panel (💡 sidebar tab).
 *
 * The panel, its catalogue and every dict key stay named `advice` — that is the
 * feature's internal name. TRAVEL HELPER is what the user reads, and it is the
 * name of the plugin that owns this panel (`travelHelper` in
 * fixtures/plugin-surfaces.json5, split out of `tips`); the fallbacks below
 * carry it too, because they are what renders when a dictionary entry is
 * missing.
 * ============================================================================
 * Panel contract: { id, mount(slotEl, props), unmount(slotEl), refresh(slotEl, props), getContent(props) }
 *
 * Two entry paths:
 *   1. Sidebar tab → globalShowPanel('advice') → mounts the rail SHEET (`_isBridge`).
 *      getContent() stays as the panel's HTML contract for a caller that renders
 *      it itself (the shared-modal path).
 *   2. Inspector rail → mount(slotEl) mounts into the rail side panel.
 *
 * TWO VIEWS, ONE RENDER — the canonical condensed/full contract every rail
 * panel carries (GearClosetPanel, CalendarPanel, HistoryPanel …): the body
 * renders a `.sheet-condensed` view AND a `.sheet-full-only` view, and the
 * shell's own rules switch between them when the sheet is expanded
 * (src/shell/chrome/Shell.html: `.sheet-full-only{display:none}` +
 * `.rail-sheet-wrapper.fullscreen .sheet-full-only{display:block}`).
 *
 *   CONDENSED  the digest the rail sheet opens on: context line, category
 *              pills, emergency advice, the trip's tips, the SOS bar, and the
 *              canonical bottom "Open Full" CTA.
 *   FULL       the expanded sheet: a plugin-tinted hero banner carrying the
 *              counts, the trip context and the PINNED SOS BUTTON (right side),
 *              a filter bar (search field + category pills), the emergency
 *              section, and the complete priority-ordered tip list under its
 *              own section header.
 *
 * FILTERS FILTER THE WHOLE LIST. The category pills and the search field apply
 * to every card — emergency included (user report: "the filters don't seem to
 * work as we always see just 8 elements", because the emergency section used to
 * be exempt and nine cards never moved). The safety ACTION is pinned instead of
 * every emergency card: the full view's hero carries the SOS button on the
 * right, always visible whatever the filter says, and the condensed digest keeps
 * its own SOS bar.
 *
 * NO inline handlers (AGENTS.md §5.3). The category pills, the SOS buttons, the
 * search field, its clear button and the "Open Full" CTA all carry `data-*`
 * hooks; ONE document-level delegated click listener + ONE delegated input
 * listener drive them (`_wireOnce`), so the wiring survives the `innerHTML`
 * re-render that mount() and refresh() each perform, and it covers either host
 * AND either view.
 *
 * CSS lives in src/panels/AdvicePanel.css (included by index-shell.html), not
 * in an injected `<style>` string — the extraction migration described there.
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
  // resolves to 'Travel Helper', which is not the key itself, so the panel
  // concluded 'es'. Every catalogue field (title / summary / steps / note) is
  // an { en, es } pair, so that one bad probe flipped the entire panel's
  // advice text to Spanish for English readers.
  //
  // Cached per render cycle (_renderPanel clears _localeCache) so the per-card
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
    var title = _t('advice.panel.title', 'Travel Helper');
    var subtitle = _t('advice.panel.subtitle', 'Advice shaped by your trip conditions');
    var ctxSummary = _renderContextSummary(ctx);

    return '<div class="advice-full-head">' +
      '<span class="af-ic" aria-hidden="true">💡</span>' +
      '<div style="flex:1;min-width:0;">' +
        '<div class="af-title">' + _esc(title) + '</div>' +
        '<div class="af-sub">' + _esc(subtitle) + '</div>' +
      '</div>' +
      '<div class="af-ctx-summary">' + ctxSummary + '</div>' +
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

  /** The human-readable trip facts, in display order. ONE source so the
   *  condensed context line and the full hero's trip stat cannot disagree. */
  function _contextParts(ctx) {
    var parts = [];
    if (!ctx) return parts;
    if (ctx.phase) parts.push(_phaseLabel(ctx.phase));
    if (typeof ctx.tempC === 'number') parts.push(ctx.tempC + '°C');
    if (ctx.season) parts.push(_seasonLabel(ctx.season));
    return parts;
  }

  function _renderContextSummary(ctx) {
    if (!ctx || !ctx.hasTrip) return _esc(_t('advice.panel.noTrip', 'No active trip — general advice only'));
    var parts = _contextParts(ctx);
    var hasWeather = typeof ctx.tempC === 'number' || ctx.season;
    var weatherNote = hasWeather
      ? ''
      : _t('advice.panel.noWeather', '(no live forecast)');
    return _esc(parts.join(' • ')) + (weatherNote ? '<br><em>' + _esc(weatherNote) + '</em>' : '');
  }

  /** The same trip facts as plain text, for the full hero's stat row — a stat
   *  chip cannot carry the condensed line's `<br><em>` note. */
  function _contextStat(ctx) {
    if (!ctx || !ctx.hasTrip) return _t('advice.panel.noTrip', 'No active trip — general advice only');
    var parts = _contextParts(ctx);
    if (!parts.length) return _t('advice.panel.noWeather', '(no live forecast)');
    return parts.join(' • ');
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

  /** One chip row, rendered once per view — each view owns its own pills so a
   *  view can be shown or hidden by CSS without taking the other's state with
   *  it (the filter repaints BOTH rows, see _refreshView). */
  function _renderChips(categories, activeCat) {
    return '<div class="advice-full-chips" role="group" aria-label="' +
      _esc(_t('advice.panel.categories', 'Advice categories')) + '">' +
      _renderCategoryChips(categories, activeCat) + '</div>';
  }

  // Which cards the active category hides. ONE rule for the whole list: a card
  // is filtered out when a category is selected and it does not carry it.
  //
  // The emergency section used to be exempt — it stayed in view whatever the
  // pills said — so nine safety cards out of the panel's ~23 never moved and
  // choosing a category barely changed the screen (user report: "the filters
  // don't seem to work as we always see just 8 elements"). The safety action is
  // pinned instead: the full view's hero draws the SOS button, always visible
  // (see _renderHero), and `All` — the default — brings every card back.
  function _cardHidden(cat, cardCat) {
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

  /** The lower-cased haystack the full view's search field matches against.
   *  Built at render time into a data attribute rather than read back from the
   *  DOM: the filter must not have to know how a card is laid out, and the
   *  steps are searchable without walking an <ol>. */
  function _searchHaystack(rec) {
    var bits = [_str(rec.title), _str(rec.summary)];
    var steps = rec.steps || [];
    for (var i = 0; i < steps.length; i++) bits.push(_str(steps[i]));
    return bits.join(' ').toLowerCase();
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
      escalateHtml = '<div class="af-escalate"><strong>🚨 ' +
        _t('advice.panel.escalate_sos', 'Escalation: SOS available') + '</strong>' +
        (note ? '<div>' + _esc(note) + '</div>' : '') +
        '</div>';
    }

    var cardCat = rec.category || group || 'tips';
    var textHidden = !_matchesQuery(rec);
    return '<div class="advice-full-card' + (_cardHidden(activeCat, cardCat) ? ' advice-hidden' : '') +
      (textHidden ? ' af-text-hidden' : '') + '"' +
      ' data-advice-id="' + _esc(rec.id || '') + '"' +
      ' data-advice-group="' + _esc(group || 'tips') + '"' +
      ' data-category="' + _esc(cardCat) + '"' +
      ' data-advice-text="' + _esc(_searchHaystack(rec)) + '">' +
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

  /** ONE label for every SOS button (the condensed bar's and the hero's), so
   *  the two can never introduce the same action under two names. */
  function _sosLabel() {
    return '🚨 ' + _t('advice.panel.sos_button', 'Emergency SOS');
  }

  function _renderSosBar() {
    return '<div class="advice-full-sos">' +
      '<button type="button" class="af-sos-btn" data-advice-sos>' + _esc(_sosLabel()) + '</button>' +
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
  // The raw text the user typed (the value attribute is repainted from this on
  // every render) plus its normalised form, which is what the cards compare
  // against. Kept as state, not read back from the DOM: mount()/refresh()
  // replace the body wholesale, and the field has to come back filled.
  var _searchRaw = '';
  var _allItems = [];

  function _searchNorm() { return String(_searchRaw || '').trim().toLowerCase(); }

  /** Does this card survive the text filter? Same rule as the category filter:
   *  the search filters the WHOLE list, emergency cards included, so what the
   *  field says is what the user sees. */
  function _matchesQuery(rec) {
    var q = _searchNorm();
    if (!q) return true;
    return _searchHaystack(rec).indexOf(q) >= 0;
  }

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

  /** The categories THIS render can offer a pill for. */
  function _categoriesIn(tips) {
    var allCats = [];
    for (var i = 0; i < tips.length; i++) {
      if (tips[i].category && allCats.indexOf(tips[i].category) < 0) allCats.push(tips[i].category);
    }
    return allCats;
  }

  /** The emergency block + the "nothing matches" note + the trip's tips under
   *  their own section header.
   *  Shared by both views so they can never disagree about what the filter is
   *  showing; each view gets its own copy of the markup because it owns its own
   *  visibility (the shell hides one view entirely). */
  function _renderSections(data, cat) {
    var tips = data.tips;
    var emergency = data.emergency;
    // The note answers "did the filter leave anything?", so it counts EVERY
    // card the filter kept — both groups, since a category can match an
    // emergency card (a 'cold' selection keeps the hypothermia card) and the
    // note must not claim the screen is empty while that card is on it.
    var visibleCards = 0;
    for (var v = 0; v < tips.length; v++) {
      if (!_cardHidden(cat, tips[v].category || 'general') && _matchesQuery(tips[v])) visibleCards++;
    }
    for (var em = 0; em < emergency.length; em++) {
      if (!_cardHidden(cat, emergency[em].category || 'emergency') && _matchesQuery(emergency[em])) visibleCards++;
    }

    var html = '';
    if (emergency.length > 0) {
      html += '<div class="af-section-title">🚨 ' +
        _esc(_t('advice.panel.emergency', 'Emergency')) + '</div>';
      for (var e = 0; e < emergency.length; e++) {
        html += _renderAdviceCard(emergency[e], 'emergency', cat);
      }
    }

    // The "nothing matches" note stays in the DOM with its `hidden` state set
    // from the render, so the filter flips an attribute instead of re-rendering.
    html += '<div class="af-empty"' + (visibleCards > 0 ? ' hidden' : '') + '>' +
      _esc(_t('advice.panel.noMatchingAdvice', 'No advice matches this filter for your trip.')) + '</div>';

    // The tips get the section header the emergency block always had: the list
    // used to run straight on from the emergency cards with nothing naming it
    // (user report: "I don't see the tips"), and `.af-section-title--tips` — the
    // quieter modifier written for it — had no caller.
    if (tips.length > 0) {
      html += '<div class="af-section-title af-section-title--tips">💡 ' +
        _esc(_t('advice.panel.tipsSection', 'Tips')) + '</div>';
    }
    for (var t = 0; t < tips.length; t++) {
      html += _renderAdviceCard(tips[t], 'tips', cat);
    }
    return html;
  }

  // ── View 1: the condensed digest ────────────────────────────────────────

  function _renderCondensed(data, cat) {
    var html = '<div class="sheet-condensed advice-condensed advice-view">';
    html += _renderHeader(data.ctx);
    html += _renderChips(_categoriesIn(data.tips), cat);
    html += _renderSections(data, cat);
    html += _renderSosBar();
    // The canonical bottom "Open Full" CTA (GearClosetPanel / CalendarPanel /
    // HistoryPanel …) — expands the SAME sheet rather than mounting a second
    // panel, so the user keeps one panel with two densities.
    html += '<button type="button" class="panel-open-full-btn" data-advice-open-full>' +
      '<span class="panel-condensed-open-full-ico" aria-hidden="true">⛶</span> ' +
      _esc(_t('advice.panel.openFull', 'Open Full Travel Helper')) + '</button>';
    html += '</div>';
    return html;
  }

  // ── View 2: the expanded sheet ──────────────────────────────────────────

  /** The plugin's brand SVG, via the canonical shell seam when the catalogue
   *  has published it (window.__renderPanelIcon), with the same asset as the
   *  direct fallback — the panel can mount before/without that catalogue. */
  function _heroIcon() {
    var fallback = '<img class="af-hero-ico-img" src="assets/svg/plugins/travel%20tips.svg"' +
      ' alt="" aria-hidden="true" draggable="false">';
    try {
      if (typeof window !== 'undefined' && typeof window.__renderPanelIcon === 'function') {
        var rendered = window.__renderPanelIcon('advice', fallback);
        if (rendered) return rendered;
      }
    } catch (_) { /* best-effort — the inline <img> is the same asset */ }
    return fallback;
  }

  function _renderHero(data) {
    var ctx = data.ctx || {};
    var tips = data.tips || [];
    var emergency = data.emergency || [];
    return '<div class="af-hero panel-hero-tinted panel-hero-tint--amber">' +
      '<div class="af-hero-ico" aria-hidden="true">' + _heroIcon() + '</div>' +
      '<div class="af-hero-body">' +
        '<div class="af-hero-title">' + _esc(_t('advice.panel.title', 'Travel Helper')) + '</div>' +
        '<div class="af-hero-sub">' + _esc(_t('advice.panel.subtitle', 'Advice shaped by your trip conditions')) + '</div>' +
        '<div class="af-hero-stats">' +
          '<span class="af-hero-stat">💡 <strong>' + tips.length + '</strong> ' +
            _esc(_t('advice.panel.statTips', 'tips')) + '</span>' +
          '<span class="af-hero-sep" aria-hidden="true">•</span>' +
          '<span class="af-hero-stat">🚨 <strong>' + emergency.length + '</strong> ' +
            _esc(_t('advice.panel.statEmergency', 'emergency')) + '</span>' +
          '<span class="af-hero-sep" aria-hidden="true">•</span>' +
          '<span class="af-hero-stat">🧭 ' + _esc(_contextStat(ctx)) + '</span>' +
        '</div>' +
      '</div>' +
      _renderHeroSos() +
    '</div>';
  }

  /** The PINNED SOS action, on the hero's right (user request). The category
   *  pills can filter the emergency CARDS away, so the emergency ACTION cannot
   *  be one of them: this button is in the hero, outside the filtered list, and
   *  stays on screen whatever the filter says. Same `data-advice-sos` hook as
   *  the condensed bar's button — one delegated listener runs both. */
  function _renderHeroSos() {
    return '<div class="af-hero-actions">' +
      '<button type="button" class="af-sos-btn af-sos-btn--hero" data-advice-sos>' +
        _esc(_sosLabel()) +
      '</button>' +
    '</div>';
  }

  function _renderFilterBar(data, cat) {
    var html = '<div class="af-filter-bar">';
    html += '<div class="af-search-wrap">' +
      '<span class="af-search-ico" aria-hidden="true">🔎</span>' +
      '<input type="search" class="af-search" data-advice-search' +
        ' value="' + _esc(_searchRaw) + '"' +
        ' placeholder="' + _esc(_t('advice.panel.searchPlaceholder', 'Search advice…')) + '"' +
        ' aria-label="' + _esc(_t('advice.panel.searchLabel', 'Search trip advice')) + '"' +
        ' autocomplete="off" spellcheck="false">' +
      '<button type="button" class="af-search-clear" data-advice-search-clear' +
        (_searchRaw ? '' : ' hidden') +
        ' aria-label="' + _esc(_t('advice.panel.searchClear', 'Clear search')) + '">✕</button>' +
    '</div>';
    html += _renderChips(_categoriesIn(data.tips), cat);
    html += '</div>';
    return html;
  }

  function _renderFull(data, cat) {
    var html = '<div class="sheet-full-only advice-full advice-view">';
    html += _renderHero(data);
    html += _renderFilterBar(data, cat);
    html += _renderSections(data, cat);
    // No bottom SOS bar here: the hero owns the action in this view (asserted in
    // the tests as exactly ONE SOS button in the full view, so the action can
    // never be duplicated or lost).
    html += '</div>';
    return html;
  }

  // ── The body: both views under ONE root ────────────────────────────────
  // `.advice-full-wrap` stays the panel's single root: the delegated handler
  // resolves a clicked node to it (`_findRoot`) and the filter repaints every
  // `.advice-view` inside it, so the two views can never drift apart — pick a
  // category in the rail sheet and the expanded sheet opens on that same
  // category.
  function _renderPanel(data) {
    // Re-read the locale once per render so a locale flip between mounts is
    // honoured, without paying a localStorage read per resolved string.
    _localeCache = null;

    var cat = _activeCategory;
    var allCats = _categoriesIn(data.tips);
    // A selection whose pill is not in THIS render falls back to All. Otherwise
    // every tip would sit hidden behind a category the user can no longer clear
    // from the row — the same rule CelestialOutlookPanel applies to its chips.
    if (cat !== 'all' && allCats.indexOf(cat) < 0) {
      cat = 'all';
      _activeCategory = 'all';
    }

    return '<div class="advice-full-wrap">' +
      _renderCondensed(data, cat) +
      _renderFull(data, cat) +
    '</div>';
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
      slotEl.innerHTML = _renderPanel(data);
      // Store items for runtime handlers
      _allItems = data.tips.concat(data.emergency);
      return true;
    },

    unmount: function (slotEl) {
      if (slotEl) {
        slotEl.innerHTML = '';
      }
      _activeCategory = 'all';
      _searchRaw = '';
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
      return _renderPanel(data);
    }
  };

  // ── Pill / search / SOS / open-full wiring ──────────────────────────────
  //
  // ONE document-level delegated listener, installed once. mount()/refresh()
  // replace the panel body wholesale, so a per-chip listener would be dropped by
  // every re-render; a delegated one is not, and it also reaches the
  // shared-modal host that renders getContent() without ever mounting, AND both
  // views of the sheet.
  //
  // The previous version of this block re-rendered the panel through
  // `document.querySelector('.advice-full-wrap').parentNode` + panel.refresh().
  // That query is document-wide, so any second copy of the markup (the modal
  // host, a detached fragment) could answer first and the repaint landed on a
  // node nobody was looking at — plus no chip was ever marked selected, which is
  // why the row read as dead even when the filter ran.

  var _HIDDEN_CLASS = 'advice-hidden';
  var _TEXT_HIDDEN_CLASS = 'af-text-hidden';
  var _docWired = false;

  /** getAttribute that tolerates a host element without one (mock DOMs). */
  function _attr(el, name) {
    try { return (el && typeof el.getAttribute === 'function') ? el.getAttribute(name) : null; }
    catch (_) { return null; }
  }

  function _toggleClass(el, name, on) {
    if (!el) return;
    if (el.classList && typeof el.classList.toggle === 'function') {
      el.classList.toggle(name, !!on);
    } else if (el.style) {
      el.style.display = (name === _HIDDEN_CLASS && on) ? 'none' : (el.style.display || '');
    }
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

  /** Each rendered view (condensed + full) inside the panel body. A root
   *  without them — a host that renders one hand-built body — is its own view. */
  function _viewsIn(root) {
    if (root && typeof root.querySelectorAll === 'function') {
      try {
        var views = root.querySelectorAll('.advice-view');
        if (views && views.length) return views;
      } catch (_) { /* fall through to the root itself */ }
    }
    return [root];
  }

  /**
   * Repaint ONE view for the current category + search state: the pills carry
   * the selection (`aria-pressed` + `.active`), the cards carry visibility
   * (`.advice-hidden` for the category, `.af-text-hidden` for the search — two
   * classes so the filters compose instead of overwriting each other), the note
   * carries `hidden`, and the clear button shows only while there is text.
   *
   * Toggling in place rather than re-rendering is deliberate: it keeps the row
   * instant, holds the scroll position, and leaves the keyboard focused on the
   * pill the user just pressed — none of which survives an innerHTML rewrite.
   * It is the same shape the shell's other filter chips use (CelestialOutlookPanel).
   */
  function _refreshView(view) {
    if (!view || typeof view.querySelectorAll !== 'function') return false;

    var chips = view.querySelectorAll('.advice-full-category');
    for (var c = 0; c < chips.length; c++) {
      var isActive = _attr(chips[c], 'data-category') === _activeCategory;
      _toggleClass(chips[c], 'active', isActive);
      if (typeof chips[c].setAttribute === 'function') {
        chips[c].setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    }

    var cards = view.querySelectorAll('.advice-full-card');
    var visibleCards = 0;
    for (var i = 0; i < cards.length; i++) {
      var catHidden = _cardHidden(_activeCategory, _attr(cards[i], 'data-category'));
      // The haystack is on the card, so a click-only host (one that gives the
      // cards no data attribute) simply matches everything.
      var hay = String(_attr(cards[i], 'data-advice-text') || '');
      var q = _searchNorm();
      var textHidden = !!q && hay.indexOf(q) < 0;
      _toggleClass(cards[i], _HIDDEN_CLASS, catHidden);
      _toggleClass(cards[i], _TEXT_HIDDEN_CLASS, textHidden);
      if (!catHidden && !textHidden) visibleCards++;
    }

    var empty = (typeof view.querySelector === 'function') ? view.querySelector('.af-empty') : null;
    if (empty) empty.hidden = (visibleCards > 0);

    var clear = (typeof view.querySelector === 'function') ? view.querySelector('.af-search-clear') : null;
    if (clear) clear.hidden = !_searchNorm();

    return true;
  }

  function _refreshAll(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return false;
    var views = _viewsIn(root);
    for (var i = 0; i < views.length; i++) _refreshView(views[i]);
    return true;
  }

  function _applyCategoryFilter(root, cat) {
    if (!root) return false;
    _activeCategory = cat || 'all';
    return _refreshAll(root);
  }

  function _applyTextFilter(root, query) {
    _searchRaw = query == null ? '' : String(query);
    return _refreshAll(root);
  }

  /** Expand the rail sheet — the same `.fullscreen` class the shell's own ⛶
   *  toggle sets, so one click reaches the full view and the toggle button's
   *  own label state stays in step (the shell renders it from CSS). */
  function _openFullSheet() {
    try {
      var wrap = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
        ? document.querySelector('.rail-sheet-wrapper')
        : null;
      if (wrap && wrap.classList) wrap.classList.add('fullscreen');
    } catch (_) { /* no sheet in this host — the CTA is simply inert */ }
  }

  function _onDocumentClick(ev) {
    var el = (ev && ev.target) || null;
    var guard = 0;
    while (el && guard++ < 50) {
      if (_attr(el, 'data-advice-sos') !== null) { _runSos(); return; }

      if (_attr(el, 'data-advice-open-full') !== null) { _openFullSheet(); return; }

      if (_attr(el, 'data-advice-search-clear') !== null) {
        var clearRoot = _findRoot(el);
        var input = (clearRoot && typeof clearRoot.querySelector === 'function')
          ? clearRoot.querySelector('.af-search')
          : null;
        if (input && 'value' in input) input.value = '';
        if (clearRoot) _applyTextFilter(clearRoot, '');
        // Hand focus back to the field the button just emptied (the button
        // itself may be hidden by the same click).
        try { if (input && typeof input.focus === 'function') input.focus(); } catch (_) {}
        return;
      }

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

  /** The search field is an <input>, so its own event is `input` — which
   *  bubbles, so the same one-listener-per-document shape applies. */
  function _onDocumentInput(ev) {
    var el = (ev && ev.target) || null;
    if (!el || _attr(el, 'data-advice-search') === null) return;
    var root = _findRoot(el);
    // No rendered root: remember the query so the next render paints it.
    if (!root) { _searchRaw = String(el.value == null ? '' : el.value); return; }
    _applyTextFilter(root, el.value);
  }

  function _wireOnce() {
    if (_docWired) return;
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    _docWired = true;
    try { document.addEventListener('click', _onDocumentClick); } catch (_) { /* mock document */ }
    try { document.addEventListener('input', _onDocumentInput); } catch (_) { /* mock document */ }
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
