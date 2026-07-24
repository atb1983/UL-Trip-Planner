/**
 * GearChecklistWidget.mjs — reskinned dashboard Gear Checklist widget.
 * ======================================================================
 *
 * Two-mode design using app design tokens:
 *   ACTIVE TRIP — 6 essential items + progress bar + "Open Gear Closet" CTA.
 *   NO TRIP     — packing essentials overview + tip card + "Plan a Trip" CTA.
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
 *   - Uses window.BaseWidget for consistent header/container chrome.
 *   - Styled with CSS custom properties from _tokens.css.
 */

(function () {
  'use strict';

  // ─── Constants ─────────────────────────────────────────────────────────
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
    'A 3-season sleep system paired with a bivvy bag shaves serious grams.',
    'Your cook pot doubles as your mug — ditch the separate cup.',
    'Ditch the stuff sacks: let your gear nest freely in the pack.',
  ];

  // ─── Helpers ────────────────────────────────────────────────────────────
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

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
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

  // ─── i18n walker ──────────────────────────────────────────────────────
  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n=\"([^\"]+)\"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
  }

  // ─── Build active-trip checklist items HTML ────────────────────────────
  function buildItemsHtml(checklist) {
    var html = '';
    for (var i = 0; i < DEFAULT_ITEMS.length; i++) {
      var item = DEFAULT_ITEMS[i];
      var isChecked = checklist[item.id] === true;
      html +=
        '<label class="gcl-item" style="display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:var(--radius-sm,8px);cursor:pointer;transition:background 0.15s,opacity 0.15s;' +
          (isChecked ? 'opacity:0.55;' : '') + '"' +
        '>' +
          '<input type="checkbox" class="gcl-checkbox" data-gcl-id="' + _esc(item.id) + '"' +
            (isChecked ? ' checked' : '') +
            ' style="width:16px;height:16px;flex-shrink:0;accent-color:var(--accent-green,#10b981);cursor:pointer;border-radius:4px;">' +
          '<span style="font-size:14px;line-height:1;flex-shrink:0;" aria-hidden="true">' + item.emoji + '</span>' +
          '<span style="font-size:11px;font-weight:600;color:var(--text-primary,#f8fafc);flex:1;min-width:0;text-decoration:' + (isChecked ? 'line-through' : 'none') + ';text-decoration-color:rgba(255,255,255,0.2);">' +
            _esc(item.label) +
          '</span>' +
          (isChecked ? '<span style="font-size:9px;color:var(--success,#10b981);font-weight:800;">✓</span>' : '') +
        '</label>';
    }
    return html;
  }

  // ─── Build idle-mode gear category cards ──────────────────────────────
  function buildCategoryGrid() {
    var html = '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:10px;">';
    var categories = [
      { emoji: '\uD83C\uDFD5\uFE0F', label: 'Shelter', color: '#3b82f6' },
      { emoji: '\uD83C\uDF92', label: 'Pack', color: '#a78bfa' },
      { emoji: '\uD83D\uDECC', label: 'Sleep', color: '#06b6d4' },
      { emoji: '\uD83C\uDF73', label: 'Cook', color: '#f59e0b' },
      { emoji: '\uD83D\uDCA7', label: 'Water', color: '#10b981' },
      { emoji: '\uD83E\uDE79', label: 'First Aid', color: '#ef4444' },
    ];
    for (var i = 0; i < categories.length; i++) {
      var c = categories[i];
      html +=
        '<div style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 6px;border-radius:var(--radius-sm,8px);background:' +
          'rgba(' + hexToRgb(c.color) + ',0.08);border:1px solid rgba(' + hexToRgb(c.color) + ',0.15);' +
        '">' +
          '<span style="font-size:20px;line-height:1;">' + c.emoji + '</span>' +
          '<span style="font-size:8px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.3px;text-align:center;">' +
            _esc(c.label) +
          '</span>' +
        '</div>';
    }
    html += '</div>';
    return html;
  }

  function hexToRgb(hex) {
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    return r + ',' + g + ',' + b;
  }

  // ─── Main mount function ──────────────────────────────────────────────
  function mountGearChecklistWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    var hasActiveTrip = (props.hasActiveTrip !== undefined)
      ? !!props.hasActiveTrip : isActiveTrip();
    var checklist = loadChecklist();

    // Count checked items
    var checkedCount = 0;
    for (var ci = 0; ci < DEFAULT_ITEMS.length; ci++) {
      if (checklist[DEFAULT_ITEMS[ci].id] === true) checkedCount++;
    }

    // ── Decide mode ──
    var title = hasActiveTrip ? 'Gear Checklist' : 'Packing Essentials';
    var emoji = hasActiveTrip ? '\uD83C\uDF92' : '\uD83D\uDCCB';
    var metaHtml;
    if (hasActiveTrip) {
      metaHtml = '<span class="w-meta" style="background:linear-gradient(135deg,rgba(16,185,129,0.15),rgba(5,150,105,0.10));border:1px solid rgba(16,185,129,0.25);color:var(--accent-green,#10b981);">' +
        checkedCount + '/' + DEFAULT_ITEMS.length + '</span>';
    } else {
      metaHtml = '<span class="w-meta" style="background:linear-gradient(135deg,rgba(6,182,212,0.15),rgba(8,145,178,0.10));border:1px solid rgba(6,182,212,0.25);color:var(--accent,#06b6d4);">' +
        DEFAULT_ITEMS.length + ' essentials</span>';
    }

    var headerHtml = window.BaseWidget.header(emoji, title, null, { metaHtml: metaHtml });

    // ── Build body ──
    var body = '';

    if (hasActiveTrip) {
      // ── ACTIVE TRIP MODE ──
      var pct = Math.round((checkedCount / DEFAULT_ITEMS.length) * 100);

      // Progress bar
      body +=
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;padding:0 2px;">' +
          '<div style="flex:1;height:5px;border-radius:99px;background:rgba(255,255,255,0.06);overflow:hidden;">' +
            '<div class="gcl-progress-fill" data-bind="gcl-fill" style="height:100%;width:' + pct + '%;border-radius:99px;background:linear-gradient(90deg,var(--accent-green,#10b981),var(--accent,#06b6d4));transition:width 0.4s ease;box-shadow:0 0 8px rgba(16,185,129,0.25);"></div>' +
          '</div>' +
          '<span class="gcl-progress-text" data-bind="gcl-progress-text" style="font-size:10px;font-weight:800;color:var(--accent-green,#10b981);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap;">' +
            checkedCount + '/' + DEFAULT_ITEMS.length +
          '</span>' +
        '</div>';

      // Checklist items
      body +=
        '<div class="gcl-list" data-bind="gcl-list" style="background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);padding:4px 0;margin-bottom:4px;">' +
          buildItemsHtml(checklist) +
        '</div>';

      // CTA
      body +=
        '<button type="button" id="gcl-action-btn" style="display:flex;align-items:center;justify-content:center;gap:6px;width:100%;padding:8px 12px;margin-top:6px;border-radius:var(--radius-sm,8px);background:linear-gradient(135deg,rgba(16,185,129,0.12),rgba(5,150,105,0.06));border:1px solid rgba(16,185,129,0.25);color:var(--accent-green,#10b981);font-size:10.5px;font-weight:700;cursor:pointer;font-family:inherit;transition:all 0.15s ease;"' +
          ' onmouseover="this.style.background=\'linear-gradient(135deg,rgba(16,185,129,0.18),rgba(5,150,105,0.10))\';this.style.borderColor=\'rgba(16,185,129,0.35)\';this.style.transform=\'translateY(-1px)\'"' +
          ' onmouseout="this.style.background=\'linear-gradient(135deg,rgba(16,185,129,0.12),rgba(5,150,105,0.06))\';this.style.borderColor=\'rgba(16,185,129,0.25)\';this.style.transform=\'none\'"' +
        '>' +
          '\uD83D\uDCE6 <span>Open Gear Closet</span>' +
        '</button>';

    } else {
      // ── IDLE MODE (no active trip) ──
      // Intro text
      body +=
        '<div style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.5;margin-bottom:10px;padding:0 2px;">' +
          'These <strong style="color:var(--text-primary,#f8fafc);">6 core categories</strong> form the foundation of every ultralight packing list. Tick them off before every trip.' +
        '</div>';

      // Category grid
      body += buildCategoryGrid();

      // Tip card
      var tip = pickRandomTip();
      body +=
        '<div style="display:flex;align-items:flex-start;gap:8px;padding:10px 12px;margin-bottom:8px;border-radius:var(--radius-sm,8px);background:linear-gradient(135deg,rgba(6,182,212,0.08),rgba(59,130,246,0.04));border:1px solid rgba(6,182,212,0.15);">' +
          '<span style="font-size:14px;line-height:1.3;flex-shrink:0;">\uD83D\uDCA1</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-size:8px;font-weight:700;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:2px;">Pro Tip</div>' +
            '<div style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.45;">' + _esc(tip) + '</div>' +
          '</div>' +
        '</div>';

      // CTA
      body +=
        '<button type="button" id="gcl-action-btn" style="display:flex;align-items:center;justify-content:center;gap:6px;width:100%;padding:8px 12px;border-radius:var(--radius-sm,8px);background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06));border:1px solid rgba(6,182,212,0.25);color:var(--accent,#06b6d4);font-size:10.5px;font-weight:700;cursor:pointer;font-family:inherit;transition:all 0.15s ease;"' +
          ' onmouseover="this.style.background=\'linear-gradient(135deg,rgba(6,182,212,0.18),rgba(8,145,178,0.10))\';this.style.borderColor=\'rgba(6,182,212,0.35)\';this.style.transform=\'translateY(-1px)\'"' +
          ' onmouseout="this.style.background=\'linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06))\';this.style.borderColor=\'rgba(6,182,212,0.25)\';this.style.transform=\'none\'"' +
        '>' +
          '\uD83D\uDE80 <span>Plan a Trip</span>' +
        '</button>';
    }

    // ── Assemble widget ──
    slotEl.innerHTML = applyI18n(
      window.BaseWidget.container(headerHtml + '<div class="widget-body" style="padding:2px 0 0;">' + body + '</div>', 'gear-checklist-widget'),
      locale
    );

    // ── Wire checkbox changes (active trip mode only) ──
    if (hasActiveTrip) {
      var listEl = slotEl.querySelector('[data-bind="gcl-list"]');
      var fillEl = slotEl.querySelector('[data-bind="gcl-fill"]');
      var textEl = slotEl.querySelector('[data-bind="gcl-progress-text"]');

      function updateProgress() {
        if (!listEl) return;
        var cbs = listEl.querySelectorAll('.gcl-checkbox');
        var count = 0;
        for (var j = 0; j < cbs.length; j++) { if (cbs[j].checked) count++; }
        var pct = Math.round((count / DEFAULT_ITEMS.length) * 100);
        if (fillEl) fillEl.style.width = pct + '%';
        if (textEl) textEl.textContent = count + '/' + DEFAULT_ITEMS.length;
        // Update label styling + checkmark
        for (var jj = 0; jj < cbs.length; jj++) {
          var itemRow = cbs[jj].closest ? cbs[jj].closest('.gcl-item') : null;
          if (itemRow) {
            var labelSpan = itemRow.querySelector('span:nth-child(3)');
            var checkSpan = itemRow.querySelector('span:nth-child(4)');
            if (cbs[jj].checked) {
              itemRow.style.opacity = '0.55';
              if (labelSpan) labelSpan.style.textDecoration = 'line-through';
              if (labelSpan) labelSpan.style.textDecorationColor = 'rgba(255,255,255,0.2)';
              if (!checkSpan) {
                var cs = document.createElement('span');
                cs.style.cssText = 'font-size:9px;color:var(--success,#10b981);font-weight:800;';
                cs.textContent = '\u2713';
                itemRow.appendChild(cs);
              }
            } else {
              itemRow.style.opacity = '1';
              if (labelSpan) labelSpan.style.textDecoration = 'none';
              if (checkSpan) checkSpan.remove();
            }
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

  // ─── Window-attachment ────────────────────────────────────────────────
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
