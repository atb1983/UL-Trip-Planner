/**
 * MissionTipsWidget.mjs — dashboard Mission Tips widget.
 * ========================================================
 *
 * Shows rotating ultralight backpacking tips with auto-rotate.
 * Users can pause on hover and click for the next tip.
 *
 * Mount contract:
 *   window.mountMissionTipsWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountMissionTipsWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - NO `import` / `export` statements
 *   - Window-attached; tests use vm.runInContext
 */

(function () {
  'use strict';

  var TIPS = [
    { emoji: "\U0001f392", title: "Pack Light", body: "Every gram counts. Aim for a base weight under 4.5 kg (10 lbs)." },
    { emoji: "\U0001f4a7", title: "Hydrate Smart", body: "Drink before you feel thirsty. Carry at least 1L per 5 km of hiking." },
    { emoji: "\U0001f97e", title: "Break In Boots", body: "Never hike a new route in untested footwear. 50 km of break-in minimum." },
    { emoji: "\U0001f321", title: "Layer Up", body: "Merino base + fleece mid + wind shell covers 90% of three-season conditions." },
    { emoji: "\U0001f36b", title: "Calorie Density", body: "Aim for 125–150 cal/oz. Nuts, nut butters, and olive oil are your friends." },
    { emoji: "\U0001f50b", title: "Power Management", body: "Keep devices in airplane mode. A 10,000 mAh pack lasts 5–7 days for GPS + phone." },
    { emoji: "\U0001f9ed", title: "Know Your Route", body: "Download offline maps before you leave. Cell service is unreliable in the backcountry." },
    { emoji: "\U0001f319", title: "Sleep Warm", body: "A pad with R-value over 4.0 and a quilt rated 10F below expected temps." },
    { emoji: "\U0001f489", title: "First Aid Basics", body: "Carry blister care, ibuprofen, antihistamines, and an emergency blanket." },
    { emoji: "\U0001f304", title: "Start Early", body: "Dawn is the best time to hike — cooler temps, better light, fewer bugs." },
  ];

  var TEMPLATE =
    '<div class="widget" role="region" style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'+
      '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">'+
        '<div style="display:flex;align-items:center;gap:8px;">'+
          '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">\U0001f4a1</span>'+
          '<span class="w-title" data-i18n="dashboard.widget.missionTips.title" style="">Trail Tips</span>'+
        '</div>'+
        '<button type="button" class="mt-next-btn" id="mt-next-btn" style="background:none;border:none;color:var(--accent,#06b6d4);font-size:16px;cursor:pointer;padding:2px 6px;border-radius:4px;" aria-label="Next tip">\u2192</button>'+
      '</div>'+
      '<div class="mt-body" data-bind="mt-body" style="display:flex;gap:10px;align-items:flex-start;min-height:60px;">'+
        '<span class="mt-emoji" data-bind="mt-emoji" style="font-size:28px;flex-shrink:0;line-height:1.2;">\U0001f392</span>'+
        '<div style="flex:1;min-width:0;">'+
          '<div class="mt-title" data-bind="mt-title" style="font-family:\'Outfit\',sans-serif;font-weight:700;font-size:13px;color:var(--text-primary,#f8fafc);margin-bottom:2px;">Pack Light</div>'+
          '<div class="mt-body-text" data-bind="mt-body-text" style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;">Every gram counts. Aim for a base weight under 4.5 kg.</div>'+
        '</div>'+
      '</div>'+
      '<div class="mt-dots" data-bind="mt-dots" style="display:flex;align-items:center;justify-content:center;gap:4px;margin-top:8px;"></div>'+
    '</div>';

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

  // Fisher-Yates shuffle — returns a copy
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  function mountMissionTipsWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = applyI18n(TEMPLATE, locale);

    var tips = shuffle(TIPS);
    var currentIdx = 0;
    var intervalId = null;
    var paused = false;

    var emojiEl = slotEl.querySelector('[data-bind="mt-emoji"]');
    var titleEl = slotEl.querySelector('[data-bind="mt-title"]');
    var bodyEl = slotEl.querySelector('[data-bind="mt-body-text"]');
    var dotsEl = slotEl.querySelector('[data-bind="mt-dots"]');
    var container = slotEl.querySelector('.mt-body');

    function showTip(idx) {
      idx = ((idx % tips.length) + tips.length) % tips.length;
      currentIdx = idx;
      var tip = tips[idx];
      if (emojiEl) emojiEl.textContent = tip.emoji;
      if (titleEl) titleEl.textContent = tip.title;
      if (bodyEl) bodyEl.innerHTML = tip.body;
      // Update dots
      if (dotsEl) {
        var dotsHtml = '';
        for (var d = 0; d < tips.length; d++) {
          dotsHtml += '<span style="display:inline-block;width:5px;height:5px;border-radius:50%;background:' +
            (d === idx ? 'var(--accent,#06b6d4)' : 'rgba(255,255,255,0.15)') +
            ';transition:background 0.2s;"></span>';
        }
        dotsEl.innerHTML = dotsHtml;
      }
    }

    function nextTip() {
      if (!paused) showTip(currentIdx + 1);
    }

    // Start auto-rotate
    showTip(0);
    intervalId = setInterval(nextTip, 8000);

    // Pause on hover
    if (container) {
      container.addEventListener('mouseenter', function () { paused = true; });
      container.addEventListener('mouseleave', function () { paused = false; });
    }

    // Next button
    var nextBtn = slotEl.querySelector('#mt-next-btn');
    if (nextBtn && typeof nextBtn.addEventListener === 'function') {
      nextBtn.addEventListener('click', function () {
        showTip(currentIdx + 1);
        // Reset interval
        if (intervalId) { clearInterval(intervalId); }
        intervalId = setInterval(nextTip, 8000);
      });
    }

    // Clean up interval on unmount by storing ref
    slotEl.__mtInterval = intervalId;
  }

  function unmountMissionTipsWidget(slotEl) {
    if (!slotEl) return;
    if (slotEl.__mtInterval) {
      clearInterval(slotEl.__mtInterval);
      slotEl.__mtInterval = null;
    }
    slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountMissionTipsWidget = mountMissionTipsWidget;
    window.unmountMissionTipsWidget = unmountMissionTipsWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('MissionTips', {
        mount: mountMissionTipsWidget,
        unmount: unmountMissionTipsWidget
      });
    }
  }
})();
