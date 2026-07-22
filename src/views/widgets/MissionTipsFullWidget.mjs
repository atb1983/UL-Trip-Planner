/**
 * MissionTipsFullWidget.mjs — Extended Mission Tips inspector panel.
 * Shows detailed mission guidance, checklists, and tactical advice.
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="mission-tips" id="at-insp-mission-tips" role="region" aria-labelledby="at-insp-mission-tips-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDEE1\uFE0F</span>' +
        '<span class="at-insp-panel-title" id="at-insp-mission-tips-title">Mission Tips</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-mission-tips-badge">Ready</span>' +
      '</div>' +
      '<div class="at-insp-mission-tips-list" id="at-insp-mission-tips-list"></div>' +
    '</div>';

  function mountMissionTipsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var tips = [
      { icon: '\uD83C\uDFD4\uFE0F', title: 'Route Navigation', desc: 'Download offline maps and GPX tracks before you lose signal. Mark waypoints for water sources and camp spots.' },
      { icon: '\uD83C\uDF2C\uFE0F', title: 'Weather Windows', desc: 'Plan high-exposure sections for morning hours when winds are typically calmer. Afternoon thunderstorms are common in alpine terrain.' },
      { icon: '\uD83D\uDCA7', title: 'Water Management', desc: 'Identify water sources on your route. Carry capacity for at least one full day between refills. Treat all natural water.' },
      { icon: '\uD83C\uDF92', title: 'Gear Redundancy', desc: 'Carry backup light source, extra fire starter, and a repair kit for critical gear. Duct tape wraps on trekking poles save trips.' },
      { icon: '\uD83E\uDDEA', title: 'Nutrition Strategy', desc: 'Pack 2500-3500 cal/day for moderate exertion. Ready-to-eat meals save fuel. Electrolyte tabs in every water refill.' },
      { icon: '\uD83D\uDE91', title: 'Emergency Plan', desc: 'Share itinerary with a contact. Know the nearest evacuation points. Carry a personal locator beacon in remote areas.' },
      { icon: '\uD83D\uDCF1', title: 'Communication', desc: 'Satellite messenger or inReach recommended for multi-day trips beyond cell coverage. Test device before departure.' },
      { icon: '\uD83C\uDFD4\uFE0F', title: 'Campsite Selection', desc: 'Arrive 2h before dark to set up camp. Look for natural windbreaks, level ground, and avoid dry creek beds.' },
    ];
    var badgeEl = slotEl.querySelector('[data-bind="at-insp-mission-tips-badge"]');
    if (badgeEl) badgeEl.textContent = tips.length + ' tips';
    var listEl = slotEl.querySelector('#at-insp-mission-tips-list');
    if (listEl) {
      var lh = '';
      for (var ti = 0; ti < tips.length; ti++) {
        lh += '<div class="at-insp-mission-tips-item"><span class="mti-icon">' + tips[ti].icon + '</span><div><span class="mti-title">' + tips[ti].title + '</span><span class="mti-desc">' + tips[ti].desc + '</span></div></div>';
      }
      listEl.innerHTML = lh;
    }
  }

  function unmountMissionTipsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.MissionTipsFullTemplate = TEMPLATE;
    window.mountMissionTipsFull = mountMissionTipsFull;
    window.unmountMissionTipsFull = unmountMissionTipsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('MissionTipsFull', { mount: mountMissionTipsFull, unmount: unmountMissionTipsFull });
    }
  }
})();
