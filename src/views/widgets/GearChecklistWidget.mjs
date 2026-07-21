/**
 * GearChecklistWidget.mjs — dashboard Essential Gear Checklist widget.
 * ======================================================================
 *
 * Shows a quick checklist of essential gear items with check/uncheck.
 * Reads/writes to td_gear_checklist in localStorage.
 *
 * Mount contract:
 *   window.mountGearChecklistWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountGearChecklistWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - NO `import` / `export` statements
 *   - Window-attached; tests use vm.runInContext
 */

(function () {
  'use strict';

  var DEFAULT_ITEMS = [
    { id: 'tent', label: 'Shelter / Tent', emoji: '🏕️' },
    { id: 'pack', label: 'Backpack', emoji: '🎒' },
    { id: 'sleep', label: 'Sleep System', emoji: '🛌' },
    { id: 'cook', label: 'Cook System', emoji: '🍳' },
    { id: 'water', label: 'Water Filter', emoji: '💧' },
    { id: 'firstaid', label: 'First Aid Kit', emoji: '🩹' },
  ];

  var TEMPLATE =
    '<div class="widget" role="region" style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'+
      '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">'+
        '<div style="display:flex;align-items:center;gap:8px;">'+
          '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">✅</span>'+
          '<span class="w-title" data-i18n="dashboard.widget.gearChecklist.title" style="">Gear Checklist</span>'+
        '</div>'+
        '<span class="w-meta" data-bind="gcl-progress" style="font-size:10px;font-weight:700;color:#10b981;background:rgba(16,185,129,0.12);padding:2px 7px;border-radius:999px;">0/6</span>'+
      '</div>'+
      '<div class="gcl-list" data-bind="gcl-list" style="display:flex;flex-direction:column;gap:4px;"></div>'+
    '</div>';

  var ITEM_HTML =
    '<label class="gcl-item" style="display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;cursor:pointer;transition:background 0.12s;">'+
      '<input type="checkbox" class="gcl-checkbox" data-gcl-id="ID" style="accent-color:var(--accent,#06b6d4);width:14px;height:14px;cursor:pointer;">'+
      '<span style="font-size:14px;flex-shrink:0;">EMOJI</span>'+
      '<span class="gcl-label" style="font-size:11px;color:var(--text-primary,#f8fafc);font-weight:600;flex:1;">LABEL</span>'+
    '</label>';

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n=\"([^\"]+)\"([^>]*)>([\s\S]*?)<\/\1>/gi,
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

  function mountGearChecklistWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = applyI18n(TEMPLATE, locale);

    var checklist = loadChecklist();
    var listEl = slotEl.querySelector('[data-bind="gcl-list"]');
    if (!listEl) return;

    var checkedCount = 0;
    var html = '';
    for (var i = 0; i < DEFAULT_ITEMS.length; i++) {
      var item = DEFAULT_ITEMS[i];
      var isChecked = checklist[item.id] === true;
      if (isChecked) checkedCount++;
      html += ITEM_HTML
        .replace('ID', item.id)
        .replace('EMOJI', item.emoji)
        .replace('LABEL', item.label)
        .replace('type="checkbox"', 'type="checkbox"' + (isChecked ? ' checked' : ''));
    }
    listEl.innerHTML = html;

    var progressEl = slotEl.querySelector('[data-bind="gcl-progress"]');
    if (progressEl) progressEl.textContent = checkedCount + '/' + DEFAULT_ITEMS.length;

    // Wire checkbox changes
    listEl.addEventListener('change', function (e) {
      var cb = e.target;
      if (!cb || !cb.classList.contains('gcl-checkbox')) return;
      var id = cb.getAttribute('data-gcl-id');
      if (!id) return;
      var state = loadChecklist();
      state[id] = cb.checked;
      saveChecklist(state);

      // Update progress
      var count = 0;
      var allCbs = listEl.querySelectorAll('.gcl-checkbox');
      allCbs.forEach(function (c) { if (c.checked) count++; });
      if (progressEl) progressEl.textContent = count + '/' + DEFAULT_ITEMS.length;
    });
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
