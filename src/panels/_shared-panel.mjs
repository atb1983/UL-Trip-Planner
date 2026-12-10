<!--
  _shared-panel.mjs — Shared helpers for inspector-slot panels.
  ================================================================
  Canonical panel patterns extracted from FavouritesPanel v2 (July 2026).
  Every list-oriented panel (Favourites, Discovery, Crew, etc.) should use
  these builders instead of reinventing their own hero / toolbar / chips /
  search / checkbox / bulk-bar / edit-form.

  Export surface:
    // Builders (return HTML strings)
    S.buildViewToggle(label1, label2, activeView)
    S.buildHeroBanner(opts)
    S.buildPanelToolbar(opts)
    S.buildCatChips(opts)
    S.buildBulkBar(count, actionsHtml)
    S.buildEmptyState(opts)
    S.buildCardWrapper(opts)
    S.buildTableRow(opts)
    S.buildEditFormLayout(opts)
    S.buildOpenFullBtn(btnId, label, icon)
    S.buildPanelHeader(opts)
    S.buildTripDetailHtml(trip)
    S.openTripDetail(trip)
    S.tripDesignerSeed(record)        // trip record → designer draft
    S.planTripFromRecord(record, o)   // …and the pre-filled designer handoff

    // Wiring (attach event listeners)
    S.wireViewToggle(container, onChange)
    S.wireOpenFullBtn(slotEl, btnId, afterToggle)
    S.wireSearch(container, searchInputId, itemSelector, getSearchText)
    S.foldSearch(value)               // accent/case-insensitive search form
    S.searchMatches(haystack, query)  // the ONE comparison every filter uses
    S.wireCatChips(container, chipSelector, itemSelector, catAttr)
    S.wireSelectAll(container, checkboxId, chkClass, itemSelectorFn)
    S.wireCardClicks(container, itemSelector, buttonSelector, onClick)
    S.wireSortSeg(container, segSelector, onChange)

    // Layout
    S.applyLayout(slotEl, rootSelector, baseClass)
    S.injectSharedCss()   // no-op — CSS lives in _panel-primitives.css

    Usage in any panel .mjs:
      var S = window._sharedPanel;
      html += S.buildHeroBanner({ icon: '\u2b50', title: 'My Items', ... });
      S.wireSearch(slotEl, 'my-search', '.my-card-item', function(el){...});

    Phase 167 PR-N: Added <script> wrapper so the browser executes the IIFE.
    The file is included via bare <?!= include('src/panels/_shared-panel.mjs'); ?>
    in index-shell.html (no outer <script> wrapper) — without the self-contained
    <script> tags, the raw JS lands as HTML text and is never evaluated.

    NO import/export — GAS include-pipeline. Attached to window._sharedPanel.
-->

