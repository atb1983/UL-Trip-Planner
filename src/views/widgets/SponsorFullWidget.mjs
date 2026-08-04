/**
 * SponsorFullWidget.mjs — Extended Sponsor inspector panel.
 * Shows detailed sponsor gear recommendations and links.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="sponsor" id="at-insp-sponsor" role="region" aria-labelledby="at-insp-sponsor-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDC8E</span>' +
        '<span class="at-insp-panel-title" id="at-insp-sponsor-title">Gear Recommendations</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-sponsor-badge">Sponsors</span>' +
      '</div>' +
      '<div class="at-insp-sponsor-list" id="at-insp-sponsor-list"></div>' +
    '</div>';

  function mountSponsorFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var sponsors = [
      { name: 'ULA Equipment', desc: 'Premium ultralight backpacks handcrafted in Utah. The Circuit and Ohm are favourites for multi-day trips.', brand: '\uD83C\uDF92' },
      { name: 'Western Mountaineering', desc: 'Down sleeping bags trusted by alpinists worldwide. The Ultralite and Versalite are go-to 3-season bags.', brand: '\uD83D\uDEE1\uFE0F' },
      { name: 'Katadyn', desc: 'Water filtration systems for backcountry hydration. The BeFree filter is a favourite for fast-moving trips.', brand: '\uD83D\uDCA7' },
      { name: 'Gossamer Gear', desc: 'Lightweight trekking poles, packs, and shelter systems trusted by long-distance hikers.', brand: '\uD83C\uDFD4\uFE0F' },
      { name: 'Therm-a-Rest', desc: 'Sleeping pads and camp furniture for comfort on the trail. The NeoAir series is a gold standard.', brand: '\uD83D\uDECF\uFE0F' },
    ];
    var badgeEl = slotEl.querySelector('[data-bind="at-insp-sponsor-badge"]');
    if (badgeEl) badgeEl.textContent = sponsors.length + ' partners';
    var listEl = slotEl.querySelector('#at-insp-sponsor-list');
    if (listEl) {
      var lh = '';
      for (var si = 0; si < sponsors.length; si++) {
        var s = sponsors[si];
        lh += '<div class="at-insp-sponsor-item"><span class="sp-icon">' + s.brand + '</span><div><span class="sp-name">' + s.name + '</span><span class="sp-desc">' + s.desc + '</span></div></div>';
      }
      listEl.innerHTML = lh;
    }
  }

  function unmountSponsorFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.SponsorFullTemplate = TEMPLATE;
    window.mountSponsorFull = mountSponsorFull;
    window.unmountSponsorFull = unmountSponsorFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('SponsorFull', { mount: mountSponsorFull, unmount: unmountSponsorFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountSponsorFull, unmountSponsorFull };
