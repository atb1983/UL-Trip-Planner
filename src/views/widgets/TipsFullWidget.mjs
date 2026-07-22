/**
 * TipsFullWidget.mjs — Extended Travel Tips inspector panel.
 * Shows expanded safety checklist with detailed items.
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="tips" id="at-insp-tips" role="region" aria-labelledby="at-insp-tips-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDCA1</span>' +
        '<span class="at-insp-panel-title" id="at-insp-tips-title">Travel Tips &amp; Safety</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-tips-badge">-- tips</span>' +
      '</div>' +
      '<div class="at-insp-tips-checklist" id="at-insp-tips-checklist"></div>' +
    '</div>';

  function mountTipsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var tips = [
      { icon: '\uD83C\uDFD4\uFE0F', title: 'Check Trail Conditions', desc: 'Verify trail status, snow levels, and recent reports before heading out.' },
      { icon: '\uD83C\uDF2C\uFE0F', title: 'Weather Briefing', desc: 'Check forecast for duration of trip, especially high-elevation conditions.' },
      { icon: '\uD83D\uDCF1', title: 'Share Itinerary', desc: 'Leave your trip plan with someone who can raise the alarm if you\\'re overdue.' },
      { icon: '\uD83D\uDEE1\uFE0F', title: 'Pack Safety Gear', desc: 'First aid kit, emergency shelter, fire starter, and personal locator beacon.' },
      { icon: '\uD83D\uDCA7', title: 'Hydration Plan', desc: 'Carry enough water capacity and know your refill sources along the route.' },
      { icon: '\uD83C\uDF92', title: 'Ten Essentials', desc: 'Navigation, headlamp, sun protection, insulation, repair kit, fire, first aid, shelter, food, water.' },
      { icon: '\uD83D\uDD0B', title: 'Battery Management', desc: 'Power bank for phone/GPS, spare batteries for headlamp and camera.' },
      { icon: '\uD83E\uDE9E', title: 'Leave No Trace', desc: 'Pack out all trash, respect wildlife, camp on durable surfaces.' },
    ];
    var badgeEl = slotEl.querySelector('[data-bind="at-insp-tips-badge"]');
    if (badgeEl) badgeEl.textContent = tips.length + ' tips';
    var listEl = slotEl.querySelector('#at-insp-tips-checklist');
    if (listEl) {
      var lh = '';
      for (var ti = 0; ti < tips.length; ti++) {
        lh += '<div class="at-insp-tips-item"><span class="ti-icon">' + tips[ti].icon + '</span><div><div class="ti-title">' + tips[ti].title + '</div><div class="ti-desc">' + tips[ti].desc + '</div></div></div>';
      }
      listEl.innerHTML = lh;
    }
  }

  function unmountTipsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TipsFullTemplate = TEMPLATE;
    window.mountTipsFull = mountTipsFull;
    window.unmountTipsFull = unmountTipsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TipsFull', { mount: mountTipsFull, unmount: unmountTipsFull });
    }
  }
})();