<script>
(function () {
  'use strict';

  // ═════════════════════════════════════════════════════════════════════
  // SEARCH FOLD — one normaliser for every search input
  // ═════════════════════════════════════════════════════════════════════
  //
  // A search field answers "does this text contain what I typed", and the
  // text is full of accents ("Peñón", "Mochila de día", "Añadir"). Comparing
  // raw strings made an accented row unfindable unless the reader typed the
  // accent too — and on a phone keyboard they usually cannot (user request
  // 2026-11-30: "when filtering ignore accents i.e. apply this to any search
  // input").
  //
  // NFD splits an accented letter into base + combining mark, so dropping the
  // `\u0300-\u036f` marks folds every Latin accent (á é í ó ú ü ñ ç). The
  // handful of letters NFD does NOT decompose are mapped explicitly, and case
  // is folded last so the two sides of a comparison are always the same form.
  // One implementation, read by `wireSearch` and by each panel's own filter:
  // a second copy is how two searches start disagreeing about the same word.
  function foldSearch(value) {
    var s = String(value == null ? '' : value);
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* keep the raw form */ }
    return s.replace(/[øØ]/g, 'o').replace(/[łŁ]/g, 'l').replace(/[đĐ]/g, 'd')
      .replace(/ß/g, 'ss').replace(/[æÆ]/g, 'ae').replace(/[œŒ]/g, 'oe')
      .toLowerCase().trim();
  }

  /** Does `haystack` contain `query`, ignoring accents, case and outer space? */
  function searchMatches(haystack, query) {
    var q = foldSearch(query);
    if (!q) return true;
    return foldSearch(haystack).indexOf(q) !== -1;
  }

  // ═════════════════════════════════════════════════════════════════════
  // HTML escape helper (kept local, same pattern as panel-level _esc)
  // ═════════════════════════════════════════════════════════════════════

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

  function _escUrl(s) {
    return String(s || '').replace(/'/g, "\\'").replace(/\\/g, '\\\\');
  }

  // ═════════════════════════════════════════════════════════════════════
  // CSS injection (no-op — CSS lives in _panel-primitives.css)
  // ═════════════════════════════════════════════════════════════════════

  var _cssInjected = false;

  function injectSharedCss() {
    _cssInjected = true;
  }

  // ═════════════════════════════════════════════════════════════════════
  // View toggle — build + wire
  // ═════════════════════════════════════════════════════════════════════

  function buildViewToggle(label1, label2, activeView) {
    var v = activeView || 'grid';
    return '<div class="panel-view-toggle" role="group" aria-label="' + _esc(t('common.viewMode', 'View mode')) + '">' +
      '<button class="panel-view-chip' + (v === 'grid' ? ' active' : '') + '" data-view="grid" type="button">' + label1 + '</button>' +
      '<button class="panel-view-chip' + (v === 'table' ? ' active' : '') + '" data-view="table" type="button">' + label2 + '</button>' +
    '</div>';
  }

  function wireViewToggle(container, onChange) {
    if (!container || typeof onChange !== 'function') return;
    var chips = container.querySelectorAll('.panel-view-chip');
    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        var view = chip.getAttribute('data-view');
        if (!view) return;
        chips.forEach(function (c) { c.classList.remove('active'); c.setAttribute('aria-pressed', 'false'); });
        chip.classList.add('active');
        chip.setAttribute('aria-pressed', 'true');
        onChange(view);
      });
    });
  }

  // ═════════════════════════════════════════════════════════════════════
  // Open Full button — build + wire
  // ═════════════════════════════════════════════════════════════════════

  function buildOpenFullBtn(btnId, label, icon) {
    var ic = icon || '⛶';
    return '<button type="button" class="panel-open-full-btn" id="' + btnId + '">' +
      '<span aria-hidden="true">' + ic + '</span> ' + label +
    '</button>';
  }

  /**
   * Wire a panel's "open full" CTA to the shell's fullscreen sheet.
   *
   * DELEGATED from the slot, not bound to the button node. A panel that
   * repaints its body — `root.innerHTML = buildHtml()` on refresh — destroys
   * the button the one-shot listener was attached to, and the re-created
   * button is inert: the CTA works once and then "does nothing" for the rest
   * of the session. That is exactly what happened to the Hydration & Nutrition
   * planner's "Open full planner" (any picked meal repaints). One listener on
   * the slot survives every repaint, so the contract is a property of the
   * surface rather than of a node's lifetime.
   *
   * One listener per SLOT ELEMENT (the same element hosts successive panels),
   * and it answers only the ids actually wired for that slot, so a leftover
   * CTA from a previous panel cannot ride along.
   */
  function wireOpenFullBtn(slotEl, btnId, afterToggle) {
    if (!slotEl || !btnId) return;
    var wire = slotEl.__openFullWire;
    if (!wire) {
      wire = slotEl.__openFullWire = { ids: {}, afterToggle: {} };
      wire.handler = function (event) {
        var target = event && event.target;
        var btn = (target && typeof target.closest === 'function') ? target.closest('.panel-open-full-btn') : null;
        if (!btn || !btn.id || !Object.prototype.hasOwnProperty.call(wire.ids, btn.id)) return;
        // The fullscreen target is the sheet wrapper. Preferred: the wrapper
        // that actually holds THIS slot (a second inspector slot would otherwise
        // be a wrong answer). Fallback: the one active sheet on the page — this
        // covers a panel mounted outside .rail-sheet-body (a pre-rendered /
        // modal / inline context) where slotEl.closest() finds nothing. Without
        // the fallback the CTA silently no-ops and "Open full planner" does
        // nothing, with no error to point at.
        var wrapper = (slotEl && typeof slotEl.closest === 'function')
          ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (!wrapper && typeof document !== 'undefined' && typeof document.querySelector === 'function') {
          wrapper = document.querySelector('.rail-sheet-wrapper');
        }
        if (wrapper) wrapper.classList.add('fullscreen');
        var cb = wire.afterToggle[btn.id];
        if (typeof cb === 'function') setTimeout(cb, 350);
      };
      slotEl.addEventListener('click', wire.handler);
    }
    wire.ids[btnId] = true;
    wire.afterToggle[btnId] = (typeof afterToggle === 'function') ? afterToggle : null;
  }

  // ═════════════════════════════════════════════════════════════════════
  // Layout mode detection
  // ═════════════════════════════════════════════════════════════════════

  function applyLayout(slotEl, rootSelector, baseClass) {
    if (!slotEl) return '';
    var root = rootSelector ? slotEl.querySelector(rootSelector) : slotEl.firstElementChild;
    if (!root) return '';
    var w = slotEl.clientWidth || 420;
    var layoutCls = 'panel-layout-full';
    if (w < 500) layoutCls = 'panel-layout-condensed';
    else if (w < 860) layoutCls = 'panel-layout-inspector';
    var base = baseClass || (root.className.split(' ')[0] || 'panel-root');
    root.className = base + ' ' + layoutCls;
    return layoutCls;
  }

  // ═════════════════════════════════════════════════════════════════════
  // Panel header — build
  // ═════════════════════════════════════════════════════════════════════

  function buildPanelHeader(opts) {
    opts = opts || {};
    var html = '<div class="panel-header">' +
      '<div class="panel-header-ico" aria-hidden="true">' + (opts.icon || '📋') + '</div>' +
      '<div class="panel-header-body">' +
        '<h3 class="panel-header-title">' + (opts.title || '') + '</h3>';
    if (opts.subtitle) {
      html += '<div class="panel-header-sub">' + opts.subtitle + '</div>';
    }
    html += '</div>';
    if (opts.actionsHtml) {
      html += '<div class="panel-header-actions">' + opts.actionsHtml + '</div>';
    }
    html += '</div>';
    return html;
  }

  // ═════════════════════════════════════════════════════════════════════
  // ── NEW: Canonical list-panel builders (extracted from FavouritesPanel)
  // ═════════════════════════════════════════════════════════════════════

  // ───────────────────────────────────────────────────────────────────
  // buildHeroBanner — shared hero stats banner
  //
  // @param {object} opts
  //   opts.icon        — emoji for the hero icon
  //   opts.title       — hero title text
  //   opts.subtitle    — optional supporting text beneath the title
  //   opts.bodyExtra   — optional HTML rendered after the subtitle (e.g. an
  //                      inline day stepper); the hero owns the slot so panels
  //                      do not have to hand-roll a second hero to hold it
  //   opts.stats       — [{ label, value, icon?, accent?, warning? }]
  //   opts.sidePill    — { label, value, id? } optional side info pill
  //   opts.sidePill2   — { label, value, id? } optional second side pill
  //   opts.syncBadge   — { id, icon } optional sync status badge
  //   opts.classPrefix — CSS class prefix (e.g. "fav-v2" → ".fav-v2-hero")
  // @returns {string} HTML string
  // ───────────────────────────────────────────────────────────────────
  function buildHeroBanner(opts) {
    if (!opts) return '';
    var px = opts.classPrefix || '';
    var cp = px ? px + '-' : '';  // "fav-v2-" or ""

    var html = '<div class="' + cp + 'hero"' + (opts.mode ? ' data-mode="' + _esc(String(opts.mode)) + '"' : '') + '>' +
      '<div class="' + cp + 'hero-ico" aria-hidden="true">' + (opts.icon || '📋') + '</div>' +
      '<div class="' + cp + 'hero-body">' +
        '<div class="' + cp + 'hero-title">' + (opts.title || '') + '</div>';

    if (opts.subtitle) {
      html += '<div class="' + cp + 'hero-subtitle">' + opts.subtitle + '</div>';
    }

    // Optional extra body content (an inline stepper, a chip row…). Rendered
    // INSIDE .hero-body so it shares the title column instead of becoming a
    // sibling block with its own alignment.
    if (opts.bodyExtra) {
      html += '<div class="' + cp + 'hero-extra">' + opts.bodyExtra + '</div>';
    }

    if (opts.stats && opts.stats.length) {
      html += '<div class="' + cp + 'hero-stats">';
      for (var si = 0; si < opts.stats.length; si++) {
        var s = opts.stats[si];
        var strongCls = '';
        if (s.accent) strongCls = ' class="' + cp + 'hero-accent"';
        else if (s.warning) strongCls = ' class="' + cp + 'hero-warning"';
        // When a stat carries a `filter` value it renders as a clickable
        // button so panels can wire it (e.g. activate a category chip).
        if (s.filter) {
          html += '<button type="button" class="' + cp + 'hero-stat" data-filter="' + _esc(String(s.filter)) + '">'
            + (s.icon ? s.icon + ' ' : '') + '<strong' + strongCls + '>' + _esc(String(s.value)) + '</strong>' + (s.label ? ' ' + s.label : '') + '</button>';
        } else {
          // Informational stats share the same .hero-stat pill styling as
          // the clickable ones (they just don't carry data-filter and stay
          // cursor:default via the panel CSS). The old bare <span> left the
          // stat visually detached from the pill row.
          html += '<span class="' + cp + 'hero-stat">' + (s.icon ? s.icon + ' ' : '') + '<strong' + strongCls + '>' + _esc(String(s.value)) + '</strong>' + (s.label ? ' ' + s.label : '') + '</span>';
        }
      }
      html += '</div>';
    }

    // Optional next-event spotlight strip (live countdown + type-tied glow).
    // { icon, label, name, type, dateMs, dateText, countdownId }
    if (opts.nextEvent && opts.nextEvent.name) {
      var ne = opts.nextEvent;
      html += '<div class="' + cp + 'hero-spotlight"' + (ne.type ? ' data-mode="' + _esc(String(ne.type)) + '"' : '') + ' role="button" tabindex="0" aria-label="' + _esc(ne.label || 'Next event') + ': ' + _esc(ne.name) + '">'
        + '<span class="' + cp + 'hero-spot-ico" aria-hidden="true">' + (ne.icon || '🔭') + '</span>'
        + '<span class="' + cp + 'hero-spot-body">'
        +   '<span class="' + cp + 'hero-spot-label">' + _esc(ne.label || 'Next event') + '</span>'
        +   '<span class="' + cp + 'hero-spot-name">' + _esc(ne.name) + '</span>'
        +   (ne.dateText ? '<span class="' + cp + 'hero-spot-meta">📅 ' + _esc(ne.dateText) + '</span>' : '')
        + '</span>'
        + '<span class="' + cp + 'hero-spot-count" id="' + (ne.countdownId || (cp + 'hero-countdown')) + '" data-ts="' + (ne.dateMs || '') + '">' + _esc(ne.countdownText || '') + '</span>'
        + '</div>';
    }

    html += '</div>'; // .hero-body

    if (opts.actionsHtml) {
      html += '<div class="' + cp + 'hero-actions">' + opts.actionsHtml + '</div>';
    }

    // Wrap pills in a container for flex layout (only if at least one pill exists)
    if (opts.sidePill || opts.sidePill2) {
      html += '<div class="' + cp + 'hero-pills">';
    }

    // Optional side pill (home base, scan radius, etc.)
    if (opts.sidePill) {
      var pillId = opts.sidePill.id ? ' id="' + opts.sidePill.id + '"' : '';
      var pillExtra = opts.sidePill.className ? ' ' + opts.sidePill.className : '';
      html += '<div class="' + cp + 'hero-pill' + pillExtra + '"' + pillId + ' role="button" tabindex="0" aria-label="' + _esc(opts.sidePill.label || '') + '">' +
        '<div class="' + cp + 'hero-pill-label">' + (opts.sidePill.label || '') + '</div>' +
        '<b class="' + cp + 'hero-pill-val">' + _esc(String(opts.sidePill.value || '')) + '</b>' +
      '</div>';
    }

    // Optional second side pill
    if (opts.sidePill2) {
      var pill2Id = opts.sidePill2.id ? ' id="' + opts.sidePill2.id + '"' : '';
      var pill2Extra = opts.sidePill2.className ? ' ' + opts.sidePill2.className : '';
      html += '<div class="' + cp + 'hero-pill' + pill2Extra + '"' + pill2Id + ' role="button" tabindex="0" aria-label="' + _esc(opts.sidePill2.label || '') + '">' +
        '<div class="' + cp + 'hero-pill-label">' + (opts.sidePill2.label || '') + '</div>' +
        '<b class="' + cp + 'hero-pill-val">' + _esc(String(opts.sidePill2.value || '')) + '</b>' +
      '</div>';
    }

    if (opts.sidePill || opts.sidePill2) {
      html += '</div>'; // .hero-pills
    }

    // Optional sync badge
    if (opts.syncBadge) {
      html += '<div class="' + cp + 'sync-badge" id="' + (opts.syncBadge.id || '') + '" title="' + (opts.syncBadge.title || 'Sync status') + '">' +
        '<span class="' + cp + 'sync-badge-inner">' + (opts.syncBadge.icon || '☁️') + '</span>' +
      '</div>';
    }

    html += '</div>'; // .hero
    return html;
  }

  // ───────────────────────────────────────────────────────────────────
  // buildPanelToolbar — shared toolbar (select-all + search + sort seg)
  //
  // @param {object} opts
  //   opts.selectAllId     — ID for the select-all checkbox
  //   opts.selectAllLabel  — label text (default "Select all")
  //   opts.searchId        — ID for the search input
  //   opts.searchPlaceholder — placeholder text
  //   opts.sortOptions     — [{ value, label, icon }] for the sort seg
  //   opts.sortActive      — currently active sort value
  //   opts.sortSegClass    — CSS class for the sort segmented control
  //   opts.extraRightHtml  — optional extra HTML to append after sort seg
  //   opts.classPrefix     — CSS class prefix
  // @returns {string} HTML string
  // ───────────────────────────────────────────────────────────────────
  function buildPanelToolbar(opts) {
    if (!opts) return '';
    var px = opts.classPrefix || '';
    var cp = px ? px + '-' : '';

    var html = '<div class="' + cp + 'toolbar">';

    // Select-all checkbox
    if (opts.selectAllId) {
      html += '<label class="panel-select-all-wrap" for="' + opts.selectAllId + '">' +
        '<input type="checkbox" id="' + opts.selectAllId + '">' +
        '<span id="' + opts.selectAllId + '-label">' + (opts.selectAllLabel || 'Select all') + '</span>' +
      '</label>';
    }

    // Search input
    if (opts.searchId) {
      html += '<div class="' + cp + 'search-wrap">' +
        '<span class="' + cp + 'search-ico" aria-hidden="true">🔍</span>' +
        '<input class="search-input-canonical" type="text" id="' + opts.searchId + '" placeholder="' + _esc(opts.searchPlaceholder || 'Search…') + '" aria-label="' + _esc(opts.searchPlaceholder || 'Search') + '">' +
        '<button type="button" class="' + cp + 'search-clear" id="' + opts.searchId + '-clear" aria-label="' + _esc(t('common.clearSearch', 'Clear search')) + '" style="display:none">✕</button>' +
      '</div>';
    }

    // Sort segmented control
    if (opts.sortOptions && opts.sortOptions.length) {
      var activeSort = opts.sortActive || (opts.sortOptions[0] ? opts.sortOptions[0].value : '');
      html += '<div class="' + (opts.sortSegClass || (cp + 'sort-seg')) + '" role="group" aria-label="' + _esc(t('common.sortOrder', 'Sort order')) + '">';
      for (var so = 0; so < opts.sortOptions.length; so++) {
        var opt = opts.sortOptions[so];
        var isActive = activeSort === opt.value;
        html += '<button class="' + cp + 'sort-seg-btn' + (isActive ? ' active' : '') + '" data-sort="' + opt.value + '" type="button" aria-pressed="' + (isActive ? 'true' : 'false') + '">' +
          (opt.icon ? opt.icon + ' ' : '') + _esc(opt.label) +
        '</button>';
      }
      html += '</div>';
    }

    // Extra right-aligned content
    if (opts.extraRightHtml) {
      html += opts.extraRightHtml;
    }

    html += '</div>'; // .toolbar
    return html;
  }

  // ───────────────────────────────────────────────────────────────────
  // buildCatChips — shared category filter chips
  //
  // @param {object} opts
  //   opts.categories     — [{ id, emoji, label, count }]
  //   opts.activeId       — currently active category id
  //   opts.classPrefix    — CSS class prefix
  //   opts.showEmpty      — if true, show cats with count=0
  // @returns {string} HTML string
  // ───────────────────────────────────────────────────────────────────
  function buildCatChips(opts) {
    if (!opts) return '';
    var px = opts.classPrefix || '';
    var cp = px ? px + '-' : '';
    var activeId = opts.activeId || 'all';

    var html = '<div class="' + cp + 'cat-chips" role="group" aria-label="' + _esc(t('common.categoryFilter', 'Category filter')) + '">' +
      '<button class="' + cp + 'cat-chip' + (activeId === 'all' ? ' active' : '') + '" data-cat="all" type="button">' + _esc(t('common.all', 'All')) +
        (opts.total != null ? ' (' + opts.total + ')' : '') +
      '</button>';

    if (opts.categories) {
      for (var ci = 0; ci < opts.categories.length; ci++) {
        var cat = opts.categories[ci];
        if (!opts.showEmpty && cat.count === 0 && activeId !== cat.id) continue;
        html += '<button class="' + cp + 'cat-chip' + (activeId === cat.id ? ' active' : '') + '" data-cat="' + cat.id + '" type="button">' +
          (cat.emoji ? cat.emoji + ' ' : '') + _esc(cat.label) +
          (cat.count != null ? ' (' + cat.count + ')' : '') +
        '</button>';
      }
    }

    html += '</div>';
    return html;
  }

  // ───────────────────────────────────────────────────────────────────
  // buildBulkBar — shared sticky bulk-action bar
  //
  // @param {string} countId    — ID for the count span
  // @param {string} actionsHtml — HTML for action buttons/selects
  // @param {string} [leadHtml] — optional control rendered beside the count
  //   (select-all). Omit to keep the legacy count + actions shape.
  // @returns {string} HTML string
  // ───────────────────────────────────────────────────────────────────
  function buildBulkBar(countId, actionsHtml, leadHtml) {
    var countHtml = '<span class="panel-bulk-count"><span class="n" id="' + (countId || 'bulk-count') + '">0</span> selected</span>';
    return '<div class="panel-bulk-bar" id="' + (countId || '') + '-bar">' +
      // A lead control (e.g. select-all) belongs beside the count, not among
      // the action buttons — it drives the selection, it is not an action.
      (leadHtml ? '<div class="panel-bulk-lead">' + countHtml + leadHtml + '</div>' : countHtml) +
      (actionsHtml ? '<div class="panel-bulk-actions">' + actionsHtml + '</div>' : '') +
    '</div>';
  }

  // ───────────────────────────────────────────────────────────────────
  // buildEmptyState — shared empty state
  //
  // @param {object} opts
  //   opts.icon        — emoji icon
  //   opts.title       — heading text
  //   opts.desc        — description paragraph
  //   opts.actionHtml  — optional CTA button HTML
  //   opts.id          — optional container ID
  // @returns {string} HTML string
  // ───────────────────────────────────────────────────────────────────
  function buildEmptyState(opts) {
    if (!opts) return '';
    return '<div class="panel-empty"' + (opts.id ? ' id="' + opts.id + '"' : '') + '>' +
      '<div class="panel-empty-ico">' + (opts.icon || '📋') + '</div>' +
      '<h3 class="panel-empty-title">' + (opts.title || '') + '</h3>' +
      (opts.desc ? '<p class="panel-empty-desc">' + _esc(opts.desc) + '</p>' : '') +
      (opts.actionHtml ? opts.actionHtml : '') +
    '</div>';
  }

  // ───────────────────────────────────────────────────────────────────
  // buildCardWrapper — shared grid card with hero image, badges, checkbox
  //
  // @param {object} opts
  //   opts.idx            — index in the data array
  //   opts.itemId         — unique id for the data item
  //   opts.category       — category string
  //   opts.imageUrl       — image URL or empty
  //   opts.fallbackEmoji  — emoji when no image
  //   opts.distance       — distance in km or null
  //   opts.topBadgesHtml  — extra badges HTML (e.g. rating)
  //   opts.bodyHtml       — card body HTML (name, desc, notes)
  //   opts.footerHtml     — card footer HTML (action buttons)
  //   opts.showCheckbox   — if true, show checkbox overlay
  //   opts.chkClass       — checkbox class (e.g. "fav-v2-card-chk")
  //   opts.cardClass      — additional card class (e.g. "fav-v2-card")
  //   opts.cardItemClass  — item selector class (e.g. "fav-v2-card-item")
  //   opts.extraAttrs     — any extra data- attrs as a string
  // @returns {string} HTML string
  // ───────────────────────────────────────────────────────────────────
  function buildCardWrapper(opts) {
    if (!opts) return '';
    var hasImg = opts.imageUrl && opts.imageUrl.indexOf('http') === 0;
    var cardCls = 'panel-card' + (opts.cardClass ? ' ' + opts.cardClass : '');
    var itemCls = opts.cardItemClass || 'card-item-clickable';
    var chkCls = opts.chkClass || 'card-chk';

    var imgHtml;
    if (hasImg) {
      imgHtml = '<div class="panel-card-hero" style="background-image:url(\'' + _escUrl(opts.imageUrl) + '\')">';
    } else {
      imgHtml = '<div class="panel-card-hero panel-card-hero-fallback">' + (opts.fallbackEmoji || '📍') + '</div>';
    }

    // Category badge (left) — localized via the canonical category helper
    // so Discovery/Favourites cards read the correct language (user request:
    // Discovery full panel fully translated).
    if (opts.category) {
      var _catIco = opts.fallbackEmoji ? opts.fallbackEmoji + ' ' : '';
      imgHtml += '<div class="panel-card-badge panel-card-badge--cat">' + _catIco + _esc(categoryLabel(opts.category)) + '</div>';
    }

    // Distance badge (right)
    if (opts.distance != null) {
      imgHtml += '<div class="panel-card-badge panel-card-badge--dist">📍 ' + opts.distance + ' km</div>';
    }

    // Extra badges
    if (opts.topBadgesHtml) {
      imgHtml += opts.topBadgesHtml;
    }

    imgHtml += '</div>'; // .panel-card-hero

    // Checkbox overlay
    var chkHtml = '';
    if (opts.showCheckbox) {
      chkHtml = '<div class="' + chkCls + '" data-chk-id="' + (opts.itemId || '') + '">' +
        '<span class="box">✓</span>' +
        '<input type="checkbox" aria-label="' + _esc(t('common.selectItem', 'Select item')) + '">' +
      '</div>';
    }

    var attrs = ' data-idx="' + opts.idx + '" data-cat="' + (opts.category || '') + '" data-id="' + (opts.itemId || '') + '"';
    if (opts.extraAttrs) attrs += ' ' + opts.extraAttrs;

    return '<div class="' + cardCls + ' ' + itemCls + (opts.showCheckbox ? ' has-cb' : '') + '"' + attrs + ' tabindex="0" role="button" aria-label="' + _esc(t('common.viewItem', 'View item')) + '">' +
      chkHtml +
      imgHtml +
      (opts.bodyHtml || '') +
      (opts.footerHtml || '') +
    '</div>';
  }

  // ───────────────────────────────────────────────────────────────────
  // buildTableRow — shared table row for list/table view
  //
  // @param {object} opts
  //   opts.idx            — index in the data array
  //   opts.itemId         — unique id for the data item
  //   opts.category       — category string
  //   opts.imageUrl       — image URL or empty
  //   opts.fallbackEmoji  — emoji when no image
  //   opts.distance       — distance in km or null
  //   opts.cells          — [{ html, className, style }] for td content
  //   opts.showCheckbox   — if true, show checkbox in first cell
  //   opts.chkClass       — checkbox wrapper class
  //   opts.itemClass      — item row class (e.g. "fav-v2-card-item")
  //   opts.extraAttrs     — extra data- attrs string
  //   opts.groupRow       — if true, render as a category group header row
  //   opts.groupLabel     — label for group row
  //   opts.groupCount     — count for group row
  //   opts.groupColspan   — colspan for group row
  // @returns {string} HTML string
  // ───────────────────────────────────────────────────────────────────
  function buildTableRow(opts) {
    if (!opts) return '';

    // Group header row (for category grouping)
    if (opts.groupRow) {
      return '<tr class="' + (opts.itemClass || '') + '-group-row">' +
        '<td colspan="' + (opts.groupColspan || 4) + '">' +
          (opts.fallbackEmoji ? '<span aria-hidden="true">' + opts.fallbackEmoji + '</span> ' : '') +
          _esc(opts.groupLabel || '') +
          (opts.groupCount != null ? '<span class="table-group-count">' + opts.groupCount + '</span>' : '') +
        '</td>' +
      '</tr>';
    }

    var px = opts.classPrefix || '';
    var cp = px ? px + '-' : '';
    var chkCls = opts.chkClass || (cp + 'card-chk');
    var itemCls = opts.itemClass || (cp + 'card-item');
    var hasImg = opts.imageUrl && opts.imageUrl.indexOf('http') === 0;

    var attrs = ' data-idx="' + opts.idx + '" data-cat="' + (opts.category || '') + '" data-id="' + (opts.itemId || '') + '"';
    if (opts.extraAttrs) attrs += ' ' + opts.extraAttrs;

    var html = '<tr class="' + itemCls + '"' + attrs + '>';

    // Checkbox cell
    if (opts.showCheckbox) {
      html += '<td class="' + cp + 'row-cb"><div class="' + chkCls + '" data-chk-id="' + (opts.itemId || '') + '">' +
        '<span class="box">✓</span><input type="checkbox" aria-label="' + _esc(t('common.selectItem', 'Select item')) + '">' +
      '</div></td>';
    }

    // Thumbnail + name cell (first data cell)
    var thumbClass = hasImg ? (cp + 'table-thumb') : (cp + 'table-thumb ' + cp + 'table-thumb-fallback');
    var thumbStyle = hasImg ? ' style="background-image:url(\'' + _escUrl(opts.imageUrl) + '\')"' : '';
    var thumbContent = hasImg ? '' : (opts.fallbackEmoji || '📍');

    html += '<td><div class="' + cp + 'table-cell">' +
      '<span class="' + thumbClass + '"' + thumbStyle + '>' + thumbContent + '</span>' +
      '<div>' + (opts.cells && opts.cells[0] ? opts.cells[0].html : '') + '</div>' +
    '</div></td>';

    // Remaining cells
    if (opts.cells) {
      for (var ci = 1; ci < opts.cells.length; ci++) {
        var cell = opts.cells[ci];
        html += '<td' + (cell.className ? ' class="' + cell.className + '"' : '') + (cell.style ? ' style="' + cell.style + '"' : '') + '>' +
          cell.html +
        '</td>';
      }
    }

    html += '</tr>';
    return html;
  }

  // ───────────────────────────────────────────────────────────────────
  // buildEditFormLayout — shared 2-step edit form (locate → details)
  //
  // @param {object} opts
  //   opts.isNew              — true for "Add", false for "Edit"
  //   opts.titleText          — form title
  //   opts.subText            — form subtitle/description
  //   opts.previewStyle       — inline style for the location preview
  //   opts.previewEmoji       — emoji shown in preview when no image
  //   opts.alreadyValidated   — if true, step 2 starts revealed
  //   opts.categoryLabel      — label for preview badge
  //   opts.hasImage           — if true, preview uses bg image
  //   opts.step1Html          — HTML for step 1 (name, lat, lon fields + validate btn)
  //   opts.step2Html          — HTML for step 2 (category, image, wiki, desc, notes fields)
  //   opts.actionButtonsHtml  — HTML for save/clear/delete buttons
  //   opts.previewClassExtra  — extra classes for .panel-loc-preview
  // @returns {string} HTML string
  // ───────────────────────────────────────────────────────────────────
  function buildEditFormLayout(opts) {
    if (!opts) return '';
    var alreadyValidated = opts.alreadyValidated === true;
    var hasImage = opts.hasImage === true;

    var previewExtra = '';
    if (alreadyValidated) previewExtra += ' panel-loc-preview-validated';
    if (hasImage) previewExtra += ' panel-loc-preview-img';

    var formClass = 'panel-edit-form';
    if (opts.formClassExtra) formClass += ' ' + opts.formClassExtra;

    var html = '<div class="' + formClass + '">';
    if (opts.hideHeader !== true) {
      html += '<div class="panel-edit-header" id="panel-edit-title">' + _esc(opts.titleText || '') + '</div>' +
        '<div class="panel-edit-sub">' + (opts.subText || '') + '</div>';
    }
    html += '<div class="panel-loc-preview' + previewExtra + '" id="panel-loc-preview" style="' + (opts.previewStyle || '') + '">' +
        '<span>' + (hasImage ? '' : (opts.previewEmoji || '📍')) + '</span>' +
        '<span class="panel-loc-check" aria-hidden="true">✓</span>' +
        '<div class="panel-loc-badge">' + (alreadyValidated ? _esc(opts.categoryLabel || 'Validated') : 'Unverified') + '</div>' +
      '</div>';

    // Step 1: Locate
    html += '<div class="panel-step-1">' +
      (opts.step1Html || '') +
    '</div>';

    // Step 2: Details (hidden until validated)
    var step2Hint = (typeof opts.step2HintHtml === 'string')
      ? opts.step2HintHtml
      : '<p class="panel-step-2-hint">Location confirmed — add the details below.</p>';
    html += '<div class="panel-step-2' + (alreadyValidated ? ' revealed' : '') + '" id="panel-step-2">' +
      step2Hint +
      (opts.step2Html || '') +
      '<div class="panel-edit-actions">' +
        (opts.actionButtonsHtml || '') +
      '</div>' +
    '</div>';

    html += '</div>'; // .panel-edit-form
    return html;
  }

  // ═════════════════════════════════════════════════════════════════════
  // ── NEW: Canonical wiring helpers
  // ═════════════════════════════════════════════════════════════════════

  // ───────────────────────────────────────────────────────────────────
  // wireSearch — canonical search filtering
  //
  // @param {Element} container    — panel container
  // @param {string} searchInputId — ID of the search input
  // @param {string} itemSelector  — CSS selector for filterable items
  // @param {function} getSearchText — function(el) returning text to match
  // ───────────────────────────────────────────────────────────────────
  function wireSearch(container, searchInputId, itemSelector, getSearchText) {
    if (!container) return;
    var input = container.querySelector('#' + searchInputId);
    var clearBtn = input ? container.querySelector('#' + searchInputId + '-clear') : null;
    if (!input) return;
    if (!getSearchText) {
      getSearchText = function (el) { return el.textContent || ''; };
    }

    function filter() {
      // Accent- and case-insensitive (see `foldSearch`): "penon" finds
      // "Peñón" and "moCHila de dia" finds "Mochila de día".
      var q = foldSearch(input.value);
      // Show/hide clear button
      if (clearBtn) { clearBtn.style.display = q ? '' : 'none'; }
      var items = container.querySelectorAll(itemSelector);
      for (var i = 0; i < items.length; i++) {
        var txt = foldSearch(getSearchText(items[i]));
        items[i].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
      }
    }

    input.addEventListener('input', filter);
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        input.value = '';
        filter();
        input.focus();
      });
    }
  }

  // ───────────────────────────────────────────────────────────────────
  // wireCatChips — canonical category chip filtering
  //
  // @param {Element} container  — panel container
  // @param {string} chipSelector — CSS selector for chip buttons (e.g. ".fav-v2-cat-chip")
  // @param {string} itemSelector — CSS selector for filterable items
  // @param {string} catAttr      — data attr on items for category (default "data-cat")
  // @param {function} onFilter   — optional callback(catId) after filtering
  // ───────────────────────────────────────────────────────────────────
  function wireCatChips(container, chipSelector, itemSelector, catAttr, onFilter) {
    if (!container) return;
    var chips = container.querySelectorAll(chipSelector);
    if (!chips.length) return;
    var attr = catAttr || 'data-cat';

    for (var ci = 0; ci < chips.length; ci++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          for (var j = 0; j < chips.length; j++) { chips[j].classList.remove('active'); }
          btn.classList.add('active');

          var cat = btn.getAttribute('data-cat');
          var items = container.querySelectorAll(itemSelector);
          for (var ii = 0; ii < items.length; ii++) {
            var itemCat = items[ii].getAttribute(attr);
            items[ii].style.display = (cat === 'all' || itemCat === cat) ? '' : 'none';
          }
          if (typeof onFilter === 'function') onFilter(cat);
        });
      })(chips[ci]);
    }
  }

  // ───────────────────────────────────────────────────────────────────
  // wireSelectAll — canonical select-all checkbox wiring
  //
  // @param {Element} container     — panel container
  // @param {string} checkboxId     — ID of the select-all checkbox
  // @param {string} chkClass       — class of item checkboxes (e.g. "fav-v2-card-chk")
  // @param {function} itemSelectorFn — function(container) returning NodeList of items or null for auto
  // @param {function} onUpdate     — callback(selectedCount, selectedIds[])
  // ───────────────────────────────────────────────────────────────────
  function wireSelectAll(container, checkboxId, chkClass, itemSelectorFn, onUpdate) {
    if (!container) return;
    var selectAllCb = container.querySelector('#' + checkboxId);
    if (!selectAllCb) return;

    function _getChkEls() {
      // Try the provided function first, then auto-detect from .has-cb items
      if (typeof itemSelectorFn === 'function') {
        var items = itemSelectorFn(container);
        if (items && items.length) {
          var results = [];
          for (var i = 0; i < items.length; i++) {
            var chk = items[i].querySelector('.' + chkClass);
            if (chk) results.push(chk);
          }
          return results;
        }
      }
      // Auto-detect from all elements with the chk class
      return container.querySelectorAll('.' + chkClass);
    }

    function _updateBulkUI() {
      var chks = _getChkEls();
      var selectedIds = [];
      var count = 0;
      for (var i = 0; i < chks.length; i++) {
        if (chks[i].classList.contains('checked')) {
          count++;
          selectedIds.push(chks[i].getAttribute('data-chk-id'));
        }
      }
      // Update select-all state
      var total = chks.length;
      if (count === 0) {
        selectAllCb.checked = false;
        selectAllCb.indeterminate = false;
      } else if (count === total) {
        selectAllCb.checked = true;
        selectAllCb.indeterminate = false;
      } else {
        selectAllCb.checked = false;
        selectAllCb.indeterminate = true;
      }
      if (typeof onUpdate === 'function') onUpdate(count, selectedIds);
    }

    // Select-all toggle
    if (selectAllCb.getAttribute('data-wsa-wired') !== '1') {
      selectAllCb.addEventListener('change', function () {
        var chks = _getChkEls();
        for (var i = 0; i < chks.length; i++) {
          if (selectAllCb.checked) {
            chks[i].classList.add('checked');
          } else {
            chks[i].classList.remove('checked');
          }
        }
        _updateBulkUI();
      });
      selectAllCb.setAttribute('data-wsa-wired', '1');
    }

    // Individual checkbox clicks (delegate once per container+class)
    var wireKey = 'data-wsa-wired-' + String(chkClass || 'chk').replace(/[^a-zA-Z0-9_-]/g, '_');
    if (container.getAttribute(wireKey) !== '1') {
      container.addEventListener('click', function (ev) {
        var chk = ev.target && ev.target.closest ? ev.target.closest('.' + chkClass) : null;
        if (!chk || !container.contains(chk)) return;
        ev.stopPropagation();
        chk.classList.toggle('checked');
        _updateBulkUI();
      });

      // Also handle Enter/Space on checkbox wrappers for keyboard a11y
      container.addEventListener('keydown', function (ev) {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        var chk = ev.target && ev.target.closest ? ev.target.closest('.' + chkClass) : null;
        if (!chk || !container.contains(chk)) return;
        ev.preventDefault();
        ev.stopPropagation();
        chk.classList.toggle('checked');
        _updateBulkUI();
      });
      container.setAttribute(wireKey, '1');
    }

    // Initial UI update
    _updateBulkUI();
  }

  // ───────────────────────────────────────────────────────────────────
  // wireCardClicks — canonical card-click → detail subpanel wiring
  //
  // @param {Element} container    — panel container
  // @param {string} itemSelector  — CSS selector for clickable items
  // @param {string} buttonSelector — CSS selector for buttons that should NOT trigger click
  // @param {function} onClick     — callback(itemEl, idx) on card click
  // ───────────────────────────────────────────────────────────────────
  function wireCardClicks(container, itemSelector, buttonSelector, onClick) {
    if (!container || typeof onClick !== 'function') return;
    var items = container.querySelectorAll(itemSelector);
    var btnSel = buttonSelector || 'button, a, input, select, label, [role="button"]';

    for (var ii = 0; ii < items.length; ii++) {
      (function (item) {
        item.addEventListener('click', function (ev) {
          // Don't fire if user clicked a button/link/input inside the card
          if (ev.target && ev.target.closest(btnSel)) return;
          var idx = parseInt(item.getAttribute('data-idx'), 10);
          onClick(item, isNaN(idx) ? -1 : idx);
        });

        // Keyboard: Enter or Space on the card
        item.addEventListener('keydown', function (ev) {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          // Don't fire if focus is on a button/link/input
          if (ev.target && ev.target.closest(btnSel)) return;
          ev.preventDefault();
          var idx = parseInt(item.getAttribute('data-idx'), 10);
          onClick(item, isNaN(idx) ? -1 : idx);
        });
      })(items[ii]);
    }
  }

  // ───────────────────────────────────────────────────────────────────
  // wireSortSeg — canonical sort segmented control wiring
  //
  // @param {Element} container — panel container
  // @param {string} segSelector — CSS selector for sort buttons (e.g. ".fav-v2-sort-seg-btn")
  // @param {function} onChange — callback(sortValue)
  // ───────────────────────────────────────────────────────────────────
  function wireSortSeg(container, segSelector, onChange) {
    if (!container || typeof onChange !== 'function') return;
    var btns = container.querySelectorAll(segSelector);
    for (var bi = 0; bi < btns.length; bi++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          for (var j = 0; j < btns.length; j++) {
            btns[j].classList.remove('active');
            btns[j].setAttribute('aria-pressed', 'false');
          }
          btn.classList.add('active');
          btn.setAttribute('aria-pressed', 'true');
          onChange(btn.getAttribute('data-sort'));
        });
      })(btns[bi]);
    }
  }

  // ───────────────────────────────────────────────────────────────────
  // buildDetailLayout — shared detail subpanel skeleton (legacy/simple)
  // ───────────────────────────────────────────────────────────────────
  function buildDetailLayout(opts) {
    if (!opts) return '';
    var px = opts.classPrefix || '';
    var cp = px ? px + '-' : '';

    var html = '<div class="' + cp + 'detail">' +
      '<div class="' + cp + 'detail-header">' +
        '<div class="' + cp + 'detail-ico">' + (opts.icon || '📍') + '</div>' +
        '<div>' +
          '<div class="' + cp + 'detail-title">' + _esc(opts.title || '') + '</div>' +
          (opts.subtitleHtml || '') +
        '</div>' +
      '</div>' +
      (opts.statsHtml || '') +
      (opts.descHtml || '') +
      (opts.metaHtml ? '<div class="' + cp + 'detail-notes">' + opts.metaHtml + '</div>' : '') +
      (opts.extraHtml || '') +
      (opts.actionsHtml ? '<div class="' + cp + 'detail-actions"><div class="' + cp + 'detail-actions-primary">' + opts.actionsHtml + '</div></div>' : '') +
    '</div>';
    return html;
  }

  // ───────────────────────────────────────────────────────────────────
  // buildLocationDetail — canonical location details view (insp subpanel)
  //
  // Renders the polished, reusable location detail body used in inspector
  // subpanels. Callers supply place data + action/menu HTML; map preview
  // host wiring remains caller-owned (private Leaflet instance lifecycle).
  //
  // @param {object} opts
  //   opts.name, opts.icon, opts.categoryLabel
  //   opts.heroHtml         — prebuilt hero/preview block HTML (optional)
  //   opts.stats            — [{value,label,valueClass?,title?}] (optional)
  //   opts.mapPreviewHtml   — inner host HTML for map canvas (optional)
  //   opts.mapPreviewId     — wrapper id (default: fav-detail-map-preview)
  //   opts.mapAriaLabel     — aria-label for map preview button
  //   opts.mapHintHtml      — overlay hint HTML (optional)
  //   opts.wikipediaUrl     — external link URL (optional)
  //   opts.wikipediaLabel   — visible link text
  //   opts.description      — plain text description (escaped)
  //   opts.notes            — plain text notes (escaped)
  //   opts.notesLabel       — label for notes (default: Notes)
  //   opts.notesEmpty       — fallback when no notes
  //   opts.actionsHtml      — sticky actions HTML (already built)
  //   opts.className        — root extra class (optional)
  // @returns {string} HTML string
  // ───────────────────────────────────────────────────────────────────
  function buildLocationDetail(opts) {
    opts = opts || {};
    var name = String(opts.name || '');
    // `icon: ''` is a real value: a caller whose hero already shows the place
    // (a photo) suppresses the header icon so the same marker is not printed
    // twice. Only an ABSENT icon falls back to the pin.
    var icon = (opts.icon == null) ? '📍' : String(opts.icon);
    var catLabel = String(opts.categoryLabel || opts.subtitle || '');
    var rootCls = 'fav-v2-detail location-detail' + (opts.className ? ' ' + opts.className : '');

    var heroHtml = opts.heroHtml || '';
    var stats = Array.isArray(opts.stats) ? opts.stats : [];
    var statsHtml = '';
    if (stats.length) {
      statsHtml = '<div class="fav-v2-detail-stats location-detail-stats">';
      for (var si = 0; si < stats.length; si++) {
        var st = stats[si] || {};
        var vCls = 'fav-v2-detail-stat-v' + (st.valueClass ? ' ' + st.valueClass : '');
        statsHtml += '<div class="fav-v2-detail-stat location-detail-stat">' +
          '<div class="' + vCls + '"' + (st.title ? ' title="' + _esc(st.title) + '"' : '') + '>' + (st.valueHtml != null ? String(st.valueHtml) : _esc(st.value != null ? st.value : '—')) + '</div>' +
          '<div class="fav-v2-detail-stat-l">' + _esc(st.label || '') + '</div>' +
        '</div>';
      }
      statsHtml += '</div>';
    }

    var mapHtml = '';
    if (opts.mapPreviewHtml != null) {
      var mapId = opts.mapPreviewId || 'fav-detail-map-preview';
      var mapAria = opts.mapAriaLabel || ('Open on map: ' + name);
      mapHtml = '<div class="fav-v2-detail-map-preview location-detail-map-preview" id="' + _esc(mapId) + '" role="button" tabindex="0" aria-label="' + _esc(mapAria) + '">' +
        String(opts.mapPreviewHtml || '') +
        '<div class="fav-v2-detail-map-overlay">' +
          (opts.mapHintHtml != null ? String(opts.mapHintHtml) : '<span class="fav-v2-detail-map-preview-hint" style="display:inline-flex;align-items:center;gap:6px;"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" style="flex:0 0 auto"><path d="M9 3 3 5.5v15L9 18l6 3 6-2.5v-15L15 6 9 3z"></path><path d="M9 3v15"></path><path d="M15 6v15"></path></svg><span>' + _esc(opts.mapHintLabel || 'Open on map') + '</span><span aria-hidden="true">→</span></span>') +
        '</div>' +
      '</div>';
    }

    var wikiHtml = '';
    if (opts.wikipediaUrl && String(opts.wikipediaUrl).indexOf('http') === 0) {
      var wLabel = opts.wikipediaLabel || ('Wikipedia: ' + name);
      wikiHtml = '<a href="' + _esc(opts.wikipediaUrl) + '" target="_blank" rel="noopener noreferrer" class="fav-v2-detail-wiki-link location-detail-wiki-link" style="display:inline-flex;align-items:center;gap:6px;"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" style="flex:0 0 auto"><path d="M2 4.5A2.5 2.5 0 0 1 4.5 2H11v20H4.5A2.5 2.5 0 0 0 2 24.5V4.5Z"></path><path d="M22 4.5A2.5 2.5 0 0 0 19.5 2H13v20h6.5a2.5 2.5 0 0 1 2.5 2.5V4.5Z"></path></svg><span>' + _esc(wLabel) + '</span></a>';
    }

    var descHtml = '';
    if (opts.descriptionHtml != null) {
      descHtml = String(opts.descriptionHtml);
    } else if (opts.description) {
      descHtml = '<div class="fav-v2-detail-description location-detail-description"><p>' + _esc(opts.description) + '</p></div>';
    }

    var notesLabel = opts.notesLabel || 'Notes';
    var notesVal = opts.notes != null && String(opts.notes).trim() ? String(opts.notes) : (opts.notesEmpty || 'No additional notes.');
    var notesHtml = '<div class="fav-v2-detail-notes location-detail-notes"><p><strong>' + _esc(notesLabel) + ':</strong> ' + _esc(notesVal) + '</p></div>';
    var extraHtml = opts.extraHtml != null ? String(opts.extraHtml) : '';

    var actionsHtml = opts.actionsHtml ? '<div class="fav-v2-detail-actions location-detail-actions">' + String(opts.actionsHtml) + '</div>' : '';

    return '<div class="' + rootCls + '">' +
      heroHtml +
      '<div class="fav-v2-detail-header location-detail-header">' +
        (icon ? '<div class="fav-v2-detail-ico location-detail-ico">' + icon + '</div>' : '') +
        '<div class="location-detail-header-text">' +
          '<div class="fav-v2-detail-title location-detail-title">' + _esc(name) + '</div>' +
          (catLabel ? '<div class="fav-v2-detail-loc location-detail-sub" style="display:inline-flex;align-items:center;gap:6px;"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" style="flex:0 0 auto"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"></path><circle cx="12" cy="10" r="3"></circle></svg><span>' + _esc(catLabel) + '</span></div>' : '') +
        '</div>' +
      '</div>' +
      statsHtml +
      extraHtml +
      mapHtml +
      wikiHtml +
      descHtml +
      notesHtml +
      actionsHtml +
    '</div>';
  }

  // ───────────────────────────────────────────────────────────────────
  // wireEditFormActions — shared edit form button wiring
  //
  // @param {Element} container — edit form container element
  // @param {object} opts
  //   opts.saveBtnId     — ID of the save button
  //   opts.clearBtnId    — ID of the clear button
  //   opts.deleteBtnId   — ID of the delete button (optional)
  //   opts.validateBtnId — ID of the validate button (optional)
  //   opts.onSave(el)    — called when save clicked
  //   opts.onClear(el)   — called when clear clicked
  //   opts.onDelete(el)  — called when delete clicked
  //   opts.onValidate(el)— called when validate clicked
  // ───────────────────────────────────────────────────────────────────
  function wireEditFormActions(container, opts) {
    if (!container || !opts) return;

    if (opts.saveBtnId) {
      var saveBtn = container.querySelector('#' + opts.saveBtnId);
      if (saveBtn && typeof opts.onSave === 'function') {
        saveBtn.addEventListener('click', function () { opts.onSave(saveBtn); });
      }
    }

    if (opts.clearBtnId) {
      var clearBtn = container.querySelector('#' + opts.clearBtnId);
      if (clearBtn && typeof opts.onClear === 'function') {
        clearBtn.addEventListener('click', function () { opts.onClear(clearBtn); });
      }
    }

    if (opts.deleteBtnId) {
      var deleteBtn = container.querySelector('#' + opts.deleteBtnId);
      if (deleteBtn && typeof opts.onDelete === 'function') {
        deleteBtn.addEventListener('click', function () { opts.onDelete(deleteBtn); });
      }
    }

    if (opts.validateBtnId) {
      var validateBtn = container.querySelector('#' + opts.validateBtnId);
      if (validateBtn && typeof opts.onValidate === 'function') {
        validateBtn.addEventListener('click', function () { opts.onValidate(validateBtn); });
      }
    }
  }

  // ═════════════════════════════════════════════════════════════════════
  // PR-TF.23 unit helpers
  // ═════════════════════════════════════════════════════════════════════
  // Trip distance is stored in km and elevation in metres throughout
  // (canonical display units). These delegate to window.Units when available
  // and fall back to the historic metre-system strings otherwise.
  function _fmtUnitDist(km) {
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
      return window.Units.formatDistance(km, { inKm: true });
    }
    return Math.round(km).toLocaleString() + ' km';
  }
  function _fmtUnitElev(metres) {
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatElevation === 'function') {
      return window.Units.formatElevation(metres);
    }
    return Math.round(metres).toLocaleString() + ' m';
  }

  // ═════════════════════════════════════════════════════════════════════
  // i18n helpers
  // ═════════════════════════════════════════════════════════════════════

  /** Translate a key with fallback. Wraps window.globalT when available. */
  function t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
    return fallback || key;
  }

  /** Walk [data-i18n] elements in a container and resolve translations. */
  function applyI18n(container) {
    if (!container) return;
    if (typeof window !== 'undefined' && typeof window.globalReapplyI18n === 'function') {
      // Use the global walker when available
      window.globalReapplyI18n();
      return;
    }
    // Fallback: walk just this container
    var els = container.querySelectorAll('[data-i18n]');
    for (var ei = 0; ei < els.length; ei++) {
      var el = els[ei];
      var key = el.getAttribute('data-i18n');
      if (key) {
        var val = t(key, el.textContent);
        if (val !== key) el.textContent = val;
      }
    }
  }

  /** Localized label for a location category (Peak, Trail, Lake …).
   *  Categories are fixed enum values in user data (and the single source
   *  of truth above), so we translate them by key and fall back to the raw
   *  category when the dict has no entry for a given locale/name. This is
   *  the canonical place every panel (Favourites, Discovery, shared card
   *  badges) should use to surface a category name. */
  function categoryLabel(cat) {
    if (!cat) return '';
    // Known categories map to stable i18n keys; lowercase keys keep the
    // dict tidy and let unknown categories pass through unchanged.
    // `Other` is the RETIRED name of the generic bucket (renamed to `Location`
    // 2026-11): places saved before the rename still carry it, so it resolves
    // to the new key instead of falling through to the raw word.
    var key = 'panel.category.' + String(cat).toLowerCase().replace(/^other$/, 'location');
    var val = t(key, cat);
    // t() returns fallback when unset — safe no-op for unknown categories.
    return val && val !== key ? val : cat;
  }

  // ═════════════════════════════════════════════════════════════════════
  // Export to window
  // ═════════════════════════════════════════════════════════════════════

  // ═════════════════════════════════════════════════════════════════════
  // Location categories — single source of truth shared by Favourites,
  // Discovery, and any other location-list panel. Keep the values in sync
  // with the individual panels' legacy fallbacks.
  // ═════════════════════════════════════════════════════════════════════

  var CAT_EMOJI = {
    'Peak': '\u26f0\ufe0f', 'Lake': '\ud83c\udf0a', 'Camp': '\u26fa', 'Trail': '\ud83e\udd4e',
    'Beach': '\ud83c\udfd6\ufe0f', 'Viewpoint': '\ud83d\udd2d', 'Desert': '\ud83c\udfdc\ufe0f',
    'Landmark': '\ud83c\udfdb\ufe0f', 'Location': '\ud83d\udccd'
  };

  var CAT_HERO = {
    'Peak':      'linear-gradient(135deg, rgba(139,92,246,0.25) 0%, rgba(59,130,246,0.10) 100%)',
    'Lake':      'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(16,185,129,0.10) 100%)',
    'Camp':      'linear-gradient(135deg, rgba(16,185,129,0.25) 0%, rgba(5,150,105,0.10) 100%)',
    'Trail':     'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(251,191,36,0.10) 100%)',
    'Beach':     'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(99,102,241,0.10) 100%)',
    'Viewpoint': 'linear-gradient(135deg, rgba(99,102,241,0.25) 0%, rgba(139,92,246,0.10) 100%)',
    'Desert':    'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(239,68,68,0.10) 100%)',
    'Landmark':  'linear-gradient(135deg, rgba(148,163,184,0.25) 0%, rgba(100,116,139,0.10) 100%)',
    'Location':  'linear-gradient(135deg, rgba(100,116,139,0.25) 0%, rgba(148,163,184,0.10) 100%)'
  };

  var CAT_IMAGES = {
    Peak: [
      'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=600&h=400&fit=crop'
    ],
    Lake: [
      'https://images.unsplash.com/photo-1439066615861-d1af74d74000?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1505118380757-91f5f5632de0?w=600&h=400&fit=crop'
    ],
    Camp: [
      'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1487730116645-74489c95b41b?w=600&h=400&fit=crop'
    ],
    Trail: [
      'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1551632811-561732d1e306?w=600&h=400&fit=crop'
    ],
    Beach: [
      'https://images.unsplash.com/photo-1505118380757-91f5f5632de0?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1506929562872-bb421503ef21?w=600&h=400&fit=crop'
    ],
    Viewpoint: [
      'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?w=600&h=400&fit=crop'
    ],
    Desert: [
      'https://images.unsplash.com/photo-1509316785289-025f5b846b35?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1473580044384-7ba9967e16a0?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1547234935-80c7145ec969?w=600&h=400&fit=crop'
    ],
    Landmark: [
      'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?w=600&h=400&fit=crop'
    ],
    Location: [
      'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?w=600&h=400&fit=crop'
    ]
  };

  var SORTED_CATS = ['Peak', 'Lake', 'Camp', 'Trail', 'Beach', 'Viewpoint', 'Desert', 'Landmark', 'Location'].sort();
  var ALL_CATS = ['All'].concat(SORTED_CATS);

  // ═══════════════════════════════════════════════════════════════════
  // Shared trip-detail view (single source of truth)
  // Used by HistoryPanel (and any future
  // consumer) so every trip card opens the SAME right-panel detail.
  // Renders only the fields present on the trip object — no dummy data.
  // ═══════════════════════════════════════════════════════════════════

  var TRIP_DETAIL_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  var TRIP_DETAIL_EMOJI = {
    hike: '🥾', hiking: '🥾', walk: '🚶', walking: '🚶', run: '🏃', running: '🏃',
    cycle: '🚴', cycling: '🚴', bike: '🚴', climb: '🧗', climbing: '🧗',
    camp: '🏕️', camping: '🏕️', backpack: '🎒', backpacking: '🎒',
    paddle: '🚣', kayak: '🚣', canoe: '🛶', ski: '⛷️', snow: '❄️',
    fish: '🎣', fishing: '🎣', explore: '🧭', road: '🚗', drive: '🚗'
  };

  function _tdSvg(name) {
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    var inline = {
      svgBook: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>',
      svgRuler: icons.svgRuler || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M16 2L2 16l6 6L22 8z"></path><path d="M7.5 10.5l2 2"></path><path d="M10.5 7.5l2 2"></path><path d="M13.5 4.5l2 2"></path></svg>',
      svgClock: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>',
      svgBackpack: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6V5a3 3 0 0 1 6 0v1"></path><path d="M6 8a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"></path><path d="M9 12h6"></path><path d="M9 16h4"></path></svg>',
      svgPlay: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 5l11 7-11 7z"></path></svg>',
      svgRocket: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M14 4c3 1 5 3 6 6-2 3-5 6-9 8l-1 3-3-3 3-1c2-4 5-7 8-9z"></path><path d="M9 15l-4 4"></path><path d="M14 10h.01"></path></svg>',
      svgHistory: icons.svgHistory || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 12a9 9 0 1 0 3-6.7"></path><path d="M3 4v5h5"></path><path d="M12 7v5l3 2"></path></svg>',
      svgCalendar: icons.svgCalendar || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="18" rx="2"></rect><path d="M16 2v4"></path><path d="M8 2v4"></path><path d="M3 10h18"></path></svg>',
      svgShare: icons.svgShare || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><path d="M8.6 13.5l6.8 4"></path><path d="M15.4 6.5l-6.8 4"></path></svg>',
      svgPencil: icons.svgPencil || '',
      svgTrash: icons.svgTrash || '',
      svgExport: icons.svgExport || '',
      svgMountain: icons.svgMountain || '',
      svgMore: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" stroke="none" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.8"></circle><circle cx="12" cy="12" r="1.8"></circle><circle cx="19" cy="12" r="1.8"></circle></svg>',
      svgWalk: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="13" cy="5" r="2"></circle><path d="M8 21l3-7 2 2 3 5"></path><path d="M11 14l-1-4 3-2 3 2"></path></svg>',
      svgHike: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="13" cy="5" r="2"></circle><path d="M8 21l3-7 2 2 3 5"></path><path d="M11 14l-1-4 3-2 3 2"></path><path d="M5 21l2-4"></path></svg>',
      svgRun: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="14" cy="5" r="2"></circle><path d="M6 20l4-5 3 2 4 3"></path><path d="M10 15l-1-4 4-2 3 1"></path></svg>',
      svgBike: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="5.5" cy="17.5" r="3.5"></circle><circle cx="18.5" cy="17.5" r="3.5"></circle><path d="M5.5 17.5L9 10h4l2.5 4"></path><path d="M13 10l-2 7.5"></path><path d="M9 10l2-3h3"></path></svg>',
      svgCamp: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 20h18"></path><path d="M7 20L12 6l5 14"></path><path d="M10 20l2-5 2 5"></path></svg>',
      svgCloudSun: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v2"></path><path d="M5.2 5.2l1.4 1.4"></path><path d="M3 12h2"></path><path d="M18.8 5.2l-1.4 1.4"></path><circle cx="12" cy="12" r="4"></circle><path d="M7 18a4 4 0 0 1 .5-8 5.5 5.5 0 0 1 10.4 2.2A3.5 3.5 0 0 1 17.5 18z"></path></svg>',
      svgPin: icons.svgPin || '',
      svgBell: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 7h18s-3 0-3-7"></path><path d="M13.7 21a2 2 0 0 1-3.4 0"></path></svg>',
      svgRepeat: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M17 2l4 4-4 4"></path><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><path d="M7 22l-4-4 4-4"></path><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>',
      svgJournal: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 3h11a2 2 0 0 1 2 2v16H8a2 2 0 0 1-2-2z"></path><path d="M8 3v18"></path><path d="M11 8h5"></path><path d="M11 12h5"></path></svg>'
    };
    return icons[name] || inline[name] || '';
  }

  // The trip-detail row draws the activity with the app's ONE icon
  // (`js/activity-icons.mjs`, published as `globalThis.ActivityIcons`). It used
  // to keep a second activity map (walk→svgWalk, cycling→svgBike) whose paths
  // differed from the designer tile's, so one trip read as two different
  // drawings (user request: "put it in a single place, so we have 1 source of
  // truth"). The generic icons above stay for the non-activity rows.
  function _tripDetailActivityIcon(trip) {
    var api = (typeof globalThis !== 'undefined') ? globalThis.ActivityIcons : null;
    if (api && typeof api.svg === 'function') return api.svg(trip && trip.activity);
    return '';
  }

  // Trip distance in km — ONE resolver for the alias family (js/trip-distance.mjs).
