/**
 * GearChecklistWidget.mjs — reskinned dashboard Gear Checklist widget.
 * ======================================================================
 *
 * Two-mode checklist:
 *   ACTIVE TRIP — 6 essential items + progress bar + "Open Gear Closet" CTA.
 *   NO TRIP     — 6 essential items + general packing tip + "Plan a Trip" CTA.
 *
 * Reads/writes to td_gear_checklist in localStorage. Detects active trip
 * via window.lastApiResult && !window.isMissionCompleted (standard pattern).
 *
 * Mount contract:
 *   window.mountGearChecklistWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *     props.hasActiveTrip: boolean override (default: auto-detect)
 *   window.unmountGearChecklistWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - NO `import` / `export` statements (GAS include-pipeline).
 *   - Window-attached; tests use vm.runInContext.
 */

(function () {
  'use strict';

  var DEFAULT_ITEMS = [
    { id: 'tent', label: 'Shelter / Tent', emoji: '\uD83C\uDFD5\uFE0F' },
    { id: 'pack', label: 'Backpack', emoji: '\uD83C\uDF92' },
    { id: 'sleep', label: 'Sleep System', emoji: '\uD83D\uDECC' },
    { id: 'cook', label: 'Cook System', emoji: '\uD83C\uDF73' },
    { id: 'water', label: 'Water Filter', emoji: '\uD83D\uDCA7' },
    { id: 'firstaid', label: 'First Aid Kit', emoji: '\uD83E\uDE79' },
  ];

  var PACKING_TIPS = [
    'Keep your 10 essentials packed and ready to go at all times.',
    'Weigh every item in your pack — you might be surprised what weighs the most.',
    'Layer your clothing system: base layer, mid layer, and weather shell.',
    'A dry bag inside your pack keeps critical gear protected from rain.',
    'Test all gear at home before you hit the trail — not on day one.',
    'Mark which gear you actually use each trip — it reveals what to leave behind.',
    'Replace worn gear before it fails on trail — prevention over repair.',
  ];

  var ITEM_HTML =
    '<label class="gcl-item IS_CHECKED_CLASS">'+
      '<input type="checkbox" class="gcl-checkbox" data-gcl-id="ID" IS_CHECKED_ATTR>'+
      '<span class="gcl-emoji" aria-hidden="true">EMOJI</span>'+
      '<span class="gcl-label">LABEL</span>'+
    '</label>';

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  function loadChecklist() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return {};
      var raw = window.localStorage.getItem('td_gear_checklist');
      if (!raw) return {};
      var data = JSON.parse(raw);
      return (data && typeof data === 'object') ? data : {};
    } catch (_) { return {}; }
  }

  function saveChecklist(state) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('td_gear_checklist', JSON.stringify(state));
      }
    } catch (_) {}
  }

  function isActiveTrip() {
    try {
      return !!(window.lastApiResult && !window.isMissionCompleted);
    } catch (_) { return false; }
  }

  function pickRandomTip() {
    return PACKING_TIPS[Math.floor(Math.random() * PACKING_TIPS.length)];
  }

  function buildItemsHtml(checklist) {
    var html = '';
    for (var i = 0; i < DEFAULT_ITEMS.length; i++) {
      var item = DEFAULT_ITEMS[i];
      var isChecked = checklist[item.id] === true;
      html += ITEM_HTML
        .replace('IS_CHECKED_CLASS', isChecked ? 'gcl-checked' : '')
        .replace('ID', item.id)
        .replace('IS_CHECKED_ATTR', isChecked ? 'checked' : '')
        .replace('EMOJI', item.emoji)
        .replace('LABEL', item.label);
    }
    return html;
  }

  function mountGearChecklistWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    var hasActiveTrip = (props.hasActiveTrip !== undefined)
      ? !!props.hasActiveTrip : isActiveTrip();
    var checklist = loadChecklist();

    // Count checked
    var checkedCount = 0;
    for (var ci = 0; ci < DEFAULT_ITEMS.length; ci++) {
      if (checklist[DEFAULT_ITEMS[ci].id] === true) checkedCount++;
    }

    // ── Build header ──
    var title = hasActiveTrip ? 'Gear Checklist' : 'Packing Essentials';
    var emoji = hasActiveTrip ? '\uD83C\uDF92' : '\uD83D\uDCCB';
    var metaHtml;
    if (hasActiveTrip) {
      metaHtml = '<span data-bind="gcl-progress" class="w-meta success" style="white-space:nowrap;">'
        + checkedCount + '/' + DEFAULT_ITEMS.length + '</span>';
    } else {
      metaHtml = '<span class="w-meta" style="white-space:nowrap;">'
        + DEFAULT_ITEMS.length + ' essentials</span>';
    }
    var headerHtml = window.BaseWidget.header(emoji, title, null, { metaHtml: metaHtml });

    // ── Build body ──
    var body = '';

    // Progress bar (active trip only)
    if (hasActiveTrip) {
      var pct = Math.round((checkedCount / DEFAULT_ITEMS.length) * 100);
      body += '<div class="gcl-progress-wrap">'
        + '<div class="gcl-progress-bar-bg">'
        +   '<div class="gcl-progress-bar-fill" data-bind="gcl-fill" style="width:' + pct + '%;"></div>'
        + '</div>'
        + '<span class="gcl-progress-text" data-bind="gcl-progress-text">'
        +   checkedCount + '/' + DEFAULT_ITEMS.length + '</span>'
        + '</div>';
    }

    // Item list
    body += '<div class="gcl-list" data-bind="gcl-list">'
      + buildItemsHtml(checklist)
      + '</div>';

    // Tip card (no-trip mode only)
    if (!hasActiveTrip) {
      var tip = pickRandomTip();
      body += '<div class="gcl-tip">'
        + '<span class="gcl-tip-ico">\uD83D\uDCA1</span>'
        + '<span class="gcl-tip-text">' + tip + '</span>'
        + '</div>';
    }

    // CTA button
    var ctaText = hasActiveTrip
      ? '\uD83D\uDCE6 Open Gear Closet'
      : '\uD83D\uDE80 Plan a Trip';
    body += '<button type="button" class="gcl-cta" id="gcl-action-btn">' + ctaText + '</button>';

    slotEl.innerHTML = applyI18n(window.BaseWidget.container(headerHtml + body), locale);

    // ── Wire checkbox changes ──
    var listEl = slotEl.querySelector('[data-bind="gcl-list"]');
    var progressEl = slotEl.querySelector('[data-bind="gcl-progress"]');
    var fillEl = slotEl.querySelector('[data-bind="gcl-fill"]');
    var textEl = slotEl.querySelector('[data-bind="gcl-progress-text"]');

    function updateProgress() {
      if (!listEl) return;
      var cbs = listEl.querySelectorAll('.gcl-checkbox');
      var count = 0;
      for (var j = 0; j < cbs.length; j++) { if (cbs[j].checked) count++; }
      if (progressEl) progressEl.textContent = count + '/' + DEFAULT_ITEMS.length;
      if (fillEl) fillEl.style.width = Math.round((count / DEFAULT_ITEMS.length) * 100) + '%';
      if (textEl) textEl.textContent = count + '/' + DEFAULT_ITEMS.length;
      // Toggle checked class on item labels
      for (var jj = 0; jj < cbs.length; jj++) {
        var label = cbs[jj].closest ? cbs[jj].closest('.gcl-item') : null;
        if (label) {
          if (cbs[jj].checked) label.classList.add('gcl-checked');
          else label.classList.remove('gcl-checked');
        }
      }
    }

    if (listEl && typeof listEl.addEventListener === 'function') {
      listEl.addEventListener('change', function (e) {
        var cb = e.target;
        if (!cb || !cb.classList.contains('gcl-checkbox')) return;
        var id = cb.getAttribute('data-gcl-id');
        if (!id) return;
        var state = loadChecklist();
        state[id] = cb.checked;
        saveChecklist(state);
        updateProgress();
      });
    }

    // ── Wire CTA ──
    var cta = slotEl.querySelector('#gcl-action-btn');
    if (cta && typeof cta.addEventListener === 'function') {
      cta.addEventListener('click', function () {
        if (hasActiveTrip) {
          if (typeof window !== 'undefined' && window.globalRightInspector &&
              typeof window.globalRightInspector.mountPanel === 'function') {
            try { window.globalRightInspector.mountPanel('gear-closet'); } catch (_) {}
          } else if (typeof window.globalShowPanel === 'function') {
            try { window.globalShowPanel('gear'); } catch (_) {}
          }
        } else {
          if (typeof window.globalStartNewTrip === 'function') {
            try { window.globalStartNewTrip(); } catch (_) {}
          } else if (typeof window.globalShowPanel === 'function') {
            try { window.globalShowPanel('designer'); } catch (_) {}
          }
        }
      });
    }
  }

  function unmountGearChecklistWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountGearChecklistWidget = mountGearChecklistWidget;
    window.unmountGearChecklistWidget = unmountGearChecklistWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearChecklist', {
        mount: mountGearChecklistWidget,
        unmount: unmountGearChecklistWidget
      });
    }
  }
})();
