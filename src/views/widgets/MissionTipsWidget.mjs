/**
 * MissionTipsWidget.mjs — dashboard Trail Tips widget.
 * ===================================================
 * Visual rotating tips carousel:
 *   - Big emoji + title + body text
 *   - Auto-rotate with pause on hover
 *   - Random order, no stepper or dots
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
    { emoji: '🧤', title: 'Extreme Cold', body: 'Keep a warm layer and mittens in your pack even in summer. Hypothermia can strike at surprisingly mild temperatures if you are wet or tired.' },
    { emoji: '☀️', title: 'Sun Protection', body: 'Apply sunscreen every 2 hours, even on cloudy days. Wear a wide-brim hat and UV-blocking sunglasses at high elevation.' },
    { emoji: '🌧️', title: 'Rain Strategy', body: 'Pack a pack cover and keep critical items in dry bags. Ponchos work in a pinch but cause chafing on long hikes.' },
    { emoji: '🐻', title: 'Wildlife Safety', body: 'Store food in bear canisters or hung 10ft up. Make noise on blind corners. Give all animals plenty of space.' },
    { emoji: '🔥', title: 'Fire Safety', body: 'Use established fire rings only. Drown fires until cold to touch. Never leave a campfire unattended.' },
    { emoji: '🌿', title: 'Leave No Trace', body: 'Pack out all trash. Respect wildlife. Camp on durable surfaces. Stay on the trail. Leave rocks and plants where they are.' },
    { emoji: '💊', title: 'First Aid Kit', body: 'Blister care, ibuprofen, antihistamines, and an emergency blanket. Know how to use everything in your kit before you go.' },
    { emoji: '⏱️', title: 'Pace Yourself', body: 'Start slower than you think you need to. A sustainable pace prevents injury and keeps you hiking strong on day three.' },
    { emoji: '🚰', title: 'Water Treatment', desc: 'Filter, UV, or chemical treatment all work. Carry a backup method. Giardia ruins trips — treat every questionable source.' },
    { emoji: '📱', title: 'Communication', desc: 'Satellite messenger or inReach recommended for multi-day trips beyond cell coverage. Test device before departure.' },
    { emoji: '🏕️', title: 'Campsite Selection', desc: 'Arrive 2h before dark to set up camp. Look for natural windbreaks, level ground, and avoid dry creek beds.' },
    { emoji: '🆘', title: 'Emergency Plan', desc: 'Share itinerary with a contact. Know the nearest evacuation points. Carry a personal locator beacon in remote areas.' },
    { emoji: '🎒', title: 'Gear Redundancy', desc: 'Carry backup light source, extra fire starter, and a repair kit for critical gear. Duct tape wraps on trekking poles save trips.' },
    { emoji: '🍫', title: 'Nutrition Strategy', desc: 'Pack 2500-3500 cal/day for moderate exertion. Ready-to-eat meals save fuel. Electrolyte tabs in every water refill.' },
    { emoji: '🌍', title: 'Route Navigation', desc: 'Download offline maps and GPX tracks before you lose signal. Mark waypoints for water sources and camp spots.' },
    { emoji: '⛈️', title: 'Weather Windows', desc: 'Plan high-exposure sections for morning hours when winds are typically calmer. Afternoon thunderstorms are common in alpine terrain.' },
  ];

  var TEMPLATE =
    window.BaseWidget.container(
      window.BaseWidget.header('💡', 'Trail Tips', null, {
        titleId: 'mt-widget-title',
        i18nKey: 'widget.title.trailTips'
      }) +
      '<div class="widget-mini-preview">'+
        '<span data-bind="mt-mini-emoji" style="font-size:16px;line-height:1;flex-shrink:0;">🎒</span>'+
        '<span data-bind="mt-mini-title" style="flex:1;min-width:0;font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Pack Light</span>'+
      '</div>'+
      '<div class="mt-body" data-bind="mt-body" style="padding:2px 0 0;">'+
        '<div class="mt-card" data-bind="mt-card" style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;">'+
          '<span class="mt-emoji" data-bind="mt-emoji" style="font-size:24px;line-height:1;flex-shrink:0;">🎒</span>'+
          '<div style="flex:1;min-width:0;">'+
            '<div class="mt-title" data-bind="mt-title" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);margin-bottom:2px;">Pack Light</div>'+
            '<div class="mt-body-text" data-bind="mt-body-text" style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.5;">Every gram counts. Aim for a base weight under 4.5 kg.</div>'+
          '</div>'+
        '</div>'+
      '</div>',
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
    var cardEl = slotEl.querySelector('[data-bind="mt-card"]');
    var miniEmojiEl = slotEl.querySelector('[data-bind="mt-mini-emoji"]');
    var miniTitleEl = slotEl.querySelector('[data-bind="mt-mini-title"]');

    function showTip(idx) {
      idx = ((idx % tips.length) + tips.length) % tips.length;
      currentIdx = idx;
      var tip = tips[idx];
      if (emojiEl) emojiEl.textContent = tip.emoji;
      if (titleEl) titleEl.textContent = tip.title;
      if (bodyEl) bodyEl.textContent = tip.body || '';
      if (miniEmojiEl) miniEmojiEl.textContent = tip.emoji;
      if (miniTitleEl) miniTitleEl.textContent = tip.title;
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
