/**
 * InspirationFullWidget.mjs — Extended Inspiration inspector panel.
 * Shows expanded destination ideas, nearby POIs, and curated suggestions.
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="inspiration" id="at-insp-inspiration" role="region" aria-labelledby="at-insp-inspiration-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\u2728</span>' +
        '<span class="at-insp-panel-title" id="at-insp-inspiration-title">Destination Ideas</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-inspiration-badge">Featured</span>' +
      '</div>' +
      '<div class="at-insp-inspiration-hero">' +
        '<div class="at-insp-inspiration-featured" id="at-insp-inspiration-featured"></div>' +
      '</div>' +
      '<div class="at-insp-inspiration-list" id="at-insp-inspiration-list">' +
        '<div class="at-insp-inspiration-list-title">More Destinations</div>' +
        '<div class="at-insp-inspiration-items" id="at-insp-inspiration-items"></div>' +
      '</div>' +
    '</div>';

  function mountInspirationFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var places = [
      { name: 'Chamonix, FR', region: 'French Alps', desc: 'The heart of the French Alps. Iconic trails and high-alpine views.', emoji: '\u26F0\uFE0F', img: 'https://images.unsplash.com/photo-1535443274868-756b0f070b6e?w=600' },
      { name: 'Yosemite, US', region: 'California', desc: 'Vast wilderness and granite monoliths. A must-do for any hiker.', emoji: '\uD83C\uDF32', img: 'https://images.unsplash.com/photo-1533094689290-30a24b1e4524?w=600' },
      { name: 'Dolomites, IT', region: 'Italian Alps', desc: 'Sharp limestone peaks and perfect alpine meadows.', emoji: '\uD83C\uDFD4\uFE0F', img: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=600' },
      { name: 'Patagonia, CL', region: 'Chile', desc: 'Towering peaks, glaciers, and wild Patagonian steppe.', emoji: '\uD83C\uDFD4\uFE0F', img: '' },
      { name: 'Mount Fuji, JP', region: 'Japan', desc: 'Japan\'s iconic peak with ancient shrines and stunning sunrise views.', emoji: '\uD83C\uDFFB', img: '' },
    ];
    var badgeEl = slotEl.querySelector('[data-bind="at-insp-inspiration-badge"]');
    if (badgeEl) badgeEl.textContent = places.length + ' destinations';
    var featuredEl = slotEl.querySelector('#at-insp-inspiration-featured');
    if (featuredEl) {
      var f = places[0];
      featuredEl.innerHTML = '<div class="at-insp-inspiration-featured-card">' +
        '<span class="ficon">' + f.emoji + '</span>' +
        '<div class="ftitle">' + f.name + '</div>' +
        '<div class="fregion">' + f.region + '</div>' +
        '<div class="fdesc">' + f.desc + '</div>' +
      '</div>';
    }
    var itemsEl = slotEl.querySelector('#at-insp-inspiration-items');
    if (itemsEl) {
      var ih = '';
      for (var pi = 1; pi < places.length; pi++) {
        var p = places[pi];
        ih += '<div class="at-insp-inspiration-item"><span class="ii-icon">' + p.emoji + '</span><div><span class="ii-name">' + p.name + '</span><span class="ii-region">' + p.region + '</span></div></div>';
      }
      itemsEl.innerHTML = ih;
    }
  }

  function unmountInspirationFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.InspirationFullTemplate = TEMPLATE;
    window.mountInspirationFull = mountInspirationFull;
    window.unmountInspirationFull = unmountInspirationFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('InspirationFull', { mount: mountInspirationFull, unmount: unmountInspirationFull });
    }
  }
})();