// These three sites passed the key list ['km','distance','distanceKm'] to the
// generic _tripDetailNum, which is a primitive rather than a fact: the ORDER was
// re-declared at each call site, and it was a FIFTH order (km → distance →
// distanceKm) beside the four the panels used. _tripDetailNum stays for the other
// facts it serves; the distance family now has one owner.
function _spTripKm(rec, fallback) {
  // Both, because the two repositories this replaces are dual-published (they
  // attach to `globalThis` AND `window` precisely so they run under Node in tests),
  // and a window-only lookup answers "no bridge" in every Node-hosted suite — which
  // reads as "every trip is 0 km" rather than as a missing module.
  var api = (typeof window !== 'undefined' && window.TripDistance) ? window.TripDistance
    : ((typeof globalThis !== 'undefined' && globalThis.TripDistance) ? globalThis.TripDistance : null);
  if (!api || typeof api.km !== 'function') return fallback;
  return api.km(rec, { fallback: fallback });
}

function _tripDetailNum(trip, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = trip[keys[i]];
      if (typeof v === 'number' && isFinite(v)) return v;
    }
    return null;
  }

  /** A date-only ISO day (`2026-11-02`) — the future-trip store's canonical field. */
  var TRIP_DETAIL_ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

  function _tripDetailTs(trip) {
    var ts = trip.endTs || trip.startTs || trip.completedAt || trip.date || trip.timestamp;
    // A trip with none of the instant fields but a `startDate` (a planned trip from
    // the calendar's future-trip form) still has a date, and it is the fact the
    // detail view leads with. It is read as LOCAL midnight on purpose:
    // `new Date('2026-11-02')` is UTC, which dates a Spain-based trip the 1st — the
    // same date-honesty rule `js/trip-calendar.mjs` applies to this exact field. It
    // sits LAST in precedence so no trip that already had a date changes how it is
    // labelled.
    if (ts == null && typeof trip.startDate === 'string') {
      var day = TRIP_DETAIL_ISO_DAY.exec(trip.startDate.trim());
      if (day) return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime();
    }
    if (typeof ts !== 'number') {
      ts = (typeof ts === 'string' || ts instanceof Date) ? new Date(ts).getTime() : 0;
    }
    if (!ts || !isFinite(ts)) return null;
    return ts > 1e11 ? ts : ts * 1000;
  }

  function _tripDetailDateLabel(trip) {
    var ts = _tripDetailTs(trip);
    if (ts === null) return '';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    var label = TRIP_DETAIL_MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    var st = _tripDetailStartTime(trip);
    if (st) return label + ' ' + st;
    // If time came only as part of timestamp (and not ISO startDate field), try to show hh:mm for non-midnight times.
    try {
      if (!trip.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(trip.startDate).trim())) {
        var hh = d.getHours(), mm = d.getMinutes();
        if (hh || mm) label += ' ' + String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
      }
    } catch (_) {}
    return label;
  }

  function _tripDetailActivityEmoji(trip) {
    var a = trip.activity;
    if (typeof a !== 'string' || !a) return '🏔️';
    var key = a.toLowerCase().trim();
    if (TRIP_DETAIL_EMOJI[key]) return TRIP_DETAIL_EMOJI[key];
    for (var k in TRIP_DETAIL_EMOJI) {
      if (key.indexOf(k) !== -1) return TRIP_DETAIL_EMOJI[k];
    }
    return '🏔️';
  }

  function _tripDetailCrew(trip) {
    var crew = trip.crew || trip.companions || trip.partners;
    if (typeof crew === 'number') return crew === 1 ? 'Solo' : (crew + ' people');
    if (Array.isArray(crew)) return crew.join(', ');
    return (typeof crew === 'string' && crew) ? crew : '';
  }

  function _tripDetailCrewChipHtml(trip) {
    var raw = trip.crew || trip.companions || trip.partners;
    if (raw == null || raw === '') return '';

    // Count-only crew (e.g. 1/2 people)
    if (typeof raw === 'number' && isFinite(raw)) {
      var countLabel = raw === 1 ? t('designer.who.solo', 'Solo') : (raw + ' ' + t('panel.tripDetail.people', 'people'));
      return '<span class="trip-detail-chip"><span class="trip-detail-chip-l">' + _esc(t('panel.tripDetail.crew', 'Crew')) + '</span>'
        + '<span class="trip-detail-chip-v">' + _esc(countLabel) + '</span></span>';
    }

    // Normalize to tokens (ids or names)
    var tokens = [];
    if (Array.isArray(raw)) {
      for (var ai = 0; ai < raw.length; ai++) {
        var av = raw[ai];
        if (av == null) continue;
        if (typeof av === 'object') {
          var oid = av.id || av.memberId || av.name || av.label;
          if (oid != null && String(oid).trim()) tokens.push(String(oid).trim());
        } else if (String(av).trim()) {
          tokens.push(String(av).trim());
        }
      }
    } else if (typeof raw === 'string') {
      tokens = String(raw).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    } else {
      return '';
    }
    if (!tokens.length) return '';

    // Resolve member records when crew store/helpers are available
    var members = [];
    try {
      if (typeof globalThis.tdReadCrewMembers === 'function') members = globalThis.tdReadCrewMembers() || [];
      else if (typeof window !== 'undefined' && typeof window.tdReadCrewMembers === 'function') members = window.tdReadCrewMembers() || [];
    } catch (_) { members = []; }
    var byId = {};
    for (var mi = 0; mi < members.length; mi++) {
      var mm = members[mi] || {};
      var mid = '';
      try {
        if (typeof globalThis._tdMemberId === 'function') mid = String(globalThis._tdMemberId(mm) || '').trim();
        else if (typeof window !== 'undefined' && typeof window._tdMemberId === 'function') mid = String(window._tdMemberId(mm) || '').trim();
      } catch (_) { mid = ''; }
      if (!mid) mid = String(mm.id || mm.memberId || mm.name || '').trim();
      if (mid) byId[mid] = mm;
    }

    var names = [];
    var stack = '';
    var MAX_SHOWN = 5;
    var shown = Math.min(tokens.length, MAX_SHOWN);
    var extra = tokens.length - shown;
    var escAttr = function (s) {
      try { return (typeof globalThis._tdEsc === 'function') ? globalThis._tdEsc(s) : _esc(s); } catch (_) { return _esc(s); }
    };
    var safeBg = function (bg) {
      try { return (typeof globalThis._tdSafeBg === 'function') ? globalThis._tdSafeBg(bg) : ''; } catch (_) { return ''; }
    };

    // Build avatar stack when member data/helpers exist; always include names
    if (tokens.length) {
      stack = '<span class="td-crew-stack" role="img" aria-label="' + escAttr('') + '">';
      for (var si = 0; si < shown; si++) {
        var tok = tokens[si];
        var m = byId[tok] || {};
        var name = String(m.name || tok).trim();
        if (name) names.push(name);
        var emoji = m.emoji || (name ? name.charAt(0).toUpperCase() : '?');
        var bg = safeBg(m.bg);
        var img = (m.imgUrl && typeof m.imgUrl === 'string' && m.imgUrl.trim()) ? m.imgUrl.trim() : '';
        var style;
        var content;
        if (img) {
          var safeUrl = img.replace(/["'()\\]/g, '');
          style = 'background-image:url(' + safeUrl + ');background-size:cover;background-position:center';
          content = '';
        } else if (bg) {
          style = 'background:' + bg;
          content = escAttr(emoji);
        } else {
          style = 'background:linear-gradient(135deg, var(--td-accent, #06b6d4) 0%, var(--td-accent-blue, #3b82f6) 100%)';
          content = escAttr(emoji);
        }
        stack += '<span class="td-crew-mini" style="' + style + '" title="' + escAttr(name) + '">' + content + '</span>';
      }
      // collect remaining names (beyond shown)
      for (var ri = shown; ri < tokens.length; ri++) {
        var rtok = tokens[ri];
        var rm = byId[rtok] || {};
        var rname = String(rm.name || rtok).trim();
        if (rname) names.push(rname);
      }
      if (extra > 0) {
        stack += '<span class="td-crew-mini td-crew-more" title="' + escAttr(tokens.length + ' ' + t('panel.tripDetail.crew', 'Crew')) + '">+' + extra + '</span>';
      }
      // fix aria-label with resolved names
      var namesLabel = names.join(', ');
      stack = stack.replace('aria-label=""', 'aria-label="' + escAttr(namesLabel) + '"');
      stack += '</span>';
    }

    // Fallback plain text if stack ended up empty for some reason
    if (!stack || !names.length) {
      var plain = _tripDetailCrew(trip);
      if (!plain) return '';
      return '<span class="trip-detail-chip"><span class="trip-detail-chip-l">' + _esc(t('panel.tripDetail.crew', 'Crew')) + '</span>'
        + '<span class="trip-detail-chip-v">' + _esc(plain) + '</span></span>';
    }

    var nameLine = names.join(', ');
    return '<span class="trip-detail-chip trip-detail-chip--crew"><span class="trip-detail-chip-l">' + _esc(t('panel.tripDetail.crew', 'Crew')) + '</span>'
      + '<span class="trip-detail-chip-v" style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;">'
      + stack
      + '<span class="trip-detail-crew-names">' + _esc(nameLine) + '</span>'
      + '</span></span>';
  }

  function _tripDetailIsoToLabel(iso) {
    if (!iso || typeof iso !== 'string') return '';
    var m = String(iso).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return String(iso).trim();
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (isNaN(d.getTime())) return String(iso).trim();
    return TRIP_DETAIL_MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
  }

  function _tripDetailTimeLabel(value) {
    if (value == null) return '';
    var s = String(value).trim();
    if (!s) return '';
    var m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (m) return String(m[1]).padStart(2, '0') + ':' + m[2];
    m = s.match(/T(\d{1,2}):(\d{2})/);
    if (m) return String(m[1]).padStart(2, '0') + ':' + m[2];
    return '';
  }
  function _tripDetailStartTime(trip) {
    if (!trip || typeof trip !== 'object') return '';
    return _tripDetailTimeLabel(trip.startTime || trip.start_time || trip.time || trip.departureTime || trip.startDateTime || trip.startDatetime || '');
  }
  function _tripDetailEndTime(trip) {
    if (!trip || typeof trip !== 'object') return '';
    return _tripDetailTimeLabel(trip.endTime || trip.end_time || trip.finishTime || trip.endDateTime || trip.endDatetime || '');
  }
  function _tripDetailDateRangeLabel(trip) {
    var startIso = typeof trip.startDate === 'string' ? trip.startDate.trim() : '';
    var endIso = typeof trip.endDate === 'string' ? trip.endDate.trim() : '';
    var st = _tripDetailStartTime(trip);
    var et = _tripDetailEndTime(trip);
    if (/^\d{4}-\d{2}-\d{2}$/.test(startIso)) {
      var s = _tripDetailIsoToLabel(startIso) + (st ? ' ' + st : '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(endIso) && endIso !== startIso) {
        var e = _tripDetailIsoToLabel(endIso) + (et ? ' ' + et : '');
        return s + ' – ' + e;
      }
      if (et && et !== st) return s + ' – ' + et;
      return s || _tripDetailDateLabel(trip);
    }
    return _tripDetailDateLabel(trip);
  }

  function _tripDetailTypeLabel(type) {
    var v = String(type || '').trim().toLowerCase();
    if (!v) return '';
    var map = { trip: 'Trip', business: 'Business', race: 'Race', training: 'Training' };
    var fallback = map[v] || (v.charAt(0).toUpperCase() + v.slice(1));
    return t('panel.calendar.type.' + v, fallback);
  }

  function _tripDetailStatusLabel(status) {
    var v = String(status || '').trim();
    if (!v) return '';
    if (v === 'planned') return t('panel.calendar.statusPlanned', 'Planned');
    if (v === 'inProgress') return t('panel.calendar.statusInProgress', 'In progress');
    if (v === 'completed') return t('panel.calendar.statusCompleted', 'Completed');
    if (v === 'cancelled') return t('panel.calendar.statusCancelled', 'Cancelled');
    return v;
  }

  function _tripDetailRemindLabel(remind) {
    var v = String(remind || '').trim();
    if (!v) return '';
    if (v === 'dayBefore') return t('panel.calendar.remindDayBefore', 'Day before');
    if (v === 'morningOf') return t('panel.calendar.remindMorningOf', 'Morning of');
    return t('panel.calendar.remindSet', 'Reminder set');
  }

  function _tripDetailRepeatLabel(recurrence) {
    var freq = '';
    if (recurrence && typeof recurrence === 'object') freq = String(recurrence.freq || '').trim();
    else freq = String(recurrence || '').trim();
    if (!freq) return '';
    var map = {
      daily: 'Daily',
      everyOtherDay: 'Every other day',
      weekly: 'Weekly',
      monthly: 'Monthly'
    };
    var fallback = map[freq] || freq;
    return t('panel.calendar.repeat.' + freq, fallback);
  }

  function _tripDetailDurationDisplay(trip, hrs) {
    function fmtHrs(h) {
      if (!isFinite(h) || h <= 0) return '';
      var totalMin = Math.round(h * 60);
      var hh = Math.floor(totalMin / 60);
      var mm = totalMin % 60;
      if (hh <= 0) return totalMin + ' min';
      if (mm === 0) return hh === 1 ? t('panel.calendar.durationOneHour', '1 hr') : (hh + ' ' + t('panel.calendar.durationHours', 'hrs'));
      return hh + 'h ' + String(mm).padStart(2, '0') + 'm';
    }
    var explicitDays = _tripDetailNum(trip, ['durationDays']);
    if (explicitDays !== null && explicitDays > 0 && _tripDetailNum(trip, ['durationHrs', 'hours']) === null) {
      var rounded = Math.round(explicitDays);
      if (Math.abs(explicitDays - rounded) < 0.001) {
        return rounded === 1 ? t('panel.calendar.durationOneDay', '1 day') : (rounded + ' ' + t('panel.calendar.durationDays', 'days'));
      }
      // Sub-day durations (e.g. 0.1 days) are clearer as hours/minutes.
      if (explicitDays < 1) return fmtHrs(explicitDays * 24) || (String(explicitDays) + ' ' + t('panel.calendar.durationDays', 'days'));
      return (Math.round(explicitDays * 10) / 10) + ' ' + t('panel.calendar.durationDays', 'days');
    }
    if (hrs === null) return '';
    var h = Math.round(hrs);
    return h === 1 ? t('panel.calendar.durationOneHour', '1 hr') : (h + ' ' + t('panel.calendar.durationHours', 'hrs'));
  }

  /** Build the shared trip-detail HTML. Returns '' when trip is missing. */
  function buildTripDetailHtml(trip) {
    if (!trip || typeof trip !== 'object') return '';
    // Real trip name first: archived entries carry it as `title` (set from
    // the origin / journal tripName in atArchiveCompletedTrip), while the
    // Activity row below still shows the activity separately. tripDisplayName
    // normalizes coords-only trips (activity label + formatted coords) so a
    // raw "38.9840,-3.9298" never leaks through as the trip name.
    var name = tripDisplayName(trip);
    var dateLabel = _tripDetailDateRangeLabel(trip);
    var location = tripLocationLabel(trip);
    var activity = (typeof trip.activity === 'string' && trip.activity) ? trip.activity : '';
    var crew = _tripDetailCrew(trip);
    var typeLabel = _tripDetailTypeLabel(trip.type);
    var isCurrentTripEarly = _tripIsCurrent(trip) || !!(trip && trip._isActiveTrip);
    var effectiveStatus = trip.status;
    if (isCurrentTripEarly) effectiveStatus = 'current';
    else if ((trip.status === 'inProgress' || trip.status === 'active') && !_tripIsCurrent(trip) && !_tripIsLikelyLogged(trip)) {
      effectiveStatus = 'planned';
    }
    var statusLabel = _tripDetailStatusLabel(effectiveStatus);
    var remindLabel = _tripDetailRemindLabel(trip.remind);
    var repeatLabel = _tripDetailRepeatLabel(trip.recurrence);
    var startIso = (typeof trip.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(trip.startDate.trim())) ? trip.startDate.trim() : '';
    var endIso = (typeof trip.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(trip.endDate.trim())) ? trip.endDate.trim() : '';
    var startTime = _tripDetailStartTime(trip);
    var endTime = _tripDetailEndTime(trip);

    var km = _spTripKm(trip, null);
    var elev = _tripDetailNum(trip, ['elevationGain', 'elevation']);
    var hrs = _tripDetailNum(trip, ['durationHrs', 'hours']);
    if (hrs === null) {
      var days = _tripDetailNum(trip, ['durationDays']);
      if (days !== null) hrs = days * 24;
    }
    var bw = _tripDetailNum(trip, ['baseWeight', 'packWeight']);
    if (bw === null && trip.missionParams && typeof trip.missionParams === 'object') {
      bw = _tripDetailNum(trip.missionParams, ['baseWeight', 'packWeight']);
    }
    var notesRaw = (typeof trip.notes === 'string' && trip.notes.trim()) ? trip.notes.trim()
      : (typeof trip.description === 'string' && trip.description.trim() ? trip.description.trim() : '');
    var notes = notesRaw;
    var photo = trip.photoUrl || trip.coverPhoto || trip.photo || trip.image || trip.heroPhoto || (Array.isArray(trip.photos) && trip.photos[0]) || '';
    if (typeof photo !== 'string') photo = '';

    // Keep hero meta concise and avoid duplicating structured date info shown below.
    var metaBits = [];
    if (location) metaBits.push(_esc(location));

    var isCurrentTrip = _tripIsCurrent(trip) || !!(trip && trip._isActiveTrip);
    var isLogged = isCurrentTrip ? false : !!(trip && (trip._isLoggedTrip || trip.__logged || trip.completedAt || trip.endTs || trip.archivedAt || trip.loggedAt || trip.source === 'history' || trip.source === 'trip_log' || trip.source === 'mission_history'));
    var heroPills = [];
    if (typeLabel) heroPills.push('<span class="trip-detail-pill">' + _esc(typeLabel) + '</span>');
    if (isCurrentTrip) {
      heroPills.push('<span class="trip-detail-pill trip-detail-pill--status trip-detail-pill--active">' + _esc(t('panel.calendar.current', 'Current')) + '</span>');
    } else if (statusLabel) {
      heroPills.push('<span class="trip-detail-pill trip-detail-pill--status">' + _esc(statusLabel) + '</span>');
    }
    if (isLogged) heroPills.push('<span class="trip-detail-pill trip-detail-pill--logged">' + _esc(t('panel.calendar.logged', 'Logged')) + '</span>');
    if (activity) heroPills.push('<span class="trip-detail-pill"><span aria-hidden="true" style="display:inline-flex;align-items:center">' + _tripDetailActivityIcon(trip) + '</span> ' + _esc(activity) + '</span>');

    var detailChips = [];
    if (startIso && endIso && endIso !== startIso) {
      detailChips.push('<span class="trip-detail-chip"><span class="trip-detail-chip-l">' + _esc(t('panel.tripDetail.dateRange', 'Date range')) + '</span><span class="trip-detail-chip-v">' + _esc(dateLabel) + '</span></span>');
    } else if (startIso) {
      var startLabel = _tripDetailIsoToLabel(startIso) + (startTime ? ' · ' + startTime : '');
      detailChips.push('<span class="trip-detail-chip"><span class="trip-detail-chip-l">' + _esc(t('panel.tripDetail.startDate', 'Start date')) + '</span><span class="trip-detail-chip-v">' + _esc(startLabel) + '</span></span>');
      if (endTime && endTime !== startTime) {
        detailChips.push('<span class="trip-detail-chip"><span class="trip-detail-chip-l">' + _esc(t('panel.tripDetail.endTime', 'End time')) + '</span><span class="trip-detail-chip-v">' + _esc(endTime) + '</span></span>');
      }
    } else if (dateLabel) {
      detailChips.push('<span class="trip-detail-chip"><span class="trip-detail-chip-l">' + _esc(t('panel.tripDetail.date', 'Date')) + '</span><span class="trip-detail-chip-v">' + _esc(dateLabel) + '</span></span>');
    }
    if (remindLabel) detailChips.push('<span class="trip-detail-chip"><span class="trip-detail-chip-l">' + _esc(t('panel.tripDetail.reminder', 'Reminder')) + '</span><span class="trip-detail-chip-v"><span aria-hidden="true" style="display:inline-flex;align-items:center;vertical-align:-0.1em;margin-right:4px">' + _tdSvg('svgBell') + '</span>' + _esc(remindLabel) + '</span></span>');
    if (repeatLabel) detailChips.push('<span class="trip-detail-chip"><span class="trip-detail-chip-l">' + _esc(t('panel.tripDetail.repeat', 'Repeat')) + '</span><span class="trip-detail-chip-v"><span aria-hidden="true" style="display:inline-flex;align-items:center;vertical-align:-0.1em;margin-right:4px">' + _tdSvg('svgRepeat') + '</span>' + _esc(repeatLabel) + '</span></span>');
    var crewChip = _tripDetailCrewChipHtml(trip);
    if (crewChip) detailChips.push(crewChip);

    var html = '<div class="trip-detail-wrap">';
    if (photo) {
      html += '<div class="trip-detail-cover">'
        + '<div class="trip-detail-cover-shade"></div>'
        + '<span class="trip-detail-cover-emoji" aria-hidden="true">' + _tripDetailActivityIcon(trip) + '</span>'
        + '</div>';
    }
    html += '<div class="trip-detail-hero">'
      + '<div class="trip-detail-ico">' + _tripDetailActivityIcon(trip) + '</div>'
      + '<div class="trip-detail-info">'
      +   '<div class="trip-detail-trip-name">' + _esc(name) + '</div>'
      +   (metaBits.length ? '<div class="trip-detail-trip-meta">' + metaBits.join(' · ') + '</div>' : '')
      +   (heroPills.length ? '<div class="trip-detail-pill-row">' + heroPills.join('') + '</div>' : '')
      + '</div>'
      + '</div>';

    var cards = [];
    if (km !== null) cards.push('<div class="trip-detail-stat-card"><span class="trip-detail-stat-ico" aria-hidden="true">' + _tdSvg('svgRuler') + '</span><div class="trip-detail-stat-v">' + _fmtUnitDist(km) + '</div><div class="trip-detail-stat-l">' + _esc(t('panel.tripDetail.distance', 'Distance')) + '</div></div>');
    if (elev !== null) cards.push('<div class="trip-detail-stat-card"><span class="trip-detail-stat-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || _tdSvg('svgMountain')) + '</span><div class="trip-detail-stat-v trip-detail-stat-v--accent">' + _fmtUnitElev(elev) + '</div><div class="trip-detail-stat-l">' + _esc(t('panel.tripDetail.elevationGain', 'Elevation Gain')) + '</div></div>');
    if (hrs !== null) cards.push('<div class="trip-detail-stat-card"><span class="trip-detail-stat-ico" aria-hidden="true">' + _tdSvg('svgClock') + '</span><div class="trip-detail-stat-v trip-detail-stat-v--warn">' + _esc(_tripDetailDurationDisplay(trip, hrs)) + '</div><div class="trip-detail-stat-l">' + _esc(t('panel.tripDetail.duration', 'Duration')) + '</div></div>');
    if (bw !== null) cards.push('<div class="trip-detail-stat-card"><span class="trip-detail-stat-ico" aria-hidden="true">' + _tdSvg('svgBackpack') + '</span><div class="trip-detail-stat-v trip-detail-stat-v--success">' + bw.toFixed(1) + ' kg</div><div class="trip-detail-stat-l">' + _esc(t('panel.tripDetail.baseWeight', 'Base Weight')) + '</div></div>');
    if (cards.length) {
      html += '<div class="trip-detail-stats">' + cards.join('') + '</div>';
    }

    var rows = [];
    if (detailChips.length) rows.push('<div class="trip-detail-chip-grid">' + detailChips.join('') + '</div>');
    if (notes) rows.push('<div class="trip-detail-notes"><div class="trip-detail-notes-l">' + _esc(t('panel.tripDetail.notes', 'Description')) + '</div><div class="trip-detail-notes-v">' + _esc(notes) + '</div></div>');

    // Weather & conditions recap
    var wx = trip.weather || trip.weatherConditions || trip.conditions;
    if (wx) {
      var wxStr = typeof wx === 'object'
        ? ((wx.condition || wx.summary || '') + (wx.temp ? ' · ' + wx.temp : '') + (wx.wind ? ' · ' + wx.wind : ''))
        : String(wx);
      if (wxStr.trim()) {
        rows.push('<div class="trip-detail-notes"><div class="trip-detail-notes-l" style="display:flex;align-items:center;gap:6px"><span aria-hidden="true" style="display:inline-flex">' + _tdSvg('svgCloudSun') + '</span> Weather &amp; Conditions</div><div class="trip-detail-notes-v">' + _esc(wxStr) + '</div></div>');
      }
    }

    // Packed Gear Section
    var gearList = trip.packedGear || trip.gear || trip.gearList || trip.items;
    if (Array.isArray(gearList) && gearList.length > 0) {
      var gearHtml = '<div class="trip-detail-section" style="margin-top:14px;">'
        + '<div class="trip-detail-notes-l" style="margin-bottom:8px;font-weight:700;color:var(--accent,#06b6d4);display:flex;align-items:center;gap:6px"><span aria-hidden="true" style="display:inline-flex">' + _tdSvg('svgBackpack') + '</span> Packed Gear (' + gearList.length + ' items)</div>'
        + '<div style="display:flex;flex-wrap:wrap;gap:6px;">';
      for (var gi = 0; gi < gearList.length; gi++) {
        var gItem = gearList[gi];
        var gName = typeof gItem === 'string' ? gItem : (gItem.name || gItem.item || 'Item');
        var gWt = (gItem && typeof gItem === 'object' && (gItem.weight || gItem.weightG)) ? ' · ' + (gItem.weight || gItem.weightG) + 'g' : '';
        var gCat = (gItem && typeof gItem === 'object' && gItem.category) ? ' [' + gItem.category + ']' : '';
        gearHtml += '<span style="display:inline-flex;align-items:center;padding:4px 8px;border-radius:6px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);font-size:11px;color:var(--text-primary,#f8fafc);">'
          + _esc(gName + gWt + gCat) + '</span>';
      }
      gearHtml += '</div></div>';
      rows.push(gearHtml);
    }

    // Journal & Field Notes Section
    var journalEntries = trip.journal || trip.journalEntries || trip.logs || trip.entries;
    if (Array.isArray(journalEntries) && journalEntries.length > 0) {
      var jHtml = '<div class="trip-detail-section" style="margin-top:14px;">'
        + '<div class="trip-detail-notes-l" style="margin-bottom:8px;font-weight:700;color:var(--accent,#06b6d4);display:flex;align-items:center;gap:6px"><span aria-hidden="true" style="display:inline-flex">' + _tdSvg('svgJournal') + '</span> Journal &amp; Field Notes (' + journalEntries.length + ')</div>'
        + '<div style="display:flex;flex-direction:column;gap:8px;">';
      for (var ji = 0; ji < journalEntries.length; ji++) {
        var jEntry = journalEntries[ji];
        var jText = typeof jEntry === 'string' ? jEntry : (jEntry.text || jEntry.note || jEntry.content || jEntry.title || '');
        var jMeta = (jEntry && typeof jEntry === 'object' && (jEntry.date || jEntry.time || jEntry.timestamp))
          ? (jEntry.date || jEntry.time || new Date(jEntry.timestamp).toLocaleDateString())
          : '';
        var jMood = (jEntry && typeof jEntry === 'object' && jEntry.mood) ? jEntry.mood + ' ' : '';
        jHtml += '<div style="padding:8px 10px;border-radius:8px;background:rgba(6,182,212,0.04);border:1px solid rgba(6,182,212,0.15);font-size:12px;color:var(--text-primary,#f8fafc);">'
          + (jMeta ? '<div style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);margin-bottom:2px;">' + _esc(jMood + jMeta) + '</div>' : '')
          + '<div>' + _esc(jText) + '</div>'
          + '</div>';
      }
      jHtml += '</div></div>';
      rows.push(jHtml);
    }

    // Waypoints / Route details
    var waypoints = trip.waypoints || trip.routeWaypoints;
    if (Array.isArray(waypoints) && waypoints.length > 0) {
      var wpHtml = '<div class="trip-detail-section" style="margin-top:14px;">'
        + '<div class="trip-detail-notes-l" style="margin-bottom:8px;font-weight:700;color:var(--accent,#06b6d4);display:flex;align-items:center;gap:6px"><span aria-hidden="true" style="display:inline-flex">' + _tdSvg('svgPin') + '</span> Route Waypoints (' + waypoints.length + ')</div>'
        + '<div style="display:flex;flex-direction:column;gap:4px;">';
      for (var wi = 0; wi < waypoints.length; wi++) {
        var wp = waypoints[wi];
        var wpName = typeof wp === 'string' ? wp : (wp.name || ('Waypoint ' + (wi + 1)));
        var wpCoords = (wp && typeof wp.lat === 'number') ? ' (' + wp.lat.toFixed(3) + ', ' + wp.lon.toFixed(3) + ')' : '';
        wpHtml += '<div style="font-size:11.5px;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:6px;">'
          + '<span style="color:var(--accent,#06b6d4);font-weight:800;">' + (wi + 1) + '.</span> '
          + _esc(wpName + wpCoords) + '</div>';
      }
      wpHtml += '</div></div>';
      rows.push(wpHtml);
    }

    if (rows.length) {
      html += '<div class="trip-detail-body">' + rows.join('') + '</div>';
    }
    html += '</div>';
    return html;
  }

  // Format a raw "lat, lon" coordinate string to a 2-decimal display label
  // ('' when the string is not coordinates). Mirrors atFormatLocation /
  // _formatCoords so history surfaces never show raw 4-decimal coords.
  function _tripCoordLabel(value) {
    if (value == null || typeof value !== 'string') return '';
    var s = String(value).trim();
    var m = s.match(/^(-?\d{1,2}\.?\d*)\s*[,;]\s*(-?\d{1,3}\.?\d*)\s*$/);
    if (!m) return '';
    var lat = parseFloat(m[1]);
    var lon = parseFloat(m[2]);
    if (isNaN(lat) || isNaN(lon)) return '';
    return lat.toFixed(2) + ', ' + lon.toFixed(2);
  }

  /**
   * Canonical trip display name — identical resolution to buildTripDetailHtml
   * so the trip timeline widget and the detail panel never disagree on title.
   * A raw coordinate pair is not a trip name: prefer the activity label
   * ("Hike") when one exists, else show the formatted coordinates.
   */
  function tripDisplayName(trip) {
    if (!trip || typeof trip !== 'object') return 'Trip';
    var raw = trip.name || trip.title || trip.activity || trip.locationName || '';
    if (!raw) return 'Trip';
    var coordLabel = _tripCoordLabel(raw);
    if (coordLabel) {
      if (trip.activity) return String(trip.activity);
      return coordLabel;
    }
    return String(raw);
  }

  /**
   * Canonical trip LOCATION label — the named location when available, else
   * the formatted coordinates (so a coords-only trip never shows an empty
   * location line), else ''.
   */
  function tripLocationLabel(trip) {
    if (!trip || typeof trip !== 'object') return '';
    var loc = trip.locationName || trip.location || trip.region || '';
    if (loc && String(loc).trim()) return String(loc).trim();
    var src = trip.title || trip.name || trip.origin ||
      (trip.missionParams && trip.missionParams.origin) || '';
    return _tripCoordLabel(src);
  }

  /**
   * Canonical trip stat summary — the exact same values/labels as the
   * buildTripDetailHtml stat cards (Distance / Elevation Gain / Duration /
   * Base Weight). Shared so the timeline widget's inline item details match
   * the full trip-detail panel 1:1. Returns an array of formatted strings.
   */
  function tripStatSummary(trip) {
    if (!trip || typeof trip !== 'object') return [];
    var km = _spTripKm(trip, null);
    var elev = _tripDetailNum(trip, ['elevationGain', 'elevation']);
    var hrs = _tripDetailNum(trip, ['durationHrs', 'hours']);
    if (hrs === null) {
      var days = _tripDetailNum(trip, ['durationDays']);
      if (days !== null) hrs = days * 24;
    }
    var bw = _tripDetailNum(trip, ['baseWeight', 'packWeight']);
    if (bw === null && trip.missionParams && typeof trip.missionParams === 'object') {
      bw = _tripDetailNum(trip.missionParams, ['baseWeight', 'packWeight']);
    }
    var parts = [];
    if (km !== null) parts.push(_fmtUnitDist(km));
    if (elev !== null) parts.push(_fmtUnitElev(elev));
    if (hrs !== null) parts.push(_tripDetailDurationDisplay(trip, hrs));
    if (bw !== null) parts.push(bw.toFixed(1) + ' kg');
    return parts;
  }

  /** Build a short shareable text summary of the trip. */
  function _tripDetailShareText(trip) {
    var bits = [];
    var name = tripDisplayName(trip);
    bits.push(name);
    var dateLabel = _tripDetailDateLabel(trip);
    if (dateLabel) bits.push(dateLabel);
    var location = tripLocationLabel(trip);
    if (location) bits.push(location);
    var km = _spTripKm(trip, null);
    var elev = _tripDetailNum(trip, ['elevationGain', 'elevation']);
    var stats = [];
    if (km !== null) stats.push(_fmtUnitDist(km));
    if (elev !== null) stats.push(_fmtUnitElev(elev) + ' elevation');
    if (stats.length) bits.push(stats.join(' · '));
    return 'Trip: ' + bits.join(' — ');
  }

  function _tripDetailShare(trip) {
    var text = _tripDetailShareText(trip);
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        navigator.share({ title: (trip.name || trip.title || 'Trip'), text: text }).catch(function () {});
        return;
      } catch (_) { /* fall through to copy */ }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      try {
        navigator.clipboard.writeText(text).catch(function () {});
        if (typeof window !== 'undefined' && window.globalShowToast) {
          try { window.globalShowToast(t('toast.share.copied', 'Trip summary copied to clipboard')); } catch (_) {}
        }
        return;
      } catch (_) { /* no clipboard */ }
    }
    if (typeof window !== 'undefined' && window.globalShowToast) {
      try { window.globalShowToast(t('toast.share.unsupported', 'Sharing not supported on this device')); } catch (_) {}
    }
  }

  /**
   * Add a trip to the user's calendar, through the ONE module that owns the
   * event shape (js/trip-calendar.mjs).
   *
   * The trip-detail button and the Active Trip hero ⋯ menu must not each build
   * an event: a date-only trip would become a fabricated midnight start in one
   * and an honest all-day block in the other, and the user would have no idea
   * which one their calendar received.
   *
   * Refuses (with an honest toast) when the trip states no readable start —
   * adding a made-up date is worse than adding nothing.
   */
  function _tripDetailCalendar(trip) {
    if (!trip || typeof window === 'undefined') return;
    var TC = window.TripCalendar;
    var t = typeof window.tdResolveBadgeText === 'function' ? window.tdResolveBadgeText : function (k, f) { return f; };
    function toast(msg, kind) {
      try { if (typeof window.globalShowToast === 'function') window.globalShowToast(msg, kind); } catch (_) {}
    }
    if (!TC || typeof TC.addToCalendar !== 'function') {
      toast(t('panel.history.calendarFailed', 'Could not open your calendar'), 'error');
      return;
    }
    if (!TC.canExport(trip)) {
      toast(t('panel.history.calendarNoDate', 'Set a start date to add this trip to your calendar'), 'warning');
      return;
    }
    var how = TC.addToCalendar(trip);
    if (!how) {
      toast(t('panel.history.calendarFailed', 'Could not open your calendar'), 'error');
      return;
    }
    toast(how === 'ics'
      ? t('panel.history.calendarSaved', 'Calendar event downloaded')
      : t('panel.history.calendarOpened', 'Opening your calendar…'), 'success');
  }

  // ═════════════════════════════════════════════════════════════════════
  // Trip record → Trip Designer handoff — ONE implementation
  // ═════════════════════════════════════════════════════════════════════

  /**
   * Parse a raw "lat, lon" label — through the ONE owner of that parse
   * (`js/route-ui-helpers.mjs` → coordinatePair, AGENTS §4.1). A private regex
   * here would be the second coordinate-pair parser in this file, which
   * `audit:coordinate-pair-ownership` exists to stop.
   */
  function _seedCoordPair(value) {
    var api = (typeof window !== 'undefined' && window.RouteUiHelpers) ? window.RouteUiHelpers
      : ((typeof globalThis !== 'undefined' && globalThis.RouteUiHelpers) ? globalThis.RouteUiHelpers : null);
    if (!api || typeof api.coordinatePair !== 'function') return null;
    return api.coordinatePair(value);
  }

  /**
   * The designer DRAFT a trip record translates into.
   *
   * A "record" is any trip-shaped object these surfaces hand over: the live
   * designer draft, an archived History entry, or the trip object behind the
   * detail view. They do NOT share one schema — the planner's original inputs
   * live under `missionParams`, an archived entry carries the same facts at the
   * top level — so every field is read through a fallback chain covering both
   * instead of assuming one shape.
   *
   * The shape is what `tdHydrateInspirationDraft` restores: both WHERE ends
   * with their positions, WHAT, the length and the distance. Only keys with a
   * real value are written: a draft that says `destination: ''` restores
   * nothing, but it does read as "set" to anything counting keys.
   *
   * Deliberately NOT carried:
   *   - the ROUTE: a route is its own record with its own association and
   *     staleness rules (`RouteUiHelpers.resolveActiveRoute`), the hydrator
   *     restores no routeId, and "Load a route" from Saved Routes is the flow
   *     that owns it — and the offline window it warms.
   *
   * Carried when present (best effort): name, start/end date, and description/notes,
   * so starting from an event/trip can prefill the designer.
   */
  function tripDesignerSeed(record) {
    var seed = {};
    if (!record || typeof record !== 'object') return seed;
    var mp = (record.missionParams && typeof record.missionParams === 'object') ? record.missionParams : {};
    function str() {
      for (var i = 0; i < arguments.length; i++) {
        var v = arguments[i];
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      return '';
    }
    function num() {
      for (var i = 0; i < arguments.length; i++) {
        var v = arguments[i];
        if (typeof v === 'number' && isFinite(v)) return v;
      }
      return null;
    }
    // WHERE — label + position per end, together where possible: a label with
    // no position comes back pinned at the home coords the mount seeded
    // (`tdRestorePointCoords` needs a pair), so a pair hidden inside the label
    // is read out of it.
    var origin = str(record.origin, record.originName, record.locationName, record.location,
      record.region, mp.origin, mp.cityInput, mp.locationLabel, mp.originName);
    if (origin) {
      seed.origin = origin;
      var oName = str(record.originName, mp.originName, mp.locationLabel);
      if (oName && oName !== origin) seed.originName = oName;
      var oLat = num(record.originLat, record.lat, mp.originLat, mp.lat);
      var oLon = num(record.originLon, record.lon, mp.originLon, mp.lon);
      var oPair = _seedCoordPair(origin);
      if ((oLat === null || oLon === null) && oPair) { oLat = oPair.lat; oLon = oPair.lon; }
      if (oLat !== null && oLon !== null) { seed.originLat = oLat; seed.originLon = oLon; }
    }
    var destination = str(record.destination, record.destinationName, mp.destination, mp.destinationName);
    if (destination) {
      seed.destination = destination;
      var dName = str(record.destinationName, mp.destinationName);
      if (dName && dName !== destination) seed.destinationName = dName;
      var dLat = num(record.destinationLat, mp.destinationLat);
      var dLon = num(record.destinationLon, mp.destinationLon);
      var dPair = _seedCoordPair(destination);
      if ((dLat === null || dLon === null) && dPair) { dLat = dPair.lat; dLon = dPair.lon; }
      if (dLat !== null && dLon !== null) { seed.destinationLat = dLat; seed.destinationLon = dLon; }
    }
    // WHAT — a canonical id or a display name; `tdMapInspirationActivity`
    // reads both.
    var activity = str(record.activity, mp.activity);
    if (activity) seed.activity = activity;
    // WHEN — the length. A record that only knows its hours (a day hike the
    // journal logged as 5.5 hrs) rounds to the designer's whole-day grid, with
    // a floor of one: a plan that says "0 days" is not a plan.
    var days = num(record.durationDays, mp.durationDays);
    if (days === null) {
      var hrs = num(record.durationHrs, record.hours, mp.durationHrs);
      if (hrs !== null && hrs > 0) days = Math.max(1, Math.round(hrs / 24));
    }
    if (days !== null && days > 0) seed.durationDays = Math.round(days);
    // Distance — through the ONE resolver (js/trip-distance.mjs), so a seed
    // agrees with the stat cards. Its alias family already covers `km`,
    // `distanceKm`, `distance`, `estimatedDistance` and the missionParams pair;
    // `missionParams.estimatedDistance` is the one alias it does not read, and
    // no local chain is re-declared here (that fallback is the defect the
    // resolver exists to retire).
    var km = _spTripKm(record, null);
    if (km === null) km = num(mp.estimatedDistance);
    if (km !== null && km > 0) seed.estimatedDistance = km;
    // When starting a trip from an event, carry the event name, start date,
    // and description/notes so the designer opens prefilled.
    var tripName = str(record.tripName, record.name, record.title, mp.tripName, mp.name, mp.title);
    if (tripName) {
      seed.tripName = tripName;
      // The EVENT's name IS the trip's name (user request: starting from a
      // calendar trip must pass "the calendar trip event as the name of the
      // trip"). The flag travels with it for the same reason `tdRestoreTripName`
      // writes both: `tripNameAuto` marks the designer's derived placeholder,
      // and a carried title is never one — without it a restore leaves whatever
      // the mount's autofill pass wrote in the flag, and the seeded name reads
      // as replaceable.
      seed.tripNameAuto = false;
    }
    var startDate = str(record.startDate, record.date, record.start, mp.startDate);
    if (startDate) seed.startDate = startDate;
    var endDate = str(record.endDate, mp.endDate);
    if (endDate) seed.endDate = endDate;
    var notes = str(record.description, record.notes, record.note, mp.description, mp.notes, mp.note);
    if (notes) seed.notes = notes;
    // Planned-event linkage: when starting from a calendar/planned event, carry
    // its identity so completion can resolve the source intent (not duplicate).
    var sourcePlannedTripId = str(record.sourcePlannedTripId, record.plannedTripId, mp.sourcePlannedTripId);
    if (sourcePlannedTripId) seed.sourcePlannedTripId = sourcePlannedTripId;
    var sourceOccurrenceDate = str(record.sourceOccurrenceDate, record.occurrenceKey, record.occurrenceDate, mp.sourceOccurrenceDate, mp.occurrenceKey);
    if (sourceOccurrenceDate) seed.sourceOccurrenceDate = sourceOccurrenceDate;
    return seed;
  }

  /**
   * Hand a trip over to the Trip Designer, PRE-FILLED — the one handoff.
   *
   * Two surfaces offer it: the journal summary's "Plan similar trip" and the
   * trip-detail view's "Start trip". Both raise the prefill flag with the SEED
   * itself, because that is the seam the next designer mount consumes
   * (`tdHydrateInspirationDraft`). Replan used to write `last_mission_params` —
   * the retired planner wizard's input store, which no live surface reads — so
   * it said "replan" and mounted a blank designer for the trip the user was
   * looking at. One implementation, so the two entry points cannot drift apart
   * again.
   *
   * The seed is NEVER written to `td_shell_designer_draft` (user report): a
   * blob under that key is a trip to every reader, so a prefill the user then
   * abandoned left a phantom trip behind — offered for resume on the dashboard
   * and fed to panels as if it had been created. The draft key now holds only
   * Created trips (the marker contract in js/views/trip-designer/draft.mjs) and
   * the prefill rides the in-memory flag, which dies with the page.
   *
   * `opts`:
   *   mountCanvas — mount the designer OURSELVES when the mode flip does not
   *     (the flip to an unchanged mode fires no change event, so a designer
   *     already on screen would keep showing the previous trip). When the mode
   *     DOES change, the designer's own mode subscriber mounts, and mounting a
   *     second time is a FRESH mount — the flag is already consumed, so the
   *     second mount paints a blank form over the prefill. That double mount
   *     was the second half of this bug.
   *   toast / toastKind — a confirmation, already resolved by the caller.
   *
   * The seed is built BEFORE the create-trip gate runs: that gate's canonical
   * teardown clears the very draft a live trip's subject lives on, so a subject
   * read inside the callback would seed from nothing mid-trip. Callers that
   * pass the live draft resolve it before calling here.
   */
  function _markPlannedTripStarted(sourcePlannedTripId, sourceOccurrenceDate) {
    try {
      var PT = window.PlannedTrips;
      if (!PT || typeof PT.get !== 'function' || typeof PT.save !== 'function') return;
      var rec = PT.get(sourcePlannedTripId);
      if (!rec || typeof rec !== 'object') return;
      var patch = {};
      for (var k in rec) { if (Object.prototype.hasOwnProperty.call(rec, k)) patch[k] = rec[k]; }
      // Mark intent as started/in progress (per-occurrence for recurring handled on completion; base moves to inProgress).
      if (patch.status !== 'completed' && patch.status !== 'cancelled') patch.status = 'inProgress';
      if (!patch.startedAt) patch.startedAt = new Date().toISOString();
      PT.save(patch);
    } catch (_) { /* best-effort */ }
  }
  function planTripFromRecord(record, opts) {
    if (typeof window === 'undefined') return;
    opts = opts || {};
    try {
      var seed = tripDesignerSeed(record);
      // "Plan similar" starts from a FINISHED trip. Its name, dates and notes
      // are log facts, not planning inputs: carrying them made the prefill read
      // as a created trip (the marker contract in js/views/trip-designer/draft.mjs),
      // and the copied dates scheduled the new trip in last season. Starting a
      // trip FROM an event still carries all three — that is the flow that owns
      // them.
      if (opts.startSimilar) {
        delete seed.tripName;
        delete seed.tripNameAuto;
        delete seed.startDate;
        delete seed.endDate;
        delete seed.notes;
        delete seed.routeId;
      }
      if (opts.sourcePlannedTripId && !seed.sourcePlannedTripId) seed.sourcePlannedTripId = String(opts.sourcePlannedTripId);
      if (opts.sourceOccurrenceDate && !seed.sourceOccurrenceDate) seed.sourceOccurrenceDate = String(opts.sourceOccurrenceDate);
      // A trip started from a HISTORY/log record has no planned event to point
      // at. The log record's own id is the link back to the row the user
      // started from, so the calendar can recognise the running trip instead of
      // falling back to a name match.
      if (!seed.sourcePlannedTripId && !seed.sourceLoggedTripId && record && record.id
          && (opts.isLogged || opts.startSimilar)) {
        seed.sourceLoggedTripId = String(record.id);
      }
      // "Start trip" means NOW, on the day the event was planned for (user
      // request): the calendar owns the DATE, the clock owns the TIME. Written
      // in the designer's own shape — `startDate` carries the pair, `startTime`
      // names the clock and `startSource` records where the start came from —
      // exactly like the designer's own "start now" path, so nothing has to
      // translate a second vocabulary.
      if (opts.startAtNow) {
        var eventDay = String(seed.startDate || '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(eventDay)) {
          var clock = new Date();
          var hh = String(clock.getHours()).padStart(2, '0');
          var mm = String(clock.getMinutes()).padStart(2, '0');
          seed.startDate = eventDay + 'T' + hh + ':' + mm;
          seed.startTime = hh + ':' + mm;
          seed.startSource = 'now';
        }
      }
      if (seed.sourcePlannedTripId && opts.markPlannedStarted !== false && !opts.startSimilar) {
        _markPlannedTripStarted(seed.sourcePlannedTripId, seed.sourceOccurrenceDate);
      }
      var proceed = function () {
        try {
          // Prefill seam: the next mount HYDRATES this seed instead of mounting
          // blank. The mount consumes + clears the flag on the same tick it
          // reads it, so nothing async may sit between this and the mode flip
          // below. The payload IS the seed — an empty one hydrates nothing, a
          // non-empty one fills the form, and neither can leave a trip behind
          // (see the marker contract note above).
          window.__tdInspirationDraft = seed;
          // Unlock the mission context the designer would otherwise inherit
          // (PR-TF.20). `last_mission_params` is deliberately NOT written —
          // no live surface reads it, and a stale copy of it was the reason
          // this handoff looked like it worked while seeding nothing.
          if (window.globalPreferenceManager && typeof window.globalPreferenceManager.clearMissionContext === 'function') {
            try { window.globalPreferenceManager.clearMissionContext(); } catch (_) {}
          }
          // Drawers (Trip Details, the journal summary subpanel) sit over the
          // canvas the designer is about to own — close them, exactly like the
          // other Plan-Trip exits (HistoryPanel's CTA).
          if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
            try { window.globalRightInspector.close(); } catch (_) {}
          }
          // The flip mounts the designer through its own ShellMode subscriber
          // (`onChange('designing')` in mount.mjs), consuming the flag and
          // hydrating. It returns false when the mode did not change — then
          // nothing mounted, and the mount is ours.
          var modeChanged = false;
          if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
            try { modeChanged = window.globalShellMode.set('designing') === true; } catch (_) {}
          }
          if (opts.mountCanvas && !modeChanged) {
            setTimeout(function () {
              var canvas = document.getElementById('shell-canvas');
              if (canvas && typeof window.globalMountTripDesignerView === 'function') {
                try { window.globalMountTripDesignerView(canvas); } catch (_) {}
              }
            }, 50);
          }
          if (opts.toast && typeof window.globalShowToast === 'function') {
            try { window.globalShowToast(opts.toast, opts.toastKind || 'info', 3200); } catch (_) {}
          }
        } catch (_) { /* a failed handoff must not break the detail view */ }
      };
      // Shared create-trip gate: confirm discarding an active trip first.
      if (typeof window.globalConfirmTripCreation === 'function') {
        window.globalConfirmTripCreation(proceed);
      } else {
        proceed();
      }
    } catch (_) { /* best-effort — never break the detail view */ }
  }

  /**
   * How far ahead a trip may sit and still be STARTED.
   *
   * The forecast the app can show reaches a few days ahead, so starting a trip
   * months out would drop the user on a departure screen with nothing to plan
   * against. This is the rule as ONE number — the gate below and its copy are
   * the only things that state it.
   */
  var START_TRIP_MAX_DAYS = 5;

  /**
   * How many days PAST the start window this trip is, or 0 when it may start.
   *
   * The date is read through `_tripDetailTs`, the SAME resolver the detail view
   * labels this trip with, so the gate and the heading can never disagree about
   * which day the trip is on (it reads a date-only `startDate` as local
   * midnight, matching `js/trip-calendar.mjs`).
   *
   * A trip with no readable date is NOT blocked. The designer asks for a window
   * anyway, and refusing to plan a trip nobody has dated would be inventing a
   * constraint the user never met.
   */
  function _tripStartTooSoonBy(trip) {
    var ts = _tripDetailTs(trip);
    if (ts === null) return 0;
    var start = new Date(ts);
    if (isNaN(start.getTime())) return 0;
    start.setHours(0, 0, 0, 0);
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    // `Math.round`, not `Math.floor`: the span between two local midnights is 23
    // or 25 real hours twice a year, and flooring reads a 6-day-old trip as 6
    // days away on the wrong side of a DST boundary.
    var days = Math.round((start.getTime() - today) / 86400000);
    return days > START_TRIP_MAX_DAYS ? days : 0;
  }

  /**
   * The refusal for a trip too far out to start.
   *
   * A MODAL, not a toast: the user asked to start a trip and was told no, and a
   * toast a click can outrun states a refusal as a passing notice (§5.3). The
   * shared modal also brings the focus trap, Escape and focus restoration with
   * it, which a toast has no way to offer.
   */
  function _tripStartTooSoonDialog(trip, days) {
    // FUNCTION replacers, not string arguments: a `$&`-shaped value in the
    // substituted text would otherwise be re-expanded by String.replace.
    var fill = function (str) {
      return String(str)
        .replace('{n}', function () { return String(days); })
        .replace('{date}', function () { return _tripDetailDateLabel(trip); });
    };
    // The distance line carries the FACT (how far out, on what date) and the
    // message carries the RULE, so "5 days" is stated once in the whole dialog
    // rather than twice in two sentences.
    var label = _tripDetailDateLabel(trip);
    var when = fill(t('panel.history.startTripWhen', 'Starts in {n} days · {date}'));
    // The gate only fires when a date WAS readable, so `{date}` normally always
    // resolves. If a future change lets an undated trip through, drop the
    // separator rather than painting a dangling " · ".
    if (!label) when = when.replace(/\s*[·•]\s*$/, '');
    var msg = fill(t('panel.history.startTripTooSoon',
      'You can only start a trip within 5 days of its start date — that is how far the forecast reaches.'));
    var foot = fill(t('panel.history.startTripForecast',
      'Forecast conditions fill in as the date gets closer.'));
    var name = String((trip && (trip.name || trip.title || trip.tripName)) || '').trim();
    var body = '<div class="trip-start-gate">'
      + (name ? '<p class="trip-start-gate-name">' + _esc(name) + '</p>' : '')
      + '<p class="trip-start-gate-when">' + _esc(when) + '</p>'
      + '<p class="trip-start-gate-msg">' + _esc(msg) + '</p>'
      + '<p class="trip-start-gate-foot">' + _esc(foot) + '</p>'
      + '</div>';
    var opened = false;
    try {
      if (typeof window.globalShowSharedModal === 'function') {
        window.globalShowSharedModal({
          id: 'trip-start-too-soon',
          icon: '📅',
          title: t('panel.history.startTripTooSoonTitle', 'Too far out to start'),
          localMount: true,
          bodyHtml: body,
        });
        opened = true;
      }
    } catch (_) { opened = false; }
    // A missing modal must NOT swallow the refusal — silence here reads as "it
    // started". Say it the only other way the app can. The toast carries the
    // distance AND the rule, because unlike the dialog it has no room to stack
    // them into separate lines and a rule with no distance says nothing.
    if (!opened && typeof window.globalShowToast === 'function') {
      try { window.globalShowToast(when + ' — ' + msg, 'error', 5200); } catch (_) { /* nothing left to say it with */ }
    }
    return opened;
  }

  /**
   * "Start trip": hand this trip to the Trip Designer, pre-filled, through the
   * shared handoff above (so the designer opens on THIS trip's WHERE / WHAT /
   * WHEN / distance rather than blank).
   *
   * The LABEL says "Start trip"; the ACTION is the designer hand-off, which is
   * what this button has always done. The class (`.trip-detail-replan`), the
   * `data-trip-detail-replan` hook and this function's name keep their original
   * spelling deliberately: they are the stable selector the stylesheet and the
   * e2e suite bind to, and renaming them buys nothing but a broken hook. Note
   * that this label is NOT the app's Start Trip — that one lives on the Active
   * Trip hero (`at.cta.startTrip`) and flips the trip to active on trail.
   */
  function _spNormTripName(s) {
    return String(s == null ? '' : s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  }
  function _spStartDayKey(value) {
    if (value == null || value === '') return '';
    var ms = (typeof value === 'number') ? value : new Date(value).getTime();
    if (!isFinite(ms)) return '';
    var d = new Date(ms);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function _spReadLiveDraft() {
    try {
      if (typeof window === 'undefined') return null;
      var readers = ['atReadRawTripDraft', 'atReadTripDraft', 'globalGetDesignerDraft'];
      for (var i = 0; i < readers.length; i++) {
        var fn = window[readers[i]];
        if (typeof fn !== 'function') continue;
        var d = null;
        try { d = fn(); } catch (_) { d = null; }
        if (d && typeof d === 'object') return d;
      }
      var key = 'td_shell_designer_draft';
      try { if (typeof window.tdDraftKey === 'function') key = String(window.tdDraftKey() || key); } catch (_) {}
      var raw = window.localStorage && window.localStorage.getItem(key);
      var parsed = raw ? JSON.parse(raw) : null;
      return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch (_) { return null; }
  }
  function _spReadActiveTripIdentity() {
    var out = { ids: {}, names: {}, startDays: {}, occ: '', linkId: '', active: false };
    try {
      if (typeof window === 'undefined') return out;
      var cs = null;
      try {
        var raw = window.localStorage && window.localStorage.getItem('td_active_trip_confirm_state');
        if (raw) cs = JSON.parse(raw);
      } catch (_) { cs = null; }
      var draft = _spReadLiveDraft();
      var mode = window.globalShellMode;
      var deployed = !!(mode && typeof mode.get === 'function' && mode.get() === 'deployed');
      var complete = !!(cs && cs.tripState === 'complete');
      if (!complete) {
        if (cs && (cs.tripState === 'active' || cs.tripState === 'pre-deploy')) out.active = true;
        if (deployed && draft && typeof draft === 'object') out.active = true;
        if (!out.active && draft && !cs) {
          var deployStamp = null;
          try { deployStamp = window.localStorage && window.localStorage.getItem('mission_deployed_at'); } catch (_) { deployStamp = null; }
          if (deployStamp) out.active = true;
        }
      }
      var addIds = function (obj) {
        if (!obj || typeof obj !== 'object') return;
        for (var k in obj) {
          if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
          if (!/id$/i.test(k)) continue;
          var v = obj[k];
          if (typeof v !== 'string' && typeof v !== 'number') continue;
          var base = String(v).split('@occ@')[0].trim();
          if (base) out.ids[base] = true;
        }
      };
      addIds(cs);
      addIds(draft);
      if (draft && typeof draft === 'object') {
        addIds(draft.trip);
        addIds(draft.source);
        addIds(draft.missionParams);
      }
      var objs = [draft, cs, draft && draft.trip, draft && draft.source, draft && draft.missionParams];
      for (var i = 0; i < objs.length && !out.occ; i++) {
        var o = objs[i];
        if (!o || typeof o !== 'object') continue;
        out.occ = String(o.sourceOccurrenceDate || o.occurrenceKey || o.occurrenceDate || '').trim();
      }
      if (draft && typeof draft === 'object') {
        var addName = function (v) {
          var n = _spNormTripName(v);
          if (n && n !== 'untitled' && n !== 'untitledtrip') out.names[n] = true;
        };
        addName(draft.tripName); addName(draft.name); addName(draft.title);
        var addDay = function (v) {
          var d = _spStartDayKey(v);
          if (d) out.startDays[d] = true;
        };
        addDay(draft.startDate);
        if (draft.trip) addDay(draft.trip.startDate);
        if (draft.missionParams) addDay(draft.missionParams.startDate);
        out.linkId = String(draft.sourcePlannedTripId || draft.plannedTripId
          || draft.sourceLoggedTripId || draft.loggedTripId || draft.linkedLogId || '').trim();
      }
      return out;
    } catch (_) { return { ids: {}, names: {}, startDays: {}, occ: '', linkId: '', active: false }; }
  }
  function _liveActiveTripMatchesRecord(trip) {
    try {
      if (!trip || typeof window === 'undefined') return false;
      var st = _spReadActiveTripIdentity();
      if (!st.active) return false;
      var tr = trip.trip || trip;
      var cands = [trip.id, trip.baseId, trip.seriesId, trip.sourcePlannedTripId, trip.sourceLoggedTripId,
        trip.loggedTripId, trip.plannedTripId, trip.tripId, trip._id,
        tr.id, tr.tripId, tr._id, tr.linkedLogId, tr.sourcePlannedTripId,
        tr.plannedTripId, tr.sourceLoggedTripId, tr.loggedTripId];
      var matched = false;
      for (var i = 0; i < cands.length; i++) {
        var base = String(cands[i] == null ? '' : cands[i]).split('@occ@')[0].trim();
        if (base && st.ids[base]) { matched = true; break; }
      }
      var evOcc = String(trip.occurrenceKey || trip.occurrenceDate || trip.sourceOccurrenceDate || '').trim();
      if (!evOcc && String(trip.id || '').indexOf('@occ@') !== -1) {
        evOcc = String(String(trip.id).split('@occ@')[1] || '').trim();
      }
      if (matched) {
        if (st.occ && evOcc && st.occ !== evOcc) return false;
        return true;
      }
      // Fallback: a draft seeded from a record may carry no log/planned id, so
      // match by trip name + start day when no link id contradicts it.
      if (st.linkId) return false;
      var evName = _spNormTripName(trip.name || trip.title || trip.tripName || tr.name || tr.tripName || tr.title);
      if (!evName || !st.names[evName]) return false;
      var evDay = _spStartDayKey(trip.startDate || trip.startMs || trip.timestamp || trip.date || trip.createdAt || _tripDetailTs(trip));
      if (!evDay || !st.startDays[evDay]) return false;
      if (st.occ && evOcc && st.occ !== evOcc) return false;
      return true;
    } catch (_) { return false; }
  }
  function _tripIsLikelyLogged(trip) {
    return !!(trip && (trip._isLoggedTrip || trip.__logged || trip.completedAt || trip.endTs || trip.archivedAt || trip.loggedAt || trip.source === 'history' || trip.source === 'trip_log' || trip.source === 'mission_history'));
  }
  /**
   * Is this trip the actively running/current trip (resumable in Active Trip)?
   * Distinct from a planned event that merely happens today.
   */
  function _tripIsCurrent(trip) {
    if (!trip) return false;
    // If it matches the live deployed/running trip, treat as current even if the
    // source record is a logged/history entry (e.g. resumed/started from history).
    if (_liveActiveTripMatchesRecord(trip)) return true;
    // Logged/completed records are not resumable active trips.
    if (_tripIsLikelyLogged(trip)) return false;
    if (trip.status === 'inProgress' || trip.status === 'active' || trip._isActiveTrip) {
      // Stale in-progress status can remain after discarding a running trip;
      // only treat as current/resumable when a live deployed trip matches.
      return _liveActiveTripMatchesRecord(trip);
    }
    return false;
  }

  function _tripIsPast(trip) {
    if (!trip || typeof trip !== 'object') return false;
    if (trip.status === 'completed' || trip.status === 'cancelled') return true;
    if (_tripIsCurrent(trip)) return false;
    var start = typeof trip.startDate === 'string' ? trip.startDate.trim() : '';
    var d = new Date();
    var today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    if (/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      var end = (typeof trip.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(trip.endDate.trim())) ? trip.endDate.trim() : start;
      return end < today;
    }
    // Fallback for logged/history records that only carry timestamps.
    var ts = _tripDetailTs(trip);
    if (ts === null) return false;
    var day = new Date(ts);
    if (isNaN(day.getTime())) return false;
    var iso = day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0');
    return iso < today;
  }

  /**
   * Resume the trip that is already running: hand the shell back to 'deployed',
   * the SAME transition the dashboard hero's Resume uses, so the Active Trip
   * canvas mounts through its one owner. Returns false when the shell bridge is
   * absent, and the caller keeps its ordinary behaviour.
   */
  function _resumeRunningTrip() {
    try {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('deployed');
        if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
          window.globalRightInspector.closeSubPanel();
        }
        return true;
      }
    } catch (_) { /* the caller falls through to the old action */ }
    return false;
  }

  function _tripDetailReplan(trip, actionOpts) {
    if (!trip || typeof window === 'undefined') return;
    actionOpts = actionOpts || {};
    // A trip that is ALREADY RUNNING is not replanned or started again: the
    // button resumes it (user request 2026-11).
    if (_tripIsCurrent(trip) && _resumeRunningTrip()) return;
    var isPast = _tripIsPast(trip);
    // THE GATE. Beyond the forecast window there is nothing to start a trip
    // against, so refuse in words rather than opening a designer for a departure
    // no forecast can describe.
    var tooSoonBy = _tripStartTooSoonBy(trip);
    if (tooSoonBy > 0) { _tripStartTooSoonDialog(trip, tooSoonBy); return; }
    var startSimilar = !!(actionOpts.startSimilar || isPast || actionOpts.isLogged);
    planTripFromRecord(trip, {
      mountCanvas: true,
      toast: t('panel.history.replanToast', 'Trip details loaded — review and replan.'),
      sourcePlannedTripId: actionOpts.sourcePlannedTripId || '',
      sourceOccurrenceDate: actionOpts.sourceOccurrenceDate || '',
      startSimilar: startSimilar,
      // The label says "Start trip" only for a future event; a past/logged one
      // is "Start similar trip" and has no calendar day to start on.
      startAtNow: !startSimilar
    });
  }

  /**
   * Open the shared trip-detail subpanel for a trip object.
   * No-op (returns null) when globalRightInspector is unavailable.
   */
  function openTripDetail(trip, opts) {
    opts = opts || {};
    if (!trip || typeof window === 'undefined') return null;
    var displayTrip = trip;
    var forceCurrent = !!(opts && (opts.isActive || opts.isCurrent));
    if (forceCurrent || (opts && opts.isLogged)) {
      try {
        displayTrip = Object.assign({}, trip);
        if (forceCurrent) {
          displayTrip._isActiveTrip = true;
          displayTrip._isLoggedTrip = false;
          displayTrip.__logged = false;
          // Keep history linkage but prevent logged/completed markers from
          // overriding active/current presentation in the detail view.
          if (displayTrip.status === 'completed' || displayTrip.status === 'cancelled') displayTrip.status = 'active';
        } else if (opts.isLogged && !displayTrip._isLoggedTrip) {
          displayTrip._isLoggedTrip = true;
        }
      } catch (_) { displayTrip = trip; }
    }
    var html = buildTripDetailHtml(displayTrip);
    if (!html) return null;
    var isCurrent = _tripIsCurrent(trip) || !!(opts && (opts.isActive || opts.isCurrent)) || !!(displayTrip && displayTrip._isActiveTrip);
    var isPast = _tripIsPast(trip);
    var isLoggedTrip = isCurrent ? false : !!(opts.isLogged || (trip && (trip._isLoggedTrip || trip.completedAt || trip.endTs || trip.archivedAt || trip.loggedAt || trip.source === 'history' || trip.source === 'trip_log' || trip.source === 'mission_history')));
    if (isCurrent) isPast = false;
    var sourcePlannedTripId = String((opts && (opts.sourcePlannedTripId || opts.plannedTripId)) || (trip && (trip.sourcePlannedTripId || trip.plannedTripId || trip.baseId || trip.id)) || '').split('@occ@')[0];
    var sourceOccurrenceDate = String((opts && (opts.sourceOccurrenceDate || opts.occurrenceKey || opts.occurrenceDate)) || (trip && (trip.sourceOccurrenceDate || trip.occurrenceKey || trip.occurrenceDate)) || '');
    var startLabel = isCurrent
      ? '<span aria-hidden="true" class="trip-detail-btn-ico">' + _tdSvg('svgPlay') + '</span><span>' + _esc(t('panel.history.resumeTrip', 'Resume trip')) + '</span>'
      : (isPast
        ? '<span>' + _esc(t('panel.tripDetail.startSimilarTrip', 'START SIMILAR TRIP')) + '</span>'
        : '<span aria-hidden="true" class="trip-detail-btn-ico">' + _tdSvg('svgRocket') + '</span><span>' + _esc(t('panel.history.replan', 'Start trip')) + '</span>');
    var moreLabel = t('panel.tripDetail.moreActions', 'More actions');
    // A trip currently in progress should be resumed, not edited from this detail view.
    var canEdit = !!(opts && typeof opts.onEdit === 'function' && !isCurrent && (opts.canEdit === true || (opts.canEdit !== false && !isPast)) && !opts.isActive);
    var canDelete = !!(opts && typeof opts.onDelete === 'function' && (opts.canDelete === true || opts.canDelete !== false));
    var menuHtml = '';
    if (isLoggedTrip) {
      menuHtml += '<button type="button" class="trip-detail-more-item trip-detail-view-history" data-trip-detail-view-history="1" role="menuitem"><span class="trip-detail-more-item-ico" aria-hidden="true">' + _tdSvg('svgHistory') + '</span><span>' + _esc(t('panel.tripDetail.viewInHistory', 'View in trip history')) + '</span></button>';
    }
    if (canEdit) {
      menuHtml += '<button type="button" class="trip-detail-more-item trip-detail-edit" data-trip-detail-edit="1" role="menuitem"><span class="trip-detail-more-item-ico" aria-hidden="true">' + _tdSvg('svgPencil') + '</span><span>' + _esc(t('panel.tripDetail.editEvent', 'Edit event')) + '</span></button>';
    }
    menuHtml += '<button type="button" class="trip-detail-more-item trip-detail-calendar" data-trip-detail-calendar="1" role="menuitem"><span class="trip-detail-more-item-ico" aria-hidden="true">' + _tdSvg('svgCalendar') + '</span><span>' + _esc(t('panel.history.calendar', 'Add to Google Calendar')) + '</span></button>';
    menuHtml += '<button type="button" class="trip-detail-more-item trip-detail-share" data-trip-detail-share="1" role="menuitem"><span class="trip-detail-more-item-ico" aria-hidden="true">' + _tdSvg('svgShare') + '</span><span>' + _esc(t('panel.history.share', 'Share')) + '</span></button>';
    if (canDelete) {
      menuHtml += '<button type="button" class="trip-detail-more-item trip-detail-more-item--danger trip-detail-delete" data-trip-detail-delete="1" role="menuitem"><span class="trip-detail-more-item-ico" aria-hidden="true">' + _tdSvg('svgTrash') + '</span><span>' + _esc(t('panel.tripDetail.deleteEvent', 'Delete event')) + '</span></button>';
    }
    var actionsHtml = '<div class="trip-detail-actions" data-trip-detail-actions="1">'
      + '<button type="button" class="panel-btn panel-btn-primary panel-btn-sm trip-detail-replan" data-trip-detail-replan="1">' + startLabel + '</button>'
      + '<div class="trip-detail-actions-more">'
      +   '<button type="button" class="panel-btn panel-btn-ghost panel-btn-sm trip-detail-more" data-trip-detail-more="1" aria-haspopup="menu" aria-expanded="false" aria-label="' + _esc(moreLabel) + '" title="' + _esc(moreLabel) + '"><span aria-hidden="true">' + _tdSvg('svgMore') + '</span></button>'
      +   '<div class="trip-detail-more-menu" data-trip-detail-menu="1" role="menu" aria-label="' + _esc(moreLabel) + '">' + menuHtml + '</div>'
      + '</div>'
      + '</div>';
    var inspector = window.globalRightInspector;
    if (!inspector || typeof inspector.openSubPanel !== 'function') return null;
    var overlay = inspector.openSubPanel('trip-detail', {
      title: tripDisplayName(displayTrip),
      icon: _tdSvg('svgBook'),
      props: { html: html, trip: trip },
      footerActions: actionsHtml
    });
    if (overlay) {
      var bodyEl = overlay.querySelector('.insp-subpanel-body');
      if (bodyEl && bodyEl.classList) bodyEl.classList.add('insp-subpanel-body--trip-detail');
      var moreBtn = overlay.querySelector('[data-trip-detail-more]');
      var menu = overlay.querySelector('[data-trip-detail-menu]');
      var moreWrap = overlay.querySelector('.trip-detail-actions-more');
      function closeMore() {
        if (menu) menu.classList.remove('is-open');
        if (moreBtn) moreBtn.setAttribute('aria-expanded', 'false');
      }
      if (moreBtn && menu) {
        moreBtn.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          var open = !menu.classList.contains('is-open');
          if (open) { menu.classList.add('is-open'); moreBtn.setAttribute('aria-expanded', 'true'); }
          else closeMore();
        });
        overlay.addEventListener('click', function (e) {
          var tEl = e && e.target;
          if (moreWrap && tEl && moreWrap.contains && moreWrap.contains(tEl)) return;
          closeMore();
        });
      }
      var viewHistoryBtn = overlay.querySelector('.trip-detail-view-history');
      if (viewHistoryBtn) {
        viewHistoryBtn.addEventListener('click', function () {
          closeMore();
          try {
            var inspector = window.globalRightInspector;
            // Close this trip-detail surface first. It may be an inspector
            // subpanel or a shared modal (e.g. opened from calendar).
            try { if (inspector && typeof inspector.closeSubPanel === 'function') inspector.closeSubPanel(); } catch (_) {}
            try {
              if (typeof window.globalHideSharedModal === 'function' && overlay && overlay.id) {
                window.globalHideSharedModal(overlay.id);
              }
            } catch (_) {}

            // Open Trip History in the inspector rail in fullscreen — same
            // destination as "Open Full Trip History". Never use
            // globalShowPanel('history'): it opens Trip History as a modal.
            var openedHistory = false;
            if (inspector) {
              try { if (typeof inspector.open === 'function') inspector.open(); } catch (_) {}
              if (typeof inspector.mountPanel === 'function') {
                try { openedHistory = !!inspector.mountPanel('trip-history', null, { fullscreen: true }); } catch (_) { openedHistory = false; }
              }
            }
            // No modal fallback: showing the history modal is explicitly not desired.

            var openJournalDetail = function () {
              try {
                var wrapper = null;
                if (typeof document !== 'undefined') {
                  wrapper = document.querySelector('#sheet-trip-history.rail-sheet-wrapper')
                    || (inspector && inspector.container && inspector.container.closest
                      ? inspector.container.closest('.rail-sheet-wrapper')
                      : null)
                    || document.querySelector('.rail-sheet-wrapper');
                }
                if (wrapper && wrapper.classList) wrapper.classList.add('fullscreen');
              } catch (_) {}
              try {
                var insp = window.globalRightInspector;
                var opened = false;
                if (insp && typeof insp.openSubPanel === 'function') {
                  try {
                    opened = !!insp.openSubPanel('journal', {
                      title: (typeof t === 'function' ? t('widget.trip.detailsTitle', 'Trip Details') : 'Trip Details'),
                      icon: '📓',
                      props: { mode: 'summary', readOnly: true, trip: trip }
                    });
                  } catch (_) { opened = false; }
                }
                if (!opened && window._sharedPanel && typeof window._sharedPanel.openTripDetail === 'function') {
                  window._sharedPanel.openTripDetail(trip, { isLogged: true });
                }
              } catch (_) {}
            };

            if (openedHistory) {
              // Let the history panel mount, then open the trip's journal detail.
              setTimeout(openJournalDetail, 120);
            } else {
              // Panel may not be registered yet in this context; retry briefly.
              setTimeout(openJournalDetail, 180);
            }
          } catch (_) { /* best-effort navigation */ }
        });
      }
      var editBtn = overlay.querySelector('.trip-detail-edit');
      if (editBtn) {
        editBtn.addEventListener('click', function () {
          closeMore();
          try {
            if (opts && typeof opts.onEdit === 'function') opts.onEdit(trip);
          } catch (_) { /* caller owns edit flow */ }
        });
      }
      var deleteBtn = overlay.querySelector('.trip-detail-delete');
      if (deleteBtn) {
        deleteBtn.addEventListener('click', function () {
          closeMore();
          try {
            var name = tripDisplayName(trip);
            var title = t('panel.tripDetail.deleteEventTitle', 'Delete event?');
            var message = t('panel.tripDetail.deleteEventBody', 'Delete “{name}”? This cannot be undone.').replace('{name}', name);
            var confirmLabel = t('panel.tripDetail.deleteEventConfirm', 'Delete');
            var cancelLabel = t('panel.tripDetail.deleteEventCancel', 'Cancel');
            var doDelete = function () {
              try { if (opts && typeof opts.onDelete === 'function') opts.onDelete(trip); } catch (_) {}
            };
            if (typeof window.globalShowConfirmDialogV2 === 'function') {
              window.globalShowConfirmDialogV2({
                title: title,
                message: message,
                confirmLabel: confirmLabel,
                cancelLabel: cancelLabel,
                iconHtml: _tdSvg('svgTrash'),
                type: 'danger',
                onConfirm: doDelete
              });
            } else if (typeof window.globalShowConfirmDialog === 'function') {
              window.globalShowConfirmDialog(title, message, confirmLabel, cancelLabel, doDelete);
            } else {
              // No canonical confirm dialog available; do not delete without confirmation.
            }
          } catch (_) { /* best-effort */ }
        });
      }
      var shareBtn = overlay.querySelector('.trip-detail-share');
      if (shareBtn) {
        shareBtn.addEventListener('click', function () { closeMore(); _tripDetailShare(trip); });
      }
      var calBtn = overlay.querySelector('.trip-detail-calendar');
      if (calBtn) {
        calBtn.addEventListener('click', function () { closeMore(); _tripDetailCalendar(trip); });
      }
      var replanBtn = overlay.querySelector('.trip-detail-replan');
      if (replanBtn) {
        replanBtn.addEventListener('click', function () {
          closeMore();
          _tripDetailReplan(trip, {
            sourcePlannedTripId: (!isPast && !isCurrent && !isLoggedTrip) ? sourcePlannedTripId : '',
            sourceOccurrenceDate: (!isPast && !isCurrent && !isLoggedTrip) ? sourceOccurrenceDate : '',
            startSimilar: !!(isPast || isLoggedTrip),
            isLogged: isLoggedTrip
          });
        });
      }
    }
    return overlay;
  }

  // ── Scroll survives a repaint ──────────────────────────────────────────
  // A panel's refresh replaces its host's innerHTML, which destroys every scroll
  // region INSIDE it: editing a row near the bottom of a table put the reader
  // back at row 1, and a horizontally scrolled matrix snapped back to its first
  // column. The host element itself survives (it is `.rail-sheet-body`), so each
  // scroller is put back by its PATH from the host — rows change INSIDE a
  // scroller, never above it, so the path holds across a rebuild even when the
  // item set did not.
  function _scrollPathOf(el, root) {
    var parts = [];
    var node = el;
    while (node && node !== root) {
      var parent = node.parentNode;
      if (!parent || !parent.children) return null;
      var idx = -1;
      for (var i = 0; i < parent.children.length; i++) {
        if (parent.children[i] === node) { idx = i; break; }
      }
      if (idx === -1) return null;
      parts.unshift(String(idx));
      node = parent;
    }
    return node === root ? parts.join('/') : null;
  }

  function _scrollNodeAt(root, path) {
    if (!root) return null;
    if (!path) return root;
    var node = root;
    var parts = path.split('/');
    for (var i = 0; i < parts.length; i++) {
      var kids = node && node.children;
      var next = kids ? kids[Number(parts[i])] : null;
      if (!next) return null;
      node = next;
    }
    return node;
  }

  /** Every scrolled element under `root`, as { path, top, left }. */
  function captureScroll(root) {
    var saved = [];
    if (!root) return saved;
    var nodes = [root];
    try {
      var all = typeof root.querySelectorAll === 'function' ? root.querySelectorAll('*') : null;
      if (all) for (var a = 0; a < all.length; a++) nodes.push(all[a]);
    } catch (_) { /* no query support: the host's own position still counts */ }
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var top = el.scrollTop || 0;
      var left = el.scrollLeft || 0;
      if (!top && !left) continue;
      var path = _scrollPathOf(el, root);
      if (path === null) continue;
      saved.push({ path: path, top: top, left: left });
    }
    return saved;
  }

  /** Put the captured positions back. A scroller that no longer exists is skipped. */
  function restoreScroll(root, saved) {
    if (!root || !saved || !saved.length) return;
    for (var i = 0; i < saved.length; i++) {
      var el = _scrollNodeAt(root, saved[i].path);
      if (!el) continue;
      try { if (el.scrollTop !== saved[i].top) el.scrollTop = saved[i].top; } catch (_) { }
      try { if (el.scrollLeft !== saved[i].left) el.scrollLeft = saved[i].left; } catch (_) { }
    }
  }

  /** Run `repaint` and put every scroller inside `root` back where it was. */
  function keepScroll(root, repaint) {
    var saved = captureScroll(root);
    try { return repaint(); }
    finally { restoreScroll(root, saved); }
  }

  window._sharedPanel = {
    foldSearch: foldSearch,
    searchMatches: searchMatches,
    // Scroll preservation around a repaint (see `keepScroll` above).
    captureScroll: captureScroll,
    restoreScroll: restoreScroll,
    keepScroll: keepScroll,
    // Existing (backward-compatible)
    injectSharedCss: injectSharedCss,

    // ── Location categories (single source of truth) ──
    categories: {
      CAT_EMOJI: CAT_EMOJI,
      CAT_HERO: CAT_HERO,
      CAT_IMAGES: CAT_IMAGES,
      SORTED_CATS: SORTED_CATS,
      ALL_CATS: ALL_CATS
    },
    buildViewToggle: buildViewToggle,
    wireViewToggle: wireViewToggle,
    buildOpenFullBtn: buildOpenFullBtn,
    wireOpenFullBtn: wireOpenFullBtn,
    applyLayout: applyLayout,
    buildPanelHeader: buildPanelHeader,

    // Canonical layout constants
    LAYOUT_CONDENSED: 'panel-layout-condensed',
    LAYOUT_INSPECTOR: 'panel-layout-inspector',
    LAYOUT_FULL: 'panel-layout-full',

    // ── NEW: Canonical list-panel builders ──
    buildHeroBanner: buildHeroBanner,
    buildPanelToolbar: buildPanelToolbar,
    buildCatChips: buildCatChips,
    buildBulkBar: buildBulkBar,
    buildEmptyState: buildEmptyState,
    buildCardWrapper: buildCardWrapper,
    buildTableRow: buildTableRow,
    buildEditFormLayout: buildEditFormLayout,
    buildDetailLayout: buildDetailLayout,
    buildLocationDetail: buildLocationDetail,

    // ── NEW: Canonical wiring helpers ──
    wireEditFormActions: wireEditFormActions,
    wireSearch: wireSearch,
    wireCatChips: wireCatChips,
    wireSelectAll: wireSelectAll,
    wireCardClicks: wireCardClicks,
    wireSortSeg: wireSortSeg,

    // ── i18n helpers ──
    t: t,
    applyI18n: applyI18n,
    categoryLabel: categoryLabel,

    // ── Shared trip-detail view (HistoryPanel) ──
    buildTripDetailHtml: buildTripDetailHtml,
    openTripDetail: openTripDetail,
    // Trip record → designer handoff (journal "Plan similar trip" + trip-detail
    // "Start trip"). Exported so no surface keeps a private second copy.
    tripDesignerSeed: tripDesignerSeed,
    planTripFromRecord: planTripFromRecord,
    // The start gate: exported so the rule is driven from ONE place and a test
    // can assert the boundary (today, +5, +6) without clicking a button.
    START_TRIP_MAX_DAYS: START_TRIP_MAX_DAYS,
    tripStartTooSoonBy: _tripStartTooSoonBy,
    tripDisplayName: tripDisplayName,
    tripLocationLabel: tripLocationLabel,
    tripStatSummary: tripStatSummary,
  };
})();
</script>
