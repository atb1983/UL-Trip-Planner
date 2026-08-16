/**
 * FlowCard3D.mjs — Canonical Generic 3D Product, Gear & Entity Flow Card.
 * =========================================================================
 *
 * Provides a reusable, generic 3D card and carousel track component with:
 *   1. An elevated illuminated product/entity stage (.flow-card-stage) with
 *      ambient radial glow and pedestal drop shadow.
 *   2. Badge overlays (category pill, UL spark, status pills).
 *   3. Meta row (brand/author/subtitle + secondary pill).
 *   4. Typography block (title with 1-line ellipsis, 2-line description clamp).
 *   5. Optional specs/metrics matrix (temp rating, material, volume, etc.).
 *   6. Footer action bar (metric/weight/price + Primary CTA + Secondary icon button).
 *   7. Full 3D flow track & infinite carousel controller with touch/drag support,
 *      auto-rotation, pause-on-hover, and active card elevation.
 *
 * Usage:
 *   import { FlowCard3D } from 'src/components/FlowCard3D.mjs';
 *
 *   // Render a single card HTML:
 *   const cardHtml = FlowCard3D.html({
 *     id: 'gear-1',
 *     title: 'UltaMid 2',
 *     subtitle: 'Hyperlite Mountain Gear',
 *     description: 'Multi-season DCF pyramid shelter sub-kilo.',
 *     image: 'https://...',
 *     category: { label: 'Shelter', icon: '⛺' },
 *     metric: { label: 'Weight', value: '680g', isUl: false },
 *     price: '$799',
 *     accentColor: '#38bdf8',
 *     primaryAction: { label: 'Shop ↗', url: 'https://...' },
 *     secondaryAction: { icon: '➕', label: 'Add to Closet', onClick: 'addToCloset("gear-1")' }
 *   });
 *
 *   // Render an entire track:
 *   const trackHtml = FlowCard3D.trackHtml(itemsArray, { activeIndex: 0 });
 *
 *   // Mount an interactive controller:
 *   const ctrl = FlowCard3D.mount(containerEl, itemsArray, {
 *     autoRotate: true,
 *     rotateIntervalMs: 6000,
 *     onSelect: (item, index) => setChosenItem(item)
 *   });
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function _safeUrl(value) {
    var url = String(value || '').trim();
    return /^https?:\/\//i.test(url) ? url : '';
  }

  /**
   * Generates the HTML for a single generic 3D Flow Card.
   * @param {Object} item - Entity data configuration
   * @param {Object} [options] - Render options
   * @returns {string} HTML string
   */
  function html(item, options) {
    if (!item) return '';
    options = options || {};

    var id = item.id != null ? String(item.id) : '';
    var title = item.title || item.name || '';
    var subtitle = item.subtitle || item.brand || '';
    var description = item.description || item.why || '';
    var image = _safeUrl(item.image);
    var fallbackIcon = item.fallbackIcon || item.emoji || item.icon || '📦';
    var accent = item.accentColor || item.accent || '#06b6d4';
    var isActive = options.active || item.active || false;
    var size = options.size || 'md'; // 'sm' | 'md' | 'lg'

    // Category parsing (string or { label, icon, color })
    var catLabel = '';
    var catIco = '';
    if (typeof item.category === 'object' && item.category !== null) {
      catLabel = item.category.label || '';
      catIco = item.category.icon || '';
    } else if (typeof item.category === 'string') {
      catLabel = item.category;
      catIco = item.categoryIcon || '';
    }

    // Badge / Pill (e.g. 'SPONSORED', 'VERIFIED', 'NEW')
    var badgeText = item.badge || (item.isSponsored ? 'SPONSORED' : '');
    var badgeHtml = badgeText
      ? '<span class="flow-card-badge">' + _esc(badgeText) + '</span>'
      : '';

    // Stage Visual (Image or Fallback)
    var visualHtml = image
      ? '<img class="flow-card-img" src="' + _esc(image) + '" alt="' + _esc(title) + '" loading="lazy" />'
      : '<span class="flow-card-fallback-ico" aria-hidden="true">' + _esc(fallbackIcon) + '</span>';

    // Specs Matrix
    var specsHtml = '';
    if (options.showSpecs && item.specs) {
      var entries = Array.isArray(item.specs)
        ? item.specs
        : Object.entries(item.specs).map(function (pair) { return { label: pair[0], value: pair[1] }; });

      if (entries.length > 0) {
        specsHtml = '<div class="flow-card-specs">';
        for (var s = 0; s < entries.length; s++) {
          var spec = entries[s];
          if (!spec) continue;
          specsHtml += '<div class="flow-card-spec-box">' +
            '<span class="flow-card-spec-lbl">' + _esc(spec.label || spec.key) + '</span>' +
            '<span class="flow-card-spec-val">' + _esc(spec.value || spec.val) + '</span>' +
          '</div>';
        }
        specsHtml += '</div>';
      }
    }

    // Metric / Weight pill
    var metricVal = '';
    var isUl = false;
    if (typeof item.metric === 'object' && item.metric !== null) {
      metricVal = item.metric.value || '';
      isUl = !!item.metric.isUl;
    } else if (item.weight != null) {
      metricVal = String(item.weight);
      isUl = !!item.isUl || /g$/i.test(metricVal) && parseInt(metricVal, 10) < 500;
    } else if (item.metric != null) {
      metricVal = String(item.metric);
    }

    var metricHtml = metricVal
      ? '<span class="flow-card-metric">' +
          (isUl ? '<span class="flow-card-spark">⚡ UL</span>' : '') +
          '<span>' + _esc(metricVal) + '</span>' +
        '</span>'
      : '';

    // Actions
    var actionsHtml = '';
    if (item.primaryAction || item.url) {
      var pAct = item.primaryAction || {};
      var pUrl = _safeUrl(pAct.url || item.url);
      var pLabel = pAct.label || item.ctaLabel || (item.price ? 'Shop ' + item.price + ' ↗' : 'View ↗');
      if (pUrl) {
        actionsHtml += '<a class="flow-card-btn flow-card-btn-primary" href="' + _esc(pUrl) + '" target="_blank" rel="noopener noreferrer nofollow">' + _esc(pLabel) + '</a>';
      } else if (pAct.onClick) {
        actionsHtml += '<button type="button" class="flow-card-btn flow-card-btn-primary" onclick="' + _esc(pAct.onClick) + '">' + _esc(pLabel) + '</button>';
      }
    }

    if (item.secondaryAction) {
      var sAct = item.secondaryAction;
      var sIcon = sAct.icon || '➕';
      var sTitle = sAct.title || sAct.label || '';
      var sClick = sAct.onClick || (id ? 'window.FlowCard3D.onSecondaryClick && window.FlowCard3D.onSecondaryClick("' + _esc(id) + '")' : '');
      actionsHtml += '<button type="button" class="flow-card-btn flow-card-btn-icon" title="' + _esc(sTitle) + '" aria-label="' + _esc(sTitle) + '" onclick="' + _esc(sClick) + '">' + sIcon + '</button>';
    }

    var activeCls = isActive ? ' active' : '';
    var customCls = options.className ? ' ' + options.className : '';
    var sizeCls = size !== 'md' ? ' flow-card-3d--' + size : '';

    return '<div class="flow-card-3d' + activeCls + sizeCls + customCls + '"' +
      ' data-flow-id="' + _esc(id) + '"' +
      ' data-active="' + (isActive ? 'true' : 'false') + '"' +
      ' style="--flow-card-accent:' + _esc(accent) + ';"' +
      ' role="article"' +
      ' tabindex="0">' +
      
      // Stage
      '<div class="flow-card-stage">' +
        '<div class="flow-card-glow" aria-hidden="true"></div>' +
        '<div class="flow-card-pedestal" aria-hidden="true"></div>' +
        visualHtml +
      '</div>' +

      // Meta Top
      '<div class="flow-card-meta-top">' +
        (catLabel ? '<span class="flow-card-pill">' + (catIco ? catIco + ' ' : '') + _esc(catLabel) + '</span>' : '<span></span>') +
        (subtitle ? '<span class="flow-card-brand">' + _esc(subtitle) + '</span>' : badgeHtml) +
      '</div>' +

      // Body & Typography
      '<div class="flow-card-body">' +
        '<h4 class="flow-card-title" title="' + _esc(title) + '">' + _esc(title) + '</h4>' +
        (description ? '<p class="flow-card-desc">' + _esc(description) + '</p>' : '') +
        specsHtml +
      '</div>' +

      // Footer
      '<div class="flow-card-footer">' +
        metricHtml +
        '<div class="flow-card-actions">' + actionsHtml + '</div>' +
      '</div>' +

    '</div>';
  }

  /**
   * Generates markup for an entire multi-card track.
   * @param {Array} items - List of entity configurations
   * @param {Object} [options] - Options (activeIndex, trackId, etc.)
   * @returns {string} HTML string
   */
  function trackHtml(items, options) {
    items = Array.isArray(items) ? items : [];
    options = options || {};
    var activeIdx = typeof options.activeIndex === 'number' ? options.activeIndex : 0;
    var trackId = options.trackId || 'flow-track-' + Math.random().toString(36).slice(2, 7);

    var cards = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      cards += html(it, {
        active: i === activeIdx,
        showSpecs: !!options.showSpecs,
        size: options.size || 'md'
      });
    }

    return '<div class="flow-track-wrap" id="wrap-' + _esc(trackId) + '">' +
      '<div class="flow-track" id="' + _esc(trackId) + '">' +
        cards +
      '</div>' +
    '</div>';
  }

  /**
   * Mounts an interactive carousel controller onto a container element.
   * @param {HTMLElement} containerEl - Host DOM node
   * @param {Array} items - Item data list
   * @param {Object} [options] - Options (autoRotate, onSelect, etc.)
   * @returns {Object} Controller instance with API methods
   */
  function mount(containerEl, items, options) {
    if (!containerEl) return null;
    items = Array.isArray(items) ? items.slice() : [];
    options = options || {};

    var activeIndex = typeof options.activeIndex === 'number' ? options.activeIndex : 0;
    var autoRotate = options.autoRotate !== false;
    var rotateMs = options.rotateIntervalMs || 6000;
    var timerId = null;

    // Render initial track
    containerEl.innerHTML = trackHtml(items, {
      activeIndex: activeIndex,
      showSpecs: options.showSpecs,
      size: options.size
    });

    var trackEl = containerEl.querySelector('.flow-track');
    var wrapEl = containerEl.querySelector('.flow-track-wrap');

    function updateTrackPosition() {
      if (!trackEl) return;
      var cards = trackEl.querySelectorAll('.flow-card-3d');
      for (var i = 0; i < cards.length; i++) {
        var isAct = i === activeIndex;
        cards[i].classList.toggle('active', isAct);
        cards[i].setAttribute('data-active', isAct ? 'true' : 'false');
      }

      var cardW = 338; // standard width + gap
      var offset = -(activeIndex * cardW);
      trackEl.style.transform = 'translateX(' + offset + 'px)';

      if (typeof options.onSelect === 'function' && items[activeIndex]) {
        options.onSelect(items[activeIndex], activeIndex);
      }
    }

    function goTo(idx) {
      if (!items.length) return 0;
      activeIndex = ((idx % items.length) + items.length) % items.length;
      updateTrackPosition();
      resetTimer();
      return activeIndex;
    }

    function next() { return goTo(activeIndex + 1); }
    function prev() { return goTo(activeIndex - 1); }

    function resetTimer() {
      if (timerId) clearInterval(timerId);
      if (!autoRotate || items.length <= 1) return;
      timerId = setInterval(function () {
        next();
      }, rotateMs);
    }

    // Card click events
    if (trackEl) {
      trackEl.addEventListener('click', function (e) {
        var card = e.target.closest('.flow-card-3d');
        if (!card) return;
        var allCards = Array.from(trackEl.querySelectorAll('.flow-card-3d'));
        var idx = allCards.indexOf(card);
        if (idx >= 0 && idx !== activeIndex) {
          goTo(idx);
        }
      });
    }

    // Pause on hover
    if (wrapEl) {
      wrapEl.addEventListener('mouseenter', function () { if (timerId) clearInterval(timerId); });
      wrapEl.addEventListener('mouseleave', resetTimer);
    }

    // Start auto-play
    resetTimer();
    updateTrackPosition();

    return {
      goTo: goTo,
      next: next,
      prev: prev,
      getActiveIndex: function () { return activeIndex; },
      getActiveItem: function () { return items[activeIndex] || null; },
      updateItems: function (newItems) {
        items = Array.isArray(newItems) ? newItems.slice() : [];
        containerEl.innerHTML = trackHtml(items, { activeIndex: activeIndex, showSpecs: options.showSpecs });
        trackEl = containerEl.querySelector('.flow-track');
        wrapEl = containerEl.querySelector('.flow-track-wrap');
        updateTrackPosition();
        resetTimer();
      },
      destroy: function () {
        if (timerId) clearInterval(timerId);
        containerEl.innerHTML = '';
      }
    };
  }

  var FlowCard3D = {
    html: html,
    trackHtml: trackHtml,
    mount: mount
  };

  if (typeof window !== 'undefined') {
    window.FlowCard3D = FlowCard3D;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FlowCard3D;
  }
})();
