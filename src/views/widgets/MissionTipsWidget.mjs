/**
 * MissionTipsWidget.mjs — dashboard Trail Tips widget.
 * ===================================================
 * Visual rotating tips with clean card layout:
 *   - Big emoji + title + body text
 *   - Dot indicators
 *   - Auto-rotate with pause on hover
 *
 * Mount contract:
 *   window.mountMissionTipsWidget(slotEl, props)
 *   window.unmountMissionTipsWidget(slotEl)
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  var TIPS = [
    { emoji: '🎒', title: 'Pack Light', body: 'Every gram counts. Aim for a base weight under 4.5 kg (10 lbs).' },
    { emoji: '💧', title: 'Hydrate Smart', body: 'Drink before you feel thirsty. Carry at least 1L per 5 km of hiking.' },
    { emoji: '🥾', title: 'Break In Boots', body: 'Never hike a new route in untested footwear. 50 km of break-in minimum.' },
    { emoji: '🌡️', title: 'Layer Up', body: 'Merino base + fleece mid + wind shell covers 90% of three-season conditions.' },
    { emoji: '🍫', title: 'Calorie Density', body: 'Aim for 125–150 cal/oz. Nuts, nut butters, and olive oil are your friends.' },
    { emoji: '🔋', title: 'Power Management', body: 'Keep devices in airplane mode. A 10,000 mAh pack lasts 5–7 days for GPS + phone.' },
    { emoji: '🧭', title: 'Know Your Route', body: 'Download offline maps before you leave. Cell service is unreliable in the backcountry.' },
    { emoji: '🌙', title: 'Sleep Warm', body: 'A pad with R-value over 4.0 and a quilt rated 10F below expected temps.' },
    { emoji: '💉', title: 'First Aid Basics', body: 'Carry blister care, ibuprofen, antihistamines, and an emergency blanket.' },
    { emoji: '🌄', title: 'Start Early', body: 'Dawn is the best time to hike — cooler temps, better light, fewer bugs.' },
  ];

  var TEMPLATE =
    window.BaseWidget.container(
      window.BaseWidget.header('💡', 'Trail Tips', null, {
        titleId: 'mt-widget-title',
        metaHtml: '<span class="w-meta" data-bind="mt-counter">1 / 10</span>',
        i18nKey: 'widget.title.trailTips'
      }) +
      '<div class="widget-mini-preview">'+
        '<span data-bind="mt-mini-emoji" style="font-size:16px;line-height:1;flex-shrink:0;">🎒</span>'+
        '<span data-bind="mt-mini-title" style="flex:1;min-width:0;font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Pack Light</span>'+
        '<span data-bind="mt-mini-num" style="margin-left:auto;font-size:9px;font-weight:800;color:var(--accent,#06b6d4);">1/10</span>'+
      '</div>'+
      '<div class="mt-body" data-bind="mt-body" style="padding:2px 0 0;">'+
        '<div class="mt-card" data-bind="mt-card" style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;">'+
          '<span class="mt-emoji" data-bind="mt-emoji" style="font-size:24px;line-height:1;flex-shrink:0;">🎒</span>'+
          '<div style="flex:1;min-width:0;">'+
            '<div class="mt-title" data-bind="mt-title" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);margin-bottom:2px;">Pack Light</div>'+
            '<div class="mt-body-text" data-bind="mt-body-text" style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.5;">Every gram counts. Aim for a base weight under 4.5 kg.</div>'+
          '</div>'+
        '</div>'+
      '</div>'+
      '<div class="mt-dots" data-bind="mt-dots" style="display:flex;align-items:center;justify-content:center;gap:4px;margin-top:8px;"></div>',
      null,
      { labelledBy: 'mt-widget-title' }
    );

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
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
    var counterEl = slotEl.querySelector('[data-bind="mt-counter"]');
    var cardEl = slotEl.querySelector('[data-bind="mt-card"]');
    var miniEmojiEl = slotEl.querySelector('[data-bind="mt-mini-emoji"]');
    var miniTitleEl = slotEl.querySelector('[data-bind="mt-mini-title"]');
    var miniNumEl = slotEl.querySelector('[data-bind="mt-mini-num"]');

    function showTip(idx) {
      idx = ((idx % tips.length) + tips.length) % tips.length;
      currentIdx = idx;
      var tip = tips[idx];
      if (emojiEl) emojiEl.textContent = tip.emoji;
      if (titleEl) titleEl.textContent = tip.title;
      if (bodyEl) bodyEl.textContent = tip.body;
      if (counterEl) counterEl.textContent = (idx + 1) + ' / ' + tips.length;
      if (miniEmojiEl) miniEmojiEl.textContent = tip.emoji;
      if (miniTitleEl) miniTitleEl.textContent = tip.title;
      if (miniNumEl) miniNumEl.textContent = (idx + 1) + '/' + tips.length;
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

    showTip(0);
    intervalId = setInterval(nextTip, 8000);

    if (cardEl) {
      cardEl.addEventListener('mouseenter', function () { paused = true; });
      cardEl.addEventListener('mouseleave', function () { paused = false; });
    }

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
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountMissionTipsWidget, unmountMissionTipsWidget };
